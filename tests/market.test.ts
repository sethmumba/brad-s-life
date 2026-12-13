// The Saturday market and the winter festival in the live sim (step 10.7): the
// stalls only score on Saturday morning, a Saturday trip happens in a real run,
// the market is not open on a weekday, and the festival pulls the character to
// the park on its one evening.

import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { FESTIVAL_DAY, MARKET_HOURS } from '../sim/calendar.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import type { Needs } from '../sim/needs.ts';
import { MARKET_ID, createMarket } from '../sim/market.ts';
import { PARK_ID } from '../sim/park.ts';
import { createTestMap } from '../sim/map.ts';
import { scoreActions } from '../sim/utility.ts';
import type { UtilityContext } from '../sim/utility.ts';
import { isOpen } from '../sim/location.ts';
import { createWorld } from '../sim/world.ts';

const MINUTES_PER_TICK = (10 * 20) / 60;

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

const world = createWorld();

/** A Saturday 10:00 utility context with a half-empty pantry. */
function saturdayContext(foodStock: number): UtilityContext {
  const clock = new SimClock({ startMinutes: 10 * 60, startDayOfYear: 6 });
  return {
    needs: rested({ hunger: 40 }),
    clock: clock.state,
    body: { x: -45, z: -13 },
    registry: world.registry,
    foodStock,
    shopOpen: true,
  };
}

describe('the market square', () => {
  it('registers two stalls and a location open only on Saturday', () => {
    const market = createMarket(createTestMap().graph);
    expect(market.registry.byOffer('buy').map((o) => o.id)).toEqual([
      'stall_greengrocer',
      'stall_bakery',
    ]);
    // Saturday 10:00 open; Monday 10:00 closed.
    expect(isOpen(market.location.openingHours, { weekday: 5, hour: 10, minute: 0 })).toBe(true);
    expect(isOpen(market.location.openingHours, { weekday: 1, hour: 10, minute: 0 })).toBe(false);
    expect(isOpen(market.location.openingHours, { weekday: 5, hour: MARKET_HOURS.close, minute: 0 })).toBe(false);
    // The square is part of the one merged world the brain reads.
    expect(world.locations.get(MARKET_ID)?.type).toBe('market');
    expect(world.registry.get('stall_bakery')?.location).toBe(MARKET_ID);
  });

  it('is scoreable on a Saturday morning but gated off on a weekday', () => {
    const saturday = saturdayContext(3);
    const saturdayStalls = scoreActions(saturday).filter((s) =>
      s.request.targetId?.startsWith('stall_'),
    );
    expect(saturdayStalls.length).toBe(1);

    // Same pantry on a Tuesday: the location gate removes the stalls.
    const tuesdayClock = new SimClock({ startMinutes: 10 * 60, startDayOfYear: 2 });
    const tuesday: UtilityContext = {
      ...saturday,
      clock: tuesdayClock.state,
      locationOpen: (id) => {
        const location = world.locations.get(id);
        return location ? isOpen(location.openingHours, tuesdayClock.state) : true;
      },
    };
    expect(
      scoreActions(tuesday).some((s) => s.request.targetId?.startsWith('stall_')),
    ).toBe(false);
    // With the gate in place on Saturday too, the stall is still reachable.
    const gatedSaturday: UtilityContext = {
      ...saturday,
      locationOpen: (id) => {
        const location = world.locations.get(id);
        return location ? isOpen(location.openingHours, saturday.clock) : true;
      },
    };
    expect(
      scoreActions(gatedSaturday).some((s) => s.request.targetId?.startsWith('stall_')),
    ).toBe(true);
  });

  it('sends the character to a stall on a real Saturday run', () => {
    const clock = new SimClock({ startMinutes: 8 * 60, startDayOfYear: 6 });
    clock.setSpeed(20);
    const agent = new CharacterAgent(rested({ hunger: 45 }), { x: -46, z: -13 }, 2);
    const w: AgentWorld = {
      registry: world.registry,
      graph: world.graph,
      clock: clock.state,
      locations: world.locations,
    };
    for (let i = 0; i < 432; i += 1) {
      clock.tick();
      w.clock = clock.state;
      agent.tick(MINUTES_PER_TICK, w);
    }
    // A market buy happened, and never on a weekday (this run is a Saturday).
    const bought = agent.history.some(
      (h) => h.kind === 'buy' && h.targetId?.startsWith('stall_'),
    );
    expect(bought).toBe(true);
    // It happened inside the market window.
    const at = agent.history.find((h) => h.kind === 'buy' && h.targetId?.startsWith('stall_'))!;
    const hour = Number(at.at.slice(0, 2));
    expect(hour).toBeGreaterThanOrEqual(MARKET_HOURS.open);
    expect(hour).toBeLessThan(MARKET_HOURS.close);
  });
});

describe('the winter festival', () => {
  it('sends the festival-evening relax to the park, not the sofa', () => {
    // FESTIVAL_DAY 357 lands on a Sunday this calendar; 18:00 is past the hike
    // window, so the festival is the evening's outing.
    const clock = new SimClock({ startMinutes: 18 * 60, startDayOfYear: FESTIVAL_DAY });
    const ctx: UtilityContext = {
      needs: rested({ fun: 40 }),
      clock: clock.state,
      body: { x: -45, z: -13 },
      registry: world.registry,
      foodStock: 4,
      shopOpen: true,
    };
    const relaxTarget = (c: UtilityContext) => {
      const relax = scoreActions(c).find((s) => s.request.kind === 'relax');
      return relax ? world.registry.get(relax.request.targetId!)?.location : undefined;
    };
    expect(relaxTarget(ctx)).toBe(PARK_ID);

    // A week earlier, same Sunday and hour, the sofa wins and the park is out.
    const ordinaryClock = new SimClock({ startMinutes: 18 * 60, startDayOfYear: FESTIVAL_DAY - 7 });
    expect(ordinaryClock.state.weekday).toBe(clock.state.weekday);
    expect(relaxTarget({ ...ctx, clock: ordinaryClock.state })).not.toBe(PARK_ID);
  });
});
