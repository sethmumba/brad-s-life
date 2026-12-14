// A full year headless (instruction.md step 10.7 "Done when": a full year runs
// headless without errors). One seeded life, no LLM, run across all 365 days:
// needs stay in range, the calendar drives the year (school holidays, Saturday
// market, the winter festival), and the run is reproducible.

import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { isFestivalDay, isSchoolHoliday } from '../sim/calendar.ts';
import { SimClock, GAME_SECONDS_PER_TICK } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { createWorld } from '../sim/world.ts';

const SPEED = 20;
const GAME_SECONDS_PER_STEP = GAME_SECONDS_PER_TICK * SPEED; // 200
const STEPS_PER_DAY = (24 * 60 * 60) / GAME_SECONDS_PER_STEP; // 432

interface YearResult {
  days: number;
  marketBuys: number;
  festivalDaySeen: boolean;
  holidaySchoolDays: number;
  maxCash: number;
  needsInRange: boolean;
}

function runYear(): YearResult {
  const world = createWorld();
  const clock = new SimClock({ startMinutes: 6 * 60 });
  clock.setSpeed(SPEED as 20);
  const agent = new CharacterAgent({ ...NEED_START, hunger: 60, energy: 70 }, { x: -46, z: -13 });
  const w: AgentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
  };

  let marketBuys = 0;
  let festivalDaySeen = false;
  let holidaySchoolDays = 0;
  let maxCash = 0;
  let needsInRange = true;

  for (let day = 0; day < 365; day += 1) {
    const dayOfYear = clock.state.dayOfYear;
    if (isFestivalDay(dayOfYear)) festivalDaySeen = true;
    if (isSchoolHoliday(dayOfYear)) holidaySchoolDays += 1;
    // The action log is trimmed as it grows (step 13.1), so the day's actions
    // are counted with the log's absolute counter, not its length.
    const before = agent.log.count;
    for (let t = 0; t < STEPS_PER_DAY; t += 1) {
      clock.tick();
      w.clock = clock.state;
      agent.tick(GAME_SECONDS_PER_STEP / 60, w);
    }
    marketBuys += agent.log
      .since(before)
      .records.filter((r) => r.kind === 'buy' && r.targetId?.startsWith('stall_')).length;
    for (const value of Object.values(agent.needs)) {
      if (value < 0 || value > 100) needsInRange = false;
    }
    maxCash = Math.max(maxCash, agent.ledger.cash);
  }

  return {
    days: 365,
    marketBuys,
    festivalDaySeen,
    holidaySchoolDays,
    maxCash,
    needsInRange,
  };
}

describe('a full year headless', () => {
  const year = runYear();

  it('runs all 365 days without throwing and keeps needs in range', () => {
    expect(year.days).toBe(365);
    expect(year.needsInRange).toBe(true);
  });

  it('visits the Saturday market across the year', () => {
    // Saturdoms are ~52 a year; the market trip should fire on some of them.
    expect(year.marketBuys).toBeGreaterThan(0);
  });

  it('has the winter festival and the school holidays in the calendar', () => {
    expect(year.festivalDaySeen).toBe(true);
    expect(year.holidaySchoolDays).toBeGreaterThan(10);
    // Earns money over the year (the life is liveable).
    expect(year.maxCash).toBeGreaterThan(0);
  });

  it('is reproducible', () => {
    expect(runYear()).toEqual(year);
  });
});
