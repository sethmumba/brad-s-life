// Walks a character along an A* path at a believable speed. No DOM, no
// Three.js: ticks deterministically, so headless tests and the sim worker agree.
//
// The game clock runs faster than real time at every speed, so the speed is
// metres per REAL second and scales with game time: 1x walks at a real human
// pace, 20x walks 20 times faster.

import {
  GAME_SECONDS_PER_REAL_SECOND,
  GAME_SECONDS_PER_TICK,
} from './clock.ts';
import type { CollisionWorld } from './colliders.ts';
import { buildingAt, gridPath, lineClear, slideMove } from './colliders.ts';
import type { Graph } from './graph.ts';
import { findPath } from './pathfinding.ts';
import type { Path } from './pathfinding.ts';

export const WALK_SPEED_M_PER_REAL_SECOND = 1.4;
const METRES_PER_GAME_SECOND =
  WALK_SPEED_M_PER_REAL_SECOND / GAME_SECONDS_PER_REAL_SECOND;
/** A move is split into steps no longer than this, so no wall is tunnelled. */
const MAX_SUBSTEP = 0.35;
/** Ticks with no progress that mean the walk is blocked, not slow. */
const STUCK_TICKS = 3;

export interface WalkerSnapshot {
  x: number;
  z: number;
  /** Radians; atan2(dx, dz) so a +Z-facing mesh points along travel. */
  heading: number;
  moving: boolean;
}

export interface Point {
  x: number;
  z: number;
}

/** Lets a walker hold at a zebra crossing until the light lets people cross. */
export type CrossingGate = (fromNodeId: string, toNodeId: string) => boolean;

/** A walk in progress, as plain data (step 7.6 saves resume mid-walk). */
export interface WalkerState {
  points: Point[];
  pointIds: string[];
  edgeKinds: (string | undefined)[];
  index: number;
  px: number;
  pz: number;
  heading: number;
  moving: boolean;
  holding: boolean;
}

export class Walker {
  private points: Point[];
  /** Node ids alongside `points`, for the crossing gate (a prepended start is ''). */
  private pointIds: string[];
  /** Edge kind of the segment arriving at points[i]; undefined on a prepended start. */
  private edgeKinds: (string | undefined)[];
  /** Optional crossing gate, asked before stepping onto a crossing segment. */
  private gate: CrossingGate | undefined;
  /** Optional solid world; when given, the body may never enter a wall. */
  private readonly world: CollisionWorld | undefined;
  private index: number;
  private px: number;
  private pz: number;
  private headingValue: number;
  private movingValue: boolean;
  private holdingValue = false;
  /** Ticks with no progress, and the verdict that the route is blocked. */
  private stuckTicks = 0;
  private blockedValue = false;

  /**
   * `startAt` is where the body already stands. When it is off the path's first
   * node (mid-edge), it is prepended so the body walks from where it is rather
   * than snapping onto the node.
   */
  constructor(
    path: Path,
    startAt?: Point,
    gate?: CrossingGate,
    world?: CollisionWorld,
  ) {
    const first = path.nodes[0];
    if (!first) throw new Error('path has no nodes');
    const nodes: Point[] = path.nodes.map((n) => ({ x: n.x, z: n.z }));
    const kinds: (string | undefined)[] = path.nodes.map(
      (_, i) => path.steps[i]?.edge?.type,
    );
    const ids = path.nodes.map((n) => n.id);
    const offNode =
      startAt !== undefined && (startAt.x !== first.x || startAt.z !== first.z);
    if (offNode) {
      nodes.unshift({ x: startAt.x, z: startAt.z });
      kinds.unshift(undefined);
      ids.unshift('');
    }
    this.points = nodes;
    this.edgeKinds = kinds;
    this.pointIds = ids;
    this.gate = gate;
    this.world = world;
    this.px = this.points[0]!.x;
    this.pz = this.points[0]!.z;
    this.index = 1;
    const next = this.points[this.index];
    this.headingValue = next ? headingTo(this.px, this.pz, next.x, next.z) : 0;
    this.movingValue = next !== undefined;
  }

  get snapshot(): WalkerSnapshot {
    return {
      x: this.px,
      z: this.pz,
      heading: this.headingValue,
      moving: this.movingValue,
    };
  }

  get moving(): boolean {
    return this.movingValue;
  }

