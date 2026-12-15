// Thin Vercel wrapper. Vercel runs every file in the root `/api` folder as a
// serverless function, so this file only adapts the platform request to the
// plain handler in `/server`. No logic here (instruction.md step 6.2, 13.4).

import { handleLlmRequest } from '../server/llm-handler.ts';
import type { ProxyRequest } from '../server/llm-handler.ts';
import { configFromEnv } from '../server/proxy-config.ts';
import { firstHeaderValue, storeDeps, toHandlerRequest, toResponse } from '../server/vercel.ts';

export default async function handler(req: Request): Promise<Response> {
  const { config, ready, missing } = configFromEnv(process.env);
  if (!ready) {
    return toResponse({ status: 503, body: { error: 'server_not_configured', missing } });
  }
  const deps = await storeDeps();
  const request = await toHandlerRequest(req);
  const proxyRequest: ProxyRequest = {
    method: request.method,
    headers: request.headers,
    body: request.body ?? '',
    ip: firstHeaderValue(request.headers['x-forwarded-for']) ?? 'unknown',
  };
  const result = await handleLlmRequest(proxyRequest, {
    config,
    counters: deps.counters,
    onCall: (record) => {
      void deps.costLog.record(record, deps.defaultLifeId);
    },
  });
  return toResponse(result);
}
