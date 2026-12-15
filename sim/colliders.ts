// Solid world (UPGRADES.md step F.2): colliders built from sim data only, and
// the movement rule that keeps a body out of them. No Three.js, no DOM, so the
// walker, the headless run and the tests all obey one implementation.
//
// Nothing here knows which building is which: callers hand in the wall boxes,
// the door slabs, the smart-object positions and the footprints that already
// live in sim data. A footprint is NOT solid — a body inside a house is the
// point of a house. The solid parts are the walls, carved at every door.

import type { HouseBox } from './home.ts';

/** Person body radius, metres (step F.2 rule 2). */
export const PERSON_RADIUS = 0.3;
/** Car body, metres: a 4.2 × 1.8 box (step F.2 rule 2, used from F.3 on). */
export const CAR_BODY = { length: 4.2, width: 1.8 } as const;
/** A door opening is at least this wide, even if the data's door slab is narrower. */
export const DOOR_GAP = 1.0;
/** Default radius of a smart-object collider (step F.2 rule 1). */
export const FURNITURE_RADIUS = 0.5;
/** A wall box must be at least this tall and start at the floor to block a body. */
const MIN_WALL_HEIGHT = 0.8;
const MAX_WALL_BASE = 0.25;

export interface WallSolid {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface FurnitureSolid {
  x: number;
  z: number;
  r: number;
}

/** Where a body may cross a partition: the centre of a doorway gap. */
export interface Doorway {
  buildingId: string;
  x: number;
  z: number;
}

/** A building's footprint and front door, so an indoor target can be routed. */
export interface BuildingFootprint {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  door: { x: number; z: number };
}

export interface CollisionWorld {
  walls: WallSolid[];
  furniture: FurnitureSolid[];
  buildings: BuildingFootprint[];
  doorways: Doorway[];
  /** Bounded notes: edges removed, walks that could not route. */
  notes: string[];
}

export interface SolidSources {
  wallBoxes: readonly HouseBox[];
  doorBoxes: readonly HouseBox[];
  furniture: readonly { x: number; z: number }[];
  /** Interior partition boxes per building, for doorway detection. */
  interiors: readonly { id: string; boxes: readonly HouseBox[] }[];
  footprints: readonly BuildingFootprint[];
}

function rectOf(box: HouseBox): WallSolid {
  return {
    minX: box.x - box.w / 2,
    maxX: box.x + box.w / 2,
    minZ: box.z - box.d / 2,
    maxZ: box.z + box.d / 2,
  };
}

/** A wall box that stands on the floor and is tall enough to stop a body. */
function blocksWall(box: HouseBox): boolean {
  return (
    box.kind === 'wall' &&
    box.h >= MIN_WALL_HEIGHT &&
    box.y - box.h / 2 <= MAX_WALL_BASE
  );
}

/**
 * Cut a door slab out of a wall it sits in. A shell whose walls were split
 * around the door (most of the town) yields no cut; a shell built with four
 * solid walls and a door slab (the farms, the airport terminal) does.
 */
function carveDoor(wall: WallSolid, door: WallSolid): WallSolid[] {
  // The slab must lie inside the wall's own span; otherwise it is a different wall.
  if (
    door.minX < wall.minX ||
    door.maxX > wall.maxX ||
    door.minZ < wall.minZ ||
    door.maxZ > wall.maxZ
  ) {
    return [wall];
  }
  const wide = wall.maxX - wall.minX >= wall.maxZ - wall.minZ;
  const doorSpan = wide ? door.maxX - door.minX : door.maxZ - door.minZ;
  const pad = Math.max(0, (DOOR_GAP - doorSpan) / 2);
  if (wide) {
    const gapMin = Math.max(wall.minX, door.minX - pad);
    const gapMax = Math.min(wall.maxX, door.maxX + pad);
    const out: WallSolid[] = [];
    if (gapMin > wall.minX) out.push({ ...wall, maxX: gapMin });
    if (gapMax < wall.maxX) out.push({ ...wall, minX: gapMax });
    return out;
  }
  const gapMin = Math.max(wall.minZ, door.minZ - pad);
  const gapMax = Math.min(wall.maxZ, door.maxZ + pad);
  const out: WallSolid[] = [];
  if (gapMin > wall.minZ) out.push({ ...wall, maxZ: gapMin });
  if (gapMax < wall.maxZ) out.push({ ...wall, minZ: gapMax });
  return out;
}

/**
 * Doorway nodes from interior partition boxes: a gap of 0.6–1.4 m between the
 * ends of two boxes sharing a centre line is a door, and its centre is where a
 * body walks from one room to the next. Only partitions, never shell walls, so
 * the front door stays the building's own entrance.
 */
function findDoorways(buildingId: string, boxes: readonly HouseBox[]): Doorway[] {
  const out: Doorway[] = [];
  const walls = boxes.filter((b) => b.kind === 'wall');
  const scan = (group: HouseBox[], alongZ: boolean): void => {
    const lines = new Map<string, HouseBox[]>();
    for (const box of group) {
      const key = (alongZ ? box.x : box.z).toFixed(2);
      const list = lines.get(key);
      if (list) list.push(box);
      else lines.set(key, [box]);
    }
    for (const list of lines.values()) {
      const spans = list
        .map((b) => ({
          min: alongZ ? b.z - b.d / 2 : b.x - b.w / 2,
          max: alongZ ? b.z + b.d / 2 : b.x + b.w / 2,
          line: alongZ ? b.x : b.z,
        }))
        .sort((a, b) => a.min - b.min);
      for (let i = 1; i < spans.length; i += 1) {
        const gap = spans[i]!.min - spans[i - 1]!.max;
        if (gap < 0.6 || gap > 1.4) continue;
        const mid = (spans[i]!.min + spans[i - 1]!.max) / 2;
        out.push({
          buildingId,
          x: alongZ ? spans[i]!.line : mid,
          z: alongZ ? mid : spans[i]!.line,
        });
      }
    }
  };
  scan(walls.filter((b) => b.d > b.w), true);
  scan(walls.filter((b) => b.w >= b.d), false);
  return out;
}

/** Build the solid world from the boxes and objects sim data already holds. */
export function createCollisionWorld(sources: SolidSources): CollisionWorld {
  let walls: WallSolid[] = sources.wallBoxes.filter(blocksWall).map(rectOf);
  const doors = sources.doorBoxes.map(rectOf);
  for (const door of doors) {
    const next: WallSolid[] = [];
    for (const wall of walls) next.push(...carveDoor(wall, door));
    walls = next;
  }
  const doorways: Doorway[] = [];
  for (const interior of sources.interiors) {
    doorways.push(...findDoorways(interior.id, interior.boxes));
  }
  return {
    walls,
    furniture: sources.furniture.map((p) => ({ x: p.x, z: p.z, r: FURNITURE_RADIUS })),
    buildings: [...sources.footprints],
    doorways,
    notes: [],
  };
}

/** True when a body of `radius` centred at (x, z) would overlap a solid. */
export function isBlocked(
  world: CollisionWorld,
  x: number,
  z: number,
  radius = PERSON_RADIUS,
): boolean {
  for (const wall of world.walls) {
    if (
      x > wall.minX - radius &&
      x < wall.maxX + radius &&
      z > wall.minZ - radius &&
      z < wall.maxZ + radius
    ) {
      return true;
    }
  }
  for (const item of world.furniture) {
    const reach = radius + item.r;
    const dx = x - item.x;
    const dz = z - item.z;
    if (dx > -reach && dx < reach && dz > -reach && dz < reach) {
      if (dx * dx + dz * dz < reach * reach) return true;
    }
  }
  return false;
}

/**
 * One move that never lets a body centre enter a solid: take the step, else
 * slide along one axis, else stay put. A body already inside a solid (a test
 * teleport) is allowed out rather than frozen.
 */
export function slideMove(
  world: CollisionWorld,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  radius = PERSON_RADIUS,
): { x: number; z: number } {
  if (isBlocked(world, fromX, fromZ, radius)) return { x: toX, z: toZ };
  if (!isBlocked(world, toX, toZ, radius)) return { x: toX, z: toZ };
  if (!isBlocked(world, toX, fromZ, radius)) return { x: toX, z: fromZ };
  if (!isBlocked(world, fromX, toZ, radius)) return { x: fromX, z: toZ };
  return { x: fromX, z: fromZ };
}

/** True when a straight line keeps clear of every solid (sampled every 0.1 m). */
export function lineClear(
  world: CollisionWorld,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  radius = PERSON_RADIUS,
): boolean {
  const distance = Math.hypot(toX - fromX, toZ - fromZ);
  const steps = Math.max(1, Math.ceil(distance / 0.1));
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    if (isBlocked(world, fromX + (toX - fromX) * t, fromZ + (toZ - fromZ) * t, radius)) {
      return false;
    }
  }
  return true;
}

