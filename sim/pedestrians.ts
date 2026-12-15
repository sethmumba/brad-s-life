// Tier-3 pedestrians (instruction.md step 9.2, world.md §5).
//
// Unnamed people walking the pedestrian graph around Alex. Far away nobody is
// simulated (step 9.1 already turns a distant town into numbers per place);
// near Alex a small pool walks between graph nodes, appearing in the fog and
// vanishing behind him. The mix follows the clock: commuters at rush hour,
// shoppers and prams at midday, almost nobody at 03:00.
//
// A pedestrian is a Walker plus a role — no LLM, no pathfinding memory, no
// Three.js. One seeded RNG makes every spawn and reroute reproducible.

import type { ClockState } from './clock.ts';
import type { CollisionWorld } from './colliders.ts';
import type { Graph } from './graph.ts';
import { weatherCrowdFactor } from './weather.ts';
import type { WeatherState } from './weather.ts';
import { createRng } from './rng.ts';
import type { Rng } from './rng.ts';
import { Walker, walkTo } from './walker.ts';

export type PedestrianRole = 'commuter' | 'shopper' | 'schoolchild' | 'stroller';

export const PEDESTRIAN_ROLES: readonly PedestrianRole[] = [
  'commuter',
  'shopper',
  'schoolchild',
  'stroller',
];

/** One walking person, as the renderer needs them (step 9.2). */
export interface PedestrianState {
  /** Stable per session, so the client can interpolate a body across ticks. */
  id: number;
  role: PedestrianRole;
  x: number;
  z: number;
  heading: number;
  moving: boolean;
  /** 0..5 clothing slot, indexing the renderer's shared colours. */
  colour: number;
}

/** Bodies drawn at once; more would cost nothing but would not read as a town. */
export const MAX_PEDESTRIANS_VISIBLE = 24;
/** Nobody spawns closer than this, so people emerge from the fog. */
export const PEDESTRIAN_SPAWN_NEAR = 25;
/** Nobody spawns further than this, or they are never seen at all. */
export const PEDESTRIAN_SPAWN_FAR = 60;
/** A pedestrian further than this from Alex is removed and forgotten. */
export const PEDESTRIAN_DESPAWN_METRES = 75;

/** Stride multiplier per role: children hurry, prams dawdle. */
const ROLE_SPEED: Record<PedestrianRole, number> = {
  commuter: 1.1,
  shopper: 0.95,
  schoolchild: 1.2,
  stroller: 0.75,
};

/**
 * How many pedestrians the streets hold at this hour, before the cap. Bad
 * weather thins the crowd (step 9.5), so a rainy rush hour is quieter.
 */
export function pedestrianTargetCount(clock: ClockState, weather?: WeatherState): number {
  const t = clock.hour + clock.minute / 60;
  const weekend = clock.weekday >= 5;
  const rush = (t >= 7 && t < 9.5) || (t >= 16 && t < 18.5);
  const hourly = !weekend && rush ? 20 : t < 6 || t >= 22 ? 3 : weekend ? (t < 9 || t >= 20 ? 6 : 12) : 10;
  return Math.round(hourly * weatherCrowdFactor(weather));
}

/** Relative how-often each role appears at this hour (0 = never). */
export function pedestrianRoleWeights(
  clock: ClockState,
): Record<PedestrianRole, number> {
  const t = clock.hour + clock.minute / 60;
  const weekend = clock.weekday >= 5;
  const rush = (t >= 7 && t < 9.5) || (t >= 16 && t < 18.5);
  if (!weekend && rush) {
    return { commuter: 7, shopper: 2, schoolchild: 2, stroller: 0 };
  }
  if (!weekend && t >= 8.5 && t < 15.5) {
    return { commuter: 2, shopper: 4, schoolchild: 0, stroller: 2 };
  }
  if (weekend) {
    return t < 9 || t >= 20
      ? { commuter: 2, shopper: 2, schoolchild: 0, stroller: 1 }
      : { commuter: 1, shopper: 4, schoolchild: 0, stroller: 4 };
  }
  if (t < 6 || t >= 22) {
    return { commuter: 3, shopper: 0, schoolchild: 0, stroller: 0 };
  }
  return { commuter: 3, shopper: 3, schoolchild: 1, stroller: 1 };
}

interface Pedestrian {
  id: number;
  role: PedestrianRole;
  walker: Walker;
  speed: number;
  colour: number;
}

/**
 * A small pool of walkers that follows Alex around town. `tick` spawns, moves
 * and removes people; `snapshot` hands the renderer plain data. No method
 * throws for ordinary input, so a sparse map cannot break the tick.
 */
