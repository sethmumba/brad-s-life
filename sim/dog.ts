// Biscuit the dog (instruction.md step 8.7). A Tier-4 animal: a state machine
// only — no LLM, no pathfinding, no DOM, no Three.js — so he ticks beside the
// rest of the sim and stays deterministic.
//
// Biscuit follows Alex whenever Alex walks, wanders near the house otherwise,
// eats from his bowl when hungry, and takes himself to the park when he has been
// cooped up too long. Following is what keeps his walk urge down, so the
// walk-the-dog routine is simply "Alex goes for his walk and the dog comes
// along" — the walk benefits both of them.

import type { Rng } from './rng.ts';

export const DOG_ID = 'biscuit';
export const DOG_NAME = 'Biscuit';

export type DogMood = 'rest' | 'wander' | 'follow' | 'seek' | 'eat' | 'walk';

export interface DogNeeds {
  /** 100 = fed, 0 = ravenous. */
  fullness: number;
  /** 0 = happy, 100 = desperate for a walk. */
  walkUrge: number;
}

export interface DogContext {
  /** Where Alex stands and whether he is walking. */
  owner: { x: number; z: number; moving: boolean };
  /** The front door, so wandering stays in the garden. */
  home: { x: number; z: number };
  /** The food bowl. */
  bowl: { x: number; z: number };
  /** The park gate, the destination of an outing. */
  park: { x: number; z: number };
  /**
   * Take one meal from the household pantry for the bowl. False when there is
   * nothing left, so a hungry dog with an empty larder stays hungry and the
   * shopping errand stays Alex's problem (step 8.7).
   */
  takeMeal: () => boolean;
}

/** A trot, a little faster than a person walks. */
export const DOG_SPEED_M_PER_REAL_SECOND = 2.6;
/** Biscuit keeps this far behind Alex. */
export const DOG_FOLLOW_GAP = 2.2;
const WANDER_RADIUS = 6;
const WANDER_EVERY_MINUTES = 10;
const WANDER_SPEED = 0.6;
const EAT_BELOW = 25;
const EAT_UNTIL = 85;
const WALK_ABOVE = 70;
const BOWL_REACH = 1.2;
const PARK_REACH = 2.5;
const ARRIVE_REACH = 1.2;

// Per game hour.
const FULLNESS_DECAY = 4;
const WALK_URGE_RISE = 6;
/** Following Alex or heading out is a walk; it settles the urge. */
const WALK_URGE_RELIEF = 22;
/** A bowl meal is eaten in a few minutes, not sipped all afternoon. */
const EAT_RATE = 600;

/** The walker's pace uses the same real-time conversion (sim/walker.ts). */
const METRES_PER_GAME_SECOND = DOG_SPEED_M_PER_REAL_SECOND / 60;

export const DOG_START: DogNeeds = { fullness: 70, walkUrge: 20 };

/** Biscuit's bowl: in the front garden, just south of the front door. */
export function dogBowlPosition(door: { x: number; z: number }): { x: number; z: number } {
  return { x: door.x + 2.2, z: door.z + 1.8 };
}


