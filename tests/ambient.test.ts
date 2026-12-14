// Ambient mix maths (instruction.md step 11.5). The browser beds are Web Audio,
// but the gains they follow are pure and checked here headless: distance and
// hour must change them the way the world sounds.
import { describe, expect, it } from 'vitest';
import {
  ambientMix,
  hourCurves,
  nearestRoadDistance,
  rectDistance,
  TRAFFIC_RANGE_M,
} from '../client/src/ambient-audio.ts';

describe('ambient mix', () => {
  const midday = { birdDistance: 0, roadDistance: 0, hour: 10 };

  it('is silent when muted', () => {
    const mix = ambientMix({ ...midday, muted: true });
    expect(mix).toEqual({ birds: 0, traffic: 0, rain: 0 });
  });

  it('fades birds to silence beyond their range', () => {
    const near = ambientMix({ ...midday, muted: false });
    const far = ambientMix({ ...midday, birdDistance: 1000, muted: false });
    expect(near.birds).toBeGreaterThan(0);
    expect(far.birds).toBe(0);
  });

  it('fades traffic with distance from the road', () => {
    const on = ambientMix({ ...midday, muted: false });
    const away = ambientMix({ ...midday, roadDistance: TRAFFIC_RANGE_M + 1, muted: false });
    expect(on.traffic).toBeGreaterThan(0);
    expect(away.traffic).toBe(0);
  });

  it('has no birds at night and traffic in the morning', () => {
    expect(hourCurves(2).birds).toBe(0);
    expect(hourCurves(10).birds).toBeGreaterThan(0.9);
    expect(hourCurves(8).traffic).toBeGreaterThan(hourCurves(3).traffic);
  });

  it('plays rain only in the rain, and near-silent in snow', () => {
    const clear = ambientMix({ ...midday, muted: false });
    const rain = ambientMix({ ...midday, muted: false, weather: { kind: 'rain', intensity: 1 } });
    const snow = ambientMix({ ...midday, muted: false, weather: { kind: 'snow', intensity: 1 } });
    expect(clear.rain).toBe(0);
    expect(rain.rain).toBeGreaterThan(0.3);
    expect(snow.rain).toBeLessThanOrEqual(0.03);
  });

  it('quiets birds in bad weather', () => {
    const clear = ambientMix({ ...midday, muted: false });
    const rainy = ambientMix({ ...midday, muted: false, weather: { kind: 'rain', intensity: 0.5 } });
    expect(rainy.birds).toBeLessThan(clear.birds);
  });

  it('measures distance to a rect, zero inside', () => {
    const r = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
    expect(rectDistance(5, 5, r)).toBe(0);
    expect(rectDistance(13, 5, r)).toBeCloseTo(3);
    expect(nearestRoadDistance(5, 5, [r])).toBe(0);
  });

  it('writes into the reused object, not a new one', () => {
    const out = { birds: 9, traffic: 9, rain: 9 };
    const result = ambientMix({ ...midday, muted: false }, out);
    expect(result).toBe(out);
    expect(out.birds).not.toBe(9);
  });
});
