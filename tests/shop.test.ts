import { describe, expect, it } from 'vitest';
import { SHOP_ID, createShop } from '../sim/shop.ts';
import { createTestMap } from '../sim/map.ts';
import { WALL_HEIGHT } from '../sim/home.ts';

describe('createShop', () => {
  const shop = createShop();

  it('has a floor, walls, a door and a shelf plus a till', () => {
    const kinds = shop.boxes.map((b) => b.kind);
    expect(kinds.filter((k) => k === 'floor')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'wall')).toHaveLength(5);
    expect(kinds.filter((k) => k === 'door')).toHaveLength(1);
    const ids = shop.boxes
      .filter((b) => b.objectId)
      .map((b) => b.objectId)
      .sort();
    expect(ids).toEqual(['shelf_supermarket', 'till_supermarket']);
  });

  it('registers both shopping points as objects that offer buy', () => {
    expect(shop.registry.byOffer('buy').map((o) => o.id)).toEqual([
      'shelf_supermarket',
      'till_supermarket',
    ]);
    for (const object of shop.registry.all()) {
      expect(object.location).toBe(SHOP_ID);
    }
  });

  it('places every box inside the footprint with full-height walls', () => {
    const { minX, maxX, minZ, maxZ } = shop.footprint;
    for (const object of shop.registry.all()) {
      expect(object.position.x).toBeGreaterThanOrEqual(minX);
      expect(object.position.x).toBeLessThanOrEqual(maxX);
      expect(object.position.z).toBeGreaterThanOrEqual(minZ);
      expect(object.position.z).toBeLessThanOrEqual(maxZ);
    }
    for (const b of shop.boxes.filter((box) => box.kind === 'wall')) {
      expect(b.h).toBe(WALL_HEIGHT);
    }
  });

  it('has a door gap with no wall across it', () => {
    const { door } = shop.footprint;
    const acrossDoor = shop.boxes.filter(
      (b) =>
        b.kind !== 'door' &&
        Math.abs(b.z - door.z) < 0.5 &&
        Math.abs(b.x - door.x) < 0.5,
    );
    expect(acrossDoor).toEqual([]);
  });

  it('does not sit on a road or sidewalk of the test map', () => {
    const map = createTestMap();
    const { minX, maxX, minZ, maxZ } = shop.footprint;
    for (const road of map.roads) {
      const overlapX =
        Math.min(maxX, road.cx + road.w / 2) - Math.max(minX, road.cx - road.w / 2);
      const overlapZ =
        Math.min(maxZ, road.cz + road.h / 2) - Math.max(minZ, road.cz - road.h / 2);
      expect(overlapX <= 0 || overlapZ <= 0).toBe(true);
    }
    for (const node of map.graph.nodes()) {
      const inside = node.x > minX && node.x < maxX && node.z > minZ && node.z < maxZ;
      expect(inside).toBe(false);
    }
  });

  it('is reproducible: two builds give identical boxes', () => {
    expect(createShop().boxes).toEqual(shop.boxes);
  });

  it('keeps its roof out of the shell, so the cutaway hides it alone (11.2)', () => {
    expect(shop.boxes.some((b) => b.kind === 'roof')).toBe(false);
    expect(shop.roofs).toHaveLength(1);
    expect(shop.roofs[0]!.kind).toBe('roof');
  });
});
