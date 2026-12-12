// Weather (instruction.md step 9.5). Sky, fog and rain/snow are drawn by the
// client; this module only decides what the weather *is*, so the sim and the
// renderer agree and a saved day replays the same sky.
//
// Stateless and seeded: the weather for a 3-game-hour block is a pure function
// of the block index, the season and one seed. No tick state to save, and the
// same seed gives the same forecast.

import type { ClockState, Season } from './clock.ts';
import { createRng } from './rng.ts';

export type WeatherKind = 'clear' | 'rain' | 'fog' | 'snow';

export interface WeatherState {
  kind: WeatherKind;
  /** 0 = none, 1 = heavy. Meaningless for 'clear'. */
  intensity: number;
}

export const WEATHER_KINDS: readonly WeatherKind[] = ['clear', 'rain', 'fog', 'snow'];

/** Weather holds for this long before it may change. */
export const WEATHER_BLOCK_SECONDS = 3 * 60 * 60;

/** Relative chance of each kind per season. Snow only when it is cold. */
function weightsFor(season: Season): Record<WeatherKind, number> {
  switch (season) {
    case 'winter':
      return { clear: 45, rain: 10, fog: 10, snow: 35 };
    case 'autumn':
      return { clear: 55, rain: 25, fog: 20, snow: 0 };
    case 'spring':
      return { clear: 55, rain: 30, fog: 15, snow: 0 };
    case 'summer':
      return { clear: 75, rain: 15, fog: 10, snow: 0 };
  }
}

/** The weather at this moment. Pure: same clock + seed, same answer. */
export function weatherAt(clock: ClockState, seed = 0x77ea): WeatherState {
  const seconds =
    (clock.dayOfYear - 1) * 86400 + clock.hour * 3600 + clock.minute * 60 + clock.second;
  const block = Math.floor(seconds / WEATHER_BLOCK_SECONDS);
  const rng = createRng((seed ^ Math.imul(block, 2654435761)) >>> 0);
  const weights = weightsFor(clock.season);
  let total = 0;
  for (const kind of WEATHER_KINDS) total += weights[kind];
  let roll = rng() * total;
  let kind: WeatherKind = 'clear';
  for (const option of WEATHER_KINDS) {
    roll -= weights[option];
    if (roll <= 0) {
      kind = option;
      break;
    }
  }
  const intensity = kind === 'clear' ? 0 : 0.35 + rng() * 0.65;
  return { kind, intensity };
}

/**
 * How much of the usual crowd turns out. Bad weather keeps people indoors; the
 * heavier it is, the fewer stay out. A missing weather means clear.
 */
export function weatherCrowdFactor(weather: WeatherState | undefined): number {
  if (!weather || weather.kind === 'clear') return 1;
  const base: Record<'rain' | 'fog' | 'snow', number> = { rain: 0.5, fog: 0.7, snow: 0.4 };
  const floor = base[weather.kind];
  return floor + (1 - floor) * (1 - weather.intensity) * 0.5;
}
