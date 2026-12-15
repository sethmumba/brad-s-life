// Production store: Turso (libSQL) over its HTTP v2 pipeline API. Chosen over
// the @libsql/client dependency because a handful of statements need no native
// module and no extra package (DECISIONS.md, step 6.3). Works on Node and the
// Vercel runtime alike, and everything is batched into one request so Turso
// scans and round trips stay small.

import {
  MAX_MEMORY_BATCH,
  MIGRATIONS,
  MIGRATION_TABLE,
  StoreUnavailableError,
  clampLimit,
  clampMemoryLimit,
  clampRelationshipLimit,
  fromRawCostRow,
  fromRawMemoryRow,
  fromRawRelationshipRow,
  joinRelationshipNotes,
  memoryOrderBy,
  normaliseMemoryInput,
  normaliseRelationshipInput,
} from './store.ts';
import { SQLiteStore } from './sqlite-store.ts';
import type {
  CostLogQuery,
  CostLogRow,
  MemoryQuery,
  MemoryRow,
  RawCostRow,
  RawMemoryRow,
  RawRelationshipRow,
  RelationshipRow,
  SaveRow,
  Store,
} from './store.ts';

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

type Arg =
  | { type: 'text'; value: string }
  | { type: 'integer'; value: string }
  | { type: 'float'; value: number }
  | { type: 'null' };

type Value =
  | { type: 'text'; value: string }
  | { type: 'integer'; value: string }
  | { type: 'float'; value: number }
  | { type: 'null' }
  | { type: 'blob'; base64: string };

interface ExecResult {
  cols: Array<{ name: string }>;
  rows: Value[][];
  affected_row_count: number;
}

interface BatchResult {
  step_results: Array<ExecResult | null>;
  step_errors: Array<{ message: string } | null>;
}

interface BatchStep {
  condition?: unknown;
  stmt: { sql: string; args: Arg[]; want_rows: boolean };
}

type PipelineItem =
  | { type: 'execute'; result: ExecResult }
  | { type: 'batch'; result: BatchResult };

interface PipelineResponse {
  results: Array<
    | { type: 'ok'; response: { type: 'execute'; result: ExecResult } }
    | { type: 'ok'; response: { type: 'batch'; result: BatchResult } }
    | { type: 'ok'; response: { type: 'close' } }
    | { type: 'error'; error: { message: string; code?: string } }
  >;
}

export interface TursoOptions {
  url: string;
  authToken: string;
  fetchFn?: FetchLike;
  timeoutMs?: number;
}

const text = (value: string): Arg => ({ type: 'text', value });
const int = (value: number): Arg => ({ type: 'integer', value: String(Math.trunc(value)) });

function valueToJs(value: Value): string | number | null {
  switch (value.type) {
    case 'null':
      return null;
    case 'integer':
      return Number(value.value);
    case 'float':
      return value.value;
    case 'blob':
      return value.base64;
    default:
      return value.value;
  }
}

export class TursoStore implements Store {
  private readonly url: string;
  private readonly authToken: string;
  private readonly fetchFn: FetchLike;
  private readonly timeoutMs: number;

