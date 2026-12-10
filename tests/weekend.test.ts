// Weekend behaviour (instruction.md step 4.6): over one simulated Saturday and
// Sunday the character should leave the house, spend daylight at the park, and
// the action mix should differ visibly from a weekday.

import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { PARK_ID } from '../sim/park.ts';
import { createWorld } from '../sim/world.ts';

const MINUTES_PER_TICK = (10 * 20) / 60;

interface DayResult {
  history: readonly { at: string; kind: string; targetId?: string }[];
  parkTargets: string[];
}

/** Run one game day from 07:00 at 20×, in the house, and record what happened. */
function runDay(startDayOfYear: number): DayResult {
  const world = createWorld();
  const clock = new SimClock({ startMinutes: 7 * 60, startDayOfYear });
  clock.setSpeed(20);
  const agent = new CharacterAgent({ ...NEED_START }, { x: -46, z: -13 });
  const w: AgentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
  };
  // Packet of the day at 20×: 432 ticks.
  for (let i = 0; i < 432; i += 1) {
    clock.tick();
    w.clock = clock.state;
    agent.tick(MINUTES_PER_TICK, w);
  }
  const parkTargets = agent.history
    .filter((h) => h.kind === 'relax' && h.targetId?.includes('bench_park'))
    .map((h) => h.targetId!);
  return { history: agent.history, parkTargets };
}

describe('weekend behaviour', () => {
  // Day 1 is a Monday in this calendar, so day 6 is Saturday and day 7 Sunday.
  const saturday = runDay(6);
  const sunday = runDay(7);
  const monday = runDay(1);

  it('the character visits the park at the weekend', () => {
    expect(saturday.parkTargets.length).toBeGreaterThan(0);
    expect(sunday.parkTargets.length).toBeGreaterThan(0);
  });

  it('does not visit the park on a weekday', () => {
    expect(monday.parkTargets).toHaveLength(0);
  });

  it('does not go to work at the weekend', () => {
    expect(saturday.history.some((h) => h.kind === 'work')).toBe(false);
    expect(sunday.history.some((h) => h.kind === 'work')).toBe(false);
    expect(monday.history.some((h) => h.kind === 'work')).toBe(true);
  });

  it('weekend action mix visibly differs from a weekday', () => {
    const kinds = (day: DayResult) => new Set(day.history.map((h) => h.kind));
    expect(kinds(saturday).has('work')).toBe(false);
    expect(kinds(saturday).has('relax')).toBe(true);
    // Saturday has park relaxing; Monday never does.
    expect([...kinds(monday)].some((k) => k !== 'relax')).toBe(true);
    expect(saturday.history.length).not.toBe(monday.history.length);
  });

  it('the weekend is deterministic', () => {
    expect(runDay(6)).toEqual(saturday);
  });

  it('the park location is registered and open', () => {
    const world = createWorld();
    expect(world.locations.get(PARK_ID)).toBeDefined();
    expect(world.registry.byOffer('social').some((o) => o.location === PARK_ID)).toBe(true);
  });
});
