// Quality presets (instruction.md step 12.4): pure data and pure functions, so
// the thresholds and the cycle stay headless-testable.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUALITY,
  nextQuality,
  parseQuality,
  QUALITY_LEVELS,
  QUALITY_PRESETS,
} from '../client/src/quality.ts';

describe('parseQuality', () => {
  it('accepts the three presets and defaults the rest', () => {
    expect(parseQuality('Low')).toBe('Low');
    expect(parseQuality('Medium')).toBe('Medium');
    expect(parseQuality('High')).toBe('High');
    expect(parseQuality(null)).toBe(DEFAULT_QUALITY);
    expect(parseQuality('ultra')).toBe(DEFAULT_QUALITY);
    expect(parseQuality('')).toBe(DEFAULT_QUALITY);
  });
});

describe('nextQuality', () => {
  it('cycles Low → Medium → High → Low', () => {
    expect(nextQuality('Low')).toBe('Medium');
    expect(nextQuality('Medium')).toBe('High');
    expect(nextQuality('High')).toBe('Low');
  });

  it('visits every preset once per full cycle', () => {
    const seen = new Set<string>();
    let level = 'Low' as (typeof QUALITY_LEVELS)[number];
    for (let i = 0; i < QUALITY_LEVELS.length; i += 1) {
      seen.add(level);
      level = nextQuality(level);
    }
    expect(seen.size).toBe(QUALITY_LEVELS.length);
    expect(level).toBe('Low');
  });
});

describe('QUALITY_PRESETS', () => {
  it('Low is cheapest: no shadows, lowest resolution', () => {
    const low = QUALITY_PRESETS.Low;
    expect(low.shadows).toBe(false);
    expect(low.pixelRatio).toBe(1);
    expect(low.shadowMapSize).toBeLessThan(QUALITY_PRESETS.Medium.shadowMapSize);
  });

  it('grows monotonically from Low to High', () => {
    expect(QUALITY_PRESETS.Low.pixelRatio).toBeLessThan(QUALITY_PRESETS.Medium.pixelRatio);
    expect(QUALITY_PRESETS.Medium.pixelRatio).toBeLessThan(QUALITY_PRESETS.High.pixelRatio);
    expect(QUALITY_PRESETS.Medium.shadowMapSize).toBeLessThan(
      QUALITY_PRESETS.High.shadowMapSize,
    );
    expect(QUALITY_PRESETS.Low.fogScale).toBeLessThan(QUALITY_PRESETS.High.fogScale);
  });

  it('High keeps shadows on', () => {
    expect(QUALITY_PRESETS.High.shadows).toBe(true);
    expect(QUALITY_PRESETS.Medium.shadows).toBe(true);
  });
});