  constructor(options: TursoOptions) {
    // Accept both the plain host and the libsql:// scheme Turso shows.
    this.url = options.url.replace(/^libsql:\/\//, 'https://').replace(/\/+$/, '');
    this.authToken = options.authToken;
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15000;
  }

  /**
   * One HTTP round trip. Each `execute` request is rejected by Turso's server
   * when its SQL string holds more than one statement (Hrana: "Issuing
   * multiple statements separated by a semicolon is not supported"), and a
   * failed `execute` does not undo the earlier ones. So statements that must
   * hold together go through `transaction`, not this.
   */
  private async pipeline(requests: unknown[]): Promise<PipelineItem[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchFn(`${this.url}/v2/pipeline`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.authToken}`,
        },
        body: JSON.stringify({ baton: null, requests: [...requests, { type: 'close' }] }),
        signal: controller.signal,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'unknown';
      throw new StoreUnavailableError(`Turso unreachable (${reason})`, { cause: error });
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw new StoreUnavailableError(`Turso HTTP ${response.status}`);
    }
    let body: PipelineResponse;
    try {
      body = (await response.json()) as PipelineResponse;
    } catch (error) {
      throw new StoreUnavailableError('Turso returned invalid JSON', { cause: error });
    }

    const results: PipelineItem[] = [];
    for (const result of body.results ?? []) {
      if (result.type === 'error') {
        throw new StoreUnavailableError(`Turso: ${result.error.message}`);
      }
      // The trailing `close` has no payload.
      if (result.response.type === 'execute') {
        results.push({ type: 'execute', result: result.response.result });
      } else if (result.response.type === 'batch') {
        results.push({ type: 'batch', result: result.response.result });
      }
    }
    return results;
  }

  private static stmt(statement: { sql: string; args?: Arg[] }): BatchStep['stmt'] {
    return { sql: statement.sql, args: statement.args ?? [], want_rows: true };
  }

  /** Run single-statement requests, in order; any failure throws. */
  private async execute(statements: Array<{ sql: string; args?: Arg[] }>): Promise<ExecResult[]> {
    const results = await this.pipeline(
      statements.map((statement) => ({ type: 'execute', stmt: TursoStore.stmt(statement) })),
    );
    return results.flatMap((item) => (item.type === 'execute' ? [item.result] : []));
  }

  /**
   * Run several single statements atomically: Hrana `batch` steps, with the
   * COMMIT gated on every step succeeding and a ROLLBACK gated on any error.
   * That is the documented way to get a non-interactive transaction in one
   * round trip; a plain pipeline of `execute` requests is not atomic.
   */
  private async transaction(
    statements: Array<{ sql: string; args?: Arg[] }>,
  ): Promise<ExecResult[]> {
    if (statements.length === 0) return [];
    const conditions = (kind: 'ok' | 'error') =>
      statements.map((_, index) => ({ type: kind, step: index + 1 }));
    const steps: BatchStep[] = [
      { stmt: TursoStore.stmt({ sql: 'BEGIN' }) },
      ...statements.map((statement) => ({ stmt: TursoStore.stmt(statement) })),
      {
        condition: { type: 'and', conds: conditions('ok') },
        stmt: TursoStore.stmt({ sql: 'COMMIT' }),
      },
      {
        condition: { type: 'or', conds: conditions('error') },
        stmt: TursoStore.stmt({ sql: 'ROLLBACK' }),
      },
    ];
    const [item] = await this.pipeline([{ type: 'batch', batch: { steps } }]);
    if (!item || item.type !== 'batch') {
      throw new StoreUnavailableError('Turso returned no batch result');
    }
    const failure = item.result.step_errors.find((error) => error !== null);
    if (failure) {
      throw new StoreUnavailableError(`Turso: ${failure.message}`);
    }
    return item.result.step_results.filter((result): result is ExecResult => result !== null);
  }

  async migrate(): Promise<void> {
    // The ledger table itself is one idempotent statement.
    await this.execute([{ sql: MIGRATION_TABLE }]);
    const existing = await this.execute([{ sql: 'SELECT name FROM lifesim_migrations' }]);
    const applied = new Set(
      (existing[0]?.rows ?? []).map((row) => String(valueToJs(row[0]!))),
    );
    for (const [index, statements] of MIGRATIONS.entries()) {
      const name = `migration_${index + 1}`;
      if (applied.has(name)) continue;
      // The ledger row lands in the same batch, so a failure leaves neither
      // the schema change nor the ledger entry behind.
      await this.transaction([
        ...statements.map((sql) => ({ sql })),
        {
          // OR IGNORE keeps two concurrent migrators from failing each other.
          sql: 'INSERT OR IGNORE INTO lifesim_migrations (name, applied_at) VALUES (?, ?)',
          args: [text(name), int(Date.now())],
        },
      ]);
    }
  }

  async appendCostLog(rows: readonly CostLogRow[]): Promise<void> {
    if (rows.length === 0) return;
    await this.transaction(
      rows.map((row) => ({
        sql: `INSERT INTO cost_log (life_id, at, purpose, model, tokens_in, tokens_out,
                latency_ms, quota_remaining, ok, error_kind, reasoning_tokens)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        args: [
          text(row.lifeId),
          int(row.at),
          text(row.purpose),
          text(row.model),
          int(row.tokensIn),
          int(row.tokensOut),
          int(row.latencyMs),
          row.quotaRemaining === null ? { type: 'null' as const } : int(row.quotaRemaining),
          int(row.ok ? 1 : 0),
          row.errorKind === null ? { type: 'null' as const } : text(row.errorKind),
          int(row.reasoningTokens ?? 0),
        ],
      })),
    );
  }

  async recentCostLog(query: CostLogQuery): Promise<CostLogRow[]> {
    const limit = clampLimit(query.limit);
    const sql =
      query.since === undefined
        ? `SELECT id, life_id, at, purpose, model, tokens_in, tokens_out, latency_ms,
             quota_remaining, ok, error_kind
           FROM cost_log WHERE life_id = ? ORDER BY at DESC, id DESC LIMIT ?`
        : `SELECT id, life_id, at, purpose, model, tokens_in, tokens_out, latency_ms,
             quota_remaining, ok, error_kind
           FROM cost_log WHERE life_id = ? AND at >= ? ORDER BY at DESC, id DESC LIMIT ?`;
    const args =
      query.since === undefined
        ? [text(query.lifeId), int(limit)]
        : [text(query.lifeId), int(query.since), int(limit)];
    const [result] = await this.execute([{ sql, args }]);
    const columns = result?.cols.map((col) => col.name) ?? [];
    return (result?.rows ?? []).map((row) => {
      const record: Record<string, unknown> = {};
      for (const [index, name] of columns.entries()) record[name] = valueToJs(row[index]!);
      return fromRawCostRow(record as unknown as RawCostRow);
    });
  }

  async appendMemories(rows: readonly MemoryRow[]): Promise<void> {
    if (rows.length === 0) return;
    if (rows.length > MAX_MEMORY_BATCH) {
      throw new TypeError(`memory batch larger than ${MAX_MEMORY_BATCH}`);
    }
    const clean = rows.map(normaliseMemoryInput);
    // One transaction request: the whole batch commits or rolls back together.
    await this.transaction(
      clean.map((row) => ({
        sql: `INSERT INTO memories (life_id, at, text, importance, type, people, places)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [
          text(row.lifeId),
          int(row.at),
          text(row.text),
          int(row.importance),
          text(row.type),
          text(row.people.join(',')),
          text(row.places.join(',')),
        ],
      })),
    );
  }

  async queryMemories(query: MemoryQuery): Promise<MemoryRow[]> {
    const limit = clampMemoryLimit(query.limit);
    const minImportance =
      Number.isFinite(query.minImportance) && query.minImportance! > 1
        ? Math.min(Math.floor(query.minImportance!), 10)
        : null;
    const clauses = ['life_id = ?'];
    const args: Arg[] = [text(query.lifeId)];
    if (query.since !== undefined && Number.isFinite(query.since)) {
      clauses.push('at >= ?');
      args.push(int(query.since));
    }
    if (minImportance !== null) {
      clauses.push('importance >= ?');
      args.push(int(minImportance));
    }
    const sql = `SELECT id, life_id, at, text, importance, type, people, places
                 FROM memories WHERE ${clauses.join(' AND ')}
                 ORDER BY ${memoryOrderBy(query.orderBy)} LIMIT ?`;
    const [result] = await this.execute([{ sql, args: [...args, int(limit)] }]);
    const columns = result?.cols.map((col) => col.name) ?? [];
    return (result?.rows ?? []).map((row) => {
      const record: Record<string, unknown> = {};
      for (const [index, name] of columns.entries()) record[name] = valueToJs(row[index]!);
      return fromRawMemoryRow(record as unknown as RawMemoryRow);
    });
  }

  async saveGame(row: SaveRow): Promise<void> {
    await this.execute([
      {
        sql: `INSERT INTO saves (life_id, at, data) VALUES (?, ?, ?)
              ON CONFLICT(life_id) DO UPDATE SET at = excluded.at, data = excluded.data`,
        args: [text(row.lifeId), int(row.at), text(row.data)],
      },
    ]);
  }

  async loadSave(lifeId: string): Promise<SaveRow | null> {
    const [result] = await this.execute([
      {
        sql: 'SELECT life_id, at, data FROM saves WHERE life_id = ?',
        args: [text(lifeId)],
      },
    ]);
    const row = result?.rows[0];
    if (!row) return null;
    return { lifeId: String(valueToJs(row[0]!)), at: Number(valueToJs(row[1]!)), data: String(valueToJs(row[2]!)) };
  }

  async saveRelationships(rows: readonly RelationshipRow[]): Promise<void> {
    if (rows.length === 0) return;
    const clean = rows.map(normaliseRelationshipInput);
    await this.transaction(
      clean.map((row) => ({
        sql: `INSERT INTO relationships (life_id, npc_id, score, last_at, notes)
              VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(life_id, npc_id) DO UPDATE SET
                score = excluded.score, last_at = excluded.last_at, notes = excluded.notes`,
        args: [
          text(row.lifeId),
          text(row.npcId),
          int(row.score),
          int(row.lastAt),
          text(joinRelationshipNotes(row.notes)),
        ],
      })),
    );
  }

  async loadRelationships(lifeId: string, limit?: number): Promise<RelationshipRow[]> {
    const [result] = await this.execute([
      {
        sql: `SELECT life_id, npc_id, score, last_at, notes FROM relationships
              WHERE life_id = ? ORDER BY score DESC, npc_id ASC LIMIT ?`,
        args: [text(lifeId), int(clampRelationshipLimit(limit))],
      },
    ]);
    const columns = result?.cols.map((col) => col.name) ?? [];
    return (result?.rows ?? []).map((row) => {
      const record: Record<string, unknown> = {};
      for (const [index, name] of columns.entries()) record[name] = valueToJs(row[index]!);
      return fromRawRelationshipRow(record as unknown as RawRelationshipRow);
    });
  }

  async close(): Promise<void> {
    // Stateless HTTP client: nothing to close.
  }
}

/** Pick the store from env: Turso when both vars are set, else the SQLite file. */
export function storeFromEnv(
  env: Record<string, string | undefined>,
  options: { sqliteFile?: string; fetchFn?: FetchLike } = {},
): Store {
  const tursoUrl = env.TURSO_DATABASE_URL?.trim();
  const tursoToken = env.TURSO_AUTH_TOKEN?.trim();
  if (tursoUrl && tursoToken) {
    return new TursoStore({ url: tursoUrl, authToken: tursoToken, fetchFn: options.fetchFn });
  }
  return new SQLiteStore(options.sqliteFile ?? env.LIFESIM_DB_FILE ?? 'lifesim.sqlite');
}
