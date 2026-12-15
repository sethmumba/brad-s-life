// Production server: serves the built client from `dist/` and answers `/api/*`
// through the same router the dev server uses (instruction.md step 13.3).
// No Vite, no dev dependencies, no provider details.

import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApiRequest } from './api-router.ts';
import { configFromEnv } from './proxy-config.ts';
import { CostLog } from './cost-log.ts';
import { MemoryCounters } from './llm-handler.ts';
import { createStaticHandler } from './static.ts';
import { storeFromEnv } from './turso-store.ts';

const DIST = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const PORT = Number(process.env.PORT ?? process.env.API_PORT ?? 8787);

const { config, ready, missing } = configFromEnv(process.env);
if (!ready) {
  console.error(`start: not ready, missing/invalid: ${missing.join(', ')}`);
  console.error('start: API requests will answer 503 until .env is filled in.');
}

// Persistence: Turso when configured, else the local SQLite file (step 6.3).
// A store that cannot open must not stop the server: calls still proxy and the
// cost log just reports itself offline.
const store = storeFromEnv(process.env);
const lifeId = process.env.LIFESIM_LIFE_ID ?? 'main';
const costLog = new CostLog(store);
store.migrate().catch((error: unknown) => {
  console.error(`start: store not ready (${String(error)}); cost log will queue.`);
});

const deps = {
  store,
  lifeId,
  appPassword: config.appPassword,
  llmConfig: config,
  ready,
  missing,
  counters: new MemoryCounters(),
  costLog,
};
const serveStatic = createStaticHandler(DIST);

createServer(async (req, res) => {
  if (await handleApiRequest(req, res, deps)) return;
  await serveStatic(req, res);
}).listen(PORT, () => {
  console.log(`start: LifeSim on http://localhost:${PORT} (serving ${DIST})`);
});
