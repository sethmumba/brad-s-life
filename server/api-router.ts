// One router for every `/api/*` path. The dev server and the production start
// script both call it, so local and deployed requests run the same code as the
// thin Vercel wrappers in `/api` (instruction.md step 13.3). No DOM, no
// Three.js, no provider details.

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { CostLog } from './cost-log.ts';
import { handleCostLogRequest } from './cost-log.ts';
import type { MemoryCounters, ProxyConfig, ProxyRequest } from './llm-handler.ts';
import { handleLlmRequest } from './llm-handler.ts';
import { handleMemoriesRequest } from './memories.ts';
import { handleRelationshipsRequest } from './relationships.ts';
import { handleSavesRequest } from './saves.ts';
import type { Store } from './store.ts';

export interface ApiRouteDeps {
  store: Store;
  lifeId: string;
  appPassword: string;
  llmConfig: ProxyConfig;
  /** False when `.env` is incomplete; every request answers 503. */
  ready: boolean;
  missing: string[];
  counters: MemoryCounters;
  costLog: CostLog;
}

const MAX_BODY_BYTES = 300 * 1024;

/**
 * Answer one request. Returns false when the path is not `/api/*`, so the
 * caller can serve static files instead.
 */
export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
  deps: ApiRouteDeps,
): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (!url.pathname.startsWith('/api')) return false;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type,x-app-password',
      'access-control-allow-methods': 'POST,GET,OPTIONS',
    });
    res.end();
    return true;
  }

  if (!deps.ready) {
    send(res, 503, { error: 'server_not_configured', missing: deps.missing });
    return true;
  }

  const headers = { ...req.headers } as Record<string, string | string[] | undefined>;
  const query: Record<string, string | undefined> = {};
  url.searchParams.forEach((value, key) => {
    query[key] = value;
  });
  const method = req.method ?? 'GET';
  const shared = { store: deps.store, appPassword: deps.appPassword, defaultLifeId: deps.lifeId };

  if (url.pathname.startsWith('/api/memories')) {
    const body = method === 'POST' ? await readBody(req) : undefined;
    const result = await handleMemoriesRequest(
      { method, headers, query, ...(body === undefined ? {} : { body }) },
      shared,
    );
    send(res, result.status, result.body, result.headers);
    return true;
  }

  if (url.pathname.startsWith('/api/relationships')) {
    const body = method === 'POST' ? await readBody(req) : undefined;
    const result = await handleRelationshipsRequest(
      { method, headers, query, ...(body === undefined ? {} : { body }) },
      shared,
    );
    send(res, result.status, result.body, result.headers);
    return true;
  }

  if (url.pathname.startsWith('/api/saves')) {
    const body = method === 'POST' ? await readBody(req) : undefined;
    const result = await handleSavesRequest(
      { method, headers, query, ...(body === undefined ? {} : { body }) },
      shared,
    );
    send(res, result.status, result.body, result.headers);
    return true;
  }

  if (url.pathname.startsWith('/api/cost-log')) {
    const result = await handleCostLogRequest({ method, headers, query }, shared);
    send(res, result.status, result.body, result.headers);
    return true;
  }

  if (!url.pathname.startsWith('/api/llm')) {
    send(res, 404, { error: 'not_found' });
    return true;
  }

  const forwarded = req.headers['x-forwarded-for'];
  const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  const proxyRequest: ProxyRequest = {
    method,
    headers,
    body: await readBody(req),
    ip: ip ?? req.socket.remoteAddress ?? 'unknown',
  };
  const result = await handleLlmRequest(proxyRequest, {
    config: deps.llmConfig,
    counters: deps.counters,
    onCall: (record) => {
      // Fire-and-forget: a store failure never blocks the reply.
      void deps.costLog.record(record, deps.lifeId);
    },
  });
  send(res, result.status, result.body, result.headers);
  return true;
}

function send(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers?: Record<string, string>,
): void {
  res.writeHead(status, { 'content-type': 'application/json', ...(headers ?? {}) });
  res.end(JSON.stringify(body));
}

/** Read a request body once, capped, so a runaway body cannot exhaust memory. */
async function readBody(req: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer);
    chunks.push(buffer);
    total += buffer.length;
    if (total > MAX_BODY_BYTES) break;
  }
  return Buffer.concat(chunks).toString('utf8');
}
