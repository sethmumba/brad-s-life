// Trigger-based decisions (instruction.md step 6.7): when a trigger fires, the
// mind asks the LLM for ONE next action, validates it, and hands it to the sim
// queue. Every path ends in a usable answer or nothing: a slow, failing or
// invalid reply simply leaves the utility AI in charge.
// No Three.js, no DOM.

import type { ActionRequest } from '../sim/actions.ts';
import type { LLMClient } from './llm.ts';
import { LLMError } from './llm.ts';
import { buildPrompt, promptText } from './prompt.ts';
import type { BuiltPrompt } from './prompt.ts';
import type { PlanInput } from './planner.ts';
import { validateReply } from './validator.ts';
import type { RejectReason } from './validator.ts';
import { CallBudget, DecisionCache } from './triggers.ts';
import type { CallBudgetOptions, Trigger } from './triggers.ts';
import { withWatchdog } from './watchdog.ts';

/** The outer deadline is a margin above the client's own timeout. */
const WATCHDOG_MARGIN_MS = 2000;
export const DEFAULT_DECISION_TIMEOUT_MS = 20000;

/** Where an answer came from; the debug UI and the tests both read it. */
export type DecisionSource = 'llm' | 'cache' | 'budget' | 'fallback';

export interface DecisionOutcome {
  /** The action to queue, or null when the mind stays out of the way. */
  request: ActionRequest | null;
  source: DecisionSource;
  /** Why there is no LLM answer, when there is none. */
  reason?: RejectReason | LLMError['kind'] | 'timeout' | 'budget';
  promptTokens?: number;
  /** The full prompt text that was sent, for the brain inspector (step 6.9). */
  prompt?: string;
  rawReply?: string;
  latencyMs?: number;
}

export interface DecisionInput extends PlanInput {
  /** The trigger that woke the mind; shown in the prompt as "Why now". */
  trigger: Trigger;
}

export interface DecisionOptions {
  timeoutMs?: number;
  tokenBudget?: number;
  maxOutputTokens?: number;
}

/** Build the one-action prompt for a trigger. */
export function buildDecisionPrompt(
  input: DecisionInput,
  tokenBudget?: number,
): BuiltPrompt {
  return buildPrompt({
    task: 'decide',
    state: { ...input.state, trigger: input.trigger.label },
    objects: input.objects,
    places: input.places,
    ...(input.memories === undefined ? {} : { memories: input.memories }),
    ...(tokenBudget === undefined ? {} : { tokenBudget }),
  });
}

/**
 * Ask the LLM for a single next action. Never throws: a failure or an invalid
 * reply returns null plus its reason, and the caller keeps the utility AI.
 */