  /** The walk's plain-data state, for a save (step 7.6). */
  toState(): WalkerState {
    return {
      points: this.points.map((p) => ({ x: p.x, z: p.z })),
      pointIds: [...this.pointIds],
      edgeKinds: [...this.edgeKinds],
      index: this.index,
      px: this.px,
      pz: this.pz,
      heading: this.headingValue,
      moving: this.movingValue,
      holding: this.holdingValue,
    };
  }

  /** Rebuild a walk from a save, bypassing pathfinding (the route is stored). */
  static restore(
    state: WalkerState,
    gate?: CrossingGate,
    world?: CollisionWorld,
  ): Walker {
    if (state.points.length === 0) throw new Error('saved walk has no points');
    const first = state.points[0]!;
    // A one-node placeholder satisfies the constructor; the fields below then
    // overwrite every value with the saved walk.
    const walker = new Walker(
      { nodes: [{ id: state.pointIds[0] ?? '', x: first.x, z: first.z }], steps: [], cost: 0 },
      { x: state.px, z: state.pz },
      gate,
      world,
    );
    walker.points = state.points.map((p) => ({ x: p.x, z: p.z }));
    walker.pointIds = [...state.pointIds];
    walker.edgeKinds = [...state.edgeKinds];
    walker.index = state.index;
    walker.px = state.px;
    walker.pz = state.pz;
    walker.headingValue = state.heading;
    walker.movingValue = state.moving;
    walker.holdingValue = state.holding;
    return walker;
  }

  /** True while the walker is waiting at a red crossing light. */
  get holding(): boolean {
    return this.holdingValue;
  }

  /** Facing, for a spacing pass that sidesteps to the right (step F.3). */
  get heading(): number {
    return this.headingValue;
  }

  /** The segment being walked right now (for a kerb check), or null at the end. */
  get nextSegment(): { from: Point; to: Point; kind: string | undefined } | null {
    if (this.index >= this.points.length) return null;
    const to = this.points[this.index]!;
    return {
      from: { x: this.px, z: this.pz },
      to,
      kind: this.edgeKinds[this.index],
    };
  }

  /**
   * Shift the body sideways to keep personal space (step F.3 rule 1). The move
   * is resolved against the solid world, so avoiding a person never pushes the
   * body into a wall; the route itself is untouched.
   */
  nudge(dx: number, dz: number): void {
    if (dx === 0 && dz === 0) return;
    const wantX = this.px + dx;
    const wantZ = this.pz + dz;
    if (!this.world) {
      this.px = wantX;
      this.pz = wantZ;
      return;
    }
    const moved = slideMove(this.world, this.px, this.pz, wantX, wantZ);
    this.px = moved.x;
    this.pz = moved.z;
  }

  /**
   * True when a solid has stopped the body for a few ticks (step F.2 rule 4).
   * The agent then drops the target instead of walking into a wall forever.
   */
  get blocked(): boolean {
    return this.blockedValue;
  }

  /** One fixed sim tick. `speed` is the clock's speed multiplier. */
  tick(speed: number): void {
    if (!this.movingValue || speed <= 0) return;
    const budget = METRES_PER_GAME_SECOND * GAME_SECONDS_PER_TICK * speed;
    this.advanceDistance(budget);
  }

  /**
   * Advance by an explicit amount of game time (used by actions, which know
   * their own minutes rather than the clock's tick). Returns game seconds spent
   * walking, which is less than asked when the route finishes early.
   */
  advanceGameSeconds(gameSeconds: number): number {
    if (!Number.isFinite(gameSeconds) || gameSeconds < 0) {
      throw new Error(`invalid game seconds: ${gameSeconds}`);
    }
    if (!this.movingValue || gameSeconds === 0) return 0;
    const budget = METRES_PER_GAME_SECOND * gameSeconds;
    const remainingBefore = this.remainingDistance();
    this.advanceDistance(budget);
    return Math.min(gameSeconds, remainingBefore / METRES_PER_GAME_SECOND);
  }

  /** Metres left along the route from the current spot. */
  remainingDistance(): number {
    if (this.index >= this.points.length) return 0;
    let total = 0;
    let px = this.px;
    let pz = this.pz;
    for (let i = this.index; i < this.points.length; i += 1) {
      const point = this.points[i]!;
      total += Math.hypot(point.x - px, point.z - pz);
      px = point.x;
      pz = point.z;
    }
    return total;
  }

