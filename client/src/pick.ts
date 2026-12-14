// Click-to-inspect maths (instruction.md step 11.4), kept pure and headless so
// it is testable in Node. Three.js projection happens in the caller; this module
// only answers "which screen point did the cursor mean" and "which building did
// the ray enter". No Three.js, no DOM.

export interface ScreenPoint {
  /** Pixel coordinates, origin top-left of the canvas. */
  px: number;
  py: number;
  /** World distance from the camera, used to break ties. */
  depth: number;
}

export interface ScreenCandidate extends ScreenPoint {
  id: string;
}

/** Nearest candidate within `radiusPx` of the cursor, else null. */
export function nearestScreen(
  candidates: readonly ScreenCandidate[],
  cursorX: number,
  cursorY: number,
  radiusPx: number,
): ScreenCandidate | null {
  let best: ScreenCandidate | null = null;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const d = Math.hypot(candidate.px - cursorX, candidate.py - cursorY);
    if (d > radiusPx) continue;
    // Pixel distance decides. A near-tie (a body directly behind another) goes
    // to the one closer to the camera, so the front person wins the click.
    if (d < bestDistance - 0.5 || (d <= bestDistance + 0.5 && best && candidate.depth < best.depth)) {
      bestDistance = Math.min(bestDistance, d);
      best = candidate;
    }
  }
  return best;
}

/** Footprint on the ground (metres, x east, z south). */
export interface FootprintRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Slab test against a building block: the footprint extruded from the ground to
 * `height`. The ray is treated as infinite and `dir` must be unit-length, so the
 * result is the distance in metres along the ray to the first entry, or null
 * when it misses or starts inside. No allocation.
 */
export function rayFootprintEnter(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  rect: FootprintRect,
  height: number,
): number | null {
  let tEnter = 0;
  let tExit = Infinity;
  const slab = (origin: number, direction: number, lo: number, hi: number): boolean => {
    if (Math.abs(direction) < 1e-9) return origin >= lo && origin <= hi;
    let t1 = (lo - origin) / direction;
    let t2 = (hi - origin) / direction;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tEnter = Math.max(tEnter, t1);
    tExit = Math.min(tExit, t2);
    return tEnter <= tExit;
  };
  if (!slab(ox, dx, rect.minX, rect.maxX)) return null;
  if (!slab(oz, dz, rect.minZ, rect.maxZ)) return null;
  if (!slab(oy, dy, 0, height)) return null;
  if (tEnter <= 0) return null;
  return tEnter;
}

export interface WorldBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Metres-per-pixel scale that fits the bounds inside `width`x`height`, letterboxed. */
export function miniScale(bounds: WorldBounds, width: number, height: number): number {
  const spanX = Math.max(1e-6, bounds.maxX - bounds.minX);
  const spanZ = Math.max(1e-6, bounds.maxZ - bounds.minZ);
  return Math.min(width / spanX, height / spanZ);
}

export interface MiniPoint {
  px: number;
  py: number;
}

/** World (x, z) to minimap pixels, centred in the canvas. */
export function worldToMini(
  x: number,
  z: number,
  bounds: WorldBounds,
  width: number,
  height: number,
): MiniPoint {
  const scale = miniScale(bounds, width, height);
  const offsetX = (width - (bounds.maxX - bounds.minX) * scale) / 2;
  const offsetZ = (height - (bounds.maxZ - bounds.minZ) * scale) / 2;
  return {
    px: offsetX + (x - bounds.minX) * scale,
    py: offsetZ + (z - bounds.minZ) * scale,
  };
}

/** Minimap pixels back to world (x, z), the inverse of `worldToMini`. */
export function miniToWorld(
  px: number,
  py: number,
  bounds: WorldBounds,
  width: number,
  height: number,
): { x: number; z: number } {
  const scale = miniScale(bounds, width, height);
  const offsetX = (width - (bounds.maxX - bounds.minX) * scale) / 2;
  const offsetZ = (height - (bounds.maxZ - bounds.minZ) * scale) / 2;
  return {
    x: bounds.minX + (px - offsetX) / scale,
    z: bounds.minZ + (py - offsetZ) / scale,
  };
}
