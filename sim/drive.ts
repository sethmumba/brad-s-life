// A `drive_to` trip (instruction.md step 5.4): walk to the parked car, drive the
// lane graph to the target location's parking bay, get out and walk to the
// location's door. One action in the brain and one line in the HUD, three legs
// in the sim. Deterministic and headless: no Three.js, no DOM.

import type { CarHandle, TrafficFeed } from './actions.ts';
import type { CollisionWorld } from './colliders.ts';
import type { Graph } from './graph.ts';
import type { LocationRegistry } from './location.ts';
import type { ParkingSpot } from './car.ts';
import { walkTo, Walker } from './walker.ts';
import type { CrossingGate, WalkerSnapshot } from './walker.ts';

/** How long a drive may run before the trip gives up and walks instead. */
const MAX_DRIVE_GAME_MINUTES = 180;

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

type Phase = 'to_car' | 'drive' | 'to_target';

/** Why a drive could not start; the caller then falls back to a plain walk. */
export class DriveUnavailable extends Error {}

export class DriveAction {
  readonly kind = 'drive_to' as const;
  readonly targetId: string;

  private phase: Phase = 'to_car';
  private walker: Walker | null = null;
  private driveMinutes = 0;
  private doneFlag = false;
  private readonly spot: ParkingSpot;
  private readonly doorNode: string;
  private readonly deps: DriveDeps;

  /**
   * Start the trip. Throws `DriveUnavailable` when the target has no bay, the
   * car is already out, or the map cannot route the legs.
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
    this.spot = spot;
    this.doorNode = door;
    // Walk to the sidewalk beside the bay the car stands in.
    const walk = this.walkFrom(body, spot.x, spot.z);
    if (!walk) throw new DriveUnavailable('cannot walk to the car');
    this.walker = walk;
  }

  get done(): boolean {
    return this.doneFlag;
  }

  get position(): { x: number; z: number } | null {
    if (this.phase === 'drive') {
      const pose = this.deps.car.pose();
      return { x: pose.x, z: pose.z };
    }
    const s = this.walker?.snapshot;
    return s ? { x: s.x, z: s.z } : null;
  }

  get bodySnapshot(): WalkerSnapshot | null {
    if (this.phase === 'drive') {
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
    if (this.phase === 'to_car') {
      this.walker?.advanceGameSeconds(gameMinutes * 60);
      if (!this.walker || this.walker.moving) return;
      if (!this.deps.car.driveToBay(this.spot.id)) {
        this.finish();
        return;
      }
      this.phase = 'drive';
      return;
    }
    if (this.phase === 'drive') {
      this.driveMinutes += gameMinutes;
      this.deps.car.advance(gameMinutes * 60, secondsOfDay, this.deps.traffic());
      if (this.deps.car.parked) {
        this.beginFinalWalk();
        return;
      }
      if (this.driveMinutes > MAX_DRIVE_GAME_MINUTES) this.finish();
      return;
    }
    // 'to_target': the walk from the bay to the door.
    this.walker?.advanceGameSeconds(gameMinutes * 60);
    if (!this.walker || !this.walker.moving) this.finish();
  }

  finish(): void {
    this.doneFlag = true;
  }

  private beginFinalWalk(): void {
    this.phase = 'to_target';
    this.walker = this.walkFrom(
      { x: this.spot.x, z: this.spot.z },
      this.spot.x,
      this.spot.z,
      this.doorNode,
    );
    if (!this.walker) this.finish();
  }

  /** Walk from a point to a named node, or (when unnamed) the nearest node. */
  private walkFrom(
    from: { x: number; z: number },
    nearX: number,
    nearZ: number,
    nodeId?: string,
  ): Walker | null {
    const target = nodeId ?? nearestNode(this.deps.graph, nearX, nearZ);
    return walkTo(this.deps.graph, from.x, from.z, target, this.deps.gate, this.deps.solids);
  }
}

/** The pedestrian node nearest a point, so a walk can start beside the car. */
function nearestNode(graph: Graph, x: number, z: number): string {
  const node = graph.nearest(x, z);
  if (!node) throw new DriveUnavailable('pedestrian graph is empty');
  return node.id;
}
