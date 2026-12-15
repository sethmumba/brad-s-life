// Utility AI: scores every action the character can take from where it stands
// and picks the best (instruction.md step 3.5). Plain code, no LLM: fast,
// deterministic, and the fallback brain whenever the LLM is unavailable.
//
// score = urgency of the driving need (squared, so a real need beats a mild one)
//       + time-of-day preference
//       - travel distance to the object
// Highest score wins; ties keep table order, so runs are reproducible.

import { offerFor } from './actions.ts';
import type { ActionKind, ActionRequest } from './actions.ts';
import type { ClockState } from './clock.ts';
import { LOW_FOOD_STOCK } from './food.ts';
import { isMarketOpen } from './market.ts';
import type { NeedKey, Needs } from './needs.ts';
import {
  ERRAND_BONUS,
  MARKET_TRIP_STOCK,
  festivalBonus,
  flightBonus,
  hikeBonus,
  marketBonus,
  outingBonus,
} from './outing.ts';
import { scheduleBonus } from './schedule.ts';
import type { Schedule } from './schedule.ts';
import { serviceTripBonus } from './services.ts';
import { distanceToObject } from './smart-objects.ts';
import type { SmartObject, SmartObjectRegistry } from './smart-objects.ts';

export interface UtilityContext {
  needs: Needs;
  clock: ClockState;
  /** Where the body stands now. */
  body: { x: number; z: number };
  registry: SmartObjectRegistry;
  /** Meals in the pantry. Omitted means "stock is not modelled" (old callers). */
  foodStock?: number;
  /** True when a shop that offers `buy` is open right now. */
  shopOpen?: boolean;
  /** Today's routine. Omitted means "no routine", so old callers are unchanged. */
  schedule?: Schedule;
  /** True when the bank or post office errand is due today (step 10.4). */
  billsDue?: boolean;
  /**
   * Whether a location is open right now (step 10.7). When given, objects in a
   * closed place are never scored, so a Saturday market stall is not walked to
   * on a Tuesday. Omitted: every object counts, as before.
   */
  locationOpen?: (locationId: string) => boolean;
  /**
   * True for a target a solid has already stopped the body from reaching
   * (step F.2 rule 4). Such a target is never scored again, so the brain picks
   * something it can actually walk to instead of retrying the same wall.
   */
  unreachable?: (targetId: string) => boolean;
}

interface Drive {
  need: NeedKey;
  weight: number;
}

/** One scored way to spend the next stretch of time. */
export interface ScoredAction {
  request: ActionRequest;
  score: number;
}

/** Table order is the deterministic tie-break. */
const DRIVES: ReadonlyArray<{ kind: ActionKind; drive: Drive }> = [
  { kind: 'use_toilet', drive: { need: 'bladder', weight: 1.2 } },
  { kind: 'eat', drive: { need: 'hunger', weight: 1.0 } },
  { kind: 'sleep', drive: { need: 'energy', weight: 1.0 } },
  { kind: 'shower', drive: { need: 'hygiene', weight: 0.8 } },
  { kind: 'relax', drive: { need: 'fun', weight: 0.7 } },
  // No desk in the world until Step 4.2, so work only scores once one exists.
  { kind: 'work', drive: { need: 'money', weight: 0.6 } },
  // An airport trip is driven by fun (step 10.3); `flightBonus` keeps it rare.
  { kind: 'fly', drive: { need: 'fun', weight: 0.5 } },
  // Town services (step 10.4). Health drives the clinic and the gym; a bad
  // week makes the doctor a real need, not just a scheduled errand.
  { kind: 'heal', drive: { need: 'health', weight: 1.0 } },
  { kind: 'exercise', drive: { need: 'health', weight: 0.6 } },
  { kind: 'study', drive: { need: 'fun', weight: 0.5 } },
  // A weekend hike in the hills (step 10.5); `hikeBonus` keeps it a Sunday trip.
  { kind: 'hike', drive: { need: 'fun', weight: 0.6 } },
];

/** Each metre of travel costs this much score, so a far object is less attractive. */
const DISTANCE_PENALTY_PER_METRE = 0.004;

/** Below this score a need is not worth acting on; the agent idles instead. */
export const CHOICE_THRESHOLD = 0.2;

/** 0 at a full need, 1 at an empty one, squared so urgency rises steeply. */
export function urgency(needValue: number): number {
  const empty = 1 - Math.min(100, Math.max(0, needValue)) / 100;
  return empty * empty;
}

/** How much this hour favours the action. 0 when time does not matter. */
export function timeBonus(kind: ActionKind, clock: ClockState): number {
  const hour = clock.hour;
  if (kind === 'sleep') {
    if (hour >= 22 || hour < 6) return 0.6; // night is for sleeping
    if (hour >= 9 && hour < 18) return -0.25; // daytime naps need real exhaustion
    return 0;
  }
  if (kind === 'eat') {
    return hour === 7 || hour === 12 || hour === 18 ? 0.15 : 0; // three meals
  }
  if (kind === 'buy') {
    // Shopping fits the daytime errand slots, not the middle of the night.
    return hour >= 8 && hour < 20 ? 0.1 : -0.1;
  }
  if (kind === 'work') {
    const weekday = clock.weekday < 5;
    const workHours = hour >= 9 && hour < 17;
    return weekday && workHours ? 0.5 : -0.5;
  }
  return 0;
}

