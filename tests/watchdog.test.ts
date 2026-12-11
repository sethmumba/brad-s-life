// Step 6.8 — fallback guarantee: a mind call that hangs is abandoned and the
// utility AI keeps the character living. No network, no DOM.
import { describe, expect, it } from 'vitest';
import { withWatchdog } from '../mind/watchdog.ts';
import { TriggerMind } from '../mind/decision.ts';
import type { DecisionInput } from '../mind/decision.ts';
import type { LLMClient, LLMResponse } from '../mind/llm.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { createWorld } from '../sim/world.ts';
import { planBlockedTrigger } from '../mind/triggers.ts';
import { targetWorld, nearbyObjects, openPlaces } from '../mind/world-view.ts';

const world = createWorld();
const VIEW = { graph: world.graph, registry: world.registry, locations: world.locations };
const clock = new SimClock({ startMinutes: 7 * 60 }).state;

function input(): DecisionInput {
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
    objects: nearbyObjects(VIEW, -45, -13),
    places: openPlaces(VIEW, clock),
    world: targetWorld(VIEW),
    trigger: planBlockedTrigger({ kind: 'eat', targetId: 'fridge_home' }),
  };
}

/** A client that never answers: the worst case the watchdog exists for. */
class HangingLLM implements LLMClient {
  calls = 0;
  complete(): Promise<LLMResponse> {
    this.calls += 1;
    return new Promise<LLMResponse>(() => {});
  }
}

describe('withWatchdog', () => {
  it('passes a fast value straight through', async () => {
    const outcome = await withWatchdog(Promise.resolve(42), 1000);
    expect(outcome).toEqual({ ok: true, value: 42 });
  });

  it('reports a timeout instead of waiting forever', async () => {
    const outcome = await withWatchdog(new Promise<number>(() => {}), 20);
    expect(outcome.ok).toBe(false);
    expect(outcome.ok ? false : outcome.timedOut).toBe(true);
  });

  it('reports a rejection as an error outcome', async () => {
    const outcome = await withWatchdog(Promise.reject(new Error('boom')), 1000);
    expect(outcome.ok).toBe(false);
    expect(outcome.ok ? false : outcome.timedOut).toBe(false);
  });

  it('refuses a non-positive timeout', () => {
    expect(() => withWatchdog(Promise.resolve(1), 0)).toThrow();
  });
});

describe('TriggerMind fallback guarantee', () => {
  it('abandons a hanging call and leaves the utility AI in charge', async () => {
    const llm = new HangingLLM();
    const mind = new TriggerMind(llm, { perGameHour: 6, watchdogMs: 20 });
    const outcome = await mind.decide(input(), 7 * 3600);

    // No request, told why, one call spent, counted as a fallback.
    expect(outcome.request).toBeNull();
    expect(outcome.source).toBe('fallback');
    expect(outcome.reason).toBe('timeout');
    expect(mind.stats.fallbacks).toBe(1);
    expect(llm.calls).toBe(1);
    expect(mind.budget.usedThisHour).toBe(1);
    expect(mind.stats.declines).toBe(0);
  });

  it('does not cache an abandoned call, so the next hour asks again', async () => {
    const mm = { calls: 0 };
    const flaky: LLMClient = {
      complete: () => {
        mm.calls += 1;
        // First call hangs, the second answers with a valid action.
        if (mm.calls === 1) return new Promise<LLMResponse>(() => {});
        return Promise.resolve({
          text: '{"action":{"kind":"eat","targetId":"fridge_home"}}',
          model: 'test',
          tokensIn: 1,
          tokensOut: 1,
          latencyMs: 1,
        });
      },
    };
    const mind = new TriggerMind(flaky, { perGameHour: 6, watchdogMs: 20 });
    const first = await mind.decide(input(), 7 * 3600);
    expect(first.source).toBe('fallback');
    expect(mind.cache.size).toBe(0);
    const second = await mind.decide(input(), 9 * 3600);
    expect(second.request).toEqual({ kind: 'eat', targetId: 'fridge_home' });
  });
});