  private advanceDistance(budget: number): void {
    this.holdingValue = false;
    const startX = this.px;
    const startZ = this.pz;
    while (budget > 0 && this.index < this.points.length) {
      const target = this.points[this.index]!;
      // A zebra crossing is walked only while its light lets people across.
      if (
        this.gate &&
        this.edgeKinds[this.index] === 'crossing' &&
        !this.gate(this.pointIds[this.index - 1]!, this.pointIds[this.index]!)
      ) {
        this.holdingValue = true;
        break;
      }
      const dx = target.x - this.px;
      const dz = target.z - this.pz;
      const dist = Math.hypot(dx, dz);
      this.headingValue = headingTo(this.px, this.pz, target.x, target.z);
      if (dist <= budget) {
        // A long final step is split, so a wall in the way is never tunnelled.
        const steps = Math.max(1, Math.ceil(dist / MAX_SUBSTEP));
        const stepBudget = dist / steps;
        for (let s = 0; s < steps; s += 1) {
          if (!this.moveToward(target, stepBudget)) break;
        }
        const left = Math.hypot(target.x - this.px, target.z - this.pz);
        if (left <= 1e-6) {
          // Snap to the node so the next segment starts from an exact point.
          this.px = target.x;
          this.pz = target.z;
          budget -= dist;
          this.index += 1;
        } else {
          budget = 0; // a solid stopped the body short of the node
        }
      } else {
        this.moveToward(target, budget);
        budget = 0;
      }
    }
    this.movingValue = this.index < this.points.length;
    // Waiting at a red crossing is not being blocked by a solid.
    if (this.movingValue && this.world && !this.holdingValue) {
      const moved = Math.hypot(this.px - startX, this.pz - startZ);
      this.stuckTicks = moved < 0.001 ? this.stuckTicks + 1 : 0;
      if (this.stuckTicks >= STUCK_TICKS) this.blockedValue = true;
    }
  }

  /**
   * Move up to `budget` metres toward a point, sliding along a solid instead of
   * entering it (step F.2 rule 2). Returns false when the body could not move
   * at all. Without a collision world this is the plain straight step.
   */
  private moveToward(target: Point, budget: number): boolean {
    const dx = target.x - this.px;
    const dz = target.z - this.pz;
    const dist = Math.hypot(dx, dz);
    if (dist === 0) return true;
    const reach = Math.min(budget, dist);
    const wantX = this.px + (dx / dist) * reach;
    const wantZ = this.pz + (dz / dist) * reach;
    if (!this.world) {
      this.px = wantX;
      this.pz = wantZ;
      return true;
    }
    const moved = slideMove(this.world, this.px, this.pz, wantX, wantZ);
    const progress = Math.hypot(moved.x - this.px, moved.z - this.pz);
    this.px = moved.x;
    this.pz = moved.z;
    return progress > 1e-6;
  }
}

/**
 * Route from a current (possibly off-node) position to a graph target. The body
 * is on an edge, so it may rejoin at either end of that edge; it takes whichever
 * gives the cheapest total: (body → node) + A* cost (node → target). That stops
 * a click ahead from making it walk backwards to a node behind it. Returns null
 * when the target is unknown or unreachable from both endpoints.
 */
export function walkTo(
  graph: Graph,
  fromX: number,
  fromZ: number,
  targetId: string,
  gate?: CrossingGate,
  world?: CollisionWorld,
): Walker | null {
  if (!graph.hasNode(targetId)) return null;

  // A graph walk that starts indoors would cut through the wall to reach the
  // nearest sidewalk node. Walk out of the door first, then rejoin the graph
  // from the doorstep (step F.2 rule 3: enter and leave only by the door).
  const exit = world ? buildingExit(world, fromX, fromZ) : null;
  const startX = exit ? exit.x : fromX;
  const startZ = exit ? exit.z : fromZ;

  const candidates = graph.nearestEdgeNodes(startX, startZ) ?? [
    graph.nearest(startX, startZ),
  ];
  let best: Path | null = null;
  let bestTotal = Infinity;
  let bestNode: Point | null = null;
  for (const node of candidates) {
    if (!node) continue;
    const path = findPath(graph, node.id, targetId);
    const reach = Math.hypot(node.x - startX, node.z - startZ);
    const total = reach + (path?.cost ?? Infinity);
    if (total < bestTotal) {
      bestTotal = total;
      best = path;
      bestNode = { x: node.x, z: node.z };
    }
  }
  if (!best || !bestNode) return null;

  if (exit) {
    const prefix = prefixToDoor(world!, { x: fromX, z: fromZ }, exit);
    const nodes = [
      ...prefix.map((p, i) => ({ id: `exit_${i}`, x: p.x, z: p.z })),
      ...best.nodes.map((n) => ({ id: n.id, x: n.x, z: n.z })),
    ];
    return new Walker({ nodes, steps: [], cost: best.cost }, { x: fromX, z: fromZ }, gate, world);
  }

  const offNode = bestNode.x !== fromX || bestNode.z !== fromZ;
  return new Walker(
    best,
    offNode ? { x: fromX, z: fromZ } : undefined,
    gate,
    world,
  );
}

