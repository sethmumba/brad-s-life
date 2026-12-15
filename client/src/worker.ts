// Sim worker. Runs the clock at a fixed real-time tick rate and drives the
// character agent (needs + utility AI + actions), posting a SimState to the
// client each tick. No DOM, no Three.js.
import { CharacterAgent } from '../../sim/agent.ts';
import type { AgentWorld } from '../../sim/agent.ts';
import { SimClock, GAME_SECONDS_PER_TICK, type Speed } from '../../sim/clock.ts';
import { createRng } from '../../sim/rng.ts';
import type { ActionRequest } from '../../sim/actions.ts';
import { NEED_START } from '../../sim/needs.ts';
import { createCrossingGate } from '../../sim/signals.ts';
import { PlayerCar } from '../../sim/car.ts';
import { carIsHere } from '../../sim/drive.ts';
import { parkingSpots } from '../../sim/parking.ts';
import { computeState } from '../../sim/state.ts';
import type { ActionState, BrainExchange } from '../../sim/state.ts';
import { Traffic, trafficTargetCount } from '../../sim/traffic.ts';
import type { WalkerSnapshot } from '../../sim/walker.ts';
import { createWorld } from '../../sim/world.ts';
import { ProxyLLMClient } from '../../mind/proxy-client.ts';
import { DayPlanner } from '../../mind/planner.ts';
import type { PlanOutcome } from '../../mind/planner.ts';
import { TriggerMind } from '../../mind/decision.ts';
import { NeedTriggerDetector, eventTrigger, planBlockedTrigger } from '../../mind/triggers.ts';
import type { Trigger } from '../../mind/triggers.ts';
import { NightlyReflector, beliefMemories } from '../../mind/reflection.ts';
import type { ReflectionState } from '../../sim/state.ts';
import { targetWorld, nearbyObjects, openPlaces, locationNameAt, placeAt } from '../../mind/world-view.ts';
import type { PlanState } from '../../sim/state.ts';
import { MemorySync } from './memory-sync.ts';
import { recallMemoryLines } from './memory-recall.ts';
import { SaveClient } from './save-client.ts';
import { snapshotLife, normaliseSave, restoreLife } from '../../sim/save.ts';
import type { SimSave } from '../../sim/save.ts';
import { worstNeeds } from '../../mind/prompt.ts';
import { MemoryWatcher } from '../../sim/memory-events.ts';
import { createNpcs, npcStates, NPC_DEFINITIONS } from '../../sim/npcs.ts';
import { RelationshipBook } from '../../sim/relationships-book.ts';
import { EncounterWatcher, canGreet } from '../../sim/encounters.ts';
import type { EncounterPerson } from '../../sim/encounters.ts';
import { cannedDialogue, runDialogue } from '../../mind/dialogue.ts';
import type { DialogueOutcome, DialoguePerson } from '../../mind/dialogue.ts';
import { RelationshipClient } from './relationship-sync.ts';
import type { DialogueState, EncounterState, EventState, NpcState } from '../../sim/state.ts';
import { Dog, dogBowlPosition } from '../../sim/dog.ts';
import type { DogContext } from '../../sim/dog.ts';
import { createCrowdHubs, crowdStates } from '../../sim/crowd.ts';
import type { CrowdState } from '../../sim/crowd.ts';
import { PedestrianCrowd } from '../../sim/pedestrians.ts';
import type { PedestrianState } from '../../sim/pedestrians.ts';
import { Animals } from '../../sim/animals.ts';
import type { AnimalState } from '../../sim/animals.ts';
import { weatherAt } from '../../sim/weather.ts';
import type { WeatherKind, WeatherState } from '../../sim/weather.ts';
import { SchoolBus, schoolPhaseAt } from '../../sim/school.ts';
import { airportPlanesAt } from '../../sim/airport.ts';
import { applyEvent, carBrokenAt, eventAt } from '../../sim/events.ts';
import { securityFrom } from '../../sim/money.ts';

