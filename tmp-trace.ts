import { CharacterAgent } from './sim/agent.ts';
import { SimClock } from './sim/clock.ts';
import { createHome } from './sim/home.ts';
import { createTestMap } from './sim/map.ts';
import { NEED_START } from './sim/needs.ts';

const home = createHome();
const clock = new SimClock({ startMinutes: 7 * 60 });
clock.setSpeed(20);
const needs = { ...NEED_START, hunger: 30, energy: 10, bladder: 80 };
const agent = new CharacterAgent(needs, { x: -46, z: -13 });
for (let i = 0; i < 432; i += 1) {
  clock.tick();
  agent.tick(200 / 60, { registry: home.registry, graph: createTestMap().graph, clock: clock.state });
}
console.log(agent.history.map((h) => h.at + ' ' + h.kind + ' ' + (h.targetId ?? '')).join('\n'));
console.log(JSON.stringify(needs));
