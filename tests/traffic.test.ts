import { describe, expect, it } from 'vitest';
import {
  CAR_COUNT,
  CAR_LENGTH,
  MAX_CARS,
  MIN_CARS,
  Traffic,
  trafficTargetCount,
} from '../sim/traffic.ts';
import type { CarSnapshot } from '../sim/traffic.ts';
import type { ClockState } from '../sim/clock.ts';
import { createLaneNetwork } from '../sim/lanes.ts';
import { createRng, pickIndex } from '../sim/rng.ts';

const network = createLaneNetwork();

/** Distance between two cars, from a snapshot. */
function distance(a: CarSnapshot, b: CarSnapshot): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Run a traffic sim for `realMinutes` of game time and sample every few ticks. */
function run(
  seed: number,
  gameSeconds: number,
  onSample: (cars: CarSnapshot[]) => void,
): Traffic {
  const traffic = new Traffic(network.graph, network.junctions, seed);
  const stepSeconds = 10 * 20; // one 20× tick is 200 game seconds
  let elapsed = 0;
  while (elapsed < gameSeconds) {
    traffic.tick(stepSeconds);
    elapsed += stepSeconds;
    onSample(traffic.snapshots());
  }
  return traffic;
}

describe('seeded rng', () => {
  it('repeats a sequence for the same seed and differs across seeds', () => {
    const a = createRng(42);
    const b = createRng(42);
    const c = createRng(43);
    const seqA = Array.from({ length: 8 }, a);
    expect(Array.from({ length: 8 }, b)).toEqual(seqA);
    expect(Array.from({ length: 8 }, c)).not.toEqual(seqA);
  });

  it('stays in [0, 1) and picks a valid index', () => {
    const rng = createRng(7);
    for (let i = 0; i < 1000; i += 1) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    for (let i = 0; i < 200; i += 1) {
      const index = pickIndex(rng, 5);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(5);
    }
    expect(() => pickIndex(rng, 0)).toThrow();
  });
});

describe('traffic', () => {
  it('starts the full fleet spread along the lanes', () => {
    const traffic = new Traffic(network.graph, network.junctions, 1);
    const cars = traffic.snapshots();
    expect(cars).toHaveLength(CAR_COUNT);
    expect(new Set(cars.map((c) => c.id)).size).toBe(CAR_COUNT);
  });

  it('never puts two cars inside each other over a ten-minute run', () => {
    let worst = Infinity;
    run(1, 10 * 60, (cars) => {
      for (let i = 0; i < cars.length; i += 1) {
        for (let j = i + 1; j < cars.length; j += 1) {
          const d = distance(cars[i]!, cars[j]!);
          if (d < worst) worst = d;
        }
      }
    });
    // Two cars must never overlap: bumper-to-bumper is CAR_LENGTH + gap.
    expect(worst).toBeGreaterThan(CAR_LENGTH);
  });

  it('keeps every car moving: each one covers ground over the run', () => {
    // Track each car's position blocks apart, since queueing at a junction can
    // leave a car slow for a while. Coarse sampling at 3.3 s steps.
    const first = new Map<number, CarSnapshot>();
    let last = new Map<number, CarSnapshot>();
    const travelled = new Map<number, number>();
    run(2, 20 * 60, (cars) => {
      const now = new Map(cars.map((c) => [c.id, c]));
      for (const [id, car] of now) {
        const before = last.get(id) ?? first.get(id);
        if (!first.has(id)) first.set(id, car);
        if (before) {
          // A wrap through a junction teleports abruptly; count only sane steps
          // as travel, which is enough to prove the car is not parked.
          const d = distance(before, car);
          if (d < 50) travelled.set(id, (travelled.get(id) ?? 0) + d);
        }
      }
      last = now;
    });
    for (let id = 0; id < CAR_COUNT; id += 1) {
      expect(travelled.get(id) ?? 0).toBeGreaterThan(60);
    }
  });

  it('stays inside the road box: every car is on a lane near a road', () => {
    run(3, 8 * 60, (cars) => {
      for (const car of cars) {
        expect(Math.abs(car.z)).toBeLessThan(100);
        expect(Math.abs(car.x)).toBeLessThan(100);
      }
    });
  });

  it('never exceeds a lane speed limit', () => {
    run(4, 5 * 60, (cars) => {
      for (const car of cars) expect(car.speed).toBeLessThanOrEqual(13.01);
    });
  });

  it('is deterministic: same seed, same positions', () => {
    const first: CarSnapshot[][] = [];
    const second: CarSnapshot[][] = [];
    run(11, 3 * 60, (cars) => first.push(cars));
    run(11, 3 * 60, (cars) => second.push(cars));
    expect(second).toEqual(first);
  });

  it('differs across seeds', () => {
    const a: CarSnapshot[] = [];
    const b: CarSnapshot[] = [];
    run(11, 3 * 60, (cars) => a.push(...cars));
    run(12, 3 * 60, (cars) => b.push(...cars));
    expect(b).not.toEqual(a);
  });

  it('rejects bad tick input', () => {
    const traffic = new Traffic(network.graph, network.junctions, 1);
    expect(() => traffic.tick(-1)).toThrow();
    expect(() => traffic.tick(Number.NaN)).toThrow();
  });
});

/** A clock state at `hour:00` on a weekday, for the density table. */
function at(hour: number, weekday = 2): ClockState {
  return {
    speed: 1,
    paused: false,
    year: 1,
    dayOfYear: 3,
    weekday,
    season: 'spring',
    hour,
    minute: 0,
    second: 0,
  };
}

