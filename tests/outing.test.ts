import { describe, expect, it } from 'vitest';
import {
  OUTING_BONUS,
  OUTING_END_HOUR,
  OUTING_FUN_ENOUGH,
  OUTING_START_HOUR,
  PARK_ID,
  outingBonus,
} from '../sim/outing.ts';

describe('outing bonus', () => {
  it('adds the outing bonus at the park on a weekend day, in daylight', () => {
    expect(outingBonus({ weekday: 5, hour: 10 }, 'relax', PARK_ID, 40)).toBe(OUTING_BONUS);
    expect(outingBonus({ weekday: 6, hour: OUTING_START_HOUR }, 'relax', PARK_ID, 40)).toBe(
      OUTING_BONUS,
    );
  });

  it('does nothing for other actions or other places', () => {
    expect(outingBonus({ weekday: 5, hour: 10 }, 'relax', 'home_alex', 40)).toBe(0);
    expect(outingBonus({ weekday: 5, hour: 10 }, 'work', PARK_ID, 40)).toBe(0);
  });

  it('penalises the park on a weekday, so the evening stays at home', () => {
    expect(outingBonus({ weekday: 1, hour: 10 }, 'relax', PARK_ID, 40)).toBeLessThan(0);
    expect(outingBonus({ weekday: 4, hour: 19 }, 'relax', PARK_ID, 40)).toBeLessThan(0);
  });

  it('stops the outing once the character has had enough fun', () => {
    expect(outingBonus({ weekday: 5, hour: 10 }, 'relax', PARK_ID, OUTING_FUN_ENOUGH)).toBeLessThan(0);
  });

  it('penalises the park outside the outing hours', () => {
    expect(outingBonus({ weekday: 5, hour: OUTING_END_HOUR }, 'relax', PARK_ID, 40)).toBeLessThan(0);
    expect(outingBonus({ weekday: 6, hour: 20 }, 'relax', PARK_ID, 40)).toBeLessThan(0);
  });
});
