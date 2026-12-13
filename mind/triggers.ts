// Trigger detection for the mind (instruction.md step 6.7): the LLM is only
// woken by something that matters — a need crossing a threshold, a plan block
// the sim could not run, an unexpected event, or someone speaking. Everything
// else is left to the utility AI, which is free.
//
// The budget and the cache also live here: LLM_CALL_BUDGET_PER_GAME_HOUR bounds
// how often the mind may spend a call, and a repeated situation in the same hour
// reuses its earlier decision instead of paying again.
// No Three.js, no DOM.

import type { ActionRequest } from '../sim/actions.ts';
import type { NeedKey, Needs } from '../sim/needs.ts';
import { NEED_KEYS } from '../sim/needs.ts';

/** Why the mind woke. Generic enough for Phase 8 to add speech and events. */
export type TriggerKind = 'need_threshold' | 'plan_blocked' | 'event' | 'speech';

export interface Trigger {
  kind: TriggerKind;
  /** Stable per-situation id; the decision cache keys on it. */
  key: string;
  /** One readable line the prompt shows as "Why now". */
  label: string;
}

/**
 * The default from `.env` (`LLM_CALL_BUDGET_PER_GAME_HOUR`). The worker is
 * browser code and cannot read server env vars, so the mind layer carries the
 * default here; the server-side value only guards a runaway loop.
 */
export const DEFAULT_CALL_BUDGET_PER_GAME_HOUR = 6;

export interface CallBudgetOptions {
  /** Calls allowed in one game hour. Default 6. */
  perGameHour?: number;
}

/**
 * A per-game-hour allowance. Each game hour gets a fresh bucket, so a burst of
 * triggers after a long sleep cannot spend the whole day's budget at once.
 */
export class CallBudget {
  readonly perGameHour: number;
  private bucket = -1;
  private used = 0;

  constructor(options: CallBudgetOptions = {}) {
    this.perGameHour = options.perGameHour ?? DEFAULT_CALL_BUDGET_PER_GAME_HOUR;
    if (!Number.isInteger(this.perGameHour) || this.perGameHour < 1) {
      throw new Error(`perGameHour must be a positive integer, got ${this.perGameHour}`);
    }
  }

  /** Take one call for the game hour holding `gameSeconds`; false when spent. */
  tryConsume(gameSeconds: number): boolean {
    const bucket = Math.floor(gameSeconds / 3600);
    if (bucket !== this.bucket) {
      this.bucket = bucket;
      this.used = 0;
    }
    if (this.used >= this.perGameHour) return false;
    this.used += 1;
    return true;
  }

  /** The game-hour index currently counted. */
  get hour(): number {
    return this.bucket;
  }

  /** Calls already spent in that hour. */
  get usedThisHour(): number {
    return this.used;
  }
}

/** Bounded FIFO cache: a repeated situation reuses its earlier decision. */
export class DecisionCache {
  private readonly max: number;
  private readonly items = new Map<string, ActionRequest>();

  constructor(max = 200) {
    if (!Number.isInteger(max) || max < 1) {
      throw new Error(`cache size must be a positive integer, got ${max}`);
    }
    this.max = max;
  }

  get size(): number {
    return this.items.size;
  }

  get(key: string): ActionRequest | undefined {
    return this.items.get(key);
  }

  set(key: string, request: ActionRequest): void {
    // Re-insert so the newest stays longest and eviction stays FIFO.
    this.items.delete(key);
    this.items.set(key, request);
    while (this.items.size > this.max) {
      const oldest = this.items.keys().next().value;
      if (oldest === undefined) break;
      this.items.delete(oldest);
    }
  }

  clear(): void {
    this.items.clear();
  }
}

/** A need crossed a threshold in the direction that matters. */
export function needTrigger(need: NeedKey, threshold: number): Trigger {
  return {
    kind: 'need_threshold',
    key: `need:${need}:${threshold}`,
    label: `${need} crossed ${threshold}`,
  };
}

/** The sim could not run the action it chose (closed place, bad target, …). */
export function planBlockedTrigger(request: ActionRequest): Trigger {
  return {
    kind: 'plan_blocked',
    key: `blocked:${request.kind}:${request.targetId ?? '-'}`,
    label: `could not ${request.kind}${request.targetId ? ` at ${request.targetId}` : ''}`,
  };
}

/** Someone spoke to the character (wired in Phase 8). */
export function speechTrigger(personId: string): Trigger {
  return { kind: 'speech', key: `speech:${personId}`, label: `${personId} spoke to you` };
}

/** Something happened to the character (step 10.6): a breakdown, a bill, a visitor. */
export function eventTrigger(text: string): Trigger {
  return { kind: 'event', key: `event:${text}`, label: text };
}

/** One threshold a need may cross. `below` means a low need is bad; `above`, high. */
export interface NeedTriggerSpec {
  need: NeedKey;
  threshold: number;
  direction: 'below' | 'above';
}

/** Basic needs falling too low, stress and money pressure rising as problems. */
export const DEFAULT_TRIGGER_SPECS: readonly NeedTriggerSpec[] = [
  { need: 'hunger', threshold: 30, direction: 'below' },
  { need: 'hunger', threshold: 20, direction: 'below' },
  { need: 'energy', threshold: 25, direction: 'below' },
  { need: 'bladder', threshold: 20, direction: 'below' },
  { need: 'hygiene', threshold: 20, direction: 'below' },
  { need: 'fun', threshold: 20, direction: 'below' },
  { need: 'social', threshold: 15, direction: 'below' },
  { need: 'stress', threshold: 70, direction: 'above' },
  { need: 'stress', threshold: 85, direction: 'above' },
  { need: 'money', threshold: 20, direction: 'below' },
];

/**
 * Fires once each time a need crosses a threshold, then stays quiet until the
 * need recovers across the line. The first update only records a baseline, so
 * starting a game with a low need does not immediately cost a call.
 */
export class NeedTriggerDetector {
  private readonly specs: readonly NeedTriggerSpec[];
  private prev: Record<NeedKey, number> | null = null;

  constructor(specs: readonly NeedTriggerSpec[] = DEFAULT_TRIGGER_SPECS) {
    this.specs = specs;
  }

  /** Forget the baseline (a new game), so nothing stale fires. */
  reset(): void {
    this.prev = null;
  }

  update(needs: Needs): Trigger[] {
    if (!this.prev) {
      const copy = {} as Record<NeedKey, number>;
      for (const key of NEED_KEYS) copy[key] = needs[key];
      this.prev = copy;
      return [];
    }
    const out: Trigger[] = [];
    for (const spec of this.specs) {
      const before = this.prev[spec.need];
      const after = needs[spec.need];
      const crossed =
        spec.direction === 'below'
          ? before > spec.threshold && after <= spec.threshold
          : before < spec.threshold && after >= spec.threshold;
      if (crossed) out.push(needTrigger(spec.need, spec.threshold));
    }
    // Update the baseline only after every spec saw the same "before" value, so
    // two thresholds on one need in one update each see the old value.
    for (const key of NEED_KEYS) this.prev[key] = needs[key];
    return out;
  }
}
