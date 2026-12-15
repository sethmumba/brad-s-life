// Local dev API server: the same router the production start script uses, on
// its own port. The browser reaches it through Vite's proxy (see
// vite.config.ts).

import { createServer } from 'node:http';
import { configFromEnv } from './proxy-config.ts';
import { MemoryCounters } from './llm-handler.ts';
import { CostLog } from './cost-log.ts';
import { handleApiRequest } from './api-router.ts';
import { storeFromEnv } from './turso-store.ts';

const PORT = Number(process.env.API_PORT ?? 8787);

const { config, ready, missing } = configFromEnv(process.env);
if (!ready) {
  console.error(`api dev server: not ready, missing/invalid: ${missing.join(', ')}`);
  console.error('api dev server: requests will answer 503 until .env is filled in.');
}

// Best-effort per-instance counters. The real budget lives in the mind layer.
const counters = new MemoryCounters();

// Persistence: Turso when configured, else the local SQLite file (step 6.3).
// A store that cannot open must not stop the server: calls still proxy and the
// cost log just reports itself offline.
const store = storeFromEnv(process.env);
const lifeId = process.env.LIFESIM_LIFE_ID ?? 'dev-life';
const costLog = new CostLog(store);
store.migrate().catch((error: unknown) => {
  console.error(`api dev server: store not ready (${String(error)}); cost log will queue.`);
});

const deps = { store, lifeId, appPassword: config.appPassword, llmConfig: config, ready, missing, counters, costLog };

createServer(async (req, res) => {
  // The dev server only answers /api/*; anything else is a 404.
  const handled = await handleApiRequest(req, res, deps);
  if (!handled) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
  }
}).listen(PORT, () => {
  console.log(`api dev server listening on http://localhost:${PORT} (POST /api/llm, GET /api/cost-log)`);
});
