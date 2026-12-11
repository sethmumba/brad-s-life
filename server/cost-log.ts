// Cost log: every LLM call through the Store (instruction.md step 6.3), plus
// the read endpoint the debug panel uses. No DOM, no Three.js.

import { clampLimit } from './store.ts';
import type { Store, CostLogRow } from './store.ts';
import { passwordMatches } from './auth.ts';

export interface CostLogRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  /** Query string part after `?`, e.g. `life=life-1&limit=50&since=...`. */
  query: Record<string, string | undefined>;
}

export interface CostLogDeps {
  store: Store;
  appPassword: string;
  /** Fallback life id when the query omits one. */
  defaultLifeId?: string;
}

export interface CostLogResponse {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

function header(headers: CostLogRequest['headers'], name: string): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

/** The fields a cost row needs; both `CostRecord` and a `CostLogRow` fit. */
export interface CostEntry {
  at: number;
  purpose: string;
  model?: string;
  ok: boolean;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  quotaRemaining?: number | null;
  errorKind?: string | null;
}

/** Turn a call record into a store row. */
export function toCostRow(record: CostEntry, lifeId: string): CostLogRow {
  return {
    lifeId,
    at: record.at,
    purpose: record.purpose,
    model: record.model ?? 'unknown',
    tokensIn: record.tokensIn,
    tokensOut: record.tokensOut,
    latencyMs: record.latencyMs,
    quotaRemaining: record.quotaRemaining ?? null,
    ok: record.ok,
    errorKind: record.errorKind ?? null,
  };
}

/**
 * Behind-the-proxy sink: append each call in small batches. A store failure
 * must never break the LLM reply, so this rejects nothing to the caller —
 * `handleLlmRequest` calls it fire-and-forget (see dev-server / api wrapper).
 */
export class CostLog {
  private readonly store: Store;
  private pending: CostLogRow[] = [];
  private flushing: Promise<void> | null = null;
  private readonly batchSize: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Wait this long after the last row before flushing a partial batch. */
  private readonly flushAfterMs: number;

  constructor(store: Store, batchSize = 25, flushAfterMs = 1500) {
    this.store = store;
    this.batchSize = batchSize;
    this.flushAfterMs = flushAfterMs;
  }

  get queued(): number {
    return this.pending.length;
  }

  /** Queue a row; flush now when the batch is full, else shortly after. */
  record(record: CostEntry, lifeId: string): Promise<void> | void {
    this.pending.push(toCostRow(record, lifeId));
    if (this.pending.length >= this.batchSize) return this.flush();
    if (!this.timer) {
      this.timer = setTimeout(() => {
        this.timer = null;
        void this.flush();
      }, this.flushAfterMs);
      // Never hold the process open just for a flush.
      this.timer.unref?.();
    }
  }

  async flush(): Promise<void> {
    if (this.flushing) await this.flushing;
    if (this.pending.length === 0) return;
    const batch = this.pending;
    this.pending = [];
    this.flushing = (async () => {
      try {
        await this.store.appendCostLog(batch);
      } catch {
        // Store offline: keep the rows queued for the next flush.
        this.pending.unshift(...batch);
      }
    })();
    await this.flushing;
    this.flushing = null;
  }
}

/** GET /api/cost-log?life=<id>&limit=<n>&since=<epoch ms> */
export async function handleCostLogRequest(
  request: CostLogRequest,
  deps: CostLogDeps,
): Promise<CostLogResponse> {
  if (!passwordMatches(deps.appPassword, header(request.headers, 'x-app-password'))) {
    return { status: 401, body: { error: 'unauthorized' } };
  }
  if (request.method !== 'GET') {
    return { status: 405, body: { error: 'method not allowed' }, headers: { allow: 'GET' } };
  }
  const lifeId = request.query.life ?? deps.defaultLifeId;
  if (!lifeId) return { status: 400, body: { error: 'missing life id' } };
  const rawLimit = Number(request.query.limit ?? '');
  const limit = Number.isFinite(rawLimit) ? clampLimit(rawLimit) : clampLimit(undefined);
  const since = Number(request.query.since ?? '');

  try {
    const rows = await deps.store.recentCostLog({
      lifeId,
      limit,
      ...(Number.isFinite(since) && since > 0 ? { since } : {}),
    });
    return { status: 200, body: { rows, storeOffline: false } };
  } catch {
    // Store unreachable or over its free limit: the game keeps running.
    return { status: 200, body: { rows: [], storeOffline: true } };
  }
}
