// Daily schedule: time blocks that shape the day (instruction.md step 4.4).
// A block is a strong PREFERENCE, never a hard rule: it adds score to the
// actions it favours, so the utility AI follows the routine while needs can
// still override it (a starving character eats at work, a tired one naps early).
// Blocks are additive, so lunch can favour eating inside the work block.
// No DOM, no Three.js.

import type { ActionKind } from './actions.ts';
import type { ClockState } from './clock.ts';

export interface ScheduleBlock {
  /** Hour of day the block starts (0–23); may wrap past midnight. */
  startHour: number;
  /** Hour of day the block ends (0–24+); must be after startHour. */
  endHour: number;
  /** Free-form label for the brain inspector: 'wake', 'work', 'home', … */
  label: string;
  /** Action kinds this block would like the character to choose. */
  prefer: readonly ActionKind[];
  /** Score added to a preferred action. Small enough that real needs win. */
  bonus: number;
}

export interface Schedule {
  /** Blocks in a fixed order; every matching block contributes. */
  blocks: readonly ScheduleBlock[];
}

/** Bonus a plan block adds (step 6.6). Same order as the routine nudge: a
 *  preference, never a hard rule, so a real need still wins. */
export const PLAN_BONUS = 0.5;

/** The default weekday: wake at 07:00, work 09:00–17:00, home for the evening,
 * sleep from 23:00. Mirrors `job.ts` hours so the routine and pay agree. The
 * night bonus equals `timeBonus`'s, so the routine is the only nudge. */
export const WEEKDAY_SCHEDULE: Schedule = {
  blocks: [
    { startHour: 23, endHour: 31, label: 'night', prefer: ['sleep'], bonus: 0.6 },
    { startHour: 7, endHour: 9, label: 'wake', prefer: ['shower'], bonus: 0.25 },
    { startHour: 7, endHour: 9, label: 'breakfast', prefer: ['eat'], bonus: 0.3 },
    { startHour: 12, endHour: 13, label: 'lunch', prefer: ['eat'], bonus: 0.2 },
    { startHour: 9, endHour: 17, label: 'work', prefer: ['work'], bonus: 0.5 },
    { startHour: 17, endHour: 19, label: 'home', prefer: ['eat'], bonus: 0.3 },
    { startHour: 17, endHour: 23, label: 'evening', prefer: ['relax'], bonus: 0.25 },
  ],
};

/** The default weekend: same night as a weekday, a long slow morning, the
 * middle of the day out (Step 4.6 adds the park), rest, early night. */
export const WEEKEND_SCHEDULE: Schedule = {
  blocks: [
    { startHour: 23, endHour: 31, label: 'night', prefer: ['sleep'], bonus: 0.6 },
    { startHour: 7, endHour: 10, label: 'morning', prefer: ['shower', 'eat'], bonus: 0.25 },
    { startHour: 12, endHour: 14, label: 'lunch', prefer: ['eat'], bonus: 0.2 },
    { startHour: 15, endHour: 19, label: 'afternoon', prefer: ['relax'], bonus: 0.2 },
    { startHour: 19, endHour: 23, label: 'evening', prefer: ['relax'], bonus: 0.2 },
  ],
};

export type ScheduleClock = Pick<ClockState, 'weekday' | 'hour'>;

/** The weekday schedule Monday–Friday, the weekend one on Saturday and Sunday. */
export function scheduleFor(clock: ScheduleClock): Schedule {
  return clock.weekday < 5 ? WEEKDAY_SCHEDULE : WEEKEND_SCHEDULE;
}

/**
 * The first block covering the given hour, wrapping past midnight, or null when
 * the hour falls in a gap. Additive scoring uses `scheduleBonus`, not this.
 */
export function blockAt(schedule: Schedule, hour: number): ScheduleBlock | null {
  for (const block of schedule.blocks) {
    // A block ending after 24:00 runs into the next day's small hours.
    if (hour >= block.startHour && hour < block.endHour) return block;
    if (block.endHour > 24 && hour + 24 >= block.startHour && hour + 24 < block.endHour) {
      return block;
    }
  }
  return null;
}

/** Total score this schedule adds to `kind` at the clock's hour; 0 when not favoured. */
export function scheduleBonus(schedule: Schedule, kind: ActionKind, hour: number): number {
  let total = 0;
  for (const block of schedule.blocks) {
    if (!block.prefer.includes(kind)) continue;
    const hit =
      (hour >= block.startHour && hour < block.endHour) ||
      (block.endHour > 24 && hour + 24 >= block.startHour && hour + 24 < block.endHour);
    if (hit) total += block.bonus;
  }
  return total;
}