export async function decideAction(
  llm: LLMClient,
  input: DecisionInput,
  options: DecisionOptions = {},
): Promise<DecisionOutcome> {
  const prompt = buildDecisionPrompt(input, options.tokenBudget);
  const promptTokens = prompt.estimatedTokens;
  const promptMessage = promptText(prompt);
  const started = Date.now();
  try {
    const response = await llm.complete(prompt.messages, {
      purpose: 'decision',
      ...(options.maxOutputTokens === undefined
        ? {}
        : { maxOutputTokens: options.maxOutputTokens }),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
    const result = validateReply(response.text, input.world);
    const latencyMs = Date.now() - started;
    if (result.ok && result.shape === 'action') {
      return {
        request: result.request,
        source: 'llm',
        promptTokens,
        prompt: promptMessage,
        rawReply: response.text,
        latencyMs,
      };
    }
    return {
      request: null,
      source: 'llm',
      reason: result.ok ? 'no_action' : result.reason,
      promptTokens,
      prompt: promptMessage,
      rawReply: response.text,
      latencyMs,
    };
  } catch (error) {
    return {
      request: null,
      source: 'llm',
      reason: error instanceof LLMError ? error.kind : 'timeout',
      promptTokens,
      prompt: promptMessage,
      latencyMs: Date.now() - started,
    };
  }
}

/** What the trigger mind did, for the debug UI and the day-loop proof. */
export interface MindStats {
  /** LLM calls actually sent. */
  calls: number;
  cacheHits: number;
  budgetSkips: number;
  /** Triggers that produced no usable action (bad reply, failure). */
  declines: number;
  /** The last trigger handled, for the brain inspector. */
  lastTrigger?: string;
}

/** How long a cached decision stays valid, in game hours. */
const CACHE_HOURS = 2;

export interface TriggerMindOptions extends CallBudgetOptions {
  cacheSize?: number;
  /** Outer deadline per decide(); defaults to the client timeout + margin. */
  watchdogMs?: number;
}

/**
 * The trigger loop's brain: dedupes repeated situations with a cache, spends the
 * per-game-hour call budget, and only then talks to the LLM. A cached answer is
 * free; a spent budget silently leaves the utility AI in charge.
 *
 * Step 6.8: every call sits behind a watchdog, so a call that never settles
 * cannot stall the trigger loop — it is abandoned and counted as a fallback.
 */
export class TriggerMind {
  readonly budget: CallBudget;
  readonly cache: DecisionCache;
  /** `fallbacks` counts calls the watchdog abandoned (step 6.8). */
  readonly stats: MindStats & { fallbacks: number; lastFallback?: string } = {
    calls: 0,
    cacheHits: 0,
    budgetSkips: 0,
    declines: 0,
    fallbacks: 0,
  };
  private readonly llm: LLMClient;
  private readonly options: DecisionOptions;
  private readonly watchdogMs: number;

  constructor(llm: LLMClient, options: TriggerMindOptions & DecisionOptions = {}) {
    this.llm = llm;
    this.budget = new CallBudget(options);
    this.cache = new DecisionCache(options.cacheSize ?? 200);
    this.options = {
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
      ...(options.tokenBudget === undefined ? {} : { tokenBudget: options.tokenBudget }),
      ...(options.maxOutputTokens === undefined
        ? {}
        : { maxOutputTokens: options.maxOutputTokens }),
    };
    this.watchdogMs =
      options.watchdogMs ??
      (options.timeoutMs ?? DEFAULT_DECISION_TIMEOUT_MS) + WATCHDOG_MARGIN_MS;
  }

  /** The cache key: the same situation in the same couple of hours reuses it. */
  static cacheKey(trigger: Trigger, gameSeconds: number): string {
    return `${trigger.key}@${Math.floor(gameSeconds / (3600 * CACHE_HOURS))}`;
  }

  async decide(input: DecisionInput, gameSeconds: number): Promise<DecisionOutcome> {
    this.stats.lastTrigger = input.trigger.label;
    const key = TriggerMind.cacheKey(input.trigger, gameSeconds);
    const cached = this.cache.get(key);
    if (cached) {
      this.stats.cacheHits += 1;
      return { request: cached, source: 'cache' };
    }
    if (!this.budget.tryConsume(gameSeconds)) {
      this.stats.budgetSkips += 1;
      return { request: null, source: 'budget', reason: 'budget' };
    }
    this.stats.calls += 1;
    const guarded = await withWatchdog(decideAction(this.llm, input, this.options), this.watchdogMs);
    if (!guarded.ok) {
      // No answer in time: stop waiting and let the utility AI drive. A late
      // reply is dropped by the watchdog, so nothing is cached out of order.
      this.stats.fallbacks += 1;
      this.stats.lastFallback = guarded.timedOut ? 'watchdog: timeout' : 'watchdog: error';
      return { request: null, source: 'fallback', reason: 'timeout' };
    }
    const outcome = guarded.value;
    if (outcome.request) {
      this.cache.set(key, outcome.request);
    } else {
      // No usable answer: the utility AI drives, and the debug UI says why.
      this.stats.declines += 1;
      this.stats.lastFallback = `mind: ${outcome.reason ?? 'no_action'}`;
    }
    return outcome;
  }

  /** New game: forget the cache and the hour bucket. */
  reset(): void {
    this.cache.clear();
  }
}
