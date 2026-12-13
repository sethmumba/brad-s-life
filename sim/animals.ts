// Tier-4 animals (instruction.md step 9.4, world.md §6): birds, ducks, cats and
// deer as small state machines. No LLM, no pathfinding, no Three.js, no DOM —
// they tick with the sim, are seeded so a run is reproducible, and freeze when
// the clock stops like everything else.
//
// Each species owns a habitat (a disc of ground or sky). Inside it an animal
// grazes, wanders, rests or sleeps, and flees anything that comes at it fast:
// a car above walking pace or a person too close. Flee is the only state that
// can take an animal outside its habitat; once the threat is gone it drifts
// back. Distant animals are not simulated at all — the habitats are all within
// sight of the streets the camera watches.

import type { ClockState } from './clock.ts';
import type { CarSnapshot } from './traffic.ts';
import { FEED_WINDOW_MINUTES, FARM_PADDOCKS } from './farm.ts';
import type { Paddock } from './farm.ts';
import { createRng } from './rng.ts';
import type { Rng } from './rng.ts';

export type AnimalSpecies =
  | 'bird'
  | 'duck'
  | 'cat'
  | 'deer'
  | 'rabbit'
  | 'fox'
  | 'cow'
  | 'sheep'
  | 'pig'
  | 'chicken';

/** Species that live in a farm paddock and are fed on a schedule (step 10.1). */
export type FarmAnimalSpecies = 'cow' | 'sheep' | 'pig' | 'chicken';

/** idle = standing about, wander = walking to a spot, graze = eating, sleep. */
export type AnimalActivity = 'idle' | 'wander' | 'graze' | 'sleep' | 'flee' | 'feed';

/** What the renderer needs each tick. */
export interface AnimalState {
  /** Stable per session, so the client can ease a body across ticks. */
  id: number;
  species: AnimalSpecies;
  x: number;
  /** Height off the ground: birds fly, the rest stand on it. */
  y: number;
  z: number;
  heading: number;
  activity: AnimalActivity;
  moving: boolean;
  /** Body size multiplier, so a whole herd is not one animal cloned. */
  scale: number;
}

/** Metres per real second at 1×, like the walker's pace. */
const SPEED: Record<AnimalSpecies, number> = {
  bird: 6,
  duck: 0.7,
  cat: 1.3,
  deer: 2,
  rabbit: 2.4,
  fox: 1.8,
  cow: 0.8,
  sheep: 1,
  pig: 1.1,
  chicken: 0.9,
};

/** Faster than a walk, slower than a car, so a flee reads as a bolt. */
const FLEE_SPEED: Record<AnimalSpecies, number> = {
  bird: 11,
  duck: 1.8,
  cat: 3.6,
  deer: 5.5,
  rabbit: 7,
  fox: 4.8,
  cow: 2.6,
  sheep: 3,
  pig: 3.2,
  chicken: 2.4,
};

/** A person inside this radius spooks the animal. */
const PERSON_SPOOK: Record<AnimalSpecies, number> = {
  bird: 9,
  duck: 5,
  cat: 3.5,
  deer: 12,
  rabbit: 7,
  fox: 10,
  cow: 4,
  sheep: 4.5,
  pig: 4,
  chicken: 3,
};

/** A car inside this radius, faster than a walking pace, spooks the animal. */
const CAR_SPOOK = 13;
const CAR_SPOOK_SPEED = 5;
/** How far a frightened animal runs before it settles, in metres. */
const FLEE_RUN = 16;

/** Ground the animals may not leave, whatever a flee target asks. */
const WORLD_LIMIT = 92;

interface Habitat {
  species: AnimalSpecies;
  centre: { x: number; z: number };
  radius: number;
  count: number;
  /** Height the species is drawn at (birds fly). */
  y: number;
  /** Night home and scheduled feeding, for a farm species (step 10.1). */
  barn?: { x: number; z: number };
  trough?: { x: number; z: number };
  feedHours?: readonly number[];
}