export class PedestrianCrowd {
  private readonly graph: Graph;
  private readonly rng: Rng;
  private readonly max: number;
  /** Optional solids, so a wandering pedestrian never walks through a house. */
  private readonly world: CollisionWorld | undefined;
  private readonly people: Pedestrian[] = [];
  private nextId = 1;

  constructor(
    graph: Graph,
    seed = 0x9ed2,
    max = MAX_PEDESTRIANS_VISIBLE,
    world?: CollisionWorld,
  ) {
    this.graph = graph;
    this.rng = createRng(seed);
    this.max = max;
    this.world = world;
  }

  get count(): number {
    return this.people.length;
  }

  /** Forget everyone (a new game): the next tick repopulates from the seed. */
  clear(): void {
    this.people.length = 0;
  }

  /**
   * One sim tick. `gameSeconds` is game time passed this tick (already scaled
   * by the clock speed); `focus` is Alex, who decides who is near enough to
   * simulate and draw.
   */
  tick(
    gameSeconds: number,
    focus: { x: number; z: number },
    clock: ClockState,
    weather?: WeatherState,
  ): void {
    if (gameSeconds > 0) {
      for (let i = this.people.length - 1; i >= 0; i -= 1) {
        const ped = this.people[i]!;
        ped.walker.advanceGameSeconds(gameSeconds * ped.speed);
        const snap = ped.walker.snapshot;
        if (
          Math.hypot(snap.x - focus.x, snap.z - focus.z) >
          PEDESTRIAN_DESPAWN_METRES
        ) {
          this.people.splice(i, 1);
          continue;
        }
        // Arrived: pick another node and keep walking, so nobody stands still.
        if (!ped.walker.moving) this.reroute(ped);
      }
    }
    this.spawnUpTo(focus, clock, weather);
  }

  /** Fill the renderer's array; reuses it so a per-tick call allocates no array. */
  snapshot(out: PedestrianState[]): PedestrianState[] {
    out.length = this.people.length;
    for (let i = 0; i < this.people.length; i += 1) {
      const ped = this.people[i]!;
      const s = ped.walker.snapshot;
      out[i] = {
        id: ped.id,
        role: ped.role,
        x: s.x,
        z: s.z,
        heading: s.heading,
        moving: s.moving,
        colour: ped.colour,
      };
    }
    return out;
  }

  private spawnUpTo(
    focus: { x: number; z: number },
    clock: ClockState,
    weather?: WeatherState,
  ): void {
    const target = Math.min(this.max, pedestrianTargetCount(clock, weather));
    // Weather can cut the target under the current head count; shed the extras
    // now rather than wait for them to walk out of range.
    while (this.people.length > target) this.people.pop();
    if (this.people.length >= target) return;
    const candidates = this.graph.nodes().filter((node) => {
      const d = Math.hypot(node.x - focus.x, node.z - focus.z);
      return d >= PEDESTRIAN_SPAWN_NEAR && d <= PEDESTRIAN_SPAWN_FAR;
    });
    if (candidates.length === 0) return;
    // One person per tick at most, so a crowd fades in rather than popping.
    const node = candidates[Math.floor(this.rng() * candidates.length)]!;
    const walker = this.routeFrom(node.x, node.z);
    if (!walker) return;
    const role = this.pickRole(clock);
    this.people.push({
      id: this.nextId,
      role,
      walker,
      speed: ROLE_SPEED[role],
      colour: Math.floor(this.rng() * 6) % 6,
    });
    this.nextId += 1;
  }

  /** Another destination for someone who just reached theirs. */
  private reroute(ped: Pedestrian): void {
    const snap = ped.walker.snapshot;
    const walker = this.routeFrom(snap.x, snap.z);
    if (walker) ped.walker = walker;
  }

  /** A walk from a spot to a random other node 12–80 m away on the graph. */
  private routeFrom(x: number, z: number): Walker | null {
    const options = this.graph.nodes().filter((node) => {
      const d = Math.hypot(node.x - x, node.z - z);
      return d >= 12 && d <= 80;
    });
    if (options.length === 0) return null;
    const dest = options[Math.floor(this.rng() * options.length)]!;
    return walkTo(this.graph, x, z, dest.id, undefined, this.world);
  }

  private pickRole(clock: ClockState): PedestrianRole {
    const weights = pedestrianRoleWeights(clock);
    let total = 0;
    for (const role of PEDESTRIAN_ROLES) total += weights[role];
    let r = this.rng() * total;
    for (const role of PEDESTRIAN_ROLES) {
      r -= weights[role];
      if (r <= 0) return role;
    }
    return 'commuter';
  }
}
