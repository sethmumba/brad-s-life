// Nightly reflection (instruction.md step 7.5): once a night the mind asks the
// LLM to turn the day's memories into 1–3 higher-level beliefs, saved as
// high-importance memories. Beliefs are what a later prompt recalls, so they are
// how the character's day-to-day experience shapes future behaviour.
//
// Reflection is an extra: a failed, slow or invalid reply produces no beliefs
// and the game carries on exactly as before. No Three.js, no DOM.

import type { ClockState } from '../sim/clock.ts';
import type { Needs } from '../sim/needs.ts';
import type { SimMemory } from '../sim/memory-events.ts';
import type { LLMClient } from './llm.ts';
import { LLMError, estimateMessagesTokens } from './llm.ts';
import type { LLMMessage } from './llm.ts';
import { DEFAULT_PROFILE, worstNeeds } from './prompt.ts';
import type { CharacterProfile } from './prompt.ts';
import { parseModelJson } from './validator.ts';

/** Beliefs are durable conclusions, so they outrank ordinary events. */
export const REFLECTION_IMPORTANCE = 8;
export const MAX_BELIEFS = 3;
/** Beliefs are one short line each; anything longer is a narrative, not a belief. */
export const MAX_BELIEF_CHARS = 160;
/** The day's memory list is capped so the prompt stays small. */
export const MAX_DAY_MEMORIES = 40;
const DEFAULT_TOKEN_BUDGET = 1200;

export interface ReflectionInput {
  clock: Pick<ClockState, 'dayOfYear' | 'weekday' | 'season' | 'hour' | 'minute'>;
  needs: Needs;
  cash: number;
  debt: number;
  foodStock?: number;
  /** Today's memories, oldest first; any type. */
  memories: readonly string[];
  profile?: CharacterProfile;
}

export interface ReflectionOutcome {
  beliefs: readonly string[];
  source: 'llm' | 'fallback';
  /** Why there are no beliefs, when there are none. */
  reason?: 'not_json' | 'no_beliefs' | 'too_many' | 'bad_belief' | LLMError['kind'];
  rawReply?: string;
  /** The exact prompt sent, for the brain inspector. */
  prompt?: string;
  promptTokens?: number;
  latencyMs?: number;
}

export interface ReflectionOptions {
  timeoutMs?: number;
  tokenBudget?: number;
  maxOutputTokens?: number;
}

const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function needsLine(needs: Needs): string {
  const worst = worstNeeds(needs, 3);
  return worst.map((key) => `${key} ${Math.round(needs[key])}`).join(', ');
}

/** Build the reflection prompt. Kept apart from the action prompt: it asks for no action. */
export function buildReflectionPrompt(
  input: ReflectionInput,
  tokenBudget = DEFAULT_TOKEN_BUDGET,
): { messages: LLMMessage[]; estimatedTokens: number } {
  const profile = input.profile ?? DEFAULT_PROFILE;
  const day = WEEKDAY_NAMES[input.clock.weekday] ?? 'Monday';
  const hh = String(input.clock.hour).padStart(2, '0');
  const mm = String(input.clock.minute).padStart(2, '0');

  const system = [
    `You are the mind of ${profile.name}, ${profile.age}. Job: ${profile.job}.`,
    `Personality: ${profile.personality}.`,
    `Life goals: ${profile.goals.join('; ')}.`,
    '',
    'The day is over. Form 1-3 short beliefs about your life from what actually happened today.',
    'A belief is a durable conclusion, not an event: "I am falling behind on rent" is a belief, "I bought milk" is not.',
    'Write each belief in first person, under 20 words. Do not invent facts.',
    'Answer with strict JSON only. No prose, no code fences.',
    'Do not call tools or functions. Reply with the JSON object only.',
    'Reply JSON shape: {"beliefs":["..."]}',
  ].join('\n');

  // Cap, then trim from the tail: the newest memories are the freshest signal.
  const memories = [...input.memories].slice(-MAX_DAY_MEMORIES);
  const compose = (): LLMMessage[] => [
    { role: 'system', content: system },
    {
      role: 'user',
      content: [
        `Day: ${day}, day ${input.clock.dayOfYear}, ${input.clock.season}, ${hh}:${mm}`,
        `Worst needs (0 bad … 100 good): ${needsLine(input.needs)}`,
        `Money: $${Math.round(input.cash)} cash, $${Math.round(input.debt)} debt` +
          (input.foodStock === undefined ? '' : `, ${input.foodStock} meals at home`),
        'What happened today:',
        ...(memories.length > 0
          ? memories.map((text) => `- ${text}`)
          : ['- Nothing notable was recorded.']),
      ].join('\n'),
    },
  ];

  let messages = compose();
  let estimatedTokens = estimateMessagesTokens(messages);
  // Over budget: drop the oldest lines first, the day's freshest signal stays.
  while (estimatedTokens > tokenBudget && memories.length > 0) {
    memories.shift();
    messages = compose();
    estimatedTokens = estimateMessagesTokens(messages);
  }
  return { messages, estimatedTokens };
}