/**
 * Where each kind lives. The pond is the park's slab (13, 19); the birds work
 * the park sky; cats keep to the gardens north of the west row; deer, rabbits
 * and foxes live in the hillside woods north-east of town (step 10.5). Positions come from the map, not the models, and
 * every disc is clear of a building footprint and of the roads so nothing
 * grazes in the middle of Main Street.
 */
const WILDLIFE: readonly Habitat[] = [
  { species: 'bird', centre: { x: 20, z: 15 }, radius: 16, count: 12, y: 7 },
  { species: 'duck', centre: { x: 13, z: 19 }, radius: 3, count: 4, y: 0 },
  { species: 'cat', centre: { x: -62, z: -28 }, radius: 6, count: 3, y: 0 },
  // Woods east of the trail (step 10.5), clear of the footbridge and the trail.
  { species: 'deer', centre: { x: 66, z: -72 }, radius: 9, count: 4, y: 0 },
  { species: 'rabbit', centre: { x: 30, z: -64 }, radius: 7, count: 5, y: 0 },
  { species: 'fox', centre: { x: 58, z: -60 }, radius: 7, count: 2, y: 0 },
];

/** The livestock of the four farms, straight from the paddock data (10.1). */
function farmHabitats(): Habitat[] {
  return FARM_PADDOCKS.map((p: Paddock) => ({
    species: p.species,
    centre: p.centre,
    radius: p.radius,
    count: p.count,
    y: 0,
    barn: p.barn,
    trough: p.trough,
    feedHours: p.feedHours,
  }));
}

const HABITATS: readonly Habitat[] = [...WILDLIFE, ...farmHabitats()];

/** Activity weights: how often a species picks each quiet behaviour by day. */
const DAY_WEIGHTS: Record<
  AnimalSpecies,
  { graze: number; wander: number; idle: number }
> = {
  bird: { graze: 0, wander: 4, idle: 1 },
  duck: { graze: 3, wander: 2, idle: 1 },
  cat: { graze: 0, wander: 3, idle: 2 },
  deer: { graze: 3, wander: 2, idle: 1 },
  rabbit: { graze: 4, wander: 2, idle: 1 },
  fox: { graze: 1, wander: 4, idle: 2 },
  // Livestock graze most of the day and drift about the paddock between meals.
  cow: { graze: 4, wander: 1, idle: 1 },
  sheep: { graze: 4, wander: 2, idle: 1 },
  pig: { graze: 3, wander: 2, idle: 1 },
  chicken: { graze: 2, wander: 3, idle: 1 },
};

interface Animal {
  id: number;
  species: AnimalSpecies;
  habitat: Habitat;
  x: number;
  y: number;
  z: number;
  heading: number;
  activity: AnimalActivity;
  /** Game seconds left in the current activity. */
  remaining: number;
  targetX: number;
  targetZ: number;
  moving: boolean;
  scale: number;
  /** Set while walking to the barn at night, so it is not re-targeted. */
  headingHome: boolean;
}

function isNight(clock: ClockState): boolean {
  return clock.hour < 6 || clock.hour >= 21;
}

/** Minutes past midnight, so a feed window around an hour is a plain range. */
function minutesOfDay(clock: ClockState): number {
  return clock.hour * 60 + clock.minute;
}

/** True when the clock is inside one of the farm's feeding windows. */
function feedingTime(feedHours: readonly number[], clock: ClockState): boolean {
  const now = minutesOfDay(clock);
  return feedHours.some((hour) => {
    const start = hour * 60;
    return now >= start && now < start + FEED_WINDOW_MINUTES;
  });
}

/** Distance budget for this tick, from a metres-per-real-second speed. */
function budgetFor(speed: number, gameSeconds: number): number {
  return (speed / 60) * gameSeconds;
}

export class Animals {
  private readonly animals: Animal[] = [];
  private readonly rng: Rng;

