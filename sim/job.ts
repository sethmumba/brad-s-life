// Paid work: when the clock is inside the weekday office hours, time spent on
// the `work` action earns money. No DOM, no Three.js. Kept separate from the
// needs model so bills (Step 4.5) can reuse the same window.

import type { ClockState } from './clock.ts';
import { SALARY_PER_GAME_HOUR, salaryForWork } from './money.ts';

export const WORK_START_HOUR = 9;
export const WORK_END_HOUR = 17;
export { SALARY_PER_GAME_HOUR };

export type WorkClock = Pick<ClockState, 'weekday' | 'hour'>;

/** Monday–Friday, 09:00 up to (not including) 17:00. */
export function isPaidTime(clock: WorkClock): boolean {
  return (
    clock.weekday < 5 &&
    clock.hour >= WORK_START_HOUR &&
    clock.hour < WORK_END_HOUR
  );
}

/** Real salary earned for `gameMinutes` of work at this clock moment; 0 off hours. */
export function payForWork(clock: WorkClock, gameMinutes: number): number {
  if (!isPaidTime(clock)) return 0;
  return salaryForWork(gameMinutes);
}
