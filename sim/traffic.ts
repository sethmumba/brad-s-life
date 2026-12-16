// Rule-based traffic (instruction.md step 5.2, tier 3 in world.md §6: no LLM).
// Cars drive the lane graph on a seeded random route, keeping a gap to the car
// ahead and obeying the lights. Plain deterministic code so it runs in the sim
// worker, headless, and in tests. No Three.js, no DOM.
//
// Step 9.3: the fleet grows to 80 with the time of day. A pool of MAX_CARS is
// built once; `setDensity` turns the tail of that pool on and off, so the
// morning commute queues at the junctions and 14:00 runs clear.

import type { ClockState } from './clock.ts';
import type { LaneEdge, LaneGraph, LaneJunction } from './lanes.ts';
import { createRng, pickIndex } from './rng.ts';
import type { Rng } from './rng.ts';
import { signalAtApproach } from './signals.ts';

/** Cars the pool can hold. Never all on the road at once. */
export const MAX_CARS = 80;
/** Smallest fleet: late night and the quiet weekend morning. */
export const MIN_CARS = 40;
/** Fleet with no clock argument (tests, headless callers that never set one). */
export const CAR_COUNT = 10;
export const CAR_LENGTH = 4;
/** Metres between bumpers when queued. */
export const CAR_MIN_GAP = 3;
/** m/s² in real seconds; game time scales like every other speed. */
export const CAR_ACCEL = 6;
/** Braking, m/s²: gentle enough that a car always stops short of a person. */
export const CAR_DECEL = 4.5;
/** Gap at which a car already runs at its lane's speed limit. */
export const CAR_LOOKAHEAD = 22;
/** A pedestrian this far from a car's path makes it yield (step F.3 rule 5). */
export const PEDESTRIAN_YIELD_METRES = 1.5;
/** How far ahead a car looks for a pedestrian in its path. */
export const PEDESTRIAN_LOOKAHEAD = 14;
/** Game seconds per signal/physics slice: 0.05 real s at 1× keeps it stable. */
const SIGNAL_STEP_GAME_SECONDS = 0.05 * 60;

/** Fleet size for this hour: rush hour is the busy picture, 14:00 is calm. */
export function trafficTargetCount(clock: ClockState): number {
  const t = clock.hour + clock.minute / 60;
  const weekend = clock.weekday >= 5;
  const rush = (t >= 7 && t < 9.5) || (t >= 16 && t < 18.5);
  if (!weekend && rush) return MAX_CARS - 2;
  if (t < 6 || t >= 22) return MIN_CARS;
  if (weekend) return t < 9 || t >= 20 ? MIN_CARS + 4 : MIN_CARS + 10;
  if (t >= 9.5 && t < 15.5) return MIN_CARS + 6;
  return MIN_CARS + 14;
}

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

