// Solid world (UPGRADES.md step F.2). Every collider here comes from sim data:
// the wall boxes, door slabs, interior partitions and smart-object positions
// that the home, office, shop, services and the rest already publish. The tests
// prove a body can never end a tick inside a wall, that the graph crosses no
// wall, and that a boxed-in target is refused with a reason rather than walked
// through.

import { describe, expect, it } from 'vitest';
import {
  approachPoint,
  buildingAt,
  buildingNear,
  CAR_BODY,
  createCollisionWorld,
  FURNITURE_RADIUS,
  findCrossingEdges,
  gridPath,
  isBlocked,
  lineClear,
  PERSON_RADIUS,
  slideMove,
  waypointsFor,
} from '../sim/colliders.ts';
import { createWorld } from '../sim/world.ts';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { createScenario } from './helpers/scenario.ts';

const world = createWorld();

describe('colliders from sim data', () => {
  it('builds walls, furniture and doorways without any visual input', () => {
    expect(world.solids.walls.length).toBeGreaterThan(50);
    expect(world.solids.furniture.length).toBeGreaterThan(10);
    expect(world.solids.buildings.length).toBeGreaterThan(10);
    expect(world.solids.notes).toEqual([]);
  });

  it('gives every smart object a collider of the default radius', () => {
    for (const object of world.registry.all()) {
      const solid = world.solids.furniture.find(
        (f) => f.x === object.position.x && f.z === object.position.z,
      );
      expect(solid?.r).toBe(FURNITURE_RADIUS);
    }
  });

  it('cuts a 1 m door gap out of a four-wall shell', () => {
    // A shell built as four solid walls plus a door slab: the slab must carve
    // the gap, otherwise the building has no way in at all.
    const solids = createCollisionWorld({
      wallBoxes: [
        { kind: 'wall', x: 0, z: -5, w: 10, d: 0.2, h: 2.8, y: 1.5, colour: 0 },
        { kind: 'wall', x: 0, z: 5, w: 10, d: 0.2, h: 2.8, y: 1.5, colour: 0 },
        { kind: 'wall', x: -5, z: 0, w: 0.2, d: 10, h: 2.8, y: 1.5, colour: 0 },
        { kind: 'wall', x: 5, z: 0, w: 0.2, d: 10, h: 2.8, y: 1.5, colour: 0 },
      ],
      doorBoxes: [{ kind: 'door', x: 0, z: 5, w: 1.2, d: 0.1, h: 2.1, y: 1.1, colour: 0 }],
      furniture: [],
      interiors: [],
      footprints: [],
    });
    expect(isBlocked(solids, 0, 5)).toBe(false); // doorway centre
    // Clearance for a 0.3 m body either side of the centre.
    expect(isBlocked(solids, 0.2, 5)).toBe(false);
    expect(isBlocked(solids, -0.2, 5)).toBe(false);
    expect(isBlocked(solids, 5, 0)).toBe(true); // a solid wall still blocks
  });

  it('finds the doorway between the bedroom and the living area', () => {
    const homeDoorways = world.solids.doorways.filter((d) => d.buildingId === 'home_alex');
    expect(homeDoorways.length).toBeGreaterThanOrEqual(2);
    // A doorway sits on the bedroom's east partition (x = -46).
    expect(homeDoorways.some((d) => d.x === -46 && d.z === -17.1)).toBe(true);
  });

  it('is deterministic: two builds give identical solids', () => {
    const a = createWorld().solids;
    const b = createWorld().solids;
    expect(a.walls).toEqual(b.walls);
    expect(a.furniture).toEqual(b.furniture);
    expect(a.doorways).toEqual(b.doorways);
  });
});

describe('movement never enters a solid', () => {
  it('reports a body inside a wall as blocked and a doorway as free', () => {
    // Inside the home's north wall…
    expect(isBlocked(world.solids, -45, -19 + 0.1)).toBe(true);
    // …while the living-room floor is clear.
    expect(isBlocked(world.solids, -45, -14)).toBe(false);
  });

  it('slides along a wall instead of stopping dead', () => {
    // Walk diagonally at the home's west wall (x -49..-48.8) from a clear spot.
    const from = { x: -48.3, z: -14 };
    expect(isBlocked(world.solids, from.x, from.z)).toBe(false);
    const moved = slideMove(world.solids, from.x, from.z, from.x - 0.5, from.z + 0.5);
    expect(moved.z).toBeGreaterThan(from.z); // south progress kept
    expect(moved.x).toBeGreaterThan(from.x - 0.5); // blocked on x
    expect(isBlocked(world.solids, moved.x, moved.z)).toBe(false);
  });

  it('keeps a body centre out of every wall for a day of walking', { timeout: 60000 }, () => {
    const scenario = createScenario({ startMinutes: 6 * 60, speed: 20 });
    const walls = scenario.world.solids.walls;
    let insideTicks = 0;
    let closest = Infinity;
    scenario.run(24 * 60, (tick) => {
      for (const wall of walls) {
        if (
          tick.hero.x > wall.minX &&
          tick.hero.x < wall.maxX &&
          tick.hero.z > wall.minZ &&
          tick.hero.z < wall.maxZ
        ) {
          insideTicks += 1;
          continue;
        }
        const dx = Math.max(wall.minX - tick.hero.x, 0, tick.hero.x - wall.maxX);
        const dz = Math.max(wall.minZ - tick.hero.z, 0, tick.hero.z - wall.maxZ);
        closest = Math.min(closest, Math.hypot(dx, dz));
      }
    });
    expect(insideTicks).toBe(0);
    // A body radius of 0.3 m keeps the centre 0.3 m clear; allow the tick grain.
    expect(closest).toBeGreaterThanOrEqual(0.25);
    // And the run raised no stuck walk it could not resolve.
    expect(scenario.world.solids.notes.filter((n) => n.startsWith('blocked:'))).toEqual([]);
  });
});

