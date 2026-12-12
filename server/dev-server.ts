import { createServer } from 'node:http';
import { configFromEnv } from './proxy-config.ts';
import { MemoryCounters, handleLlmRequest } from './llm-handler.ts';
import { CostLog, handleCostLogRequest } from './cost-log.ts';
import { handleMemoriesRequest } from './memories.ts';
import { handleRelationshipsRequest } from './relationships.ts';
import { handleSavesRequest } from './saves.ts';
import { storeFromEnv } from './turso-store.ts';

const PORT = Number(process.env.API_PORT ?? 8787);

const { config, ready, missing } = configFromEnv(process.env);
if (!ready) {
  console.error(`api dev server: not ready, missing/invalid: ${missing.join(', ')}`);
  console.error('api dev server: requests will answer 503 until .env is filled in.');
}

// Best-effort per-instance counters. The real budget lives in the mind layer.
const counters = new MemoryCounters();
// The client reaches this server through Vite's proxy (see vite.config.ts), so
// no CORS setup is needed; the OPTIONS branch below only helps a manual curl.

// Persistence: Turso when configured, else the local SQLite file (step 6.3).
// A store that cannot open must not stop the server: calls still proxy and the
// cost log just reports itself offline.
const store = storeFromEnv(process.env);
const lifeId = process.env.LIFESIM_LIFE_ID ?? 'dev-life';
const costLog = new CostLog(store);
store.migrate().catch((error: unknown) => {
  console.error(`api dev server: store not ready (${String(error)}); cost log will queue.`);
});

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type,x-app-password',
      'access-control-allow-methods': 'POST,GET,OPTIONS',
    });
    res.end();
    return;
  }

  if (!ready) {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'server_not_configured', missing }));
    return;
  }

  const headers = { ...req.headers } as Record<string, string | string[] | undefined>;

  if (url.pathname.startsWith('/api/memories')) {
    const query: Record<string, string | undefined> = {};
    url.searchParams.forEach((value, key) => {
      query[key] = value;
    });
    const body = req.method === 'POST' ? await readBody(req) : undefined;
    const result = await handleMemoriesRequest(
      {
        method: req.method ?? 'GET',
        headers,
        query,
        ...(body === undefined ? {} : { body }),
      },
      { store, appPassword: config.appPassword, defaultLifeId: lifeId },
    );
    res.writeHead(result.status, {
      'content-type': 'application/json',
      ...(result.headers ?? {}),
    });
    res.end(JSON.stringify(result.body));
    return;
  }

  if (url.pathname.startsWith('/api/relationships')) {
    const query: Record<string, string | undefined> = {};
    url.searchParams.forEach((value, key) => {
      query[key] = value;
    });
    const body = req.method === 'POST' ? await readBody(req) : undefined;
    const result = await handleRelationshipsRequest(
      {
        method: req.method ?? 'GET',
        headers,
        query,
        ...(body === undefined ? {} : { body }),
      },
      { store, appPassword: config.appPassword, defaultLifeId: lifeId },
    );
    res.writeHead(result.status, {
      'content-type': 'application/json',
      ...(result.headers ?? {}),
    });
    res.end(JSON.stringify(result.body));
    return;
  }

  if (url.pathname.startsWith('/api/saves')) {
    const query: Record<string, string | undefined> = {};
    url.searchParams.forEach((value, key) => {
      query[key] = value;
    });
    const body = req.method === 'POST' ? await readBody(req) : undefined;
    const result = await handleSavesRequest(
      {
        method: req.method ?? 'GET',
        headers,
        query,
        ...(body === undefined ? {} : { body }),
      },
      { store, appPassword: config.appPassword, defaultLifeId: lifeId },
    );
    res.writeHead(result.status, {
      'content-type': 'application/json',
      ...(result.headers ?? {}),
    });
    res.end(JSON.stringify(result.body));
    return;
  }

  if (url.pathname.startsWith('/api/cost-log')) {
    const query: Record<string, string | undefined> = {};
    url.searchParams.forEach((value, key) => {
      query[key] = value;
    });
    const result = await handleCostLogRequest(
      { method: req.method ?? 'GET', headers, query },
      { store, appPassword: config.appPassword, defaultLifeId: lifeId },
    );
    res.writeHead(result.status, {
      'content-type': 'application/json',
      ...(result.headers ?? {}),
    });
    res.end(JSON.stringify(result.body));
    return;
  }

  if (!url.pathname.startsWith('/api/llm')) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
    return;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
    // Keep the 256 kB guard: stop reading a runaway body.
    if (chunks.reduce((sum, part) => sum + part.length, 0) > 300 * 1024) break;
  }
  const forwarded = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();

  const result = await handleLlmRequest(
    {
      method: req.method ?? 'POST',
      headers,
      body: Buffer.concat(chunks).toString('utf8'),
      ip: ip ?? req.socket.remoteAddress ?? 'unknown',
    },
    {
      config,
      counters,
      onCall: (record) => {
        // Fire-and-forget: a store failure never blocks the reply.
        void costLog.record(record, lifeId);
      },
    },
  );

  res.writeHead(result.status, {
    'content-type': 'application/json',
    ...(result.headers ?? {}),
  });
  res.end(JSON.stringify(result.body));
}).listen(PORT, () => {
  console.log(`api dev server listening on http://localhost:${PORT} (POST /api/llm, GET /api/cost-log)`);
});

/** Read a request body once, capped, so a routed POST works the same as /api/llm. */
async function readBody(req: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
    if (chunks.reduce((sum, part) => sum + part.length, 0) > 300 * 1024) break;
  }
  return Buffer.concat(chunks).toString('utf8');
}
