import { describe, expect, it } from 'vitest';
import { barColour, goodness } from '../client/src/needs-panel.ts';

// Full must always mean good, including for stress, which the sim stores so
// that high is bad. A regression here silently tells the player the wrong thing.
describe('needs bar semantics', () => {
  it('draws stress inverted so a full bar is good', () => {
    expect(goodness('stress', 80)).toBe(20);
    expect(goodness('stress', 10)).toBe(90);
  });

  it('leaves ordinary needs alone', () => {
    expect(goodness('hunger', 80)).toBe(80);
    expect(goodness('energy', 5)).toBe(5);
  });

  it('colours by threshold: red, amber, green', () => {
    expect(barColour(10)).toBe('#d9594c');
    expect(barColour(45)).toBe('#e0b23c');
    expect(barColour(80)).toBe('#5fbf6b');
  });
});
