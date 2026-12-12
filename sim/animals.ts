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
import { createRng } from './rng.ts';
import type { Rng } from './rng.ts';

export type AnimalSpecies = 'bird' | 'duck' | 'cat' | 'deer';

/** idle = standing about, wander = walking to a spot, graze = eating, sleep. */
export type AnimalActivity = 'idle' | 'wander' | 'graze' | 'sleep' | 'flee';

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
};

/** Faster than a walk, slower than a car, so a flee reads as a bolt. */
const FLEE_SPEED: Record<AnimalSpecies, number> = {
  bird: 11,
  duck: 1.8,
  cat: 3.6,
  deer: 5.5,
};

/** A person inside this radius spooks the animal. */
const PERSON_SPOOK: Record<AnimalSpecies, number> = {
  bird: 9,
  duck: 5,
  cat: 3.5,
  deer: 12,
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
}

/**
 * Where each kind lives. The pond is the park's slab (13, 19); the birds work
 * the park sky; cats keep to the gardens north of the west row; deer graze the
 * field east of the school. Positions come from the map, not the models, and
 * every disc is clear of a building footprint and of the roads so nothing
 * grazes in the middle of Main Street.
 */
const HABITATS: readonly Habitat[] = [
  { species: 'bird', centre: { x: 20, z: 15 }, radius: 16, count: 12, y: 7 },
  { species: 'duck', centre: { x: 13, z: 19 }, radius: 3, count: 4, y: 0 },
  { species: 'cat', centre: { x: -62, z: -28 }, radius: 6, count: 3, y: 0 },
  { species: 'deer', centre: { x: 72, z: -22 }, radius: 8, count: 4, y: 0 },
];

/** Activity weights: how often a species picks each quiet behaviour by day. */
const DAY_WEIGHTS: Record<
  AnimalSpecies,
  { graze: number; wander: number; idle: number }
> = {
  bird: { graze: 0, wander: 4, idle: 1 },
  duck: { graze: 3, wander: 2, idle: 1 },
  cat: { graze: 0, wander: 3, idle: 2 },
  deer: { graze: 3, wander: 2, idle: 1 },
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
}

function isNight(clock: ClockState): boolean {
  return clock.hour < 6 || clock.hour >= 21;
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
    if (night && animal.species !== 'cat') {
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
      if (animal.activity === 'sleep') {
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
    // Birds bob gently while they fly; nothing else leaves the ground.
    animal.y =
      animal.species === 'bird'
        ? animal.habitat.y + Math.sin(animal.x * 0.6) * 0.4
        : animal.habitat.y;
    return arrived;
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
  };
  for (const habitat of HABITATS) out[habitat.species] += habitat.count;
  return out;
}
