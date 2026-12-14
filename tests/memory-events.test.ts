import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import {
  HUNGRY_NO_FOOD,
  MemoryWatcher,
  OVERWHELMED_STRESS,
  actionMemory,
} from '../sim/memory-events.ts';
import type { MemoryObservation } from '../sim/memory-events.ts';
import { NEED_START } from '../sim/needs.ts';
import { LOW_CASH } from '../sim/money.ts';
import { createWorld } from '../sim/world.ts';
import type { ActionRecord } from '../sim/agent.ts';

function base(overrides: Partial<MemoryObservation> = {}): MemoryObservation {
  return {
    now: 1000,
    clock: { dayOfYear: 5 },
    needs: { stress: 20, hunger: 70 },
    cash: 400,
    foodStock: 3,
    history: [],
    ...overrides,
  };
}

function record(at: string, kind: ActionRecord['kind']): ActionRecord {
  return { at, kind };
}

describe('event to memory', () => {
  it('scores only the notable action kinds, with a place when one is close', () => {
    expect(actionMemory('work', undefined)).toEqual({ text: 'Worked.', importance: 2 });
    expect(actionMemory('buy', 'Main Street Supermarket')).toEqual({
      text: 'Bought groceries at Main Street Supermarket.',
      importance: 3,
    });
    expect(actionMemory('eat', undefined)?.importance).toBe(2);
    // Walking, sleeping, relaxing and washing are routine, not memories.
    for (const kind of ['go_to', 'sleep', 'relax', 'shower', 'drive_to', 'wait'] as const) {
      expect(actionMemory(kind, undefined)).toBeNull();
    }
  });

  it('turns each new notable action into one memory and skips ones already seen', () => {
    const watcher = new MemoryWatcher();
    expect(
      watcher.observe(base({ history: [record('07:00', 'work'), record('07:05', 'go_to')] })),
    ).toEqual([
      { at: 1000, text: 'Worked.', importance: 2, type: 'event', people: [], places: [] },
    ]);
    // Re-observing the same log adds nothing new.
    expect(watcher.observe(base({ history: [record('07:00', 'work'), record('07:05', 'go_to')] }))).toEqual([]);
    // A new entry is picked up, with the place the body is standing at.
    const more = watcher.observe(
      base({
        now: 2000,
        history: [record('07:00', 'work'), record('07:05', 'go_to'), record('12:00', 'eat')],
        place: { id: 'home_alex', name: "Alex's house" },
      }),
    );
    expect(more).toEqual([
      {
        at: 2000,
        text: "Had a meal at Alex's house.",
        importance: 2,
        type: 'event',
        people: [],
        places: ['home_alex'],
      },
    ]);
  });

  it('logs rent once per charge, not once per tick', () => {
    const watcher = new MemoryWatcher();
    expect(watcher.observe(base({ rentDay: undefined }))).toEqual([]);
    const charged = watcher.observe(base({ rentDay: 5 }));
    expect(charged).toHaveLength(1);
    expect(charged[0]?.importance).toBe(6);
    expect(charged[0]?.text).toMatch(/Rent was charged/);
    // The same rentDay on later ticks is the same charge.
    expect(watcher.observe(base({ rentDay: 5 }))).toEqual([]);
    // The next month's charge is a new memory.
    expect(watcher.observe(base({ rentDay: 33 }))).toHaveLength(1);
  });

  it('logs a breakdown once when stress crosses the line', () => {
    const watcher = new MemoryWatcher();
    watcher.observe(base({ needs: { stress: OVERWHELMED_STRESS - 5, hunger: 70 } }));
    const crossed = watcher.observe(base({ needs: { stress: OVERWHELMED_STRESS + 5, hunger: 70 } }));
    expect(crossed.map((m) => m.text)).toEqual(['Felt overwhelmed by stress.']);
    expect(crossed[0]?.importance).toBe(7);
    // Staying high does not repeat it.
    expect(watcher.observe(base({ needs: { stress: OVERWHELMED_STRESS + 10, hunger: 70 } }))).toEqual([]);
    // Recovering and crossing again does.
    watcher.observe(base({ needs: { stress: 40, hunger: 70 } }));
    expect(
      watcher.observe(base({ needs: { stress: OVERWHELMED_STRESS, hunger: 70 } })),
    ).toHaveLength(1);
  });

  it('logs money running low once, and a skipped meal once', () => {
    const watcher = new MemoryWatcher();
    watcher.observe(base({ cash: LOW_CASH + 10, foodStock: 3 }));
    const low = watcher.observe(base({ cash: LOW_CASH - 1, foodStock: 3 }));
    expect(low.map((m) => m.text)).toEqual(['Money is running low.']);
    expect(watcher.observe(base({ cash: LOW_CASH - 2, foodStock: 3 }))).toEqual([]);

    const w2 = new MemoryWatcher();
    w2.observe(base({ needs: { stress: 20, hunger: HUNGRY_NO_FOOD + 10 }, foodStock: 0 }));
    const hungry = w2.observe(base({ needs: { stress: 20, hunger: HUNGRY_NO_FOOD }, foodStock: 0 }));
    expect(hungry.map((m) => m.text)).toEqual(['Was hungry with no food in the house.']);
    // Hungry but with stock is fine, so no memory.
    const w3 = new MemoryWatcher();
    w3.observe(base({ needs: { stress: 20, hunger: 70 }, foodStock: 0 }));
    expect(
      w3.observe(base({ needs: { stress: 20, hunger: HUNGRY_NO_FOOD }, foodStock: 2 })),
    ).toEqual([]);
  });

  it('does not replay an old log after the history shrinks (a fresh game)', () => {
    const watcher = new MemoryWatcher();
    watcher.observe(base({ history: [record('07:00', 'work'), record('09:00', 'eat')] }));
    // New life: empty log, then one entry. Only the new one is logged.
    expect(watcher.observe(base({ history: [] }))).toEqual([]);
    const fresh = watcher.observe(base({ history: [record('08:00', 'buy')], now: 5000 }));
    expect(fresh.map((m) => m.text)).toEqual(['Bought groceries.']);
  });

  it('keeps up with a log that is trimmed as it grows (step 13.1)', () => {
    const watcher = new MemoryWatcher();
    // The log holds one record at a time, sliding forward: the watcher sees
    // each record exactly once, even though the window moves every tick.
    let seen = 0;
    for (let i = 0; i < 20; i += 1) {
      const memories = watcher.observe(
        base({
          history: [record(`0${i % 10}`, 'work')],
          historyBase: seen,
          historyTotal: seen + 1,
        }),
      );
      seen += 1;
      expect(memories).toHaveLength(1);
      expect(memories[0]?.text).toBe('Worked.');
    }
  });

  it('does not miss a record that arrives in a trimmed window', () => {
    const watcher = new MemoryWatcher();
    // The consumer has read up to index 5; the log now holds 5, 6 and 7.
    watcher.observe(base({ history: [record('07:00', 'eat')], historyBase: 5, historyTotal: 6 }));
    const next = watcher.observe(
      base({
        history: [record('07:00', 'eat'), record('09:00', 'work'), record('12:00', 'buy')],
        historyBase: 5,
        historyTotal: 8,
      }),
    );
    expect(next.map((m) => m.text)).toEqual(['Worked.', 'Bought groceries.']);
  });

  it('starts again at the oldest record when it falls out of the window', () => {
    const watcher = new MemoryWatcher();
    // The watcher reads up to index 1 (it saw one record), then the log moves
    // on and now holds only 5, 6, 7. The records it missed are gone.
    watcher.observe(base({ history: [record('07:00', 'eat')], historyBase: 0, historyTotal: 1 }));
    const next = watcher.observe(
      base({
        history: [record('09:00', 'work'), record('12:00', 'buy'), record('15:00', 'eat')],
        historyBase: 5,
        historyTotal: 8,
      }),
    );
    // It fell out of the window, so it starts again at the oldest record the
    // log holds (index 5) rather than waiting for entries that never come.
    expect(next.map((m) => m.text)).toEqual(['Worked.', 'Bought groceries.', 'Had a meal.']);
  });

  it('a day of play produces a sensible memory list', () => {
    const world = createWorld();
    const clock = new SimClock({ startMinutes: 7 * 60 });
    clock.setSpeed(20);
    const agent = new CharacterAgent(
      { ...NEED_START, hunger: 30, energy: 10 },
      { x: -46, z: -13 },
    );
    const w: AgentWorld = {
      registry: world.registry,
      graph: world.graph,
      clock: clock.state,
      locations: world.locations,
    };
    const watcher = new MemoryWatcher();
    const memories: string[] = [];
    const minutesPerTick = 200 / 60;
    for (let i = 0; i < (24 * 60 * 60) / 200; i += 1) {
      clock.tick();
      w.clock = clock.state;
      agent.tick(minutesPerTick, w);
      for (const memory of watcher.observe({
        now: i,
        clock: clock.state,
        needs: agent.needs,
        cash: agent.ledger.cash,
        foodStock: agent.foodStock,
        history: agent.history,
        historyBase: agent.log.oldestIndex,
        historyTotal: agent.log.count,
        ...(agent.ledger.rentDay === undefined ? {} : { rentDay: agent.ledger.rentDay }),
      })) {
        memories.push(memory.text);
      }
    }
    const worked = agent.history.filter((h) => h.kind === 'work').length;
    const ate = agent.history.filter((h) => h.kind === 'eat').length;
    // Every work and meal in the log is represented in the memory list.
    expect(memories.filter((t) => t.startsWith('Worked')).length).toBe(worked);
    expect(memories.filter((t) => t.startsWith('Had a meal')).length).toBe(ate);
    expect(memories.length).toBeGreaterThan(0);
    // The list stays short and readable, not one line per tick.
    expect(memories.length).toBeLessThan(40);
  });
});
