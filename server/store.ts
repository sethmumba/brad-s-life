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

/** A memory row (instruction.md step 7.1). `id` is assigned by the store. */
export interface MemoryRow {
  id?: number;
  lifeId: LifeId;
  /** Epoch ms, the sim/game time the memory is about. */
  at: number;
  text: string;
  /** 1 (trivial) … 10 (life-changing). */
  importance: number;
  /** Free-form kind: 'event' | 'reflection' | 'conversation' | … */
  type: string;
  /** Related person names/ids. */
  people: string[];
  /** Related place ids. */
  places: string[];
}

export interface MemoryQuery {
  lifeId: LifeId;
  /** Hard row cap; defaults to DEFAULT_MEMORY_LIMIT and never exceeds MAX. */
  limit?: number;
  /** Only memories at or after this epoch ms. */
  since?: number;
  /** Only memories at least this important (1–10). */
  minImportance?: number;
  /**
   * Which index to walk (step 7.3 retrieval reads both slices):
   * 'recent' (default) → `(life_id, at)`, 'importance' → `(life_id, importance)`.
   */
  orderBy?: 'recent' | 'importance';
}

/** The ORDER BY for a query, matching one of the two memory indexes. */
export function memoryOrderBy(orderBy: MemoryQuery['orderBy']): string {
  return orderBy === 'importance'
    ? 'importance DESC, at DESC, id DESC'
    : 'at DESC, id DESC';
}

export const DEFAULT_MEMORY_LIMIT = 200;
export const MAX_MEMORY_LIMIT = 1000;
export const MAX_MEMORY_TEXT = 2000;
export const MAX_MEMORY_BATCH = 200;

export function clampMemoryLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_MEMORY_LIMIT;
  if (!Number.isFinite(limit) || limit <= 0) return DEFAULT_MEMORY_LIMIT;
  return Math.min(Math.floor(limit), MAX_MEMORY_LIMIT);
}

function stringList(value: unknown, field: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new TypeError(`memory ${field} must be a list`);
  return value.map((item) => {
    if (typeof item !== 'string') throw new TypeError(`memory ${field} must hold strings`);
    return item.trim();
  }).filter((item) => item.length > 0);
}

/**
 * Validate a memory at the trust boundary and return a clean copy. Both store
 * implementations and the HTTP handler run it, so a malformed row can never
 * reach the table (CLAUDE.md §2.3: validate everything from outside).
 */
export function normaliseMemoryInput(input: MemoryRow): MemoryRow {
  if (!input || typeof input !== 'object') throw new TypeError('memory must be an object');
  const lifeId = typeof input.lifeId === 'string' ? input.lifeId.trim() : '';
  if (!lifeId) throw new TypeError('memory needs a life id');
  if (!Number.isFinite(input.at)) throw new TypeError('memory needs a timestamp');
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text) throw new TypeError('memory text is empty');
  if (text.length > MAX_MEMORY_TEXT) throw new TypeError('memory text is too long');
  const importance = input.importance;
  if (!Number.isInteger(importance) || importance < 1 || importance > 10) {
    throw new TypeError('memory importance must be a whole number 1–10');
  }
  const type = typeof input.type === 'string' ? input.type.trim() : '';
  if (!type || type.length > 32) throw new TypeError('memory type missing or too long');
  return {
    lifeId,
    at: Math.trunc(input.at),
    text,
    importance,
    type,
    people: stringList(input.people, 'people'),
    places: stringList(input.places, 'places'),
  };
}

/**
 * One life's relationship with one person (step 8.3). `score` is -100..100;
 * notes are the newest few, newline-joined (they are sentences, so commas are
 * common and unsafe as a separator).
 */
export interface RelationshipRow {
  lifeId: LifeId;
  npcId: string;
  score: number;
  notes: string[];
  /** Epoch ms of the last interaction; 0 when there has never been one. */
  lastAt: number;
}

