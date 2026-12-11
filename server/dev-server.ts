// Small local dev server that serves the Vite client and runs the SAME request
// handler Vercel will run from `/api` (instruction.md step 6.2). Run it in a
// second terminal while `npm run dev` serves the client:
//
//   npm run dev:api
//
// The Vite dev server proxies `/api/*` here, so the browser sees one origin and
// no CORS setup is needed. Secrets come from `.env`, stay server-only, and are
// never printed.

import { createServer } from 'node:http';
import { configFromEnv } from './proxy-config.ts';
import { MemoryCounters, handleLlmRequest } from './llm-handler.ts';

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

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type,x-app-password',
      'access-control-allow-methods': 'POST,OPTIONS',
    });
    res.end();
    return;
  }

  if (!req.url?.startsWith('/api/llm')) {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'not_found' }));
    return;
  }

  if (!ready) {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'server_not_configured', missing }));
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
      headers: { ...req.headers } as Record<string, string | string[] | undefined>,
      body: Buffer.concat(chunks).toString('utf8'),
      ip: ip ?? req.socket.remoteAddress ?? 'unknown',
    },
    { config, counters },
  );

  res.writeHead(result.status, {
    'content-type': 'application/json',
    ...(result.headers ?? {}),
  });
  res.end(JSON.stringify(result.body));
}).listen(PORT, () => {
  console.log(`api dev server listening on http://localhost:${PORT} (POST /api/llm)`);
});
