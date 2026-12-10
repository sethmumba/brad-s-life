import { describe, expect, it } from 'vitest';
import type { ClockState } from '../sim/clock.ts';
import { SimClock } from '../sim/clock.ts';
import {
  WEEKDAY_SCHEDULE,
  WEEKEND_SCHEDULE,
  blockAt,
  scheduleBonus,
  scheduleFor,
} from '../sim/schedule.ts';

const clockAt = (weekday: number, hour: number): ClockState =>
  new SimClock({ startMinutes: hour * 60, startDayOfYear: 1 }).state as ClockState;

describe('schedule', () => {
  it('picks the weekday routine Monday–Friday and the weekend one at the weekend', () => {
    for (let d = 0; d < 5; d += 1) expect(scheduleFor({ weekday: d, hour: 10 })).toBe(WEEKDAY_SCHEDULE);
    expect(scheduleFor({ weekday: 5, hour: 10 })).toBe(WEEKEND_SCHEDULE);
    expect(scheduleFor({ weekday: 6, hour: 10 })).toBe(WEEKEND_SCHEDULE);
  });

  it('finds the block covering an hour and wraps past midnight', () => {
    expect(blockAt(WEEKDAY_SCHEDULE, 10)?.label).toBe('work');
    expect(blockAt(WEEKDAY_SCHEDULE, 23)?.label).toBe('night');
    expect(blockAt(WEEKDAY_SCHEDULE, 2)?.label).toBe('night'); // 02:00 next day
    expect(blockAt(WEEKDAY_SCHEDULE, 8)?.label).toBe('wake');
  });

  it('adds a preference bonus only for favoured kinds', () => {
    expect(scheduleBonus(WEEKDAY_SCHEDULE, 'work', 10)).toBe(0.5);
    expect(scheduleBonus(WEEKDAY_SCHEDULE, 'sleep', 10)).toBe(0);
    expect(scheduleBonus(WEEKDAY_SCHEDULE, 'sleep', 23)).toBe(0.6);
  });

  it('adds overlapping blocks: lunch favours eating inside the work block', () => {
    expect(scheduleBonus(WEEKDAY_SCHEDULE, 'eat', 12)).toBe(0.2);
  });

  it('is a preference, not a hard rule: every bonus is smaller than a full need', () => {
    // 1 = a completely empty need, so a real need always beats a routine nudge.
    for (const block of [...WEEKDAY_SCHEDULE.blocks, ...WEEKEND_SCHEDULE.blocks]) {
      expect(block.bonus).toBeLessThan(1);
    }
  });

  it('is reproducible: the same clock gives the same block', () => {
    const a = blockAt(WEEKDAY_SCHEDULE, 18);
    const b = blockAt(WEEKDAY_SCHEDULE, 18);
    expect(a).toBe(b);
    expect(clockAt(0, 18).hour).toBe(18);
  });
});
