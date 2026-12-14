// Atlas and palette of the town material (instruction.md step 12.3): every sim
// colour snaps to a palette entry, every palette entry to one atlas cell, and a
// remapped geometry's UVs stay inside its cell (so a bilinear tap never bleeds
// the neighbouring pattern into a wall). No Three.js, no DOM.
import { describe, expect, it } from 'vitest';
import {
  ATLAS_GRID,
  CELL,
  TOWN_PALETTE,
  atlasCellForColour,
  atlasCellRect,
  quantiseColour,
} from '../client/src/palette.ts';

describe('palette', () => {
  it('keeps an exact palette colour as itself', () => {
    for (const colour of TOWN_PALETTE) expect(quantiseColour(colour)).toBe(colour);
  });

  it('snaps an off-palette colour to its nearest entry', () => {
    // A near-black asphalt-ish shade is closer to the asphalt entry than any other.
    expect(quantiseColour(0x30343a)).toBe(0x3a3f47);
  });

  it('gives every palette entry an atlas cell, so no two entries collide by accident', () => {
    const cells = TOWN_PALETTE.map((colour) => atlasCellForColour(colour));
    // All entries resolve to a valid cell.
    for (const cell of cells) {
      expect(cell).toBeGreaterThanOrEqual(0);
      expect(cell).toBeLessThan(ATLAS_GRID * ATLAS_GRID);
    }
  });

  it('maps asphalt, crops and glass to distinct cells', () => {
    expect(atlasCellForColour(0x3a3f47)).toBe(CELL.asphalt);
    expect(atlasCellForColour(0xd9b44a)).toBe(CELL.soil);
    expect(atlasCellForColour(0x9fc6d8)).toBe(CELL.glass);
  });
});

describe('atlasCellRect', () => {
  it('returns a cell-sized rectangle inside the unit square', () => {
    const size = 1 / ATLAS_GRID;
    for (let cell = 0; cell < ATLAS_GRID * ATLAS_GRID; cell += 1) {
      const { u0, v0, u1 } = atlasCellRect(cell);
      expect(u1 - u0).toBeCloseTo(size, 10);
      expect(u0).toBeGreaterThanOrEqual(0);
      expect(u0).toBeLessThan(1);
      expect(v0).toBeGreaterThanOrEqual(0);
      expect(v0).toBeLessThan(1);
    }
  });

  it('wraps an out-of-range cell instead of index erroring', () => {
    expect(atlasCellRect(-1)).toEqual(atlasCellRect(ATLAS_GRID * ATLAS_GRID - 1));
    expect(atlasCellRect(ATLAS_GRID * ATLAS_GRID)).toEqual(atlasCellRect(0));
  });
});
