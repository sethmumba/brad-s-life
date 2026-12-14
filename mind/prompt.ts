// Prompt builder (instruction.md step 6.5): the short, readable text the mind
// sends the LLM. Three blocks — who the character is, what is true right now, and
// what may be asked for. It must stay under ~1500 tokens because the call budget
// is the scarce resource (§7b), so the builder hard-caps every list and trims
// the prompt down to its budget before returning.
// No Three.js, no DOM.

import { ACTION_KINDS } from '../sim/actions.ts';
import type { NeedKey, Needs } from '../sim/needs.ts';
import { NEED_KEYS } from '../sim/needs.ts';
import { WEEKDAYS } from '../sim/clock.ts';
import { estimateMessagesTokens } from './llm.ts';
import type { LLMMessage } from './llm.ts';

/** Which question the prompt asks. */
export type PromptTask = 'decide' | 'plan';

/** Static facts about the main character (world.md §4). Data, not code logic. */
export interface CharacterProfile {
  name: string;
  age: number;
  job: string;
  /** One line, injected into every prompt. */
  personality: string;
  goals: readonly string[];
}

export const DEFAULT_PROFILE: CharacterProfile = {
  name: 'Alex Morgan',
  age: 29,
  job: 'office worker at Brightwater Logistics, Mon–Fri 09:00–17:00',
  personality:
    'conscientious, a bit anxious, kind, procrastinates on chores, loves cooking and walking in the park',
  goals: [
    'get promoted',
    'pay off the debt',
    'stay close to family',
    'maybe meet someone',
  ],
};

/** A smart object the character could use now. */
export interface NearbyObject {
  id: string;
  name: string;
  offers: readonly string[];
  /** Metres from the character, so the prompt can say "2 m away". */
  distance?: number;
}

/** A place that is open right now. */
export interface OpenPlace {
  id: string;
  name: string;
  /** "home", "work", "shop", "park"… */
  type: string;
  /** Graph node ids the character may travel to for this place. */
  nodeIds: readonly string[];
}

/** Live state, all computed by the sim (never invented by the model). */
export interface PromptState {
  weekday: number;
  hour: number;
  minute: number;
  season: string;
  /** Where the character is, in words ("Alex's house"). */
  locationName: string;
  needs: Needs;
  cash: number;
  debt: number;
  foodStock?: number;
  /** The action running now, if any. */
  currentAction?: { kind: string; targetId?: string } | null;
  /** Why the mind woke up: "hunger crossed 30", "plan blocked", … */
  trigger?: string;
}

export interface PromptInput {
  task: PromptTask;
  state: PromptState;
  objects: readonly NearbyObject[];
  places: readonly OpenPlace[];
  /** Retrieved memories (step 7.4), most relevant first, one line each. */
  memories?: readonly string[];
  profile?: CharacterProfile;
  /** Soft token target; the builder trims lists to fit. Default 1500. */
  tokenBudget?: number;
}

export interface BuiltPrompt {
  messages: LLMMessage[];
  estimatedTokens: number;
  /** True when the builder had to drop objects/places to fit the budget. */
  trimmed: boolean;
}

const MAX_OBJECTS = 12;
const MAX_PLACES = 8;
const MAX_MEMORIES = 10;
const MAX_TOKENS = 1500;

/** The two worst needs, so the model sees the pressure without a wall of numbers. */
export function worstNeeds(needs: Needs, count = 3): NeedKey[] {
  return [...NEED_KEYS].sort((a, b) => needs[a] - needs[b]).slice(0, count);
}

function clockLine(state: PromptState): string {
  const day = WEEKDAYS[state.weekday] ?? 'Monday';
  const hh = String(state.hour).padStart(2, '0');
  const mm = String(state.minute).padStart(2, '0');
  return `${day} ${hh}:${mm}, ${state.season}`;
}

function needsLine(needs: Needs): string {
  // Full numbers for the low needs, a compact tail for the rest.
  const worst = worstNeeds(needs, 4);
  const parts = worst.map((key) => `${key} ${Math.round(needs[key])}`);
  const rest = NEED_KEYS.filter((key) => !worst.includes(key)).map(
    (key) => `${key} ${Math.round(needs[key])}`,
  );
  return `${parts.join(', ')} (all: ${rest.join(', ')})`;
}

/**
 * Objects grouped by the action they offer. The model picks a target far more
 * reliably from "work: desk_office" than from a flat list of ids that each list
 * several offers (measured in step 6.6: it chose a coffee machine for "work").
 */
function objectGroups(objects: readonly NearbyObject[]): string[] {
  const groups = new Map<string, string[]>();
  for (const object of objects) {
    const away =
      object.distance === undefined ? '' : ` (${Math.round(object.distance)} m)`;
    const entry = `${object.id} "${object.name}"${away}`;
    for (const kind of object.offers) {
      const list = groups.get(kind);
      if (list) list.push(entry);
      else groups.set(kind, [entry]);
    }
  }
  return [...groups].map(([kind, entries]) => `- ${kind}: ${entries.join('; ')}`);
}

function placeLine(place: OpenPlace): string {
  const nodes = place.nodeIds.slice(0, 2).join(', ');
  return `- ${place.id} "${place.name}" (${place.type}); ${nodes || '—'}`;
}

/** The memory block: what the character recalls that bears on right now. */
function memoryBlock(memories: readonly string[]): string[] {
  if (memories.length === 0) return [];
  return [
    'Things you remember (most relevant first; the past, not the present):',
    ...memories.map((text) => `- ${text}`),
  ];
}

