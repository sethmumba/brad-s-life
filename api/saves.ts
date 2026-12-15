// Thin Vercel wrapper for the save endpoint (step 7.6). Same handler the local
// dev server uses; the store is chosen from env (Turso in production).

import { handleSavesRequest } from '../server/saves.ts';
import { storeDeps, toHandlerRequest, toResponse } from '../server/vercel.ts';

export default async function handler(req: Request): Promise<Response> {
  const deps = await storeDeps();
  const result = await handleSavesRequest(await toHandlerRequest(req), {
    store: deps.store,
    appPassword: deps.appPassword,
    defaultLifeId: deps.defaultLifeId,
  });
  return toResponse(result);
}
