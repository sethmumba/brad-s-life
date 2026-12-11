// Thin Vercel wrapper for the cost-log endpoint (step 6.3). Same handler the
// local dev server uses; the store is chosen from env (Turso in production).

import { handleCostLogRequest } from '../server/cost-log.ts';
import { storeFromEnv } from '../server/turso-store.ts';

const store = storeFromEnv(process.env);
let migrated: Promise<void> | null = null;

export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const query: Record<string, string | undefined> = {};
  url.searchParams.forEach((value, key) => {
    query[key] = value;
  });
  if (!migrated) migrated = store.migrate().catch(() => {});
  const result = await handleCostLogRequest(
    {
      method: req.method,
      headers: normalize(req.headers),
      query,
    },
    {
      store,
      appPassword: process.env.APP_ACCESS_PASSWORD ?? '',
      defaultLifeId: process.env.LIFESIM_LIFE_ID ?? 'main',
    },
  );
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { 'content-type': 'application/json', ...(result.headers ?? {}) },
  });
}

function normalize(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}
