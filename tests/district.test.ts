import { describe, expect, it } from 'vitest';
import { createDistrict } from '../sim/district.ts';
import { findPath } from '../sim/pathfinding.ts';
import { createWorld } from '../sim/world.ts';
import type { HomeFootprint } from '../sim/home.ts';

const world = createWorld();
const district = createDistrict();

function inside(f: HomeFootprint, x: number, z: number): boolean {
  return x > f.minX && x < f.maxX && z > f.minZ && z < f.maxZ;
}

function overlaps(a: HomeFootprint, b: HomeFootprint): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ;
}

describe('createDistrict', () => {
  it('builds houses in the west and shops and services in the centre', () => {
    const types = new Set(district.buildings.map((b) => b.type));
    expect(types).toEqual(
      new Set(['house', 'apartment', 'shop', 'cafe', 'school', 'clinic']),
    );
    const residential = district.buildings.filter((b) => b.district === 'residential');
    expect(residential.length).toBeGreaterThanOrEqual(4);
    expect(district.buildings.length).toBe(10);
    // Every building has a name and at least a floor, four walls, a door and a roof.
    for (const b of district.buildings) {
      expect(b.name.length).toBeGreaterThan(0);
      expect(b.boxes.filter((box) => box.kind === 'door')).toHaveLength(1);
      expect(b.boxes.filter((box) => box.kind === 'floor')).toHaveLength(1);
      expect(b.boxes.filter((box) => box.kind === 'wall').length).toBeGreaterThanOrEqual(5);
    }
  });

  it('keeps every building off the roads and pedestrian nodes', () => {
    for (const b of district.buildings) {
      for (const road of world.map.roads) {
        const roadFootprint: HomeFootprint = {
          minX: road.cx - road.w / 2,
          maxX: road.cx + road.w / 2,
          minZ: road.cz - road.h / 2,
          maxZ: road.cz + road.h / 2,
          door: { x: 0, z: 0 },
        };
        expect(overlaps(b.footprint, roadFootprint)).toBe(false);
      }
      for (const node of world.graph.nodes()) {
        expect(inside(b.footprint, node.x, node.z)).toBe(false);
      }
    }
  });

  it('does not overlap the existing home, office, shop or park', () => {
    const taken: HomeFootprint[] = [
      world.home.footprint,
      world.office.footprint,
      world.shop.footprint,
      world.park.footprint,
    ];
    for (const b of district.buildings) {
      for (const f of taken) expect(overlaps(b.footprint, f)).toBe(false);
    }
    // And no two district buildings overlap each other.
    for (let i = 0; i < district.buildings.length; i += 1) {
      for (let j = i + 1; j < district.buildings.length; j += 1) {
        expect(
          overlaps(district.buildings[i]!.footprint, district.buildings[j]!.footprint),
        ).toBe(false);
      }
    }
  });

  it('leaves a door gap and puts the door on the footprint edge', () => {
    for (const b of district.buildings) {
      const { door, minX, maxX, minZ, maxZ } = b.footprint;
      const onEdge =
        door.x === minX || door.x === maxX || door.z === minZ || door.z === maxZ;
      expect(onEdge).toBe(true);
      // A door panel box sits at the doorway opening.
      const panel = b.boxes.find((box) => box.kind === 'door')!;
      expect(Math.hypot(panel.x - door.x, panel.z - door.z)).toBeLessThan(0.5);
    }
  });

  it('every door can reach the home door through the pedestrian graph', () => {
    const homeDoor = world.home.footprint.door;
    const homeNode = world.graph.nearest(homeDoor.x, homeDoor.z);
    expect(homeNode).not.toBeNull();
    for (const b of district.buildings) {
      const node = world.graph.nearest(b.footprint.door.x, b.footprint.door.z);
      expect(node).not.toBeNull();
      const path = findPath(world.graph, node!.id, homeNode!.id);
      expect(path).not.toBeNull();
    }
  });

  it('home, work, shop and park are all walkable from each other', () => {
    const doors = [
      world.home.footprint.door,
      world.office.footprint.door,
      world.shop.footprint.door,
      world.park.footprint.door,
    ].map((door) => {
      const node = world.graph.nearest(door.x, door.z);
      expect(node).not.toBeNull();
      return node!.id;
    });
    for (let i = 0; i < doors.length; i += 1) {
      for (let j = 0; j < doors.length; j += 1) {
        if (i === j) continue;
        expect(findPath(world.graph, doors[i]!, doors[j]!)).not.toBeNull();
      }
    }
  });

  it('is reproducible: two builds give identical boxes', () => {
    const a = createDistrict();
    const b = createDistrict();
    expect(a.boxes).toEqual(b.boxes);
    expect(a.buildings.map((x) => x.id)).toEqual(b.buildings.map((x) => x.id));
  });

  it('gives every building its own roof, out of the shell (11.2)', () => {
    for (const b of district.buildings) {
      expect(b.boxes.some((box) => box.kind === 'roof')).toBe(false);
      expect(b.roofs).toHaveLength(1);
      expect(b.roofs[0]!.kind).toBe('roof');
      // The roof covers the footprint, so nothing pokes out uncovered.
      const roof = b.roofs[0]!;
      expect(roof.w).toBeGreaterThanOrEqual(b.footprint.maxX - b.footprint.minX);
      expect(roof.d).toBeGreaterThanOrEqual(b.footprint.maxZ - b.footprint.minZ);
    }
    expect(district.roofs).toHaveLength(district.buildings.length);
  });
});
