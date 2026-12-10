// Rule-based traffic (instruction.md step 5.2, tier 3 in world.md §6: no LLM).
// Ten cars drive the lane graph on a seeded random route, keeping a gap to the
// car ahead and taking a junction one at a time. Plain deterministic code so it
// runs in the sim worker, headless, and in tests. No Three.js, no DOM.

import type { LaneEdge, LaneGraph, LaneJunction } from './lanes.ts';
import { createRng, pickIndex } from './rng.ts';
import type { Rng } from './rng.ts';

export const CAR_COUNT = 10;
export const CAR_LENGTH = 4;
/** Metres between bumpers when queued. */
export const CAR_MIN_GAP = 3;
/** m/s² in real seconds; game time scales like every other speed. */
export const CAR_ACCEL = 6;
export const CAR_DECEL = 10;
/** Gap at which a car already runs at its lane's speed limit. */
export const CAR_LOOKAHEAD = 22;
/** Largest slice of real time one physics step covers, so a 20× tick stays stable. */
const MAX_STEP_REAL_SECONDS = 0.05;

export interface CarSnapshot {
  id: number;
  x: number;
  z: number;
  heading: number;
  /** Metres per real second at 1×, for the HUD/debug. */
  speed: number;
}

interface Car {
  id: number;
  edge: LaneEdge;
  /** Metres along `edge` from its start (centre of the car). */
  t: number;
  /** Metres per real second at 1×. */
  speed: number;
  /** The edge after this one, chosen on arrival so gating can see it. */
  next: LaneEdge;
}

/** Junction id per turn-edge key, so a car can ask "may I enter?". */
function turnOwners(
  graph: LaneGraph,
  junctions: readonly LaneJunction[],
): Map<string, string> {
  const owners = new Map<string, string>();
  for (const junction of junctions) {
    for (const approachId of Object.keys(junction.approaches)) {
      for (const edge of graph.outgoing(approachId)) {
        if (edge.kind === 'turn') owners.set(`${edge.from}>${edge.to}`, junction.id);
      }
    }
  }
  return owners;
}

function edgeKey(edge: LaneEdge): string {
  return `${edge.from}>${edge.to}`;
}

export class Traffic {
  private readonly graph: LaneGraph;
  private readonly junctionOfTurn: Map<string, string>;
  private readonly rng: Rng;
  private readonly cars: Car[] = [];

  constructor(
    graph: LaneGraph,
    junctions: readonly LaneJunction[],
    seed = 1,
    count = CAR_COUNT,
  ) {
    this.graph = graph;
    this.junctionOfTurn = turnOwners(graph, junctions);
    this.rng = createRng(seed);
    // Spread the cars along the through lanes, evenly, so no two start on top
    // of each other. Lane edges come from the network's fixed table order.
    const lanes = graph.edges().filter((e) => e.kind === 'lane');
    if (lanes.length === 0) throw new Error('lane network has no lanes');
    for (let i = 0; i < count; i += 1) {
      const edge = lanes[i % lanes.length]!;
      const t = (Math.floor(i / lanes.length) + 0.5) * (edge.length / 2);
      this.cars.push({
        id: i,
        edge,
        t: Math.min(t, edge.length - 0.5),
        speed: edge.speed * 0.5,
        next: this.chooseNext(edge),
      });
    }
  }

  /** Advance `gameSeconds` of game time. Deterministic for a given seed. */
  tick(gameSeconds: number): void {
    if (!Number.isFinite(gameSeconds) || gameSeconds < 0) {
      throw new Error(`invalid traffic seconds: ${gameSeconds}`);
    }
    // A headless tick can cover many game seconds (200 at 20×); stepping the
    // real-time physics in small slices keeps car-following stable.
    let remaining = gameSeconds / 60;
    while (remaining > 0) {
      const step = Math.min(remaining, MAX_STEP_REAL_SECONDS);
      this.step(step);
      remaining -= step;
    }
  }

