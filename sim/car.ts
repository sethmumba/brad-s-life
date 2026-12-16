// The player's own car (instruction.md step 5.4): drives the lane graph on a
// planned route instead of a random one, parks in a driveway bay, and leaves the
// body on the sidewalk. Same physics as the rule-based traffic — car following,
// red lights, one car per junction — but the route comes from the action, not
// the RNG. Headless and deterministic. No Three.js, no DOM.
//
// Step F.4: the car is a real owned object. It has an id and fuel, it starts
// parked in its home bay, and it never moves on its own — only a `DriveAction`
// (Alex inside) calls `advance`. Parking spots carry the bay size, the lane
// node they join and the driver's door point, so the walk to the car ends at
// the door, not the middle of the bonnet.
//
// Step F.5: the car follows curved lane geometry (sim/driving.ts) instead of the
// chord between lane nodes, its route avoids geometric U-turns except at a dead
// end, its speed target is min(lane limit, curve limit), and a drive that stops
// making progress reroutes, then parks nearby and walks the rest.

import type { LaneEdge, LaneGraph, LaneJunction } from './lanes.ts';
import { buildEdgePaths, edgeKey, pathAt, pathHeading } from './driving.ts';
import type { EdgePath } from './driving.ts';
import { signalAtApproach } from './signals.ts';
import { CAR_ACCEL, CAR_DECEL, CAR_LENGTH, CAR_LOOKAHEAD, CAR_MIN_GAP, turnPathsConflict } from './traffic.ts';
import type { CarSnapshot } from './traffic.ts';

/** Game seconds per physics slice, matching the traffic sim's 0.05 real seconds. */
const STEP_GAME_SECONDS = 0.05 * 60;
/** Metres per real second at 1× that the car may carry into a parking bay. */
export const PARKING_SPEED = 1.4; // 5 km/h
/** A curve this tight is driven at √(2.5 · radius) m/s (F.5 rule 2). */
const CURVE_LATERAL_ACCEL = 2.5;
/** Top speed cap the car may never exceed, so the track stays continuous. */
export const MAX_CAR_SPEED = 25;
/** No progress for this many game seconds triggers a reroute (F.5 rule 5). */
const STUCK_SECONDS = 30;
/** An arrival this close to the destination lot is "there" (F.5 rule 4). */
const ARRIVE_SLOW_METRES = 20;
const ARRIVE_SLOW_SPEED = 2.8; // 10 km/h

/** Alex's car id, so saves and the HUD can name it. */
export const ALEX_CAR_ID = 'car_alex';
/** Full tank, in the sim's abstract units. */
export const CAR_FUEL_FULL = 100;

export interface PlayerCarView {
  /** Always `car_alex`. */
  id: string;
  x: number;
  z: number;
  heading: number;
  speed: number;
  phase: 'parked' | 'driving';
  /** The bay the car is parked in, or null while driving. */
  bay: string | null;
  /** Human word for the bay's place ("home", "work"), or null while driving. */
  bayLabel: string | null;
  fuel: number;
  /** Which leg of a drive this is, for the F.4 lifecycle (rule 2); absent when parked. */
  leg?: 'pulling_out' | 'driving' | 'parking';
  /** Lane edge and metres along it while driving, so traffic can queue behind. */
  lane?: { from: string; to: string; t: number };
}

export interface ParkingSpot {
  id: string;
  /** Location the bay serves, so a `drive_to` can find it. */
  locationId: string;
  /** Short human word for the HUD ("home", "work"). */
  label: string;
  x: number;
  z: number;
  /** Heading the car faces while parked (radians, atan2(dx, dz)). */
  heading: number;
  /** Bay footprint, metres (step F.4: 5.5 × 2.6). */
  size: { length: number; width: number };
  /** Lane node the bay joins, for the pull-out and parking legs. */
  laneNode: string;
  /** Points from the bay to the lane node (the exit path). */
  exitPath: { x: number; z: number }[];
  /** Standing spot 1.2 m beside the driver's door (step F.4). */
  driverDoor: { x: number; z: number };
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

export class PlayerCar {
  readonly id = ALEX_CAR_ID;
  fuel = CAR_FUEL_FULL;

