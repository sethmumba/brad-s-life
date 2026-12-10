import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import type { Needs } from '../sim/needs.ts';
import { createWorld } from '../sim/world.ts';

const MINUTES_PER_TICK = (10 * 20) / 60;
const TICKS_PER_DAY = Math.round(86400 / 200);

/** A day of ticks; returns the agent and its action history with times. */
function runDay(startDayOfYear: number): {
  agent: CharacterAgent;
  needs: Needs;
  clock: SimClock;
} {
  const world = createWorld();
  const clock = new SimClock({ startMinutes: 6 * 60, startDayOfYear });
  clock.setSpeed(20);
  const needs: Needs = { ...NEED_START, hunger: 60, energy: 70 };
  const agent = new CharacterAgent(needs, { x: -46, z: -13 });
  const w: AgentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
  };
  for (let i = 0; i < TICKS_PER_DAY; i += 1) {
    clock.tick();
    w.clock = clock.state;
    agent.tick(MINUTES_PER_TICK, w);
  }
  return { agent, needs, clock };
}

const hourOf = (at: string): number => Number(at.split(':')[0]);

describe('a default weekday routine', () => {
  const day = runDay(1); // Monday
  const records = day.agent.history;

  it('works inside the weekday office window', () => {
    const work = records.filter((r) => r.kind === 'work');
    expect(work.length).toBeGreaterThan(0);
    for (const record of work) {
      const hour = hourOf(record.at);
      expect(hour).toBeGreaterThanOrEqual(9);
      expect(hour).toBeLessThan(17);
    }
  });

  it('spends the evening at home relaxing or eating, not working', () => {
    const evening = records.filter((r) => {
      const h = hourOf(r.at);
      return h >= 17 && h < 23;
    });
    expect(evening.some((r) => r.kind === 'relax' || r.kind === 'eat')).toBe(true);
    expect(evening.some((r) => r.kind === 'work')).toBe(false);
  });

  it('turns in for the night late in the evening', () => {
    // Only action starts are recorded, so a sleep begun at 22:36 is what the
    // late-night block produces; it runs through the small hours.
    const night = records.filter((r) => {
      const h = hourOf(r.at);
      return h >= 22 || h < 6;
    });
    expect(night.some((r) => r.kind === 'sleep')).toBe(true);
  });

  it('is deterministic: the same weekday twice gives the same history', () => {
    const a = runDay(1);
    const b = runDay(1);
    expect(a.agent.history).toEqual(b.agent.history);
  });
});
