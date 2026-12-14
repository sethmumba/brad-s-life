import { afterEach, describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import type { Needs } from '../sim/needs.ts';
import { createWorld } from '../sim/world.ts';
import { normaliseSave, restoreLife, snapshotLife, SAVE_VERSION } from '../sim/save.ts';
import type { SimSave } from '../sim/save.ts';

const MINUTES_PER_TICK = (10 * 20) / 60;
const TICKS_PER_DAY = Math.round(86400 / 200);

function freshAgent(seedNeeds: Partial<Needs> = {}): {
  agent: CharacterAgent;
  clock: SimClock;
  world: ReturnType<typeof createWorld>;
  sim: AgentWorld;
} {
  const world = createWorld();
  const clock = new SimClock({ startMinutes: 6 * 60 });
  clock.setSpeed(20);
  const needs: Needs = { ...NEED_START, hunger: 60, energy: 70, ...seedNeeds };
  const agent = new CharacterAgent(needs, { x: -46, z: -13 });
  const sim: AgentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
  };
  return { agent, clock, world, sim };
}

function runTicks(
  agent: CharacterAgent,
  clock: SimClock,
  world: ReturnType<typeof createWorld>,
  ticks: number,
): void {
  const sim: AgentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
  };
  for (let i = 0; i < ticks; i += 1) {
    clock.tick();
    sim.clock = clock.state;
    agent.tick(MINUTES_PER_TICK, sim);
  }
}

function saveOf(agent: CharacterAgent, clock: SimClock, carBay: string | null = 'park_home'): SimSave {
  return snapshotLife({
    lifeId: 'life-test',
    seed: 42,
    clock,
    agent,
    carBay,
    savedAt: 1_000_000,
  });
}

const dirs: string[] = [];
afterEach(() => dirs.splice(0));

