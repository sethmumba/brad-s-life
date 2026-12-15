// Fixed action list and their lifecycle (instruction.md step 3.4). No DOM, no
// Three.js: every action ticks deterministically headless.
//
// Two shapes:
//  - travel:   `go_to` / `drive_to` walk the body to a graph node (drive_to is
//              the same walk until the car exists in Step 5.4; it just costs
//              energy).
//  - use:      everything else needs a smart object in reach (fridge, bed, …)
//              or, for `talk_to`/`wait`, a fixed duration with no object.
//
// Effects on needs are proportional to game time, so a partial update applies
// part of the effect and `finish` leaves the state consistent.

import type { Graph } from './graph.ts';
import type { CollisionWorld } from './colliders.ts';
import { approachPoint, waypointsFor } from './colliders.ts';
import { NEED_KEYS, applyNeedEffects, moodFrom } from './needs.ts';
import type { NeedKey, Needs } from './needs.ts';
import { DEFAULT_REACH, distanceToObject } from './smart-objects.ts';
import type { Offer, SmartObjectRegistry } from './smart-objects.ts';
import type { CarSnapshot } from './traffic.ts';
import { Walker, walkDirect, walkTo } from './walker.ts';
import type { CrossingGate, WalkerSnapshot, WalkerState } from './walker.ts';

/** The fixed action list the LLM may choose from (never any other). */
export const ACTION_KINDS = [
  'go_to',
  'eat',
  'sleep',
  'shower',
  'use_toilet',
  'relax',
  'work',
  'talk_to',
  'drive_to',
  'buy',
  'fly',
  'heal',
  'exercise',
  'study',
  'pay_bills',
  'hike',
  'wait',
] as const;

export type ActionKind = (typeof ACTION_KINDS)[number];

export interface ActionRequest {
  kind: ActionKind;
  /** Graph node id (travel), smart object id (object actions) or person id. */
  targetId?: string;
}

export interface ActionContext {
  needs: Needs;
  registry: SmartObjectRegistry;
  graph: Graph;
  /** Where the body stands now. A walking body is on the graph. */
  body: { x: number; z: number };
  /** Optional crossing gate, so a walk waits at a red pedestrian light. */
  gate?: CrossingGate;
  /** Optional player car (step 5.4). Drives the lane graph; may be absent headless. */
  car?: CarHandle;
  /** Optional solid world (step F.2): a body never walks through a wall. */
  solids?: CollisionWorld;
}

/** What the agent needs from the car to move it; `sim/car.ts` provides it. */
export interface CarHandle {
  parked: boolean;
  parkedIn: string | null;
  driveToBay(bayId: string): boolean;
  advance(gameSeconds: number, secondsOfDay: number, others: readonly CarSnapshot[]): void;
  /** The car's current position, heading and speed. */
  pose(): {
    x: number;
    z: number;
    heading: number;
    speed: number;
    /** Which drive leg this is (F.4 rule 2); absent when parked. */
    leg?: 'pulling_out' | 'driving' | 'parking';
  };
}

/** Live traffic positions, so the player's car can queue behind real cars. */
export type TrafficFeed = () => readonly CarSnapshot[];

interface ActionDefinition {
  /** Use a smart object in reach that offers this. */
  offer?: Offer;
  /** Walk to the target graph node. */
  travel?: boolean;
  /** Fixed game minutes for actions with no object. */
  duration?: number;
  /** Continuous need change per game hour while the action runs. */
  perHour?: Partial<Record<NeedKey, number>>;
}

const DEFINITIONS: Record<ActionKind, ActionDefinition> = {
  go_to: { travel: true },
  drive_to: { travel: true, perHour: { energy: -4 } },
  eat: { offer: 'eat' },
  sleep: { offer: 'sleep' },
  shower: { offer: 'hygiene' },
  use_toilet: { offer: 'bladder' },
  relax: { offer: 'relax' },
  work: { offer: 'work' },
  buy: { offer: 'buy' },
  // The airport trip (step 10.3): check in and wait for a flight at the gate.
  fly: { offer: 'fly' },
  // Town services (step 10.4): the clinic, gym, library, bank and post office.
  heal: { offer: 'heal' },
  exercise: { offer: 'exercise' },
  study: { offer: 'study' },
  pay_bills: { offer: 'pay_bills' },
  // The weekend hike (step 10.5): out to the hills and up the trail.
  hike: { offer: 'hike' },
  // shortcut: "talk" has no person store until Phase 8, so any non-empty id runs
  talk_to: { duration: 20, perHour: { social: 40, stress: -20 } },
  wait: { duration: 30 },
};

/** Scale a need-effect table by a factor (e.g. fraction of the use time). */
function scaledEffects(
  effects: Partial<Record<NeedKey, number>>,
  factor: number,
): Partial<Record<NeedKey, number>> {
  const out: Partial<Record<NeedKey, number>> = {};
  for (const key of NEED_KEYS) {
    const value = effects[key];
    if (value !== undefined) out[key] = value * factor;
  }
  return out;
}

