// Scoring tweak for the weekend (instruction.md step 4.6): the park outing, one
// weekend grocery errand, and the rule that a routine nudge may double a drive
// but never invent one. Split out of `utility.ts` so the reasons stay readable
// next to the constants they use. No DOM, no Three.js.

import type { ClockState } from './clock.ts';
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

export type OutingClock = Pick<ClockState, 'weekday' | 'hour'>;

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
