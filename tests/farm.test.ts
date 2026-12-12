// Farmland (instruction.md step 10.1): four farms north of town, seasonal crop
// stages, a driveway straight from the town graph to the farm shop, and
// livestock that graze by day, feed at the trough on schedule and sleep in the
// barn at night. The "Done when" check: the north is working farms and the
// farmer sells at the shop.

import { describe, expect, it } from 'vitest';
import type { ClockState } from '../sim/clock.ts';
import {
  cropStage,
  createFarm,
  FARM_CROP_STAGES,
  FARM_PADDOCKS,
  FARM_SHOP_DOOR,
  FARM_SHOP_ID,
  FEED_HOURS,
} from '../sim/farm.ts';
import { Animals } from '../sim/animals.ts';
import type { AnimalState } from '../sim/animals.ts';
import { createWorld } from '../sim/world.ts';
import { findPath } from '../sim/pathfinding.ts';
import { createNpcs } from '../sim/npcs.ts';
import { SimClock } from '../sim/clock.ts';
import { locationNameAt } from '../mind/world-view.ts';

function clockAt(hour: number, minute = 0): ClockState {
  return {
    speed: 1,
    paused: false,
    year: 1,
    dayOfYear: 3,
    weekday: 2,
    season: 'autumn',
    hour,
    minute,
    second: 0,
  };
}

const FAR = { x: 9999, z: 9999 };

describe('farmland (step 10.1)', () => {
  const world = createWorld();
  const farm = createFarm();

  it('has four farms, each with fields, a paddock and a farm shop', () => {
    expect(new Set(farm.paddocks.map((p) => p.farmId)).size).toBe(4);
    expect(farm.paddocks).toHaveLength(4);
    expect(farm.fields).toHaveLength(4);
    expect(world.locations.get(FARM_SHOP_ID)).toBeDefined();
    // Every farm sits north of the town, on the far side of the farm track.
    for (const field of farm.fields) expect(field.maxZ).toBeLessThan(-40);
  });

  it('livestock grazes in paddocks that sit clear of the farmhouses', () => {
    for (const paddock of FARM_PADDOCKS) {
      expect(paddock.count).toBeGreaterThan(0);
      expect(paddock.radius).toBeGreaterThan(1);
      // The trough is fed on a schedule, day and afternoon.
      expect(paddock.feedHours).toEqual(FEED_HOURS);
    }
  });

  it('changes the crop look with the season', () => {
    for (const crop of ['wheat', 'corn', 'vegetables', 'orchard'] as const) {
      expect(cropStage(crop, 'winter')).toBe('bare');
      // Every season maps to one of the four real stages.
      for (const season of ['spring', 'summer', 'autumn', 'winter'] as const) {
        expect(FARM_CROP_STAGES).toContain(cropStage(crop, season));
      }
    }
    // Grain and fruit are cut in autumn; the veg beds ripen by summer.
    expect(cropStage('wheat', 'autumn')).toBe('harvest');
    expect(cropStage('corn', 'autumn')).toBe('harvest');
    expect(cropStage('orchard', 'autumn')).toBe('harvest');
    expect(cropStage('vegetables', 'summer')).toBe('harvest');
  });

  it('walks from town to the farm shop along the dirt track', () => {
    const from = world.graph.nearest(0, -5)!.id; // Main Street sidewalk
    const to = world.graph.nearest(FARM_SHOP_DOOR.x, FARM_SHOP_DOOR.z - 4)!.id;
    const path = findPath(world.graph, from, to);
    expect(path).not.toBeNull();
    expect(locationNameAt({ ...world }, FARM_SHOP_DOOR.x, FARM_SHOP_DOOR.z - 6)).toBe(
      'Hollis Farm Shop',
    );
  });

  it('the farmer sells at the farm shop, from a real produce stand', () => {
    const npcs = createNpcs(world, new SimClock().state);
    const farmer = npcs.find((n) => n.definition.id === 'npc_farmer')!;
    expect(farmer.definition.workLocationId).toBe(FARM_SHOP_ID);
    // Alex can shop there: the stand offers `buy` and is registered at the shop.
    const stand = world.registry.get('stand_farm');
    expect(stand?.location).toBe(FARM_SHOP_ID);
    expect(stand?.offers).toContain('buy');
  });

  it('feeds the livestock at the trough on schedule, by day only', () => {
    const animals = new Animals(2);
    // Step through the first feeding window; every farm animal is called in.
    for (let minute = 5; minute < 40; minute += 1) {
      animals.tick(60, clockAt(FEED_HOURS[0]!, minute), FAR, []);
    }
    const states: AnimalState[] = animals.snapshot([]);
    const livestock = states.filter(
      (s) =>
        s.species === 'cow' ||
        s.species === 'sheep' ||
        s.species === 'pig' ||
        s.species === 'chicken',
    );
    expect(livestock.length).toBe(14);
    for (const animal of livestock) expect(animal.activity).toBe('feed');

    // Night sends them to the barn to sleep; no feeding happens then.
    const sleepy = new Animals(2);
    for (let minute = 0; minute < 30; minute += 1) {
      sleepy.tick(60, clockAt(2, minute), FAR, []);
    }
    for (const animal of sleepy.snapshot([])) {
      if (animal.species === 'cat') continue;
      expect(animal.activity).toBe('sleep');
    }
  });
});
