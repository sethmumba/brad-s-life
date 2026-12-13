// Scoring tweak for the weekend (instruction.md step 4.6): the park outing, one
// weekend grocery errand, and the rule that a routine nudge may double a drive
// but never invent one. Split out of `utility.ts` so the reasons stay readable
// next to the constants they use. No DOM, no Three.js.

import type { ClockState } from './clock.ts';
import { festivalAt } from './calendar.ts';
import { isMarketOpen, MARKET_ID } from './market.ts';
import { PARK_ID } from './park.ts';

export { PARK_ID };

/** Score the park outing adds at the weekend; needs to beat ~60 m of walking. */
export const OUTING_BONUS = 1.5;

/** The outing stops once fun is this full: one trip a day, not all day. */
export const OUTING_FUN_ENOUGH = 80;

/** Score a park visit loses when it is not the right time (weekday, or after
 * the outing is done), so the sofa wins and the character goes home. */
export const PARK_PENALTY = 1.5;

/** Daytime hours when an outing is in character: a late-morning trip, home for
 * lunch. A whole afternoon on a bench reads as idling, not as a life. */
export const OUTING_START_HOUR = 9;
export const OUTING_END_HOUR = 12;

/** Score a weekend grocery errand adds while the pantry is low. */
export const ERRAND_BONUS = 0.9;

/** Score an occasional Saturday flight adds (step 10.3). */
export const AIRPORT_TRIP_BONUS = 1.6;
/** Above this much fun the character has no reason to leave town. */
export const AIRPORT_TRIP_FUN_ENOUGH = 70;
/** The trip's window: out after breakfast, back before dinner. */
export const AIRPORT_TRIP_START_HOUR = 10;
export const AIRPORT_TRIP_END_HOUR = 16;

/** Score a weekend hike in the hills adds (step 10.5). Bigger than the park
 *  bench, because it is a whole excursion and the walk is long. */
export const HIKE_BONUS = 2.2;
/** A hike fills fun fast, so one trip a weekend is enough. */
export const HIKE_FUN_ENOUGH = 75;
/** Sunday afternoon is the hike; Saturday already has the park and a flight. */
export const HIKE_WEEKDAY = 6;
export const HIKE_START_HOUR = 11;
export const HIKE_END_HOUR = 17;

export type OutingClock = Pick<ClockState, 'weekday' | 'hour'>;

/** Score a Saturday market visit adds (step 10.7). */
export const MARKET_BONUS = 1.4;
/** The market trip only exists while there is a little shopping to do. */
export const MARKET_TRIP_STOCK = 4;

/**
 * Score adjustment for shopping at the Saturday market (step 10.7). The square
 * is open Saturday morning only, so a stall can only win while `isMarketOpen`.
 */
export function marketBonus(clock: OutingClock, kind: string, locationId: string | undefined): number {
  if (kind !== 'buy' || locationId !== MARKET_ID) return 0;
  return isMarketOpen(clock) ? MARKET_BONUS : 0;
}

/** Score a winter-festival evening in the park adds (step 10.7). */
export const FESTIVAL_BONUS = 2.4;

/**
 * The winter festival (step 10.7): one evening a year the park is lit and the
 * character goes down to it. Only `relax` at the park, only on the festival day,
 * only once the lights are on.
 */
export function festivalBonus(
  clock: OutingClock & { dayOfYear?: number },
  kind: string,
  locationId: string | undefined,
): number {
  if (kind !== 'relax' || locationId !== PARK_ID) return 0;
  if (clock.dayOfYear === undefined) return 0;
  return festivalAt({ dayOfYear: clock.dayOfYear, hour: clock.hour }) ? FESTIVAL_BONUS : 0;
}

/**
 * Score adjustment for relaxing at this place at this moment: the weekend park
 * bonus in daylight until the character has had enough fun, a penalty that
 * sends it home otherwise, and 0 for every other object.
 */
export function outingBonus(
  clock: OutingClock,
  kind: string,
  locationId: string | undefined,
  fun: number,
): number {
  if (kind !== 'relax' || locationId !== PARK_ID) return 0;
  const weekend = clock.weekday >= 5;
  const daytime = clock.hour >= OUTING_START_HOUR && clock.hour < OUTING_END_HOUR;
  if (!weekend || !daytime || fun >= OUTING_FUN_ENOUGH) return -PARK_PENALTY;
  return OUTING_BONUS;
}

/**
 * Score adjustment for taking a flight (step 10.3). "Occasionally" in the
 * brief is spelled out here: only on Saturday morning, only while there is
 * fun to be had, so a plane trip is a rare treat rather than a routine.
 */
export function flightBonus(clock: OutingClock, kind: string, fun: number): number {
  if (kind !== 'fly') return 0;
  const saturday = clock.weekday === 5;
  const daytime = clock.hour >= AIRPORT_TRIP_START_HOUR && clock.hour < AIRPORT_TRIP_END_HOUR;
  if (!saturday || !daytime || fun >= AIRPORT_TRIP_FUN_ENOUGH) return 0;
  return AIRPORT_TRIP_BONUS;
}

/**
 * Score adjustment for a hike (step 10.5). A Sunday afternoon outing: the
 * character picks the trail over the sofa while there is fun to be had, and
 * while the trail is open. Anything else gives 0, so the hike never competes
 * with a weekday routine.
 */
export function hikeBonus(clock: OutingClock, kind: string, fun: number): number {
  if (kind !== 'hike') return 0;
  const daytime = clock.hour >= HIKE_START_HOUR && clock.hour < HIKE_END_HOUR;
  if (clock.weekday !== HIKE_WEEKDAY || !daytime || fun >= HIKE_FUN_ENOUGH) return 0;
  return HIKE_BONUS;
}