  private readonly graph: LaneGraph;
  private readonly junctionById: Map<string, LaneJunction>;
  private readonly junctionOfTurn: Map<string, string>;
  private readonly spots: readonly ParkingSpot[];
  private readonly paths: Map<string, EdgePath>;
  private readonly uTurns: Set<string>;
  private bayId: string | null;
  /** The bay this drive is parking in, set when `driveToBay` plans. */
  private targetBayId: string | null = null;
  private phase: 'parked' | 'driving' = 'parked';
  private edge: LaneEdge | null = null;
  private t = 0;
  private speedValue = 0;
  /** Edges still to drive, after the current one. */
  private route: LaneEdge[] = [];
  /** How many edges the planned route had, so the first and last legs are known. */
  private routeLength = 0;
  /** Game seconds with no forward progress this stretch (F.5 rule 5). */
  private stillSeconds = 0;
  /** Reroutes attempted on this drive; after two, park and walk (F.5 rule 5). */
  private reroutes = 0;
  /** Where the car stands while parked off a bay (an abandoned drive). */
  private parkedPose: { x: number; z: number; heading: number } | null = null;

  constructor(
    graph: LaneGraph,
    junctions: readonly LaneJunction[],
    spots: readonly ParkingSpot[],
  ) {
    this.graph = graph;
    this.junctionById = new Map(junctions.map((j) => [j.id, j]));
    this.junctionOfTurn = turnOwners(graph, junctions);
    this.spots = [...spots];
    const home = spots[0];
    if (!home) throw new Error('player car needs a parking bay');
    this.bayId = home.id;
    const built = buildEdgePaths(graph);
    this.paths = built.paths;
    this.uTurns = built.uTurns;
  }

  get parked(): boolean {
    return this.phase === 'parked';
  }

  /**
   * Put the car in a known bay when resuming a save (step 7.6). An unknown or
   * missing bay leaves the car wherever the constructor parked it.
   */
  restoreBay(bayId: string | null): void {
    if (!bayId || !this.spots.some((s) => s.id === bayId)) return;
    this.bayId = bayId;
    this.phase = 'parked';
    this.edge = null;
    this.route = [];
    this.t = 0;
    this.speedValue = 0;
    this.stillSeconds = 0;
    this.reroutes = 0;
    this.targetBayId = null;
  }

  /** The bay the car is in, or null while driving. */
  get parkedIn(): string | null {
    return this.bayId;
  }

  /** The bay this drive is parking in, or null when not driving. */
  get headingToBay(): string | null {
    return this.phase === 'driving' ? this.targetBayId : null;
  }

  /** The standing spot beside the driver's door, or null while out. */
  driverDoor(): { x: number; z: number } | null {
    if (this.phase !== 'parked' || !this.bayId) return null;
    const spot = this.spots.find((s) => s.id === this.bayId);
    return spot ? { ...spot.driverDoor } : null;
  }

  /**
   * Position, heading and speed right now, whether driving or parked. While
   * driving, the pose is sampled from the edge's curved geometry at `t` metres,
   * so the car follows the lane instead of the chord between its nodes.
   */
  pose(): PlayerCarView {
    if (this.phase === 'parked' || !this.edge) {
      if (!this.bayId) {
        // Abandoned off a bay: stand where the car stopped, not on a bay.
        const p = this.parkedPose ?? { x: 0, z: 0, heading: 0 };
        return {
          id: this.id,
          x: p.x,
          z: p.z,
          heading: p.heading,
          speed: 0,
          phase: 'parked',
          bay: null,
          bayLabel: null,
          fuel: this.fuel,
        };
      }
      const spot = this.spotFor(this.bayId);
      return {
        id: this.id,
        x: spot.x,
        z: spot.z,
        heading: spot.heading,
        speed: 0,
        phase: 'parked',
        bay: this.bayId,
        bayLabel: spot.label,
        fuel: this.fuel,
      };
    }
    const path = this.pathOf(this.edge);
    const at = pathAt(path, this.t);
    return {
      id: this.id,
      x: at.x,
      z: at.z,
      heading: pathHeading(path, this.t),
      speed: this.speedValue,
      phase: 'driving',
      bay: null,
      bayLabel: null,
      fuel: this.fuel,
      leg: this.leg(),
      lane: { from: this.edge.from, to: this.edge.to, t: this.t },
    };
  }

  /** The F.4 lifecycle leg: out of the bay, on the road, or into the bay. */
  private leg(): 'pulling_out' | 'driving' | 'parking' {
    if (this.route.length === 0) return 'parking';
    if (this.route.length === this.routeLength - 1) return 'pulling_out';
    return 'driving';
  }

