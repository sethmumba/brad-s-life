// Local development store: one SQLite file (node:sqlite, built into Node 24, so
// no dependency and no binary to ship). Same schema and migrations as Turso.

import { DatabaseSync } from 'node:sqlite';
import {
  MAX_MEMORY_BATCH,
  MIGRATIONS,
  StoreUnavailableError,
  clampLimit,
  clampMemoryLimit,
  clampRelationshipLimit,
  fromRawCostRow,
  fromRawMemoryRow,
  fromRawRelationshipRow,
  joinRelationshipNotes,
  memoryOrderBy,
  normaliseMemoryInput,
  normaliseRelationshipInput,
} from './store.ts';
import type {
  CostLogQuery,
  CostLogRow,
  MemoryQuery,
  MemoryRow,
  RawCostRow,
  RawMemoryRow,
  RawRelationshipRow,
  RelationshipRow,
  SaveRow,
  Store,
} from './store.ts';

const MIGRATION_TABLE = `CREATE TABLE IF NOT EXISTS lifesim_migrations (
  name TEXT PRIMARY KEY,
  applied_at INTEGER NOT NULL
);`;

export class SQLiteStore implements Store {
  private readonly db: DatabaseSync;
  private readonly fileName: string;

  constructor(fileName: string) {
    this.fileName = fileName;
    try {
      this.db = new DatabaseSync(fileName);
      // WAL keeps a reader (a debug panel) from blocking the writer.
      this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 2000;');
    } catch (error) {
      throw new StoreUnavailableError(`cannot open SQLite file ${fileName}`, { cause: error });
    }
  }

  async migrate(): Promise<void> {
    this.db.exec(MIGRATION_TABLE);
    const applied = new Set(
      this.db
        .prepare('SELECT name FROM lifesim_migrations')
        .all()
        .map((row) => String((row as { name: unknown }).name)),
    );
    for (const [index, sql] of MIGRATIONS.entries()) {
      const name = `migration_${index + 1}`;
      if (applied.has(name)) continue;
      this.db.exec('BEGIN');
      try {
        this.db.exec(sql);
        this.db
          .prepare('INSERT INTO lifesim_migrations (name, applied_at) VALUES (?, ?)')
          .run(name, Date.now());
        this.db.exec('COMMIT');
      } catch (error) {
        this.db.exec('ROLLBACK');
        throw error;
      }
    }
  }

