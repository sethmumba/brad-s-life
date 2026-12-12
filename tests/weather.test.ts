// Weather (instruction.md step 9.5): a seeded, stateless forecast per 3-hour
// block, and the crowd thinning it causes. The look (sky, fog, particles) is
// checked in the browser; here the sim's half is proved headless.

import { describe, expect, it } from 'vitest';
import { SimClock } from '../sim/clock.ts';
import {
  WEATHER_BLOCK_SECONDS,
  WEATHER_KINDS,
  weatherAt,
  weatherCrowdFactor,
} from '../sim/weather.ts';
import type { WeatherState } from '../sim/weather.ts';
import { PedestrianCrowd, pedestrianTargetCount } from '../sim/pedestrians.ts';
import { createCrowdHubs, crowdCountAt } from '../sim/crowd.ts';
import { createTestMap } from '../sim/map.ts';
import { createWorld } from '../sim/world.ts';

/** A clock on a given day of the year and hour (seasons follow dayOfYear). */
function clockAt(dayOfYear: number, hour: number): SimClock {
  return new SimClock({ startDayOfYear: dayOfYear, startMinutes: hour * 60 });
}

describe('weather forecast', () => {
  it('is a pure function of the clock and the seed', () => {
    const a = weatherAt(clockAt(200, 14).state, 42);
    const b = weatherAt(clockAt(200, 14).state, 42);
    expect(a).toEqual(b);
  });

  it('holds still inside a block and changes across seeds', () => {
    const clock = clockAt(200, 14);
    const first = weatherAt(clock.state, 1);
    // Same block, five game minutes later: same weather.
    const later = new SimClock({ startDayOfYear: 200, startMinutes: 14 * 60 + 5 });
    expect(weatherAt(later.state, 1)).toEqual(first);
    // Different seed: some block differs somewhere in a year.
    const differs = Array.from({ length: 24 }, (_, i) =>
      weatherAt(clockAt(200, i).state, 1).kind !== weatherAt(clockAt(200, i).state, 2).kind,
    ).some(Boolean);
    expect(differs).toBe(true);
    expect(WEATHER_BLOCK_SECONDS).toBe(3 * 60 * 60);
  });

  it('only snows in winter and never leaves the known kinds', () => {
    for (let day = 1; day <= 365; day += 1) {
      for (let hour = 0; hour < 24; hour += 3) {
        const weather = weatherAt(clockAt(day, hour).state, 7);
        expect(WEATHER_KINDS).toContain(weather.kind);
        if (weather.kind === 'snow') expect(day).toBeGreaterThan(273);
        if (weather.kind === 'clear') {
          expect(weather.intensity).toBe(0);
        } else {
          expect(weather.intensity).toBeGreaterThan(0);
          expect(weather.intensity).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});

describe('weather thins the crowd', () => {
  const rain: WeatherState = { kind: 'rain', intensity: 0.8 };
  const snow: WeatherState = { kind: 'snow', intensity: 0.8 };

  it('keeps fewer people on the streets', () => {
    const clock = clockAt(120, 8);
    const clear = pedestrianTargetCount(clock.state);
    const wet = pedestrianTargetCount(clock.state, rain);
    const cold = pedestrianTargetCount(clock.state, snow);
    expect(wet).toBeLessThan(clear);
    expect(cold).toBeLessThan(clear);
    // Clear weather costs nothing.
    expect(weatherCrowdFactor(undefined)).toBe(1);
    expect(weatherCrowdFactor({ kind: 'clear', intensity: 0 })).toBe(1);
  });

  it('empties the park and the shop queue', () => {
    const world = createWorld();
    const hubs = createCrowdHubs(world);
    const clock = clockAt(160, 12);
    const before = hubs.reduce((sum, hub) => sum + crowdCountAt(hub, clock.state), 0);
    const after = hubs.reduce((sum, hub) => sum + crowdCountAt(hub, clock.state, snow), 0);
    expect(before).toBeGreaterThan(0);
    expect(after).toBeLessThan(before);
  });

  it('makes the walking pool shrink at once when the rain starts', () => {
    const graph = createTestMap().graph;
    const crowd = new PedestrianCrowd(graph, 3);
    const clock = clockAt(120, 8);
    const focus = { x: 0, z: 0 };
    for (let i = 0; i < 40; i += 1) crowd.tick(10, focus, clock.state);
    const dry = crowd.count;
    expect(dry).toBeGreaterThan(0);
    crowd.tick(10, focus, clock.state, snow);
    expect(crowd.count).toBeLessThan(dry);
  });
});
