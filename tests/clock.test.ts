import { describe, expect, it } from 'vitest';
import {
  DAYS_PER_YEAR,
  GAME_SECONDS_PER_TICK,
  SECONDS_PER_DAY,
  SimClock,
  WEEKDAYS,
  seasonOf,
} from '../sim/clock.ts';

describe('SimClock', () => {
  it('starts at the given time and day', () => {
    const clock = new SimClock({ startMinutes: 7 * 60 + 5 });
    expect(clock.formatTime()).toBe('07:05');
    expect(clock.state.weekday).toBe(0);
    expect(clock.state.year).toBe(1);
    expect(clock.state.dayOfYear).toBe(1);
    expect(clock.state.season).toBe('spring');
  });

  it('rejects out-of-range start values', () => {
    expect(() => new SimClock({ startMinutes: 24 * 60 })).toThrow();
    expect(() => new SimClock({ startMinutes: -1 })).toThrow();
    expect(() => new SimClock({ startDayOfYear: 0 })).toThrow();
    expect(() => new SimClock({ startDayOfYear: DAYS_PER_YEAR + 1 })).toThrow();
  });

  it('ticks a fixed amount of game time', () => {
    const clock = new SimClock({ startMinutes: 0 });
    clock.tick();
    expect(clock.totalSecondsElapsed).toBe(GAME_SECONDS_PER_TICK);
    expect(clock.formatTime()).toBe('00:00');
  });

  it('pauses: ticks do nothing, advance does nothing', () => {
    const clock = new SimClock({ startMinutes: 0 });
    clock.pause();
    clock.tick();
    expect(clock.advance(10)).toBe(0);
    expect(clock.totalSecondsElapsed).toBe(0);
    expect(clock.state.paused).toBe(true);
  });

  it('rejects speeds not in the allowed list', () => {
    const clock = new SimClock();
    // @ts-expect-error 3 is not a supported speed
    expect(() => clock.setSpeed(3)).toThrow();
  });

  it('scales game time with speed but keeps the tick rate', () => {
    const one = new SimClock({ startMinutes: 0 });
    const twenty = new SimClock({ startMinutes: 0 });
    twenty.setSpeed(20);
    // One real second at 1x = 1 game minute; at 20x = 20 game minutes.
    expect(one.advance(1)).toBe(6);
    expect(twenty.advance(1)).toBe(6);
    expect(one.formatTime()).toBe('00:01');
    expect(twenty.formatTime()).toBe('00:20');
  });

  it('keeps the fractional remainder across advance calls', () => {
    const clock = new SimClock({ startMinutes: 0 });
    expect(clock.advance(0.1)).toBe(0);
    expect(clock.advance(0.1)).toBe(1); // 0.2 s * 6 = 1.2 → one tick, 0.2 left
    expect(clock.totalSecondsElapsed).toBe(GAME_SECONDS_PER_TICK);
  });

  it('rolls over hours, days, weekdays and years', () => {
    const clock = new SimClock({ startMinutes: 0 });
    clock.setSpeed(20);
    // 24 real minutes * 20 = one game day.
    clock.advance(60 * 24 / 20);
    const s = clock.state;
    expect(s.hour).toBe(0);
    expect(s.minute).toBe(0);
    expect(s.dayOfYear).toBe(2);
    expect(s.weekday).toBe(1);
    expect(WEEKDAYS[s.weekday]).toBe('Tuesday');
    expect(clock.totalSecondsElapsed).toBe(SECONDS_PER_DAY);
  });

  it('wraps to year 2 after a full year', () => {
    const clock = new SimClock({ startMinutes: 0, startDayOfYear: DAYS_PER_YEAR });
    clock.setSpeed(20);
    clock.advance(60 * 24 / 20);
    expect(clock.state.year).toBe(2);
    expect(clock.state.dayOfYear).toBe(1);
    expect(clock.state.season).toBe('spring');
  });

  it('maps seasons across the year', () => {
    expect(seasonOf(1)).toBe('spring');
    expect(seasonOf(91)).toBe('spring');
    expect(seasonOf(92)).toBe('summer');
    expect(seasonOf(182)).toBe('summer');
    expect(seasonOf(183)).toBe('autumn');
    expect(seasonOf(273)).toBe('autumn');
    expect(seasonOf(274)).toBe('winter');
    expect(seasonOf(365)).toBe('winter');
  });

  it('rejects negative or non-finite real time', () => {
    const clock = new SimClock();
    expect(() => clock.advance(-1)).toThrow();
    expect(() => clock.advance(Number.NaN)).toThrow();
  });

  it('is deterministic: same inputs give the same time', () => {
    const a = new SimClock({ startMinutes: 9 * 60 });
    const b = new SimClock({ startMinutes: 9 * 60 });
    a.setSpeed(5);
    b.setSpeed(5);
    for (let i = 0; i < 500; i += 1) {
      a.advance(1 / 60);
      b.advance(1 / 60);
    }
    expect(a.totalSecondsElapsed).toBe(b.totalSecondsElapsed);
    expect(a.formatTime()).toBe(b.formatTime());
  });
});
