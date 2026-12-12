import { describe, expect, it } from 'vitest';
import { handleSavesRequest } from '../server/saves.ts';
import { StoreUnavailableError } from '../server/store.ts';
import type { SaveRow, Store } from '../server/store.ts';
import { normaliseSave, SAVE_VERSION } from '../sim/save.ts';
import type { SimSave } from '../sim/save.ts';
import { SaveClient } from '../client/src/save-client.ts';

function fakeStore(): Store & { saves: Map<string, SaveRow> } {
  const saves = new Map<string, SaveRow>();
  return {
    saves,
    async migrate() {},
    async appendCostLog() {},
    async recentCostLog() {
      return [];
    },
    async appendMemories() {},
    async queryMemories() {
      return [];
    },
    async saveGame(row) {
      saves.set(row.lifeId, row);
    },
    async loadSave(lifeId) {
      return saves.get(lifeId) ?? null;
    },
    async saveRelationships() {},
    async loadRelationships() {
      return [];
    },
    async close() {},
  };
}

function makeSave(lifeId = 'life-a'): SimSave {
  return normaliseSave({
    version: SAVE_VERSION,
    lifeId,
    seed: 7,
    totalSeconds: 25_200,
    speed: 5,
    carBay: 'park_home',
    savedAt: 1_000,
    agent: {
      bodyX: -45,
      bodyZ: -13,
      needs: {
        hunger: 70,
        energy: 80,
        hygiene: 75,
        social: 60,
        fun: 55,
        bladder: 90,
        stress: 20,
        mood: 50,
        health: 90,
        money: 40,
      },
      foodStock: 3,
      ledger: { cash: 900, debt: 900 },
      action: null,
      pending: null,
      queue: [],
      history: [{ at: '07:00', kind: 'eat', targetId: 'fridge_home' }],
    },
  });
}

describe('save endpoint', () => {
  it('requires the password', async () => {
    const res = await handleSavesRequest(
      { method: 'GET', headers: {} },
      { store: fakeStore(), appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(res.status).toBe(401);
  });

  it('writes a save and reads it back', async () => {
    const store = fakeStore();
    const save = makeSave();
    const write = await handleSavesRequest(
      {
        method: 'POST',
        headers: { 'x-app-password': 'pw' },
        body: JSON.stringify({ save }),
      },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(write.status).toBe(200);
    expect(write.body.saved).toBe(true);

    const read = await handleSavesRequest(
      { method: 'GET', headers: { 'x-app-password': 'pw' }, query: { life: 'life-a' } },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(read.status).toBe(200);
    expect((read.body.save as SimSave).lifeId).toBe('life-a');
  });

  it('stamps the request life id onto the save, ignoring a body life id', async () => {
    const store = fakeStore();
    await handleSavesRequest(
      {
        method: 'POST',
        headers: { 'x-app-password': 'pw' },
        body: JSON.stringify({ save: makeSave('someone-else') }),
      },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(store.saves.get('life-a')?.lifeId).toBe('life-a');
  });

  it('rejects a malformed save with 400 and writes nothing', async () => {
    const store = fakeStore();
    const res = await handleSavesRequest(
      {
        method: 'POST',
        headers: { 'x-app-password': 'pw' },
        body: JSON.stringify({ save: { version: SAVE_VERSION } }),
      },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(res.status).toBe(400);
    expect(store.saves.size).toBe(0);
  });

  it('returns save: null when the life has never been saved', async () => {
    const res = await handleSavesRequest(
      { method: 'GET', headers: { 'x-app-password': 'pw' }, query: { life: 'life-x' } },
      { store: fakeStore(), appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(res.body.save).toBeNull();
  });

  it('reports storeOffline instead of failing when the store is down', async () => {
    const down: Store = {
      ...fakeStore(),
      saveGame: async () => {
        throw new StoreUnavailableError('down');
      },
      loadSave: async () => {
        throw new StoreUnavailableError('down');
      },
    };
    const write = await handleSavesRequest(
      { method: 'POST', headers: { 'x-app-password': 'pw' }, body: JSON.stringify({ save: makeSave() }) },
      { store: down, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(write.status).toBe(200);
    expect(write.body.storeOffline).toBe(true);
    const read = await handleSavesRequest(
      { method: 'GET', headers: { 'x-app-password': 'pw' } },
      { store: down, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(read.body.storeOffline).toBe(true);
  });
});

describe('SaveClient (browser)', () => {
  function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
    };
  }

  it('writes locally then to the server, and loads the local copy first', async () => {
    const storage = memoryStorage();
    let posted: unknown = null;
    const fetchFn = (async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') posted = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ saved: true, storeOffline: false }), { status: 200 });
    }) as unknown as typeof fetch;
    const client = new SaveClient({
      getPassword: () => 'pw',
      getLifeId: () => 'life-a',
      storage,
      fetchFn,
    });
    const save = makeSave();
    const result = await client.save(save);
    expect(result).toEqual({ local: true, remote: true });
    expect(client.local()?.lifeId).toBe('life-a');
    expect((posted as { lifeId: string }).lifeId).toBe('life-a');
  });

  it('keeps the local copy when the server write fails', async () => {
    const storage = memoryStorage();
    const client = new SaveClient({
      getPassword: () => 'pw',
      getLifeId: () => 'life-a',
      storage,
      fetchFn: (async () => {
        throw new Error('network');
      }) as unknown as typeof fetch,
    });
    const result = await client.save(makeSave());
    expect(result.local).toBe(true);
    expect(result.remote).toBe(false);
    expect(result.reason).toBe('network');
    expect(client.local()).not.toBeNull();
  });

  it('skips the server write while locked but still backs up locally', async () => {
    const storage = memoryStorage();
    const client = new SaveClient({
      getPassword: () => '',
      getLifeId: () => 'life-a',
      storage,
      fetchFn: (async () => {
        throw new Error('should not be called');
      }) as unknown as typeof fetch,
    });
    const result = await client.save(makeSave());
    expect(result).toEqual({ local: true, remote: false, reason: 'locked' });
  });

  it('a new life id reads its own storage key, not the old life', async () => {
    const storage = memoryStorage();
    let lifeId = 'life-a';
    const client = new SaveClient({
      getPassword: () => 'pw',
      getLifeId: () => lifeId,
      getStorageKey: () => `lifesim.save.${lifeId}`,
      storage,
      fetchFn: (async () => new Response(JSON.stringify({ saved: true }), { status: 200 })) as unknown as typeof fetch,
    });
    await client.save(makeSave('life-a'));
    expect(client.local()).not.toBeNull();
    lifeId = 'life-b';
    expect(client.local()).toBeNull();
  });
});