/** True while a point is inside a building's footprint rectangle. */
export function insideFootprint(building: BuildingFootprint, x: number, z: number): boolean {
  return x > building.minX && x < building.maxX && z > building.minZ && z < building.maxZ;
}

/** The building whose footprint contains a point, if any. */
export function buildingAt(
  world: CollisionWorld,
  x: number,
  z: number,
): BuildingFootprint | null {
  for (const building of world.buildings) {
    if (insideFootprint(building, x, z)) return building;
  }
  return null;
}

/**
 * The building an outdoor point is close to: its own footprint first, else one
 * whose door is within a few metres (a body standing on the doorstep is
 * "at" the building). Null when the point is on open ground.
 */
export function buildingNear(
  world: CollisionWorld,
  x: number,
  z: number,
  doorReach = 3,
): BuildingFootprint | null {
  const inside = buildingAt(world, x, z);
  if (inside) return inside;
  let best: BuildingFootprint | null = null;
  let bestDist = doorReach;
  for (const building of world.buildings) {
    const d = Math.hypot(building.door.x - x, building.door.z - z);
    if (d <= bestDist) {
      bestDist = d;
      best = building;
    }
  }
  return best;
}

/**
 * A short path from `from` to `stop` through candidate points (a door, the
 * doorways of one building) where every leg is clear of solids. Returns null
 * when no route exists. Dijkstra over ≤ 8 candidates, so the walk is
 * deterministic and cheap.
 */
