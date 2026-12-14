// People distance LOD (instruction.md step 12.2): which named bodies each batch
// draws, with a hysteresis band so a body on the boundary never flickers.
import { describe, expect, it } from 'vitest';
import {
  PEOPLE_FAR_M,
  PEOPLE_HYSTERESIS_M,
  planPeople,
} from '../client/src/people-lod.ts';

describe('planPeople', () => {
  it('draws a body inside the band and drops one past it', () => {
    expect(planPeople([10], [true])).toEqual(['detail']);
    expect(planPeople([PEOPLE_FAR_M + 10], [true])).toEqual(['none']);
  });

  it('holds a drawn body through a small overshoot', () => {
    const distance = PEOPLE_FAR_M + PEOPLE_HYSTERESIS_M - 1;
    expect(planPeople([distance], [true])).toEqual(['detail']);
  });

  it('holds a dropped body through a small undershoot', () => {
    const distance = PEOPLE_FAR_M - PEOPLE_HYSTERESIS_M + 1;
    expect(planPeople([distance], [false])).toEqual(['none']);
  });

  it('does not flicker when the distance wobbles at the threshold', () => {
    const boundary = PEOPLE_FAR_M;
    const wasDrawn = [true];
    const sequence = [
      boundary - 1,
      boundary + 1,
      boundary - 1,
      boundary + 1,
    ];
    let drawn = wasDrawn[0]!;
    for (const distance of sequence) {
      const [next] = planPeople([distance], [drawn]);
      expect(next).toBe('detail');
      drawn = next === 'detail';
    }
  });

  it('handles an empty list', () => {
    expect(planPeople([], [])).toEqual([]);
  });

  it('treats a missing previous decision as not drawn', () => {
    expect(planPeople([PEOPLE_FAR_M + 1], [])).toEqual(['none']);
  });
});
