// Thin Vercel wrapper for the relationship endpoint (step 8.3). Same handler
// the local dev server uses; the store is chosen from env (Turso in production).

import { handleRelationshipsRequest } from '../server/relationships.ts';
import { storeFromEnv } from '../server/turso-store.ts';

const store = storeFromEnv(process.env);
let migrated: Promise<void> | null = null;

export default async function handler(req: Request): Promise<Response> {
  if (!migrated) migrated = store.migrate().catch(() => {});
  const url = new URL(req.url);
  const query: Record<string, string | undefined> = {};
  url.searchParams.forEach((value, key) => {
    query[key] = value;
  });
  const body = req.method === 'POST' ? await req.text() : undefined;
  const result = await handleRelationshipsRequest(
    {
      method: req.method,
      headers: normalize(req.headers),
      query,
      ...(body === undefined ? {} : { body }),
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
