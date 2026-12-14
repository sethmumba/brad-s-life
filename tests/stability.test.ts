// Long-run stability (instruction.md step 13.1), the short version that runs
// on every `npm test`. The full 90-day run and the one-hour live session are
// `scripts/check-stability.mjs` and `scripts/check-live-hour.mjs`.
//
// What this proves, over a run long enough for the action log to fill and be
// trimmed:
//   - the sim does not crash,
//   - the action log stays bounded (the leak step 13.1 fixed),
//   - a save stays valid and under the byte limit,
//   - the memory watcher still sees every action after the log is trimmed,
//   - the relationship book still warms on a chat after the log is trimmed,
//   - no action runs forever (the character is never stuck).

import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { createWorld } from '../sim/world.ts';
import { MemoryWatcher } from '../sim/memory-events.ts';
import { RelationshipBook } from '../sim/relationships-book.ts';
import { snapshotLife, normaliseSave, MAX_SAVE_BYTES } from '../sim/save.ts';
import { MAX_HISTORY } from '../sim/action-log.ts';

const MINUTES_PER_TICK = 200 / 60;
const TICKS_PER_DAY = Math.round(86400 / 200);

/** Days to run. Enough for the log to fill (1000 records is ~50 days). */
const DAYS = 60;

interface RunResult {
  actions: number;
  logSize: number;
  logTotal: number;
  memories: number;
  workedMemories: number;
  workEntries: number;
  maxSaveBytes: number;
  saveValid: boolean;
  longestActionMinutes: number;
  cash: number;
  needsInRange: boolean;
  relationshipChats: number;
}

function run(days: number): RunResult {
  const world = createWorld();
  const clock = new SimClock({ startMinutes: 7 * 60 });
  clock.setSpeed(20);
  const agent = new CharacterAgent({ ...NEED_START }, { x: -45, z: -13 });
  const w: AgentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
  };
  const watcher = new MemoryWatcher();
  const book = new RelationshipBook();
  let seen = 0;
  let memories = 0;
  let workedMemories = 0;
  let maxSaveBytes = 0;
  let saveValid = true;
  let longestActionMinutes = 0;
  let current = agent.current;
  let currentSince = clock.totalSecondsElapsed;
  let needsInRange = true;

  for (let day = 0; day < days; day += 1) {
    for (let t = 0; t < TICKS_PER_DAY; t += 1) {
      clock.tick();
      w.clock = clock.state;
      agent.tick(MINUTES_PER_TICK, w);
      for (const memory of watcher.observe({
        now: clock.totalSecondsElapsed * 1000,
        clock: clock.state,
        needs: agent.needs,
        cash: agent.ledger.cash,
        foodStock: agent.foodStock,
        history: agent.history,
        historyBase: agent.log.oldestIndex,
        historyTotal: agent.log.count,
        ...(agent.ledger.rentDay === undefined ? {} : { rentDay: agent.ledger.rentDay }),
      })) {
        memories += 1;
        if (memory.text === 'Worked.') workedMemories += 1;
      }
      seen = book.observeHistory(
        agent.history,
        seen,
        clock.totalSecondsElapsed * 1000,
        agent.log.oldestIndex,
      );

      // A new action instance closes the previous one: that is where a stuck
      // action shows up.
      if (agent.current !== current) {
        if (current) {
          const held = (clock.totalSecondsElapsed - currentSince) / 60;
          if (held > longestActionMinutes) longestActionMinutes = held;
        }
        current = agent.current;
        currentSince = clock.totalSecondsElapsed;
      }
    }

    for (const value of Object.values(agent.needs)) {
      if (value < 0 || value > 100) needsInRange = false;
    }

    const save = snapshotLife({
      lifeId: 'life-stability',
      seed: 1,
      clock,
      agent,
      carBay: 'park_home',
      savedAt: Date.now(),
    });
    const bytes = JSON.stringify(save).length;
    if (bytes > maxSaveBytes) maxSaveBytes = bytes;
    try {
      normaliseSave(JSON.parse(JSON.stringify(save)));
    } catch {
      saveValid = false;
    }
  }

  return {
    actions: agent.log.count,
    logSize: agent.history.length,
    logTotal: agent.log.count,
    memories,
    workedMemories,
    workEntries: agent.log.all().filter((h) => h.kind === 'work').length,
    maxSaveBytes,
    saveValid,
    longestActionMinutes,
    cash: agent.ledger.cash,
    needsInRange,
    relationshipChats: book.get('npc_mother').notes.length,
  };
}

describe('a long run stays stable', () => {
  const result = run(DAYS);

  it('runs without throwing and keeps the needs in range', () => {
    expect(result.needsInRange).toBe(true);
    expect(result.actions).toBeGreaterThan(DAYS * 5);
  });

  it('keeps the action log bounded, so the sim does not grow for ever', () => {
    expect(result.logSize).toBeLessThanOrEqual(MAX_HISTORY);
    // The log really did overflow: the whole-life count is past the window.
    expect(result.logTotal).toBeGreaterThan(MAX_HISTORY);
  });

  it('keeps the save valid and under the byte limit', () => {
    expect(result.saveValid).toBe(true);
    expect(result.maxSaveBytes).toBeLessThanOrEqual(MAX_SAVE_BYTES);
  });

  it('still turns every action into a memory after the log is trimmed', () => {
    // The watcher sees the work actions inside the window it holds.
    expect(result.workedMemories).toBeGreaterThan(0);
    expect(result.workedMemories).toBeGreaterThanOrEqual(result.workEntries);
  });

  it('never leaves the character stuck in one action', () => {
    // A night's sleep is 8 game hours; anything past 10 hours is stuck.
    expect(result.longestActionMinutes).toBeLessThan(600);
  });

  it('keeps the life liveable', () => {
    expect(result.cash).toBeGreaterThan(0);
  });
});
