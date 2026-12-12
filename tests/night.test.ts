// Night life (instruction.md step 9.6): the darkness ramp, which windows are
// lit and where the street lamps stand. The renderer draws these; the sim only
// hands over the clock and the map.

import { describe, expect, it } from 'vitest';
import {
  DAWN_END_HOUR,
  DAWN_START_HOUR,
  DUSK_START_HOUR,
  NIGHT_FULL_HOUR,
  nightLevel,
  streetLights,
  windowLit,
} from '../sim/night.ts';
import { createTestMap } from '../sim/map.ts';
import { createDistrict } from '../sim/district.ts';
import { createWorld } from '../sim/world.ts';
import { SimClock } from '../sim/clock.ts';

function clockAt(hour: number, minute = 0): SimClock {
  return new SimClock({ startMinutes: hour * 60 + minute });
}

const district = createDistrict();
const world = createWorld();

describe('nightLevel', () => {
  it('is dark at noon, fully dark at night, and ramps at dusk and dawn', () => {
    expect(nightLevel(clockAt(12).state)).toBe(0);
    expect(nightLevel(clockAt(23).state)).toBe(1);
    expect(nightLevel(clockAt(2).state)).toBe(1);
    // Dusk starts a fade rather than a switch.
    const early = nightLevel(clockAt(DUSK_START_HOUR, 30).state);
    const late = nightLevel(clockAt(NIGHT_FULL_HOUR - 1, 0).state);
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(late);
    expect(late).toBeLessThan(1);
    expect(nightLevel(clockAt(NIGHT_FULL_HOUR).state)).toBe(1);
    // Dawn fades back to daylight.
    expect(nightLevel(clockAt(DAWN_START_HOUR).state)).toBe(1);
    expect(nightLevel(clockAt(DAWN_END_HOUR).state)).toBe(0);
  });
});

describe('windowLit', () => {
  it('is dark by day and mostly lit by night', () => {
    const house = district.buildings.find((b) => b.type === 'house')!;
    expect(windowLit(house.id, house.type, 0, clockAt(12).state)).toBe(false);
    // Most of a house's windows are on at 23:00.
    let lit = 0;
    for (let i = 0; i < 20; i += 1) {
      if (windowLit(house.id, house.type, i, clockAt(23).state)) lit += 1;
    }
    expect(lit).toBeGreaterThan(10);
  });

  it('turns a closed shop dark but keeps the café lit late', () => {
    const shop = district.buildings.find((b) => b.type === 'shop')!;
    const cafe = district.buildings.find((b) => b.type === 'cafe')!;
    const anyLit = (b: (typeof district.buildings)[number], hour: number, minute = 0): boolean =>
      Array.from({ length: 20 }, (_, i) => windowLit(b.id, b.type, i, clockAt(hour, minute).state)).some(Boolean);
    expect(anyLit(shop, 22)).toBe(false);
    expect(anyLit(shop, 19, 30)).toBe(true);
    // The café is the late bar (step 9.6): still lit at midnight.
    expect(anyLit(cafe, 0)).toBe(true);
  });

  it('is deterministic per building and window', () => {
    const house = district.buildings[0]!;
    const a = windowLit(house.id, house.type, 3, clockAt(22).state);
    const b = windowLit(house.id, house.type, 3, clockAt(22).state);
    expect(a).toBe(b);
  });
});

describe('streetLights', () => {
  it('puts lamps along every road, clear of the driving lanes', () => {
    const map = createTestMap();
    const lamps = streetLights(map);
    expect(lamps.length).toBeGreaterThan(10);
    for (const road of map.roads) {
      const onRoad = lamps.some((lamp) => {
        const horizontal = road.w >= road.h;
        const half = (horizontal ? road.h : road.w) / 2;
        const across = horizontal ? Math.abs(lamp.z - road.cz) : Math.abs(lamp.x - road.cx);
        return across >= half - 0.01;
      });
      expect(onRoad).toBe(true);
    }
    // No lamp stands in the middle of an intersection's lanes.
    const centre = lamps.filter((lamp) => Math.abs(lamp.x) < 6 && Math.abs(lamp.z) < 6);
    expect(centre.length).toBe(0);
  });

  it('derives the lamps from the same map the world uses', () => {
    expect(streetLights(world.map).length).toBeGreaterThan(0);
  });
});
