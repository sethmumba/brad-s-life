// Manual check for step 7.1: does a memory survive a failing store and land
// once the store is back? Uses the real HTTP handler + a store whose append
// fails on the first call. Not in the test suite.

import { handleMemoriesRequest } from '../server/memories.ts';
import { MemorySync } from '../client/src/memory-sync.ts';
import { StoreUnavailableError } from '../server/store.ts';

const saved = [];
let down = true;

const store = {
  async migrate() {},
  async appendCostLog() {},
  async recentCostLog() {
    return [];
  },
  async appendMemories(batch) {
    if (down) throw new StoreUnavailableError('simulated outage');
    for (const row of batch) saved.push(row);
  },
  async queryMemories() {
    return saved;
  },
  async close() {},
};

const fetchFn = async (_url, init) => {
  const body = JSON.parse(String(init.body));
  const result = await handleMemoriesRequest(
    { method: 'POST', headers: { 'x-app-password': 'pw' }, body: JSON.stringify(body) },
    { store, appPassword: 'pw', defaultLifeId: 'dev-life' },
  );
  return new Response(JSON.stringify(result.body), { status: result.status });
};

const sync = new MemorySync({ getPassword: () => 'pw', fetchFn, retryBaseMs: 1000 });
sync.add({ at: Date.now(), text: 'Alex paid the rent', importance: 8, type: 'event' });

await sync.flush();
console.log(`after outage: queued ${sync.pending}, saved ${saved.length}, error "${sync.stats.lastError}"`);

down = false;
await sync.flush();
console.log(`after recovery: queued ${sync.pending}, saved ${saved.length}, lifeId ${saved[0]?.lifeId}`);
console.log(saved[0]?.text);
sync.dispose();