/** Nearest object in the list, insertion order on ties. */
function nearestObject(
  objects: readonly SmartObject[],
  x: number,
  z: number,
): SmartObject | null {
  let best: SmartObject | null = null;
  let bestDist = Infinity;
  for (const object of objects) {
    const d = distanceToObject(object, x, z);
    if (d < bestDist) {
      bestDist = d;
      best = object;
    }
  }
  return best;
}

/**
 * The best-scoring object for one drive. Every object is scored, not just the
 * nearest, because a bonus can make a far one worth the walk (the weekend park
 * bench, Step 4.6). Ties keep insertion order.
 */
export function scoreDrive(
  kind: ActionKind,
  drive: Drive,
  ctx: UtilityContext,
): ScoredAction | null {
  const offer = offerFor(kind);
  if (!offer) return null;
  const all = ctx.registry.byOffer(offer);
  // A closed place cannot be used (step 10.7): the market is Saturday only.
  const objects = ctx.locationOpen
    ? all.filter((object) => ctx.locationOpen!(object.location))
    : all;
  if (objects.length === 0) return null;
  const fallback = nearestObject(objects, ctx.body.x, ctx.body.z);
  if (!fallback) return null;

  const base = urgency(ctx.needs[drive.need]) * drive.weight + timeBonus(kind, ctx.clock);
  const needScore = urgency(ctx.needs[drive.need]) * drive.weight;
  let best: ScoredAction = {
    request: { kind, targetId: fallback.id },
    score: -Infinity,
  };
  for (const object of objects) {
    const dist = distanceToObject(object, ctx.body.x, ctx.body.z);
    // A routine nudge may double a drive that exists, never invent one: with a
    // full need a preferred action must not win, or a full character eats a
    // second breakfast just because the schedule says "breakfast".
    let routine = ctx.schedule ? scheduleBonus(ctx.schedule, kind, ctx.clock.hour) : 0;
    if (routine > 0) routine = Math.min(routine, needScore);
    const bonus = routine + outingBonus(ctx.clock, kind, object.location, ctx.needs.fun);
    const flight = flightBonus(ctx.clock, kind, ctx.needs.fun);
    const hike = hikeBonus(ctx.clock, kind, ctx.needs.fun);
    const market = marketBonus(ctx.clock, kind, object.location);
    const festival = festivalBonus(ctx.clock, kind, object.location);
    const service = serviceTripBonus(ctx.clock, kind, object.location, ctx.billsDue ?? false);
    const score =
      base + bonus + flight + hike + market + festival + service - dist * DISTANCE_PENALTY_PER_METRE;
    if (score > best.score) best = { request: { kind, targetId: object.id }, score };
  }
  return best;
}

/**
 * Every action that has a target in the world right now, scored.
 *
 * Food is a special case: with an empty pantry, eating is impossible and the
 * hunger drive becomes a shopping trip (only when a shop is open).
 */
export function scoreActions(ctx: UtilityContext): ScoredAction[] {
  const emptyPantry = ctx.foodStock !== undefined && ctx.foodStock <= 0;
  const scored: ScoredAction[] = [];
  for (const { kind, drive } of DRIVES) {
    if (kind === 'eat' && emptyPantry) continue;
    const entry = scoreDrive(kind, drive, ctx);
    if (entry) scored.push(entry);
  }

  if (ctx.shopOpen && (emptyPantry || weekendErrand(ctx) || marketErrand(ctx))) {
    const shop = scoreDrive('buy', { need: 'hunger', weight: 1.0 }, ctx);
    if (shop) {
      // An errand is a deliberate weekend trip, not a hunger emergency, so the
      // hunger drive is added rather than replaced by it.
      const bonus = emptyPantry ? 0 : ERRAND_BONUS;
      scored.push({ request: shop.request, score: shop.score + bonus });
    }
  }
  // The bank/post office errand (step 10.4) is scheduled, never need-driven: a
  // debt cannot be repaid every ten minutes, so paying it is a once-a-day trip.
  if (ctx.billsDue) {
    const bills = scoreDrive('pay_bills', { need: 'money', weight: 0.5 }, ctx);
    if (bills) scored.push({ request: bills.request, score: bills.score });
  }
  return scored;
}

/** A weekend daytime grocery run while the pantry is running low (Step 4.6). */
function weekendErrand(ctx: UtilityContext): boolean {
  const stock = ctx.foodStock;
  if (stock === undefined || stock > LOW_FOOD_STOCK) return false;
  const { weekday, hour } = ctx.clock;
  return weekday >= 5 && hour >= 9 && hour < 18;
}

/**
 * A Saturday-morning market run (step 10.7) while there is some shopping to do.
 * `weekendErrand` only fires on a nearly empty pantry; the market is the
 * pleasant weekly trip, so it opens up sooner.
 */
function marketErrand(ctx: UtilityContext): boolean {
  const stock = ctx.foodStock;
  if (stock === undefined || stock > MARKET_TRIP_STOCK) return false;
  return ctx.clock.weekday === 5 && isMarketOpen(ctx.clock);
}

/**
 * The best action right now, or null when nothing is urgent enough (the agent
 * then idles; needs finish the job of making something urgent).
 */
export function chooseAction(ctx: UtilityContext): ActionRequest | null {
  let best: ActionRequest | null = null;
  let bestScore = CHOICE_THRESHOLD;
  for (const { request, score } of scoreActions(ctx)) {
    if (ctx.unreachable && request.targetId && ctx.unreachable(request.targetId)) continue;
    if (score > bestScore) {
      bestScore = score;
      best = request;
    }
  }
  return best;
}
