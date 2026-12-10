import { describe, expect, it } from 'vitest';
import { PARK_ID, createPark } from '../sim/park.ts';
import { createTestMap } from '../sim/map.ts';
import { ROAD_WIDTH } from '../sim/map.ts';

describe('createPark', () => {
  const park = createPark();

  it('has a grass floor, a pond and two benches', () => {
    const kinds = park.boxes.map((b) => b.kind);
    expect(kinds.filter((k) => k === 'floor')).toHaveLength(1);
    expect(park.registry.all()).toHaveLength(2);
    expect(park.registry.all().map((o) => o.id)).toEqual(['bench_park', 'bench_park_east']);
  });

  it('registers benches that offer sitting, resting and talking', () => {
    for (const bench of park.registry.all()) {
      expect(bench.location).toBe(PARK_ID);
      expect(bench.offers).toEqual(expect.arrayContaining(['relax', 'social', 'rest']));
      expect(bench.effects.fun).toBeGreaterThan(0);
    }
  });

  it('sits clear of the main street', () => {
    const halfRoad = ROAD_WIDTH / 2;
    expect(park.footprint.minZ).toBeGreaterThan(halfRoad);
  });

  it('has a gate that snaps to a real node', () => {
    const node = createTestMap().graph.nearest(park.footprint.door.x, park.footprint.door.z);
    expect(node).not.toBeNull();
  });

  it('is reproducible', () => {
    expect(createPark().boxes).toEqual(park.boxes);
  });
});
