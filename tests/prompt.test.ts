import { describe, expect, it } from 'vitest';
import { createWorld } from '../sim/world.ts';
import { NEED_KEYS } from '../sim/needs.ts';
import type { Needs } from '../sim/needs.ts';
import {
  DEFAULT_PROFILE,
  buildPrompt,
  promptText,
  worstNeeds,
} from '../mind/prompt.ts';
import type { NearbyObject, OpenPlace, PromptInput } from '../mind/prompt.ts';
import { estimateMessagesTokens } from '../mind/llm.ts';

const world = createWorld();

const needs: Needs = Object.fromEntries(NEED_KEYS.map((key) => [key, 70])) as Needs;
needs.hunger = 12;
needs.energy = 35;

const objects: NearbyObject[] = world.registry
  .all()
  .map((object) => ({
    id: object.id,
    name: object.type,
    offers: object.offers,
    distance: 3,
  }));

/** A list longer than the builder's cap, to prove the cap and trimming work. */
const manyObjects: NearbyObject[] = Array.from({ length: 20 }, (_, i) => ({
  id: `obj_${i}`,
  name: 'prop',
  offers: ['relax'],
  distance: i,
}));

const places: OpenPlace[] = world.locations.all().map((location) => ({
  id: location.id,
  name: location.name,
  type: location.type,
  nodeIds: location.entrances.map((entrance) => entrance.nodeId),
}));

const base: PromptInput = {
  task: 'decide',
  state: {
    weekday: 1,
    hour: 8,
    minute: 15,
    season: 'spring',
    locationName: "Alex's house",
    needs,
    cash: 212,
    debt: 900,
    foodStock: 2,
    currentAction: null,
    trigger: 'hunger crossed 30',
  },
  objects,
  places,
};

describe('prompt builder', () => {
  it('writes a readable prompt with the character, state and world', () => {
    const built = buildPrompt(base);
    const text = promptText(built);
    expect(text).toContain(DEFAULT_PROFILE.name);
    expect(text).toContain(DEFAULT_PROFILE.personality);
    expect(text).toContain('Tuesday 08:15, spring');
    expect(text).toContain("Alex's house");
    expect(text).toContain('hunger crossed 30');
    expect(text).toContain('hunger 12');
    expect(text).toContain('$212 cash');
    expect(text).toContain('2 meals at home');
    expect(text).toContain('fridge_home');
    expect(text).toMatch(/^- eat: .*fridge_home/m);
    // The schema is there, so the model knows the exact shape.
    expect(text).toContain('"plan"');
  });

  it('keeps the estimated size under 1500 tokens with a full world', () => {
    const built = buildPrompt({ ...base, objects: manyObjects });
    expect(built.estimatedTokens).toBeLessThanOrEqual(1500);
    expect(built.trimmed).toBe(true); // 20 objects > the cap
  });

  it('caps objects and places before measuring', () => {
    const built = buildPrompt({ ...base, objects: manyObjects });
    const text = promptText(built);
    // One line per action group; every object appears at most once per offer.
    const listed = text.split('\n').filter((line) => line.startsWith('- obj_')).length;
    expect(listed).toBeLessThanOrEqual(12);
  });

  it('drops lists to meet a tight budget and says so', () => {
    const built = buildPrompt({ ...base, objects: manyObjects, tokenBudget: 700 });
    expect(built.estimatedTokens).toBeLessThanOrEqual(700);
    expect(built.trimmed).toBe(true);
    // The character and time survive even when the lists go.
    expect(promptText(built)).toContain('Tuesday 08:15');
  });

  it('reports nothing trimmed when the world is already small', () => {
    const built = buildPrompt({
      ...base,
      objects: objects.slice(0, 3),
      places: places.slice(0, 2),
    });
    expect(built.trimmed).toBe(false);
  });

  it('asks a plan question when the task is plan', () => {
    const text = promptText(buildPrompt({ ...base, task: 'plan' }));
    expect(text).toContain("Write today's plan");
    expect(text).not.toContain('Choose the single next action');
  });

  it('names the worst needs, lowest first', () => {
    expect(worstNeeds(needs, 2)).toEqual(['hunger', 'energy']);
    expect(worstNeeds({ ...needs, bladder: 1 } as Needs, 1)).toEqual(['bladder']);
  });

  it('says "none" when no objects are nearby and handles a missing pantry', () => {
    const built = buildPrompt({
      ...base,
      objects: [],
      places: [],
      state: { ...base.state, foodStock: undefined },
    });
    const text = promptText(built);
    expect(text).toContain('Objects near you right now: none.');
    expect(text).not.toContain('meals at home');
  });

  it('estimates the same tokens the LLM client would bill', () => {
    const built = buildPrompt(base);
    expect(built.estimatedTokens).toBe(estimateMessagesTokens(built.messages));
  });
});

describe('memories in the prompt', () => {
  it('lists retrieved memories as a past block, most relevant first', () => {
    const text = promptText(
      buildPrompt({ ...base, memories: ['Paid the rent yesterday.', 'Rent is tight.'] }),
    );
    expect(text).toContain('Things you remember');
    expect(text).toContain('- Paid the rent yesterday.');
    const first = text.indexOf('- Paid the rent yesterday.');
    const second = text.indexOf('- Rent is tight.');
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(first);
  });

  it('omits the block when there are no memories', () => {
    expect(promptText(buildPrompt(base))).not.toContain('Things you remember');
  });

  it('collapses repeated memory lines', () => {
    const text = promptText(
      buildPrompt({ ...base, memories: ['Had a meal.', 'Had a meal.', 'Worked.'] }),
    );
    expect(text.match(/- Had a meal\./g)).toHaveLength(1);
  });

  it('caps memories before measuring and drops them first under a tight budget', () => {
    const many = Array.from({ length: 20 }, (_, i) => `memory number ${i}`);
    const built = buildPrompt({ ...base, memories: many, tokenBudget: 750 });
    expect(built.estimatedTokens).toBeLessThanOrEqual(750);
    expect(built.trimmed).toBe(true);
    // The character and time survive even when the memory list goes.
    expect(promptText(built)).toContain('Tuesday 08:15');
  });
});