export const DEFAULT_RELATIONSHIP_LIMIT = 50;
export const MAX_RELATIONSHIP_LIMIT = 200;
export const MAX_RELATIONSHIP_ID = 64;
/** Same caps as `sim/relationships.ts`, so a stored row can never be longer. */
const MAX_RELATIONSHIP_NOTES = 20;
const MAX_RELATIONSHIP_NOTE = 120;

export function clampRelationshipLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_RELATIONSHIP_LIMIT;
  if (!Number.isFinite(limit) || limit <= 0) return DEFAULT_RELATIONSHIP_LIMIT;
  return Math.min(Math.floor(limit), MAX_RELATIONSHIP_LIMIT);
}

/** Validate a relationship at the trust boundary and return a clean copy. */
export function normaliseRelationshipInput(input: RelationshipRow): RelationshipRow {
  if (!input || typeof input !== 'object') throw new TypeError('relationship must be an object');
  const lifeId = typeof input.lifeId === 'string' ? input.lifeId.trim() : '';
  if (!lifeId) throw new TypeError('relationship needs a life id');
  const npcId = typeof input.npcId === 'string' ? input.npcId.trim() : '';
  if (!npcId || npcId.length > MAX_RELATIONSHIP_ID) {
    throw new TypeError('relationship npc id missing or too long');
  }
  if (!Number.isFinite(input.score)) throw new TypeError('relationship score must be a number');
  const score = Math.min(100, Math.max(-100, Math.round(input.score)));
  if (!Number.isFinite(input.lastAt)) throw new TypeError('relationship needs a timestamp');
  const notes = stringList(input.notes, 'notes')
    .map((note) => note.slice(0, MAX_RELATIONSHIP_NOTE))
    .slice(-MAX_RELATIONSHIP_NOTES);
  return { lifeId, npcId, score, lastAt: Math.trunc(input.lastAt), notes };
}

export interface Store {
  /** Run pending migrations; safe to call more than once. */
  migrate(): Promise<void>;
  /** Append cost-log rows in one batch (fewer round trips on Turso). */
  appendCostLog(rows: readonly CostLogRow[]): Promise<void>;
  /** Recent rows, newest first, hard-capped by a LIMIT. */
  recentCostLog(query: CostLogQuery): Promise<CostLogRow[]>;
  /** Append memories in one batch; the whole batch is validated first. */
  appendMemories(rows: readonly MemoryRow[]): Promise<void>;
  /** Limited memory query, newest first, optionally filtered. */
  queryMemories(query: MemoryQuery): Promise<MemoryRow[]>;
  /** Upsert one life's save (step 7.6). The JSON is validated by the caller. */
  saveGame(row: SaveRow): Promise<void>;
  /** The life's latest save, or null when it has never been saved. */
  loadSave(lifeId: LifeId): Promise<SaveRow | null>;
  /** Upsert relationship scores for one life (step 8.3). */
  saveRelationships(rows: readonly RelationshipRow[]): Promise<void>;
  /** A life's relationships, strongest first, hard-capped by a LIMIT. */
  loadRelationships(lifeId: LifeId, limit?: number): Promise<RelationshipRow[]>;
  close(): Promise<void>;
}

/**
 * One life's save, as the store keeps it (step 7.6). `data` is the JSON of a
 * `SimSave`; the shape is validated in `/sim` before it is written or used.
 */
