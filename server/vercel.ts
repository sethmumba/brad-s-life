// Shared Vercel adapter (instruction.md step 13.4). Every file in `/api` is a
// serverless function, so each one only converts the platform `Request` into
// the plain shape the handlers in `/server` already take, and the handler's
// result back into a `Response`. No API logic lives here.
//
// The store is built once per function instance and migrated lazily. A store
// that cannot open must never crash the function: handlers then answer
// `storeOffline` (or 503) and the browser keeps its queue, exactly as it does
// when the store is down locally.

import { CostLog } from './cost-log.ts';
import { MemoryCounters } from './llm-handler.ts';
import { StoreUnavailableError } from './store.ts';
import type { Store } from './store.ts';
import { storeFromEnv } from './turso-store.ts';
import type { Env } from './config.ts';

export interface HandlerRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | undefined>;
  body?: string;
}

export interface HandlerResult {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

export interface StoreDeps {
  store: Store;
  costLog: CostLog;
  appPassword: string;
  defaultLifeId: string;
  counters: MemoryCounters;
}

/** A store that is not there: every call fails the way an offline store does. */
function offlineStore(): Store {
  const fail = async (): Promise<never> => {
    throw new StoreUnavailableError('store not configured');
  };
  return {
    migrate: async () => {},
    appendCostLog: fail,
    recentCostLog: fail,
    appendMemories: fail,
    queryMemories: fail,
    saveGame: fail,
    loadSave: fail,
    saveRelationships: fail,
    loadRelationships: fail,
    close: async () => {},
  };
}

let cached: Promise<StoreDeps> | null = null;

/** The store, cost log and access password for this function instance. */
export function storeDeps(env: Env = process.env): Promise<StoreDeps> {
  cached ??= buildDeps(env);
  return cached;
}

/** Test hook: close and forget the instance so a new env takes effect. */
export async function resetStoreDeps(): Promise<void> {
  const previous = cached;
  cached = null;
  if (!previous) return;
  try {
    await (await previous).store.close();
  } catch {
    // Nothing to close.
  }
}

async function buildDeps(env: Env): Promise<StoreDeps> {
  let store: Store;
  try {
    store = storeFromEnv(env);
  } catch {
    store = offlineStore();
  }
  const costLog = new CostLog(store);
  try {
    await store.migrate();
  } catch {
    // Handlers report the store as offline; the game keeps running.
  }
  return {
    store,
    costLog,
    appPassword: env.APP_ACCESS_PASSWORD?.trim() ?? '',
    defaultLifeId: env.LIFESIM_LIFE_ID ?? 'main',
    counters: new MemoryCounters(),
  };
}

/** Platform request → the plain request shape every handler takes. */
export async function toHandlerRequest(req: Request): Promise<HandlerRequest> {
  const query: Record<string, string | undefined> = {};
  new URL(req.url).searchParams.forEach((value, key) => {
    query[key] = value;
  });
  const headers: Record<string, string> = {};
  req.headers.forEach((value, key) => {
    headers[key] = value;
  });
  const body =
    req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH'
      ? await req.text()
      : undefined;
  return { method: req.method, headers, query, ...(body === undefined ? {} : { body }) };
}

/** Handler result → platform response. */
export function toResponse(result: HandlerResult): Response {
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { 'content-type': 'application/json', ...(result.headers ?? {}) },
  });
}

/** First value of a comma-separated forwarded header (`x-forwarded-for`). */
export function firstHeaderValue(
  value: string | string[] | undefined,
): string | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  return first?.split(',')[0]?.trim() || undefined;
}
