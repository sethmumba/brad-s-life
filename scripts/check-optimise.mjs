// Step 12.5 check: a 30-day headless run is fast and cheap. Runs the worker's
// tick order in Node (no renderer), times the sim, and accounts for the mind's
// calls the same way the worker spends its per-game-hour budget: a need trigger,
// the morning plan, and the nightly reflection. Prints the numbers FINDINGS.md
// quotes. Not part of the test suite.
//   node scripts/check-optimise.mjs [days]
import { CharacterAgent } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { createWorld } from '../sim/world.ts';
import { createRng } from '../sim/rng.ts';
import { createCrossingGate } from '../sim/signals.ts';
import { PlayerCar } from '../sim/car.ts';
import { parkingSpots } from '../sim/parking.ts';
import { Traffic, trafficTargetCount } from '../sim/traffic.ts';
import { createNpcs } from '../sim/npcs.ts';
import { createCrowdHubs, crowdStates } from '../sim/crowd.ts';
import { PedestrianCrowd } from '../sim/pedestrians.ts';
import { Animals } from '../sim/animals.ts';
import { Dog, dogBowlPosition } from '../sim/dog.ts';
import { SchoolBus } from '../sim/school.ts';
import { weatherAt } from '../sim/weather.ts';
import { MemoryWatcher } from '../sim/memory-events.ts';
import {
  CallBudget,
  NeedTriggerDetector,
  DEFAULT_CALL_BUDGET_PER_GAME_HOUR,
} from '../mind/triggers.ts';
import { buildPrompt } from '../mind/prompt.ts';

const DAYS = Number(process.argv[2] ?? 30);
const SECONDS_PER_DAY = 24 * 60 * 60;
const TICK_GAME_SECONDS = 200; // 20×, the fast-forward speed

const world0 = createWorld();
const clock = new SimClock({ startMinutes: 7 * 60 });
clock.setSpeed(20);
const agent = new CharacterAgent({ ...NEED_START }, { x: -45, z: -13 });
const npcs = createNpcs(world0, clock.state);
const crowdHubs = createCrowdHubs(world0);
const crowdScratch = { counts: [], people: [] };
const pedestrians = new PedestrianCrowd(world0.graph, 0x9ed2);
const animals = new Animals(0xa419);
const dog = new Dog(dogBowlPosition(world0.home.footprint.door), createRng(0xd09));
const traffic = new Traffic(world0.lanes.graph, world0.lanes.junctions, 1);
const gate = createCrossingGate(
  world0.graph,
  world0.lanes.junctions,
  () => traffic.clockSeconds,
);
const car = new PlayerCar(
  world0.lanes.graph,
  world0.lanes.junctions,
  parkingSpots(world0.lanes),
);
const schoolBus = new SchoolBus();
const watcher = new MemoryWatcher();
const triggers = new NeedTriggerDetector();
const budget = new CallBudget({ perGameHour: DEFAULT_CALL_BUDGET_PER_GAME_HOUR });
const dogContext = {
  owner: { x: 0, z: 0, moving: false },
  home: world0.home.footprint.door,
  bowl: dogBowlPosition(world0.home.footprint.door),
  park: world0.park.footprint.door,
  takeMeal: () => agent.foodStock > 0,
};
const w = {
  registry: world0.registry,
  graph: world0.graph,
  clock: clock.state,
  locations: world0.locations,
  gate,
  car,
  parking: parkingSpots(world0.lanes),
  traffic: () => traffic.snapshots(),
};
let body = { x: -45, z: -13, heading: Math.PI, moving: false };

const parts = {
  agent: 0,
  npcs: 0,
  pedestrians: 0,
  dog: 0,
  traffic: 0,
  animals: 0,
  schoolBus: 0,
  crowd: 0,
  state: 0,
};
const WARM = 300;
const TICKS = Math.round((DAYS * SECONDS_PER_DAY) / TICK_GAME_SECONDS);
const tickTimes = [];
const callsPerHour = new Map();
let plans = 0;
let triggerCalls = 0;
let reflections = 0;
let promptTokens = 0;
let promptCount = 0;
let lastPlannedDay = -1;
let lastReflectedDay = -1;
const tStart = process.hrtime.bigint();

