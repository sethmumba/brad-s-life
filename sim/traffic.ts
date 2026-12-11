// Rule-based traffic (instruction.md step 5.2, tier 3 in world.md §6: no LLM).
// Ten cars drive the lane graph on a seeded random route, keeping a gap to the
// car ahead and taking a junction one at a time. Plain deterministic code so it
// runs in the sim worker, headless, and in tests. No Three.js, no DOM.

import type { LaneEdge, LaneGraph, LaneJunction } from './lanes.ts';
import { createRng, pickIndex } from './rng.ts';
import type { Rng } from './rng.ts';
import { signalAtApproach } from './signals.ts';

export const CAR_COUNT = 10;
export const CAR_LENGTH = 4;
/** Metres between bumpers when queued. */
export const CAR_MIN_GAP = 3;
/** m/s² in real seconds; game time scales like every other speed. */
export const CAR_ACCEL = 6;
export const CAR_DECEL = 10;
/** Gap at which a car already runs at its lane's speed limit. */
export const CAR_LOOKAHEAD = 22;
/** Game seconds per signal/physics slice: 0.05 real s at 1× keeps it stable. */
const SIGNAL_STEP_GAME_SECONDS = 0.05 * 60;

export interface CarSnapshot {
  id: number;
  x: number;
  z: number;
  heading: number;
  /** Metres per real second at 1×, for the HUD/debug. */
  speed: number;
  /** The lane edge the car is on, and metres along it (for checks). */
  from: string;
  to: string;
  t: number;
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

/** True when two lane edges follow the same straight line (a split lane). */
function sameDirection(a: LaneEdge, b: LaneEdge, graph: LaneGraph): boolean {
  const a0 = graph.getNode(a.from);
  const a1 = graph.getNode(a.to);
  const b0 = graph.getNode(b.from);
  const b1 = graph.getNode(b.to);
  const ax = a1.x - a0.x;
  const az = a1.z - a0.z;
  const bx = b1.x - b0.x;
  const bz = b1.z - b0.z;
  const cross = ax * bz - az * bx;
  const dot = ax * bx + az * bz;
  // Collinear and the same way: cross ≈ 0 and dot > 0 (a U-turn has dot < 0).
  return Math.abs(cross) < 1e-6 && dot > 0;
}

export class Traffic {
  private readonly graph: LaneGraph;
  private readonly junctionOfTurn: Map<string, string>;
  private readonly junctionById: Map<string, LaneJunction>;
  private readonly rng: Rng;
  private readonly cars: Car[] = [];
  /** Seconds of game time since midnight; signals are a function of this. */
  private secondsOfDay = 7 * 3600;
  /** Self-check counters: junction entries made on green, and (must stay 0) on red. */
  private greenEntries = 0;
  private redEntries = 0;

