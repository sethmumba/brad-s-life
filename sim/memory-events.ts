// Turns notable sim events into memories (instruction.md step 7.2).
//
// The sim already produces the raw events — action starts, the rent charge, a
// need crossing a bad line. This module watches them and writes a short,
// human-readable memory with an importance score, the same shape the browser
// memory pipeline (client/src/memory-sync.ts) accepts. Pure and headless: the
// worker, the headless day and the tests all feed the same observations, so the
// memory list is reproducible.
//
// Done rules:
//  - each new action start of a notable kind becomes one memory,
//  - rent charged once per charge (the ledger's rentDay guard),
//  - stress climbing past a line, cash falling below the worry line, and being
//    hungry with an empty pantry each fire once per crossing.

import type { ActionKind } from './actions.ts';
import type { ActionRecord } from './action-log.ts';
import type { ClockState } from './clock.ts';
import { CURRENCY, LOW_CASH, RENT_PER_MONTH } from './money.ts';
import type { Needs } from './needs.ts';

/** One memory in the shape the browser queue and the server store expect. */
export interface SimMemory {
  /** Millisecond timestamp the caller supplies (the sim's game time × 1000). */
  at: number;
  text: string;
  /** 1 (trivial) … 10 (life-changing). */
  importance: number;
  /** 'event' | 'reflection' | 'conversation' | … */
  type: string;
  people: string[];
  places: string[];
}

export interface MemoryObservation {
  /** Millisecond timestamp for memories created by this observation. */
  now: number;
  clock: Pick<ClockState, 'dayOfYear'>;
  needs: Pick<Needs, 'stress' | 'hunger'>;
  cash: number;
  foodStock: number;
  /** The agent's action log: the newest records, oldest first. */
  history: readonly ActionRecord[];
  /**
   * Absolute index of `history[0]` in the log's whole life (step 13.1). The
   * watcher counts from here, so trimming the log never makes it replay old
   * records and never makes it miss new ones.
   */
  historyBase?: number;
  /** How many action records the log has ever held. */
  historyTotal?: number;
  /** `Ledger.rentDay`: set by the store of the last rent, so it is not re-logged. */
  rentDay?: number;
  /** Where the body is standing, when close enough to a location door. */
  place?: { id: string; name: string };
}

/** Stress at which the character reads as having a breakdown. */
export const OVERWHELMED_STRESS = 85;
/** Hunger at or below this, with no meals, is a skipped meal. */
export const HUNGRY_NO_FOOD = 15;

interface ActionMemory {
  text: string;
  importance: number;
}

/** Only the notable action kinds become memories; walking and naps do not. */
export function actionMemory(
  kind: ActionKind,
  place: string | undefined,
): ActionMemory | null {
  const at = place ? ` at ${place}` : '';
  switch (kind) {
    case 'work':
      return { text: `Worked${at}.`, importance: 2 };
    case 'eat':
      return { text: `Had a meal${at}.`, importance: 2 };
    case 'buy':
      return { text: `Bought groceries${at}.`, importance: 3 };
    case 'fly':
      return { text: `Flew out of town${at}.`, importance: 4 };
    case 'heal':
      return { text: `Saw the doctor${at}.`, importance: 3 };
    case 'exercise':
      return { text: `Worked out${at}.`, importance: 2 };
    case 'study':
      return { text: `Studied${at}.`, importance: 2 };
    case 'pay_bills':
      return { text: `Paid bills${at}.`, importance: 3 };
    case 'hike':
      return { text: `Went hiking${at}.`, importance: 3 };
    default:
      return null;
  }
}

export class MemoryWatcher {
  /** Absolute index of the last action record turned into a memory. */
  private seenHistory = 0;
  private prevStress: number | null = null;
  private prevCash: number | null = null;
  private prevHungryNoFood = false;
  private seenRentDay: number | null = null;

  /** Feed the current state; returns the memories it newly produced. */
  observe(o: MemoryObservation): SimMemory[] {
    const out: SimMemory[] = [];
    const places = o.place ? [o.place.id] : [];
    const make = (text: string, importance: number): SimMemory => ({
      at: o.now,
      text,
      importance,
      type: 'event',
      people: [],
      places,
    });

    // The game was replaced or rewound: do not replay an old log.
    if (o.historyTotal !== undefined && o.historyTotal < this.seenHistory) {
      this.seenHistory = 0;
    }
    // The log is trimmed as it grows (step 13.1), so the records still held
    // start at an absolute index. The watcher counts in absolute terms, so a
    // trimmed record is never replayed and a new one is never missed.
    const base = o.historyBase ?? 0;
    // A watcher that fell further behind than the window (it should never
    // happen — it runs every tick) starts again at the oldest record the log
    // still holds: the records it missed are gone for good, and turning them
    // into memories a week late would be wrong.
    const from = Math.min(o.history.length, Math.max(this.seenHistory, base) - base);
    for (let i = from; i < o.history.length; i += 1) {
      const record = o.history[i];
      if (!record) continue;
      const memory = actionMemory(record.kind, o.place?.name);
      if (memory) out.push(make(memory.text, memory.importance));
    }
    this.seenHistory = base + o.history.length;

    // Rent: the ledger stamps the day it charged, so one charge = one memory.
    const rentDay = o.rentDay ?? null;
    if (rentDay !== null && rentDay !== this.seenRentDay) {
      out.push(make(`Rent was charged: ${CURRENCY}${RENT_PER_MONTH}.`, 6));
    }
    this.seenRentDay = rentDay;

    // Breakdown: stress climbing through the line, once per crossing.
    if (this.prevStress !== null && this.prevStress < OVERWHELMED_STRESS && o.needs.stress >= OVERWHELMED_STRESS) {
      out.push(make('Felt overwhelmed by stress.', 7));
    }
    this.prevStress = o.needs.stress;

    // Money worry: cash falling below the line.
    if (this.prevCash !== null && this.prevCash >= LOW_CASH && o.cash < LOW_CASH) {
      out.push(make('Money is running low.', 5));
    }
    this.prevCash = o.cash;

    // A skipped meal: hungry with nothing in the pantry.
    const hungryNoFood = o.needs.hunger <= HUNGRY_NO_FOOD && o.foodStock === 0;
    if (hungryNoFood && !this.prevHungryNoFood) {
      out.push(make('Was hungry with no food in the house.', 4));
    }
    this.prevHungryNoFood = hungryNoFood;

    return out;
  }
}