describe('paths', () => {
  it('routes round a partition to an indoor target', () => {
    // The bed sits behind the bedroom partition; a straight line crosses it.
    const bed = world.registry.get('bed_home')!;
    const door = world.home.footprint.door;
    const stop = approachPoint(world.solids, bed.position, door, 1.3)!;
    const waypoints = waypointsFor(world.solids, door, stop);
    const grid = gridPath(world.solids, door, stop);
    expect(waypoints.length).toBeGreaterThan(0);
    expect(grid).not.toBeNull();
    // Every grid leg is clear.
    const legs = [door, ...grid!];
    for (let i = 1; i < legs.length; i += 1) {
      expect(
        lineClear(world.solids, legs[i - 1]!.x, legs[i - 1]!.z, legs[i]!.x, legs[i]!.z),
      ).toBe(true);
    }
  });

  it('names the building a point is in, and the one its door belongs to', () => {
    expect(buildingAt(world.solids, -45, -15)?.id).toBe('home_alex');
    expect(
      buildingNear(world.solids, world.home.footprint.door.x, world.home.footprint.door.z)?.id,
    ).toBe('home_alex');
    expect(buildingAt(world.solids, -45, -5)).toBeNull();
  });
});

describe('graph validation (F.2 rule 3)', () => {
  it('reports zero pedestrian edges crossing a wall', () => {
    // The world already removed any crossing edge at load, so a fresh check
    // must find none; the report is what a bad map would raise.
    expect(findCrossingEdges(world.graph, world.solids)).toEqual([]);
  });

  it('reports an edge that a wall is put across', () => {
    const solids = createCollisionWorld({
      wallBoxes: [
        // One wall laid straight across every sidewalk at x = 0.
        { kind: 'wall', x: 0, z: -35, w: 0.2, d: 80, h: 2.8, y: 1.5, colour: 0 },
      ],
      doorBoxes: [],
      furniture: [],
      interiors: [],
      footprints: [],
    });
    const crossing = findCrossingEdges(world.graph, solids);
    expect(crossing.length).toBeGreaterThan(0);
    expect(solids.notes[0]).toContain('edges crossing a solid');
  });
});

describe('unreachable targets (F.2 rule 4)', () => {
  it('walks into the office by its door, never through the front wall', () => {
    const clock = new SimClock({ startMinutes: 9 * 60 });
    clock.setSpeed(20);
    const agent = new CharacterAgent({ ...NEED_START }, { x: 15, z: -7 });
    const w: AgentWorld = {
      registry: world.registry,
      graph: world.graph,
      clock: clock.state,
      locations: world.locations,
      solids: world.solids,
    };
    agent.queue.enqueue({ kind: 'work', targetId: 'desk_office' });
    let blocked = false;
    for (let i = 0; i < 120; i += 1) {
      clock.tick();
      w.clock = clock.state;
      agent.tick(200 / 60, w);
      if (isBlocked(world.solids, agent.position.x, agent.position.z)) blocked = true;
    }
    expect(blocked).toBe(false);
    // It reached the desk and started work, rather than being deflected.
    expect(agent.history.some((h) => h.kind === 'work' && h.targetId === 'desk_office')).toBe(true);
  });

  it('drops a boxed-in target, says why, and does not freeze', () => {
    // Seal the office desk inside a walled square with no doorway at all.
    const clock = new SimClock({ startMinutes: 9 * 60 });
    clock.setSpeed(20);
    const sealed = createCollisionWorld({
      wallBoxes: [
        { kind: 'wall', x: 15, z: -16.6, w: 2.4, d: 0.2, h: 2.8, y: 1.5, colour: 0 },
        { kind: 'wall', x: 15, z: -14.2, w: 2.4, d: 0.2, h: 2.8, y: 1.5, colour: 0 },
        { kind: 'wall', x: 13.8, z: -15.4, w: 0.2, d: 2.4, h: 2.8, y: 1.5, colour: 0 },
        { kind: 'wall', x: 16.2, z: -15.4, w: 0.2, d: 2.4, h: 2.8, y: 1.5, colour: 0 },
      ],
      doorBoxes: [],
      furniture: [],
      interiors: [],
      footprints: [],
    });
    const agent = new CharacterAgent({ ...NEED_START }, { x: 10, z: -15.4 });
    const w: AgentWorld = {
      registry: world.registry,
      graph: world.graph,
      clock: clock.state,
      locations: world.locations,
      solids: sealed,
    };
    agent.queue.enqueue({ kind: 'work', targetId: 'desk_office' });
    let ticks = 0;
    for (let i = 0; i < 120; i += 1) {
      clock.tick();
      w.clock = clock.state;
      agent.tick(200 / 60, w);
      ticks += 1;
      // Never inside the seal.
      expect(isBlocked(sealed, agent.position.x, agent.position.z)).toBe(false);
      if (i > 4 && !agent.current) break;
    }
    // The walk was dropped with a reason rather than passing through the wall…
    expect(sealed.notes.some((note) => note.startsWith('blocked: desk_office'))).toBe(true);
    // …the body stayed outside the box…
    expect(agent.position.x).toBeLessThan(13.8);
    // …and the agent moved on instead of standing there for ever.
    expect(ticks).toBeLessThan(120);
  });
});

describe('car body (F.2 rule 2, used from F.3)', () => {
  it('declares a 4.2 × 1.8 m box', () => {
    expect(CAR_BODY.length).toBeCloseTo(4.2);
    expect(CAR_BODY.width).toBeCloseTo(1.8);
    expect(PERSON_RADIUS).toBeCloseTo(0.3);
  });
});
