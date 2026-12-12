import { afterEach, describe, expect, it } from 'vitest';
import { handleMemoriesRequest } from '../server/memories.ts';
import { handleCostLogRequest } from '../server/cost-log.ts';
import { StoreUnavailableError, clampMemoryLimit } from '../server/store.ts';
import type { MemoryRow, Store } from '../server/store.ts';
import { MemorySync } from '../client/src/memory-sync.ts';

function fakeStore(): Store & { memories: MemoryRow[] } {
  const memories: MemoryRow[] = [];
  const saves = new Map<string, { at: number; data: string }>();
  let nextId = 1;
  return {
    memories,
    async migrate() {},
    async appendCostLog() {},
    async recentCostLog() {
      return [];
    },
    async appendMemories(batch) {
      for (const entry of batch) memories.push({ ...entry, id: nextId++ });
    },
    async queryMemories(query) {
      return memories
        .filter((m) => m.lifeId === query.lifeId && (query.since === undefined || m.at >= query.since))
        .sort((a, b) => b.at - a.at)
        .slice(0, clampMemoryLimit(query.limit));
    },
    async saveGame(row) {
      saves.set(row.lifeId, { at: row.at, data: row.data });
    },
    async loadSave(lifeId) {
      const row = saves.get(lifeId);
      return row ? { lifeId, at: row.at, data: row.data } : null;
    },
    async saveRelationships() {},
    async loadRelationships() {
      return [];
    },
    async close() {},
  };
}

const draft = (overrides: Partial<MemoryRow> = {}): MemoryRow => ({
  lifeId: 'life-a',
  at: 1000,
  text: 'Alex paid the rent',
  importance: 7,
  type: 'event',
  people: [],
  places: [],
  ...overrides,
});