interface ActiveActionInit {
  kind: ActionKind;
  targetId?: string;
  needs: Needs;
  duration: number;
  effects: Partial<Record<NeedKey, number>>;
  perHour?: Partial<Record<NeedKey, number>>;
  walker: Walker | null;
  /** Restored from a save (step 7.6); fresh actions omit these. */
  progress?: number;
  started?: boolean;
  done?: boolean;
}

/** One action in progress, as plain data (step 7.6 saves resume mid-action). */
export interface ActionStateData {
  kind: ActionKind;
  targetId?: string;
  duration: number;
  effects: Partial<Record<NeedKey, number>>;
  perHour?: Partial<Record<NeedKey, number>>;
  walker: WalkerState | null;
  progress: number;
  started: boolean;
  done: boolean;
}

export class ActiveAction {
  readonly kind: ActionKind;
  readonly targetId: string | undefined;

  private readonly needs: Needs;
  private duration: number;
  private effects: Partial<Record<NeedKey, number>>;
  private perHour: Partial<Record<NeedKey, number>> | undefined;
  private walker: Walker | null;
  private progress = 0; // game minutes consumed of `duration`
  private startedFlag = false;
  private doneFlag = false;

  constructor(init: ActiveActionInit) {
    this.kind = init.kind;
    this.targetId = init.targetId;
    this.needs = init.needs;
    this.duration = init.duration;
    this.effects = init.effects;
    this.perHour = init.perHour;
    this.walker = init.walker;
    this.progress = init.progress ?? 0;
    this.startedFlag = init.started ?? false;
    this.doneFlag = init.done ?? false;
  }

  get done(): boolean {
    return this.doneFlag;
  }

  /** Where the body stands while a travel action runs, else null. */
  get position(): { x: number; z: number } | null {
    if (!this.walker) return null;
    const s = this.walker.snapshot;
    return { x: s.x, z: s.z };
  }

  /** True when a solid has stopped the walk (step F.2 rule 4). */
  get blocked(): boolean {
    return this.walker?.blocked ?? false;
  }

  /** Game minutes left before an object/timed action finishes (0 for travel). */
  get remainingMinutes(): number {
    if (this.walker || this.duration === 0) return 0;
    return Math.max(0, this.duration - this.progress);
  }

  /** Full body pose while a travel action runs (renderer heading/motion). */
  get bodySnapshot(): WalkerSnapshot | null {
    return this.walker ? this.walker.snapshot : null;
  }

  start(): void {
    if (this.startedFlag || this.doneFlag) return;
    this.startedFlag = true;
  }

  /** The action's plain-data state, for a save (step 7.6). */
  toState(): ActionStateData {
    return {
      kind: this.kind,
      ...(this.targetId === undefined ? {} : { targetId: this.targetId }),
      duration: this.duration,
      effects: { ...this.effects },
      ...(this.perHour === undefined ? {} : { perHour: { ...this.perHour } }),
      walker: this.walker ? this.walker.toState() : null,
      progress: this.progress,
      started: this.startedFlag,
      done: this.doneFlag,
    };
  }

  /** Rebuild an action from a save, keeping the walk's remaining route. */
  static restore(
    state: ActionStateData,
    needs: Needs,
    gate?: CrossingGate,
    solids?: CollisionWorld,
  ): ActiveAction {
    return new ActiveAction({
      kind: state.kind,
      ...(state.targetId === undefined ? {} : { targetId: state.targetId }),
      needs,
      duration: state.duration,
      effects: state.effects,
      ...(state.perHour === undefined ? {} : { perHour: state.perHour }),
      walker: state.walker ? Walker.restore(state.walker, gate, solids) : null,
      progress: state.progress,
      started: state.started,
      done: state.done,
    });
  }

  /** Advance by `gameMinutes` of game time, applying effects as it goes. */
  update(gameMinutes: number): void {
    if (!Number.isFinite(gameMinutes) || gameMinutes < 0) {
      throw new Error(`invalid action minutes: ${gameMinutes}`);
    }
    if (this.doneFlag || gameMinutes === 0) return;
    this.start();

    if (this.walker) {
      const usedSeconds = this.walker.advanceGameSeconds(gameMinutes * 60);
      if (this.perHour) {
        applyNeedEffects(this.needs, scaledEffects(this.perHour, usedSeconds / 3600));
      }
      if (!this.walker.moving) this.finish();
      return;
    }

    const elapsed = Math.min(gameMinutes, this.duration - this.progress);
    if (elapsed <= 0) {
      this.finish();
      return;
    }
    if (this.perHour) {
      applyNeedEffects(this.needs, scaledEffects(this.perHour, elapsed / 60));
    }
    if (this.duration > 0) {
      applyNeedEffects(this.needs, scaledEffects(this.effects, elapsed / this.duration));
    }
    this.progress += elapsed;
    if (this.progress >= this.duration) this.finish();
  }