  private step(realSeconds: number): void {
    // Occupied junctions: a car on any of a junction's turn edges is inside it.
    // The set is updated as cars cross, so only one car enters a junction per
    // step and two cars never meet in the middle.
    const busy = new Set<string>();
    for (const car of this.cars) {
      const junction = this.junctionOfTurn.get(edgeKey(car.edge));
      if (junction !== undefined) busy.add(junction);
    }

    // Nearest car ahead on the same edge (higher t), for the follow rule.
    const ahead = new Map<number, number>();
    for (const car of this.cars) {
      let best = Infinity;
      for (const other of this.cars) {
        if (other === car || other.edge !== car.edge || other.t <= car.t) continue;
        best = Math.min(best, other.t);
      }
      ahead.set(car.id, best);
    }

    for (const car of this.cars) {
      const limit = car.edge.speed;
      const clearance = (ahead.get(car.id) ?? Infinity) - car.t - CAR_LENGTH;
      // Bumper-to-bumper style: the target speed falls with the gap ahead.
      const followFactor = Math.max(
        0,
        Math.min(1, clearance / (CAR_MIN_GAP + CAR_LOOKAHEAD)),
      );
      let target = limit * followFactor;

      // A junction is a one-car resource until the lights exist (step 5.3).
      const nextJunction = this.junctionOfTurn.get(edgeKey(car.next));
      const toEnd = car.edge.length - car.t;
      if (nextJunction !== undefined && busy.has(nextJunction)) {
        // Brake to a stop at the stop line; the hold below makes it exact.
        target = Math.min(target, Math.max(0, toEnd));
      }

      const delta = target - car.speed;
      const maxUp = CAR_ACCEL * realSeconds;
      const maxDown = CAR_DECEL * realSeconds;
      car.speed += Math.max(-maxDown, Math.min(maxUp, delta));
      if (car.speed < 0) car.speed = 0;
      if (car.speed > limit) car.speed = limit;

      car.t += car.speed * realSeconds;

      // Hard stop before the bumper ahead: the smooth target can still creep
      // into a queue at low speed.
      const aheadT = ahead.get(car.id) ?? Infinity;
      const maxT = aheadT - CAR_LENGTH - 0.2;
      if (car.t > maxT) {
        car.t = Math.max(0, maxT);
        car.speed = 0;
      }

      // Cross onto the next edge, carrying any overshoot into it. A turn edge
      // into a busy junction is held at the stop line.
      let guard = 0;
      while (car.t >= car.edge.length && guard < 3) {
        guard += 1;
        const next = car.next;
        if (!next) break; // unreachable: every node has an exit
        const nextJunctionId = this.junctionOfTurn.get(edgeKey(next));
        if (nextJunctionId !== undefined && busy.has(nextJunctionId)) {
          car.t = car.edge.length - 0.01;
          car.speed = 0;
          break;
        }
        const overshoot = Math.min(car.t - car.edge.length, car.edge.length);
        car.edge = next;
        car.next = this.chooseNext(next);
        car.t = Math.min(overshoot, car.edge.length);
        if (nextJunctionId !== undefined) busy.add(nextJunctionId);
        if (car.speed > car.edge.speed) car.speed = car.edge.speed;
      }
    }
  }

  /** Where every car is now, in creation order (stable for interpolation). */
  snapshots(): CarSnapshot[] {
    return this.cars.map((car) => {
      const a = this.graph.getNode(car.edge.from);
      const b = this.graph.getNode(car.edge.to);
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const length = car.edge.length || 1;
      return {
        id: car.id,
        x: a.x + (dx * car.t) / length,
        z: a.z + (dz * car.t) / length,
        heading: Math.atan2(dx, dz),
        speed: car.speed,
      };
    });
  }

  /** Next edge: a random exit of the current edge's end, avoiding a U-turn
   * unless it is the only option (every node has at least one exit). */
  private chooseNext(edge: LaneEdge): LaneEdge {
    const options = this.graph
      .outgoing(edge.to)
      .filter((e) => e.kind !== 'uturn');
    const pool = options.length > 0 ? options : this.graph.outgoing(edge.to);
    return pool[pickIndex(this.rng, pool.length)]!;
  }
}
