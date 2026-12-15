import { describe, expect, it } from 'vitest';
import { MIGRATIONS, MIGRATION_TABLE, StoreUnavailableError } from '../server/store.ts';
import { TursoStore } from '../server/turso-store.ts';

/**
 * The regression: Turso's `execute` accepts one statement only, while the
 * local node:sqlite driver happily runs a multi-statement string. Nothing
 * asserted it, so `db:migrate` broke only against production. Every SQL string
 * the store sends must hold a single statement.
 */
function assertSingleStatement(sql: string): void {
  const body = sql.replace(/;\s*$/, '');
  expect(body, `multi-statement SQL sent: ${sql.slice(0, 60)}…`).not.toContain(';');
}

interface BatchStep {
  condition?: unknown;
  stmt: { sql: string; args: unknown[]; want_rows: boolean };
}

interface RecordedRequest {
  type: string;
  stmt?: { sql: string; args: unknown[] };
  batch?: { steps: BatchStep[] };
}

/** A fake Turso server: records requests, answers the ledger SELECT, acks writes. */
function fakeTurso(options: { applied?: string[]; failStep?: number } = {}) {
  const requests: RecordedRequest[] = [];
  const applied = options.applied ?? [];
  const fetchFn = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { requests: RecordedRequest[] };
    const results = body.requests.map((request, index) => {
      requests.push(request);
      if (request.type === 'close') return { type: 'ok', response: { type: 'close' } };
      if (request.type === 'execute') {
        const sql = request.stmt!.sql;
        const isLedgerSelect = sql.startsWith('SELECT name FROM lifesim_migrations');
        return {
          type: 'ok',
          response: {
            type: 'execute',
            result: {
              cols: isLedgerSelect ? [{ name: 'name' }] : [],
              rows: isLedgerSelect ? applied.map((name) => [{ type: 'text', value: name }]) : [],
              affected_row_count: 0,
            },
          },
        };
      }
      if (request.type === 'batch') {
        const failures = request.batch!.steps.map((_step, stepIndex) =>
          stepIndex === options.failStep ? { message: 'simulated failure' } : null,
        );
        return {
          type: 'ok',
          response: {
            type: 'batch',
            result: {
              step_results: failures.map((error) => (error ? null : { cols: [], rows: [], affected_row_count: 0 })),
              step_errors: failures,
            },
          },
        };
      }
      return { type: 'error', error: { message: `unexpected request ${request.type} at ${index}` } };
    });
    return new Response(JSON.stringify({ results }), { status: 200 });
  };
  return { requests, store: new TursoStore({ url: 'https://db.turso.io', authToken: 't', fetchFn }) };
}

describe('Turso migrations send single statements', () => {
  it('creates the ledger and every pending migration without a multi-statement string', async () => {
    const { requests, store } = fakeTurso();
    await store.migrate();

    const sqls = requests.flatMap((request) =>
      request.type === 'execute'
        ? [request.stmt!.sql]
        : (request.batch?.steps ?? []).map((step) => step.stmt.sql),
    );
    expect(sqls.length).toBeGreaterThan(0);
    for (const sql of sqls) assertSingleStatement(sql);
    assertSingleStatement(MIGRATION_TABLE);

    // Every migration statement travelled in one transaction per migration.
    const batches = requests.filter((request) => request.type === 'batch');
    expect(batches).toHaveLength(MIGRATIONS.length);
    expect(MIGRATIONS.flat()).toHaveLength(
      batches.reduce((sum, batch) => sum + batch.batch!.steps.length, 0) -
        batches.length * 4, // BEGIN + COMMIT + ROLLBACK + the ledger INSERT
    );
    const ledgerWrites = batches.filter((batch) =>
      batch.batch!.steps.some((step) => step.stmt.sql.startsWith('INSERT OR IGNORE INTO lifesim_migrations')),
    );
    expect(ledgerWrites).toHaveLength(MIGRATIONS.length);
  });

  it('skips migrations already recorded in the ledger', async () => {
    const all = MIGRATIONS.map((_, index) => `migration_${index + 1}`);
    const { requests, store } = fakeTurso({ applied: all });
    await store.migrate();
    expect(requests.filter((request) => request.type === 'batch')).toHaveLength(0);
  });

  it('throws StoreUnavailableError when a migration step fails', async () => {
    // Step 2 of migration 1 (the first index statement) fails.
    const { store } = fakeTurso({ failStep: 2 });
    await expect(store.migrate()).rejects.toBeInstanceOf(StoreUnavailableError);
  });

  it('runs batched writes through a BEGIN/COMMIT transaction', async () => {
    const { requests, store } = fakeTurso();
    await store.appendCostLog([
      {
        lifeId: 'life-a',
        at: 1,
        purpose: 'plan',
        model: 'm',
        tokensIn: 1,
        tokensOut: 1,
        latencyMs: 1,
        quotaRemaining: null,
        ok: true,
        errorKind: null,
      },
      {
        lifeId: 'life-a',
        at: 2,
        purpose: 'plan',
        model: 'm',
        tokensIn: 1,
        tokensOut: 1,
        latencyMs: 1,
        quotaRemaining: null,
        ok: true,
        errorKind: null,
      },
    ]);
    const [batch] = requests.filter((request) => request.type === 'batch');
    const steps = batch!.batch!.steps.map((step) => step.stmt.sql);
    expect(steps[0]).toBe('BEGIN');
    expect(steps.at(-2)).toBe('COMMIT');
    expect(steps.at(-1)).toBe('ROLLBACK');
    for (const sql of steps) assertSingleStatement(sql);
  });
});