  /**
   * Plan a route to a bay and start driving. Returns false when the bay is
   * unknown, unreachable, or the tank is empty, leaving the car as it was.
   */
  driveToBay(bayId: string): boolean {
    if (this.phase !== 'parked') return false;
    if (this.fuel <= 0) return false;
    const spot = this.spots.find((s) => s.id === bayId);
    const from = this.spots.find((s) => s.id === this.bayId);
    if (!spot || !from) return false;
    // Start from the bay the car is standing in, so it drives out of the
    // driveway instead of teleporting onto the street.
    const route = this.plan(`${from.x},${from.z}`, `${spot.x},${spot.z}`);
    if (!route || route.length === 0) return false;
    this.edge = route[0]!;
    this.route = route.slice(1);
    this.routeLength = route.length;
    this.t = 0;
    this.speedValue = 0;
    this.stillSeconds = 0;
    this.reroutes = 0;
    this.targetBayId = bayId;
    this.bayId = null;
    this.phase = 'driving';
    return true;
  }

  /**
   * Advance by game seconds. `others` are the rule-based traffic snapshots, used
   * only for the follow rule so the player's car queues behind them.
   */
  advance(gameSeconds: number, secondsOfDay: number, others: readonly CarSnapshot[]): void {
    if (this.phase !== 'driving') return;
    if (!Number.isFinite(gameSeconds) || gameSeconds < 0) {
      throw new Error(`invalid car seconds: ${gameSeconds}`);
    }
    let remaining = gameSeconds;
    while (remaining > 0 && this.phase === 'driving') {
      const slice = Math.min(remaining, STEP_GAME_SECONDS);
      this.step(slice / 60, secondsOfDay, others);
      remaining -= slice;
    }
  }

  private step(realSeconds: number, secondsOfDay: number, others: readonly CarSnapshot[]): void {
    const edge = this.edge;
    if (!edge) return;
    const path = this.pathOf(edge);
    const finalEdge = this.route.length === 0;
    const next = this.route[0];
    const at = pathAt(path, this.t);

    // Slow down on the first leg (out of the bay) and the last (into the bay),
    // so the car pulls out and parks at 5 km/h, not at lane speed.
    const crawling = finalEdge || this.leg() === 'pulling_out';
    let target = crawling ? Math.min(edge.speed, PARKING_SPEED) : edge.speed;
    // Curve limit: min(lane limit, √(2.5 · radius)) on the tightest bend ahead
    // in this edge (F.5 rule 2), and on the next edge's opening bend once we are
    // within the lookahead of the junction.
    target = Math.min(target, curveLimit(path, this.t));
    if (next && path.length - this.t <= 14) {
      target = Math.min(target, curveLimit(this.pathOf(next), 0));
    }
    // A destination lot slows the car to 10 km/h within 20 m (F.5 rule 4). The
    // final driveway edge is already at PARKING_SPEED, which is slower.
    if (finalEdge) target = Math.min(target, ARRIVE_SLOW_SPEED);
    else if (this.metresLeft(path) <= ARRIVE_SLOW_METRES) {
      target = Math.min(target, ARRIVE_SLOW_SPEED);
    }

    // Vehicle ahead: on our own edge, and on the edge we are about to join.
    let clearance = Infinity;
    for (const other of others) {
      if (other.from !== edge.from || other.to !== edge.to || other.t <= this.t) continue;
      clearance = Math.min(clearance, other.t - this.t - CAR_LENGTH);
    }
    if (next) {
      for (const other of others) {
        if (other.from !== next.from || other.to !== next.to) continue;
        clearance = Math.min(clearance, path.length - this.t + other.t - CAR_LENGTH);
      }
    }
    target = Math.min(
      target,
      edge.speed * Math.max(0, Math.min(1, clearance / (CAR_MIN_GAP + CAR_LOOKAHEAD))),
    );

    const red = this.isRed(next, edge, secondsOfDay);
    // One car per junction box (F.5 rule 2): a traffic car already turning
    // through this junction makes the player car hold at the stop line, exactly
    // as the traffic sim makes its own cars wait.
    const busy = next !== undefined && this.junctionBusy(next, others);
    // No entry gate here: traffic yields to the player at a lane mouth (see
    // Traffic.laneEntryFree), so the player would only wait on a car that is
    // already stopping for it. Gating both sides deadlocked the drive.
    const hold = red || busy;
    const holdAt = red ? path.length - 0.05 : busy ? path.length - CAR_LENGTH - 0.05 : path.length;
    if (hold || finalEdge) {
      target = Math.min(target, Math.sqrt(2 * CAR_DECEL * Math.max(0, holdAt - this.t)));
    }

    const maxUp = CAR_ACCEL * realSeconds;
    const maxDown = CAR_DECEL * realSeconds;
    this.speedValue += Math.max(-maxDown, Math.min(maxUp, target - this.speedValue));
    this.speedValue = Math.max(0, Math.min(MAX_CAR_SPEED, Math.min(edge.speed, this.speedValue)));

    const before = this.t;
    this.t += this.speedValue * realSeconds;
    // A red light, a busy junction, a blocked entry and the final bay are all
    // hard stops on the current edge.
    if (this.t > holdAt) {
      this.t = holdAt;
      this.speedValue = 0;
    }
    // Stuck handling (F.5 rule 5): the car is stuck only when it wants to move
    // (a real target speed) yet its distance does not advance. A red light, a
    // busy box, a blocked entry, a car queued ahead or the final parking crawl
    // all give a ~0 target, so they are legitimate waits, not stalls.
    const wantsToMove = target > 0.05;
    if (this.t > before + 1e-9 || !wantsToMove) this.stillSeconds = 0;
    else {
      this.stillSeconds += realSeconds * 60;
      if (this.stillSeconds >= STUCK_SECONDS) {
        this.handleStuck();
        if (this.phase !== 'driving') return;
      }
    }

    // Red at the line, or a hold for a junction / blocked entry: wait, never
    // cross.
    if (hold) return;

    // The final edge is the driveway into the bay: once the car has rolled to a
    // stop in it, it is parked, whether or not it covered the last centimetre.
    if (finalEdge && this.speedValue < 0.05 && path.length - this.t < 0.6) {
      this.park();
      return;
    }

    let guard = 0;
    while (this.t >= path.length && guard < 4) {
      guard += 1;
      const overshoot = Math.min(this.t - path.length, path.length);
      const upcoming = this.route.shift();
      if (!upcoming) {
        this.park();
        return;
      }
      this.edge = upcoming;
      this.t = Math.min(overshoot, this.pathOf(upcoming).length);
      if (this.speedValue > upcoming.speed) this.speedValue = upcoming.speed;
    }
    void at;
  }

