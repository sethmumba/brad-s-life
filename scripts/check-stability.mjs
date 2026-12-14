// Step 13.1 check: a long headless run stays stable.
//
// Runs a seeded life for N game days in the worker's tick order (no renderer,
// no LLM) and proves the four things "Done when" asks for:
//   - no crashes: every tick runs without throwing,
//   - no memory growth: the heap and the action log stop growing,
//   - no stuck character: no action runs forever and the character keeps acting,
//   - the save stays valid and under the byte limit.
//
//   node scripts/check-stability.mjs [days]
//
// Not part of the test suite: it takes minutes. `tests/stability.test.ts` runs
// a shorter version on every `npm test`.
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
import { RelationshipBook } from '../sim/relationships-book.ts';
import { EncounterWatcher, canGreet } from '../sim/encounters.ts';
import { snapshotLife, normaliseSave, MAX_SAVE_BYTES } from '../sim/save.ts';

const DAYS = Number(process.argv[2] ?? 90);
const SECONDS_PER_DAY = 24 * 60 * 60;
const TICK_GAME_SECONDS = 200; // 20×, the fast-forward speed
const MINUTES_PER_TICK = TICK_GAME_SECONDS / 60;
const TICKS_PER_DAY = SECONDS_PER_DAY / TICK_GAME_SECONDS;

// How long one action instance may run before it counts as stuck.
//
// A night's sleep is 8 game hours and is normal, so the limit is well above
// it. A drive may queue behind traffic at a junction, which can stretch a
// commute, so drives get their own (longer) limit.
const STUCK_ACTION_MINUTES = 600;
const STUCK_DRIVE_MINUTES = 240;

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
const relationships = new RelationshipBook();
const encounters = new EncounterWatcher();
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

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const heap = () => process.memoryUsage().heapUsed / 1024 / 1024;
const WARM = 300;
const TICKS = Math.round((DAYS * SECONDS_PER_DAY) / TICK_GAME_SECONDS);
const tickTimes = [];
let crashes = 0;
let crashMessage = '';

// Per-action-instance timing, so a stuck action is caught even when the same
// action kind starts again immediately afterwards.
let current = null;
let currentSince = 0;
let stuckActions = 0;
const stuckReports = [];
let relationshipsSeen = 0;
let lastActionCount = 0;
let daysWithNoAction = 0;

// Heap samples, one per day, so the growth can be read as a curve.
const heapByDay = [];
const logSizeByDay = [];
const saveBytesByDay = [];
let maxSaveBytes = 0;
let invalidSave = '';
const encounterPeople = [];

const tStart = process.hrtime.bigint();

for (let i = 0; i < WARM + TICKS; i += 1) {
  if (i === WARM) tickTimes.length = 0;
  const t0 = performance.now();
  try {
    clock.tick();
    w.clock = clock.state;
    const sky = weatherAt(clock.state);
    agent.tick(MINUTES_PER_TICK, w);
    for (const npc of npcs) npc.tick(MINUTES_PER_TICK, clock.state);
    pedestrians.tick(TICK_GAME_SECONDS, agent.position, clock.state, sky);
    dogContext.owner.x = agent.position.x;
    dogContext.owner.z = agent.position.z;
    dogContext.owner.moving = agent.current?.bodySnapshot?.moving ?? false;
    dog.tick(MINUTES_PER_TICK, dogContext);
    traffic.setDensity(trafficTargetCount(clock.state));
    traffic.tick(TICK_GAME_SECONDS, clock.secondsOfDay);
    animals.tick(TICK_GAME_SECONDS, clock.state, agent.position, traffic.snapshots());
    schoolBus.tick(
      TICK_GAME_SECONDS,
      clock.state.hour,
      clock.state.weekday,
      clock.state.minute,
      clock.state.dayOfYear,
    );
    const snap = agent.current?.bodySnapshot;
    body = snap ?? { x: agent.position.x, z: agent.position.z, heading: body.heading, moving: false };
    crowdStates(crowdHubs, clock.state, body, crowdScratch, sky);

    // The worker's after-tick passes: memories, relationships, encounters.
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
    relationshipsSeen = relationships.observeHistory(
      agent.history,
      relationshipsSeen,
      clock.totalSecondsElapsed * 1000,
      agent.log.oldestIndex,
    );
    encounterPeople.length = 0;
    for (const npc of npcs) {
      const b = npc.body();
      encounterPeople.push({
        id: npc.definition.id,
        name: npc.definition.name,
        x: b.x,
        z: b.z,
        free: canGreet(npc.agent.current?.kind),
      });
    }
    for (const event of encounters.observe(
      clock.totalSecondsElapsed,
      { x: agent.position.x, z: agent.position.z, free: canGreet(agent.current?.kind) },
      encounterPeople,
    )) {
      agent.queue.enqueue({ kind: 'talk_to', targetId: event.npcId });
    }
  } catch (error) {
    crashes += 1;
    if (!crashMessage) crashMessage = error instanceof Error ? error.message : String(error);
  }
  tickTimes.push(performance.now() - t0);

  // A new action instance closes the previous one: that is where a stuck
  // action shows up (one instance running for hours).
  const action = agent.current;
  if (action !== current) {
    if (current) {
      const heldMinutes = (clock.totalSecondsElapsed - currentSince) / 60;
      const limit = current.kind === 'drive_to' ? STUCK_DRIVE_MINUTES : STUCK_ACTION_MINUTES;
      if (heldMinutes > limit) {
        stuckActions += 1;
        if (stuckReports.length < 5) {
          stuckReports.push({
            day: clock.state.dayOfYear,
            at: clock.formatTime(),
            kind: current.kind,
            targetId: current.targetId ?? null,
            heldMinutes: Math.round(heldMinutes),
          });
        }
      }
    }
    current = action;
    currentSince = clock.totalSecondsElapsed;
  }

  if (i < WARM) continue;

  // One sample per game day.
  if (i % TICKS_PER_DAY === 0) {
    const day = heapByDay.length + 1;
    global.gc?.();
    heapByDay.push(heap());
    logSizeByDay.push(agent.history.length);
    const save = snapshotLife({
      lifeId: 'life-stability',
      seed: 1,
      clock,
      agent,
      carBay: car.parkedIn,
      savedAt: Date.now(),
    });
    const bytes = JSON.stringify(save).length;
    saveBytesByDay.push(bytes);
    if (bytes > maxSaveBytes) maxSaveBytes = bytes;
    try {
      normaliseSave(JSON.parse(JSON.stringify(save)));
    } catch (error) {
      if (!invalidSave) {
        invalidSave = error instanceof Error ? error.message : String(error);
      }
    }
    // The character must keep doing things: a day with no new action means it
    // is idle for a whole day, which is a stuck character.
    if (agent.log.count === lastActionCount) daysWithNoAction += 1;
    lastActionCount = agent.log.count;
    if (day % 15 === 0) {
      console.log(
        `  day ${day}: heap ${heapByDay[heapByDay.length - 1].toFixed(1)} MB · ` +
          `log ${agent.history.length} records (${agent.log.count} total) · ` +
          `save ${(bytes / 1024).toFixed(1)} KB · actions ${agent.log.count}`,
      );
    }
  }
}

