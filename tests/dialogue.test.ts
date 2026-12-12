// LLM dialogue (instruction.md step 8.5): a meeting becomes a short conversation
// written from the NPC's personality and Alex's real relationship. Validation is
// ours (no JSON mode), and any failure falls back to canned lines matched to the
// relationship band, so a meeting always says something.

import { describe, expect, it } from 'vitest';
import {
  MAX_LINE_CHARS,
  MAX_LINES,
  buildDialoguePrompt,
  cannedDialogue,
  dialogueLinesText,
  dialogueRng,
  parseDialogue,
  runDialogue,
} from '../mind/dialogue.ts';
import type { DialogueInput, DialoguePerson } from '../mind/dialogue.ts';
import { FailingLLM, LLMError, MockLLM } from '../mind/llm.ts';
import { createRng } from '../sim/rng.ts';

const person = (overrides: Partial<DialoguePerson> = {}): DialoguePerson => ({
  id: 'npc_friend',
  name: 'Sam Okafor',
  age: 28,
  job: 'cook at Corner Café',
  personality: 'easygoing, quick with a joke',
  relationshipScore: 45,
  notes: [],
  ...overrides,
});

const input = (overrides: Partial<DialogueInput> = {}): DialogueInput => ({
  clock: { weekday: 2, hour: 13, minute: 5 },
  person: person(),
  ...overrides,
});

const GOOD = JSON.stringify({
  lines: [
    { who: 'alex', text: 'Sam! You off the lunch rush yet?' },
    { who: 'them', text: 'Barely. I smelled of onions all morning.' },
    { who: 'alex', text: 'You always do.' },
  ],
});

describe('dialogue prompt', () => {
  it('names both people, their personalities and the relationship', () => {
    const { messages } = buildDialoguePrompt(input({ place: 'Corner Café' }));
    const text = messages.map((m) => m.content).join('\n');
    expect(text).toContain('Sam Okafor');
    expect(text).toContain('easygoing, quick with a joke');
    expect(text).toContain('friend');
    expect(text).toContain('45');
    expect(text).toContain('Corner Café');
    expect(text).toContain('"lines"');
  });

  it('stays small', () => {
    expect(buildDialoguePrompt(input()).estimatedTokens).toBeLessThan(700);
  });

  it('includes the newest relationship note when there is one', () => {
    const { messages } = buildDialoguePrompt(
      input({ person: person({ notes: ['said hello', 'had a chat'] }) }),
    );
    expect(messages[0]?.content).toContain('Last time: had a chat.');
  });
});

describe('parseDialogue', () => {
  it('accepts a well-formed conversation, tolerating code fences', () => {
    const clean = parseDialogue(GOOD);
    expect(clean.ok).toBe(true);
    if (clean.ok) {
      expect(clean.lines).toHaveLength(3);
      expect(clean.lines[0]).toEqual({ who: 'alex', text: 'Sam! You off the lunch rush yet?' });
    }
    expect(parseDialogue('```json\n' + GOOD + '\n```').ok).toBe(true);
  });

  it('rejects bad JSON, a missing list and a bad speaker', () => {
    expect(parseDialogue('hello there')).toEqual({ ok: false, reason: 'not_json' });
    expect(parseDialogue('{"lines":[]}')).toEqual({ ok: false, reason: 'no_lines' });
    expect(
      parseDialogue('{"lines":[{"who":"narrator","text":"Hi"}]}'),
    ).toEqual({ ok: false, reason: 'bad_line' });
  });

  it('caps the number of lines and the length of one', () => {
    const many = {
      lines: Array.from({ length: MAX_LINES + 1 }, () => ({ who: 'alex', text: 'Hi.' })),
    };
    expect(parseDialogue(JSON.stringify(many))).toEqual({ ok: false, reason: 'too_many' });
    const long = { lines: [{ who: 'alex', text: 'x'.repeat(MAX_LINE_CHARS + 1) }] };
    expect(parseDialogue(JSON.stringify(long))).toEqual({ ok: false, reason: 'bad_line' });
  });
});

describe('runDialogue', () => {
  it('uses the LLM answer when it validates', async () => {
    const llm = new MockLLM([GOOD]);
    const outcome = await runDialogue(llm, input());
    expect(outcome.source).toBe('llm');
    expect(outcome.lines).toHaveLength(3);
    expect(outcome.prompt).toContain('Sam Okafor');
    expect(llm.options[0]?.purpose).toBe('dialogue');
  });

  it('falls back to canned lines when the call fails', async () => {
    const llm = new FailingLLM(new LLMError('network', 'offline'));
    const outcome = await runDialogue(llm, input(), { rng: createRng(1) });
    expect(outcome.source).toBe('fallback');
    expect(outcome.reason).toBe('network');
    expect(outcome.lines.length).toBeGreaterThanOrEqual(2);
  });

  it('retries once on a non-JSON reply, then accepts the second answer', async () => {
    const llm = new MockLLM(['Sure! Here is a chat:', GOOD]);
    const outcome = await runDialogue(llm, input());
    expect(outcome.source).toBe('llm');
    expect(llm.callsMade).toBe(2);
  });

  it('falls back when both attempts are malformed', async () => {
    const llm = new MockLLM(['nope', 'still not json']);
    const outcome = await runDialogue(llm, input(), { rng: createRng(2) });
    expect(outcome.source).toBe('fallback');
    expect(outcome.reason).toBe('not_json');
  });
});

describe('cannedDialogue', () => {
  it('matches the band: a rival is cold, a close friend is warm', () => {
    const rival = cannedDialogue(person({ relationshipScore: -60 }), () => 0);
    expect(rival[1]?.text).toBe('Hm.');
    const close = cannedDialogue(person({ relationshipScore: 80 }), () => 0);
    expect(close[0]?.text).toContain('Sam');
    expect(close.length).toBeGreaterThanOrEqual(2);
  });

  it('is deterministic for a seed', () => {
    const a = cannedDialogue(person({ relationshipScore: 30 }), dialogueRng(7));
    const b = cannedDialogue(person({ relationshipScore: 30 }), dialogueRng(7));
    expect(a).toEqual(b);
  });
});

describe('dialogue text', () => {
  it('reads as one line naming who spoke', () => {
    expect(
      dialogueLinesText([
        { who: 'alex', text: 'Hey.' },
        { who: 'them', text: 'Hi.' },
      ]),
    ).toBe('Alex: Hey. them: Hi.');
  });
});
