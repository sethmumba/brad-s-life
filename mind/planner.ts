// Day planner (instruction.md step 6.6): once per game-morning the mind asks the
// LLM for a plan of time blocks, validates it, and turns it into the same
// `Schedule` the utility AI already reads. The sim never waits for it: the plan
// arrives asynchronously and replaces the routine when it lands. A failed,
// slow or invalid reply keeps the default schedule, so the character always
// lives normally.
// No Three.js, no DOM.

import type { ActionKind } from '../sim/actions.ts';
import type { Schedule, ScheduleBlock } from '../sim/schedule.ts';
import { PLAN_BONUS, WEEKDAY_SCHEDULE, WEEKEND_SCHEDULE } from '../sim/schedule.ts';
import type { ClockState } from '../sim/clock.ts';
import type { LLMClient } from './llm.ts';
import { LLMError } from './llm.ts';
import { buildPrompt } from './prompt.ts';
import type { BuiltPrompt, NearbyObject, OpenPlace, PromptState } from './prompt.ts';
import { promptText } from './prompt.ts';
import { validateReply } from './validator.ts';
import type { RejectReason, TargetWorld, ValidPlan } from './validator.ts';

/** Where a day's plan came from. Shown in the debug UI and the brain log. */
export type PlanSource = 'llm' | 'fallback';

export interface PlanOutcome {
  schedule: Schedule;
  source: PlanSource;
  /** Why the LLM plan was not used, when it was not. */
  reason?: RejectReason | LLMError['kind'] | 'timeout';
  /** Blocks from the model, when it produced a usable plan. */
  blocks?: readonly ScheduleBlock[];
  /** Token estimate of the prompt that was sent (or would have been). */
  promptTokens?: number;
  /** The raw reply, for the brain inspector (step 6.9). */
  rawReply?: string;
  /** The exact prompt sent, for the brain inspector. */
  prompt?: string;
  latencyMs?: number;
}

export interface PlanInput {
  clock: ClockState;
  state: PromptState;
  objects: readonly NearbyObject[];
  places: readonly OpenPlace[];
  /** Retrieved memories, most relevant first (step 7.4). */
  memories?: readonly string[];
  world: TargetWorld;
}

const PLAN_MAX_HOURS = 12;
/**
 * Leave the reply cap to the server (LLM_MAX_OUTPUT_TOKENS). The provider spends
 * most of a small local cap on hidden reasoning and then returns no content, so
 * capping here makes plans fail.
 */

/** The default schedule for the day, used whenever there is no usable plan. */
export function defaultSchedule(clock: Pick<ClockState, 'weekday'>): Schedule {
  return clock.weekday < 5 ? WEEKDAY_SCHEDULE : WEEKEND_SCHEDULE;
}

/**
 * Turn validated plan blocks into schedule blocks. The validator already
 * guarantees sane, non-overlapping windows; here each block simply gets the
 * action it chose as its single preference.
 */
export function scheduleFromPlan(plan: ValidPlan): Schedule {
  const blocks: ScheduleBlock[] = plan.blocks.map((block) => ({
    startHour: block.startHour,
    endHour: Math.min(block.endHour, block.startHour + PLAN_MAX_HOURS),
    label: block.label ?? block.request.kind,
    prefer: [block.request.kind as ActionKind],
    bonus: PLAN_BONUS,
  }));
  return { blocks };
}

/**
 * Keep a plan from stalling: a plan that stops before bedtime leaves a gap, and
 * in a gap the utility AI takes over — which is fine, but a sleep block makes the
 * night reliable. Only adds a block when none already covers the night.
 */
export function withNight(blocks: readonly ScheduleBlock[]): ScheduleBlock[] {
  // A block that already covers 23:00 is the night; adding one would overlap it.
  const coversNight = blocks.some((block) => block.startHour <= 23 && block.endHour > 23);
  if (coversNight) return [...blocks];
  return [
    ...blocks,
    { startHour: 23, endHour: 31, label: 'night', prefer: ['sleep'], bonus: PLAN_BONUS },
  ];
}

/** Build the morning plan prompt for the current state. */
export function buildPlanPrompt(input: PlanInput, tokenBudget?: number): BuiltPrompt {
  return buildPrompt({
    task: 'plan',
    state: input.state,
    objects: input.objects,
    places: input.places,
    ...(input.memories === undefined ? {} : { memories: input.memories }),
    ...(tokenBudget === undefined ? {} : { tokenBudget }),
  });
}