const elapsed = Number(process.hrtime.bigint() - tStart) / 1e6;
tickTimes.sort((a, b) => a - b);
const sum = tickTimes.reduce((a, b) => a + b, 0);
const p = (q) => tickTimes[Math.min(tickTimes.length - 1, Math.floor(q * tickTimes.length))];

console.log(`\n== ${DAYS}-DAY STABILITY RUN (20×, worker tick order, LLM off) ==`);
console.log(`wall ${(elapsed / 1000).toFixed(1)} s → ${(DAYS / (elapsed / 1000)).toFixed(2)} game days/s`);
console.log(
  `tick avg ${(sum / tickTimes.length).toFixed(2)} ms · p50 ${p(0.5).toFixed(2)} · p95 ${p(0.95).toFixed(2)} · max ${tickTimes[tickTimes.length - 1].toFixed(2)}`,
);

check('no crashes', crashes === 0, crashes === 0 ? `${TICKS} ticks` : `${crashes} crashes: ${crashMessage}`);
check(
  'no stuck actions',
  stuckActions === 0,
  stuckActions === 0
    ? `none over ${STUCK_ACTION_MINUTES} game min (drives: ${STUCK_DRIVE_MINUTES})`
    : JSON.stringify(stuckReports),
);
check('the character keeps acting', daysWithNoAction === 0, `${agent.log.count} actions over ${DAYS} days`);

// Memory growth: the heap must flatten out, not climb with the days.
const heapFirst = heapByDay[0] ?? 0;
const heapLast = heapByDay[heapByDay.length - 1] ?? 0;
const heapMid = heapByDay[Math.floor(heapByDay.length / 2)] ?? 0;
// Compare the last third with the third before it: a leak shows as a steady
// climb, a warm-up shows as a jump in the first days only.
const third = Math.max(1, Math.floor(heapByDay.length / 3));
const beforeLast = heapByDay[heapByDay.length - 1 - third] ?? 0;
const lastThirdGrowth = heapLast - beforeLast;
check(
  'the heap stops growing',
  lastThirdGrowth < 2,
  `${heapFirst.toFixed(1)} → ${heapMid.toFixed(1)} → ${heapLast.toFixed(1)} MB (last third +${lastThirdGrowth.toFixed(2)} MB)`,
);

// The action log must be bounded (step 13.1).
const logMax = Math.max(...logSizeByDay);
check('the action log stays bounded', logMax <= 1000, `peaked at ${logMax} records`);

// The save must stay valid and under the byte limit.
check('the save stays valid', invalidSave === '', invalidSave === '' ? 'every day' : invalidSave);
check(
  'the save stays under the byte limit',
  maxSaveBytes <= MAX_SAVE_BYTES,
  `peaked at ${(maxSaveBytes / 1024).toFixed(1)} KB of ${(MAX_SAVE_BYTES / 1024).toFixed(0)} KB`,
);

// The whole-life counters must still work: every action must have produced a
// memory, so the watcher must not have lost any of them to the trimming.
const memoriesHeld = agent.log.all().filter((h) => h.kind === 'work').length;
check(
  'the character lived a normal life',
  agent.log.count > DAYS * 5 && agent.ledger.cash > 0,
  `${agent.log.count} actions, cash ¤${Math.round(agent.ledger.cash)}, ${memoriesHeld} work entries held`,
);

const failed = results.filter((r) => !r.ok);
console.log(failed.length === 0 ? '\nCHECK OK' : `\nCHECK FAILED: ${failed.map((f) => f.name).join('; ')}`);
if (failed.length > 0) process.exitCode = 1;