  constructor(seed = 0xa419) {
    this.rng = createRng(seed);
    let id = 0;
    for (const habitat of HABITATS) {
      for (let i = 0; i < habitat.count; i += 1) {
        const spot = this.spotIn(habitat, habitat.radius);
        const animal: Animal = {
          id,
          species: habitat.species,
          habitat,
          x: spot.x,
          y: habitat.y,
          z: spot.z,
          heading: this.rng() * Math.PI * 2,
          activity: 'idle',
          remaining: 0,
          targetX: spot.x,
          targetZ: spot.z,
          moving: false,
          scale: 0.85 + this.rng() * 0.3,
          headingHome: false,
        };
        this.chooseQuietActivity(animal, false);
        this.animals.push(animal);
        id += 1;
      }
    }
  }

  /** A random point inside a habitat disc. */
  private spotIn(habitat: Habitat, radius: number): { x: number; z: number } {
    const angle = this.rng() * Math.PI * 2;
    const r = Math.sqrt(this.rng()) * radius;
    return {
      x: habitat.centre.x + Math.cos(angle) * r,
      z: habitat.centre.z + Math.sin(angle) * r,
    };
  }

  /** Pick a quiet activity so the animal is never yanked from one by a timer. */
  private chooseQuietActivity(animal: Animal, night: boolean): void {
    animal.headingHome = false;
    if (night && animal.species !== 'cat') {
      // A paddock animal sleeps in its barn, so head for it when night falls.
      if (animal.habitat.barn) {
        animal.activity = 'sleep';
        animal.remaining = 600;
        animal.targetX = animal.habitat.barn.x;
        animal.targetZ = animal.habitat.barn.z;
        animal.moving = true;
        animal.headingHome = true;
        return;
      }
      animal.activity = 'sleep';
      animal.remaining = 600;
      animal.moving = false;
      return;
    }
    const weights = DAY_WEIGHTS[animal.species];
    const roll = this.rng() * (weights.graze + weights.wander + weights.idle);
    let activity: AnimalActivity;
    if (roll < weights.graze) activity = 'graze';
    else if (roll < weights.graze + weights.wander) activity = 'wander';
    else activity = 'idle';
    animal.activity = activity;
    if (activity === 'graze') {
      // Nibble where it stands, drifting a little.
      const spot = this.spotIn(animal.habitat, 1.5);
      animal.targetX = spot.x;
      animal.targetZ = spot.z;
      animal.remaining = 12 + this.rng() * 18;
      animal.moving = false;
    } else if (activity === 'wander') {
      const spot = this.spotIn(animal.habitat, animal.habitat.radius);
      animal.targetX = spot.x;
      animal.targetZ = spot.z;
      animal.remaining = 30;
      animal.moving = true;
    } else {
      animal.remaining = 6 + this.rng() * 12;
      animal.moving = false;
    }
  }

  /** Nearest threat (person or fast car) inside a species' spook radius. */
  private threat(
    animal: Animal,
    person: { x: number; z: number },
    cars: readonly CarSnapshot[],
  ): { x: number; z: number } | null {
    let best: { x: number; z: number } | null = null;
    let bestDist = PERSON_SPOOK[animal.species];
    const toPerson = Math.hypot(person.x - animal.x, person.z - animal.z);
    if (toPerson < bestDist) {
      best = person;
      bestDist = toPerson;
    }
    for (const car of cars) {
      if (car.speed < CAR_SPOOK_SPEED) continue;
      const d = Math.hypot(car.x - animal.x, car.z - animal.z);
      if (d < CAR_SPOOK && d < bestDist) {
        best = car;
        bestDist = d;
      }
    }
    return best;
  }