function stateBlock(input: PromptInput, memories: readonly string[]): string {
  const { state } = input;
  const lines = [
    `Time: ${clockLine(state)}`,
    `Place: ${state.locationName}`,
    `Doing: ${state.currentAction ? `${state.currentAction.kind}${state.currentAction.targetId ? ` at ${state.currentAction.targetId}` : ''}` : 'nothing'}`,
  ];
  if (state.trigger) lines.push(`Why now: ${state.trigger}`);
  lines.push(`Needs (0 bad … 100 good): ${needsLine(state.needs)}`);
  lines.push(
    `Money: $${Math.round(state.cash)} cash, $${Math.round(state.debt)} debt` +
      (state.foodStock === undefined ? '' : `, ${state.foodStock} meals at home`),
  );
  lines.push(...memoryBlock(memories));
  if (input.objects.length > 0) {
    lines.push(
      'Objects near you right now, grouped by the action they offer:',
      ...objectGroups(input.objects),
    );
  } else {
    lines.push('Objects near you right now: none.');
  }
  if (input.places.length > 0) {
    lines.push('Places open now:', ...input.places.map(placeLine));
  }
  return lines.join('\n');
}

function schemaLine(task: PromptTask): string {
  if (task === 'plan') {
    // Plan blocks name a kind only: game code picks the place for it. That is
    // both shorter and impossible to get wrong (step 6.6).
    return [
      'Reply JSON shape: {"plan":[{"startHour":9,"endHour":17,"kind":"work"}]}',
      'startHour/endHour are whole hours 0–48; blocks must not overlap; no targetId, no label, no note.',
    ].join('\n');
  }
  // Step 12.5: the full JSON schema cost 208 tokens of a 1500 budget, every
  // call. The compact form says the same thing, and the validator still
  // enforces every rule in RESPONSE_SCHEMA; `note` stays legal but unasked for.
  return [
    'Reply JSON shape (exactly one of these):',
    '{"action":{"kind":"one of the allowed kinds","targetId":"a real id or omit"}}',
    'or {"plan":[{"startHour":8,"endHour":10,"kind":"one of the allowed kinds"}]}',
  ].join('\n');
}

function systemBlock(profile: CharacterProfile, task: PromptTask): string {
  const ask =
    task === 'plan'
      ? 'Write today\'s plan as 4–6 non-overlapping whole-hour blocks from now to bedtime, ending with kind "sleep".'
      : 'Choose the single next action.';
  const rules =
    task === 'plan'
      ? ['Name only the kind of each block: game code finds the object and the place.']
      : [
          'targetId must be an id copied exactly from the lists below — never invent one.',
          'An action may only target an id from its own group (work takes a work object).',
          'go_to/drive_to need a graph node id from a place line (e.g. "- home_alex ...; -80,-5"), not the place id.',
          'talk_to takes a person id.',
          'wait needs no target.',
          'Let your memories inform the choice, but never take a target id from them.',
        ];
  return [
    `You are the mind of ${profile.name}, ${profile.age}. Job: ${profile.job}.`,
    `Personality: ${profile.personality}.`,
    `Life goals: ${profile.goals.join('; ')}.`,
    '',
    'You decide WHAT and WHY. Game code handles movement, timing and animation.',
    ask,
    'Answer with strict JSON only. No prose, no code fences.',
    'Do not call tools or functions. Reply with the JSON object only.',
    `Allowed kinds: ${ACTION_KINDS.join(', ')}. Use only these, spelled exactly.`,
    ...rules,
    '',
    schemaLine(task),
  ].join('\n');
}

/**
 * Build the two messages and report the estimated size. Lists are capped first,
 * then dropped from the tail until the whole prompt fits the budget.
 */
export function buildPrompt(input: PromptInput): BuiltPrompt {
  const profile = input.profile ?? DEFAULT_PROFILE;
  const budget = input.tokenBudget ?? MAX_TOKENS;
  const system = systemBlock(profile, input.task);

  const objects = input.objects.slice(0, MAX_OBJECTS);
  const places = input.places.slice(0, MAX_PLACES);
  // Step 7.2 writes one memory per action start, so identical lines repeat;
  // collapse them before spending prompt tokens on each.
  const memories = [...new Set(input.memories ?? [])].slice(0, MAX_MEMORIES);
  let trimmed =
    objects.length < input.objects.length ||
    places.length < input.places.length ||
    memories.length < (input.memories ?? []).length;

  const compose = (): LLMMessage[] => [
    { role: 'system', content: system },
    {
      role: 'user',
      content: stateBlock({ ...input, objects, places }, memories),
    },
  ];

  let messages = compose();
  let estimatedTokens = estimateMessagesTokens(messages);

  // Trim the expensive lists, lowest value first: memories are re-derivable and
  // the model can still act without them, then places, then objects (the most
  // useful for picking a target).
  while (estimatedTokens > budget && memories.length > 0) {
    memories.pop();
    trimmed = true;
    messages = compose();
    estimatedTokens = estimateMessagesTokens(messages);
  }
  while (estimatedTokens > budget && places.length > 0) {
    places.pop();
    trimmed = true;
    messages = compose();
    estimatedTokens = estimateMessagesTokens(messages);
  }
  while (estimatedTokens > budget && objects.length > 0) {
    objects.pop();
    trimmed = true;
    messages = compose();
    estimatedTokens = estimateMessagesTokens(messages);
  }

  return { messages, estimatedTokens, trimmed };
}

/** The prompt as one readable string, for the brain inspector and the console. */
export function promptText(prompt: BuiltPrompt): string {
  return prompt.messages
    .map((message) => `--- ${message.role} ---\n${message.content}`)
    .join('\n\n');
}