/** A body a car must not run over (step F.3 rule 5). */
export interface PedestrianPoint {
  x: number;
  z: number;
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
  /** The lane just past a turn edge, fixed with `next` so a car only commits to
   * a junction when it knows the lane beyond has room. Null when `next` is a
   * lane already. */
  after: LaneEdge | null;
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

/** True when two junction turn paths cross or merge, so the cars would collide
 * inside the box. Straight-through traffic on a green can then flow past a
 * waiting left-turner instead of one car holding the whole junction. */
export function turnPathsConflict(a: LaneEdge, b: LaneEdge, graph: LaneGraph): boolean {
  if (a.from === b.from) return false; // same approach: they queue on the lane
  const a0 = graph.getNode(a.from);
  const a1 = graph.getNode(a.to);
  const b0 = graph.getNode(b.from);
  const b1 = graph.getNode(b.to);
  // A shared endpoint (merging onto the same exit) means the paths cross.
  if (a1.x === b1.x && a1.z === b1.z) return true;
  // Otherwise test the segments for a proper crossing.
  const d1x = a1.x - a0.x;
  const d1z = a1.z - a0.z;
  const d2x = b1.x - b0.x;
  const d2z = b1.z - b0.z;
  const denom = d1x * d2z - d1z * d2x;
  if (Math.abs(denom) < 1e-9) return false; // parallel or collinear
  const t = ((b0.x - a0.x) * d2z - (b0.z - a0.z) * d2x) / denom;
  const u = ((b0.x - a0.x) * d1z - (b0.z - a0.z) * d1x) / denom;
  return t > -1e-6 && t < 1 + 1e-6 && u > -1e-6 && u < 1 + 1e-6;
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
  /** Through lanes, for placing cars that join the fleet later. */
  private readonly lanes: LaneEdge[];
  /** The whole pool, MAX_CARS long; only the first `active` are on the road. */
  private readonly cars: Car[] = [];
  /** The cars actually driving; a sub-slice of the pool, kept in sync so the
   * render loop and the physics never allocate. */
  private readonly onRoad: Car[] = [];
  /** How many of the pool are driving now (step 9.3 density). */
  private active: number;
  /** Fleet size the clock asks for; `active` climbs to it one car at a time. */
  private wanted: number;
  /** Seconds of game time since midnight; signals are a function of this. */
  private secondsOfDay = 7 * 3600;
  /** Self-check counters: junction entries made on green, and (must stay 0) on red. */
  private greenEntries = 0;
  private redEntries = 0;
  /** Bodies the cars yield to this tick (step F.3 rule 5). */
  private pedestrians: readonly PedestrianPoint[] = [];
  /** Alex's car while it is on the road, so traffic queues behind it (F.4). */
  private playerCar: { from: string; to: string; t: number } | null = null;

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
    this.active = Math.max(1, Math.min(count, MAX_CARS));
    this.wanted = this.active;
    // Spread the pool along the through lanes, evenly, so no two start on top
    // of each other. Lane edges come from the network's fixed table order.
    const lanes = graph.edges().filter((e) => e.kind === 'lane');
    if (lanes.length === 0) throw new Error('lane network has no lanes');
    this.lanes = lanes;
    // How many pool cars each lane holds without touching: its length over a car
    // and a gap. The network sums to well over MAX_CARS (86 for 80), so the pool
    // always fits and no two cars share a slot at spawn.
    const capacity = lanes.map((e) =>
      Math.max(1, Math.floor(e.length / (CAR_LENGTH + CAR_MIN_GAP))),
    );
    const total = capacity.reduce((sum, c) => sum + c, 0);
    if (total < MAX_CARS) {
      throw new Error(`lane network too short for ${MAX_CARS} cars`);
    }
    // Fill lanes in turn, one slot per pass: even spread, never two on a metre.
    for (let i = 0; i < MAX_CARS; i += 1) {
      let lane = 0;
      let slot = i;
      while (slot >= capacity[lane]!) {
        slot -= capacity[lane]!;
        lane = (lane + 1) % lanes.length;
      }
      const edge = lanes[lane]!;
      const step = edge.length / capacity[lane]!;
      const t = Math.min((slot + 0.5) * step, edge.length - 0.5);
      this.cars.push({
        id: i,
        edge,
        t,
        speed: edge.speed * 0.5,
        ...this.resolveNext(edge),
      });
    }
    this.syncOnRoad();
  }

  /** Turn the fleet up or down for the hour. Growth is deferred to the next
   * step and only takes a car whose spread slot is clear, so a new car never
   * appears inside one already driving. Shrinking is immediate. */
  setDensity(count: number): void {
    const want = Math.max(1, Math.min(Math.round(count), MAX_CARS));
    this.wanted = want;
    if (want >= this.active) return;
    this.active = want;
    this.syncOnRoad();
  }

  /** Try to put one more car on the road at a clear spot. The pool car is
   * teleported to a random point on a random lane with room, so a growing fleet
   * never pops into view on top of a driving car and never waits for a fixed
   * spread slot to free up. */
  private grow(): void {
    if (this.active >= this.wanted) return;
    const car = this.cars[this.active];
    if (!car) {
      this.wanted = this.active;
      return;
    }
    const need = CAR_LENGTH + CAR_MIN_GAP;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const edge = this.lanes[pickIndex(this.rng, this.lanes.length)]!;
      const t = need + this.rng() * Math.max(1, edge.length - 2 * need);
      let clear = true;
      for (let i = 0; i < this.active; i += 1) {
        const other = this.cars[i]!;
        if (other.edge !== edge) continue;
        if (Math.abs(other.t - t) < need) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      car.edge = edge;
      car.t = t;
      car.speed = 0;
      const resolved = this.resolveNext(edge);
      car.next = resolved.next;
      car.after = resolved.after;
      this.active += 1;
      this.syncOnRoad();
      return;
    }
  }

  /** How many cars are on the road now. */
  get carCount(): number {
    return this.active;
  }

