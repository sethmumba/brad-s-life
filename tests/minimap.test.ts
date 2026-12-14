// Minimap bounds (instruction.md step 11.4): every building the map draws must
// fall inside the fixed world rectangle, or a warehouse would fall off the map.
import { describe, expect, it } from 'vitest';
import { minimapBounds } from '../client/src/minimap.ts';
import { worldToMini } from '../client/src/pick.ts';
import { createWorld } from '../sim/world.ts';

describe('minimap bounds', () => {
  const world = createWorld();
  const bounds = minimapBounds(world);

  it('covers every building footprint with a margin', () => {
    for (const road of world.map.roads) {
      expect(road.cx - road.w / 2).toBeGreaterThanOrEqual(bounds.minX);
      expect(road.cx + road.w / 2).toBeLessThanOrEqual(bounds.maxX);
      expect(road.cz - road.h / 2).toBeGreaterThanOrEqual(bounds.minZ);
      expect(road.cz + road.h / 2).toBeLessThanOrEqual(bounds.maxZ);
    }
  });

  it('projects the corners inside the square canvas', () => {
    const a = worldToMini(bounds.minX, bounds.minZ, bounds, 180, 180);
    const b = worldToMini(bounds.maxX, bounds.maxZ, bounds, 180, 180);
    expect(a.px).toBeGreaterThanOrEqual(0);
    expect(a.py).toBeGreaterThanOrEqual(0);
    expect(b.px).toBeLessThanOrEqual(180);
    expect(b.py).toBeLessThanOrEqual(180);
  });
});