describe('traffic density (step 9.3)', () => {
  it('asks for a bigger fleet at rush hour than mid-afternoon', () => {
    const rush = trafficTargetCount(at(8));
    const afternoon = trafficTargetCount(at(14));
    expect(rush).toBeGreaterThan(afternoon);
    expect(rush).toBeGreaterThanOrEqual(40);
    expect(rush).toBeLessThanOrEqual(80);
    expect(afternoon).toBeGreaterThanOrEqual(40);
    expect(afternoon).toBeLessThanOrEqual(80);
  });

  it('stays inside 40..80 all day, and thins out at night', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const count = trafficTargetCount(at(hour));
      expect(count).toBeGreaterThanOrEqual(MIN_CARS);
      expect(count).toBeLessThanOrEqual(MAX_CARS);
    }
    expect(trafficTargetCount(at(3))).toBeLessThan(trafficTargetCount(at(8)));
    // Weekend midday is quieter than the weekday commute.
    expect(trafficTargetCount(at(8, 6))).toBeLessThan(trafficTargetCount(at(8, 2)));
  });

  it('grows the fleet to the asked size without overlapping cars', () => {
    const traffic = new Traffic(network.graph, network.junctions, 4, 40, 8 * 3600);
    traffic.setDensity(MAX_CARS - 2);
    for (let i = 0; i < 200; i += 1) traffic.tick(10);
    const cars = traffic.snapshots();
    expect(cars.length).toBe(MAX_CARS - 2);
    expect(traffic.carCount).toBe(MAX_CARS - 2);
    for (let i = 0; i < cars.length; i += 1) {
      for (let j = i + 1; j < cars.length; j += 1) {
        const a = cars[i]!;
        const b = cars[j]!;
        // Opposite lanes on one road are 4 m apart, which is a legal pass, not
        // an overlap; only two cars sharing a lane can actually collide.
        if (a.from !== b.from || a.to !== b.to) continue;
        expect(Math.abs(a.t - b.t)).toBeGreaterThan(CAR_LENGTH);
      }
    }
  });

  it('shrinks the fleet at once when the hour turns quiet', () => {
    const traffic = new Traffic(network.graph, network.junctions, 5, MAX_CARS);
    expect(traffic.snapshots()).toHaveLength(MAX_CARS);
    traffic.setDensity(MIN_CARS);
    expect(traffic.snapshots()).toHaveLength(MIN_CARS);
    traffic.tick(10);
    expect(traffic.carCount).toBe(MIN_CARS);
  });

  it('does not gridlock at 78 cars: every car still makes progress', () => {
    const traffic = new Traffic(network.graph, network.junctions, 6, 78, 8 * 3600);
    const last = new Map<number, CarSnapshot>();
    const travel = new Map<number, number>();
    for (let i = 0; i < 1080; i += 1) {
      traffic.tick(10, (8 * 3600 + i * 10) % 86400);
      for (const car of traffic.snapshots()) {
        const before = last.get(car.id);
        if (before) {
          const d = distance(before, car);
          if (d < 50) travel.set(car.id, (travel.get(car.id) ?? 0) + d);
        }
        last.set(car.id, car);
      }
    }
    expect(traffic.redLightEntries).toBe(0);
    expect(travel.size).toBe(78);
    for (const metres of travel.values()) expect(metres).toBeGreaterThan(60);
  });
});

describe('fast-forward behaviour (step 12.5)', () => {
  it('does not gridlock at rush density over 20× ticks', () => {
    // Step 12.5 tried coarser slices for fast-forward. Twenty seconds a slice
    // deadlocked the gating, so the 3 s slice stays; this guards the behaviour
    // the browser check (check-traffic.mjs) exercises: at rush hour the fleet
    // must keep moving under 200-game-second ticks.
    const traffic = new Traffic(network.graph, network.junctions, 7, 78, 8 * 3600);
    let moved = 0;
    for (let i = 0; i < 20; i += 1) {
      traffic.tick(200, (8 * 3600 + i * 200) % 86400);
      if (traffic.snapshots().some((car) => car.speed > 0.5)) moved += 1;
    }
    expect(moved).toBeGreaterThan(10);
    expect(traffic.redLightEntries).toBe(0);
    const cars = traffic.snapshots();
    for (let a = 0; a < cars.length; a += 1) {
      for (let b = a + 1; b < cars.length; b += 1) {
        if (cars[a]!.from !== cars[b]!.from || cars[a]!.to !== cars[b]!.to) continue;
        expect(distance(cars[a]!, cars[b]!)).toBeGreaterThan(CAR_LENGTH);
      }
    }
  });

  it('is deterministic after the bucketed scan (same seed, same positions)', () => {
    // The step 12.5 refactor reads "nearest car ahead" from a sorted per-edge
    // bucket instead of scanning every pair; it must not disturb the seeded run.
    const a = new Traffic(network.graph, network.junctions, 9, 60, 8 * 3600);
    const b = new Traffic(network.graph, network.junctions, 9, 60, 8 * 3600);
    for (let i = 0; i < 120; i += 1) {
      a.tick(10, (8 * 3600 + i * 10) % 86400);
      b.tick(10, (8 * 3600 + i * 10) % 86400);
    }
    expect(b.snapshots()).toEqual(a.snapshots());
  });
});
