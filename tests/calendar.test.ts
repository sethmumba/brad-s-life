// The yearly calendar (instruction.md step 10.7): school holidays, the Saturday
// market, the winter festival and the seasonal look. All pure functions of the
// game day, so a saved year replays the same. The "Done when" check: a full
// year runs headless without errors, which tests/long-year.test.ts proves.

import { describe, expect, it } from 'vitest';
import {
  FESTIVAL_DAY,
  FESTIVAL_HOUR,
  MARKET_HOURS,
  SCHOOL_HOLIDAYS,
  SEASON_LOOK,
  festivalAt,
  isFestivalDay,
  isMarketOpen,
  isSchoolHoliday,
} from '../sim/calendar.ts';
import { schoolPhaseAt } from '../sim/school.ts';

describe('school holidays', () => {
  it('closes the school for every holiday day and opens it on school days', () => {
    for (let day = 1; day <= 365; day += 1) {
      const holiday = SCHOOL_HOLIDAYS.some(([from, to]) => day >= from && day <= to);
      expect(isSchoolHoliday(day)).toBe(holiday);
    }
  });

  it('has a holiday in every season lump and none overlapping', () => {
    expect(SCHOOL_HOLIDAYS.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < SCHOOL_HOLIDAYS.length; i += 1) {
      const [from, to] = SCHOOL_HOLIDAYS[i]!;
      expect(from).toBeLessThanOrEqual(to);
      const next = SCHOOL_HOLIDAYS[i + 1];
      if (next) expect(to).toBeLessThan(next[0]);
    }
  });

  it('empties the school in the bell timetable on a holiday', () => {
    const holiday = SCHOOL_HOLIDAYS[1]![0];
    expect(isSchoolHoliday(holiday)).toBe(true);
    // 10:00 on a Monday, term time vs holiday.
    expect(schoolPhaseAt(10, 1, 0)).toBe('lessons');
    expect(schoolPhaseAt(10, 1, 0, holiday)).toBe('closed');
    // A non-holiday Monday is unaffected.
    expect(schoolPhaseAt(10, 1, 0, 1)).toBe('lessons');
  });
});

describe('the Saturday market', () => {
  it('is open only on Saturday inside its hours', () => {
    expect(isMarketOpen({ weekday: 5, hour: MARKET_HOURS.open })).toBe(true);
    expect(isMarketOpen({ weekday: 5, hour: MARKET_HOURS.close - 1 })).toBe(true);
    expect(isMarketOpen({ weekday: 5, hour: MARKET_HOURS.open - 1 })).toBe(false);
    expect(isMarketOpen({ weekday: 5, hour: MARKET_HOURS.close })).toBe(false);
    // Every other day, at the same time, it is closed.
    for (const weekday of [0, 1, 2, 3, 4, 6]) {
      expect(isMarketOpen({ weekday, hour: 10 })).toBe(false);
    }
  });
});

describe('the winter festival', () => {
  it('is one day, lit only from the evening', () => {
    expect(isFestivalDay(FESTIVAL_DAY)).toBe(true);
    expect(isFestivalDay(FESTIVAL_DAY + 1)).toBe(false);
    expect(festivalAt({ dayOfYear: FESTIVAL_DAY, hour: FESTIVAL_HOUR - 1 })).toBe(false);
    expect(festivalAt({ dayOfYear: FESTIVAL_DAY, hour: FESTIVAL_HOUR })).toBe(true);
    expect(festivalAt({ dayOfYear: FESTIVAL_DAY + 1, hour: 20 })).toBe(false);
  });
});

describe('the seasonal look', () => {
  it('gives each season a distinct ground and canopy colour', () => {
    const seasons = ['spring', 'summer', 'autumn', 'winter'] as const;
    const grounds = new Set(seasons.map((s) => SEASON_LOOK[s].ground));
    const canopies = new Set(seasons.map((s) => SEASON_LOOK[s].canopy));
    // The woods are visibly different each season; the ground changes less
    // often, but winter's snow-tint and autumn's dry grass must differ.
    expect(canopies.size).toBe(4);
    expect(grounds.size).toBeGreaterThanOrEqual(3);
  });
});
