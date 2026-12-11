import { describe, expect, it } from 'vitest';
import {
  MAX_BELIEFS,
  NightlyReflector,
  REFLECTION_IMPORTANCE,
  beliefMemories,
  buildReflectionPrompt,
  parseReflection,
  reflect,
} from '../mind/reflection.ts';
import type { ReflectionInput } from '../mind/reflection.ts';
import { FailingLLM, LLMError, MockLLM } from '../mind/llm.ts';
import { rankMemories } from '../mind/retrieval.ts';
import type { MemoryCandidate } from '../mind/retrieval.ts';
import { NEED_START } from '../sim/needs.ts';

function input(overrides: Partial<ReflectionInput> = {}): ReflectionInput {
  return {
    clock: { dayOfYear: 5, weekday: 3, season: 'spring', hour: 22, minute: 40 },
    needs: { ...NEED_START, hunger: 40, stress: 72 },
    cash: 60,
    debt: 1400,
    foodStock: 0,
    memories: [
      'Rent was charged: ¤600.',
      'Felt overwhelmed by stress.',
      'Was hungry with no food in the house.',
    ],
    ...overrides,
  };
}

const good = JSON.stringify({ beliefs: ['I am falling behind on rent.'] });

describe('parseReflection', () => {
  it('accepts one to three short beliefs, collapsing duplicates', () => {
    const reply = JSON.stringify({
      beliefs: ['I am falling behind on rent.', ' i am falling behind on rent. ', 'Cooking calms me down.'],
    });
    expect(parseReflection(reply)).toEqual({
      ok: true,
      beliefs: ['I am falling behind on rent.', 'Cooking calms me down.'],
    });
  });

  it('tolerates code fences around the JSON', () => {
    expect(parseReflection('```json\n{"beliefs":["Work drains me."]}\n```')).toEqual({
      ok: true,
      beliefs: ['Work drains me.'],
    });
  });

  it('rejects prose, empty lists, too many beliefs and bad items', () => {
    expect(parseReflection('I had a normal day.').ok).toBe(false);
    expect(parseReflection('{"beliefs":[]}')).toEqual({ ok: false, reason: 'no_beliefs' });
    expect(
      parseReflection(JSON.stringify({ beliefs: ['a', 'b', 'c', 'd'] })),
    ).toEqual({ ok: false, reason: 'too_many' });
    expect(parseReflection('{"beliefs":[42]}')).toEqual({ ok: false, reason: 'bad_belief' });
    expect(parseReflection(JSON.stringify({ beliefs: ['x'.repeat(200)] }))).toEqual({
      ok: false,
      reason: 'bad_belief',
    });
    // More than MAX_BELIEFS is the boundary, not an overreach.
    const atMax = Array.from({ length: MAX_BELIEFS }, (_, i) => `belief ${i}`);
    expect(parseReflection(JSON.stringify({ beliefs: atMax })).ok).toBe(true);
  });
});

describe('buildReflectionPrompt', () => {
  it('asks for beliefs only and includes the day\'s memories and pressures', () => {
    const prompt = buildReflectionPrompt(input());
    const system = prompt.messages[0]?.content ?? '';
    const user = prompt.messages[1]?.content ?? '';
    expect(system).toContain('{"beliefs":["..."]}');
    expect(system).not.toContain('"action"');
    expect(user).toContain('- Rent was charged: ¤600.');
    expect(user).toContain('cash');
    expect(prompt.estimatedTokens).toBeLessThan(1200);
  });

  it('drops the oldest lines first when the budget is tight', () => {
    const memories = Array.from({ length: 40 }, (_, i) => `Memory number ${i}`);
    const prompt = buildReflectionPrompt(input({ memories }), 300);
    const user = prompt.messages[1]?.content ?? '';
    expect(user).not.toContain('Memory number 0');
    expect(user).toContain('Memory number 39');
  });
});

describe('reflect', () => {
  it('saves beliefs as high-importance reflection memories', async () => {
    const llm = new MockLLM([good]);
    const result = await reflect(llm, input());
    expect(result.source).toBe('llm');
    expect(result.beliefs).toEqual(['I am falling behind on rent.']);
    expect(result.prompt).toContain('What happened today');

    const memories = beliefMemories(result.beliefs, 1234, { id: 'home_alex' });
    expect(memories).toEqual([
      {
        at: 1234,
        text: 'I am falling behind on rent.',
        importance: REFLECTION_IMPORTANCE,
        type: 'reflection',
        people: [],
        places: ['home_alex'],
      },
    ]);
    expect(REFLECTION_IMPORTANCE).toBeGreaterThan(7);
  });

  it('falls back to no reflection when the LLM fails', async () => {
    const result = await reflect(
      new FailingLLM(new LLMError('timeout', 'too slow')),
      input(),
    );
    expect(result.source).toBe('fallback');
    expect(result.beliefs).toEqual([]);
    expect(result.reason).toBe('timeout');
    expect(beliefMemories(result.beliefs, 1)).toEqual([]);
  });

  it('falls back when the reply is not beliefs', async () => {
    const result = await reflect(new MockLLM(['{"action":{"kind":"wait"}}']), input());
    expect(result.source).toBe('fallback');
    expect(result.beliefs).toEqual([]);
  });

  it('retries once on an empty reply before falling back', async () => {
    const llm = new MockLLM([new LLMError('invalid_response', 'no content'), good]);
    const result = await reflect(llm, input());
    expect(llm.callsMade).toBe(2);
    expect(result.beliefs).toEqual(['I am falling behind on rent.']);
  });
});

describe('NightlyReflector', () => {
  it('reflects once per game day, even if asked every tick', async () => {
    const llm = new MockLLM([good, '{"beliefs":["Life goes on."]}']);
    const reflector = new NightlyReflector(llm);
    expect(reflector.needsReflection({ dayOfYear: 5 })).toBe(true);
    const first = await reflector.ensure(input());
    expect(first.beliefs).toEqual(['I am falling behind on rent.']);
    // Same day: no second call.
    await reflector.ensure(input());
    expect(llm.callsMade).toBe(1);
    // Next day: a fresh reflection.
    const next = await reflector.ensure(
      input({ clock: { dayOfYear: 6, weekday: 4, season: 'spring', hour: 22, minute: 30 } }),
    );
    expect(next.beliefs).toEqual(['Life goes on.']);
    expect(llm.callsMade).toBe(2);
  });
});

describe('beliefs influence later behaviour', () => {
  it('a belief outranks routine events for matching situations', () => {
    const day = 86_400_000;
    const now = 10 * day;
    const belief: MemoryCandidate = {
      at: now - day,
      text: 'I am falling behind on rent.',
      importance: REFLECTION_IMPORTANCE,
      type: 'reflection',
      people: [],
      places: [],
    };
    const routine: MemoryCandidate = {
      at: now - 60_000,
      text: 'Had a meal at home.',
      importance: 2,
      type: 'event',
      people: [],
      places: [],
    };
    const ranked = rankMemories([routine, belief], now, ['rent'], 1);
    expect(ranked[0]?.memory.text).toBe('I am falling behind on rent.');
  });
});