function clamp01to100(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/** What the renderer needs each tick (step 8.7). */
export interface DogState {
  id: string;
  name: string;
  x: number;
  z: number;
  heading: number;
  moving: boolean;
  mood: DogMood;
}

export class Dog {
  readonly needs: DogNeeds;
  private x: number;
  private z: number;
  private headingValue = 0;
  private moodValue: DogMood = 'rest';
  private targetX: number;
  private targetZ: number;
  private movingValue = false;
  private wanderMinutes = WANDER_EVERY_MINUTES;
  /** True once an outing has reached the park, so one trip relieves once. */
  private walkedOut = false;
  private readonly rng: Rng;

  constructor(start: { x: number; z: number }, rng: Rng, needs: DogNeeds = { ...DOG_START }) {
    this.x = start.x;
    this.z = start.z;
    this.targetX = start.x;
    this.targetZ = start.z;
    this.needs = { ...needs };
    this.rng = rng;
  }

  get mood(): DogMood {
    return this.moodValue;
  }

  /** Back to the garden with a fresh day's needs (a new game). */
  restore(at: { x: number; z: number }): void {
    this.x = at.x;
    this.z = at.z;
    this.targetX = at.x;
    this.targetZ = at.z;
    this.headingValue = 0;
    this.moodValue = 'rest';
    this.movingValue = false;
    this.wanderMinutes = WANDER_EVERY_MINUTES;
    this.walkedOut = false;
    this.needs.fullness = DOG_START.fullness;
    this.needs.walkUrge = DOG_START.walkUrge;
  }

  get position(): { x: number; z: number } {
    return { x: this.x, z: this.z };
  }

  get heading(): number {
    return this.headingValue;
  }

  snapshot(): DogState {
    return {
      id: DOG_ID,
      name: DOG_NAME,
      x: this.x,
      z: this.z,
      heading: this.headingValue,
      moving: this.movingValue,
      mood: this.moodValue,
    };
  }

  /** One tick of the dog's own life. */
  tick(gameMinutes: number, ctx: DogContext): void {
    if (!Number.isFinite(gameMinutes) || gameMinutes < 0) {
      throw new Error(`invalid dog minutes: ${gameMinutes}`);
    }
    const hours = gameMinutes / 60;
    this.needs.fullness = clamp01to100(this.needs.fullness - FULLNESS_DECAY * hours);
    this.needs.walkUrge = clamp01to100(this.needs.walkUrge + WALK_URGE_RISE * hours);

    const dist = (p: { x: number; z: number }): number =>
      Math.hypot(p.x - this.x, p.z - this.z);
    const toBowl = dist(ctx.bowl);
    const toOwner = dist(ctx.owner);
    const toPark = dist(ctx.park);

    // Eating wins: a hungry dog stops what he is doing and heads for the bowl.
    if (this.moodValue !== 'seek' && this.moodValue !== 'eat' && this.needs.fullness < EAT_BELOW) {
      this.moodValue = 'seek';
    }
    if (this.moodValue === 'seek' && toBowl <= BOWL_REACH) {
      // One meal from the pantry fills the bowl; an empty larder leaves him
      // hungry, and restocking stays Alex's problem.
      this.moodValue = ctx.takeMeal() ? 'eat' : 'rest';
      this.movingValue = false;
      if (this.moodValue === 'rest') return;
    }
    if (this.moodValue === 'eat') {
      this.needs.fullness = clamp01to100(this.needs.fullness + EAT_RATE * hours);
      this.movingValue = false;
      if (this.needs.fullness >= EAT_UNTIL) this.moodValue = 'rest';
      return;
    }
    if (this.moodValue === 'seek') {
      this.moveToward(ctx.bowl.x, ctx.bowl.z, gameMinutes * 60, 1);
      this.settleWalkUrge(hours);
      return;
    }

    // Following Alex on his own walk is the dog's favourite thing, and it is
    // what keeps the walk urge down, so it beats any outing of his own.
    if (ctx.owner.moving && this.moodValue !== 'walk') {
      this.moodValue = 'follow';
      if (toOwner > DOG_FOLLOW_GAP) {
        // Aim for a spot a pace behind Alex, so Biscuit trots at heel rather
        // than standing on his feet: stay on the line from Alex to the dog.
        const ux = (this.x - ctx.owner.x) / toOwner;
        const uz = (this.z - ctx.owner.z) / toOwner;
        this.moveToward(
          ctx.owner.x + ux * DOG_FOLLOW_GAP,
          ctx.owner.z + uz * DOG_FOLLOW_GAP,
          gameMinutes * 60,
          1,
        );
        this.settleWalkUrge(hours);
      } else {
        this.movingValue = false;
      }
      return;
    }

    if (this.needs.walkUrge >= WALK_ABOVE) {
      if (toPark <= PARK_REACH) {
        this.moodValue = 'wander';
        this.movingValue = false;
        if (!this.walkedOut) {
          this.walkedOut = true;
          this.needs.walkUrge = clamp01to100(this.needs.walkUrge - 25);
        }
        return;
      }
      this.moodValue = 'walk';
      this.moveToward(ctx.park.x, ctx.park.z, gameMinutes * 60, 1);
      this.settleWalkUrge(hours);
      return;
    }
    this.walkedOut = false;

    // Nothing to do: potter about the garden, pausing between trips.
    if (this.moodValue === 'wander') {
      this.moveToward(this.targetX, this.targetZ, gameMinutes * 60, WANDER_SPEED);
      if (Math.hypot(this.targetX - this.x, this.targetZ - this.z) <= ARRIVE_REACH) {
        this.moodValue = 'rest';
        this.movingValue = false;
        this.wanderMinutes = WANDER_EVERY_MINUTES;
      }
      return;
    }
    this.movingValue = false;
    this.moodValue = 'rest';
    this.wanderMinutes -= gameMinutes;
    if (this.wanderMinutes > 0) return;
    this.wanderMinutes = 0;
    this.targetX = ctx.home.x + (this.rng() * 2 - 1) * WANDER_RADIUS;
    this.targetZ = ctx.home.z + (this.rng() * 2 - 1) * WANDER_RADIUS;
    this.moodValue = 'wander';
    this.moveToward(this.targetX, this.targetZ, gameMinutes * 60, WANDER_SPEED);
  }

  private settleWalkUrge(hours: number): void {
    this.needs.walkUrge = clamp01to100(this.needs.walkUrge - WALK_URGE_RELIEF * hours);
  }

  /** Move toward a point by this tick's distance budget, stopping on arrival. */
  private moveToward(tx: number, tz: number, gameSeconds: number, speedScale: number): void {
    const budget = METRES_PER_GAME_SECOND * gameSeconds * speedScale;
    const dx = tx - this.x;
    const dz = tz - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= budget) {
      // Do not overshoot a follow target: stop at the gap, not on top of Alex.
      this.x = tx;
      this.z = tz;
      this.movingValue = dist > 0.05 && budget > 0;
      if (dist > 0.05) this.headingValue = Math.atan2(dx, dz);
    } else {
      this.x += (dx / dist) * budget;
      this.z += (dz / dist) * budget;
      this.headingValue = Math.atan2(dx, dz);
      this.movingValue = true;
    }
    // Never leave the map, whatever the state machine asks for.
    this.x = Math.min(95, Math.max(-95, this.x));
    this.z = Math.min(95, Math.max(-95, this.z));
  }
}
