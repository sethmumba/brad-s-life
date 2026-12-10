import { describe, expect, it } from 'vitest';
import { SimClock } from '../sim/clock.ts';
import { computeState } from '../sim/state.ts';
import type { WalkerSnapshot } from '../sim/walker.ts';

const still: WalkerSnapshot = { x: 0, z: 0, heading: 0, moving: false };

describe('computeState', () => {
  it('carries the walker body through to the character state', () => {
    const clock = new SimClock({ startMinutes: 0 });
    const body: WalkerSnapshot = { x: 3, z: -4, heading: 1.2, moving: true };
    const state = computeState(clock, 0, body);
    expect(state.character).toEqual({
      x: 3,
      y: 0,
      z: -4,
      heading: 1.2,
      moving: true,
    });
    expect(state.tick).toBe(0);
  });

  it('is reproducible: same clock state and body give same state', () => {
    const clockA = new SimClock({ startMinutes: 0 });
    const clockB = new SimClock({ startMinutes: 0 });
    clockA.tick();
    clockB.tick();
    expect(computeState(clockA, 1, still)).toEqual(computeState(clockB, 1, still));
  });

  it('carries the clock time into the state', () => {
    const clock = new SimClock({ startMinutes: 7 * 60 + 5 });
    const state = computeState(clock, 0, still);
    expect(state.hour).toBe(7);
    expect(state.minute).toBe(5);
    expect(state.totalSeconds).toBe(25500);
    expect(state.speed).toBe(1);
  });

  it('carries weekday and season straight from the clock', () => {
    // Day 1 is Monday in the clock, so the HUD must not re-derive it.
    const first = computeState(new SimClock({ startMinutes: 0 }), 0, still);
    expect(first.weekday).toBe(0);
    expect(first.season).toBe('spring');

    const winter = new SimClock({ startMinutes: 0, startDayOfYear: 300 });
    const s = computeState(winter, 0, still);
    expect(s.weekday).toBe(winter.state.weekday);
    expect(s.season).toBe('winter');
  });

  it('carries the current action and defaults it to null', () => {
    const clock = new SimClock({ startMinutes: 0 });
    expect(computeState(clock, 0, still).action).toBeNull();
    const state = computeState(clock, 0, still, { kind: 'eat', targetId: 'fridge_home' });
    expect(state.action).toEqual({ kind: 'eat', targetId: 'fridge_home' });
  });
});