/** A point 1.5 m outside a building's door, on the far side from its centre. */
function doorOutside(world: CollisionWorld, door: Point, centre: Point): Point {
  const dx = door.x - centre.x;
  const dz = door.z - centre.z;
  const length = Math.hypot(dx, dz) || 1;
  return { x: door.x + (dx / length) * 1.5, z: door.z + (dz / length) * 1.5 };
}

/** The exit point when a body stands inside a building, else null. */
function buildingExit(
  world: CollisionWorld,
  x: number,
  z: number,
): { x: number; z: number; door: Point; centre: Point } | null {
  const building = buildingAt(world, x, z);
  if (!building) return null;
  const centre = {
    x: (building.minX + building.maxX) / 2,
    z: (building.minZ + building.maxZ) / 2,
  };
  const door = { x: building.door.x, z: building.door.z };
  const outside = doorOutside(world, door, centre);
  return { ...outside, door, centre };
}

/** Body → door → just outside, routed round the room's partitions. */
function prefixToDoor(
  world: CollisionWorld,
  from: Point,
  exit: { door: Point; centre: Point },
): Point[] {
  const outside = { x: exit.door.x, z: exit.door.z };
  const viaDoor = gridPath(world, from, outside);
  const last = viaDoor ?? [outside];
  // The last hop out of the door to the sidewalk, if the door itself is the
  // only clearance (a door slab in a solid wall).
  return [...last, { x: exit.door.x, z: exit.door.z }, { x: outside.x, z: outside.z }];
}

/**
 * A direct walk to a point with no graph node (a piece of furniture's approach
 * spot, a building door). With a collision world the route is built leg by leg
 * through the building doors: out of the building the body stands in, then into
 * the one the target is in. A leg that is not clear becomes a small local grid
 * search; a leg that cannot be routed either way is walked straight and, if a
 * solid stops it, the agent drops the action (step F.2 rule 4).
 */
export function walkDirect(
  from: Point,
  to: Point,
  candidates: readonly Point[],
  world?: CollisionWorld,
  gate?: CrossingGate,
  label?: string,
): Walker | null {
  if (!world) {
    const path: Path = { nodes: [{ id: label ?? '', x: to.x, z: to.z }], steps: [], cost: 0 };
    return new Walker(path, { x: from.x, z: from.z }, gate);
  }
  // Candidates arrive as a door plus doorways of both ends; keep only the doors
  // for the long legs, in the order that leaves the start building first.
  const doors = candidates.filter((p) => world.doorways.every(
    (d) => d.x !== p.x || d.z !== p.z,
  ));
  const stops = [from, ...doors, to];
  const points: Point[] = [];
  for (let i = 0; i < stops.length - 1; i += 1) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (lineClear(world, a.x, a.z, b.x, b.z)) {
      points.push(b);
      continue;
    }
    const local = gridPath(world, a, b);
    if (local) points.push(...local);
    else points.push(b); // best effort; the body slides and the agent gives up
  }
  if (points.length === 0) points.push(to);
  const nodes = points.map((p, i) => ({
    id: i === points.length - 1 ? (label ?? '') : `via_${i}`,
    ...p,
  }));
  const path: Path = { nodes, steps: [], cost: 0 };
  return new Walker(path, { x: from.x, z: from.z }, gate, world);
}

function headingTo(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(toX - fromX, toZ - fromZ);
}
