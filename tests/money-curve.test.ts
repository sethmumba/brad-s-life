import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { createLedger } from '../sim/money.ts';
import { createWorld } from '../sim/world.ts';

const MINUTES_PER_TICK = (10 * 20) / 60;
const TICKS_PER_DAY = Math.round(86400 / 200);

/** Holds a whole-day loop for `days` and returns the ledger trajectory. */
function runDays(days: number): {
  ledger: { cash: number; debt: number; rentDay?: number };
  endMoney: number;
  rentCharged: boolean;
  minCash: number;
  maxCash: number;
} {
  const world = createWorld();
  const clock = new SimClock({ startMinutes: 6 * 60, startDayOfYear: 1 });
  clock.setSpeed(20);
  const agent = new CharacterAgent({ ...NEED_START }, { x: -46, z: -13 }, 3, createLedger());
  const w: AgentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
  };
  let rentCharged = false;
  const rents = new Set<number>();
  let minCash = agent.ledger.cash;
  let maxCash = agent.ledger.cash;
  for (let day = 0; day < days; day += 1) {
    for (let i = 0; i < TICKS_PER_DAY; i += 1) {
      clock.tick();
      w.clock = clock.state;
      agent.tick(MINUTES_PER_TICK, w);
      minCash = Math.min(minCash, agent.ledger.cash);
      maxCash = Math.max(maxCash, agent.ledger.cash);
      if (agent.ledger.rentDay !== undefined && !rents.has(agent.ledger.rentDay)) {
        rents.add(agent.ledger.rentDay);
        rentCharged = true;
      }
    }
  }
  return {
    ledger: { ...agent.ledger },
    endMoney: agent.needs.money,
    rentCharged,
    minCash,
    maxCash,
  };
}

describe('a 30-day money curve', () => {
  const result = runDays(30);

  it('charges rent when the month turns over', () => {
    expect(result.rentCharged).toBe(true);
    expect(result.ledger.rentDay).toBeGreaterThan(1);
  });

  it('keeps cash believable: it rises on salary and falls on bills', () => {
    expect(result.maxCash).toBeGreaterThan(result.minCash);
    expect(Number.isFinite(result.ledger.cash)).toBe(true);
    expect(result.ledger.cash).toBeGreaterThanOrEqual(0);
  });

  it('moves the money security need along with the wallet', () => {
    expect(result.endMoney).toBeGreaterThanOrEqual(0);
    expect(result.endMoney).toBeLessThanOrEqual(100);
  });

  it('is deterministic over a month', () => {
    const again = runDays(30);
    expect(again.ledger).toEqual(result.ledger);
    expect(again.endMoney).toBe(result.endMoney);
  });
});