  /** Advance `gameSeconds` of game time. Deterministic for a given seed.
   * `secondsOfDay` (the sim clock) pins the signal phase to the real game time,
   * so the lights drawn in the client are the ones the cars obeyed.
   * `pedestrians` are the bodies cars must yield to (step F.3 rule 5).
   * `playerLane` is where Alex's own car sits on the lane graph while it is on
   * the road (step F.4): traffic queues behind it instead of driving through
   * it, which would pin both. */
  tick(
    gameSeconds: number,
    secondsOfDay?: number,
    pedestrians: readonly PedestrianPoint[] = [],
    playerLane: { from: string; to: string; t: number } | null = null,
  ): void {
    if (!Number.isFinite(gameSeconds) || gameSeconds < 0) {
      throw new Error(`invalid traffic seconds: ${gameSeconds}`);
    }
    if (secondsOfDay !== undefined) {
      if (!Number.isFinite(secondsOfDay)) {
        throw new Error(`invalid seconds of day: ${secondsOfDay}`);
      }
      this.secondsOfDay = ((secondsOfDay % 86400) + 86400) % 86400;
    }
    this.pedestrians = pedestrians;
    this.playerCar = playerLane;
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
    this.grow();
    // Turns currently being driven through each junction. Only a turn whose path
    // crosses a car already in the box is blocked, so a queue on a green can
    // discharge instead of one turn holding the junction for a whole phase.
    const inBox = new Map<string, LaneEdge[]>();
    for (const car of this.driving()) {
      const junction = this.junctionOfTurn.get(edgeKey(car.edge));
      if (junction === undefined) continue;
      const turns = inBox.get(junction);
      if (turns) turns.push(car.edge);
      else inBox.set(junction, [car.edge]);
    }
    // Alex's own car occupies the box too while it is on a turn edge (step
    // F.5): a traffic car whose turn crosses it must hold, or the two overlap
    // inside the junction. The player car is not in `driving()`, so add it here.
    const player = this.playerCar;
    if (player) {
      const playerJunction = this.junctionOfTurn.get(`${player.from}>${player.to}`);
      if (playerJunction !== undefined) {
        const playerEdge = this.graph
          .outgoing(player.from)
          .find((edge) => edge.to === player.to);
        if (playerEdge) {
          const turns = inBox.get(playerJunction);
          if (turns) turns.push(playerEdge);
          else inBox.set(playerJunction, [playerEdge]);
        }
      }
    }
    const boxBlocked = (turn: LaneEdge): boolean => {
      const junction = this.junctionOfTurn.get(edgeKey(turn));
      if (junction === undefined) return false;
      for (const other of inBox.get(junction) ?? []) {
        if (other === turn) continue;
        if (turnPathsConflict(other, turn, this.graph)) return true;
      }
      return false;
    };

    // Nearest car ahead, by bumper gap. A car on our own edge counts by its
    // position; one on the lane we are about to join counts across the edge
    // end, so a lane split at a driveway still queues properly.
    //
    // Step 12.5: this was an O(n²) pair-wise scan and was most of the sim tick.
    // Bucket the cars by edge, sort each bucket by position, and read the
    // nearest car ahead from the neighbour entry. Verified identical to the
    // scan (scripts check + tests): same fields, same numbers, same behaviour.
    // The entry checks stay live on `driving`, because a car can join a lane
    // mid-step and must block the next one.
    const gapAhead = new Map<number, number>();
    // Hard bumper stop only applies to a car on the same edge.
    const aheadSameEdge = new Map<number, number>();
    const driving = this.driving();
    const byEdge = new Map<LaneEdge, Car[]>();
    for (const car of driving) {
      const list = byEdge.get(car.edge);
      if (list) list.push(car);
      else byEdge.set(car.edge, [car]);
    }
    for (const list of byEdge.values()) list.sort((a, b) => a.t - b.t);
    for (const [edge, list] of byEdge) {
      for (let i = 0; i < list.length; i += 1) {
        const car = list[i]!;
        const sameEdge = i + 1 < list.length ? list[i + 1]!.t : Infinity;
        let gap = sameEdge === Infinity ? Infinity : sameEdge - car.t;
        // Alex's own car on this lane is a vehicle too (step F.4): queue behind
        // it instead of driving through it, which would pin both cars.
        const playerT = this.playerTOn(car.edge);
        if (playerT !== null && playerT > car.t) {
          gap = Math.min(gap, playerT - car.t);
        }
        // Joining lane: its first car is the nearest, since every car on that
        // lane is across our own edge end.
        if (sameDirection(car.edge, car.next, this.graph)) {
          const joining = byEdge.get(car.next)?.[0];
          if (joining) gap = Math.min(gap, edge.length - car.t + joining.t);
          const playerNext = this.playerTOn(car.next);
          if (playerNext !== null) {
            gap = Math.min(gap, edge.length - car.t + playerNext);
          }
        }
        gapAhead.set(car.id, gap);
        aheadSameEdge.set(car.id, Math.min(sameEdge, playerT !== null && playerT > car.t ? playerT : Infinity));
      }
    }

    for (const car of driving) {
      const limit = car.edge.speed;
      const clearance = (gapAhead.get(car.id) ?? Infinity) - CAR_LENGTH;
      // Bumper-to-bumper style: the target speed falls with the gap ahead.
      const followFactor = Math.max(
        0,
        Math.min(1, clearance / (CAR_MIN_GAP + CAR_LOOKAHEAD)),
      );
      let target = limit * followFactor;

      // A junction is a one-car resource; a car also obeys its red light and
      // holds at the stop line when the signal is red for its axis. Denser
      // traffic also means queues: never enter an edge whose entry still holds
      // a car, or the queue backs up into a junction and gridlocks the map.
      const nextJunctionId = this.junctionOfTurn.get(edgeKey(car.next));
      const junction = nextJunctionId ? this.junctionById.get(nextJunctionId) : undefined;
      const toEnd = car.edge.length - car.t;
      const red =
        junction !== undefined &&
        signalAtApproach(junction, car.edge.to, secondsOfDay) === 'red';
      // A body ahead in the lane makes the car brake to a stop short of it
      // (step F.3 rule 5). Half the car's length plus a 1.5 m ring, so a
      // pedestrian is never inside the bumper.
      const pedAhead = this.pedestrianAhead(car);
      if (pedAhead !== null) {
        target = Math.min(target, Math.sqrt(2 * CAR_DECEL * Math.max(0, pedAhead)));
      }
      // A car on a turn edge is already committed: never stop it in the box.
      const insideBox = car.edge.kind === 'turn' || car.edge.kind === 'uturn';
      const blocked = !insideBox && car.next.kind === 'turn' && boxBlocked(car.next);
      const held = red || blocked || !this.freeToEnter(car);
      if (held) {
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
      // Hard stop at a red, or when the edge ahead has no room: a car must never
      // cross its stop line into a queue that would block the junction box.
      if (red || !this.freeToEnter(car)) {
        maxT = Math.min(maxT, car.edge.length - 0.05);
      }
      // Never roll past a pedestrian's clearance ring either. Stopping is a clamp,
      // never a backwards jump, so a body that appears close cannot reverse a car.
      if (pedAhead !== null && pedAhead < 0.2) {
        maxT = Math.min(maxT, car.t);
        car.speed = 0;
      }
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
          (next.kind === 'turn' && boxBlocked(next)) ||
          nextRed ||
          !this.freeToEnter(car)
        ) {
          car.t = car.edge.length - 0.01;
          car.speed = 0;
          break;
        }
        const overshoot = Math.min(car.t - car.edge.length, car.edge.length);
        // Two cars can cross in one step and each think the lane was free. If
        // the landing spot is already taken, hold at the stop line instead of
        // clamping forward on top of the other car.
        const landing = Math.min(overshoot, next.length);
        // Two cars can cross in one step and each think the lane was free. If
        // the landing spot is already taken, hold at the stop line instead of
        // clamping forward on top of the other car. A car already inside the
        // junction box is committed and must clear it, so it only needs the
        // physical car length (not the comfort gap), or it would sit in the box
        // for ever and gridlock the map.
        const insideTurn = car.edge.kind === 'turn' || car.edge.kind === 'uturn';
        const landingNeed = insideTurn
          ? CAR_LENGTH + 0.5
          : Math.min(CAR_LENGTH + CAR_MIN_GAP, next.length * 0.5);
        let taken = false;
        for (const other of driving) {
          if (other === car || other.edge !== next) continue;
          if (Math.abs(other.t - landing) < landingNeed) {
            taken = true;
            break;
          }
        }
        if (taken) {
          car.t = car.edge.length - 0.01;
          car.speed = 0;
          break;
        }
        // Record the light state at the moment the car crosses the stop line.
        if (nextJunction !== undefined) {
          if (nextRed) this.redEntries += 1;
          else this.greenEntries += 1;
        }
        car.edge = next;
        const resolved = this.resolveNext(next);
        car.next = resolved.next;
        car.after = resolved.after;
        car.t = Math.min(overshoot, car.edge.length);
        if (car.speed > car.edge.speed) car.speed = car.edge.speed;
        // A lane split can leave a car just ahead on the new edge; never let the
        // crossing land on top of it.
        for (const other of driving) {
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

  /**
   * Metres from the car's centre to the nearest pedestrian in its path, minus
   * the car's half length and the pedestrian ring; null when the road ahead is
   * clear. A body standing on the lane line inside the lookahead counts.
   */
  private pedestrianAhead(car: Car): number | null {
    if (this.pedestrians.length === 0) return null;
    const a = this.graph.getNode(car.edge.from);
    const b = this.graph.getNode(car.edge.to);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = car.edge.length || 1;
    const ux = dx / length;
    const uz = dz / length;
    let nearest: number | null = null;
    for (const ped of this.pedestrians) {
      const px = ped.x - a.x;
      const pz = ped.z - a.z;
      const along = px * ux + pz * uz;
      if (along <= car.t - CAR_LENGTH) continue; // already behind the car
      if (along > car.t + PEDESTRIAN_LOOKAHEAD) continue; // too far to matter
      const lateral = Math.abs(px * uz - pz * ux);
      if (lateral > PEDESTRIAN_YIELD_METRES) continue; // off the lane
      const gap = along - car.t - CAR_LENGTH * 0.5 - PEDESTRIAN_YIELD_METRES;
      if (nearest === null || gap < nearest) nearest = gap;
    }
    return nearest;
  }

  /** Metres along `edge` where Alex's car stands, or null when it is not there. */
  private playerTOn(edge: LaneEdge): number | null {
    const player = this.playerCar;
    if (!player) return null;
    if (player.from !== edge.from || player.to !== edge.to) return null;
    return player.t;
  }

  /** True when the car may enter its `next` edge. It needs room on that edge
   * (a turn edge is short but still only fits one car) and, past a turn edge,
   * on the lane beyond it, so the junction box is never entered without a way
   * out. A car already on a turn edge never re-gates: stopping inside the box
   * is exactly what gridlocks the map. */
  private freeToEnter(car: Car): boolean {
    if (car.edge.kind === 'turn' || car.edge.kind === 'uturn') return true;
    const need = CAR_LENGTH + CAR_MIN_GAP;
    if (!this.laneEntryFree(car.next, car, need)) return false;
    return car.after === null || this.laneEntryFree(car.after, car, need);
  }

  private laneEntryFree(edge: LaneEdge, car: Car, need: number): boolean {
    // Any car inside `need` of the entry blocks the join. On a short edge (a
    // 4 m U-turn connector) `need` exceeds the whole edge, so any car on it
    // blocks: two cars cannot both fit there without overlapping. Scaling the
    // room to half the edge admitted a second car and then the hard-stop gap
    // pinned both for ever.
    for (const other of this.driving()) {
      if (other === car || other.edge !== edge) continue;
      if (other.t < need) return false;
    }
    const playerT = this.playerTOn(edge);
    if (playerT !== null && playerT < need) return false;
    // Alex's car sitting on (or entering) a driveway means it is crossing this
    // lane's mouth right now: hold, or the joining car drives through it.
    if (this.playerInDrivewayHere(edge)) return false;
    return true;
  }

  /** True when the player is on a driveway that meets this lane at its mouth. */
  private playerInDrivewayHere(edge: LaneEdge): boolean {
    const player = this.playerCar;
    if (!player) return false;
    // Only a driveway crosses a lane mouth (a car pulling in or out). The player
    // on an ordinary lane is handled by the queue-behind rule; treating that as
    // a mouth block jammed every junction the player's lane ended at.
    const playerEdge = this.graph
      .outgoing(player.from)
      .find((e) => e.to === player.to);
    if (!playerEdge || playerEdge.kind !== 'driveway') return false;
    return player.to === edge.from || player.from === edge.to;
  }

  /** The cars on the road right now; the tail of the pool is parked off-state. */
  private driving(): Car[] {
    return this.onRoad;
  }

  /** Re-point `onRoad` at the first `active` pool cars, without allocating when
   * the count does not change; a push/pop at the tail is enough. */
  private syncOnRoad(): void {
    while (this.onRoad.length > this.active) this.onRoad.pop();
    while (this.onRoad.length < this.active)
      this.onRoad.push(this.cars[this.onRoad.length]!);
  }

  /** Where every car is now, in creation order (stable for interpolation). */
  snapshots(): CarSnapshot[] {
    return this.driving().map((car) => {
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

  /** Next edge plus the lane beyond it. Choosing both together lets the car
   * gate on the lane it will actually occupy after the junction, not on the
   * short turn edge, which is always "free" and would let queues spill into the
   * box and gridlock the map. */
  private resolveNext(edge: LaneEdge): { next: LaneEdge; after: LaneEdge | null } {
    const next = this.chooseNext(edge);
    return { next, after: next.kind === 'turn' ? this.chooseNext(next) : null };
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
