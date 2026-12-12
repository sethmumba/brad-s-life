// Biscuit the dog (instruction.md step 8.7). A state machine only: he follows a
// walking Alex, eats from his bowl out of the household pantry, wanders near the
// house when idle, and takes himself to the park when he has been cooped up.
// The worker feeds him the live positions; these tests drive him directly.

import { describe, expect, it } from 'vitest';
import { GAME_SECONDS_PER_TICK } from '../sim/clock.ts';
import { DOG_FOLLOW_GAP, DOG_ID, DOG_NAME, Dog, dogBowlPosition } from '../sim/dog.ts';
import type { DogContext } from '../sim/dog.ts';
import { createRng } from '../sim/rng.ts';

const SPEED = 20;
const GAME_MINUTES_PER_TICK = (GAME_SECONDS_PER_TICK * SPEED) / 60;

const HOME = { x: -45, z: -11 };
const BOWL = dogBowlPosition(HOME);
const PARK = { x: 14, z: 6 };

function context(overrides: Partial<DogContext> = {}): DogContext {
  return {
    owner: { x: -45, z: -13, moving: false },
    home: HOME,
    bowl: BOWL,
    park: PARK,
    takeMeal: () => true,
    ...overrides,
  };
}

/** Tick the dog for `n` fixed sim steps, always with a fresh context. */
function run(dog: Dog, ticks: number, make: () => DogContext): void {
  for (let i = 0; i < ticks; i += 1) dog.tick(GAME_MINUTES_PER_TICK, make());
}

describe('Biscuit', () => {
  it('posts a named body for the renderer', () => {
    const dog = new Dog(BOWL, createRng(1));
    const state = dog.snapshot();
    expect(state.id).toBe(DOG_ID);
    expect(state.name).toBe(DOG_NAME);
    expect(state.x).toBe(BOWL.x);
    expect(state.z).toBe(BOWL.z);
    expect(state.moving).toBe(false);
  });

  it('trots behind a walking Alex and the walk settles his urge', () => {
    const dog = new Dog(BOWL, createRng(2));
    const owner = { x: -45, z: -11, moving: true };
    // Alex walks east at ~1.4 m/s real; the dog is faster, so he keeps up.
    let ox = owner.x;
    const make = () => {
      ox += 1.4 * (GAME_SECONDS_PER_TICK / 60) * SPEED;
      return context({ owner: { x: ox, z: -11, moving: true } });
    };
    const before = dog.needs.walkUrge;
    run(dog, 30, make);
    expect(dog.mood).toBe('follow');
    const pos = dog.position;
    // He stayed behind Alex, not on top of him, and kept up.
    expect(Math.hypot(pos.x - ox, pos.z + 11)).toBeLessThanOrEqual(DOG_FOLLOW_GAP + 1);
    expect(dog.needs.walkUrge).toBeLessThan(before);
  });

  it('goes to the bowl and eats a meal from the pantry when hungry', () => {
    const dog = new Dog(BOWL, createRng(3));
    let meals = 2;
    const ctx = () =>
      context({
        takeMeal: () => {
          if (meals <= 0) return false;
          meals -= 1;
          return true;
        },
      });
    dog.needs.fullness = 5;
    run(dog, 40, ctx);
    expect(meals).toBe(1); // exactly one meal filled the bowl
    expect(dog.needs.fullness).toBeGreaterThan(70);
  });

  it('stays hungry (and calm) when the pantry is empty', () => {
    const dog = new Dog(BOWL, createRng(4));
    dog.needs.fullness = 5;
    let asked = 0;
    run(dog, 60, () =>
      context({
        takeMeal: () => {
          asked += 1;
          return false;
        },
      }),
    );
    expect(asked).toBeGreaterThan(0);
    expect(dog.needs.fullness).toBeLessThan(25);
    expect(dog.mood).not.toBe('eat');
    expect(Number.isFinite(dog.position.x)).toBe(true);
  });

  it('heads to the park when the walk urge is high, then relieves it', () => {
    const dog = new Dog({ x: PARK.x, z: PARK.z - 8 }, createRng(5));
    dog.needs.walkUrge = 90;
    run(dog, 40, context);
    expect(dog.needs.walkUrge).toBeLessThan(70);
  });

  it('wanders near home when nothing is pressing', () => {
    const dog = new Dog(HOME, createRng(6));
    dog.needs.fullness = 90;
    dog.needs.walkUrge = 5;
    run(dog, 30, context);
    const pos = dog.position;
    expect(Math.hypot(pos.x - HOME.x, pos.z - HOME.z)).toBeLessThanOrEqual(8);
    expect(['rest', 'wander']).toContain(dog.mood);
  });

  it('stays inside the map however the state machine pushes him', () => {
    const dog = new Dog({ x: 94, z: 94 }, createRng(7));
    dog.needs.walkUrge = 100;
    run(dog, 20, () => context({ owner: { x: 200, z: 200, moving: true } }));
    expect(Math.abs(dog.position.x)).toBeLessThanOrEqual(95);
    expect(Math.abs(dog.position.z)).toBeLessThanOrEqual(95);
  });

  it('the same seed gives the same day', () => {
    const a = new Dog(BOWL, createRng(9));
    const b = new Dog(BOWL, createRng(9));
    run(a, 60, context);
    run(b, 60, context);
    expect(a.snapshot()).toEqual(b.snapshot());
  });

  it('a new game restarts him in the garden with fresh needs', () => {
    const dog = new Dog(BOWL, createRng(10));
    dog.needs.fullness = 0;
    dog.needs.walkUrge = 100;
    dog.restore({ x: HOME.x, z: HOME.z });
    expect(dog.position).toEqual({ x: HOME.x, z: HOME.z });
    expect(dog.needs.fullness).toBeGreaterThan(0);
    expect(dog.needs.walkUrge).toBeLessThan(100);
    expect(dog.mood).toBe('rest');
  });

  it('rejects a bad tick', () => {
    const dog = new Dog(BOWL, createRng(11));
    expect(() => dog.tick(-1, context())).toThrow();
    expect(() => dog.tick(Number.NaN, context())).toThrow();
  });
});