for (let i = 0; i < WARM + TICKS; i += 1) {
  if (i === WARM) tickTimes.length = 0;
  const t0 = performance.now();
  clock.tick();
  w.clock = clock.state;
  const sky = weatherAt(clock.state);
  const gm = TICK_GAME_SECONDS / 60;
  let tA = performance.now();
  agent.tick(gm, w);
  if (i >= WARM) parts.agent += performance.now() - tA;
  tA = performance.now();
  for (const npc of npcs) npc.tick(gm, clock.state);
  if (i >= WARM) parts.npcs += performance.now() - tA;
  tA = performance.now();
  pedestrians.tick(TICK_GAME_SECONDS, agent.position, clock.state, sky);
  if (i >= WARM) parts.pedestrians += performance.now() - tA;
  tA = performance.now();
  dogContext.owner.x = agent.position.x;
  dogContext.owner.z = agent.position.z;
  dogContext.owner.moving = agent.current?.bodySnapshot?.moving ?? false;
  dog.tick(gm, dogContext);
  if (i >= WARM) parts.dog += performance.now() - tA;
  tA = performance.now();
  traffic.setDensity(trafficTargetCount(clock.state));
  traffic.tick(TICK_GAME_SECONDS, clock.secondsOfDay);
  if (i >= WARM) parts.traffic += performance.now() - tA;
  tA = performance.now();
  const cars = traffic.snapshots();
  animals.tick(TICK_GAME_SECONDS, clock.state, agent.position, cars);
  if (i >= WARM) parts.animals += performance.now() - tA;
  tA = performance.now();
  schoolBus.tick(
    TICK_GAME_SECONDS,
    clock.state.hour,
    clock.state.weekday,
    clock.state.minute,
    clock.state.dayOfYear,
  );
  if (i >= WARM) parts.schoolBus += performance.now() - tA;
  const pos = agent.position;
  const snap = agent.current?.bodySnapshot;
  body = snap ?? { x: pos.x, z: pos.z, heading: body.heading, moving: false };
  tA = performance.now();
  crowdStates(crowdHubs, clock.state, body, crowdScratch, sky);
  if (i >= WARM) parts.crowd += performance.now() - tA;
  tA = performance.now();
  watcher.observe({
    now: clock.totalSecondsElapsed * 1000,
    clock: clock.state,
    needs: agent.needs,
    cash: agent.ledger.cash,
    foodStock: agent.foodStock,
    history: agent.history,
    historyBase: agent.log.oldestIndex,
    historyTotal: agent.log.count,
    ...(agent.ledger.rentDay === undefined ? {} : { rentDay: agent.ledger.rentDay }),
  });
  if (i >= WARM) parts.state += performance.now() - tA;
  tickTimes.push(performance.now() - t0);
  if (i < WARM) continue;

  // --- the mind's spending, exactly as the worker does it -------------------
  const gameSeconds = clock.totalSecondsElapsed;
  const hour = Math.floor(gameSeconds / 3600);
  // The morning plan: once a day, and it does not draw from the hourly bucket
  // (the worker's DayPlanner guard is per day in the planner, not the budget).
  if (
    clock.state.hour >= 5 &&
    clock.state.hour < 12 &&
    lastPlannedDay !== clock.state.dayOfYear
  ) {
    lastPlannedDay = clock.state.dayOfYear;
    plans += 1;
  }
  // Reflection: once a night, but only when the hourly budget can pay for it.
  if (clock.state.hour >= 21 && lastReflectedDay !== clock.state.dayOfYear) {
    if (budget.tryConsume(gameSeconds)) {
      lastReflectedDay = clock.state.dayOfYear;
      reflections += 1;
      callsPerHour.set(hour, (callsPerHour.get(hour) ?? 0) + 1);
    }
  }
  // Need triggers: one call each, inside the hourly budget, cache-free here so
  // this counts the worst case (a live run caches repeats within two hours).
  for (const trigger of triggers.update(agent.needs)) {
    if (!budget.tryConsume(gameSeconds)) continue;
    triggerCalls += 1;
    callsPerHour.set(hour, (callsPerHour.get(hour) ?? 0) + 1);
    const prompt = buildPrompt({
      task: 'decide',
      state: {
        weekday: clock.state.weekday,
        hour: clock.state.hour,
        minute: clock.state.minute,
        season: clock.state.season,
        locationName: "Alex's house",
        needs: agent.needs,
        cash: agent.ledger.cash,
        debt: agent.ledger.debt,
        foodStock: agent.foodStock,
        currentAction: agent.current ? { kind: agent.current.kind } : null,
        trigger: trigger.label,
      },
      objects: [],
      places: [],
    });
    promptTokens += prompt.estimatedTokens;
    promptCount += 1;
  }
}

const elapsed = Number(process.hrtime.bigint() - tStart) / 1e6;
tickTimes.sort((a, b) => a - b);
const sum = tickTimes.reduce((a, b) => a + b, 0);
const p = (q) =>
  tickTimes[Math.min(tickTimes.length - 1, Math.floor(q * tickTimes.length))];
const busiestHour = Math.max(0, ...callsPerHour.values());
const meanPrompt = promptCount > 0 ? Math.round(promptTokens / promptCount) : 0;

console.log(`\n== ${DAYS}-DAY HEADLESS RUN (20×, worker tick order, LLM off) ==`);
console.log(
  `wall ${(elapsed / 1000).toFixed(1)} s → ${(DAYS / (elapsed / 1000)).toFixed(2)} game days/s`,
);
console.log(
  `tick avg ${(sum / tickTimes.length).toFixed(2)} ms · p50 ${p(0.5).toFixed(2)} · p95 ${p(0.95).toFixed(2)} · max ${tickTimes[tickTimes.length - 1].toFixed(2)}`,
);
for (const [key, value] of Object.entries(parts)) {
  console.log(`  ${key.padEnd(12)} ${(value / tickTimes.length).toFixed(3)} ms`);
}
console.log(
  `\nLLM calls over ${DAYS} days: plan ${plans}, trigger ${triggerCalls}, reflect ${reflections} → ${plans + triggerCalls + reflections} total`,
);
console.log(
  `busiest game hour: ${busiestHour} calls (budget ${budget.perGameHour}); mean trigger prompt ${meanPrompt} tokens`,
);

const problems = [];
if (!(sum > 0) || tickTimes.length === 0) problems.push('no ticks ran');
if (busiestHour > budget.perGameHour)
  problems.push(`budget exceeded: ${busiestHour} calls in an hour`);
if (plans < DAYS) problems.push(`only ${plans} plans for ${DAYS} days`);
if (promptCount > 0 && meanPrompt > 1500)
  problems.push(`trigger prompt ${meanPrompt} tokens over the 1500 cap`);
if (problems.length > 0) {
  console.error(`CHECK FAILED: ${problems.join('; ')}`);
  process.exitCode = 1;
} else {
  console.log('CHECK OK');
}