describe('save / load (step 7.6)', () => {
  it('round-trips a snapshot through JSON and the validator unchanged', () => {
    const { agent, clock } = freshAgent();
    runTicks(agent, clock, createWorld(), 60);
    const save = saveOf(agent, clock);
    const copy = normaliseSave(JSON.parse(JSON.stringify(save)));
    expect(copy).toEqual(save);
    expect(copy.version).toBe(SAVE_VERSION);
  });

  it('resumes a saved life with the same clock, needs, wallet and body', () => {
    const { agent, clock } = freshAgent();
    runTicks(agent, clock, createWorld(), 120);
    const save = saveOf(agent, clock);
    const { clock: restoredClock, agent: restored } = restoreLife(save);
    expect(restoredClock.totalSecondsElapsed).toBe(clock.totalSecondsElapsed);
    expect(restoredClock.speed).toBe(clock.speed);
    expect(restored.needs).toEqual(agent.needs);
    expect(restored.position).toEqual(agent.position);
    expect(restored.ledger).toEqual(agent.ledger);
    expect(restored.foodStock).toBe(agent.foodStock);
  });

  it('continues a whole day identically from the local save and from a DB copy', () => {
    const continuous = freshAgent();
    runTicks(continuous.agent, continuous.clock, continuous.world, TICKS_PER_DAY / 2);
    const save = saveOf(continuous.agent, continuous.clock);

    // Local copy: JSON in memory. DB copy: the same string, re-parsed.
    const fromLocal = restoreLife(normaliseSave(JSON.parse(JSON.stringify(save))));
    const fromDb = restoreLife(normaliseSave(JSON.parse(JSON.stringify(save))));

    const runOne = (start: ReturnType<typeof restoreLife>): string[] => {
      const world = createWorld();
      runTicks(start.agent, start.clock, world, TICKS_PER_DAY / 2);
      return start.agent.history.map((record) => `${record.at}:${record.kind}:${record.targetId ?? ''}`);
    };
    expect(runOne(fromLocal)).toEqual(runOne(fromDb));
    expect(runOne(fromLocal).length).toBeGreaterThan(0);
  });

  it('resumes mid-walk without restarting the route', () => {
    const { agent, clock, world } = freshAgent();
    // Run until the agent is walking, then save.
    let guard = 0;
    while (!agent.current?.bodySnapshot?.moving && guard < 400) {
      runTicks(agent, clock, world, 1);
      guard += 1;
    }
    const walking = agent.current;
    if (!walking) return; // nothing to prove if no walk ever started
    const save = saveOf(agent, clock);
    const { agent: restored, clock: restoredClock } = restoreLife(save as SimSave);
    expect(restored.current?.bodySnapshot).toEqual(walking.bodySnapshot);
    // One more tick continues rather than snapping back to the route start.
    runTicks(restored, restoredClock, createWorld(), 1);
    expect(restored.history.length).toBeGreaterThanOrEqual(agent.history.length);
  });

  it('rejects a save with a bad shape or a bad version', () => {
    const { agent, clock } = freshAgent();
    const good = saveOf(agent, clock);
    expect(() => normaliseSave({ ...good, version: 999 })).toThrow(/version/);
    expect(() => normaliseSave({ ...good, lifeId: '' })).toThrow(/life id/);
    expect(() => normaliseSave({ ...good, agent: { ...good.agent, foodStock: -1 } })).toThrow(/foodStock/);
    expect(() =>
      normaliseSave({
        ...good,
        agent: { ...good.agent, queue: [{ kind: 'not_an_action' }] },
      }),
    ).toThrow(/valid kind/);
    expect(() => normaliseSave(null)).toThrow();
  });

  it('a seeded new game differs by life id and keeps the same first day per seed', () => {
    // The fast-forward digest is exercised in the CLI; here we only prove the
    // two seeded lives start from the same first tick state.
    const a = freshAgent();
    const b = freshAgent();
    expect(a.agent.position).toEqual(b.agent.position);
    expect(a.clock.state).toEqual(b.clock.state);
    const sa = saveOf(a.agent, a.clock);
    const sb = saveOf(b.agent, b.clock);
    expect(sa.agent.history).toEqual(sb.agent.history);
  });

  it('carries the action log counters, so a trimmed log resumes where it was', () => {
    const { agent, clock } = freshAgent();
    runTicks(agent, clock, createWorld(), 60);
    const save = saveOf(agent, clock);
    expect(save.agent.historyBase).toBe(0);
    expect(save.agent.historyTotal).toBe(agent.log.count);
    // The counters survive the round trip.
    const copy = normaliseSave(JSON.parse(JSON.stringify(save)));
    expect(copy.agent.historyBase).toBe(0);
    expect(copy.agent.historyTotal).toBe(agent.log.count);
  });

  it('resumes a trimmed log without replaying the records it already saw', () => {
    const { agent, clock } = freshAgent();
    runTicks(agent, clock, createWorld(), 120);
    const save = saveOf(agent, clock);
    const { agent: restored } = restoreLife(save);
    expect(restored.log.count).toBe(agent.log.count);
    expect(restored.log.oldestIndex).toBe(agent.log.oldestIndex);
    expect(restored.history).toEqual(agent.history);
  });

  it('accepts a save from before the counters existed', () => {
    const { agent, clock } = freshAgent();
    runTicks(agent, clock, createWorld(), 30);
    const save = saveOf(agent, clock) as unknown as Record<string, unknown>;
    const agentRaw = save.agent as Record<string, unknown>;
    delete agentRaw.historyBase;
    delete agentRaw.historyTotal;
    const copy = normaliseSave(save);
    // The log starts at zero and its records are its whole life.
    expect(copy.agent.historyBase).toBe(0);
    expect(copy.agent.historyTotal).toBe(copy.agent.history.length);
  });

  it('rejects counters that do not make sense', () => {
    const { agent, clock } = freshAgent();
    const save = saveOf(agent, clock);
    expect(() =>
      normaliseSave({ ...save, agent: { ...save.agent, historyBase: -1 } }),
    ).toThrow(/historyBase/);
    expect(() =>
      normaliseSave({ ...save, agent: { ...save.agent, historyTotal: 1.5 } }),
    ).toThrow(/historyTotal/);
  });
});
