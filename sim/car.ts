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

import type { LaneEdge, LaneGraph, LaneJunction } from './lanes.ts';
import { signalAtApproach } from './signals.ts';
import { CAR_ACCEL, CAR_DECEL, CAR_LENGTH, CAR_LOOKAHEAD, CAR_MIN_GAP } from './traffic.ts';
import type { CarSnapshot } from './traffic.ts';

/** Game seconds per physics slice, matching the traffic sim's 0.05 real seconds. */
const STEP_GAME_SECONDS = 0.05 * 60;
/** Metres per real second at 1× that the car may carry into a parking bay. */
export const PARKING_SPEED = 1.4; // 5 km/h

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
  private bayId: string | null;
  private phase: 'parked' | 'driving' = 'parked';
  private edge: LaneEdge | null = null;
  private t = 0;
  private speedValue = 0;
  /** Edges still to drive, after the current one. */
  private route: LaneEdge[] = [];
  /** How many edges the planned route had, so the first and last legs are known. */
  private routeLength = 0;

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
  }

  /** The bay the car is in, or null while driving. */
  get parkedIn(): string | null {
    return this.bayId;
  }

  /** The standing spot beside the driver's door, or null while out. */
  driverDoor(): { x: number; z: number } | null {
    if (this.phase !== 'parked' || !this.bayId) return null;
    const spot = this.spots.find((s) => s.id === this.bayId);
    return spot ? { ...spot.driverDoor } : null;
  }

  /** Position, heading and speed right now, whether driving or parked. */
  pose(): PlayerCarView {
    if (this.phase === 'parked' || !this.edge) {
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
    const a = this.graph.getNode(this.edge.from);
    const b = this.graph.getNode(this.edge.to);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const length = this.edge.length || 1;
    return {
      id: this.id,
      x: a.x + (dx * this.t) / length,
      z: a.z + (dz * this.t) / length,
      heading: Math.atan2(dx, dz),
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
    const finalEdge = this.route.length === 0;
    const next = this.route[0];

    // Slow down on the first leg (out of the bay) and the last (into the bay),
    // so the car pulls out and parks at 5 km/h, not at lane speed.
    const crawling = finalEdge || this.leg() === 'pulling_out';
    let target = crawling ? Math.min(edge.speed, PARKING_SPEED) : edge.speed;

    // Vehicle ahead: on our own edge, and on the edge we are about to join.
    let clearance = Infinity;
    for (const other of others) {
      if (other.from !== edge.from || other.to !== edge.to || other.t <= this.t) continue;
      clearance = Math.min(clearance, other.t - this.t - CAR_LENGTH);
    }
    if (next) {
      for (const other of others) {
        if (other.from !== next.from || other.to !== next.to) continue;
        clearance = Math.min(clearance, edge.length - this.t + other.t - CAR_LENGTH);
      }
    }
    target = Math.min(
      target,
      edge.speed * Math.max(0, Math.min(1, clearance / (CAR_MIN_GAP + CAR_LOOKAHEAD))),
    );

    const toEnd = edge.length - this.t;
    const red = this.isRed(next, edge, secondsOfDay);
    if (red || finalEdge) {
      target = Math.min(target, Math.sqrt(2 * CAR_DECEL * Math.max(0, toEnd - 0.3)));
    }

    const maxUp = CAR_ACCEL * realSeconds;
    const maxDown = CAR_DECEL * realSeconds;
    this.speedValue += Math.max(-maxDown, Math.min(maxUp, target - this.speedValue));
    this.speedValue = Math.max(0, Math.min(edge.speed, this.speedValue));

    this.t += this.speedValue * realSeconds;
    // A red light and the final bay are both hard stops on the current edge.
    const stopAt = red ? edge.length - 0.05 : edge.length;
    if (this.t > stopAt) {
      this.t = stopAt;
      this.speedValue = 0;
    }

    // Red at the line: wait, never cross.
    if (red) return;

    // The final edge is the driveway into the bay: once the car has rolled to a
    // stop in it, it is parked, whether or not it covered the last centimetre.
    if (finalEdge && this.speedValue < 0.05 && edge.length - this.t < 0.6) {
      this.park(edge);
      return;
    }

    let guard = 0;
    while (this.t >= edge.length && guard < 4) {
      guard += 1;
      const overshoot = Math.min(this.t - edge.length, edge.length);
      const upcoming = this.route.shift();
      if (!upcoming) {
        this.park(edge);
        return;
      }
      this.edge = upcoming;
      this.t = Math.min(overshoot, upcoming.length);
      if (this.speedValue > upcoming.speed) this.speedValue = upcoming.speed;
    }
  }

  private park(arrival: LaneEdge): void {
    this.phase = 'parked';
    this.speedValue = 0;
    this.t = 0;
    this.route = [];
    this.edge = null;
    this.bayId = this.spots.find((s) => `${s.x},${s.z}` === arrival.to)?.id ?? null;
  }

  /** Red for the approach we would enter, only when the next edge is a turn. */
  private isRed(next: LaneEdge | undefined, current: LaneEdge, secondsOfDay: number): boolean {
    if (!next || next.kind !== 'turn') return false;
    const junctionId = this.junctionOfTurn.get(`${current.from}>${next.to}`);
    const junction = junctionId ? this.junctionById.get(junctionId) : undefined;
    if (!junction) return false;
    return signalAtApproach(junction, current.to, secondsOfDay) === 'red';
  }

  private spotFor(bayId: string | null): ParkingSpot {
    const spot = this.spots.find((s) => s.id === bayId);
    if (!spot) throw new Error(`unknown parking bay: ${bayId}`);
    return spot;
  }

  /** Dijkstra over lane edges; the route is the edge list after `startNode`. */
  private plan(startNode: string, goalNode: string): LaneEdge[] | null {
    if (!this.graph.hasNode(startNode) || !this.graph.hasNode(goalNode)) return null;
    if (startNode === goalNode) return null;
    const dist = new Map<string, number>([[startNode, 0]]);
    const prev = new Map<string, LaneEdge>();
    const done = new Set<string>();
    // Small graph (about 50 edges): a linear scan for the nearest open node is fine.
    for (;;) {
      let current: string | null = null;
      let best = Infinity;
      for (const [node, d] of dist) {
        if (!done.has(node) && d < best) {
          best = d;
          current = node;
        }
      }
      if (current === null) return null;
      if (current === goalNode) break;
      done.add(current);
      for (const edge of this.graph.outgoing(current)) {
        const candidate = best + edge.length;
        if (candidate < (dist.get(edge.to) ?? Infinity)) {
          dist.set(edge.to, candidate);
          prev.set(edge.to, edge);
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
}