  private park(): void {
    this.phase = 'parked';
    this.speedValue = 0;
    this.t = 0;
    this.route = [];
    this.edge = null;
    this.bayId = this.targetBayId;
    this.targetBayId = null;
    this.stillSeconds = 0;
    this.reroutes = 0;
  }

  /**
   * A drive that stops moving reroutes to the target (F.5 rule 5); after two
   * reroutes it parks where it is and the walk finishes the trip. The action
   * reads `headingToBay` to tell which happened.
   */
  private handleStuck(): void {
    this.stillSeconds = 0;
    this.reroutes += 1;
    const edge = this.edge;
    const target = this.targetBayId;
    if (!edge || !target) {
      this.park();
      return;
    }
    if (this.reroutes <= 2) {
      const route = this.plan(edge.to, target);
      if (route && route.length > 0) {
        this.route = route;
        this.routeLength = this.route.length + 1;
        this.edge = route[0]!;
        this.route = route.slice(1);
        this.t = 0;
        this.speedValue = 0;
        return;
      }
    }
    // Give up driving the rest: park where it stopped and walk. The action
    // turns this into a walk to the destination entrance.
    const at = pathAt(this.pathOf(edge), this.t);
    this.parkedPose = { x: at.x, z: at.z, heading: pathHeading(this.pathOf(edge), this.t) };
    this.phase = 'parked';
    this.speedValue = 0;
    this.t = 0;
    this.route = [];
    this.edge = null;
    this.bayId = null;
    this.targetBayId = null;
  }

  /** Red for the approach we would enter, only when the next edge is a turn. */
  private isRed(next: LaneEdge | undefined, current: LaneEdge, secondsOfDay: number): boolean {
    void current;
    if (!next || next.kind !== 'turn') return false;
    // The turn edge starts at our stop line, so the junction is the one owning
    // `next` (its approach is `next.from`). Looking it up from the lane we are
    // still on always missed, so the car used to run every red light.
    const junctionId = this.junctionOfTurn.get(`${next.from}>${next.to}`);
    const junction = junctionId ? this.junctionById.get(junctionId) : undefined;
    if (!junction) return false;
    return signalAtApproach(junction, next.from, secondsOfDay) === 'red';
  }

