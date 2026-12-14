// The action log: a bounded, grow-only record of what the character did
// (instruction.md step 13.1, long-run stability).
//
// The log is read by three consumers, and all three only ever care about the
// NEWEST entries:
//   - the life log panel (the last few lines),
//   - the memory watcher (new action starts become memories),
//   - the relationship book (new `talk_to` entries warm a score).
//
// An unbounded log is a slow leak: the sim posts the whole history to the
// client every tick, so the per-tick clone grows for as long as the game runs
// (measured: 0.4 ms a tick at day 15, 2.9 ms at day 90, and a save that no
// longer validates at day 263). So the log keeps only the newest records.
//
// Trimming must not confuse a consumer that tracks "how far have I read?". The
// log therefore also carries a counter of how many records have ever been
// added: `total` is the absolute count, and `base` is the absolute index of
// the oldest record still in the log. A consumer that has read up to absolute
// index `seen` can ask the log for the records it has not seen, and the log
// answers with the ones it still holds. If the consumer fell further behind
// than the log's window, the log says so and the consumer starts again from
// the oldest record it has.
//
// No DOM, no Three.js: the sim, the headless runner and the tests share it.

import type { ActionKind } from './actions.ts';

/** One action start, with the game time it happened at. */
export interface ActionRecord {
  at: string; // HH:MM
  kind: ActionKind;
  targetId?: string;
}

/**
 * How many action records the log keeps. A day is about 20 actions, so 1000
 * records is about fifty days of context: far more than the memory watcher or
 * the relationship book ever need to catch up on, and small enough that a save
 * stays well under the byte limit.
 */
export const MAX_HISTORY = 1000;

/**
 * A bounded action log. It keeps only the newest `max` records, so the sim's
 * memory and the size of the state posted to the client every tick stop
 * growing with the length of the game.
 */
export class ActionLog {
  private readonly records: ActionRecord[] = [];
  /** Absolute index of the oldest record still in the log. */
  private base = 0;
  /** How many records have ever been added. */
  private total = 0;
  private readonly max: number;

  constructor(max = MAX_HISTORY) {
    if (!Number.isInteger(max) || max < 1) {
      throw new Error(`history limit must be a positive integer, got ${max}`);
    }
    this.max = max;
  }

  /** How many records the log currently holds. */
  get size(): number {
    return this.records.length;
  }

  /** How many records have ever been added (absolute count). */
  get count(): number {
    return this.total;
  }

  /** The absolute index of the oldest record still held. */
  get oldestIndex(): number {
    return this.base;
  }

  /** The records still held, oldest first. */
  all(): readonly ActionRecord[] {
    return this.records;
  }

  /** Record an action start. */
  push(record: ActionRecord): void {
    if (this.records.length < this.max) {
      this.records.push(record);
    } else {
      // Full: drop the oldest record, so the log never grows past its limit.
      this.records.shift();
      this.records.push(record);
      // The oldest record's absolute index moves on by one.
      this.base += 1;
    }
    this.total += 1;
  }

  /**
   * The records a consumer has not seen yet.
   *
   * `seen` is the absolute index the consumer has read up to. The answer holds
   * the records from that index on. When the consumer has fallen further
   * behind than the window, the oldest record it missed is gone for good: the
   * answer then starts at the oldest record still held, and `from` says which
   * absolute index that is, so the consumer can carry on from there instead of
   * waiting for entries that will never come.
   *
   * The three consumers (the memory watcher, the relationship book and the
   * life-log panel) use the same rule, so they all agree on what "new" means.
   */
  since(seen: number): { records: ActionRecord[]; from: number } {
    if (seen < 0) seen = 0;
    // The consumer is ahead of the log (a fresh life): nothing new yet.
    if (seen >= this.total) return { records: [], from: seen };
    // The consumer fell out of the window: start at the oldest record held.
    const from = Math.max(seen, this.base);
    return { records: this.records.slice(from - this.base), from };
  }

  /**
   * Replace the whole log (a save load or a new game).
   *
   * A save may carry more records than the window holds — the save validator
   * allows up to 5000, the window is 1000 — so only the newest ones are kept.
   * `base` and `total` are the log's absolute counters for the records being
   * restored, so they must describe the WHOLE life the records came from, not
   * just the kept window.
   */
  reset(records: readonly ActionRecord[] = [], base = 0, total?: number): void {
    const whole = total ?? base + records.length;
    this.validateCounters(base, whole);
    this.records.length = 0;
    const kept = records.length > this.max ? records.slice(-this.max) : records;
    for (const record of kept) this.records.push(record);
    // The oldest kept record's absolute index: the save's base plus however
    // many records fell off the front.
    this.base = base + (records.length - kept.length);
    this.total = whole;
  }

  /** The absolute counters must be whole numbers that do not go backwards. */
  private validateCounters(base: number, total: number): void {
    if (!Number.isInteger(base) || base < 0) {
      throw new Error(`history base must be a whole number, got ${base}`);
    }
    if (!Number.isInteger(total) || total < base) {
      throw new Error(`history total must be at least the base, got ${total} < ${base}`);
    }
  }
}
