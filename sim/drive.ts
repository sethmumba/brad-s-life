// A `drive_to` trip (instruction.md step 5.4, lifecycle in UPGRADES.md F.4):
// walk to the driver's door of the car, get in, start up, drive the lane graph
// to the target location's parking bay, stop, get out and walk to the
// destination door. One action in the brain and one line in the HUD, several
// legs in the sim. Deterministic and headless: no Three.js, no DOM.
//
// Step F.4 rule 3: the trip is only valid while the car is where Alex is. If
// Alex took the bus and left the car behind, the constructor refuses and the
// caller walks instead — the car is never invented at the destination.

import type { CarHandle, TrafficFeed } from './actions.ts';
import type { CollisionWorld } from './colliders.ts';
import { waypointsFor } from './colliders.ts';
import type { Graph } from './graph.ts';
import type { LocationRegistry } from './location.ts';
import type { ParkingSpot } from './car.ts';
import { walkDirect, walkTo, Walker } from './walker.ts';
import type { CrossingGate, WalkerSnapshot } from './walker.ts';

/** How long a drive may run before the trip gives up and walks instead. */
const MAX_DRIVE_GAME_MINUTES = 180;
/** Lifecycle durations in game seconds (UPGRADES.md F.4 rule 2). */
const ENTER_SECONDS = 1.5;
const START_SECONDS = 2;
const STOP_SECONDS = 1;
const EXIT_SECONDS = 1;
/** Alex counts as "at the car" within this many metres of its driver's door. */
export const CAR_WALK_LIMIT = 15;
/** A location counts as "where Alex is" within this many metres of its door. */
const HERE_REACH = 25;

export interface DriveDeps {
  graph: Graph;
  locations: LocationRegistry;
  car: CarHandle;
  traffic: TrafficFeed;
  spots: readonly ParkingSpot[];
  gate?: CrossingGate;
  /** Optional solids (step F.2): the walks to and from the car obey them. */
  solids?: CollisionWorld;
}

type Phase =
  | 'to_car'
  | 'entering'
  | 'starting'
  | 'drive'
  | 'stopped'
  | 'exiting'
  | 'to_target';

/** Why a drive could not start; the caller then falls back to a plain walk. */
export class DriveUnavailable extends Error {}

/** The bay the car is parked in, or null when it is out or unknown. */
export function parkedSpot(
  car: CarHandle,
  spots: readonly ParkingSpot[],
): ParkingSpot | null {
  if (!car.parked) return null;
  const bay = car.parkedIn;
  return bay ? (spots.find((s) => s.id === bay) ?? null) : null;
}

/**
 * True when the car is where Alex can use it (UPGRADES.md F.4 rule 3): he is
 * standing by its door, or the bay it occupies serves the place he is at. A car
 * left at work is not usable from home.
 */
export function carIsHere(
  car: CarHandle,
  spots: readonly ParkingSpot[],
  body: { x: number; z: number },
  locations?: LocationRegistry,
): boolean {
  const spot = parkedSpot(car, spots);
  if (!spot) return false;
  if (Math.hypot(spot.driverDoor.x - body.x, spot.driverDoor.z - body.z) <= CAR_WALK_LIMIT) {
    return true;
  }
  if (!locations) return false;
  let nearest: { id: string; distance: number } | null = null;
  for (const location of locations.all()) {
    for (const entrance of location.entrances) {
      const distance = Math.hypot(entrance.x - body.x, entrance.z - body.z);
      if (!nearest || distance < nearest.distance) nearest = { id: location.id, distance };
    }
  }
  return nearest !== null && nearest.distance <= HERE_REACH && nearest.id === spot.locationId;
}

export class DriveAction {
  readonly kind = 'drive_to' as const;
  readonly targetId: string;

  private phase: Phase = 'to_car';
  private walker: Walker | null = null;
  private driveMinutes = 0;
  /** Game seconds spent in the current stationary phase. */
  private phaseSeconds = 0;
  private doneFlag = false;
  private readonly spot: ParkingSpot;
  private readonly doorNode: string;
  private readonly deps: DriveDeps;
  /** Where Alex stands to get in: the driver's door of the car. */
  private readonly carDoor: { x: number; z: number };

  /**
   * Start the trip. Throws `DriveUnavailable` when the target has no bay, the
   * car is out or elsewhere, or the map cannot route the walk to its door.
   */
  constructor(targetId: string, body: { x: number; z: number }, deps: DriveDeps) {
    this.targetId = targetId;
    this.deps = deps;
    const location = deps.locations.get(targetId);
    const spot = deps.spots.find((s) => s.locationId === targetId);
    const door = location?.entrances[0]?.nodeId;
    if (!location || !spot || !door || !deps.graph.hasNode(door)) {
      throw new DriveUnavailable(`no drive target: ${targetId}`);
    }
    if (!deps.car.parked) throw new DriveUnavailable('car is not parked');
    if (!carIsHere(deps.car, deps.spots, body, deps.locations)) {
      throw new DriveUnavailable('car is elsewhere');
    }
    const carSpot = parkedSpot(deps.car, deps.spots);
    if (!carSpot) throw new DriveUnavailable('car has no bay');
    this.carDoor = { ...carSpot.driverDoor };
    this.spot = spot;
    this.doorNode = door;
    // Walk to the driver's door of the car where it stands.
    const walk = this.walkToPoint(body, this.carDoor);
    if (!walk) throw new DriveUnavailable('cannot walk to the car');
    this.walker = walk;
  }