export interface SaveRow {
  lifeId: LifeId;
  /** Epoch ms the save was written. */
  at: number;
  data: string;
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

/** The ledger table both implementations use; one statement, safe to re-run. */
export const MIGRATION_TABLE = `CREATE TABLE IF NOT EXISTS lifesim_migrations (
  name TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL
)`;

/**
 * The migration list both implementations run, in order. Add to the end only.
 *
 * Each migration is an array of SINGLE statements: Turso's HTTP execute
 * request rejects a SQL string holding more than one statement (the local
 * node:sqlite driver accepts them, which is how the mismatch went unnoticed).
 * Keeping the arrays in code means no semicolon splitter is needed.
 */
export const MIGRATIONS: readonly (readonly string[])[] = [
  [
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
     )`,
    `CREATE INDEX IF NOT EXISTS idx_cost_log_life_at ON cost_log (life_id, at)`,
  ],
  // Migration 2 (step 6.6): the provider's reasoning tokens, so a call that
  // burns its budget thinking is visible in the cost log.
  [`ALTER TABLE cost_log ADD COLUMN reasoning_tokens INTEGER NOT NULL DEFAULT 0`],
  // Migration 3 (step 7.1): the memory table. People/places are comma-joined
  // text because the provider has no list type and both are short hints for
  // retrieval, never queried by element. Two indexes cover the two reads the
  // step names: recent (life_id, at) and important (life_id, importance).
  [
    `CREATE TABLE IF NOT EXISTS memories (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       life_id TEXT NOT NULL,
       at INTEGER NOT NULL,
       text TEXT NOT NULL,
       importance INTEGER NOT NULL,
       type TEXT NOT NULL,
       people TEXT NOT NULL DEFAULT '',
       places TEXT NOT NULL DEFAULT ''
     )`,
    `CREATE INDEX IF NOT EXISTS idx_memories_life_at ON memories (life_id, at)`,
    `CREATE INDEX IF NOT EXISTS idx_memories_life_importance ON memories (life_id, importance)`,
  ],
  // Migration 4 (step 7.6): one save per life, keyed by life_id, so a save
  // overwrites in place (UPSERT) instead of piling up rows. `data` is the
  // SimSave JSON; `sim/save.ts` validates it on both read and write.
  [
    `CREATE TABLE IF NOT EXISTS saves (
       life_id TEXT PRIMARY KEY,
       at INTEGER NOT NULL,
       data TEXT NOT NULL
     )`,
  ],
  // Migration 5 (step 8.3): one relationship row per (life, person), so an
  // interaction UPSERTs its score instead of appending history. Notes are
  // newline-joined: they are short sentences and may contain commas.
  [
    `CREATE TABLE IF NOT EXISTS relationships (
       life_id TEXT NOT NULL,
       npc_id TEXT NOT NULL,
       score INTEGER NOT NULL,
       last_at INTEGER NOT NULL,
       notes TEXT NOT NULL DEFAULT '',
       PRIMARY KEY (life_id, npc_id)
     )`,
    `CREATE INDEX IF NOT EXISTS idx_relationships_life_score
       ON relationships (life_id, score DESC)`,
  ],
];

/** Row as the store returns it, before conversion to `RelationshipRow`. */
export interface RawRelationshipRow {
  life_id: string;
  npc_id: string;
  score: number | bigint;
  last_at: number | bigint;
  notes: string | null;
}

export function fromRawRelationshipRow(row: RawRelationshipRow): RelationshipRow {
  return {
    lifeId: row.life_id,
    npcId: row.npc_id,
    score: Number(row.score),
    lastAt: Number(row.last_at),
    notes: splitLines(row.notes),
  };
}

function splitLines(value: string | null): string[] {
  if (!value) return [];
  return value
    .split('\n')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
/** Notes → one column value, the inverse of `splitLines`. */
export function joinRelationshipNotes(notes: readonly string[]): string {
  return notes.join('\n');
}

/** Row as the store returns it, before conversion to `MemoryRow`. */
export interface RawMemoryRow {
  id: number | bigint;
  life_id: string;
  at: number | bigint;
  text: string;
  importance: number | bigint;
  type: string;
  people: string | null;
  places: string | null;
}

function splitList(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function fromRawMemoryRow(row: RawMemoryRow): MemoryRow {
  return {
    id: Number(row.id),
    lifeId: row.life_id,
    at: Number(row.at),
    text: row.text,
    importance: Number(row.importance),
    type: row.type,
    people: splitList(row.people),
    places: splitList(row.places),
  };
}
