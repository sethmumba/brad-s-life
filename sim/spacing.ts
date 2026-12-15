// Personal space between bodies (UPGRADES.md step F.3).
//
// People keep 0.6 m between centres, sidestep to their right when they meet
// head-on, and never overlap. Pure data in, pure data out: the pedestrian
// crowd, the agent and the tests share one implementation.
// No Three.js, no DOM.

import { PERSON_RADIUS } from './colliders.ts';

/** Two pedestrians aim to keep this between centres (step F.3 rule 1). */
export const PERSON_SPACE = 0.6;
/** The hard floor the stress run checks (rule 1). */
export const PERSON_SPACE_FLOOR = 0.45;
/** A conversation pair may stand this close (rule 6). */
export const CONVERSATION_SPACE = 0.8;
/** Spatial-hash cell, metres. */
export const SPACING_CELL = 4;
/** A car's radius for spacing: 1.25 m, so a 0.3 m person keeps ~1.55 m clear
 * (a little over the 1.5 m rule, so float noise never dips below it). */
export const CAR_SPACE_RADIUS = 1.25;
/** How far a body must stay from a car's centre, its own radius included. */
export const PED_CLEARANCE = PERSON_RADIUS + CAR_SPACE_RADIUS;
/** Full avoidance is computed only within this range of the camera focus. */
export const FULL_AVOIDANCE_RADIUS = 60;

/** One body the spacing pass may move. */
export interface SpacingBody {
  x: number;
  z: number;
  /** Two bodies never come closer than r_i + r_j. Defaults to a person. */
  r?: number;
  /** Immovable: someone using an object, a parked car. */
  fixed?: boolean;
  /** Facing, so a body can sidestep to its right when someone is ahead. */
  heading?: number;
}

function cellKey(cx: number, cz: number): number {
  // World coordinates are a few hundred metres, so this packs to a unique key.
  return (cx + 4096) * 16384 + (cz + 4096);
}

function buildGrid(bodies: readonly SpacingBody[]): Map<number, number[]> {
  const grid = new Map<number, number[]>();
  for (let i = 0; i < bodies.length; i += 1) {
    const body = bodies[i]!;
    const key = cellKey(Math.floor(body.x / SPACING_CELL), Math.floor(body.z / SPACING_CELL));
    const list = grid.get(key);
    if (list) list.push(i);
    else grid.set(key, [i]);
  }
  return grid;
}

/** Deterministic direction for a pair at exactly the same spot. */
function pairAngle(i: number, j: number): number {
  return (((i * 73856093) ^ (j * 19349663)) % 6283) / 1000;
}

/**
 * Resolve overlapping bodies in place. A soft pass nudges a walker to its right
 * when someone is ahead (head-on meetings then pass instead of grinding); a hard
 * pass splits any remaining overlap. Fixed bodies never move, so a walker goes
 * around a person using an object rather than pushing them (rule 2).
 */
export function resolveSpacing(bodies: SpacingBody[], iterations = 4): void {
  if (bodies.length < 2) return;

  // Soft pass: right-hand sidestep within 1.2 m of another moving walker.
  const grid = buildGrid(bodies);
  for (let i = 0; i < bodies.length; i += 1) {
    const a = bodies[i]!;
    if (a.fixed) continue;
    const cx = Math.floor(a.x / SPACING_CELL);
    const cz = Math.floor(a.z / SPACING_CELL);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        const list = grid.get(cellKey(cx + dx, cz + dz));
        if (!list) continue;
        for (const j of list) {
          if (j <= i) continue;
          const b = bodies[j]!;
          const ddx = b.x - a.x;
          const ddz = b.z - a.z;
          const dist = Math.hypot(ddx, ddz);
          if (dist >= 1.2) continue;
          sidestep(a, ddx, ddz, dist);
          if (!b.fixed) sidestep(b, -ddx, -ddz, dist);
        }
      }
    }
  }

  // Hard pass: split the remaining overlap along the line of centres.
  for (let round = 0; round < iterations; round += 1) {
    const lookup = buildGrid(bodies);
    let moved = false;
    for (let i = 0; i < bodies.length; i += 1) {
      const a = bodies[i]!;
      const cx = Math.floor(a.x / SPACING_CELL);
      const cz = Math.floor(a.z / SPACING_CELL);
      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oz = -1; oz <= 1; oz += 1) {
          const list = lookup.get(cellKey(cx + ox, cz + oz));
          if (!list) continue;
          for (const j of list) {
            if (j <= i) continue;
            const b = bodies[j]!;
            if (a.fixed && b.fixed) continue;
            const sep = (a.r ?? PERSON_RADIUS) + (b.r ?? PERSON_RADIUS);
            let ddx = b.x - a.x;
            let ddz = b.z - a.z;
            let dist = Math.hypot(ddx, ddz);
            if (dist >= sep) continue;
            if (dist < 1e-6) {
              const angle = pairAngle(i, j);
              ddx = Math.cos(angle);
              ddz = Math.sin(angle);
              dist = 1;
            }
            const overlap = sep - dist;
            const nx = ddx / dist;
            const nz = ddz / dist;
            if (a.fixed) {
              b.x += nx * overlap;
              b.z += nz * overlap;
            } else if (b.fixed) {
              a.x -= nx * overlap;
              a.z -= nz * overlap;
            } else {
              a.x -= nx * overlap * 0.5;
              a.z -= nz * overlap * 0.5;
              b.x += nx * overlap * 0.5;
              b.z += nz * overlap * 0.5;
            }
            moved = true;
          }
        }
      }
    }
    if (!moved) break;
  }
}

/** Nudge a walker right when the neighbour is roughly ahead of it. */
function sidestep(body: SpacingBody, dx: number, dz: number, dist: number): void {
  if (body.heading === undefined || body.fixed) return;
  const fx = Math.sin(body.heading);
  const fz = Math.cos(body.heading);
  if (dx * fx + dz * fz <= 0) return; // only someone in front makes a walker step aside
  const push = Math.min(0.04, Math.max(0, 1.2 - dist) * 0.15);
  body.x += Math.cos(body.heading) * push;
  body.z -= Math.sin(body.heading) * push;
}

/**
 * The smallest sideways move that takes a point clear of every car, or null if
 * it is clear already. A point pinched between two cars cannot be freed by
 * pushing straight back from either — the two pushes cancel — so eight fixed
 * directions are tried at increasing distance, the nearest clear one wins. The
 * move is small (at most 1.5 m), never a teleport.
 */
export function escapeCars(
  x: number,
  z: number,
  cars: readonly { x: number; z: number }[],
): { x: number; z: number } | null {
  if (cars.length === 0) return null;
  const clear = (px: number, pz: number): boolean => {
    for (const car of cars) {
      if (Math.hypot(px - car.x, pz - car.z) < PED_CLEARANCE) return false;
    }
    return true;
  };
  if (clear(x, z)) return null;
  for (let step = 1; step <= 6; step += 1) {
    const radius = step * 0.25;
    for (let k = 0; k < 8; k += 1) {
      const angle = (k * Math.PI) / 4;
      const px = x + Math.cos(angle) * radius;
      const pz = z + Math.sin(angle) * radius;
      if (clear(px, pz)) return { x: px, z: pz };
    }
  }
  return null;
}
