import { describe, expect, it } from 'vitest';
import { ActionQueue } from '../sim/action-queue.ts';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { createHome } from '../sim/home.ts';
import { createTestMap } from '../sim/map.ts';
import { NEED_START } from '../sim/needs.ts';
import type { Needs } from '../sim/needs.ts';
import { CHOICE_THRESHOLD, chooseAction, timeBonus, urgency } from '../sim/utility.ts';
import type { UtilityContext } from '../sim/utility.ts';

// One game day at 20x: one fixed tick = 200 game seconds = 10/3 game minutes.
const MINUTES_PER_TICK = 200 / 60;
const TICKS_PER_DAY = Math.round(86400 / 200);

interface DayResult {
  needs: Needs;
  agent: CharacterAgent;
  clock: SimClock;
  maxEnergyAfter: number;
}

function runDay(start: Partial<Needs> = {}, startBody = { x: -46, z: -13 }): DayResult {
  const home = createHome();
  const clock = new SimClock({ startMinutes: 7 * 60 });
  clock.setSpeed(20);
  const needs: Needs = { ...NEED_START, hunger: 30, energy: 10, bladder: 80, ...start };
  const agent = new CharacterAgent(needs, startBody);

  let maxEnergyAfter = needs.energy;

  for (let i = 0; i < TICKS_PER_DAY; i += 1) {
    clock.tick();
    const world: AgentWorld = { registry: home.registry, graph: createTestMap().graph, clock: clock.state };
    agent.tick(MINUTES_PER_TICK, world);
    if (agent.history.length > 0) maxEnergyAfter = Math.max(maxEnergyAfter, needs.energy);
  }
  return { needs, agent, clock, maxEnergyAfter };
}

describe('utility scoring', () => {
  it('urgency rises as a need empties and is 1 when empty', () => {
    expect(urgency(100)).toBe(0);
    expect(urgency(0)).toBe(1);
    expect(urgency(50)).toBeCloseTo(0.25);
    expect(urgency(30)).toBeGreaterThan(urgency(60));
  });

  it('prefers sleeping at night over sleeping mid-morning', () => {
    const at = (hour: number) => ({ ...new SimClock({ startMinutes: hour * 60 }).state });
    expect(timeBonus('sleep', at(23))).toBeGreaterThan(timeBonus('sleep', at(11)));
    expect(timeBonus('work', at(10))).toBeGreaterThan(timeBonus('work', at(22)));
  });

  it('picks the toilet when the bladder is the emptiest need', () => {
    const home = createHome();
    home.registry.add({
      id: 'toilet_home',
      type: 'toilet',
      location: 'home_alex',
      position: { x: -46, z: -13 },
      offers: ['bladder'],
      useTime: 5,
      effects: { bladder: 80 },
      capacity: 1,
    });
    const ctx: UtilityContext = {
      needs: { ...NEED_START, hunger: 60, energy: 60, bladder: 5 },
      clock: new SimClock({ startMinutes: 12 * 60 }).state,
      body: { x: -46, z: -13 },
      registry: home.registry,
    };
    expect(chooseAction(ctx)).toEqual({ kind: 'use_toilet', targetId: 'toilet_home' });
  });

  it('picks the nearer fridge when two offer food', () => {
    const home = createHome();
    home.registry.add({
      id: 'fridge_far',
      type: 'fridge',
      location: 'home_alex',
      position: { x: -46.5, z: -14 },
      offers: ['eat'],
      useTime: 30,
      effects: { hunger: 40 },
      capacity: 1,
    });
    const ctx: UtilityContext = {
      needs: { ...NEED_START, hunger: 5 },
      clock: new SimClock({ startMinutes: 12 * 60 }).state,
      body: { x: -46.5, z: -14.5 },
      registry: home.registry,
    };
    expect(chooseAction(ctx)?.targetId).toBe('fridge_far');
  });

  it('returns null when nothing is urgent', () => {
    const home = createHome();
    const ctx: UtilityContext = {
      needs: { ...NEED_START, hunger: 95, energy: 95, hygiene: 95, fun: 95, bladder: 95 },
      clock: new SimClock({ startMinutes: 12 * 60 }).state,
      body: { x: -46, z: -13 },
      registry: home.registry,
    };
    expect(chooseAction(ctx)).toBeNull();
    expect(CHOICE_THRESHOLD).toBeLessThan(urgency(25));
  });
});

describe('action queue', () => {
  it('is first in, first out', () => {
    const queue = new ActionQueue();
    queue.enqueue({ kind: 'wait' });
    queue.enqueue({ kind: 'relax', targetId: 'sofa_home' });
    expect(queue.size).toBe(2);
    expect(queue.shift()).toEqual({ kind: 'wait' });
    expect(queue.shift()?.kind).toBe('relax');
    expect(queue.shift()).toBeUndefined();
    expect(queue.size).toBe(0);
  });
});

describe('a lived day', () => {
  it('starting hungry and tired, eats and sleeps more than once a day', () => {
    const { agent } = runDay();
    const kinds = agent.history.map((h) => h.kind);
    expect(kinds.filter((k) => k === 'eat').length).toBeGreaterThanOrEqual(2);
    expect(kinds.filter((k) => k === 'sleep').length).toBeGreaterThanOrEqual(1);
  });

  it('walks to an object before using it, and uses it once in reach', () => {
    const { agent } = runDay();
    const history = agent.history.slice(0, 2);
    expect(history[0]?.kind).toBe('go_to');
    expect(history[1]?.kind).toBe(history[0]?.targetId === 'bed_home' ? 'sleep' : 'eat');
    expect(history[1]?.targetId).toBe(history[0]?.targetId);
  });

  it('recovers energy and ends the day fed, not starving', () => {
    const { needs, maxEnergyAfter } = runDay();
    expect(maxEnergyAfter).toBeGreaterThan(50);
    expect(needs.hunger).toBeGreaterThan(0);
    expect(needs.health).toBeGreaterThan(80);
  });

  it('is deterministic: the same day twice gives the same history and needs', () => {
    const a = runDay();
    const b = runDay();
    expect(a.agent.history).toEqual(b.agent.history);
    expect(a.needs).toEqual(b.needs);
  });

  it('runs a queued action before the utility AI chooses', () => {
    const home = createHome();
    const clock = new SimClock({ startMinutes: 12 * 60 });
    const agent = new CharacterAgent({ ...NEED_START }, { x: -44.6, z: -17 });
    agent.queue.enqueue({ kind: 'relax', targetId: 'sofa_home' });
    const world: AgentWorld = { registry: home.registry, graph: createTestMap().graph, clock: clock.state };
    agent.tick(1, world);
    expect(agent.history[0]).toEqual({ at: '12:00', kind: 'relax', targetId: 'sofa_home' });
  });
});
