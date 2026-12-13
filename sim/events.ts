// Random life events (instruction.md step 10.6): a car breakdown, a surprise
// bill, a sick day, visitors and a power cut. Like the weather (step 9.5) these
// are a pure function of the game day and one seed, so a saved day replays the
// same surprises and a test can prove they happen without waiting.
//
// The event only says what happened and what it costs the needs and the wallet.
// What the character does about it is a decision, made by the mind (which is
// woken by `eventTrigger`) or by the utility AI when the mind is unavailable.
// No Three.js, no DOM.

import { createRng, pickIndex } from './rng.ts';
import { applyNeedEffects } from './needs.ts';
import type { NeedKey, Needs } from './needs.ts';
import { payFor, securityFrom } from './money.ts';
import type { Ledger } from './money.ts';

export type EventKind =
  'car_breakdown' | 'surprise_bill' | 'sick_day' | 'visitor' | 'power_cut';

/** Fixed order, so the seeded choice is stable. */
export const EVENT_KINDS: readonly EventKind[] = [
  'car_breakdown',
  'surprise_bill',
  'sick_day',
  'visitor',
  'power_cut',
];

/** One day in three brings something. Rare enough to stay a surprise. */
export const EVENT_CHANCE_PER_DAY = 0.34;

/** What a surprise bill costs, in the same currency as the rent. */
export const SURPRISE_BILL_COST = 140;

interface EventSpec {
  /** Earliest hour the event may happen, and the hour after the last one. */
  fromHour: number;
  toHour: number;
  /** One-shot need change when the event lands. */
  effects: Partial<Record<NeedKey, number>>;
  /** Cash charged to the ledger, when the event is a bill. */
  bill?: number;
  /** True when the car is unusable for the rest of the day. */
  breaksCar?: boolean;
  /** One line for the life log and the prompt's "Why now". */
  text: string;
}

const SPECS: Record<EventKind, EventSpec> = {
  car_breakdown: {
    fromHour: 7,
    toHour: 10,
    effects: { stress: 12, fun: -4 },
    breaksCar: true,
    text: 'The car would not start',
  },
  surprise_bill: {
    fromHour: 8,
    toHour: 18,
    effects: { stress: 10 },
    bill: SURPRISE_BILL_COST,
    text: 'An unexpected bill arrived',
  },
  sick_day: {
    fromHour: 6,
    toHour: 9,
    effects: { health: -18, energy: -20, fun: -8, stress: 8 },
    text: 'Woke up feeling ill',
  },
  visitor: {
    fromHour: 16,
    toHour: 21,
    effects: { social: 18, stress: -6 },
    text: 'Someone knocked at the door',
  },
  power_cut: {
    fromHour: 18,
    toHour: 22,
    effects: { fun: -10, stress: 6 },
    text: 'The power went out',
  },
};

export interface WorldEvent {
  kind: EventKind;
  dayOfYear: number;
  hour: number;
  /** The readable line, for the log, the memory and the prompt. */
  text: string;
}

/** The day's event, or null when this day is quiet. Pure per (day, seed). */
function eventForDay(
  dayOfYear: number,
  seed: number,
): { kind: EventKind; hour: number } | null {
  const rng = createRng((seed ^ Math.imul(dayOfYear, 2654435761)) >>> 0);
  if (rng() >= EVENT_CHANCE_PER_DAY) return null;
  const kind = EVENT_KINDS[pickIndex(rng, EVENT_KINDS.length)]!;
  const spec = SPECS[kind];
  const hour = spec.fromHour + Math.floor(rng() * (spec.toHour - spec.fromHour));
  return { kind, hour };
}

/**
 * The event that has come due today, if any. The event owns an hour and stays
 * due for the rest of the day, so a skipped hour (a paused tab resuming) still
 * fires it; the caller fires each day's event once.
 */
export function eventAt(
  clock: { dayOfYear: number; hour: number },
  seed = 0x3e5e17,
): WorldEvent | null {
  const day = eventForDay(clock.dayOfYear, seed);
  if (!day || clock.hour < day.hour) return null;
  return { ...day, dayOfYear: clock.dayOfYear, text: SPECS[day.kind].text };
}

/**
 * True while the car is out of action: a breakdown on this day, from the hour it
 * happened until midnight. The character walks instead of driving.
 */
export function carBrokenAt(
  clock: { dayOfYear: number; hour: number },
  seed = 0x3e5e17,
): boolean {
  const day = eventForDay(clock.dayOfYear, seed);
  return Boolean(day && SPECS[day.kind].breaksCar && clock.hour >= day.hour);
}

/**
 * Apply the event's costs in place: needs change once, the bill (if any) is paid
 * from the wallet. The returned line is what the log and the memory record.
 */
export function applyEvent(event: WorldEvent, needs: Needs, ledger: Ledger): string {
  const spec = SPECS[event.kind];
  applyNeedEffects(needs, spec.effects);
  if (spec.bill !== undefined) {
    payFor(ledger, 'bills', spec.bill);
    needs.money = securityFrom(ledger);
  }
  return spec.text;
}
