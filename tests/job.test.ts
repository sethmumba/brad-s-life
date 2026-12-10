import { describe, expect, it } from 'vitest';
import { PAID_HOURS_PER_MONTH, SALARY_PER_GAME_HOUR } from '../sim/money.ts';
import { isPaidTime, payForWork } from '../sim/job.ts';

const at = (weekday: number, hour: number) => ({ weekday, hour });

describe('paid work window', () => {
  it('pays on weekdays between 09:00 and 17:00 only', () => {
    expect(isPaidTime(at(0, 9))).toBe(true); // Monday 09:00
    expect(isPaidTime(at(4, 16))).toBe(true); // Friday 16:xx
    expect(isPaidTime(at(4, 17))).toBe(false); // 17:00 is off the clock
    expect(isPaidTime(at(2, 8))).toBe(false); // before 09:00
    expect(isPaidTime(at(5, 12))).toBe(false); // Saturday
    expect(isPaidTime(at(6, 12))).toBe(false); // Sunday
  });

  it('earns a full game hour of salary for 60 paid minutes', () => {
    expect(payForWork(at(1, 10), 60)).toBeCloseTo(SALARY_PER_GAME_HOUR);
    expect(payForWork(at(1, 10), 30)).toBeCloseTo(SALARY_PER_GAME_HOUR / 2);
  });

  it('pays nothing outside the window or for bad durations', () => {
    expect(payForWork(at(5, 12), 60)).toBe(0); // weekend
    expect(payForWork(at(1, 20), 60)).toBe(0); // evening
    expect(payForWork(at(1, 10), 0)).toBe(0);
    expect(payForWork(at(1, 10), -5)).toBe(0);
    expect(payForWork(at(1, 10), Number.NaN)).toBe(0);
  });

  it('pays the monthly salary over a month of paid hours', () => {
    // 20 workdays × the ~2 paid hours the routine actually works = PAID_HOURS_PER_MONTH.
    const month = payForWork(at(0, 10), PAID_HOURS_PER_MONTH * 60);
    expect(month).toBeCloseTo(SALARY_PER_GAME_HOUR * PAID_HOURS_PER_MONTH);
  });
});