const world0 = createWorld();
const LIFESIM_START_MINUTES = 7 * 60;
const clock = new SimClock({ startMinutes: LIFESIM_START_MINUTES });
// The three Tier-2 people (step 8.2) live their own day beside Alex. Created
// once; a fresh game leaves them running.
const npcs = createNpcs(world0, clock.state);
const npcScratch: NpcState[] = [];
// Location-level crowd (step 9.1): counts per local place, bodies only near Alex.
const crowdHubs = createCrowdHubs(world0);
const crowdScratch: CrowdState = { counts: [], people: [] };
// Tier-3 pedestrians (step 9.2): unnamed people walking the streets near Alex.
// Seeded, so the same seed gives the same morning commute.
const pedestrians = new PedestrianCrowd(world0.graph, 0x9ed2, undefined, world0.solids);
const pedestrianScratch: PedestrianState[] = [];
// Tier-4 animals (step 9.4): birds over the park, ducks on the pond, cats in the
// west row, deer in the east field. Seeded and rule-based like the pedestrians.
const animals = new Animals(0xa419);
const animalScratch: AnimalState[] = [];
// The school bus (step 10.2): a fixed timetable, not a lane-graph drive. It
// calls before lessons and after the last bell.
const schoolBus = new SchoolBus();
// Weather (step 9.5): a pure function of the clock and season, so a saved day
// replays the same sky. A step check may pin it to prove the crowd thins.
let weatherOverride: WeatherState | null = null;
const weather = (): WeatherState => weatherOverride ?? weatherAt(clock.state);
// Biscuit the dog (step 8.7): a small state machine beside Alex, seeded so his
// wandering is the same every run. He starts in the front garden by his bowl.
const DOG_BOWL = dogBowlPosition(world0.home.footprint.door);
const dog = new Dog(DOG_BOWL, createRng(0xd09));
const dogContext: DogContext = {
  owner: { x: 0, z: 0, moving: false },
  home: world0.home.footprint.door,
  bowl: DOG_BOWL,
  park: world0.park.footprint.door,
  // A bowl meal comes out of the same pantry Alex eats from, so an empty
  // larder means a hungry dog until the next grocery run.
  takeMeal: () => {
    if (agent.foodStock <= 0) return false;
    agent.foodStock -= 1;
    return true;
  },
};
// Start just inside the front door, facing north into the room.
let body: WalkerSnapshot = { x: -45, z: -13, heading: Math.PI, moving: false };
const START_BODY = { x: body.x, z: body.z };
let agent = new CharacterAgent({ ...NEED_START }, START_BODY);
// Rule-based traffic on the lane graph (step 5.2), same seeded route every run.
const traffic = new Traffic(world0.lanes.graph, world0.lanes.junctions, 1);
// The pedestrian crossing gate reads the same clock the signals use, so a walk
// across a zebra waits for its light (step 5.3).
const gate = createCrossingGate(world0.graph, world0.lanes.junctions, () => traffic.clockSeconds);

// The character's own car (step 5.4): drives the lane graph to a bay and parks.
const car = new PlayerCar(world0.lanes.graph, world0.lanes.junctions, parkingSpots(world0.lanes));
// Scratch objects so a tick allocates nothing in the hot path.
const world: AgentWorld = {
  registry: world0.registry,
  graph: world0.graph,
  clock: clock.state,
  locations: world0.locations,
  gate,
  car,
  parking: parkingSpots(world0.lanes),
  traffic: () => traffic.snapshots(),
  solids: world0.solids,
};
world.onBlocked = (request) => onBlocked(request);let actionState: ActionState | null = null;
/** Today's plan, once the LLM answers (step 6.6); null means default routine. */
let planState: PlanState | null = null;
/** The last LLM exchange, for the brain inspector (step 6.9). */
let brainExchange: BrainExchange | null = null;
// It only ever replaces the agent's schedule; the tick never waits for it.
const mind = new ProxyLLMClient({ password: '' });
const planner = new DayPlanner(mind);
// Trigger-based decisions (step 6.7): the LLM is asked only when a need crosses
// a threshold or a plan block is blocked, inside the per-game-hour budget.
const triggers = new NeedTriggerDetector();
const triggerMind = new TriggerMind(mind);
let deciding = false;
let planning = false;
const VIEW = { graph: world0.graph, registry: world0.registry, locations: world0.locations };
const CAR_SPOTS = parkingSpots(world0.lanes);
const TARGET_WORLD = targetWorld(VIEW, NPC_DEFINITIONS.map((npc) => npc.id), () =>
  carIsHere(car, CAR_SPOTS, agent.position, world0.locations),
);
// Relationships with the named people (step 8.3): kept in memory, mirrored to
// the store one game-hour at a time and restored when a life loads.
const relationships = new RelationshipBook();
const relationshipClient = new RelationshipClient({
  getPassword: () => appPassword,
  getLifeId: () => lifeId,
});
/** History length the relationship book has already seen. */
let relationshipsSeen = 0;
// Run-ins with named people (step 8.4): proximity + both free + a cooldown
// turns a meeting into a chat, which the relationship book then warms.
const encounterWatcher = new EncounterWatcher();
const encounterPeople: EncounterPerson[] = [];
const recentEncounters: EncounterState[] = [];
/** Only the newest meetings ride along in SimState; the log is a glance. */
const MAX_RECENT_ENCOUNTERS = 20;
// The last conversation (step 8.5), drawn as a bubble over the pair. Dialogue
// is an extra: the LLM writes it if it can, canned lines close the gap.
let lastDialogue: DialogueState | null = null;
let dialogueSeq = 0;
let talking = false;
const dialogueRng = createRng(0xd1a106);
/** The last random life event (step 10.6), shown once in the life log. */
let lastEvent: EventState | null = null;
let eventSeq = 0;
/** Day-of-year the seeded event already fired on, so it fires once a day. */
let eventFiredDay = -1;
/** How long a conversation stays on screen, in real milliseconds. */
const DIALOGUE_VISIBLE_MS = 12000;
let lastTime = performance.now();
let tick = 0;

