// Thin Vercel wrapper. Vercel runs every file in the root `/api` folder as a
// serverless function, so this file only adapts the platform request to the
// plain handler in `/server`. No logic here (instruction.md step 6.2).

import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleLlmRequest } from '../server/llm-handler.ts';
import type { ProxyRequest } from '../server/llm-handler.ts';
import { configFromEnv } from '../server/proxy-config.ts';
import { CostLog } from '../server/cost-log.ts';
import { storeFromEnv } from '../server/turso-store.ts';

// The store is picked from env once per instance; migrate lazily.
const store = storeFromEnv(process.env);
let migrated: Promise<void> | null = null;
const costLog = new CostLog(store);
const lifeId = process.env.LIFESIM_LIFE_ID ?? 'main';

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const { config, ready, missing } = configFromEnv(process.env);
  if (!ready) {
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'server_not_configured', missing }));
    return;
  }
  if (!migrated) migrated = store.migrate().catch(() => {});
  const body = await readBody(req);
  const proxyRequest: ProxyRequest = {
    method: req.method ?? 'POST',
    headers: { ...req.headers } as Record<string, string | string[] | undefined>,
    body,
    ip: firstHeaderValue(req.headers['x-forwarded-for']) ?? req.socket.remoteAddress ?? 'unknown',
  };
  const result = await handleLlmRequest(proxyRequest, {
    config,
    onCall: (record) => {
      void costLog.record(record, lifeId);
    },
  });
  res.statusCode = result.status;
  res.setHeader('content-type', 'application/json');
  for (const [name, value] of Object.entries(result.headers ?? {})) res.setHeader(name, value);
  res.end(JSON.stringify(result.body));
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first?.split(',')[0]?.trim() || undefined;
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
  }
  return Buffer.concat(chunks).toString('utf8');
}
