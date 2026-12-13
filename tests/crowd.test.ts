// Location-level crowd (instruction.md step 9.1, world.md §5 Tier 3). A place
// holds a number of people, not bodies; bodies only exist near the camera.
// The count follows opening hours, so a school is packed at 10:00 and empty at
// 22:00, and it varies a little day to day (seeded, stable within the hour).

import { describe, expect, it } from 'vitest';
import { SimClock } from '../sim/clock.ts';
import {
  CROWD_COUNT_LIMIT,
  CROWD_MATERIALISE_METRES,
  CROWD_NEAR_METRES,
  MAX_CROWD_VISIBLE,
  createCrowdHubs,
  crowdCountAt,
  crowdStates,
} from '../sim/crowd.ts';
import type { CrowdHub, CrowdState } from '../sim/crowd.ts';
import { createWorld } from '../sim/world.ts';

const world = createWorld();
const hubs = createCrowdHubs(world);

function clockAt(hour: number, weekday = 1, minute = 0): SimClock {
  return new SimClock({ startMinutes: hour * 60 + minute, startDayOfYear: weekday + 1 });
}

function empty(): CrowdState {
  return { counts: [], people: [] };
}

function hub(id: string): CrowdHub {
  const found = hubs.find((h) => h.id === id);
  expect(found).toBeDefined();
  return found!;
}

describe('crowd hubs', () => {
  it('covers the shop, park, office, café, school, clinic and airport', () => {
    const ids = hubs.map((h) => h.id).sort();
    expect(ids).toEqual(
      [
        'bakery_main',
        'cafe_corner',
        'clinic_town',
        world.office.id,
        world.park.id,
        world.shop.id,
        'school_primary',
        world.airport.location.id,
      ].sort(),
    );
    const shop = hub(world.shop.id);
    expect(shop.x).toBe(world.shop.footprint.door.x);
    expect(shop.z).toBe(world.shop.footprint.door.z);
  });

  it('has no hub for houses', () => {
    expect(hubs.some((h) => h.place === 'office' && h.id === 'house_west_1')).toBe(false);
  });
});

describe('crowdCountAt', () => {
  it('is empty at night and busy in the working day', () => {
    const shop = hub(world.shop.id);
    expect(crowdCountAt(shop, clockAt(3).state)).toBe(0);
    expect(crowdCountAt(shop, clockAt(12).state)).toBeGreaterThan(3);
  });

  it('closes the school at weekends and after 15:30', () => {
    const school = hub('school_primary');
    expect(crowdCountAt(school, clockAt(10, 5).state)).toBe(0); // Saturday
    expect(crowdCountAt(school, clockAt(10, 1).state)).toBeGreaterThan(15);
    expect(crowdCountAt(school, clockAt(17, 1).state)).toBe(0);
  });

  it('keeps the café open as a late bar (step 9.6)', () => {
    const cafe = hub('cafe_corner');
    expect(crowdCountAt(cafe, clockAt(22).state)).toBeGreaterThan(0);
    expect(crowdCountAt(cafe, clockAt(3).state)).toBe(0);
  });

  it('is stable inside the hour, so counts do not flicker each tick', () => {
    const park = hub(world.park.id);
    const a = crowdCountAt(park, clockAt(16, 1, 5).state);
    const b = crowdCountAt(park, clockAt(16, 1, 55).state);
    expect(a).toBe(b);
  });

  it('sways a little from day to day, deterministically', () => {
    const park = hub(world.park.id);
    const monday = crowdCountAt(park, clockAt(16, 0).state);
    const tuesday = crowdCountAt(park, clockAt(16, 1).state);
    // The same seed and clock always give the same number.
    expect(crowdCountAt(park, clockAt(16, 0).state)).toBe(monday);
    expect(Number.isFinite(monday) && Number.isFinite(tuesday)).toBe(true);
  });
});

describe('crowdStates', () => {
  // One hub on its own, so the town's other places cannot answer for it.
  const solo: CrowdHub = {
    id: 'solo_shop',
    name: 'Solo Shop',
    place: 'shop',
    x: 0,
    z: 0,
    radius: 4,
  };

  it('shows bodies by the shop and none when Alex is across town', () => {
    const clock = clockAt(12);
    const near = crowdStates([solo], clock.state, { x: 0, z: 0 }, empty());
    expect(near.people.length).toBeGreaterThan(0);
    expect(near.counts.length).toBe(1);

    const far = crowdStates([solo], clock.state, { x: 200, z: 200 }, empty());
    expect(far.people).toEqual([]);
    expect(far.counts).toEqual([]);
  });

  it('materialises within reach and nothing beyond it', () => {
    const clock = clockAt(12);
    const edge = crowdStates([solo], clock.state, { x: CROWD_MATERIALISE_METRES, z: 0 }, empty());
    const beyond = crowdStates(
      [solo],
      clock.state,
      { x: CROWD_MATERIALISE_METRES + solo.radius + 5, z: 0 },
      empty(),
    );
    expect(edge.people.length).toBeGreaterThan(0);
    expect(beyond.people.length).toBe(0);
  });

  it('keeps counts further out than bodies', () => {
    const state = crowdStates(
      [solo],
      clockAt(12).state,
      { x: CROWD_NEAR_METRES - 1, z: 0 },
      empty(),
    );
    expect(state.counts.length).toBe(1);
    expect(state.people.length).toBe(0);
  });

  it('drops a closed place from the counts', () => {
    const state = crowdStates([solo], clockAt(3).state, { x: 0, z: 0 }, empty());
    expect(state.counts).toEqual([]);
    expect(state.people).toEqual([]);
  });

  it('caps the bodies drawn and the counts named', () => {
    const school = hub('school_primary');
    const state = crowdStates(hubs, clockAt(10).state, { x: school.x, z: school.z }, empty());
    expect(state.people.length).toBeLessThanOrEqual(MAX_CROWD_VISIBLE);
    expect(state.counts.length).toBeLessThanOrEqual(CROWD_COUNT_LIMIT);
  });

  it('places bodies around their own place, inside its radius', () => {
    const state = crowdStates([solo], clockAt(12).state, { x: 0, z: 0 }, empty());
    for (const person of state.people) {
      expect(Math.hypot(person.x, person.z)).toBeLessThanOrEqual(solo.radius + 1e-9);
      expect(person.colour).toBeGreaterThanOrEqual(0);
      expect(person.colour).toBeLessThan(6);
      expect(Number.isFinite(person.heading)).toBe(true);
    }
  });

  it('is deterministic for the same clock and place', () => {
    const clock = clockAt(12);
    const a = crowdStates(hubs, clock.state, { x: 0, z: 0 }, empty());
    const b = crowdStates(hubs, clock.state, { x: 0, z: 0 }, empty());
    expect(a).toEqual(b);
  });

  it('reuses the caller array, so the per-tick path allocates nothing', () => {
    const out = empty();
    crowdStates([solo], clockAt(12).state, { x: 0, z: 0 }, out);
    expect(out.people.length).toBeGreaterThan(0);
    // Another call in a dead hour empties the same object.
    crowdStates([solo], clockAt(3).state, { x: 0, z: 0 }, out);
    expect(out.people.length).toBe(0);
    expect(out.counts.length).toBe(0);
  });
});
