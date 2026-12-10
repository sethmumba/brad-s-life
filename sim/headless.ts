// Headless entry point. Runs the clock, needs and the utility-AI agent with no
// renderer, for smoke checks and the "one lived day" proof (step 3.5).
import { CharacterAgent } from './agent.ts';
import { SimClock, WEEKDAYS } from './clock.ts';
import { createHome } from './home.ts';
import { createTestMap } from './map.ts';
import { NEED_START } from './needs.ts';

const map = createTestMap();
const home = createHome();
const clock = new SimClock({ startMinutes: 7 * 60 });
const needs = { ...NEED_START, hunger: 30, energy: 10 };
// Start in the house, but out of reach of any furniture.
const agent = new CharacterAgent(needs, { x: -46, z: -13 });

const SECONDS_PER_DAY = 24 * 60 * 60;
// One game day at 20x, run instantly and deterministically: 200 game seconds a
// tick, so a tick is 10/3 game minutes.
clock.setSpeed(20);
const GAME_SECONDS_PER_TICK = 200;
const minutesPerTick = GAME_SECONDS_PER_TICK / 60;
const ticksPerDay = SECONDS_PER_DAY / GAME_SECONDS_PER_TICK;

for (let i = 0; i < ticksPerDay; i += 1) {
  clock.tick();
  agent.tick(minutesPerTick, { registry: home.registry, graph: map.graph, clock: clock.state });
}

for (const record of agent.history) {
  console.log(`${record.at}  ${record.kind}${record.targetId ? ` ${record.targetId}` : ''}`);
}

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
