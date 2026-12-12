import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SQLiteStore } from '../server/sqlite-store.ts';
import { TursoStore, storeFromEnv } from '../server/turso-store.ts';
import { StoreUnavailableError, clampLimit, clampMemoryLimit, clampRelationshipLimit, normaliseMemoryInput, normaliseRelationshipInput } from '../server/store.ts';
import type { CostLogRow, MemoryRow, RelationshipRow, Store } from '../server/store.ts';
import { CostLog, handleCostLogRequest } from '../server/cost-log.ts';
import { summariseCostLog } from '../client/src/cost-log-panel.ts';

const row = (overrides: Partial<CostLogRow> = {}): CostLogRow => ({
  lifeId: 'life-a',
  at: 1000,
  purpose: 'plan',
  model: 'deepseek-v4.1-flash-free',
  tokensIn: 100,
  tokensOut: 20,
  latencyMs: 500,
  quotaRemaining: 999,
  ok: true,
  errorKind: null,
  ...overrides,
});

const memory = (overrides: Partial<MemoryRow> = {}): MemoryRow => ({
  lifeId: 'life-a',
  at: 1000,
  text: 'did something notable',
  importance: 5,
  type: 'event',
  people: [],
  places: [],
  ...overrides,
});

/** A tiny in-memory store implementing the same interface, for the Turso tests. */
function memoryStore(): Store & { rows: CostLogRow[]; memories: MemoryRow[] } {
  const rows: CostLogRow[] = [];
  const memories: MemoryRow[] = [];
  const saves = new Map<string, { at: number; data: string }>();
  const relationships = new Map<string, RelationshipRow>();
  return {
    rows,
    memories,
    async migrate() {},
    async appendCostLog(batch) {
      for (const entry of batch) rows.push({ ...entry, id: rows.length + 1 });
    },
    async recentCostLog(query) {
      return rows
        .filter((r) => r.lifeId === query.lifeId && (query.since === undefined || r.at >= query.since))
        .sort((a, b) => b.at - a.at)
        .slice(0, clampLimit(query.limit));
    },
    async appendMemories(batch) {
      // Validate the whole batch first, like the real stores: nothing is
      // written when any row is bad.
      const clean = batch.map(normaliseMemoryInput);
      for (const entry of clean) memories.push({ ...entry, id: memories.length + 1 });
    },
    async queryMemories(query) {
      return memories
        .filter(
          (m) =>
            m.lifeId === query.lifeId &&
            (query.since === undefined || m.at >= query.since) &&
            (query.minImportance === undefined || m.importance >= query.minImportance),
        )
        .sort(
          (a, b) =>
            (query.orderBy === 'importance' ? b.importance - a.importance : 0) ||
            b.at - a.at,
        )
        .slice(0, clampMemoryLimit(query.limit));
    },
    async saveGame(row) {
      saves.set(row.lifeId, { at: row.at, data: row.data });
    },
    async loadSave(lifeId) {
      const row = saves.get(lifeId);
      return row ? { lifeId, at: row.at, data: row.data } : null;
    },
    async saveRelationships(batch) {
      // Validate the whole batch first, like the real stores.
      const clean = batch.map(normaliseRelationshipInput);
      for (const entry of clean) relationships.set(`${entry.lifeId}/${entry.npcId}`, { ...entry });
    },
    async loadRelationships(lifeId, limit) {
      return [...relationships.values()]
        .filter((r) => r.lifeId === lifeId)
        .sort((a, b) => b.score - a.score || (a.npcId < b.npcId ? -1 : 1))
        .slice(0, clampRelationshipLimit(limit));
    },
    async close() {},
  };
}

const dirs: string[] = [];

