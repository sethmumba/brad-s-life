import { describe, expect, it } from 'vitest';
import { describeDrives, planLines } from '../client/src/brain-inspector.ts';
import { NEED_START } from '../sim/needs.ts';
import type { PlanState } from '../sim/state.ts';
import { SimClock } from '../sim/clock.ts';
import { createWorld } from '../sim/world.ts';
import { MockLLM } from '../mind/llm.ts';
import { decideAction } from '../mind/decision.ts';
import { nearbyObjects, openPlaces, targetWorld } from '../mind/world-view.ts';
import { planBlockedTrigger } from '../mind/triggers.ts';

describe('brain inspector', () => {
  it('names the needs pressing hardest, with stress ranked high-is-bad', () => {
    const needs = { ...NEED_START, hunger: 82, energy: 12, stress: 90 };
    // stress 90 is worse than energy 12, so it leads.
    const text = describeDrives(needs, 2);
    expect(text).toBe('stress 90, energy 12');
  });

  it('counts a need as urgent by its distance from good, not raw value', () => {
    const needs = { ...NEED_START, hunger: 0, energy: 50 };
    // No other need below 50 in NEED_START, so hunger (0) must lead.
    expect(describeDrives(needs, 1)).toBe('hunger 0');
  });

  it('renders one line per plan block and nothing without a plan', () => {
    const plan: PlanState = {
      source: 'llm',
      blocks: [
        { startHour: 9, endHour: 17, label: 'work', kind: 'work' },
        { startHour: 23, endHour: 31, label: 'night', kind: 'sleep' },
      ],
    };
    expect(planLines(plan)).toEqual(['9-17 work', '23-31 night']);
    expect(planLines(undefined)).toEqual([]);
  });

  it('a decision carries the exact prompt and raw reply for the inspector', async () => {
    const world = createWorld();
    const view = {
      graph: world.graph,
      registry: world.registry,
      locations: world.locations,
    };
    const clock = new SimClock({ startMinutes: 7 * 60 }).state;
    const objects = nearbyObjects(view, -45, -13);
    const outcome = await decideAction(new MockLLM(['{"action":{"kind":"eat","targetId":"fridge_home"}}']), {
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
      places: openPlaces(view, clock),
      world: targetWorld(view),
      trigger: planBlockedTrigger({ kind: 'eat', targetId: 'fridge_home' }),
    });
    // The inspector shows what was actually sent and what came back (step 6.9).
    expect(outcome.prompt).toContain('You are the mind of Alex Morgan');
    expect(outcome.prompt).toContain('Why now: could not eat at fridge_home');
    expect(outcome.rawReply).toBe('{"action":{"kind":"eat","targetId":"fridge_home"}}');
  });
});
