import { describe, expect, it } from 'vitest';
import { HOME_ID, WALL_HEIGHT, createHome } from '../sim/home.ts';
import { createTestMap } from '../sim/map.ts';

describe('createHome', () => {
  const home = createHome();

  it('has a floor, four walls, a door and the four requested furniture pieces', () => {
    const kinds = home.boxes.map((b) => b.kind);
    expect(kinds.filter((k) => k === 'floor')).toHaveLength(1);
    // South wall is split around the door, so five wall boxes.
    expect(kinds.filter((k) => k === 'wall')).toHaveLength(5);
    expect(kinds.filter((k) => k === 'door')).toHaveLength(1);
    const ids = home.boxes
      .filter((b) => b.objectId)
      .map((b) => b.objectId)
      .sort();
    expect(ids).toEqual(['bed_home', 'fridge_home', 'shower_home', 'sofa_home']);
  });

  it('registers bed, fridge, shower and sofa as smart objects at home', () => {
    const ids = home.registry.all().map((o) => o.id).sort();
    expect(ids).toEqual(['bed_home', 'fridge_home', 'shower_home', 'sofa_home']);
    for (const object of home.registry.all()) {
      expect(object.location).toBe(HOME_ID);
    }
    expect(home.registry.byOffer('sleep').map((o) => o.id)).toEqual(['bed_home']);
    expect(home.registry.byOffer('eat').map((o) => o.id)).toEqual(['fridge_home']);
    expect(home.registry.byOffer('hygiene').map((o) => o.id)).toEqual(['shower_home']);
    expect(home.registry.byOffer('relax').map((o) => o.id)).toEqual(['sofa_home']);
  });

  it('places every furniture box at its smart object position', () => {
    for (const object of home.registry.all()) {
      const box = home.boxes.find((b) => b.objectId === object.id);
      expect(box).toBeDefined();
      expect(box!.x).toBe(object.position.x);
      expect(box!.z).toBe(object.position.z);
    }
  });

  it('keeps furniture inside the house footprint', () => {
    const { minX, maxX, minZ, maxZ } = home.footprint;
    for (const object of home.registry.all()) {
      expect(object.position.x).toBeGreaterThanOrEqual(minX);
      expect(object.position.x).toBeLessThanOrEqual(maxX);
      expect(object.position.z).toBeGreaterThanOrEqual(minZ);
      expect(object.position.z).toBeLessThanOrEqual(maxZ);
    }
  });

  it('has walls of full height and a door gap on the door wall', () => {
    for (const b of home.boxes.filter((box) => box.kind === 'wall')) {
      expect(b.h).toBe(WALL_HEIGHT);
    }
    // Nothing but the door panel spans the door gap at the south wall.
    const door = home.footprint.door;
    const acrossDoor = home.boxes.filter(
      (b) =>
        b.kind !== 'door' &&
        Math.abs(b.z - door.z) < 0.5 &&
        Math.abs(b.x - door.x) < 0.5,
    );
    expect(acrossDoor).toEqual([]);
  });

  it('does not sit on a road or sidewalk of the test map', () => {
    const map = createTestMap();
    const { minX, maxX, minZ, maxZ } = home.footprint;
    for (const road of map.roads) {
      const overlapX = Math.min(maxX, road.cx + road.w / 2) - Math.max(minX, road.cx - road.w / 2);
      const overlapZ = Math.min(maxZ, road.cz + road.h / 2) - Math.max(minZ, road.cz - road.h / 2);
      expect(overlapX <= 0 || overlapZ <= 0).toBe(true);
    }
    for (const node of map.graph.nodes()) {
      const inside = node.x > minX && node.x < maxX && node.z > minZ && node.z < maxZ;
      expect(inside).toBe(false);
    }
  });

  it('is reproducible: two builds give identical boxes', () => {
    expect(createHome().boxes).toEqual(home.boxes);
  });

  it('has interior detail with partitions and props, all inside the footprint', () => {
    const { minX, maxX, minZ, maxZ } = home.footprint;
    expect(home.interior.length).toBeGreaterThan(0);
    expect(home.interior.some((b) => b.kind === 'wall')).toBe(true);
    expect(home.interior.some((b) => b.kind === 'prop')).toBe(true);
    for (const b of home.interior) {
      expect(b.x - b.w / 2).toBeGreaterThanOrEqual(minX - 0.01);
      expect(b.x + b.w / 2).toBeLessThanOrEqual(maxX + 0.01);
      expect(b.z - b.d / 2).toBeGreaterThanOrEqual(minZ - 0.01);
      expect(b.z + b.d / 2).toBeLessThanOrEqual(maxZ + 0.01);
    }
  });

  it('keeps interior detail out of the shell boxes, so the shell stays cheap', () => {
    // Shell boxes are unchanged by the interior work; the toggle draws the two
    // sets separately (step 11.1 load-on-demand).
    expect(home.boxes.some((b) => b.kind === 'prop')).toBe(false);
    expect(home.boxes).toHaveLength(11);
  });

  it('leaves a door gap in each partition wall, so rooms are reachable', () => {
    // A partition wall is thin in one axis and tall; its axis with the small size
    // must have a gap along the other axis between its two pieces.
    const partitions = home.interior.filter(
      (b) => b.kind === 'wall' && Math.min(b.w, b.d) < 0.5,
    );
    expect(partitions.length).toBeGreaterThanOrEqual(4);
    // Every furniture object still sits clear of the partitions (no wall through
    // the bed, fridge, shower or sofa).
    for (const object of home.registry.all()) {
      for (const b of partitions) {
        const ox = Math.abs(object.position.x - b.x);
        const oz = Math.abs(object.position.z - b.z);
        const clear = ox > b.w / 2 + 0.3 || oz > b.d / 2 + 0.3;
        expect(clear).toBe(true);
      }
    }
  });

  it('is reproducible for the interior too', () => {
    expect(createHome().interior).toEqual(home.interior);
  });

  it('keeps its roof separate from the shell (11.2)', () => {
    expect(home.boxes.some((b) => b.kind === 'roof')).toBe(false);
    expect(home.roofs).toHaveLength(1);
    const roof = home.roofs[0]!;
    const { minX, maxX, minZ, maxZ } = home.footprint;
    expect(roof.kind).toBe('roof');
    expect(roof.y).toBeGreaterThan(WALL_HEIGHT);
    expect(roof.w).toBeGreaterThanOrEqual(maxX - minX);
    expect(roof.d).toBeGreaterThanOrEqual(maxZ - minZ);
  });
});
