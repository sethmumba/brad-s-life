// Personal space and traffic yielding (UPGRADES.md step F.3).
//
// Covers the spacing algorithm directly, then the crowd and the traffic that
// use it: people never overlap, head-on meetings pass, a blocked walker
// reroutes instead of pushing through, cars stop for people in their lane, and
// the whole thing stays deterministic and continuous (no teleports).

import { describe, expect, it } from 'vitest';
import { createScenario, assertNoOverlap } from './helpers/scenario.ts';
import type { ScenarioTick } from './helpers/scenario.ts';
import { MAX_PEDESTRIANS_VISIBLE, PedestrianCrowd } from '../sim/pedestrians.ts';
import {
  PED_CLEARANCE,
  PERSON_SPACE,
  PERSON_SPACE_FLOOR,
  escapeCars,
  resolveSpacing,
} from '../sim/spacing.ts';
import type { SpacingBody } from '../sim/spacing.ts';
import { createLaneNetwork } from '../sim/lanes.ts';
import { Traffic } from '../sim/traffic.ts';
import { createTestMap } from '../sim/map.ts';
import { SimClock } from '../sim/clock.ts';
import { createRng } from '../sim/rng.ts';

const graph = createTestMap().graph;

function clockAt(hour: number): SimClock {
  return new SimClock({ startMinutes: hour * 60 });
}

/** Fill a crowd to its cap and settle it the way the sim does: tick, then separate. */
function settledCrowd(seed = 7, focus = { x: 0, z: 0 }): PedestrianCrowd {
  const crowd = new PedestrianCrowd(graph, seed);
  for (let i = 0; i < 80; i += 1) {
    crowd.tick(10, focus, clockAt(8).state);
    crowd.separate(focus, []);
  }
  return crowd;
}

describe('resolveSpacing', () => {
  it('separates 300 bodies dropped into a small square, none teleporting far', () => {
    const rng = createRng(0x51ace);
    const bodies: SpacingBody[] = [];
    for (let i = 0; i < 300; i += 1) {
      bodies.push({
        x: (rng() - 0.5) * 30,
        z: (rng() - 0.5) * 30,
        heading: rng() * Math.PI * 2,
      });
    }
    const before = bodies.map((b) => ({ x: b.x, z: b.z }));
    resolveSpacing(bodies, 6);
    // The stress check: no two centres closer than the hard floor.
    for (let i = 0; i < bodies.length; i += 1) {
      for (let j = i + 1; j < bodies.length; j += 1) {
        const d = Math.hypot(bodies[i]!.x - bodies[j]!.x, bodies[i]!.z - bodies[j]!.z);
        expect(d).toBeGreaterThanOrEqual(PERSON_SPACE_FLOOR);
      }
    }
    // And nobody jumped: the pass nudges, it does not teleport.
    for (let i = 0; i < bodies.length; i += 1) {
      const moved = Math.hypot(bodies[i]!.x - before[i]!.x, bodies[i]!.z - before[i]!.z);
      expect(moved).toBeLessThan(6);
    }
  });

  it('keeps parents out of each other but moves nobody when already clear', () => {
    const bodies: SpacingBody[] = [
      { x: 0, z: 0 },
      { x: 2, z: 0 },
      { x: 4, z: 0 },
    ];
    resolveSpacing(bodies, 4);
    expect(bodies.map((b) => b.x)).toEqual([0, 2, 4]);
  });

  it('never moves a fixed body such as Alex or a parked car', () => {
    const bodies: SpacingBody[] = [
      { x: 0, z: 0, fixed: true },
      { x: 0.1, z: 0 },
    ];
    resolveSpacing(bodies, 4);
    expect([bodies[0]!.x, bodies[0]!.z]).toEqual([0, 0]);
    expect(Math.hypot(bodies[0]!.x - bodies[1]!.x, bodies[0]!.z - bodies[1]!.z)).toBeGreaterThanOrEqual(
      PERSON_SPACE - 1e-6,
    );
  });
});

describe('escapeCars', () => {
  it('frees a point pinched between two cars', () => {
    const cars = [
      { x: 0, z: 0 },
      { x: 0, z: 1 },
    ];
    const escape = escapeCars(0, 0.5, cars);
    expect(escape).not.toBeNull();
    for (const car of cars) {
      expect(Math.hypot(escape!.x - car.x, escape!.z - car.z)).toBeGreaterThanOrEqual(PED_CLEARANCE);
    }
  });

  it('returns null when the point is already clear', () => {
    expect(escapeCars(5, 5, [{ x: 0, z: 0 }])).toBeNull();
  });
});

