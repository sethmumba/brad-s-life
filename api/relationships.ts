// Thin Vercel wrapper for the relationship endpoint (step 8.3). Same handler
// the local dev server uses; the store is chosen from env (Turso in production).

import { handleRelationshipsRequest } from '../server/relationships.ts';
import { storeDeps, toHandlerRequest, toResponse } from '../server/vercel.ts';

export default async function handler(req: Request): Promise<Response> {
  const deps = await storeDeps();
  const result = await handleRelationshipsRequest(await toHandlerRequest(req), {
    store: deps.store,
    appPassword: deps.appPassword,
    defaultLifeId: deps.defaultLifeId,
  });
  return toResponse(result);
}
