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
import type { Graph } from './graph.ts';
import { findPath } from './pathfinding.ts';
import type { Path } from './pathfinding.ts';

export const WALK_SPEED_M_PER_REAL_SECOND = 1.4;
const METRES_PER_GAME_SECOND =
  WALK_SPEED_M_PER_REAL_SECOND / GAME_SECONDS_PER_REAL_SECOND;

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
  private index: number;
  private px: number;
  private pz: number;
  private headingValue: number;
  private movingValue: boolean;
  private holdingValue = false;

  /**
   * `startAt` is where the body already stands. When it is off the path's first
   * node (mid-edge), it is prepended so the body walks from where it is rather
   * than snapping onto the node.
   */
  constructor(path: Path, startAt?: Point, gate?: CrossingGate) {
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
  static restore(state: WalkerState, gate?: CrossingGate): Walker {
    if (state.points.length === 0) throw new Error('saved walk has no points');
    const first = state.points[0]!;
    // A one-node placeholder satisfies the constructor; the fields below then
    // overwrite every value with the saved walk.
    const walker = new Walker(
      { nodes: [{ id: state.pointIds[0] ?? '', x: first.x, z: first.z }], steps: [], cost: 0 },
      { x: state.px, z: state.pz },
      gate,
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
        this.px = target.x;
        this.pz = target.z;
        budget -= dist;
        this.index += 1;
      } else {
        this.px += (dx / dist) * budget;
        this.pz += (dz / dist) * budget;
        budget = 0;
      }
    }
    this.movingValue = this.index < this.points.length;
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
): Walker | null {
  if (!graph.hasNode(targetId)) return null;

  const candidates = graph.nearestEdgeNodes(fromX, fromZ) ?? [
    graph.nearest(fromX, fromZ),
  ];
  let best: Path | null = null;
  let bestTotal = Infinity;
  let bestNode: Point | null = null;
  for (const node of candidates) {
    if (!node) continue;
    const path = findPath(graph, node.id, targetId);
    const reach = Math.hypot(node.x - fromX, node.z - fromZ);
    const total = reach + (path?.cost ?? Infinity);
    if (total < bestTotal) {
      bestTotal = total;
      best = path;
      bestNode = { x: node.x, z: node.z };
    }
  }
  if (!best || !bestNode) return null;
  const offNode = bestNode.x !== fromX || bestNode.z !== fromZ;
  return new Walker(
    best,
    offNode ? { x: fromX, z: fromZ } : undefined,
    gate,
  );
}

function headingTo(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(toX - fromX, toZ - fromZ);
}
