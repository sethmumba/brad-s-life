// Save endpoint (instruction.md step 7.6): the browser posts one life's save and
// reads it back later, so a game survives clearing the browser and resumes
// identically from the hosted store. Same rules as every /api route: password
// required, a store failure is a degraded answer (storeOffline) so the game
// keeps running and the browser keeps its local backup. No DOM, no Three.js.

import { passwordMatches } from './auth.ts';
import { StoreUnavailableError } from './store.ts';
import type { Store } from './store.ts';
import { MAX_LIFE_ID, MAX_SAVE_BYTES, normaliseSave } from '../sim/save.ts';
import type { SimSave } from '../sim/save.ts';

export interface SavesRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  /** Query string params for GET. */
  query?: Record<string, string | undefined>;
  /** Raw JSON body for POST, already size-limited by the transport. */
  body?: string;
}

export interface SavesDeps {
  store: Store;
  appPassword: string;
  /** Fallback life id when the request omits one. */
  defaultLifeId?: string;
}

export interface SavesResponse {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

function header(headers: SavesRequest['headers'], name: string): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * POST /api/saves (write a save), GET /api/saves?life=<id> (read it back).
 * The write is validated here and again inside `normaliseSave`, so a bad body
 * answers 400 and never reaches the table.
 */
export async function handleSavesRequest(
  request: SavesRequest,
  deps: SavesDeps,
): Promise<SavesResponse> {
  if (!passwordMatches(deps.appPassword, header(request.headers, 'x-app-password'))) {
    return { status: 401, body: { error: 'unauthorized' } };
  }
  if (request.method === 'POST') return writeSave(request, deps);
  if (request.method === 'GET') return readSave(request, deps);
  return {
    status: 405,
    body: { error: 'method not allowed' },
    headers: { allow: 'GET, POST' },
  };
}

function parseBody(
  raw: string,
  defaultLifeId: string | undefined,
): { save: SimSave } | { error: string } {
  if (raw.length > MAX_SAVE_BYTES) return { error: 'save too large' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { error: 'invalid json' };
  }
  if (!data || typeof data !== 'object') return { error: 'invalid body' };
  const body = data as { lifeId?: unknown; save?: unknown };
  // The body may carry the save directly or nested under `save`; the life id
  // is stamped here so a client can never write into another life by accident.
  const candidate = 'save' in body ? body.save : body;
  const lifeId =
    typeof body.lifeId === 'string' && body.lifeId.trim()
      ? body.lifeId.trim()
      : (defaultLifeId ?? '');
  if (!lifeId || lifeId.length > MAX_LIFE_ID) return { error: 'missing life id' };
  try {
    const raw = (candidate ?? {}) as Record<string, unknown>;
    return { save: normaliseSave({ ...raw, lifeId }) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'invalid save' };
  }
}

async function writeSave(request: SavesRequest, deps: SavesDeps): Promise<SavesResponse> {
  if ((request.body ?? '').length > MAX_SAVE_BYTES) {
    return { status: 413, body: { error: 'save too large' } };
  }
  const parsed = parseBody(request.body ?? '', deps.defaultLifeId);
  if ('error' in parsed) return { status: 400, body: { error: parsed.error } };
  try {
    await deps.store.saveGame({
      lifeId: parsed.save.lifeId,
      at: parsed.save.savedAt,
      data: JSON.stringify(parsed.save),
    });
    return { status: 200, body: { saved: true, storeOffline: false } };
  } catch (error) {
    if (error instanceof StoreUnavailableError) {
      return { status: 200, body: { saved: false, storeOffline: true } };
    }
    return {
      status: 400,
      body: { error: error instanceof Error ? error.message : 'invalid save' },
    };
  }
}

async function readSave(request: SavesRequest, deps: SavesDeps): Promise<SavesResponse> {
  const lifeId = request.query?.life ?? deps.defaultLifeId;
  if (!lifeId) return { status: 400, body: { error: 'missing life id' } };
  try {
    const row = await deps.store.loadSave(lifeId);
    if (!row) return { status: 200, body: { save: null, storeOffline: false } };
    // The stored JSON was validated on write; validate again on read so a row
    // edited by hand in the database is refused instead of trusted.
    const save = normaliseSave(JSON.parse(row.data));
    return { status: 200, body: { save, storeOffline: false } };
  } catch (error) {
    if (error instanceof StoreUnavailableError) {
      return { status: 200, body: { save: null, storeOffline: true } };
    }
    // Unreadable / invalid stored save: report it, do not crash the route.
    return { status: 200, body: { save: null, storeOffline: false, error: 'invalid save' } };
  }
}