/** Set by the host page before the first plan; the password never leaves memory. */
let hasPassword = false;
/** The app password for the memory sync (set with the mind). */
let appPassword = '';

// Memories (step 7.1): collected here, pushed to /api/memories about once per
// game-hour, kept in a bounded local cache, retried if a save fails. Step 7.2
// supplies the producers; this is the pipeline they will feed.
const memorySync = new MemorySync({
  getPassword: () => appPassword,
  getLifeId: () => lifeId,
});
let lastMemoryHour = -1;
// Turns notable sim events into memories (step 7.2). Fed once per sim tick
// after the agent has run, so the action log it sees is current.
const memoryWatcher = new MemoryWatcher();
// Nightly reflection (step 7.5): once a night the day's memories are summarised
// into beliefs, saved as high-importance memories.
const reflector = new NightlyReflector(mind);
let reflectionState: ReflectionState | null = null;
let reflecting = false;
/** This game day's memory lines, oldest first; the raw material for tonight. */
let dayMemories: string[] = [];
let dayMemoriesDay = -1;
/** Hour at which the night's reflection may start (step 7.5). */
const REFLECT_HOUR = 21;

// Retrieved memories for prompts (step 7.4). Refreshed at most once per
// game-hour: the situation cannot change fast enough to justify more reads.
let recalledMemories: string[] = [];
let recalledHour = -1;

// Saves (step 7.6): local-first backup in the browser, mirrored to /api/saves.
// Autosaved once per game-hour; the local copy loads before the password arrives.
// A new game gets a new `lifeId`, so its memories and save start empty.
let lifeId = 'main';
let lifeSeed = 1;
const saveClient = new SaveClient({
  getPassword: () => appPassword,
  getLifeId: () => lifeId,
  getStorageKey: () => `lifesim.save.${lifeId}`,
});
let lastSaveHour = -1;
/** The boot state came from the local backup; a server load would be redundant. */
let bootedFromLocal = false;

