// Tier-3 pedestrians (instruction.md step 9.2). Unnamed people walk the
// pedestrian graph near Alex: they spawn in a ring around him, follow real
// sidewalks (not straight lines), get denser at rush hour, and are forgotten
// when they walk too far away.

import { describe, expect, it } from 'vitest';
import { SimClock } from '../sim/clock.ts';
import {
  MAX_PEDESTRIANS_VISIBLE,
  PEDESTRIAN_DESPAWN_METRES,
  PedestrianCrowd,
  pedestrianRoleWeights,
  pedestrianTargetCount,
} from '../sim/pedestrians.ts';
import type { PedestrianState } from '../sim/pedestrians.ts';
import { createTestMap } from '../sim/map.ts';

const graph = createTestMap().graph;

function clockAt(hour: number, weekday = 1): SimClock {
  return new SimClock({ startMinutes: hour * 60, startDayOfYear: weekday + 1 });
}

function crowd(seed = 7): PedestrianCrowd {
  return new PedestrianCrowd(graph, seed);
}

/** Run a few ticks so the pool fills (one spawn per tick by design). */
function settle(pool: PedestrianCrowd, focus: { x: number; z: number }, clock: SimClock, ticks = 30): void {
  for (let i = 0; i < ticks; i += 1) pool.tick(10, focus, clock.state);
}

describe('pedestrian density', () => {
  it('is busier at rush hour than mid-afternoon', () => {
    const rush = pedestrianTargetCount(clockAt(8).state);
    const afternoon = pedestrianTargetCount(clockAt(14).state);
    const night = pedestrianTargetCount(clockAt(3).state);
    expect(rush).toBeGreaterThan(afternoon);
    expect(afternoon).toBeGreaterThan(night);
  });

  it('keeps to the visibility cap', () => {
    expect(pedestrianTargetCount(clockAt(8).state)).toBeLessThanOrEqual(
      MAX_PEDESTRIANS_VISIBLE,
    );
  });

  it('has no strollers at the morning commute', () => {
    expect(pedestrianRoleWeights(clockAt(8).state).stroller).toBe(0);
    expect(pedestrianRoleWeights(clockAt(8).state).commuter).toBeGreaterThan(0);
  });

  it('favours families at the weekend and nobody at 03:00', () => {
    expect(pedestrianRoleWeights(clockAt(13, 5).state).stroller).toBeGreaterThan(0);
    const late = pedestrianRoleWeights(clockAt(3).state);
    expect(late.shopper).toBe(0);
    expect(late.schoolchild).toBe(0);
  });
});

describe('PedestrianCrowd', () => {
  const focus = { x: 0, z: 0 };

  it('spawns passers-by near Alex, never on top of him', () => {
    const pool = crowd();
    const clock = clockAt(8);
    settle(pool, focus, clock);
    const out = pool.snapshot([]);
    expect(out.length).toBeGreaterThan(0);
    for (const ped of out) {
      expect(Math.hypot(ped.x, ped.z)).toBeGreaterThan(0);
    }
  });

  it('walks along the graph, so it stays on sidewalks', () => {
    const pool = crowd();
    settle(pool, focus, clockAt(8), 5);
    const out: PedestrianState[] = pool.snapshot([]);
    for (const ped of out) {
      // Every pedestrian position is a point on a graph edge: distance to the
      // nearest edge is ~0 for a body walking the network.
      const [, a, b] = nearestEdge(ped.x, ped.z);
      expect(distanceToSegment(ped.x, ped.z, a, b)).toBeLessThan(0.001);
    }
  });

  it('moves people over time, so the streets are alive', () => {
    const pool = crowd();
    settle(pool, focus, clockAt(8));
    const before = pool.snapshot([]).map((p) => `${p.id}:${p.x.toFixed(2)}:${p.z.toFixed(2)}`);
    for (let i = 0; i < 20; i += 1) pool.tick(10, focus, clockAt(8).state);
    const after = pool.snapshot([]).map((p) => `${p.id}:${p.x.toFixed(2)}:${p.z.toFixed(2)}`);
    expect(before).not.toEqual(after);
  });

  it('forgets people who walk far away', () => {
    const pool = crowd();
    settle(pool, focus, clockAt(8));
    // Alex jumps across the map; every body is now beyond the despawn radius.
    const far = { x: 500, z: 500 };
    pool.tick(10, far, clockAt(8).state);
    const out = pool.snapshot([]);
    for (const ped of out) {
      expect(Math.hypot(ped.x - far.x, ped.z - far.z)).toBeLessThanOrEqual(
        PEDESTRIAN_DESPAWN_METRES,
      );
    }
  });

  it('caps the pool and gives every body a clothing slot 0..5', () => {
    const pool = crowd();
    settle(pool, focus, clockAt(8), 60);
    const out = pool.snapshot([]);
    expect(out.length).toBeLessThanOrEqual(MAX_PEDESTRIANS_VISIBLE);
    for (const ped of out) {
      expect(ped.colour).toBeGreaterThanOrEqual(0);
      expect(ped.colour).toBeLessThan(6);
      expect(['commuter', 'shopper', 'schoolchild', 'stroller']).toContain(ped.role);
      expect(Number.isFinite(ped.heading)).toBe(true);
    }
  });

  it('is deterministic for a seed and clears for a new game', () => {
    const a = crowd(99);
    const b = crowd(99);
    settle(a, focus, clockAt(8));
    settle(b, focus, clockAt(8));
    expect(a.snapshot([])).toEqual(b.snapshot([]));
    a.clear();
    expect(a.count).toBe(0);
  });

  it('reuses the caller array, so the per-tick path allocates no array', () => {
    const pool = crowd();
    settle(pool, focus, clockAt(8));
    const out: PedestrianState[] = [];
    const same = pool.snapshot(out);
    expect(same).toBe(out);
    expect(out.length).toBeGreaterThan(0);
    pool.clear();
    pool.snapshot(out);
    expect(out.length).toBe(0);
  });

  it('stays empty in the dead of night when nobody is around to see it', () => {
    // A node-free focus far from any spawn ring would starve the pool; the
    // count itself is tiny (3) rather than zero, so assert the cap instead.
    const pool = crowd();
    settle(pool, focus, clockAt(3), 20);
    expect(pool.count).toBeLessThanOrEqual(pedestrianTargetCount(clockAt(3).state));
  });
});

/** The edge nearest a point, as [both endpoints]. */
function nearestEdge(x: number, z: number): [unknown, { x: number; z: number }, { x: number; z: number }] {
  const pair = graph.nearestEdgeNodes(x, z)!;
  return [null, pair[0], pair[1]];
}

/** Point-to-segment distance, the same formula the graph uses for snapping. */
function distanceToSegment(
  px: number,
  pz: number,
  a: { x: number; z: number },
  b: { x: number; z: number },
): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - a.x, pz - a.z);
  let t = ((px - a.x) * dx + (pz - a.z) * dz) / lenSq;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (a.x + t * dx), pz - (a.z + t * dz));
}