export function routeThrough(
  world: CollisionWorld,
  from: { x: number; z: number },
  stop: { x: number; z: number },
  candidates: readonly { x: number; z: number }[],
  radius = PERSON_RADIUS,
): { x: number; z: number }[] | null {
  if (lineClear(world, from.x, from.z, stop.x, stop.z, radius)) return [stop];
  const points = [...candidates, stop];
  const n = points.length;
  const cost = new Array<number>(n).fill(Infinity);
  const known = new Array<boolean>(n).fill(false);
  const via = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i += 1) {
    const p = points[i]!;
    if (lineClear(world, from.x, from.z, p.x, p.z, radius)) {
      cost[i] = Math.hypot(p.x - from.x, p.z - from.z);
    }
  }
  for (let round = 0; round < n; round += 1) {
    let best = -1;
    let bestCost = Infinity;
    for (let i = 0; i < n; i += 1) {
      if (!known[i] && cost[i]! < bestCost) {
        bestCost = cost[i]!;
        best = i;
      }
    }
    if (best === -1) break;
    known[best] = true;
    if (best === n - 1) break;
    const a = points[best]!;
    for (let j = 0; j < n; j += 1) {
      if (known[j]) continue;
      const b = points[j]!;
      if (!lineClear(world, a.x, a.z, b.x, b.z, radius)) continue;
      // A small cost per doorway stops a route zig-zagging for nothing.
      const candidate = cost[best]! + Math.hypot(b.x - a.x, b.z - a.z) + 0.2;
      if (candidate < cost[j]!) {
        cost[j] = candidate;
        via[j] = best;
      }
    }
  }
  if (cost[n - 1] === Infinity) return null;
  const path: { x: number; z: number }[] = [];
  let cursor = n - 1;
  for (let guard = 0; cursor !== -1 && guard <= n; guard += 1) {
    path.unshift(points[cursor]!);
    cursor = via[cursor]!;
  }
  return path;
}

/**
 * Pedestrian-graph edges that cross a wall (step F.2 rule 3). They are reported
 * and removed by the caller, because a map whose walk runs through a wall would
 * otherwise walk a body through it. The shipped town has none.
 */