  finish(): void {
    if (this.doneFlag) return;
    this.doneFlag = true;
    this.needs.mood = moodFrom(this.needs);
  }
}

/**
 * Resolve a request against the world and start it. Returns null when the
 * request cannot run now (unknown target, wrong object, out of reach), so the
 * caller (utility AI, Step 3.5) can pick something else instead of crashing.
 */
/**
 * The smart-object offer an action kind uses, so callers can ask the registry
 * which objects could serve it. Undefined for travel and timed actions.
 */
export function offerFor(kind: ActionKind): Offer | undefined {
  return DEFINITIONS[kind].offer;
}

/**
 * A `go_to` that walks straight to a smart object's approach point (just
 * outside its reach), used when an object action is chosen but the body is too
 * far away. There is no graph node for furniture, so this is a direct leg;
 * Step 4.1 replaces it with real entrances and indoor nodes.
 */
export function approachObjectAction(
  targetId: string,
  ctx: ActionContext,
): ActiveAction | null {
  const object = ctx.registry.get(targetId);
  if (!object) return null;
  const reach = object.reach ?? DEFAULT_REACH;
  const dx = ctx.body.x - object.position.x;
  const dz = ctx.body.z - object.position.z;
  const dist = Math.hypot(dx, dz);
  if (dist === 0) return null;

  // Stop just inside reach, on the line from the object to where the body is;
  // with a solid world, rotate to a clear side when that line lands in a wall.
  const stop = Math.max(0, reach - 0.2);
  const from = { x: ctx.body.x, z: ctx.body.z };
  const spot = ctx.solids
    ? (approachPoint(ctx.solids, object.position, from, stop) ?? {
        x: object.position.x + (dx / dist) * stop,
        z: object.position.z + (dz / dist) * stop,
      })
    : {
        x: object.position.x + (dx / dist) * stop,
        z: object.position.z + (dz / dist) * stop,
      };
  const walker = walkDirect(
    from,
    spot,
    ctx.solids ? waypointsFor(ctx.solids, from, spot) : [],
    ctx.solids,
    ctx.gate,
    targetId,
  );
  if (!walker) return null;
  return new ActiveAction({
    kind: 'go_to',
    targetId,
    needs: ctx.needs,
    duration: 0,
    effects: {},
    walker,
  });
}

/**
 * A direct `go_to` to a point that has no graph node (a building door, a piece
 * of furniture's approach spot), used when the map is too coarse to route.
 */
export function walkToPointAction(
  targetId: string,
  x: number,
  z: number,
  ctx: ActionContext,
): ActiveAction | null {
  const from = { x: ctx.body.x, z: ctx.body.z };
  const dist = Math.hypot(x - from.x, z - from.z);
  if (dist < 0.5) return null; // already there; a zero-length walk would loop
  const walker = walkDirect(
    from,
    { x, z },
    ctx.solids ? waypointsFor(ctx.solids, from, { x, z }) : [],
    ctx.solids,
    ctx.gate,
    targetId,
  );
  if (!walker) return null;
  return new ActiveAction({
    kind: 'go_to',
    targetId,
    needs: ctx.needs,
    duration: 0,
    effects: {},
    walker,
  });
}

export function beginAction(
  request: ActionRequest,
  ctx: ActionContext,
): ActiveAction | null {
  const def = DEFINITIONS[request.kind];
  const { x, z } = ctx.body;

  if (def.offer) {
    if (!request.targetId) return null;
    const object = ctx.registry.get(request.targetId);
    if (!object || !object.offers.includes(def.offer)) return null;
    const reach = object.reach ?? DEFAULT_REACH;
    if (distanceToObject(object, x, z) > reach) return null;
    return new ActiveAction({
      kind: request.kind,
      targetId: request.targetId,
      needs: ctx.needs,
      duration: object.useTime,
      effects: { ...object.effects },
      walker: null,
    });
  }

  if (def.travel) {
    if (!request.targetId || !ctx.graph.hasNode(request.targetId)) return null;
    const walker = walkTo(ctx.graph, x, z, request.targetId, ctx.gate, ctx.solids);
    if (!walker) return null;
    return new ActiveAction({
      kind: request.kind,
      targetId: request.targetId,
      needs: ctx.needs,
      duration: 0,
      effects: {},
      ...(def.perHour ? { perHour: def.perHour } : {}),
      walker,
    });
  }

  if (request.kind === 'talk_to' && !request.targetId) return null;
  return new ActiveAction({
    kind: request.kind,
    targetId: request.targetId,
    needs: ctx.needs,
    duration: def.duration ?? 0,
    effects: {},
    ...(def.perHour ? { perHour: def.perHour } : {}),
    walker: null,
  });
}