export type ParsedReflection =
  | { ok: true; beliefs: string[] }
  | { ok: false; reason: 'not_json' | 'no_beliefs' | 'too_many' | 'bad_belief' };

/**
 * Validate a reflection reply. Strict on purpose: an invented or malformed
 * belief would sit in the store at importance 8 for a very long time.
 */
export function parseReflection(text: string): ParsedReflection {
  const json = parseModelJson(text);
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    return { ok: false, reason: 'not_json' };
  }
  const raw = (json as { beliefs?: unknown }).beliefs;
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, reason: 'no_beliefs' };
  if (raw.length > MAX_BELIEFS) return { ok: false, reason: 'too_many' };
  const beliefs: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') return { ok: false, reason: 'bad_belief' };
    const belief = item.trim();
    if (!belief || belief.length > MAX_BELIEF_CHARS) {
      return { ok: false, reason: 'bad_belief' };
    }
    if (seen.has(belief.toLowerCase())) continue;
    seen.add(belief.toLowerCase());
    beliefs.push(belief);
  }
  if (beliefs.length === 0) return { ok: false, reason: 'no_beliefs' };
  return { ok: true, beliefs };
}

/** Beliefs as memory drafts, in the shape the store and the browser queue take. */
export function beliefMemories(
  beliefs: readonly string[],
  at: number,
  place?: { id: string },
): SimMemory[] {
  return beliefs.map((text) => ({
    at,
    text,
    importance: REFLECTION_IMPORTANCE,
    type: 'reflection',
    people: [],
    places: place ? [place.id] : [],
  }));
}

/**
 * Ask the LLM for tonight's beliefs. Never throws: a failure, a timeout or a
 * malformed reply returns no beliefs and the caller simply skips reflection.
 *
 * A reply that parses to nothing gets one retry, because the reasoning model
 * sometimes spends the whole token budget thinking and returns no content
 * (the same failure the planner handles).
 */
export async function reflect(
  llm: LLMClient,
  input: ReflectionInput,
  options: ReflectionOptions = {},
): Promise<ReflectionOutcome> {
  const prompt = buildReflectionPrompt(input, options.tokenBudget);
  const promptText = prompt.messages
    .map((message) => `--- ${message.role} ---\n${message.content}`)
    .join('\n\n');
  const callOptions = {
    purpose: 'reflection',
    ...(options.maxOutputTokens === undefined ? {} : { maxOutputTokens: options.maxOutputTokens }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  };

  const started = Date.now();
  let rawReply = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await llm.complete(prompt.messages, callOptions);
      rawReply = response.text;
    } catch (error) {
      const reason = error instanceof LLMError ? error.kind : 'timeout';
      if (reason === 'invalid_response' && attempt === 0) continue;
      return {
        beliefs: [],
        source: 'fallback',
        reason,
        ...(rawReply ? { rawReply } : {}),
        prompt: promptText,
        promptTokens: prompt.estimatedTokens,
        latencyMs: Date.now() - started,
      };
    }
    const parsed = parseReflection(rawReply);
    if (parsed.ok) {
      return {
        beliefs: parsed.beliefs,
        source: 'llm',
        rawReply,
        prompt: promptText,
        promptTokens: prompt.estimatedTokens,
        latencyMs: Date.now() - started,
      };
    }
    if (attempt === 0 && parsed.reason === 'not_json') continue;
    return {
      beliefs: [],
      source: 'fallback',
      reason: parsed.reason,
      rawReply,
      prompt: promptText,
      promptTokens: prompt.estimatedTokens,
      latencyMs: Date.now() - started,
    };
  }
  return {
    beliefs: [],
    source: 'fallback',
    reason: 'not_json',
    rawReply,
    prompt: promptText,
    promptTokens: prompt.estimatedTokens,
    latencyMs: Date.now() - started,
  };
}

/** The once-a-night guard: a game day costs at most one reflection. */
export class NightlyReflector {
  private readonly llm: LLMClient;
  private reflectedDay: number | null = null;
  private latest: ReflectionOutcome | null = null;

  constructor(llm: LLMClient) {
    this.llm = llm;
  }

  get lastOutcome(): ReflectionOutcome | null {
    return this.latest;
  }

  needsReflection(clock: Pick<ClockState, 'dayOfYear'>): boolean {
    return this.reflectedDay !== clock.dayOfYear;
  }

  async ensure(input: ReflectionInput): Promise<ReflectionOutcome> {
    if (!this.needsReflection(input.clock) && this.latest) return this.latest;
    this.reflectedDay = input.clock.dayOfYear;
    this.latest = await reflect(this.llm, input);
    return this.latest;
  }

  reset(): void {
    this.reflectedDay = null;
    this.latest = null;
  }
}