  constructor(
    graph: LaneGraph,
    junctions: readonly LaneJunction[],
    seed = 1,
    count = CAR_COUNT,
    startSecondsOfDay = 7 * 3600,
  ) {
    this.graph = graph;
    this.junctionOfTurn = turnOwners(graph, junctions);
    this.junctionById = new Map(junctions.map((j) => [j.id, j]));
    this.rng = createRng(seed);
    this.secondsOfDay = startSecondsOfDay % 86400;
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

  /** Advance `gameSeconds` of game time. Deterministic for a given seed.
   * `secondsOfDay` (the sim clock) pins the signal phase to the real game time,
   * so the lights drawn in the client are the ones the cars obeyed. */
  tick(gameSeconds: number, secondsOfDay?: number): void {
    if (!Number.isFinite(gameSeconds) || gameSeconds < 0) {
      throw new Error(`invalid traffic seconds: ${gameSeconds}`);
    }
    if (secondsOfDay !== undefined) {
      if (!Number.isFinite(secondsOfDay)) {
        throw new Error(`invalid seconds of day: ${secondsOfDay}`);
      }
      this.secondsOfDay = ((secondsOfDay % 86400) + 86400) % 86400;
    }
    // A headless tick can cover many game seconds (200 at 20×); stepping the
    // real-time physics in small slices keeps car-following stable.
    let remaining = gameSeconds;
    while (remaining > 0) {
      const slice = Math.min(remaining, SIGNAL_STEP_GAME_SECONDS);
      this.secondsOfDay = (this.secondsOfDay + slice) % 86400;
      this.step(slice / 60, this.secondsOfDay);
      remaining -= slice;
    }
  }

  /** Game time of day the signals are showing (for the HUD/debug). */
  get clockSeconds(): number {
    return this.secondsOfDay;
  }

  /** Times a car entered a junction while its light was green (self-check). */
  get greenLightEntries(): number {
    return this.greenEntries;
  }

  /** Times a car entered a junction while its light was red (must stay 0). */
  get redLightEntries(): number {
    return this.redEntries;
  }

  private step(realSeconds: number, secondsOfDay: number): void {
    // Occupied junctions: a car on any of a junction's turn edges is inside it.
    // The set is updated as cars cross, so only one car enters a junction per
    // step and two cars never meet in the middle.
    const busy = new Set<string>();
    for (const car of this.cars) {
      const junction = this.junctionOfTurn.get(edgeKey(car.edge));
      if (junction !== undefined) busy.add(junction);
    }

    // Nearest car ahead, by bumper gap. A car on our own edge counts by its
    // position; one on the lane we are about to join counts across the edge
    // end, so a lane split at a driveway still queues properly.
    const gapAhead = new Map<number, number>();
    // Hard bumper stop only applies to a car on the same edge.
    const aheadSameEdge = new Map<number, number>();
    for (const car of this.cars) {
      let gap = Infinity;
      let sameEdge = Infinity;
      for (const other of this.cars) {
        if (other === car) continue;
        if (other.edge === car.edge) {
          if (other.t > car.t) {
            sameEdge = Math.min(sameEdge, other.t);
            gap = Math.min(gap, other.t - car.t);
          }
          continue;
        }
        if (other.edge === car.next && sameDirection(car.edge, other.edge, this.graph)) {
          gap = Math.min(gap, car.edge.length - car.t + other.t);
        }
      }
      gapAhead.set(car.id, gap);
      aheadSameEdge.set(car.id, sameEdge);
    }

    for (const car of this.cars) {
      const limit = car.edge.speed;
      const clearance = (gapAhead.get(car.id) ?? Infinity) - CAR_LENGTH;
      // Bumper-to-bumper style: the target speed falls with the gap ahead.
      const followFactor = Math.max(
        0,
        Math.min(1, clearance / (CAR_MIN_GAP + CAR_LOOKAHEAD)),
      );
      let target = limit * followFactor;

      // A junction is a one-car resource; a car also obeys its red light and
      // holds at the stop line when the signal is red for its axis.
      const nextJunctionId = this.junctionOfTurn.get(edgeKey(car.next));
      const junction = nextJunctionId
        ? this.junctionById.get(nextJunctionId)
        : undefined;
      const toEnd = car.edge.length - car.t;
      const red =
        junction !== undefined &&
        signalAtApproach(junction, car.edge.to, secondsOfDay) === 'red';
      const blocked = nextJunctionId !== undefined && busy.has(nextJunctionId);
      if (red || blocked) {
        // Brake for the stop line: the fastest speed from which the car can
        // still stop before it (v = sqrt(2 a d)), so it never overshoots.
        target = Math.min(target, Math.sqrt(2 * CAR_DECEL * Math.max(0, toEnd - 0.3)));
      }

      const delta = target - car.speed;
      const maxUp = CAR_ACCEL * realSeconds;
      const maxDown = CAR_DECEL * realSeconds;
      car.speed += Math.max(-maxDown, Math.min(maxUp, delta));
      if (car.speed < 0) car.speed = 0;
      if (car.speed > limit) car.speed = limit;

      car.t += car.speed * realSeconds;

      // Hard stop before the bumper ahead on the same edge: the smooth target
      // can still creep into a queue at low speed.
      const aheadT = aheadSameEdge.get(car.id) ?? Infinity;
      let maxT = aheadT - CAR_LENGTH - 0.2;
      // Hard stop at a red too: a car must never cross its stop line on red.
      if (red) maxT = Math.min(maxT, car.edge.length - 0.05);
      if (car.t > maxT) {
        car.t = Math.max(0, maxT);
        car.speed = 0;
      }

      // Cross onto the next edge, carrying any overshoot into it. A turn edge
      // into a busy junction, or one behind a red, is held at the stop line.
      let guard = 0;
      while (car.t >= car.edge.length && guard < 3) {
        guard += 1;
        const next = car.next;
        if (!next) break; // unreachable: every node has an exit
        const nextJunctionId = this.junctionOfTurn.get(edgeKey(next));
        const nextJunction = nextJunctionId
          ? this.junctionById.get(nextJunctionId)
          : undefined;
        const nextRed =
          nextJunction !== undefined &&
          nextJunctionId !== undefined &&
          signalAtApproach(nextJunction, car.edge.to, secondsOfDay) === 'red';
        if (
          (nextJunctionId !== undefined && busy.has(nextJunctionId)) ||
          nextRed
        ) {
          car.t = car.edge.length - 0.01;
          car.speed = 0;
          break;
        }
        const overshoot = Math.min(car.t - car.edge.length, car.edge.length);
        // Record the light state at the moment the car crosses the stop line.
        if (nextJunction !== undefined) {
          if (nextRed) this.redEntries += 1;
          else this.greenEntries += 1;
        }
        car.edge = next;
        car.next = this.chooseNext(next);
        car.t = Math.min(overshoot, car.edge.length);
        if (nextJunctionId !== undefined) busy.add(nextJunctionId);
        if (car.speed > car.edge.speed) car.speed = car.edge.speed;
        // A lane split can leave a car just ahead on the new edge; never let the
        // crossing land on top of it.
        for (const other of this.cars) {
          if (other === car || other.edge !== car.edge) continue;
          if (other.t <= car.t) continue;
          const limit = other.t - CAR_LENGTH - 0.2;
          if (car.t > limit) {
            car.t = Math.max(0, limit);
            car.speed = 0;
          }
        }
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
        from: car.edge.from,
        to: car.edge.to,
        t: car.t,
      };
    });
  }

  /** Next edge: a random exit of the current edge's end, avoiding a U-turn and
   * a private driveway (that is the player's car's business) unless nothing else
   * is left. Every node has at least one exit. */
  private chooseNext(edge: LaneEdge): LaneEdge {
    const options = this.graph
      .outgoing(edge.to)
      .filter((e) => e.kind !== 'uturn' && e.kind !== 'driveway');
    const pool = options.length > 0 ? options : this.graph.outgoing(edge.to);
    return pool[pickIndex(this.rng, pool.length)]!;
  }
}
