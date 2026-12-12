// Short conversations with named people (instruction.md step 8.5).
//
// A dialogue is 2–6 lines between Alex and one NPC, written by the LLM from that
// person's personality and Alex's real relationship with them. It is an extra:
// a slow, failing or malformed reply falls back to canned lines chosen from the
// relationship band, seeded so a replay says the same thing. Validation is ours
// because the provider has no JSON mode (CLAUDE.md §7b).
// No Three.js, no DOM.

import type { ClockState } from '../sim/clock.ts';
import { describeRelationship } from '../sim/relationships.ts';
import type { LLMClient } from './llm.ts';
import { LLMError, estimateMessagesTokens } from './llm.ts';
import type { LLMMessage } from './llm.ts';
import { DEFAULT_PROFILE } from './prompt.ts';
import { parseModelJson } from './validator.ts';
import { createRng, pickIndex } from '../sim/rng.ts';

export type DialogueSpeaker = 'alex' | 'them';

export interface DialogueLine {
  who: DialogueSpeaker;
  text: string;
}

export interface DialoguePerson {
  id: string;
  name: string;
  age?: number;
  job?: string;
  /** One line from the NPC definition (step 8.1). */
  personality: string;
  /** -100 … 100. */
  relationshipScore: number;
  /** Newest last; a short hint about how they last parted. */
  notes?: readonly string[];
}

export interface DialogueInput {
  clock: Pick<ClockState, 'weekday' | 'hour' | 'minute'>;
  person: DialoguePerson;
  /** Where they met, in words ("Brightwater Logistics"). */
  place?: string;
  /** Retrieved memories (step 7.4), most relevant first. */
  memories?: readonly string[];
}

export interface DialogueOutcome {
  lines: readonly DialogueLine[];
  source: 'llm' | 'fallback';
  /** Why there is no LLM dialogue, when there is none. */
  reason?: 'not_json' | 'no_lines' | 'too_many' | 'bad_line' | LLMError['kind'];
  prompt?: string;
  rawReply?: string;
}

export const MIN_LINES = 2;
export const MAX_LINES = 6;
export const MAX_LINE_CHARS = 160;
const DEFAULT_TOKEN_BUDGET = 900;

const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function relationshipLine(person: DialoguePerson): string {
  const band = describeRelationship(person.relationshipScore);
  const notes =
    person.notes && person.notes.length > 0
      ? ` Last time: ${person.notes[person.notes.length - 1]}.`
      : '';
  return `Your relationship with them: ${band} (${person.relationshipScore}).${notes}`;
}

/** Build the dialogue prompt: personality + relationship + moment, nothing more. */
export function buildDialoguePrompt(
  input: DialogueInput,
  tokenBudget = DEFAULT_TOKEN_BUDGET,
): { messages: LLMMessage[]; estimatedTokens: number } {
  const profile = DEFAULT_PROFILE;
  const person = input.person;
  const day = WEEKDAY_NAMES[input.clock.weekday] ?? 'Monday';
  const hh = String(input.clock.hour).padStart(2, '0');
  const mm = String(input.clock.minute).padStart(2, '0');

  const system = [
    `You write a short, natural conversation between ${profile.name} (Alex) and ${person.name}.`,
    `Alex: ${profile.age}, ${profile.job}. Personality: ${profile.personality}.`,
    `${person.name}${person.age === undefined ? '' : `, ${person.age}`}${
      person.job === undefined ? '' : `, ${person.job}`
    }. Personality: ${person.personality}.`,
    relationshipLine(person),
    '',
    `Write ${MIN_LINES}–${MAX_LINES} alternating lines of dialogue where they meet.`,
    'Stay in character and match the relationship: warm with a close friend, polite with a stranger, guarded with a rival.',
    'Each line is spoken aloud in under 25 words, no stage directions, no quotes around the text.',
    'Answer with strict JSON only. No prose, no code fences.',
    'Do not call tools or functions. Reply with the JSON object only.',
    'Reply JSON shape: {"lines":[{"who":"alex","text":"..."},{"who":"them","text":"..."}]}',
  ].join('\n');

  const memories = [...(input.memories ?? [])].slice(0, 3);
  const compose = (): LLMMessage[] => [
    { role: 'system', content: system },
    {
      role: 'user',
      content: [
        `When: ${day} ${hh}:${mm}${input.place ? ` at ${input.place}` : ''}.`,
        ...(memories.length > 0 ? ['You remember:', ...memories.map((text) => `- ${text}`)] : []),
      ].join('\n'),
    },
  ];

  let messages = compose();
  let estimatedTokens = estimateMessagesTokens(messages);
  while (estimatedTokens > tokenBudget && memories.length > 0) {
    memories.pop();
    messages = compose();
    estimatedTokens = estimateMessagesTokens(messages);
  }
  return { messages, estimatedTokens };
}

export type ParsedDialogue =
  | { ok: true; lines: DialogueLine[] }
  | { ok: false; reason: 'not_json' | 'no_lines' | 'too_many' | 'bad_line' };

/**
 * Validate a dialogue reply. A bad line rejects the whole reply: a half-parse
 * would put words in someone's mouth that the model did not write.
 */