  async appendCostLog(rows: readonly CostLogRow[]): Promise<void> {
    if (rows.length === 0) return;
    const insert = this.db.prepare(
      `INSERT INTO cost_log (life_id, at, purpose, model, tokens_in, tokens_out,
         latency_ms, quota_remaining, ok, error_kind, reasoning_tokens)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    this.db.exec('BEGIN');
    try {
      for (const row of rows) {
        insert.run(
          row.lifeId,
          row.at,
          row.purpose,
          row.model,
          row.tokensIn,
          row.tokensOut,
          row.latencyMs,
          row.quotaRemaining,
          row.ok ? 1 : 0,
          row.errorKind,
          row.reasoningTokens ?? 0,
        );
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw new StoreUnavailableError('could not write the cost log', { cause: error });
    }
  }

  async recentCostLog(query: CostLogQuery): Promise<CostLogRow[]> {
    const limit = clampLimit(query.limit);
    try {
      const rows =
        query.since === undefined
          ? this.db
              .prepare(
                'SELECT * FROM cost_log WHERE life_id = ? ORDER BY at DESC, id DESC LIMIT ?',
              )
              .all(query.lifeId, limit)
          : this.db
              .prepare(
                `SELECT * FROM cost_log WHERE life_id = ? AND at >= ?
                 ORDER BY at DESC, id DESC LIMIT ?`,
              )
              .all(query.lifeId, query.since, limit);
      return (rows as unknown as RawCostRow[]).map(fromRawCostRow);    } catch (error) {
      throw new StoreUnavailableError('could not read the cost log', { cause: error });
    }
  }

  async appendMemories(rows: readonly MemoryRow[]): Promise<void> {
    if (rows.length === 0) return;
    if (rows.length > MAX_MEMORY_BATCH) {
      throw new TypeError(`memory batch larger than ${MAX_MEMORY_BATCH}`);
    }
    // Validate the whole batch first: a bad row never half-writes a batch.
    const clean = rows.map(normaliseMemoryInput);
    const insert = this.db.prepare(
      `INSERT INTO memories (life_id, at, text, importance, type, people, places)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    this.db.exec('BEGIN');
    try {
      for (const row of clean) {
        insert.run(
          row.lifeId,
          row.at,
          row.text,
          row.importance,
          row.type,
          row.people.join(','),
          row.places.join(','),
        );
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw new StoreUnavailableError('could not write memories', { cause: error });
    }
  }

  async queryMemories(query: MemoryQuery): Promise<MemoryRow[]> {
    const limit = clampMemoryLimit(query.limit);
    const minImportance =
      Number.isFinite(query.minImportance) && query.minImportance! > 1
        ? Math.min(Math.floor(query.minImportance!), 10)
        : null;
    const clauses = ['life_id = ?'];
    const args: Array<string | number> = [query.lifeId];
    if (query.since !== undefined && Number.isFinite(query.since)) {
      clauses.push('at >= ?');
      args.push(query.since);
    }
    if (minImportance !== null) {
      clauses.push('importance >= ?');
      args.push(minImportance);
    }
    try {
      const rows = this.db
        .prepare(
          `SELECT id, life_id, at, text, importance, type, people, places
           FROM memories WHERE ${clauses.join(' AND ')}
           ORDER BY ${memoryOrderBy(query.orderBy)} LIMIT ?`,
        )
        .all(...args, limit);
      return (rows as unknown as RawMemoryRow[]).map(fromRawMemoryRow);
    } catch (error) {
      throw new StoreUnavailableError('could not read memories', { cause: error });
    }
  }

  async saveGame(row: SaveRow): Promise<void> {
    try {
      this.db
        .prepare(
          `INSERT INTO saves (life_id, at, data) VALUES (?, ?, ?)
           ON CONFLICT(life_id) DO UPDATE SET at = excluded.at, data = excluded.data`,
        )
        .run(row.lifeId, row.at, row.data);
    } catch (error) {
      throw new StoreUnavailableError('could not write the save', { cause: error });
    }
  }

  async loadSave(lifeId: string): Promise<SaveRow | null> {
    try {
      const row = this.db
        .prepare('SELECT life_id, at, data FROM saves WHERE life_id = ?')
        .get(lifeId) as { life_id: string; at: number | bigint; data: string } | undefined;
      return row ? { lifeId: row.life_id, at: Number(row.at), data: row.data } : null;
    } catch (error) {
      throw new StoreUnavailableError('could not read the save', { cause: error });
    }
  }

  async saveRelationships(rows: readonly RelationshipRow[]): Promise<void> {
    if (rows.length === 0) return;
    const clean = rows.map(normaliseRelationshipInput);
    const upsert = this.db.prepare(
      `INSERT INTO relationships (life_id, npc_id, score, last_at, notes) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(life_id, npc_id) DO UPDATE SET
         score = excluded.score, last_at = excluded.last_at, notes = excluded.notes`,
    );
    this.db.exec('BEGIN');
    try {
      for (const row of clean) {
        upsert.run(row.lifeId, row.npcId, row.score, row.lastAt, joinRelationshipNotes(row.notes));
      }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw new StoreUnavailableError('could not write relationships', { cause: error });
    }
  }

  async loadRelationships(lifeId: string, limit?: number): Promise<RelationshipRow[]> {
    try {
      const rows = this.db
        .prepare(
          `SELECT life_id, npc_id, score, last_at, notes FROM relationships
           WHERE life_id = ? ORDER BY score DESC, npc_id ASC LIMIT ?`,
        )
        .all(lifeId, clampRelationshipLimit(limit));
      return (rows as unknown as RawRelationshipRow[]).map(fromRawRelationshipRow);
    } catch (error) {
      throw new StoreUnavailableError('could not read relationships', { cause: error });
    }
  }

  async close(): Promise<void> {
    try {
      this.db.close();
    } catch {
      // Already closed is fine.
    }
  }

  get file(): string {
    return this.fileName;
  }
}
