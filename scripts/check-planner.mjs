// Step 6.6 check: one headless day with the real LLM plan, one with the LLM off.
// Both must produce a normal lived day; only the plan source differs.
//   APP_ACCESS_PASSWORD=... node --env-file-if-exists=.env scripts/check-planner.mjs
import { CharacterAgent } from '../sim/agent.ts';
import { SimClock, WEEKDAYS } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { createWorld } from '../sim/world.ts';
import { MockLLM } from '../mind/llm.ts';
import { DayPlanner, planDay } from '../mind/planner.ts';
import { ProxyLLMClient } from '../mind/proxy-client.ts';
import { nearbyObjects, openPlaces, locationNameAt, targetWorld } from '../mind/world-view.ts';

const world = createWorld();
const VIEW = { graph: world.graph, registry: world.registry, locations: world.locations };
const TARGET = targetWorld(VIEW);

function planInput(clock, agent) {
  const pos = agent.position;
  return {
    clock: clock.state,
    state: {
      weekday: clock.state.weekday,
      hour: clock.state.hour,
      minute: clock.state.minute,
      season: clock.state.season,
      locationName: locationNameAt(VIEW, pos.x, pos.z),
      needs: agent.needs,
      cash: agent.ledger.cash,
      debt: agent.ledger.debt,
      foodStock: agent.foodStock,
      currentAction: null,
      trigger: 'morning: plan the day',
    },
    objects: nearbyObjects(VIEW, pos.x, pos.z),
    places: openPlaces(VIEW, clock.state),
    world: TARGET,
  };
}

/** One game day at 20x, headless, with the given schedule. */
function runDay(schedule, label) {
  const clock = new SimClock({ startMinutes: 7 * 60 });
  const agent = new CharacterAgent({ ...NEED_START, hunger: 30, energy: 10 }, { x: -46, z: -13 });
  clock.setSpeed(20);
  const minutesPerTick = 200 / 60;
  const ticks = (24 * 60 * 60) / 200;
  for (let i = 0; i < ticks; i += 1) {
    clock.tick();
    agent.tick(minutesPerTick, {
      registry: world.registry,
      graph: world.graph,
      clock: clock.state,
      locations: world.locations,
      ...(schedule ? { schedule } : {}),
    });
  }
  const kinds = agent.history.map((h) => h.kind);
  console.log(`\n== ${label} == ${WEEKDAYS[clock.state.weekday]} end ${clock.formatTime()}`);
  console.log(`actions ${kinds.length}: ${[...new Set(kinds)].join(', ')}`);
  console.log(agent.history.map((h) => `${h.at} ${h.kind}${h.targetId ? ' ' + h.targetId : ''}`).join('\n'));
  return kinds;
}

const password = process.env.APP_ACCESS_PASSWORD ?? '';
let real = null;
if (password) {
  const llm = new ProxyLLMClient({ password, url: 'http://localhost:8787/api/llm' });
  const planner = new DayPlanner(llm);
  const clock = new SimClock({ startMinutes: 7 * 60 });
  const agent = new CharacterAgent({ ...NEED_START }, { x: -46, z: -13 });
  const outcome = await planner.ensurePlan(planInput(clock, agent));
  real = outcome;
  console.log(`plan source: ${outcome.source}${outcome.reason ? ` (${outcome.reason})` : ''}`);
  console.log(`prompt ${outcome.promptTokens} tokens, reply ${outcome.latencyMs} ms`);
  if (outcome.blocks) {
    for (const block of outcome.blocks) {
      console.log(`  ${block.startHour}:00-${block.endHour}:00 ${block.label} [${block.prefer.join(',')}]`);
    }
  }
  if (outcome.rawReply) console.log(`raw: ${outcome.rawReply.slice(0, 300)}`);
} else {
  console.log('APP_ACCESS_PASSWORD not set: skipping the real-LLM plan.');
}

// The LLM off: a client that always fails. The day must still be normal.
const off = await planDay(
  new MockLLM([]),
  planInput(new SimClock({ startMinutes: 7 * 60 }), new CharacterAgent({ ...NEED_START }, { x: -46, z: -13 })),
);
off.source = 'fallback';
console.log(`\nLLM off: source ${off.source} (${off.reason})`);

const offKinds = runDay(null, 'LLM off — default schedule');
if (real?.source === 'llm') runDay(real.schedule, 'LLM plan');
console.log(`\noff-day kinds: ${[...new Set(offKinds)].length} distinct actions`);
