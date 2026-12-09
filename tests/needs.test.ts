import { describe, expect, it } from 'vitest';
import {
  DECAY_PER_GAME_HOUR,
  NEED_KEYS,
  NEED_START,
  advanceNeeds,
  moodFrom,
} from '../sim/needs.ts';
import type { Needs } from '../sim/needs.ts';

function fresh(): Needs {
  return { ...NEED_START };
}

describe('needs model', () => {
  it('drains basic needs by the documented rate per game hour', () => {
    const needs = fresh();
    advanceNeeds(needs, 1);
    // hunger has extra penalty? no: exact decay for a well-fed state
    expect(needs.hunger).toBeCloseTo(NEED_START.hunger - 4);
    expect(needs.energy).toBeCloseTo(NEED_START.energy - 4);
    expect(needs.bladder).toBeCloseTo(NEED_START.bladder - 7);
    expect(needs.hygiene).toBeCloseTo(NEED_START.hygiene - 2.5);
    expect(needs.social).toBeCloseTo(NEED_START.social - 3);
    expect(needs.fun).toBeCloseTo(NEED_START.fun - 3.5);
  });

  it('money is a transaction-only need: time alone never moves it', () => {
    const needs = fresh();
    advanceNeeds(needs, 24);
    expect(needs.money).toBe(NEED_START.money);
  });

  it('mood is derived and always in range', () => {
    const needs = fresh();
    advanceNeeds(needs, 0);
    expect(needs.mood).toBeCloseTo(moodFrom(needs));
    expect(needs.mood).toBeGreaterThanOrEqual(0);
    expect(needs.mood).toBeLessThanOrEqual(100);
  });

  it('clamps every need to 0..100 even after a long run', () => {
    const needs = fresh();
    for (let h = 0; h < 48; h += 1) advanceNeeds(needs, 1);
    for (const key of NEED_KEYS) {
      expect(needs[key]).toBeGreaterThanOrEqual(0);
      expect(needs[key]).toBeLessThanOrEqual(100);
    }
    expect(needs.hunger).toBe(0);
    expect(needs.energy).toBe(0);
  });

  it('mood falls far below start once the body is starving and exhausted', () => {
    const needs = fresh();
    const startMood = needs.mood || moodFrom(needs);
    for (let h = 0; h < 24; h += 1) advanceNeeds(needs, 1);
    expect(needs.mood).toBeLessThan(startMood);
    expect(needs.mood).toBeLessThan(40);
  });

  it('stress rises faster once basic needs are urgent', () => {
    const calm = fresh();
    const rough = fresh();
    rough.hunger = 10; // under the urgency threshold

    advanceNeeds(calm, 2);
    advanceNeeds(rough, 2);
    const calmRise = calm.stress - NEED_START.stress;
    const roughRise = rough.stress - NEED_START.stress;
    expect(calmRise).toBeCloseTo(0.8 * 2);
    expect(roughRise).toBeGreaterThan(calmRise);
  });

  it('starving wears health down; a fed body keeps it', () => {
    const fed = fresh();
    const starving = fresh();
    starving.hunger = 10;
    advanceNeeds(fed, 1);
    advanceNeeds(starving, 1);
    expect(fed.health).toBe(NEED_START.health);
    expect(starving.health).toBeLessThan(NEED_START.health);
  });

  it('a simulated day changes needs realistically and keeps them in range', () => {
    const needs = fresh();
    const before = { ...needs };
    for (let h = 0; h < 24; h += 1) advanceNeeds(needs, 1);
    // The day without care drains the body…
    expect(needs.hunger).toBeLessThan(before.hunger);
    expect(needs.energy).toBeLessThan(before.energy);
    expect(needs.bladder).toBeLessThan(before.bladder);
    // …and the derived mood tracks it down.
    expect(needs.mood).toBeLessThan(moodFrom(before));
    // Stress climbs over a day without relief.
    expect(needs.stress).toBeGreaterThan(before.stress);
  });

  it('decay table covers every need exactly once', () => {
    expect(Object.keys(DECAY_PER_GAME_HOUR).sort()).toEqual([...NEED_KEYS].sort());
  });

  it('rejects negative or non-finite game hours', () => {
    const needs = fresh();
    expect(() => advanceNeeds(needs, -1)).toThrow();
    expect(() => advanceNeeds(needs, Number.NaN)).toThrow();
  });
});
