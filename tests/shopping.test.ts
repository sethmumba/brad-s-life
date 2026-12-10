import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { LOW_FOOD_STOCK, START_FOOD_STOCK } from '../sim/food.ts';
import { NEED_START } from '../sim/needs.ts';
import type { Needs } from '../sim/needs.ts';
import { createWorld } from '../sim/world.ts';
import { chooseAction, scoreActions } from '../sim/utility.ts';

const MINUTES_PER_TICK = (10 * 20) / 60; // 20x fixed tick

function rested(overrides: Partial<Needs> = {}): Needs {
  return {
    ...NEED_START,
    hunger: 90,
    energy: 90,
    hygiene: 90,
    fun: 90,
    bladder: 90,
    ...overrides,
  };
}

describe('food stock and shopping', () => {
  it('starts with meals in the pantry and flags a low stock', () => {
    expect(START_FOOD_STOCK).toBeGreaterThan(LOW_FOOD_STOCK);
  });

  it('with an empty pantry, an open shop, and hunger, shops instead of eating', () => {
    const world = createWorld();
    const clock = new SimClock({ startMinutes: 10 * 60 }); // shop open
    const ctx = {
      needs: rested({ hunger: 15 }),
      clock: clock.state,
      body: { x: -45, z: -13 },
      registry: world.registry,
      foodStock: 0,
      shopOpen: true,
    };
    expect(scoreActions(ctx).some((s) => s.request.kind === 'eat')).toBe(false);
    expect(chooseAction(ctx)?.kind).toBe('buy');
  });

  it('with an empty pantry and a closed shop, does not shop (and cannot eat)', () => {
    const world = createWorld();
    const clock = new SimClock({ startMinutes: 23 * 60 }); // after closing
    const ctx = {
      needs: rested({ hunger: 15 }),
      clock: clock.state,
      body: { x: -45, z: -13 },
      registry: world.registry,
      foodStock: 0,
      shopOpen: false,
    };
    expect(scoreActions(ctx).some((s) => s.request.kind === 'eat')).toBe(false);
    expect(chooseAction(ctx)?.kind).not.toBe('buy');
  });

  it('a full pantry keeps eating available and shopping uninteresting', () => {
    const world = createWorld();
    const clock = new SimClock({ startMinutes: 10 * 60 });
    const ctx = {
      needs: rested({ hunger: 15 }),
      clock: clock.state,
      body: { x: -45, z: -13 },
      registry: world.registry,
      foodStock: 5,
      shopOpen: true,
    };
    expect(chooseAction(ctx)).toEqual({ kind: 'eat', targetId: 'fridge_home' });
  });

  it('runs out of food, shops, and then eats, headless over part of a day', () => {
    const world = createWorld();
    const clock = new SimClock({ startMinutes: 10 * 60 });
    clock.setSpeed(20);
    const needs = rested({ hunger: 10 });
    const agent = new CharacterAgent(needs, { x: -45, z: -13 }, 0);
    const w: AgentWorld = {
      registry: world.registry,
      graph: world.graph,
      clock: clock.state,
      locations: world.locations,
    };

    // Enough ticks to walk to the shop, buy, walk home and eat — stopping
    // before the pantry drains again, so the refilled stock is still visible.
    for (let i = 0; i < 230; i += 1) {
      clock.tick();
      w.clock = clock.state;
      agent.tick(MINUTES_PER_TICK, w);
    }

    const kinds = agent.history.map((h) => h.kind);
    expect(kinds).toContain('buy');
    expect(kinds).toContain('eat');
    // The buy happens before the meal, and the pantry is restocked by it.
    expect(kinds.indexOf('buy')).toBeLessThan(kinds.indexOf('eat'));
    expect(agent.foodStock).toBeGreaterThan(0);
    expect(agent.foodStock).toBeLessThanOrEqual(6); // 6 bought minus 1 eaten or more
  });
});