/**
 * Ask the LLM for today's plan. Never throws and never blocks the sim: on any
 * failure the default schedule is returned instead.
 *
 * A rejection the model can fix from the error text gets exactly one repair
 * retry, and so does an empty reply (the reasoning model can spend the whole
 * budget thinking and return no content — step 6.6). Anything else falls back.
 */
export async function planDay(
  llm: LLMClient,
  input: PlanInput,
  options: { timeoutMs?: number; tokenBudget?: number; maxOutputTokens?: number } = {},
): Promise<PlanOutcome> {
  const prompt = buildPlanPrompt(input, options.tokenBudget);
  const promptTokens = prompt.estimatedTokens;
  const text = promptText(prompt);

  const callOptions = {
    purpose: 'plan',
    ...(options.maxOutputTokens === undefined
      ? {}
      : { maxOutputTokens: options.maxOutputTokens }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  };

  const started = Date.now();
  let messages = prompt.messages;
  let rawReply = '';
  let latencyMs = 0;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await llm.complete(messages, callOptions);
      rawReply = response.text;
    } catch (error) {
      const reason = error instanceof LLMError ? error.kind : 'timeout';
      // No content because the budget went on reasoning: one retry. The server
      // cap already applies to both attempts; the fallback catches a repeat.
      if (reason === 'invalid_response' && attempt === 0) continue;
      return {
        schedule: defaultSchedule(input.clock),
        source: 'fallback',
        reason,
        ...(rawReply ? { rawReply } : {}),
        promptTokens,
        prompt: text,
        latencyMs: Date.now() - started,
      };
    }
    latencyMs = Date.now() - started;

    const result = validateReply(rawReply, input.world);
    if (result.ok && result.shape === 'plan') {
      const blocks = withNight(scheduleFromPlan(result).blocks);
      return {
        schedule: { blocks },
        source: 'llm',
        blocks,
        rawReply,
        promptTokens,
        prompt: text,
        latencyMs,
      };
    }

    const reason = result.ok ? 'no_action' : result.reason;
    // Blocks carry only a kind now, so the fixable failures are the time ones.
    const repairable =
      attempt === 0 && (reason === 'bad_time' || reason === 'overlap' || reason === 'empty_plan');
    if (!repairable) {
      return {
        schedule: defaultSchedule(input.clock),
        source: 'fallback',
        reason,
        rawReply,
        promptTokens,
        prompt: text,
        latencyMs,
      };
    }
    // Tell the model exactly what was wrong and let it fix that one thing.
    const badTarget = !result.ok ? result.message : 'no plan';
    messages = [
      ...messages,
      { role: 'assistant', content: rawReply },
      {
        role: 'user',
        content: `That plan was rejected: ${badTarget}. Reply again with the same plan, but fix only that.`,
      },
    ];
  }

  return {
    schedule: defaultSchedule(input.clock),
    source: 'fallback',
    reason: 'no_action',
    rawReply,
    promptTokens,
    prompt: text,
    latencyMs,
  };
}

/**
 * The once-a-morning guard: remembers which day it planned so a game day only
 * ever costs one plan call, even if the sim ticks fast or the day is re-entered.
 */
export class DayPlanner {
  private readonly llm: LLMClient;
  private plannedDay: number | null = null;
  private latest: PlanOutcome | null = null;

  constructor(llm: LLMClient) {
    this.llm = llm;
  }

  get lastOutcome(): PlanOutcome | null {
    return this.latest;
  }

  /** True when this game day has not been planned yet. */
  needsPlan(clock: Pick<ClockState, 'dayOfYear'>): boolean {
    return this.plannedDay !== clock.dayOfYear;
  }

  /** Plan the day once; later calls return the same outcome without a call. */
  async ensurePlan(input: PlanInput): Promise<PlanOutcome> {
    if (!this.needsPlan(input.clock) && this.latest) return this.latest;
    this.plannedDay = input.clock.dayOfYear;
    this.latest = await planDay(this.llm, input);
    return this.latest;
  }

  /** Forget the day (new game or a forced re-plan for a test). */
  reset(): void {
    this.plannedDay = null;
    this.latest = null;
  }
}
