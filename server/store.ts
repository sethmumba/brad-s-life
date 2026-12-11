// Persistent storage contract (instruction.md step 6.3). Everything that must
// survive a reload — the cost log now, memories/relationships/saves later —
// goes through one `Store` interface with two implementations behind it:
//  - SQLiteStore: a local file for development (node:sqlite, no dependency)
//  - TursoStore:  libSQL over HTTP for production (when TURSO_* env vars exist)
//
// Rules baked in here: every row carries a `life_id`; reads take a `LIMIT`;
// migrations are shared by both implementations; nothing depends on server
// memory for correctness.
//
// No Three.js, no DOM. The Turso path uses `fetch` so this stays testable and
// works on both Node and the Vercel runtime.

export type LifeId = string;

export interface CostLogRow {
  /** Monotonic id assigned by the store; absent when writing. */
  id?: number;
  lifeId: LifeId;
  /** Epoch ms. */
  at: number;
  /** 'plan' | 'decision' | 'dialogue' | 'reflection' | 'check' | … */
  purpose: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  /** x-quota-remaining when the provider sent it. */
  quotaRemaining: number | null;
  ok: boolean;
  errorKind: string | null;
  /** Completion tokens the model spent on hidden reasoning (subset of tokensOut). */
  reasoningTokens?: number;
}

export interface CostLogQuery {
  lifeId: LifeId;
  /** Only rows at or after this epoch ms. */
  since?: number;
  limit?: number;
}

export const DEFAULT_COST_LIMIT = 200;
export const MAX_COST_LIMIT = 1000;

export interface Store {
  /** Run pending migrations; safe to call more than once. */
  migrate(): Promise<void>;
  /** Append cost-log rows in one batch (fewer round trips on Turso). */
  appendCostLog(rows: readonly CostLogRow[]): Promise<void>;
  /** Recent rows, newest first, hard-capped by a LIMIT. */
  recentCostLog(query: CostLogQuery): Promise<CostLogRow[]>;
  close(): Promise<void>;
}

/** A store that is unreachable / over its limit. Callers fall back gracefully. */
export class StoreUnavailableError extends Error {
  constructor(message: string, options: { cause?: unknown } = {}) {
    super(message, options);
    this.name = 'StoreUnavailableError';
  }
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_COST_LIMIT;
  if (!Number.isFinite(limit) || limit <= 0) return DEFAULT_COST_LIMIT;
  return Math.min(Math.floor(limit), MAX_COST_LIMIT);
}

export { clampLimit };

/** Row as the store returns it (SQLite gives bigints for INTEGER sometimes). */
export interface RawCostRow {
  id: number | bigint;
  life_id: string;
  at: number | bigint;
  purpose: string;
  model: string;
  tokens_in: number | bigint;
  tokens_out: number | bigint;
  latency_ms: number | bigint;
  quota_remaining: number | bigint | null;
  ok: number | bigint;
  error_kind: string | null;
  /** Added by migration_2; rows written before it read as 0. */
  reasoning_tokens?: number | bigint | null;
}

export function fromRawCostRow(row: RawCostRow): CostLogRow {
  return {
    id: Number(row.id),
    lifeId: row.life_id,
    at: Number(row.at),
    purpose: row.purpose,
    model: row.model,
    tokensIn: Number(row.tokens_in),
    tokensOut: Number(row.tokens_out),
    latencyMs: Number(row.latency_ms),
    quotaRemaining: row.quota_remaining === null ? null : Number(row.quota_remaining),
    ok: Number(row.ok) === 1,
    errorKind: row.error_kind,
    reasoningTokens: Number(row.reasoning_tokens ?? 0),
  };
}

/** The migration list both implementations run, in order. Add to the end only. */
export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS cost_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     life_id TEXT NOT NULL,
     at INTEGER NOT NULL,
     purpose TEXT NOT NULL,
     model TEXT NOT NULL,
     tokens_in INTEGER NOT NULL,
     tokens_out INTEGER NOT NULL,
     latency_ms INTEGER NOT NULL,
     quota_remaining INTEGER,
     ok INTEGER NOT NULL,
     error_kind TEXT
   );
   CREATE INDEX IF NOT EXISTS idx_cost_log_life_at ON cost_log (life_id, at);`,
  // Migration 2 (step 6.6): the provider's reasoning tokens, so a call that
  // burns its budget thinking is visible in the cost log.
  `ALTER TABLE cost_log ADD COLUMN reasoning_tokens INTEGER NOT NULL DEFAULT 0;`,
];
