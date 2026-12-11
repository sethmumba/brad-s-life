// Local development store: one SQLite file (node:sqlite, built into Node 24, so
// no dependency and no binary to ship). Same schema and migrations as Turso.

import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, StoreUnavailableError, clampLimit, fromRawCostRow } from './store.ts';
import type {
  CostLogQuery,
  CostLogRow,
  RawCostRow,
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
