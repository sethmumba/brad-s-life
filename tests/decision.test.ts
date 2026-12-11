import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { createLedger } from '../sim/money.ts';
import { createWorld } from '../sim/world.ts';
import { MockLLM, FailingLLM, LLMError } from '../mind/llm.ts';
import {
  TriggerMind,
  buildDecisionPrompt,
  decideAction,
} from '../mind/decision.ts';
import type { DecisionInput } from '../mind/decision.ts';
import {
  NeedTriggerDetector,
  DEFAULT_CALL_BUDGET_PER_GAME_HOUR,
  planBlockedTrigger,
} from '../mind/triggers.ts';
import { targetWorld, nearbyObjects, openPlaces } from '../mind/world-view.ts';

const world = createWorld();
const VIEW = { graph: world.graph, registry: world.registry, locations: world.locations };
const clock = new SimClock({ startMinutes: 7 * 60 }).state;
const objects = nearbyObjects(VIEW, -45, -13);

function input(overrides: Partial<DecisionInput> = {}): DecisionInput {
  return {
    clock,
    state: {
      weekday: 1,
      hour: 7,
      minute: 0,
      season: 'spring',
      locationName: "Alex's house",
      needs: { ...NEED_START },
      cash: 200,
      debt: 900,
      foodStock: 2,
      currentAction: null,
    },
    objects,
    places: openPlaces(VIEW, clock),
    world: targetWorld(VIEW),
    trigger: planBlockedTrigger({ kind: 'eat', targetId: 'fridge_home' }),
    ...overrides,
  };
}

const goodDecision = '{"action":{"kind":"eat","targetId":"fridge_home"}}';

describe('decideAction', () => {
  it('returns a validated action from a good reply', async () => {
    const llm = new MockLLM([goodDecision]);
    const outcome = await decideAction(llm, input());
    expect(outcome.source).toBe('llm');
    expect(outcome.request).toEqual({ kind: 'eat', targetId: 'fridge_home' });
    expect(llm.options[0]?.purpose).toBe('decision');
  });

  it('puts the trigger into the prompt', () => {
    const built = buildDecisionPrompt(input());
    const user = built.messages.find((m) => m.role === 'user')?.content ?? '';
    expect(user).toContain('Why now: could not eat at fridge_home');
  });

  it('carries retrieved memories into the sent prompt (step 7.4)', async () => {
    const llm = new MockLLM([goodDecision]);
    const outcome = await decideAction(
      llm,
      input({ memories: ['Money is running low.', 'Ate at home yesterday.'] }),
    );
    expect(outcome.prompt).toContain('Things you remember');
    expect(outcome.prompt).toContain('- Money is running low.');
    // The memories ride in the user message, before the objects list.
    const user = llm.calls[0]?.find((m) => m.role === 'user')?.content ?? '';
    expect(user).toContain('- Ate at home yesterday.');
  });

  it('rejects a hallucinated target and asks for no action', async () => {
    const llm = new MockLLM(['{"action":{"kind":"eat","targetId":"fridge_mars"}}']);
    const outcome = await decideAction(llm, input());
    expect(outcome.request).toBeNull();
    expect(outcome.reason).toBe('unknown_target');
  });

  it('returns null + the error kind when the call fails', async () => {
    const outcome = await decideAction(
      new FailingLLM(new LLMError('daily_quota', 'quota gone')),
      input(),
    );
    expect(outcome.request).toBeNull();
    expect(outcome.reason).toBe('daily_quota');
  });
});