export function findCrossingEdges(
  graph: {
    edges(): { from: string; to: string }[];
    getNode(id: string): { x: number; z: number };
  },
  world: CollisionWorld,
): string[] {
  const crossing: string[] = [];
  for (const edge of graph.edges()) {
    const a = graph.getNode(edge.from);
    const b = graph.getNode(edge.to);
    if (lineClear(world, a.x, a.z, b.x, b.z, 0)) continue;
    crossing.push(`${edge.from} → ${edge.to}`);
  }
  if (crossing.length > 0) {
    world.notes.push(`edges crossing a solid: ${crossing.join(', ')}`);
  }
  return crossing;
}

/**
 * A short local route around solids on a 0.25 m grid (step F.2 rule 2): used
 * for the last leg indoors, where a straight line clips a partition corner or
 * a counter and sliding alone would jam. Bounded to a box around the two ends,
 * deterministic (fixed neighbour order, ties by index), and only computed when
 * a walk starts — never per tick.
 */
export function gridPath(
  world: CollisionWorld,
  from: { x: number; z: number },
  to: { x: number; z: number },
  radius = PERSON_RADIUS,
): { x: number; z: number }[] | null {
  const CELL = 0.25;
  const margin = 6;
  const minX = Math.min(from.x, to.x) - margin;
  const maxX = Math.max(from.x, to.x) + margin;
  const minZ = Math.min(from.z, to.z) - margin;
  const maxZ = Math.max(from.z, to.z) + margin;
  const cols = Math.ceil((maxX - minX) / CELL) + 1;
  const rows = Math.ceil((maxZ - minZ) / CELL) + 1;
  // A pathological pair would blow the budget; a long trip is a graph walk.
  if (cols * rows > 40000) return null;
  const cellX = (x: number) => Math.round((x - minX) / CELL);
  const cellZ = (z: number) => Math.round((z - minZ) / CELL);
  const worldX = (cx: number) => minX + cx * CELL;
  const worldZ = (cz: number) => minZ + cz * CELL;
  const startX = Math.min(cols - 1, Math.max(0, cellX(from.x)));
  const startZ = Math.min(rows - 1, Math.max(0, cellZ(from.z)));
  const goalX = Math.min(cols - 1, Math.max(0, cellX(to.x)));
  const goalZ = Math.min(rows - 1, Math.max(0, cellZ(to.z)));

  const blocked = new Uint8Array(cols * rows);
  for (let cz = 0; cz < rows; cz += 1) {
    for (let cx = 0; cx < cols; cx += 1) {
      // The start cell is allowed: a body on a doorstep may walk off it.
      if (cx === startX && cz === startZ) continue;
      if (isBlocked(world, worldX(cx), worldZ(cz), radius)) blocked[cz * cols + cx] = 1;
    }
  }
  /** Nearest free cell to a wanted one, so a stop just inside a solid still routes. */
  const nearestFree = (cx: number, cz: number): [number, number] | null => {
    if (!blocked[cz * cols + cx]) return [cx, cz];
    for (let r = 1; r <= 12; r += 1) {
      for (let dz = -r; dz <= r; dz += 1) {
        for (let dx = -r; dx <= r; dx += 1) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
          if (!blocked[nz * cols + nx]) return [nx, nz];
        }
      }
    }
    return null;
  };
  const startCell = nearestFree(startX, startZ);
  const goalCell = nearestFree(goalX, goalZ);
  if (!startCell || !goalCell) return null;
  const [sx, sz] = startCell;
  const [gx, gz] = goalCell;
  const index = (cx: number, cz: number) => cz * cols + cx;
  const goal = index(gx, gz);
  const start = index(sx, sz);
  const cost = new Float32Array(cols * rows).fill(Infinity);
  const from_ = new Int32Array(cols * rows).fill(-1);
  cost[start] = 0;
  const open: number[] = [start];
  const inOpen = new Uint8Array(cols * rows);
  inOpen[start] = 1;
  const h = (i: number) => {
    const cx = i % cols;
    const cz = (i - cx) / cols;
    return Math.hypot(cx - gx, cz - gz);
  };
  const steps: readonly [number, number, number][] = [
    [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
    [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142],
  ];
  let found = false;
  while (open.length > 0) {
    // Linear pick of the lowest f: the grid is small and this keeps it simple.
    let bestAt = 0;
    let bestF = Infinity;
    for (let k = 0; k < open.length; k += 1) {
      const i = open[k]!;
      const f = cost[i]! + h(i);
      if (f < bestF) {
        bestF = f;
        bestAt = k;
      }
    }
    const current = open.splice(bestAt, 1)[0]!;
    inOpen[current] = 0;
    if (current === goal) {
      found = true;
      break;
    }
    const cx = current % cols;
    const cz = (current - cx) / cols;
    for (const [dx, dz, step] of steps) {
      const nx = cx + dx;
      const nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
      const next = index(nx, nz);
      if (blocked[next]) continue;
      // A diagonal may not cut a blocked corner.
      if (dx !== 0 && dz !== 0) {
        if (blocked[index(cx + dx, cz)] || blocked[index(cx, cz + dz)]) continue;
      }
      const candidate = cost[current]! + step;
      if (candidate >= cost[next]!) continue;
      cost[next] = candidate;
      from_[next] = current;
      if (!inOpen[next]) {
        open.push(next);
        inOpen[next] = 1;
      }
    }
  }
  if (!found) return null;
  const path: { x: number; z: number }[] = [];
  let cursor = goal;
  for (let guard = 0; cursor !== -1 && guard <= cols * rows; guard += 1) {
    const cx = cursor % cols;
    const cz = (cursor - cx) / cols;
    path.unshift({ x: worldX(cx), z: worldZ(cz) });
    cursor = from_[cursor]!;
  }
  path.push({ x: to.x, z: to.z });
  return path;
}
/**
 * A standing spot at `distance` from an object, near the side the body comes
 * from, that is clear of solids. The straight line at the body's side often
 * lands in the wall the object stands against (a counter against a shop wall),
 * so the direction is rotated in fixed steps until a free spot is found. Null
 * when the object is boxed in on every side.
 */