  /** One sim tick. `person` is Alex; cars are the live traffic snapshot. */
  tick(
    gameSeconds: number,
    clock: ClockState,
    person: { x: number; z: number },
    cars: readonly CarSnapshot[],
  ): void {
    if (!Number.isFinite(gameSeconds) || gameSeconds < 0) {
      throw new Error(`invalid animal seconds: ${gameSeconds}`);
    }
    const night = isNight(clock);
    for (const animal of this.animals) {
      const threat = this.threat(animal, person, cars);
      if (threat) {
        // Bolt directly away. While the threat is still near, the bolt target
        // keeps moving ahead of it, so the animal stays a runaway.
        const dx = animal.x - threat.x;
        const dz = animal.z - threat.z;
        const d = Math.hypot(dx, dz);
        // Threat exactly on top of the animal: no direction to run from, so
        // pick one at random rather than stand still and be trampled.
        const ux = d > 0.01 ? dx / d : Math.cos(this.rng() * Math.PI * 2);
        const uz = d > 0.01 ? dz / d : Math.sin(this.rng() * Math.PI * 2);
        animal.activity = 'flee';
        animal.targetX = animal.x + ux * FLEE_RUN;
        animal.targetZ = animal.z + uz * FLEE_RUN;
        animal.moving = true;
      }
      if (animal.activity === 'flee') {
        // Run to the bolt target; if the threat is gone and the target is
        // reached, the scare is over and the animal picks a quiet activity.
        const arrived = !this.moveToward(
          animal,
          budgetFor(FLEE_SPEED[animal.species], gameSeconds),
        );
        if (arrived && !threat) this.chooseQuietActivity(animal, night);
        continue;
      }
      animal.remaining -= gameSeconds;
      // Farm animals are called to the trough on schedule (step 10.1), unless
      // it is night (they are asleep) or they are already eating there.
      if (
        animal.activity !== 'feed' &&
        animal.activity !== 'sleep' &&
        animal.habitat.trough &&
        animal.habitat.feedHours &&
        !night &&
        feedingTime(animal.habitat.feedHours, clock)
      ) {
        animal.activity = 'feed';
        animal.targetX = animal.habitat.trough.x;
        animal.targetZ = animal.habitat.trough.z;
        animal.moving = true;
      }
      if (animal.activity === 'feed') {
        const trough = animal.habitat.trough!;
        const arrived = !this.moveToward(
          animal,
          budgetFor(SPEED[animal.species], gameSeconds),
        );
        if (arrived) {
          // Stand at the trough and chew until the window closes.
          animal.x = trough.x + (this.rng() - 0.5) * 1.4;
          animal.z = trough.z + (this.rng() - 0.5) * 1.4;
          animal.moving = false;
          if (!feedingTime(animal.habitat.feedHours!, clock)) {
            this.chooseQuietActivity(animal, night);
          }
        }
        continue;
      }
      if (animal.activity === 'sleep') {
        // A barn animal walks home, then rests once it arrives.
        if (animal.headingHome) {
          if (this.moveToward(animal, budgetFor(SPEED[animal.species], gameSeconds))) {
            animal.headingHome = false;
            animal.moving = false;
            animal.remaining = 600;
          }
          if (night) continue;
        }
        animal.moving = false;
        if (!night || animal.remaining <= 0) this.chooseQuietActivity(animal, night);
        continue;
      }
      if (animal.activity === 'wander') {
        this.moveToward(animal, budgetFor(SPEED[animal.species], gameSeconds));
        if (animal.remaining <= 0) this.chooseQuietActivity(animal, night);
        continue;
      }
      // idle or graze: stand about, then pick something else.
      animal.moving = false;
      if (animal.remaining <= 0) this.chooseQuietActivity(animal, night);
    }
  }

