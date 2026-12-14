// Headless entry point. Runs the clock, needs and the utility-AI agent with no
// renderer, for smoke checks and the "one lived day" proof (step 3.5).
import { CharacterAgent } from './agent.ts';
import { SimClock, WEEKDAYS } from './clock.ts';
import { NEED_START } from './needs.ts';
import { MemoryWatcher } from './memory-events.ts';
import { createWorld } from './world.ts';

const world = createWorld();
const clock = new SimClock({ startMinutes: 7 * 60 });
const needs = { ...NEED_START, hunger: 30, energy: 10 };
// Start in the house, but out of reach of any furniture.
const agent = new CharacterAgent(needs, { x: -46, z: -13 });
const watcher = new MemoryWatcher();
const memories: string[] = [];

const SECONDS_PER_DAY = 24 * 60 * 60;
// One game day at 20x, run instantly and deterministically: 200 game seconds a
// tick, so a tick is 10/3 game minutes.
clock.setSpeed(20);
const GAME_SECONDS_PER_TICK = 200;
const minutesPerTick = GAME_SECONDS_PER_TICK / 60;
const ticksPerDay = SECONDS_PER_DAY / GAME_SECONDS_PER_TICK;

for (let i = 0; i < ticksPerDay; i += 1) {
  clock.tick();
  agent.tick(minutesPerTick, {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
  });
  // Memories use the game clock as their timestamp, so a headless day is
  // reproducible and reads like a diary rather than a wall clock.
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
    memories.push(`${clock.formatTime()}  [${memory.importance}] ${memory.text}`);
  }
}

for (const record of agent.history) {
  console.log(`${record.at}  ${record.kind}${record.targetId ? ` ${record.targetId}` : ''}`);
}

console.log('--- memories ---');
for (const line of memories) console.log(line);

const s = clock.state;
console.log(
  `lifesim clock: year ${s.year}, day ${s.dayOfYear} (${WEEKDAYS[s.weekday]}), ` +
    `${clock.formatTime()}, ${s.season}`,
);
console.log(
  `end  hunger ${needs.hunger.toFixed(0)}  energy ${needs.energy.toFixed(0)}` +
    `  bladder ${needs.bladder.toFixed(0)}  stress ${needs.stress.toFixed(0)}` +
    `  mood ${needs.mood.toFixed(0)}  health ${needs.health.toFixed(0)}`,
);