describe('memory endpoint', () => {
  it('requires the password', async () => {
    const res = await handleMemoriesRequest(
      { method: 'GET', headers: {}, query: {} },
      { store: fakeStore(), appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(res.status).toBe(401);
  });

  it('saves a batch for the default life and reads it back', async () => {
    const store = fakeStore();
    const save = await handleMemoriesRequest(
      {
        method: 'POST',
        headers: { 'x-app-password': 'pw' },
        body: JSON.stringify({ memories: [draft({ text: 'one' }), draft({ text: 'two' })] }),
      },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(save.status).toBe(200);
    expect(save.body).toEqual({ saved: 2, storeOffline: false });

    const read = await handleMemoriesRequest(
      { method: 'GET', headers: { 'x-app-password': 'pw' }, query: { limit: '10' } },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(read.status).toBe(200);
    expect((read.body.rows as MemoryRow[])).toHaveLength(2);
  });

  it('stamps the request life id onto every row, ignoring a body life id', async () => {
    const store = fakeStore();
    await handleMemoriesRequest(
      {
        method: 'POST',
        headers: { 'x-app-password': 'pw' },
        body: JSON.stringify({ lifeId: 'life-a', memories: [draft({ lifeId: 'someone-else', at: 1 })] }),
      },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(store.memories[0]?.lifeId).toBe('life-a');
  });

  it('rejects a malformed batch with 400 and writes nothing', async () => {
    const store = fakeStore();
    const res = await handleMemoriesRequest(
      {
        method: 'POST',
        headers: { 'x-app-password': 'pw' },
        body: JSON.stringify({ memories: [draft({ importance: 42 })] }),
      },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(res.status).toBe(400);
    expect(store.memories).toHaveLength(0);
  });

  it('reports storeOffline instead of failing when the store is down', async () => {
    const down: Store = { ...fakeStore(), appendMemories: async () => {
      throw new StoreUnavailableError('down');
    } };
    const res = await handleMemoriesRequest(
      {
        method: 'POST',
        headers: { 'x-app-password': 'pw' },
        body: JSON.stringify({ memories: [draft()] }),
      },
      { store: down, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(res.status).toBe(200);
    expect(res.body.storeOffline).toBe(true);
  });

  it('allows only GET and POST', async () => {
    const res = await handleMemoriesRequest(
      { method: 'DELETE', headers: { 'x-app-password': 'pw' } },
      { store: fakeStore(), appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(res.status).toBe(405);
  });
});

describe('MemorySync (browser pipeline)', () => {
  const syncs: MemorySync[] = [];
  afterEach(() => {
    for (const sync of syncs.splice(0)) sync.dispose();
  });

  function make(fetchFn: typeof fetch): MemorySync {
    const sync = new MemorySync({ getPassword: () => 'pw', fetchFn });
    syncs.push(sync);
    return sync;
  }

  it('caches new memories and saves them in a batch', async () => {
    const posted: Array<{ lifeId?: string; memories: unknown[] }> = [];
    const fetchFn = (async (_url: string, init: RequestInit) => {
      posted.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ saved: 2, storeOffline: false }), { status: 200 });
    }) as unknown as typeof fetch;

    const sync = make(fetchFn);
    sync.add({ at: 1, text: 'first', importance: 3, type: 'event' });
    sync.add({ at: 2, text: 'second', importance: 5, type: 'event' });
    expect(sync.recent().map((m) => m.text)).toEqual(['first', 'second']);
    await sync.flush();

    expect(posted).toHaveLength(1);
    expect(posted[0]?.memories).toHaveLength(2);
    expect(sync.pending).toBe(0);
    expect(sync.stats.saved).toBe(2);
    // No life id is sent: the server stamps its configured default.
    expect(posted[0]?.lifeId).toBeUndefined();
  });

  it('keeps everything queued while locked (no password) and sends on unlock', async () => {
    let password = '';
    let calls = 0;
    const fetchFn = (async () => {
      calls += 1;
      return new Response(JSON.stringify({ saved: 1 }), { status: 200 });
    }) as unknown as typeof fetch;
    const sync = new MemorySync({ getPassword: () => password, fetchFn });
    syncs.push(sync);
    sync.add({ at: 1, text: 'held', importance: 4, type: 'event' });
    await sync.flush();
    expect(calls).toBe(0);
    expect(sync.pending).toBe(1);

    password = 'pw';
    await sync.flush();
    expect(sync.pending).toBe(0);
  });

  it('retries a failed save without losing the memory', async () => {
    let attempt = 0;
    const fetchFn = (async () => {
      attempt += 1;
      if (attempt === 1) throw new Error('network down');
      return new Response(JSON.stringify({ saved: 1, storeOffline: false }), { status: 200 });
    }) as unknown as typeof fetch;

    const sync = make(fetchFn);
    sync.add({ at: 1, text: 'survive the outage', importance: 6, type: 'event' });
    await sync.flush();
    expect(sync.pending).toBe(1); // still queued after the failure
    expect(sync.stats.failures).toBe(1);
    expect(sync.stats.lastError).toBe('network');

    await sync.flush();
    expect(sync.pending).toBe(0);
    expect(sync.stats.saved).toBe(1);
    expect(sync.recent()[0]?.text).toBe('survive the outage');
  });

  it('keeps the batch when the store reports itself offline', async () => {
    const fetchFn = (async () =>
      new Response(JSON.stringify({ saved: 0, storeOffline: true }), { status: 200 })) as unknown as typeof fetch;
    const sync = make(fetchFn);
    sync.add({ at: 1, text: 'queued', importance: 3, type: 'event' });
    await sync.flush();
    expect(sync.pending).toBe(1);
    expect(sync.stats.lastError).toBe('store offline');
  });

  it('drops a batch refused as invalid (400) instead of retrying forever', async () => {
    const fetchFn = (async () => new Response('bad', { status: 400 })) as unknown as typeof fetch;
    const sync = make(fetchFn);
    sync.add({ at: 1, text: 'bad row', importance: 3, type: 'event' });
    await sync.flush();
    expect(sync.pending).toBe(0);
  });

  it('bounds the recent cache and produces a copy', () => {
    const small = new MemorySync({
      getPassword: () => '',
      cacheSize: 3,
      fetchFn: (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch,
    });
    syncs.push(small);
    for (let i = 0; i < 5; i += 1) small.add({ at: i, text: `m${i}`, importance: 1, type: 'event' });
    expect(small.recent().map((m) => m.text)).toEqual(['m2', 'm3', 'm4']);
  });
});

describe('memory endpoint stays separate from the cost log', () => {
  it('does not accept a memory through /api/cost-log', async () => {
    const store = fakeStore();
    const res = await handleCostLogRequest(
      { method: 'POST', headers: { 'x-app-password': 'pw' }, query: {} },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(res.status).toBe(405);
  });
});
