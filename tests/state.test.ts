import { describe, expect, it } from 'vitest';
import { SimClock } from '../sim/clock.ts';
import { computeState } from '../sim/state.ts';

describe('computeState', () => {
  it('produces deterministic state from a clock', () => {
    const clock = new SimClock({ startMinutes: 0 });
    const a = computeState(clock, 0);
    clock.tick();
    const b = computeState(clock, 1);
    expect(a.tick).toBe(0);
    expect(b.tick).toBe(1);
    // Position changes as game time advances.
    expect(a.character).not.toEqual(b.character);
  });

  it('is reproducible: same clock state gives same state', () => {
    const clockA = new SimClock({ startMinutes: 0 });
    const clockB = new SimClock({ startMinutes: 0 });
    clockA.tick();
    clockB.tick();
    expect(computeState(clockA, 1)).toEqual(computeState(clockB, 1));
  });

  it('character moves in a circle of fixed radius', () => {
    const clock = new SimClock({ startMinutes: 0 });
    clock.setSpeed(20);
    clock.advance(100);
    const state = computeState(clock, 1);
    const { x, z } = state.character;
    expect(Math.abs(Math.hypot(x, z) - 5)).toBeLessThan(1e-6);
  });

  it('carries the clock time into the state', () => {
    const clock = new SimClock({ startMinutes: 7 * 60 + 5 });
    const state = computeState(clock, 0);
    expect(state.hour).toBe(7);
    expect(state.minute).toBe(5);
    expect(state.totalSeconds).toBe(25500);
    expect(state.speed).toBe(1);
  });
});