/** The words that make a memory relevant right now: place, pressures, reason. */
function situationKeywords(triggerLabel: string): string[] {
  const pos = agent.position;
  const words = [
    locationNameAt(VIEW, pos.x, pos.z),
    ...worstNeeds(agent.needs, 3),
    ...triggerLabel.split(/[^a-z0-9']+/i),
  ];
  return words.filter((word) => word.length > 1);
}

/**
 * Prompt memories for this moment. The server read uses the bounded slices from
 * step 7.3; a locked or offline server falls back to the local cache, so a
 * prompt still carries the session's memories. Never throws.
 */
async function recallFor(triggerLabel: string): Promise<string[]> {
  const hour = Math.floor(clock.totalSecondsElapsed / 3600);
  if (hour === recalledHour) return recalledMemories;
  recalledMemories = await recallMemoryLines(
    {
      getPassword: () => appPassword,
      getLifeId: () => lifeId,
      local: () => memorySync.recent(),
    },
    {
      now: clock.totalSecondsElapsed * 1000,
      keywords: situationKeywords(triggerLabel),
    },
  );
  recalledHour = hour;
  return recalledMemories;
}

/** Called when the host hands over the app password. */
function enableMind(password: string): void {
  if (!password) return;
  appPassword = password;
  mind.setPassword(password);
  hasPassword = true;
  triggers.update(agent.needs); // baseline: do not fire on the starting state
  startPlan();
  // Restore stored relationship scores (step 8.3), then the save (step 7.6).
  void loadRemoteRelationships();
  // Resume from the server copy if this tab started empty (step 7.6). The
  // local copy already loaded at boot, so this only fills a cleared browser.
  if (bootedFromLocal) void loadRemoteSave();
}

/** Read the stored relationship scores once the password is known. */
async function loadRemoteRelationships(): Promise<void> {
  const rows = await relationshipClient.load();
  if (rows.length === 0) return;
  relationships.restore(rows);
  post();
}

/** Everything a save needs right now, or null when the life must not be saved. */
function currentSave(): SimSave | null {
  return snapshotLife({
    lifeId,
    seed: lifeSeed,
    clock,
    agent,
    carBay: car.parkedIn,
    savedAt: Date.now(),
  });
}

/** Start a brand-new life from a seed: fresh id, fresh body, fresh memories. */
function newGame(seed: number): void {
  lifeSeed = seed >>> 0;
  lifeId = `life-${lifeSeed.toString(36)}-${Date.now().toString(36)}`;
  agent = new CharacterAgent({ ...NEED_START }, START_BODY);
  clock.restore(LIFESIM_START_MINUTES * 60, 5);
  car.restoreBay('park_home');
  dog.restore(DOG_BOWL);
  pedestrians.clear();
  animals.clear();
  schoolBus.reset();
  body = { x: START_BODY.x, z: START_BODY.z, heading: Math.PI, moving: false };
  planState = null;
  brainExchange = null;
  reflectionState = null;
  dayMemories = [];
  dayMemoriesDay = -1;
  recalledHour = -1;
  lastSaveHour = -1;
  lastEvent = null;
  eventFiredDay = -1;
  world.carBroken = false;
  planner.reset();
  reflector.reset();
  // A new life meets everyone at their starter score (step 8.3).
  relationships.reset();
  relationshipsSeen = 0;
  // A new life starts as strangers again, so nobody is on cooldown (step 8.4).
  encounterWatcher.reset();
  recentEncounters.length = 0;
  void saveClient.save(currentSave()!);
  post();
}

/** Autosave, once per game-hour: local always, server when unlocked. */
function autosave(): void {
  const hour = Math.floor(clock.totalSecondsElapsed / 3600);
  if (hour === lastSaveHour) return;
  lastSaveHour = hour;
  const save = currentSave();
  if (save) void saveClient.save(save);
}

/**
 * Push relationships changed since the last flush (step 8.3). Locked or offline
 * just leaves them dirty, so the next hourly flush retries.
 */
async function flushRelationships(): Promise<void> {
  const changed = relationships.changed();
  if (changed.length === 0) return;
  const ok = await relationshipClient.push(changed);
  // A failed write keeps the scores dirty, so the next hourly flush retries.
  if (!ok) relationships.markChanged(changed.map((row) => row.npcId));
}

/**
 * Replace the running life with a saved one (step 7.6). The car goes back to
 * its bay, the body to where it stood; the clock resumes at the saved time and
 * speed. A bad save is ignored, leaving the fresh life running.
 */
function applySave(save: SimSave): boolean {
  let restored: ReturnType<typeof normaliseSave>;
  try {
    restored = normaliseSave(save);
  } catch {
    return false;
  }
  const built = restoreLife(restored, gate, world0.solids);
  clock.restore(built.clock.totalSecondsElapsed, restored.speed);
  agent = built.agent;
  car.restoreBay(restored.carBay);
  const pos = agent.position;
  body = { x: pos.x, z: pos.z, heading: body.heading, moving: false };
  dayMemoriesDay = -1;
  recalledHour = -1;
  lastSaveHour = -1;
  // A resumed day may still hold its surprise (step 10.6): a day already past
  // its event hour fires at once, so a reload does not skip the surprise.
  eventFiredDay = -1;
  world.carBroken = carBrokenAt(clock.state, lifeSeed);
  return true;
}

/** Load the local backup at boot so a reload resumes without the password. */
function loadLocalSave(): void {
  const save = saveClient.local();
  if (!save) return;
  if (applySave(save)) bootedFromLocal = true;
}

/** Load the server copy once the password is known (a cleared browser). */
async function loadRemoteSave(): Promise<void> {
  const save = await saveClient.load();
  if (!save) return;
  if (applySave(save)) post();
}

/** The sim hit a request it could not run; wake the mind (step 6.7). */
function onBlocked(request: ActionRequest): void {
  if (!hasPassword) return;
  requestTrigger(planBlockedTrigger(request));
}

/** Ask the LLM for one next action on a trigger, then queue it for the agent. */
function requestTrigger(trigger: Trigger): void {
  if (!hasPassword || deciding) return;
  deciding = true;
  const pos = agent.position;
  const gameSeconds = clock.totalSecondsElapsed;
  void recallFor(trigger.label)
    .then((memories) =>
      triggerMind.decide(
        {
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
            currentAction: agent.current
              ? {
                  kind: agent.current.kind,
                  ...(agent.current.targetId === undefined
                    ? {}
                    : { targetId: agent.current.targetId }),
                }
              : null,
          },
          objects: nearbyObjects(VIEW, pos.x, pos.z),
          places: openPlaces(VIEW, clock.state),
          memories,
          world: TARGET_WORLD,
          trigger,
        },
        gameSeconds,
      ),
    )
    .then((outcome) => {
      // A validated decision is queued; the tick never waited for it. No answer
      // (budget, failure, invalid) leaves the utility AI in charge.
      if (outcome.request) agent.queue.enqueue(outcome.request);
      // Show the exchange in the brain inspector (step 6.9). A cached answer
      // sent no prompt, so the previous exchange stays.
      if (outcome.prompt !== undefined) {
        brainExchange = {
          prompt: outcome.prompt,
          response: outcome.rawReply ?? '',
          trigger: trigger.label,
        };
        post();
      }
    })
    .catch(() => {
      // A dead mind is a non-event: the utility AI keeps the character living.
    })
    .finally(() => {
      deciding = false;
    });
}

/**
 * Nightly reflection (step 7.5): summarise the day into beliefs near bedtime.
 * It spends one call from the same per-game-hour budget as any other trigger, so
 * a busy night cannot make the mind chatty. No beliefs = nothing changes.
 */
function startReflection(): void {
  if (reflecting || !hasPassword) return;
  if (clock.state.hour < REFLECT_HOUR) return;
  if (!reflector.needsReflection(clock.state)) return;
  if (!triggerMind.budget.tryConsume(clock.totalSecondsElapsed)) return;
  reflecting = true;
  triggerMind.stats.calls += 1;
  reflector
    .ensure({
      clock: clock.state,
      needs: agent.needs,
      cash: agent.ledger.cash,
      debt: agent.ledger.debt,
      foodStock: agent.foodStock,
      memories: dayMemories,
    })
    .then((result) => {
      const pos = agent.position;
      const place = placeAt(VIEW, pos.x, pos.z);
      for (const memory of beliefMemories(
        result.beliefs,
        clock.totalSecondsElapsed * 1000,
        place,
      )) {
        memorySync.add(memory);
      }
      // Save tonight, not on the next game-hour flush: beliefs are the point.
      void memorySync.flush();
      reflectionState = {
        source: result.source,
        beliefs: result.beliefs,
        ...(result.reason === undefined ? {} : { reason: result.reason }),
      };
      if (result.prompt !== undefined) {
        brainExchange = {
          prompt: result.prompt,
          response: result.rawReply ?? '',
          trigger: 'night: reflect on the day',
        };
      }
      post();
    })
    .catch(() => {
      // A dead reflector is a non-event: the day simply produces no beliefs.
    })
    .finally(() => {
      reflecting = false;
    });
}

function startPlan(): void {
  if (planning || !hasPassword) return; // no password: plain routine
  if (!planner.needsPlan(clock.state)) return;
  planning = true;
  const pos = agent.position;
  const outcome: Promise<PlanOutcome> = recallFor('morning: plan the day').then((memories) =>
    planner.ensurePlan({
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
      memories,
      world: TARGET_WORLD,
    }),
  );
  void outcome
    .then((result) => {
      world.schedule = result.schedule;
      planState = {
        source: result.source,
        ...(result.reason === undefined ? {} : { reason: result.reason }),
        ...(result.blocks === undefined
          ? {}
          : {
              blocks: result.blocks.map((block) => ({
                startHour: block.startHour,
                endHour: block.endHour,
                label: block.label,
                kind: block.prefer[0] ?? 'wait',
              })),
            }),
      };
      if (result.prompt !== undefined) {
        brainExchange = {
          prompt: result.prompt,
          response: result.rawReply ?? '',
          trigger: 'morning: plan the day',
        };
      }
      post();
    })
    .catch(() => {
      // A dead planner is a non-event: the default routine is already in use.
    })
    .finally(() => {
      planning = false;
    });
}

/**
 * One tick of encounter detection (step 8.4). The body's own action decides
 * whether Alex is free; each NPC's body comes from the same snapshot the
 * renderer gets. A meeting queues a `talk_to` and lands in the life log.
 */
function observeEncounters(): void {
  const pos = agent.position;
  encounterPeople.length = 0;
  for (const npc of npcs) {
    const body = npc.body();
    encounterPeople.push({
      id: npc.definition.id,
      name: npc.definition.name,
      x: body.x,
      z: body.z,
      free: canGreet(npc.agent.current?.kind),
    });
  }
  // A queue full of mind requests still leaves room for a hello; only a private
  // or driven action rules Alex out.
  const free = canGreet(agent.current?.kind);
  for (const event of encounterWatcher.observe(
    clock.totalSecondsElapsed,
    { x: pos.x, z: pos.z, free },
    encounterPeople,
  )) {
    agent.queue.enqueue({ kind: 'talk_to', targetId: event.npcId });
    const place = placeAt(VIEW, pos.x, pos.z);
    recentEncounters.push({
      seq: event.seq,
      npcId: event.npcId,
      name: event.name,
      at: clock.formatTime(),
      ...(place ? { place: place.name } : {}),
    });
    if (recentEncounters.length > MAX_RECENT_ENCOUNTERS) recentEncounters.shift();
    // Step 8.5: every meeting gets words. The call never blocks the tick.
    void speakWith(event.npcId, event.name);
  }
}

/**
 * One conversation with the person Alex just met (step 8.5). The LLM writes 2–6
 * lines from their personality and the live relationship; a failure, a slow
 * answer or the missing password quietly uses canned lines. The lines are kept
 * as memories, so later prompts can recall what was said.
 */
async function speakWith(npcId: string, name: string): Promise<void> {
  if (talking) return;
  const npc = npcs.find((person) => person.definition.id === npcId);
  if (!npc) return;
  const relationship = relationships.get(npcId);
  const pos = agent.position;
  const place = placeAt(VIEW, pos.x, pos.z);
  const person: DialoguePerson = {
    id: npcId,
    name,
    age: npc.definition.age,
    job: npc.definition.job,
    personality: npc.definition.personality,
    relationshipScore: relationship.score,
    notes: relationship.notes.slice(-3),
  };
  const input = {
    clock: { weekday: clock.state.weekday, hour: clock.state.hour, minute: clock.state.minute },
    person,
    ...(place ? { place: place.name } : {}),
  };
  let outcome: DialogueOutcome;
  if (!hasPassword) {
    // The LLM cannot be asked without the password; the canned lines still talk.
    outcome = { lines: cannedDialogue(person, dialogueRng), source: 'fallback' };
  } else {
    talking = true;
    try {
      // One conversation spends one call from the same per-game-hour budget.
      if (!triggerMind.budget.tryConsume(clock.totalSecondsElapsed)) {
        outcome = { lines: cannedDialogue(person, dialogueRng), source: 'fallback' };
      } else {
        triggerMind.stats.calls += 1;
        outcome = await runDialogue(mind, input, { rng: dialogueRng });
      }
    } catch {
      outcome = { lines: cannedDialogue(person, dialogueRng), source: 'fallback' };
    } finally {
      talking = false;
    }
  }

  dialogueSeq += 1;
  lastDialogue = {
    seq: dialogueSeq,
    npcId,
    name,
    at: clock.formatTime(),
    source: outcome.source,
    lines: outcome.lines,
  };
  // What was said becomes a memory (step 8.5): the exchange, then forget.
  const said = outcome.lines.map((line) => line.text).join(' ');
  memorySync.add({
    at: clock.totalSecondsElapsed * 1000,
    text: `Talked with ${name}${place ? ` at ${place.name}` : ''}: ${said}`.slice(0, 400),
    importance: 3,
    type: 'conversation',
    people: [npcId],
    places: place ? [place.id] : [],
  });
  if (outcome.prompt !== undefined) {
    brainExchange = {
      prompt: outcome.prompt,
      response: outcome.rawReply ?? '',
      trigger: `dialogue: ${name}`,
    };
  }
  post();
  // Clear the bubble after a while so it does not stay forever. Guarded by seq
  // so a newer conversation is never blanked by an older timer.
  const seq = dialogueSeq;
  setTimeout(() => {
    if (dialogueSeq !== seq) return;
    lastDialogue = null;
    post();
  }, DIALOGUE_VISIBLE_MS);
}

/**
 * Random life events (step 10.6): once a day the seeded calendar may bring a
 * breakdown, a bill, a sick day, a visitor or a power cut. The event changes the
 * needs and the wallet at once, lands in the life log, and wakes the mind so the
 * character decides what to do about it. Without the password the utility AI
 * simply keeps driving, which is the intended fallback.
 */
function checkEvent(): void {
  const day = clock.state.dayOfYear;
  if (eventFiredDay === day) return;
  const event = eventAt(clock.state, lifeSeed);
  if (!event) return;
  eventFiredDay = day;
  const text = applyEvent(event, agent.needs, agent.ledger);
  agent.needs.money = securityFrom(agent.ledger);
  eventSeq += 1;
  lastEvent = { seq: eventSeq, at: clock.formatTime(), text };
  memorySync.add({
    at: clock.totalSecondsElapsed * 1000,
    text: `${text}.`,
    importance: 5,
    type: 'event',
    people: [],
    places: [],
  });
  requestTrigger(eventTrigger(text));
}

function post(): void {
  // Crowd bodies follow Alex: materialise near him, vanish behind him (9.1).
  const sky = weather();
  crowdStates(crowdHubs, clock.state, body, crowdScratch, sky);
  postMessage(
    computeState(
      clock,
      tick,
      body,
      actionState,
      agent.needs,
      agent.history,
      agent.foodStock,
      agent.ledger,
      traffic.snapshots(),
      car.pose(),
      planState ?? undefined,
      {
        calls: triggerMind.stats.calls,
        cacheHits: triggerMind.stats.cacheHits,
        budgetSkips: triggerMind.stats.budgetSkips,
        declines: triggerMind.stats.declines,
        perGameHour: triggerMind.budget.perGameHour,
        usedThisHour: triggerMind.budget.usedThisHour,
        fallbacks: triggerMind.stats.fallbacks,
        ...(triggerMind.stats.lastFallback === undefined
          ? {}
          : { lastFallback: triggerMind.stats.lastFallback }),
        ...(triggerMind.stats.lastTrigger === undefined
          ? {}
          : { lastTrigger: triggerMind.stats.lastTrigger }),
      },
      brainExchange ?? undefined,
      reflectionState ?? undefined,
      npcStates(npcs, npcScratch),
      recentEncounters.length > 0 ? recentEncounters : undefined,
      lastDialogue ?? undefined,
      dog.snapshot(),
      crowdScratch,
      pedestrians.snapshot(pedestrianScratch),
      animals.snapshot(animalScratch),
      sky,
      {
        phase: schoolPhaseAt(
          clock.state.hour,
          clock.state.weekday,
          clock.state.minute,
          clock.state.dayOfYear,
        ),
        bus: schoolBus.state,
      },
      airportPlanesAt(clock.state.hour, clock.state.minute, clock.state.weekday),
      lastEvent ?? undefined,
      agent.log.oldestIndex,
      agent.log.count,
    ),
  );
}

function step(): void {
  const now = performance.now();
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  const ticksRun = clock.advance(dt);
  if (ticksRun > 0) {
    // One fixed tick is GAME_SECONDS_PER_TICK * speed game seconds.
    const gameMinutes = (GAME_SECONDS_PER_TICK * clock.speed) / 60;
    world.clock = clock.state;
    // A breakdown keeps the car in the driveway for the rest of the day (10.6).
    world.carBroken = carBrokenAt(clock.state, lifeSeed);
    for (let i = 0; i < ticksRun; i += 1) {
      agent.tick(gameMinutes, world);
      // Each named person lives their own day on the same clock (step 8.2).
      for (const npc of npcs) npc.tick(gameMinutes, clock.state);
      // Unnamed pedestrians walk the graph near Alex (step 9.2). Weather thins
      // the street (step 9.5). Alex's own body is a fixed obstacle: people walk
      // around him (step F.3 rule 4).
      {
        const pos = agent.position;
        const moving = agent.current?.bodySnapshot?.moving ?? false;
        pedestrians.tick(
          GAME_SECONDS_PER_TICK * clock.speed,
          { x: pos.x, z: pos.z, heading: body.heading, moving },
          clock.state,
          weather(),
        );
      }
      // Biscuit follows Alex when he walks, eats from his bowl, and goes out
      // when he has been cooped up too long (step 8.7).
      {
        const pos = agent.position;
        dogContext.owner.x = pos.x;
        dogContext.owner.z = pos.z;
        dogContext.owner.moving = agent.current?.bodySnapshot?.moving ?? false;
        dog.tick(gameMinutes, dogContext);
      }
      // Traffic keeps its own seeded random route; it is pure visual flavour.
      // Its signals follow the sim clock, so what the client draws is what the
      // cars obeyed. Density follows the clock too (step 9.3): rush hour fills
      // the lanes, mid-afternoon runs clear. Cars yield to the pedestrians
      // (step F.3 rule 5), so the bodies this tick walks around are the ones the
      // cars stop for.
      traffic.setDensity(trafficTargetCount(clock.state));
      traffic.tick(
        GAME_SECONDS_PER_TICK * clock.speed,
        clock.secondsOfDay,
        pedestrians.snapshot(pedestrianScratch),
        car.pose().lane ?? null,
      );
      // The cars have moved: resolve everyone's personal space in one pass, so
      // no frame shows a pedestrian inside a car or another person (F.3).
      pedestrians.separate(
        { x: agent.position.x, z: agent.position.z, heading: body.heading },
        traffic.snapshots(),
      );
      // Birds, ducks, cats and deer graze, wander, sleep and flee (step 9.4).
      // Ticked after traffic so a fleeing animal this tick reacts to this tick's
      // car positions, not last tick's.
      animals.tick(
        GAME_SECONDS_PER_TICK * clock.speed,
        clock.state,
        agent.position,
        traffic.snapshots(),
      );
      // The school bus runs its bell timetable (step 10.2). Game seconds, so it
      // reads the same at every clock speed.
      schoolBus.tick(
        GAME_SECONDS_PER_TICK * clock.speed,
        clock.state.hour,
        clock.state.weekday,
        clock.state.minute,
        clock.state.dayOfYear,
      );
    }
    const walking = agent.current?.bodySnapshot;
    if (walking) {
      body = walking;
    } else {
      // Standing still: keep the last heading so the body does not snap to face
      // north when a walk finishes.
      const pos = agent.position;
      body = { x: pos.x, z: pos.z, heading: body.heading, moving: false };
    }
    const current = agent.current;
    actionState = current
      ? {
          kind: current.kind,
          ...(current.targetId === undefined ? {} : { targetId: current.targetId }),
        }
      : null;
    tick += ticksRun;
    // A `talk_to` that started (step 8.3) is an interaction: warm the score and
    // let the next hourly flush persist it. The action log is the only record of
    // what actually ran, so it drives this, not the mind's request.
    relationshipsSeen = relationships.observeHistory(
      agent.history,
      relationshipsSeen,
      clock.totalSecondsElapsed * 1000,
      agent.log.oldestIndex,
    );
    // Run-ins with the named people (step 8.4): both standing near, both free.
    // A meeting is queued as a `talk_to`, so the relationship book sees it on
    // the next history pass exactly like any other chat.
    observeEncounters();
    // Notable events → memories (step 7.2). The watcher only reads the state the
    // tick just produced, so it adds no cost to the frame loop.
    // A new game day starts with an empty day log, whatever the watcher reports.
    if (dayMemoriesDay !== clock.state.dayOfYear) {
      dayMemoriesDay = clock.state.dayOfYear;
      dayMemories = [];
    }
    {
      const pos = agent.position;
      const place = placeAt(VIEW, pos.x, pos.z);
      for (const memory of memoryWatcher.observe({
        // Game time, not wall clock, so memory order matches the sim and a
        // headless day produces the same timestamps as the live app.
        now: clock.totalSecondsElapsed * 1000,
        clock: clock.state,
        needs: agent.needs,
        cash: agent.ledger.cash,
        foodStock: agent.foodStock,
        history: agent.history,
        historyBase: agent.log.oldestIndex,
        historyTotal: agent.log.count,
        ...(agent.ledger.rentDay === undefined ? {} : { rentDay: agent.ledger.rentDay }),
        ...(place ? { place } : {}),
      })) {
        memorySync.add(memory);
        dayMemories.push(memory.text);
      }
    }
    // Once per game-hour, push collected memories (step 7.1). Nothing produces
    // them until step 7.2; the flush is a no-op while the queue is empty.
    const hour = Math.floor(clock.totalSecondsElapsed / 3600);
    if (hour !== lastMemoryHour) {
      lastMemoryHour = hour;
      void memorySync.flush();
      // The hourly flush carries any relationship change (step 8.3) too.
      void flushRelationships();
    }
    // Autosave once per game-hour (step 7.6): local always, server when unlocked.
    autosave();
    // The seeded day's surprise resolves once (step 10.6).
    checkEvent();
    if (clock.state.hour >= 5 && clock.state.hour < 12) startPlan();
    // Nightly reflection (step 7.5): once, near bedtime, from today's memories.
    startReflection();
    // Threshold triggers (step 6.7): a need crossing a line wakes the mind. The
    // budget and cache live in the TriggerMind; a fired trigger is not awaited.
    for (const trigger of triggers.update(agent.needs)) requestTrigger(trigger);
    post();
  }

  // Poll at ~60 Hz so we catch each sim tick promptly.
  setTimeout(step, 16);
}

post();
// Resume the local backup before the first tick (step 7.6), then let the sim run.
loadLocalSave();
setTimeout(step, 16);

// The client sends a speed change, a walk target (the node id nearest the
// clicked ground point), a food-stock override for a step check, or the app
// password once the user enters it. Anything else is ignored.
type ClientMessage =
  | { speed: number }
  | { walkTo: string }
  | { foodStock: number }
  | { password: string }
  | { newGame: number }
  | { saveNow: boolean }
  | { weather: WeatherKind | 'auto' }
  // Debug only (step 10.7 check): jump the clock to a given game second.
  | { clockSeconds: number };

self.addEventListener('message', (event: MessageEvent<ClientMessage>) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if ('weather' in data) {
    // Debug override for a step check; 'auto' restores the seeded forecast.
    const kind = data.weather;
    weatherOverride =
      kind === 'rain' || kind === 'fog' || kind === 'snow'
        ? { kind, intensity: 0.8 }
        : kind === 'clear'
          ? { kind: 'clear', intensity: 0 }
          : null;
    post();
    return;
  }
  if ('saveNow' in data) {
    // Manual save from the HUD: bypass the once-per-hour guard.
    const save = currentSave();
    if (save) void saveClient.save(save);
    return;
  }
  if ('newGame' in data) {
    // A seeded new game (step 7.6): a fresh life id, so memories and saves start empty.
    if (typeof data.newGame === 'number' && Number.isFinite(data.newGame)) {
      newGame(data.newGame);
    }
    return;
  }
  if ('password' in data) {
    if (typeof data.password === 'string') enableMind(data.password);
    return;
  }
  if ('foodStock' in data) {
    if (typeof data.foodStock === 'number') {
      agent.foodStock = data.foodStock;
      post();
    }
    return;
  }
  if ('walkTo' in data) {
    // A click becomes a queued `go_to`; the agent runs it after its current
    // action, so a click never cancels what the character is doing.
    if (typeof data.walkTo === 'string') agent.queue.enqueue({ kind: 'go_to', targetId: data.walkTo });
    return;
  }
  if ('clockSeconds' in data) {
    // Debug only (step 10.7 check): jump to a game second so the Saturday
    // market or the festival evening can be shown on demand.
    if (typeof data.clockSeconds === 'number' && Number.isFinite(data.clockSeconds)) {
      clock.restore(Math.max(0, data.clockSeconds), clock.speed);
      post();
    }
    return;
  }
  if ('speed' in data) {
    try {
      clock.setSpeed(data.speed as Speed);
      // Re-post now so a pause is reflected immediately (a paused clock runs no
      // ticks, so the step loop would otherwise never send the new speed).
      post();
    } catch {
      // Ignore invalid speed values sent by the client.
    }
  }
});