describe('TriggerMind budget and cache', () => {
  it('caches a repeat of the same situation within the window', async () => {
    const llm = new MockLLM([goodDecision, goodDecision]);
    const mind = new TriggerMind(llm, { perGameHour: 6 });
    const at = 7 * 3600;
    const first = await mind.decide(input(), at);
    const again = await mind.decide(input(), at + 60);
    expect(first.source).toBe('llm');
    expect(again.source).toBe('cache');
    expect(again.request).toEqual({ kind: 'eat', targetId: 'fridge_home' });
    expect(llm.callsMade).toBe(1);
    expect(mind.stats.cacheHits).toBe(1);
  });

  it('refuses once the per-hour budget is spent', async () => {
    const llm = new MockLLM([goodDecision]);
    const mind = new TriggerMind(llm, { perGameHour: 1 });
    const at = 7 * 3600;
    const first = await mind.decide(input(), at);
    expect(first.source).toBe('llm');
    // A different trigger in the same hour: the budget is gone, so no call.
    const second = await mind.decide(
      input({ trigger: planBlockedTrigger({ kind: 'sleep', targetId: 'bed_home' }) }),
      at + 30,
    );
    expect(second.source).toBe('budget');
    expect(second.request).toBeNull();
    expect(llm.callsMade).toBe(1);
    expect(mind.stats.budgetSkips).toBe(1);
  });

  it('falls back to the utility AI on a bad reply without caching it', async () => {
    const llm = new MockLLM(['{"action":{"kind":"fly"}}', goodDecision]);
    const mind = new TriggerMind(llm, { perGameHour: 6 });
    const at = 7 * 3600;
    const bad = await mind.decide(input(), at);
    expect(bad.request).toBeNull();
    expect(mind.stats.declines).toBe(1);
    // The bad reply was not cached, so the same trigger asks again next hour.
    const good = await mind.decide(input(), at + 2 * 3600);
    expect(good.request).toEqual({ kind: 'eat', targetId: 'fridge_home' });
  });
});

describe('the call budget is never exceeded over a 3-day run', () => {
  it('spends at most the per-hour allowance in every game hour', async () => {
    // Drives the real agent + trigger detector for three days; every decide()
    // is awaited, so the count is exactly what the worker would see.
    const localWorld = createWorld();
    const localClock = new SimClock({ startMinutes: 6 * 60, startDayOfYear: 1 });
    const agent = new CharacterAgent({ ...NEED_START }, { x: -46, z: -13 }, 3, createLedger());
    const w: AgentWorld = {
      registry: localWorld.registry,
      graph: localWorld.graph,
      clock: localClock.state,
      locations: localWorld.locations,
    };
    const llm = new MockLLM([]);
    const mind = new TriggerMind(llm, { perGameHour: DEFAULT_CALL_BUDGET_PER_GAME_HOUR });
    const detector = new NeedTriggerDetector();
    detector.update(agent.needs);

    const minutesPerTick = (10 * 20) / 60;
    const ticksPerDay = Math.round(86400 / 200);
    let maxPerHour = 0;
    const perHour = new Map<number, number>();

    for (let day = 0; day < 3; day += 1) {
      for (let i = 0; i < ticksPerDay; i += 1) {
        localClock.tick();
        w.clock = localClock.state;
        agent.tick(minutesPerTick, w);
        for (const trigger of detector.update(agent.needs)) {
          const at = localClock.totalSecondsElapsed;
          const hour = Math.floor(at / 3600);
          const outcome = await mind.decide(
            {
              ...input(),
              clock: localClock.state,
              state: { ...input().state, needs: agent.needs, hour: localClock.state.hour },
              trigger,
            },
            at,
          );
          expect(outcome.source).toBe('llm'); // mock always replies, budget permitting
          const count = (perHour.get(hour) ?? 0) + 1;
          perHour.set(hour, count);
          maxPerHour = Math.max(maxPerHour, count);
        }
      }
    }

    expect(maxPerHour).toBeGreaterThan(0); // triggers really did fire
    expect(maxPerHour).toBeLessThanOrEqual(DEFAULT_CALL_BUDGET_PER_GAME_HOUR);
    expect(mind.stats.calls).toBeLessThanOrEqual(
      3 * 24 * DEFAULT_CALL_BUDGET_PER_GAME_HOUR,
    );
    expect(mind.stats.budgetSkips).toBeGreaterThanOrEqual(0);
  });
});