  /**
   * True when a traffic car is already inside the junction this turn would
   * enter and its path crosses ours, so the player car must not commit (F.5
   * rule 2). Only cars inside the box count: a car merely on the lane beyond
   * is handled by the ordinary following gap, and waiting for that lane to
   * empty would livelock at a busy junction.
   */
  private junctionBusy(turn: LaneEdge, others: readonly CarSnapshot[]): boolean {
    if (turn.kind !== 'turn') return false;
    const junctionId = this.junctionOfTurn.get(`${turn.from}>${turn.to}`);
    if (!junctionId || !this.junctionById.has(junctionId)) return false;
    for (const other of others) {
      // Only a car on a turn edge of this same junction is inside the box.
      if (this.junctionOfTurn.get(`${other.from}>${other.to}`) !== junctionId) continue;
      const edge = this.edgeBetween(other.from, other.to);
      if (edge && turnPathsConflict(edge, turn, this.graph)) return true;
    }
    return false;
  }

  private edgeBetween(from: string, to: string): LaneEdge | undefined {
    return this.graph.outgoing(from).find((edge) => edge.to === to);
  }

  /** Metres still to drive on the planned route, from the current spot. */
  private metresLeft(currentPath: EdgePath): number {
    let left = currentPath.length - this.t;
    for (const edge of this.route) left += this.pathOf(edge).length;
    return left;
  }

  private spotFor(bayId: string | null): ParkingSpot {
    const spot = this.spots.find((s) => s.id === bayId);
    if (!spot) throw new Error(`unknown parking bay: ${bayId}`);
    return spot;
  }

  private pathOf(edge: LaneEdge): EdgePath {
    const path = this.paths.get(edgeKey(edge));
    if (!path) throw new Error(`no geometry for lane edge ${edge.from}>${edge.to}`);
    return path;
  }

  /**
   * A* over lane edges from `startNode` to `goalNode`, minimising travel time at
   * each edge's speed limit. Geometric U-turns are banned unless the node is a
   * dead end (its only way onward is the U-turn), so the car never spins round
   * mid-block (F.5 rule 1). Returns the edge list after `startNode`.
   */
  private plan(startNode: string, goalNode: string): LaneEdge[] | null {
    if (!this.graph.hasNode(startNode) || !this.graph.hasNode(goalNode)) return null;
    if (startNode === goalNode) return null;
    const open = new Set<string>([startNode]);
    const g = new Map<string, number>([[startNode, 0]]);
    const prev = new Map<string, LaneEdge>();
    while (open.size > 0) {
      let current: string | null = null;
      let best = Infinity;
      for (const node of open) {
        const f = (g.get(node) ?? Infinity) + heuristic(this.graph, node, goalNode);
        if (f < best) {
          best = f;
          current = node;
        }
      }
      if (current === null) return null;
      if (current === goalNode) break;
      open.delete(current);
      const base = g.get(current)!;
      for (const edge of this.graph.outgoing(current)) {
        if (this.uTurns.has(edgeKey(edge)) && !this.deadEnd(current)) continue;
        const candidate = base + edge.length / Math.max(1, edge.speed);
        if (candidate < (g.get(edge.to) ?? Infinity)) {
          g.set(edge.to, candidate);
          prev.set(edge.to, edge);
          open.add(edge.to);
        }
      }
    }
    const route: LaneEdge[] = [];
    let node = goalNode;
    let guard = 0;
    while (node !== startNode) {
      const edge = prev.get(node);
      if (!edge || (guard += 1) > 1000) return null;
      route.unshift(edge);
      node = edge.from;
    }
    return route;
  }

  /** A node is a dead end when a U-turn is its only way out. */
  private deadEnd(nodeId: string): boolean {
    const exits = this.graph.outgoing(nodeId);
    return exits.length <= 1;
  }
}

/** Speed a curve of this radius allows: √(2.5 · radius), Infinity if straight. */
export function curveSpeed(radius: number): number {
  if (!Number.isFinite(radius)) return Infinity;
  return Math.sqrt(CURVE_LATERAL_ACCEL * Math.max(0, radius));
}

/**
 * Curve limit at `dist` along a path, from the tightest radius in the next
 * `lookahead` metres. Kept small (12 m + the edge) so the car brakes before a
 * bend, not mid-corner.
 */
function curveLimit(path: EdgePath, dist: number, lookahead = 14): number {
  if (!Number.isFinite(path.minRadius)) return Infinity;
  // Only bend-looking edges have a finite minRadius; brake when the bend is
  // within the lookahead of our current spot.
  const remaining = path.length - dist;
  if (remaining > lookahead) return Infinity;
  return curveSpeed(path.minRadius);
}

/** Straight-line distance at the fastest lane speed: an admissible A* heuristic. */
function heuristic(graph: LaneGraph, from: string, to: string): number {
  const a = graph.getNode(from);
  const b = graph.getNode(to);
  return Math.hypot(b.x - a.x, b.z - a.z) / 13;
}
