import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { MemoryWatcher } from '../sim/memory-events.ts';
import type { SimMemory } from '../sim/memory-events.ts';
import { NEED_START } from '../sim/needs.ts';
import { createWorld } from '../sim/world.ts';
import { MockLLM } from '../mind/llm.ts';
import { NightlyReflector, beliefMemories } from '../mind/reflection.ts';
import { rankMemories } from '../mind/retrieval.ts';
import type { MemoryCandidate } from '../mind/retrieval.ts';

const MINUTES_PER_TICK = 200 / 60;
const TICKS_PER_DAY = Math.round(86_400 / 200);

/**
 * Three simulated days with the utility AI driving. Each night the day's
 * memories are reflected into beliefs (a scripted LLM), saved like any other
 * memory, and the next day's retrieval ranks them for a relevant keyword.
 * Proves the step 7.5 "Done when": reflections appear and shape what the
 * character is reminded of on later days.
 */
describe('nightly reflection over three simulated days', () => {
  it('produces beliefs each night and surfaces them on later days', async () => {
    const world = createWorld();
    const clock = new SimClock({ startMinutes: 7 * 60 });
    clock.setSpeed(20);
    const agent = new CharacterAgent({ ...NEED_START, hunger: 60, energy: 70 }, { x: -46, z: -13 });
    const w: AgentWorld = {
      registry: world.registry,
      graph: world.graph,
      clock: clock.state,
      locations: world.locations,
    };
    const watcher = new MemoryWatcher();
    const llm = new MockLLM([
      '{"beliefs":["I am falling behind on rent.","Cooking calms me down."]}',
      '{"beliefs":["Work drains me more than I admit."]}',
      '{"beliefs":["I need more quiet evenings at home."]}',
    ]);
    const reflector = new NightlyReflector(llm);
    const saved: SimMemory[] = [];
    const beliefsByDay: string[][] = [];

    for (let day = 0; day < 3; day += 1) {
      const dayLines: string[] = [];
      for (let i = 0; i < TICKS_PER_DAY; i += 1) {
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
          dayLines.push(memory.text);
          saved.push(memory);
        }
      }
      const outcome = await reflector.ensure({
        clock: clock.state,
        needs: agent.needs,
        cash: agent.ledger.cash,
        debt: agent.ledger.debt,
        foodStock: agent.foodStock,
        memories: dayLines,
      });
      beliefsByDay.push([...outcome.beliefs]);
      saved.push(...beliefMemories(outcome.beliefs, clock.totalSecondsElapsed * 1000, { id: 'home_alex' }));
    }

    // A reflection happened every night, with beliefs each time.
    expect(beliefsByDay.every((day) => day.length > 0)).toBe(true);
    expect(llm.callsMade).toBe(3);
    // The beliefs are stored as high-importance reflection memories.
    const reflections = saved.filter((memory) => memory.type === 'reflection');
    // 2 beliefs on night one, 1 on each of the next two.
    expect(reflections.length).toBe(4);
    expect(reflections.every((memory) => memory.importance === 8)).toBe(true);

    // On day three, a rent keyword recalls the day-one belief ahead of routine events.
    const now = clock.totalSecondsElapsed * 1000;
    const candidates: MemoryCandidate[] = saved.map((memory, index) => ({
      id: index,
      at: memory.at,
      text: memory.text,
      importance: memory.importance,
      type: memory.type,
      people: memory.people,
      places: memory.places,
    }));
    const ranked = rankMemories(candidates, now, ['rent'], 10);
    const topText = ranked[0]?.memory.text ?? '';
    expect(reflections.map((memory) => memory.text)).toContain(topText);
  });
});