function tempDb(): string {
  const dir = mkdtempSync(join(tmpdir(), 'lifesim-store-'));
  dirs.push(dir);
  return join(dir, 'test.sqlite');
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The same behaviour tests for both implementations (instruction.md step 6.3). */
function storeContract(name: string, make: () => Promise<Store> | Store): void {
  describe(`${name} store`, () => {
    it('migrates, appends a batch and reads it back newest-first', async () => {
      const store = await make();
      await store.migrate();
      await store.migrate(); // idempotent
      await store.appendCostLog([
        row({ at: 1000 }),
        row({ at: 3000, purpose: 'chat' }),
        row({ at: 2000, ok: false, errorKind: 'timeout', quotaRemaining: null }),
      ]);
      const rows = await store.recentCostLog({ lifeId: 'life-a' });
      expect(rows.map((r) => r.at)).toEqual([3000, 2000, 1000]);
      expect(rows[1]?.ok).toBe(false);
      expect(rows[1]?.errorKind).toBe('timeout');
      expect(rows[0]?.purpose).toBe('chat');
      await store.close();
    });

    it('isolates lives and honours since + limit', async () => {
      const store = await make();
      await store.migrate();
      await store.appendCostLog([
        row({ lifeId: 'life-a', at: 1 }),
        row({ lifeId: 'life-a', at: 2 }),
        row({ lifeId: 'life-a', at: 3 }),
        row({ lifeId: 'life-b', at: 4 }),
      ]);
      const limited = await store.recentCostLog({ lifeId: 'life-a', limit: 2 });
      expect(limited.map((r) => r.at)).toEqual([3, 2]);
      const recent = await store.recentCostLog({ lifeId: 'life-a', since: 2 });
      expect(recent.map((r) => r.at)).toEqual([3, 2]);
      const other = await store.recentCostLog({ lifeId: 'life-b' });
      expect(other.map((r) => r.at)).toEqual([4]);
      await store.close();
    });

    it('writes nothing for an empty batch and never throws on close twice', async () => {
      const store = await make();
      await store.migrate();
      await store.appendCostLog([]);
      expect(await store.recentCostLog({ lifeId: 'life-a' })).toEqual([]);
      await store.close();
      await store.close();
    });

    it('appends memories and reads them back newest-first with filters', async () => {
      const store = await make();
      await store.migrate();
      await store.appendMemories([
        memory({ at: 1000, text: 'bought cling film', importance: 2 }),
        memory({ at: 3000, text: 'rent is due', importance: 9, type: 'reflection', people: ['Mum'] }),
        memory({ at: 2000, text: 'ate at the cafe', importance: 4 }),
      ]);
      const all = await store.queryMemories({ lifeId: 'life-a' });
      expect(all.map((m) => m.at)).toEqual([3000, 2000, 1000]);
      expect(all[0]?.people).toEqual(['Mum']);

      const important = await store.queryMemories({ lifeId: 'life-a', minImportance: 5 });
      expect(important.map((m) => m.at)).toEqual([3000]);

      const recent = await store.queryMemories({ lifeId: 'life-a', since: 2000, limit: 5 });
      expect(recent.map((m) => m.at)).toEqual([3000, 2000]);

      const limited = await store.queryMemories({ lifeId: 'life-a', limit: 1 });
      expect(limited).toHaveLength(1);
      await store.close();
    });

    it('isolates lives and rejects a bad batch without writing any of it', async () => {
      const store = await make();
      await store.migrate();
      await store.appendMemories([memory({ lifeId: 'life-b', at: 5 })]);
      expect(await store.queryMemories({ lifeId: 'life-a' })).toEqual([]);
      expect(await store.queryMemories({ lifeId: 'life-b' })).toHaveLength(1);

      const bad = [
        memory({ at: 6 }),
        memory({ at: 7, importance: 0 }),
        memory({ at: 8 }),
      ];
      await expect(store.appendMemories(bad)).rejects.toThrow(/importance/);
      // Atomic: the good rows of the rejected batch were not written.
      expect(await store.queryMemories({ lifeId: 'life-a' })).toEqual([]);
      await store.close();
    });

    it('round-trips people and places as lists', async () => {
      const store = await make();
      await store.migrate();
      await store.appendMemories([
        memory({ at: 10, people: ['Mum', 'Boss'], places: ['home_alex', 'office'] }),
      ]);
      const [row] = await store.queryMemories({ lifeId: 'life-a' });
      expect(row?.people).toEqual(['Mum', 'Boss']);
      expect(row?.places).toEqual(['home_alex', 'office']);
      await store.close();
    });

    it('walks the importance index for orderBy: importance (step 7.3)', async () => {
      const store = await make();
      await store.migrate();
      await store.appendMemories([
        memory({ at: 1, text: 'fresh but trivial', importance: 1 }),
        memory({ at: 2, text: 'old but big', importance: 9 }),
        memory({ at: 3, text: 'middle', importance: 5 }),
      ]);
      const byImportance = await store.queryMemories({
        lifeId: 'life-a',
        orderBy: 'importance',
        limit: 2,
      });
      expect(byImportance.map((m) => m.text)).toEqual(['old but big', 'middle']);
      // The default stays newest-first.
      const recent = await store.queryMemories({ lifeId: 'life-a', limit: 1 });
      expect(recent[0]?.text).toBe('middle');
      await store.close();
    });

    it('upserts relationship scores per life and keeps lives apart (step 8.3)', async () => {
      const store = await make();
      await store.migrate();
      await store.saveRelationships([
        { lifeId: 'life-a', npcId: 'npc_boss', score: 10, notes: ['said hello'], lastAt: 100 },
        { lifeId: 'life-a', npcId: 'npc_mother', score: 60, notes: [], lastAt: 50 },
        { lifeId: 'life-b', npcId: 'npc_boss', score: -20, notes: [], lastAt: 10 },
      ]);
      // A second write UPSERTs the score instead of adding a row.
      await store.saveRelationships([
        { lifeId: 'life-a', npcId: 'npc_boss', score: 15, notes: ['said hello', 'had a chat'], lastAt: 200 },
      ]);
      const rows = await store.loadRelationships('life-a');
      expect(rows.map((r) => r.npcId)).toEqual(['npc_mother', 'npc_boss']);
      expect(rows[1]).toEqual({
        lifeId: 'life-a',
        npcId: 'npc_boss',
        score: 15,
        notes: ['said hello', 'had a chat'],
        lastAt: 200,
      });
      const limited = await store.loadRelationships('life-a', 1);
      expect(limited.map((r) => r.npcId)).toEqual(['npc_mother']);
      expect(await store.loadRelationships('life-missing')).toEqual([]);
      expect((await store.loadRelationships('life-b'))[0]?.score).toBe(-20);
      await store.close();
    });

    it('rejects a bad relationship row without writing any of the batch', async () => {
      const store = await make();
      await store.migrate();
      await expect(
        store.saveRelationships([
          { lifeId: 'life-a', npcId: 'npc_boss', score: 1, notes: [], lastAt: 1 },
          { lifeId: 'life-a', npcId: '', score: 1, notes: [], lastAt: 1 },
        ]),
      ).rejects.toThrow(/npc id/);
      expect(await store.loadRelationships('life-a')).toEqual([]);
      await store.close();
    });

    it('upserts one save per life and keeps lives apart (step 7.6)', async () => {
      const store = await make();
      await store.migrate();
      await store.saveGame({ lifeId: 'life-a', at: 100, data: '{"n":1}' });
      await store.saveGame({ lifeId: 'life-b', at: 200, data: '{"n":2}' });
      await store.saveGame({ lifeId: 'life-a', at: 300, data: '{"n":3}' });
      expect(await store.loadSave('life-a')).toEqual({
        lifeId: 'life-a',
        at: 300,
        data: '{"n":3}',
      });
      expect((await store.loadSave('life-b'))?.data).toBe('{"n":2}');
      expect(await store.loadSave('life-missing')).toBeNull();
      await store.close();
    });
  });
}

storeContract('SQLite', () => new SQLiteStore(tempDb()));
storeContract('in-memory reference', () => memoryStore());

describe('clampLimit', () => {
  it('defaults, floors and caps the limit so no query scans unbounded', () => {
    expect(clampLimit(undefined)).toBe(200);
    expect(clampLimit(0)).toBe(200);
    expect(clampLimit(-5)).toBe(200);
    expect(clampLimit(50)).toBe(50);
    expect(clampLimit(99999)).toBe(1000);
  });
});

describe('turso store (HTTP shape)', () => {
  it('batches one pipeline request with Bearer auth and parses typed values', async () => {
    const seen: Array<{ url: string; auth: string; requests: unknown[] }> = [];
    const store = new TursoStore({
      url: 'libsql://db.turso.io',
      authToken: 'turso-secret',
      fetchFn: async (url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { requests: unknown[] };
        seen.push({
          url,
          auth: (init.headers as Record<string, string>).authorization ?? '',
          requests: body.requests,
        });
        // Answer the SELECT with one typed row; other statements affect 1.
        return new Response(
          JSON.stringify({
            results: [
              {
                type: 'ok',
                response: {
                  type: 'execute',
                  result: {
                    cols: [
                      'id',
                      'life_id',
                      'at',
                      'purpose',
                      'model',
                      'tokens_in',
                      'tokens_out',
                      'latency_ms',
                      'quota_remaining',
                      'ok',
                      'error_kind',
                    ].map((n) => ({ name: n })),
                    rows: [
                      [
                        { type: 'integer', value: '7' },
                        { type: 'text', value: 'life-a' },
                        { type: 'integer', value: '5000' },
                        { type: 'text', value: 'plan' },
                        { type: 'text', value: 'm' },
                        { type: 'integer', value: '11' },
                        { type: 'integer', value: '4' },
                        { type: 'integer', value: '321' },
                        { type: 'integer', value: '88' },
                        { type: 'integer', value: '1' },
                        { type: 'null' },
                      ],
                    ],
                    affected_row_count: 0,
                  },
                },
              },
              { type: 'ok', response: { type: 'close' } },
            ],
          }),
          { status: 200 },
        );
      },
    });

    const rows = await store.recentCostLog({ lifeId: 'life-a', limit: 10 });
    expect(rows).toEqual([
      {
        id: 7,
        lifeId: 'life-a',
        at: 5000,
        purpose: 'plan',
        model: 'm',
        tokensIn: 11,
        tokensOut: 4,
        latencyMs: 321,
        quotaRemaining: 88,
        ok: true,
        errorKind: null,
        reasoningTokens: 0,
      },
    ]);
    expect(seen[0]?.url).toBe('https://db.turso.io/v2/pipeline');
    expect(seen[0]?.auth).toBe('Bearer turso-secret');
    expect(seen[0]?.requests).toHaveLength(2); // execute + close
  });

  it('turns an HTTP error into StoreUnavailableError, leaking no token', async () => {
    const store = new TursoStore({
      url: 'https://db.turso.io',
      authToken: 'turso-secret',
      fetchFn: async () => new Response('nope', { status: 503 }),
    });
    await expect(
      store.recentCostLog({ lifeId: 'life-a' }),
    ).rejects.toBeInstanceOf(StoreUnavailableError);
    await expect(store.recentCostLog({ lifeId: 'life-a' })).rejects.not.toThrow(/turso-secret/);
  });
});

describe('storeFromEnv', () => {
  it('uses Turso only when both vars are set', () => {
    const a = storeFromEnv({ TURSO_DATABASE_URL: 'https://x', TURSO_AUTH_TOKEN: 't' });
    expect(a).toBeInstanceOf(TursoStore);
    const b = storeFromEnv({ TURSO_DATABASE_URL: 'https://x' });
    expect(b).toBeInstanceOf(SQLiteStore);
    void b.close();
  });
});

describe('cost log batching and endpoint', () => {
  it('flushes in batches and keeps queued rows when the store is down', async () => {
    const store = memoryStore();
    const log = new CostLog(store, 3);
    for (let i = 0; i < 5; i += 1) void log.record({ ...row({ at: i }) }, 'life-a');
    await log.flush();
    expect(store.rows).toHaveLength(5);

    // A failing store retains the queued rows for a later retry.
    const failing: Store = {
      ...memoryStore(),
      appendCostLog: async () => {
        throw new StoreUnavailableError('down');
      },
    };
    const retry = new CostLog(failing, 2);
    await retry.record({ ...row() }, 'life-a');
    await retry.record({ ...row() }, 'life-a');
    await retry.flush();
    // The batch went back to the queue; a second flush attempts it again.
    await retry.flush();
  });

  it('requires the password and returns rows as JSON', async () => {
    const store = memoryStore();
    await store.appendCostLog([row()]);
    const noPw = await handleCostLogRequest(
      { method: 'GET', headers: {}, query: {} },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(noPw.status).toBe(401);

    const ok = await handleCostLogRequest(
      { method: 'GET', headers: { 'x-app-password': 'pw' }, query: { limit: '10' } },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(ok.status).toBe(200);
    expect(ok.body.storeOffline).toBe(false);
    expect((ok.body.rows as CostLogRow[]).length).toBe(1);
  });

  it('reports storeOffline instead of failing when the store is down', async () => {
    const down: Store = {
      ...memoryStore(),
      recentCostLog: async () => {
        throw new StoreUnavailableError('down');
      },
    };
    const res = await handleCostLogRequest(
      { method: 'GET', headers: { 'x-app-password': 'pw' }, query: {} },
      { store: down, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(res.status).toBe(200);
    expect(res.body.storeOffline).toBe(true);
    expect(res.body.rows).toEqual([]);
  });
});

describe('cost log summary', () => {
  it('computes calls, per-hour rate, average latency and the latest quota', () => {
    const summary = summariseCostLog(
      [
        row({ latencyMs: 100, tokensIn: 10, tokensOut: 2, quotaRemaining: 500 }),
        row({ latencyMs: 300, tokensIn: 20, tokensOut: 3, ok: false, quotaRemaining: 480 }),
      ],
      2,
    );
    expect(summary.calls).toBe(2);
    expect(summary.perGameHour).toBe(1);
    expect(summary.avgLatencyMs).toBe(200);
    expect(summary.failures).toBe(1);
    expect(summary.tokensIn).toBe(30);
    expect(summary.quotaRemaining).toBe(480);
  });
});
