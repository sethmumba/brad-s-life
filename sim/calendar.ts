// The year (instruction.md step 10.7): the fixed calendar the town lives by —
// school holidays, the Saturday market, the winter festival — and the cheap
// seasonal look data the renderer skins the ground and the woods with. Like the
// weather and the seeded events, all of it is a pure function of the game day,
// so a saved life replays the same year. No Three.js, no DOM.

import type { Season } from './clock.ts';

/** Inclusive day-of-year ranges when the school is shut. Days are 1..365. */
export const SCHOOL_HOLIDAYS: readonly (readonly [from: number, to: number])[] = [
  [59, 66], // spring half-term week
  [183, 210], // four weeks of summer
  [359, 365], // the last week of the year
];

/** True when the school is on holiday this day of the year. */
export function isSchoolHoliday(dayOfYear: number): boolean {
  return SCHOOL_HOLIDAYS.some(([from, to]) => dayOfYear >= from && dayOfYear <= to);
}

/** The market square is open Saturday morning until early afternoon. */
export const MARKET_HOURS = { open: 8, close: 14 } as const;

/** True on Saturdays inside the market window. */
export function isMarketOpen(clock: { weekday: number; hour: number }): boolean {
  return (
    clock.weekday === 5 &&
    clock.hour >= MARKET_HOURS.open &&
    clock.hour < MARKET_HOURS.close
  );
}

/** The winter festival: one day near the end of the year. */
export const FESTIVAL_DAY = 357;
/** The festival lights up the park in the evening. */
export const FESTIVAL_HOUR = 17;

export function isFestivalDay(dayOfYear: number): boolean {
  return dayOfYear === FESTIVAL_DAY;
}

/** True once the festival is due today (its evening hour has arrived). */
export function festivalAt(clock: { dayOfYear: number; hour: number }): boolean {
  return isFestivalDay(clock.dayOfYear) && clock.hour >= FESTIVAL_HOUR;
}

/**
 * How the town looks in each season. Ground is the plane under everything;
 * canopy tints the woods (spring green, summer deep green, autumn gold, winter
 * bare). Both are existing palette entries, so the seasonal skin adds no
 * material. Snow is the weather's job (step 9.5).
 */
export const SEASON_LOOK: Record<Season, { ground: number; canopy: number }> = {
  spring: { ground: 0x5f8a4a, canopy: 0x5f8f4e },
  summer: { ground: 0x628f45, canopy: 0x445c33 },
  autumn: { ground: 0x7d8a45, canopy: 0xd9b44a },
  winter: { ground: 0x8a8f78, canopy: 0x7c5738 },
};
