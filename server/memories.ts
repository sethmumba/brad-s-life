// Memory endpoint (instruction.md step 7.1): the browser posts memories in
// batches about once per game-hour and reads back a limited, recent slice.
// Same rules as every /api route: password required, store failure is a
// degraded answer (storeOffline) so the game keeps running and the browser
// keeps retrying. No DOM, no Three.js.

import { passwordMatches } from './auth.ts';
import {
  MAX_MEMORY_BATCH,
  StoreUnavailableError,
  clampMemoryLimit,
  normaliseMemoryInput,
} from './store.ts';
import type { MemoryRow, Store } from './store.ts';

export interface MemoriesRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  /** Query string params for GET. */
  query?: Record<string, string | undefined>;
  /** Raw JSON body for POST, already size-limited by the transport. */
  body?: string;
}

export interface MemoriesDeps {
  store: Store;
  appPassword: string;
  /** Fallback life id when the request omits one. */
  defaultLifeId?: string;
}

export interface MemoriesResponse {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

const MAX_BODY_BYTES = 512 * 1024;

function header(headers: MemoriesRequest['headers'], name: string): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

/** POST body: `{ lifeId?, memories: MemoryRow[] }` (lifeId falls back to default). */
function parseBatch(
  raw: string,
  defaultLifeId: string | undefined,
): { lifeId: string; rows: MemoryRow[] } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { error: 'invalid json' };
  }
  if (!data || typeof data !== 'object') return { error: 'invalid body' };
  const body = data as { lifeId?: unknown; memories?: unknown };
  const lifeId =
    typeof body.lifeId === 'string' && body.lifeId.trim()
      ? body.lifeId.trim()
      : (defaultLifeId ?? '');
  if (!lifeId) return { error: 'missing life id' };
  if (!Array.isArray(body.memories) || body.memories.length === 0) {
    return { error: 'no memories' };
  }
  if (body.memories.length > MAX_MEMORY_BATCH) return { error: 'batch too large' };
  const rows: MemoryRow[] = [];
  for (const item of body.memories) {
    // The batch carries only the payload; life id is set here so a client can
    // never write into another life by accident.
    if (!item || typeof item !== 'object') return { error: 'invalid memory' };
    const candidate = { ...(item as MemoryRow), lifeId };
    try {
      rows.push(normaliseMemoryInput(candidate));
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'invalid memory' };
    }
  }
  return { lifeId, rows };
}

/** POST /api/memories (save a batch), GET /api/memories (limited read). */
export async function handleMemoriesRequest(
  request: MemoriesRequest,
  deps: MemoriesDeps,
): Promise<MemoriesResponse> {
  if (!passwordMatches(deps.appPassword, header(request.headers, 'x-app-password'))) {
    return { status: 401, body: { error: 'unauthorized' } };
  }
  if (request.method === 'POST') return saveBatch(request, deps);
  if (request.method === 'GET') return readSlice(request, deps);
  return {
    status: 405,
    body: { error: 'method not allowed' },
    headers: { allow: 'GET, POST' },
  };
}

async function saveBatch(
  request: MemoriesRequest,
  deps: MemoriesDeps,
): Promise<MemoriesResponse> {
  if ((request.body ?? '').length > MAX_BODY_BYTES) {
    return { status: 413, body: { error: 'request body too large' } };
  }
  const parsed = parseBatch(request.body ?? '', deps.defaultLifeId);
  if ('error' in parsed) return { status: 400, body: { error: parsed.error } };

  try {
    await deps.store.appendMemories(parsed.rows);
    return { status: 200, body: { saved: parsed.rows.length, storeOffline: false } };
  } catch (error) {
    // Unavailable: tell the caller to keep the batch queued. A validation
    // failure is a 400 so the browser drops the bad row instead of retrying it.
    if (error instanceof StoreUnavailableError) {
      return { status: 200, body: { saved: 0, storeOffline: true } };
    }
    return {
      status: 400,
      body: { error: error instanceof Error ? error.message : 'invalid memory' },
    };
  }
}

async function readSlice(
  request: MemoriesRequest,
  deps: MemoriesDeps,
): Promise<MemoriesResponse> {
  const query = request.query ?? {};
  const lifeId = query.life ?? deps.defaultLifeId;
  if (!lifeId) return { status: 400, body: { error: 'missing life id' } };
  const rawLimit = Number(query.limit ?? '');
  const limit = clampMemoryLimit(Number.isFinite(rawLimit) ? rawLimit : undefined);
  const since = Number(query.since ?? '');
  const minImportance = Number(query.minImportance ?? '');
  const orderBy = query.order === 'importance' ? ('importance' as const) : undefined;

  try {
    const rows = await deps.store.queryMemories({
      lifeId,
      limit,
      ...(Number.isFinite(since) && since > 0 ? { since } : {}),
      ...(Number.isFinite(minImportance) && minImportance > 1 ? { minImportance } : {}),
      ...(orderBy ? { orderBy } : {}),
    });
    return { status: 200, body: { rows, storeOffline: false } };
  } catch {
    return { status: 200, body: { rows: [], storeOffline: true } };
  }
}