export function parseDialogue(text: string): ParsedDialogue {
  const json = parseModelJson(text);
  if (json === null || typeof json !== 'object' || Array.isArray(json)) {
    return { ok: false, reason: 'not_json' };
  }
  const raw = (json as { lines?: unknown }).lines;
  if (!Array.isArray(raw)) return { ok: false, reason: 'not_json' };
  if (raw.length === 0) return { ok: false, reason: 'no_lines' };
  if (raw.length > MAX_LINES) return { ok: false, reason: 'too_many' };
  const lines: DialogueLine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return { ok: false, reason: 'bad_line' };
    const { who, text: lineText } = item as { who?: unknown; text?: unknown };
    if (who !== 'alex' && who !== 'them') return { ok: false, reason: 'bad_line' };
    if (typeof lineText !== 'string') return { ok: false, reason: 'bad_line' };
    const clean = lineText.trim();
    if (!clean || clean.length > MAX_LINE_CHARS) return { ok: false, reason: 'bad_line' };
    lines.push({ who, text: clean });
  }
  // One line is not a conversation, but it is not worth discarding either: the
  // character simply says hello and moves on. Fewer than one is rejected above.
  return { ok: true, lines };
}

/** The canned exchange when the LLM is off or failed, matched to the band. */
export function cannedDialogue(
  person: DialoguePerson,
  rng: () => number = Math.random,
): DialogueLine[] {
  const score = person.relationshipScore;
  const name = person.name.split(' ')[0] ?? person.name;
  if (score <= -40) {
    const alex = ['Oh. Hi.', 'Didn’t expect to see you.', 'Right. Bye.'];
    const them = ['Hm.', 'Still around, then.', 'Watch yourself.'];
    return [
      { who: 'alex', text: alex[pickIndex(rng, alex.length)]! },
      { who: 'them', text: them[pickIndex(rng, them.length)]! },
    ];
  }
  if (score <= -10) {
    return [
      { who: 'alex', text: 'Hey, Grace. Everything all right?' },
      { who: 'them', text: 'Busy. You?' },
      { who: 'alex', text: 'Yeah. Same as always.' },
    ];
  }
  if (score >= 60) {
    const alex = [`${name}! Good to see you.`, `Hey ${name}, how have you been?`];
    const them = ['Look at you, out and about.', 'There you are. I was thinking about you.'];
    return [
      { who: 'alex', text: alex[pickIndex(rng, alex.length)]! },
      { who: 'them', text: them[pickIndex(rng, them.length)]! },
      { who: 'alex', text: 'We should catch up properly soon.' },
      { who: 'them', text: 'Come by. I mean it.' },
    ];
  }
  if (score >= 25) {
    return [
      { who: 'alex', text: `Hey ${name}. Fancy meeting you here.` },
      { who: 'them', text: 'Oh, hi! Good timing.' },
      { who: 'alex', text: 'How’s the week treating you?' },
      { who: 'them', text: 'Busy. You know how it is.' },
    ];
  }
  // Stranger / barely friendly: short, polite, a bit awkward.
  return [
    { who: 'alex', text: 'Morning.' },
    { who: 'them', text: 'Morning.' },
    { who: 'alex', text: 'Bit of a rush today, isn’t it?' },
    { who: 'them', text: 'Always is.' },
  ];
}

/** Everything the browser needs to draw one conversation. */
export function dialogueLinesText(lines: readonly DialogueLine[]): string {
  return lines.map((line) => `${line.who === 'alex' ? 'Alex' : 'them'}: ${line.text}`).join(' ');
}

/**
 * Ask the LLM for one short conversation. Never throws: any failure returns
 * canned lines, so a meeting always says something.
 *
 * A reply that is not JSON gets one retry, because the reasoning model can
 * spend its whole budget thinking and answer with nothing (as in steps 6.6/7.5).
 */
export async function runDialogue(
  llm: LLMClient,
  input: DialogueInput,
  options: { timeoutMs?: number; maxOutputTokens?: number; rng?: () => number } = {},
): Promise<DialogueOutcome> {
  const prompt = buildDialoguePrompt(input);
  const promptMessage = prompt.messages
    .map((message) => `--- ${message.role} ---\n${message.content}`)
    .join('\n\n');
  const callOptions = {
    purpose: 'dialogue',
    ...(options.maxOutputTokens === undefined
      ? {}
      : { maxOutputTokens: options.maxOutputTokens }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  };
  const rng = options.rng ?? (() => 0);
  let rawReply = '';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await llm.complete(prompt.messages, callOptions);
      rawReply = response.text;
    } catch (error) {
      return {
        lines: cannedDialogue(input.person, rng),
        source: 'fallback',
        reason: error instanceof LLMError ? error.kind : 'timeout',
        prompt: promptMessage,
        ...(rawReply ? { rawReply } : {}),
      };
    }
    const parsed = parseDialogue(rawReply);
    if (parsed.ok) {
      return {
        lines: parsed.lines,
        source: 'llm',
        prompt: promptMessage,
        rawReply,
      };
    }
    if (attempt === 0 && parsed.reason === 'not_json') continue;
    return {
      lines: cannedDialogue(input.person, rng),
      source: 'fallback',
      reason: parsed.reason,
      prompt: promptMessage,
      rawReply,
    };
  }
  return {
    lines: cannedDialogue(input.person, rng),
    source: 'fallback',
    reason: 'not_json',
    prompt: promptMessage,
    rawReply,
  };
}

/** Seeded rng for canned lines: the same seed says the same thing twice. */
export function dialogueRng(seed: number): () => number {
  return createRng(seed);
}