  get done(): boolean {
    return this.doneFlag;
  }

  /** The lifecycle name the HUD and tests read (UPGRADES.md F.4 rule 2). */
  get phaseName(): string {
    switch (this.phase) {
      case 'to_car':
        return 'walking_to_car';
      case 'entering':
        return 'entering';
      case 'starting':
        return 'starting';
      case 'drive':
        return this.deps.car.pose().leg ?? 'driving';
      case 'stopped':
        return 'stopped';
      case 'exiting':
        return 'exiting';
      case 'to_target':
        return 'walking_to_entrance';
    }
  }

  get position(): { x: number; z: number } | null {
    if (this.phase === 'entering') return { ...this.carDoor };
    if (this.phase === 'drive' || this.phase === 'starting' || this.phase === 'stopped') {
      const pose = this.deps.car.pose();
      return { x: pose.x, z: pose.z };
    }
    const s = this.walker?.snapshot;
    return s ? { x: s.x, z: s.z } : null;
  }

  get bodySnapshot(): WalkerSnapshot | null {
    if (this.phase === 'entering') {
      return { x: this.carDoor.x, z: this.carDoor.z, heading: 0, moving: false };
    }
    if (this.phase === 'drive' || this.phase === 'starting' || this.phase === 'stopped') {
      // The body rides along with the car, so the renderer keeps the character
      // at the wheel instead of leaving it standing in the street.
      const pose = this.deps.car.pose();
      return {
        x: pose.x,
        z: pose.z,
        heading: pose.heading,
        moving: pose.speed > 0.1,
      };
    }
    return this.walker?.snapshot ?? null;
  }

  /** A drive has no fixed duration; arriving ends it. */
  get remainingMinutes(): number {
    return 0;
  }

  start(): void {
    // Nothing to set up: the first `update` does the walking.
  }

  /** Advance the trip by `gameMinutes`. `secondsOfDay` phases the traffic lights. */
  update(gameMinutes: number, secondsOfDay: number): void {
    if (this.doneFlag || gameMinutes <= 0) return;
    const gameSeconds = gameMinutes * 60;
    switch (this.phase) {
      case 'to_car':
        this.walker?.advanceGameSeconds(gameSeconds);
        if (!this.walker || this.walker.moving) return;
        // At the door: get in. Plan the drive now, so a bad route aborts before
        // Alex is committed to sitting in a car that cannot leave.
        if (!this.deps.car.driveToBay(this.spot.id)) {
          this.finish();
          return;
        }
        this.phase = 'entering';
        this.phaseSeconds = 0;
        return;
      case 'entering':
        this.phaseSeconds += gameSeconds;
        if (this.phaseSeconds < ENTER_SECONDS) return;
        this.phase = 'starting';
        this.phaseSeconds = 0;
        return;
      case 'starting':
        this.phaseSeconds += gameSeconds;
        if (this.phaseSeconds < START_SECONDS) return;
        this.phase = 'drive';
        return;
      case 'drive':
        this.driveMinutes += gameMinutes;
        this.deps.car.advance(gameSeconds, secondsOfDay, this.deps.traffic());
        if (this.deps.car.parked) {
          this.phase = 'stopped';
          this.phaseSeconds = 0;
          return;
        }
        if (this.driveMinutes > MAX_DRIVE_GAME_MINUTES) this.finish();
        return;
      case 'stopped':
        this.phaseSeconds += gameSeconds;
        if (this.phaseSeconds < STOP_SECONDS) return;
        this.phase = 'exiting';
        this.phaseSeconds = 0;
        return;
      case 'exiting':
        this.phaseSeconds += gameSeconds;
        if (this.phaseSeconds < EXIT_SECONDS) return;
        this.beginFinalWalk();
        return;
      case 'to_target':
        // The walk from the driver's door to the destination door.
        this.walker?.advanceGameSeconds(gameSeconds);
        if (!this.walker || !this.walker.moving) this.finish();
        return;
    }
  }

  finish(): void {
    this.doneFlag = true;
  }

  private beginFinalWalk(): void {
    this.phase = 'to_target';
    const carSpot = parkedSpot(this.deps.car, this.deps.spots);
    const from = carSpot ? { ...carSpot.driverDoor } : { x: this.spot.x, z: this.spot.z };
    this.walker = this.walkToPoint(from, { x: this.spot.x, z: this.spot.z }, this.doorNode);
    if (!this.walker) this.finish();
  }

  /** Walk to a point, through the building doors when a solid world is present. */
  private walkToPoint(
    from: { x: number; z: number },
    to: { x: number; z: number },
    nodeId?: string,
  ): Walker | null {
    if (nodeId) {
      const walk = walkTo(this.deps.graph, from.x, from.z, nodeId, this.deps.gate, this.deps.solids);
      if (walk) return walk;
    }
    const waypoints = this.deps.solids
      ? waypointsFor(this.deps.solids, from, to)
      : [];
    return walkDirect(
      from,
      to,
      waypoints,
      this.deps.solids,
      this.deps.gate,
      'car_alex',
    );
  }
}
