import { describe, expect, it } from 'vitest';
import { CAR_COUNT, CAR_LENGTH, Traffic } from '../sim/traffic.ts';
import type { CarSnapshot } from '../sim/traffic.ts';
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