  /** Move toward the target by this tick's budget. Returns true on arrival. */
  private moveToward(animal: Animal, budget: number): boolean {
    const dx = animal.targetX - animal.x;
    const dz = animal.targetZ - animal.z;
    const d = Math.hypot(dx, dz);
    let arrived = false;
    if (d <= budget) {
      animal.x = animal.targetX;
      animal.z = animal.targetZ;
      animal.moving = false;
      arrived = true;
      // Arrived on a wander: linger a moment, then choose again.
      if (animal.activity === 'wander') animal.remaining = Math.min(animal.remaining, 2);
    } else {
      animal.x += (dx / d) * budget;
      animal.z += (dz / d) * budget;
      animal.heading = Math.atan2(dx, dz);
      animal.moving = true;
    }
    animal.x = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, animal.x));
    animal.z = Math.min(WORLD_LIMIT, Math.max(-WORLD_LIMIT, animal.z));
    // Paddock animals stay in their field, so a wander never strays into the
    // farmhouse. Wandering between the barn and the trough is what the radius
    // already allows.
    if (animal.habitat.barn) this.keepInPaddock(animal);
    // Birds bob gently while they fly; nothing else leaves the ground.
    animal.y =
      animal.species === 'bird'
        ? animal.habitat.y + Math.sin(animal.x * 0.6) * 0.4
        : animal.habitat.y;
    return arrived;
  }

  /** Fold a paddock animal back inside its disc, keeping it off the exact edge.
   *  The barn and the trough are deliberately outside the grazing disc, so a
   *  move aimed at either is allowed out. */
  private keepInPaddock(animal: Animal): void {
    const habitat = animal.habitat;
    for (const spot of [habitat.barn, habitat.trough]) {
      if (spot && Math.hypot(spot.x - animal.targetX, spot.z - animal.targetZ) < 0.5) {
        return;
      }
    }
    const { centre, radius } = habitat;
    const dx = animal.x - centre.x;
    const dz = animal.z - centre.z;
    const d = Math.hypot(dx, dz);
    if (d <= radius) return;
    const nx = d > 0.01 ? dx / d : 1;
    const nz = d > 0.01 ? dz / d : 0;
    animal.x = centre.x + nx * radius;
    animal.z = centre.z + nz * radius;
  }

  /** Snapshot into the caller's array, so a tick allocates nothing new. */
  snapshot(out: AnimalState[]): AnimalState[] {
    out.length = this.animals.length;
    for (let i = 0; i < this.animals.length; i += 1) {
      const a = this.animals[i]!;
      const slot = out[i];
      if (slot) {
        slot.id = a.id;
        slot.species = a.species;
        slot.x = a.x;
        slot.y = a.y;
        slot.z = a.z;
        slot.heading = a.heading;
        slot.activity = a.activity;
        slot.moving = a.moving;
        slot.scale = a.scale;
      } else {
        out[i] = {
          id: a.id,
          species: a.species,
          x: a.x,
          y: a.y,
          z: a.z,
          heading: a.heading,
          activity: a.activity,
          moving: a.moving,
          scale: a.scale,
        };
      }
    }
    return out;
  }

  get count(): number {
    return this.animals.length;
  }

  /** How many are fleeing right now, for checks and the HUD. */
  get fleeing(): number {
    let n = 0;
    for (const a of this.animals) if (a.activity === 'flee') n += 1;
    return n;
  }

  /** Drop every animal back to its habitat (a new game). */
  clear(): void {
    for (const animal of this.animals) {
      const spot = this.spotIn(animal.habitat, animal.habitat.radius);
      animal.x = spot.x;
      animal.z = spot.z;
      animal.y = animal.habitat.y;
      animal.activity = 'idle';
      animal.moving = false;
      animal.headingHome = false;
      this.chooseQuietActivity(animal, false);
    }
  }
}

/** How many of each species a world has, for tests and the HUD. */
export function animalCountBySpecies(): Record<AnimalSpecies, number> {
  const out: Record<AnimalSpecies, number> = {
    bird: 0,
    duck: 0,
    cat: 0,
    deer: 0,
    rabbit: 0,
    fox: 0,
    cow: 0,
    sheep: 0,
    pig: 0,
    chicken: 0,
  };
  for (const habitat of HABITATS) out[habitat.species] += habitat.count;
  return out;
}
