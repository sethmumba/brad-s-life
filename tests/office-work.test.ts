import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import type { Needs } from '../sim/needs.ts';
import { createWorld } from '../sim/world.ts';

// 20x: one fixed tick is (10 seconds * 20) / 60 game minutes.
const MINUTES_PER_TICK = (10 * 20) / 60;

/** Rested start so the work drive wins over the comfort drives. */
const RESTED: Partial<Needs> = {
  hunger: 90,
  energy: 90,
  hygiene: 90,
  fun: 90,
  bladder: 90,
};

describe('work earns money', () => {
  it('walks to the office desk during office hours and gets paid', () => {
    const clock = new SimClock({ startMinutes: 9 * 60 + 30 }); // Monday 09:30
    clock.setSpeed(20);
    const world = createWorld();
    const needs: Needs = { ...NEED_START, ...RESTED };
    const agent = new CharacterAgent(needs, { x: -45, z: -13 });
    const w: AgentWorld = {
      registry: world.registry,
      graph: world.graph,
      clock: clock.state,
      locations: world.locations,
    };

    // Run until the desk is reached, then measure pay from there (rent on the
    // 1st would otherwise mask the salary in the total).
    let cashAtWorkStart: number | null = null;
    let cashAfterWork: number | null = null;
    for (let i = 0; i < 200; i += 1) {
      clock.tick();
      w.clock = clock.state;
      agent.tick(MINUTES_PER_TICK, w);
      if (cashAtWorkStart === null && agent.current?.kind === 'work') {
        cashAtWorkStart = agent.ledger.cash;
      } else if (cashAtWorkStart !== null && agent.current?.kind !== 'work') {
        // The shift is over; stop before the evening errands spend the pay.
        cashAfterWork = agent.ledger.cash;
        break;
      }
    }

    expect(agent.history.some((h) => h.kind === 'work')).toBe(true);
    expect(agent.history.some((h) => h.targetId === 'desk_office')).toBe(true);
    expect(cashAtWorkStart).not.toBeNull();
    expect(cashAfterWork).not.toBeNull();
    expect(cashAfterWork!).toBeGreaterThan(cashAtWorkStart!); // paid
  });

  it('earns nothing for the same desk work on a Saturday', () => {
    const clock = new SimClock({
      startMinutes: 9 * 60,
      startDayOfYear: 6,
    }); // Saturday
    clock.setSpeed(20);
    const world = createWorld();
    const needs: Needs = { ...NEED_START, ...RESTED };
    const agent = new CharacterAgent(needs, { x: 15, z: -15.6 }); // at the desk
    const startingCash = agent.ledger.cash;
    agent.queue.enqueue({ kind: 'work', targetId: 'desk_office' });
    const w: AgentWorld = {
      registry: world.registry,
      graph: world.graph,
      clock: clock.state,
      locations: world.locations,
    };

    for (let i = 0; i < 120 / MINUTES_PER_TICK + 2; i += 1) {
      clock.tick();
      w.clock = clock.state;
      agent.tick(MINUTES_PER_TICK, w);
    }
    expect(agent.history[0]?.kind).toBe('work');
    expect(agent.ledger.cash).toBeCloseTo(startingCash); // weekday-only pay
  });

  it('is deterministic across two identical runs', () => {
    const run = () => {
      const clock = new SimClock({ startMinutes: 9 * 60 + 30, startDayOfYear: 8 });
      clock.setSpeed(20);
      const world = createWorld();
      const needs: Needs = { ...NEED_START, ...RESTED };
      const agent = new CharacterAgent(needs, { x: -45, z: -13 });
      const w: AgentWorld = {
        registry: world.registry,
        graph: world.graph,
        clock: clock.state,
        locations: world.locations,
      };
      for (let i = 0; i < 100; i += 1) {
        clock.tick();
        w.clock = clock.state;
        agent.tick(MINUTES_PER_TICK, w);
      }
      return { history: agent.history, cash: agent.ledger.cash };
    };
    expect(run()).toEqual(run());
  });
});
