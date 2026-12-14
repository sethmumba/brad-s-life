import { describe, expect, it } from 'vitest';
import { OFFICE_ID, createOffice } from '../sim/office.ts';
import { createTestMap } from '../sim/map.ts';
import { WALL_HEIGHT } from '../sim/home.ts';

describe('createOffice', () => {
  const office = createOffice();

  it('has a floor, walls, a door and the three work objects', () => {
    const kinds = office.boxes.map((b) => b.kind);
    expect(kinds.filter((k) => k === 'floor')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'wall')).toHaveLength(5);
    expect(kinds.filter((k) => k === 'door')).toHaveLength(1);
    const ids = office.boxes
      .filter((b) => b.objectId)
      .map((b) => b.objectId)
      .sort();
    expect(ids).toEqual(['coffee_office', 'desk_office', 'meeting_office']);
  });

  it('registers a desk offering work, plus coffee and a meeting table', () => {
    expect(office.registry.byOffer('work').map((o) => o.id)).toEqual([
      'desk_office',
    ]);
    expect(office.registry.byOffer('drink').map((o) => o.id)).toEqual([
      'coffee_office',
    ]);
    expect(office.registry.byOffer('social').map((o) => o.id)).toEqual([
      'meeting_office',
    ]);
    for (const object of office.registry.all()) {
      expect(object.location).toBe(OFFICE_ID);
    }
  });

  it('places every box inside the footprint with full-height walls', () => {
    const { minX, maxX, minZ, maxZ } = office.footprint;
    for (const object of office.registry.all()) {
      expect(object.position.x).toBeGreaterThanOrEqual(minX);
      expect(object.position.x).toBeLessThanOrEqual(maxX);
      expect(object.position.z).toBeGreaterThanOrEqual(minZ);
      expect(object.position.z).toBeLessThanOrEqual(maxZ);
    }
    for (const b of office.boxes.filter((box) => box.kind === 'wall')) {
      expect(b.h).toBe(WALL_HEIGHT);
    }
  });

  it('has a door gap with no wall across it', () => {
    const { door } = office.footprint;
    const acrossDoor = office.boxes.filter(
      (b) =>
        b.kind !== 'door' &&
        Math.abs(b.z - door.z) < 0.5 &&
        Math.abs(b.x - door.x) < 0.5,
    );
    expect(acrossDoor).toEqual([]);
  });

  it('does not sit on a road or sidewalk of the test map', () => {
    const map = createTestMap();
    const { minX, maxX, minZ, maxZ } = office.footprint;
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
    expect(createOffice().boxes).toEqual(office.boxes);
  });

  it('keeps its roof out of the shell, so the cutaway hides it alone (11.2)', () => {
    expect(office.boxes.some((b) => b.kind === 'roof')).toBe(false);
    expect(office.roofs).toHaveLength(1);
    expect(office.roofs[0]!.kind).toBe('roof');
    // The roof sits above the wall tops and covers the footprint.
    const { minX, maxX, minZ, maxZ } = office.footprint;
    const roof = office.roofs[0]!;
    expect(roof.y).toBeGreaterThan(WALL_HEIGHT);
    expect(roof.w).toBeGreaterThanOrEqual(maxX - minX);
    expect(roof.d).toBeGreaterThanOrEqual(maxZ - minZ);
  });

  it('has a loaded interior with desks, a meeting room and props (11.2)', () => {
    const { minX, maxX, minZ, maxZ } = office.footprint;
    expect(office.interior.length).toBeGreaterThan(10);
    expect(office.interior.some((b) => b.kind === 'prop')).toBe(true);
    expect(office.interior.some((b) => b.kind === 'floor')).toBe(true);
    for (const b of office.interior) {
      expect(b.x - b.w / 2).toBeGreaterThanOrEqual(minX - 0.5);
      expect(b.x + b.w / 2).toBeLessThanOrEqual(maxX + 0.5);
      expect(b.z - b.d / 2).toBeGreaterThanOrEqual(minZ - 0.5);
      expect(b.z + b.d / 2).toBeLessThanOrEqual(maxZ + 0.5);
    }
    // Kept out of the shell, so the shell stays cheap.
    expect(office.boxes.some((b) => b.kind === 'prop')).toBe(false);
    expect(createOffice().interior).toEqual(office.interior);
  });
});