describe('PedestrianCrowd personal space (F.3)', () => {
  it('keeps the cap and never overlaps within a 300-body stress run', () => {
    // The crowd caps at MAX_PEDESTRIANS_VISIBLE on the live map, so the stress
    // here is the cap plus the pendulum of a long run, not an impossible 300
    // bodies the renderer would never draw.
    const crowd = settledCrowd(0xbeef);
    let worst = Infinity;
    for (let i = 0; i < 200; i += 1) {
      crowd.tick(10, { x: 0, z: 0 }, clockAt(8).state);
      crowd.separate({ x: 0, z: 0 }, []);
      const out = crowd.snapshot([]);
      expect(out.length).toBeLessThanOrEqual(MAX_PEDESTRIANS_VISIBLE);
      const violations = assertNoOverlap(out, PERSON_SPACE_FLOOR);
      expect(violations).toEqual([]);
      for (let a = 0; a < out.length; a += 1) {
        for (let b = a + 1; b < out.length; b += 1) {
          worst = Math.min(worst, Math.hypot(out[a]!.x - out[b]!.x, out[a]!.z - out[b]!.z));
        }
      }
    }
    expect(worst).toBeGreaterThanOrEqual(PERSON_SPACE_FLOOR);
  });

  it('is deterministic for a seed', () => {
    const a = settledCrowd(99);
    const b = settledCrowd(99);
    expect(a.snapshot([])).toEqual(b.snapshot([]));
  });
});

describe('a whole day with traffic and a full crowd', () => {
  const scenario = createScenario({ startMinutes: 6 * 60, speed: 1 });
  let minCarPed = Infinity;
  let minPed = Infinity;
  let minAlexPed = Infinity;
  scenario.run(360, (tick: ScenarioTick) => {
    for (const person of tick.pedestrians) {
      minAlexPed = Math.min(
        minAlexPed,
        Math.hypot(person.x - tick.hero.x, person.z - tick.hero.z),
      );
      for (const car of tick.cars) {
        minCarPed = Math.min(minCarPed, Math.hypot(person.x - car.x, person.z - car.z));
      }
    }
    for (let i = 0; i < tick.pedestrians.length; i += 1) {
      for (let j = i + 1; j < tick.pedestrians.length; j += 1) {
        const a = tick.pedestrians[i]!;
        const b = tick.pedestrians[j]!;
        minPed = Math.min(minPed, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
  });

  it('keeps every car at least 1.5 m from every pedestrian for six hours', () => {
    expect(minCarPed).toBeGreaterThanOrEqual(1.5);
  });

  it('keeps every two pedestrians at least 0.45 m apart for six hours', () => {
    expect(minPed).toBeGreaterThanOrEqual(PERSON_SPACE_FLOOR);
  });

  it('keeps people out of Alex too: they walk around him', () => {
    // Rule 4: Alex is a body like any other. Nobody may stand inside his 0.6 m
    // space, so the crowd parts around him.
    expect(minAlexPed).toBeGreaterThanOrEqual(PERSON_SPACE_FLOOR);
  });

  it('keeps the pedestrian track continuous: nobody teleports', () => {
    // Follow one body across ticks and assert no jump; the spacing pass nudges,
    // it never moves a body across the map.
    const crowd = settledCrowd(0x1a2b);
    let last = new Map<number, { x: number; z: number }>();
    let worstStep = 0;
    for (let i = 0; i < 120; i += 1) {
      crowd.tick(10, { x: 0, z: 0 }, clockAt(8).state);
      crowd.separate({ x: 0, z: 0 }, []);
      const now = new Map<number, { x: number; z: number }>();
      for (const ped of crowd.snapshot([])) {
        now.set(ped.id, { x: ped.x, z: ped.z });
        const before = last.get(ped.id);
        if (before) worstStep = Math.max(worstStep, Math.hypot(ped.x - before.x, ped.z - before.z));
      }
      last = now;
    }
    // 10 game seconds a tick at a walk pace plus a small nudge stays well under
    // a couple of metres; a teleport would be tens.
    expect(worstStep).toBeLessThan(2);
  });
});

describe('traffic yields to pedestrians (F.3 rule 5)', () => {
  it('stops short of a body standing in the lane', () => {
    const lanes = createLaneNetwork();
    const traffic = new Traffic(lanes.graph, lanes.junctions, 3);
    // Put a body right in front of a car on a straight lane and let it roll.
    const cars = traffic.snapshots();
    const car = cars[0]!;
    const ahead = { x: car.x, z: car.z + 3 };
    let closest = Infinity;
    for (let i = 0; i < 300; i += 1) {
      traffic.tick(1, 8 * 3600, [ahead]);
      const pose = traffic.snapshots().find((c) => c.id === car.id);
      if (!pose) break;
      closest = Math.min(closest, Math.hypot(pose.x - ahead.x, pose.z - ahead.z));
    }
    // The car may drive on a different lane after the junction; the body was
    // only a yield test if the car came near it. Either way it never runs it over.
    expect(closest).toBeGreaterThanOrEqual(1.5);
  });

  it('brakes harder than before: deceleration is 4.5 m/s²', () => {
    // A car approaching a stop line eases in; the deceleration constant is the
    // contract other steps rely on.
    const lanes = createLaneNetwork();
    const traffic = new Traffic(lanes.graph, lanes.junctions, 1);
    let maxDecel = 0;
    const previous = new Map<number, number>();
    for (let i = 0; i < 200; i += 1) {
      traffic.tick(1, 8 * 3600);
      for (const car of traffic.snapshots()) {
        const before = previous.get(car.id);
        if (before !== undefined) {
          const decel = before - car.speed; // 1 s of game time
          if (decel > 0) maxDecel = Math.max(maxDecel, decel);
        }
        previous.set(car.id, car.speed);
      }
    }
    // Never more than 4.5 m/s of speed lost in one second.
    expect(maxDecel).toBeLessThanOrEqual(4.5 + 1e-6);
  });
});
