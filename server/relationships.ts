// Relationship endpoint (instruction.md step 8.3): the browser posts the life's
// relationship scores and reads them back after a reload. Same rules as every
// /api route: the password is required, and a store failure is a degraded answer
// (`storeOffline`) so the game keeps running from its in-memory scores. No DOM,
// no Three.js.

import { passwordMatches } from './auth.ts';
import {
  MAX_RELATIONSHIP_LIMIT,
  StoreUnavailableError,
  clampRelationshipLimit,
  normaliseRelationshipInput,
} from './store.ts';
import type { RelationshipRow, Store } from './store.ts';

export interface RelationshipsRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  /** Query string params for GET. */
  query?: Record<string, string | undefined>;
  /** Raw JSON body for POST, already size-limited by the transport. */
  body?: string;
}

export interface RelationshipsDeps {
  store: Store;
  appPassword: string;
  /** Fallback life id when the request omits one. */
  defaultLifeId?: string;
}

export interface RelationshipsResponse {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

const MAX_BODY_BYTES = 64 * 1024;
const MAX_BATCH = MAX_RELATIONSHIP_LIMIT;

function header(headers: RelationshipsRequest['headers'], name: string): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

/** POST body: `{ lifeId?, relationships: { npcId, score, notes?, lastAt? }[] }`. */
function parseBatch(
  raw: string,
  defaultLifeId: string | undefined,
): { rows: RelationshipRow[] } | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { error: 'invalid json' };
  }
  if (!data || typeof data !== 'object') return { error: 'invalid body' };
  const body = data as { lifeId?: unknown; relationships?: unknown };
  const lifeId =
    typeof body.lifeId === 'string' && body.lifeId.trim()
      ? body.lifeId.trim()
      : (defaultLifeId ?? '');
  if (!lifeId) return { error: 'missing life id' };
  if (!Array.isArray(body.relationships) || body.relationships.length === 0) {
    return { error: 'no relationships' };
  }
  if (body.relationships.length > MAX_BATCH) return { error: 'batch too large' };
  const rows: RelationshipRow[] = [];
  for (const item of body.relationships) {
    if (!item || typeof item !== 'object') return { error: 'invalid relationship' };
    const raw = item as Partial<RelationshipRow>;
    // The life id is stamped here so a client can never write into another life.
    try {
      rows.push(
        normaliseRelationshipInput({
          lifeId,
          npcId: typeof raw.npcId === 'string' ? raw.npcId : '',
          score: typeof raw.score === 'number' ? raw.score : Number.NaN,
          notes: Array.isArray(raw.notes) ? raw.notes : [],
          lastAt: typeof raw.lastAt === 'number' ? raw.lastAt : 0,
        }),
      );
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'invalid relationship' };
    }
  }
  return { rows };
}

/** POST /api/relationships (upsert scores), GET /api/relationships (read them). */
export async function handleRelationshipsRequest(
  request: RelationshipsRequest,
  deps: RelationshipsDeps,
): Promise<RelationshipsResponse> {
  if (!passwordMatches(deps.appPassword, header(request.headers, 'x-app-password'))) {
    return { status: 401, body: { error: 'unauthorized' } };
  }
  if (request.method === 'POST') return saveBatch(request, deps);
  if (request.method === 'GET') return readScores(request, deps);
  return {
    status: 405,
    body: { error: 'method not allowed' },
    headers: { allow: 'GET, POST' },
  };
}

async function saveBatch(
  request: RelationshipsRequest,
  deps: RelationshipsDeps,
): Promise<RelationshipsResponse> {
  if ((request.body ?? '').length > MAX_BODY_BYTES) {
    return { status: 413, body: { error: 'request body too large' } };
  }
  const parsed = parseBatch(request.body ?? '', deps.defaultLifeId);
  if ('error' in parsed) return { status: 400, body: { error: parsed.error } };
  try {
    await deps.store.saveRelationships(parsed.rows);
    return { status: 200, body: { saved: parsed.rows.length, storeOffline: false } };
  } catch (error) {
    if (error instanceof StoreUnavailableError) {
      return { status: 200, body: { saved: 0, storeOffline: true } };
    }
    return {
      status: 400,
      body: { error: error instanceof Error ? error.message : 'invalid relationship' },
    };
  }
}

async function readScores(
  request: RelationshipsRequest,
  deps: RelationshipsDeps,
): Promise<RelationshipsResponse> {
  const query = request.query ?? {};
  const lifeId = query.life ?? deps.defaultLifeId;
  if (!lifeId) return { status: 400, body: { error: 'missing life id' } };
  const rawLimit = Number(query.limit ?? '');
  try {
    const rows = await deps.store.loadRelationships(
      lifeId,
      clampRelationshipLimit(Number.isFinite(rawLimit) ? rawLimit : undefined),
    );
    return { status: 200, body: { rows, storeOffline: false } };
  } catch {
    return { status: 200, body: { rows: [], storeOffline: true } };
  }
}
