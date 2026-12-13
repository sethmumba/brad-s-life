import { describe, expect, it } from 'vitest';
import type { ClockState } from '../sim/clock.ts';
import { animalCountBySpecies, Animals } from '../sim/animals.ts';
import type { AnimalState } from '../sim/animals.ts';
import type { CarSnapshot } from '../sim/traffic.ts';

function clockAt(hour: number, minute = 0): ClockState {
  return {
    speed: 1,
    paused: false,
    year: 1,
    dayOfYear: 3,
    weekday: 2,
    season: 'spring',
    hour,
    minute,
    second: 0,
  };
}

function car(x: number, z: number, speed = 10): CarSnapshot {
  return { id: 0, x, z, heading: 0, speed, from: '', to: '', t: 0 };
}

const FAR = { x: 9999, z: 9999 };

function run(
  animals: Animals,
  seconds: number,
  clock: ClockState,
  person = FAR,
  cars: readonly CarSnapshot[] = [],
): AnimalState[] {
  const out: AnimalState[] = [];
  for (let t = 0; t < seconds; t += 10) {
    animals.tick(10, clock, person, cars);
  }
  return animals.snapshot(out);
}

describe('animals (step 9.4, livestock 10.1)', () => {
  it('has wildlife plus the four farms’ livestock', () => {
    expect(animalCountBySpecies()).toEqual({
      bird: 12,
      duck: 4,
      cat: 3,
      deer: 4,
      rabbit: 5,
      fox: 2,
      cow: 2,
      sheep: 4,
      pig: 2,
      chicken: 6,
    });
    const animals = new Animals(1);
    expect(animals.count).toBe(44);
    const counts = animalCountBySpecies();
    expect(counts.deer).toBeGreaterThan(0);
    expect(counts.cow + counts.sheep + counts.pig + counts.chicken).toBe(14);
  });

  it('is deterministic for a seed, and differs across seeds', () => {
    const a = new Animals(7);
    const b = new Animals(7);
    const sa = run(a, 600, clockAt(12));
    const sb = run(b, 600, clockAt(12));
    const sc = new Animals(8);
    const scc = run(sc, 600, clockAt(12));
    // Compare positions only: ids are assigned in creation order.
    expect(sa.map((x) => [x.id, x.activity, x.x, x.z])).toEqual(
      sb.map((x) => [x.id, x.activity, x.x, x.z]),
    );
    expect(scc.map((x) => [x.x, x.z])).not.toEqual(sa.map((x) => [x.x, x.z]));
  });

  it('wanders and grazes over a day, and every animal stays on the map', () => {
    const animals = new Animals(3);
    const seen = new Set<string>();
    for (let hour = 8; hour < 18; hour += 1) {
      const states = run(animals, 600, clockAt(hour));
      for (const s of states) {
        seen.add(s.activity);
        expect(Math.abs(s.x)).toBeLessThanOrEqual(92);
        expect(Math.abs(s.z)).toBeLessThanOrEqual(92);
      }
    }
    expect(seen.has('wander')).toBe(true);
    expect(seen.has('graze')).toBe(true);
  });

  it('sleeps at night instead of wandering', () => {
    const animals = new Animals(4);
    const states = run(animals, 600, clockAt(2));
    const awake = states.filter((s) => s.species !== 'cat');
    expect(awake.length).toBeGreaterThan(0);
    for (const s of awake) expect(s.activity).toBe('sleep');
  });

  it('flees a person who comes too close, then settles again', () => {
    const animals = new Animals(5);
    run(animals, 60, clockAt(12));
    const before: AnimalState[] = animals.snapshot([]);
    const deer = before.find((a) => a.species === 'deer')!;
    // Stand right next to the deer.
    run(animals, 10, clockAt(12), { x: deer.x, z: deer.z });
    expect(animals.fleeing).toBeGreaterThan(0);
    const fleeing: AnimalState[] = animals.snapshot([]);
    const ran = fleeing.find((a) => a.id === deer.id)!;
    expect(Math.abs(ran.x - deer.x) + Math.abs(ran.z - deer.z)).toBeGreaterThan(0.5);
    // With the person gone, the scare passes and it goes back to quiet life.
    run(animals, 120, clockAt(12), FAR);
    expect(animals.fleeing).toBe(0);
  });

  it('flees a fast car but ignores a crawling one', () => {
    const fast = new Animals(6);
    const duck = fast.snapshot([]).find((a) => a.species === 'duck')!;
    fast.tick(10, clockAt(12), FAR, [car(duck.x + 2, duck.z, 12)]);
    expect(fast.fleeing).toBeGreaterThan(0);

    const slow = new Animals(6);
    const duck2 = slow.snapshot([]).find((a) => a.species === 'duck')!;
    slow.tick(10, clockAt(12), FAR, [car(duck2.x + 2, duck2.z, 1)]);
    expect(slow.fleeing).toBe(0);
  });

  it('snapshot reuses the caller array and reports every animal once', () => {
    const animals = new Animals(9);
    const out: AnimalState[] = [{ id: -1 } as AnimalState];
    const same = animals.snapshot(out);
    expect(same).toBe(out);
    expect(out).toHaveLength(animals.count);
    expect(new Set(out.map((a) => a.id)).size).toBe(animals.count);
  });

  it('rejects bad tick input', () => {
    const animals = new Animals(1);
    expect(() => animals.tick(-1, clockAt(12), FAR, [])).toThrow();
    expect(() => animals.tick(Number.NaN, clockAt(12), FAR, [])).toThrow();
  });
});