export function approachPoint(
  world: CollisionWorld,
  object: { x: number; z: number },
  body: { x: number; z: number },
  distance: number,
  radius = PERSON_RADIUS,
): { x: number; z: number } | null {
  const base = Math.atan2(body.x - object.x, body.z - object.z);
  // 24 directions, alternating sides, so the nearest free side wins.
  for (let i = 0; i <= 12; i += 1) {
    for (const sign of i === 0 ? [1] : [1, -1]) {
      const angle = base + sign * i * (Math.PI / 12);
      const x = object.x + Math.sin(angle) * distance;
      const z = object.z + Math.cos(angle) * distance;
      if (!isBlocked(world, x, z, radius)) return { x, z };
    }
  }
  return null;
}

/** Note a walk that could not route, once per target, keeping the log bounded. */
export function noteUnreachable(world: CollisionWorld, text: string): void {
  if (world.notes.includes(text) || world.notes.length >= 40) return;
  world.notes.push(text);
}

/**
 * The points a straight line cannot know about. For a trip between buildings
 * that is the front door of each end, in the order the body leaves the first
 * and enters the second. Inside one building it is that building's doorways,
 * so "go into the bedroom" walks round the partition instead of through it.
 */
export function waypointsFor(
  world: CollisionWorld,
  from: { x: number; z: number },
  to: { x: number; z: number },
): { x: number; z: number }[] {
  const fromBuilding = buildingNear(world, from.x, from.z);
  const toBuilding = buildingNear(world, to.x, to.z);
  if (fromBuilding && toBuilding && fromBuilding.id === toBuilding.id) {
    const doorways: { x: number; z: number }[] = [];
    for (const doorway of world.doorways) {
      if (doorway.buildingId === fromBuilding.id) doorways.push({ x: doorway.x, z: doorway.z });
    }
    return doorways;
  }
  const out: { x: number; z: number }[] = [];
  if (fromBuilding) out.push({ ...fromBuilding.door });
  if (toBuilding && (!fromBuilding || toBuilding.id !== fromBuilding.id)) {
    out.push({ ...toBuilding.door });
  }
  return out;
}
