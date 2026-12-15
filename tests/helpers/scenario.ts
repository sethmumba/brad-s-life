// Headless scenario harness for the bug-repro tests (UPGRADES.md step F.1).
//
// One seeded world, ticked exactly like the sim worker (clock, agent, NPCs,
// pedestrians, dog, traffic, animals), with tracks recorded so a test can look
// back at what every agent did. Assertion helpers return plain violation
// strings, so a test can expect an empty list (passing behaviour) or a
// non-empty one (a known bug), and later steps flip one test at a time.
//
// No Three.js, no DOM: this is sim-only, like /sim itself.

import { CharacterAgent } from '../../sim/agent.ts';
import type { AgentWorld } from '../../sim/agent.ts';
import type { ActionKind, ActionRequest } from '../../sim/actions.ts';
import type { CarSnapshot } from '../../sim/traffic.ts';
import { Traffic, trafficTargetCount } from '../../sim/traffic.ts';
import { PlayerCar } from '../../sim/car.ts';
import type { PlayerCarView } from '../../sim/car.ts';
import { parkingSpots } from '../../sim/parking.ts';
import { SimClock, GAME_SECONDS_PER_TICK } from '../../sim/clock.ts';
import type { ClockState, Speed } from '../../sim/clock.ts';
import { createCrossingGate } from '../../sim/signals.ts';
import { NEED_START } from '../../sim/needs.ts';
import type { Needs } from '../../sim/needs.ts';
import { createWorld } from '../../sim/world.ts';
import type { WorldData } from '../../sim/world.ts';
import { createNpcs } from '../../sim/npcs.ts';
import type { Npc } from '../../sim/npcs.ts';
import type { NpcState } from '../../sim/state.ts';
import { npcStates } from '../../sim/npcs.ts';
import { PedestrianCrowd } from '../../sim/pedestrians.ts';
import type { PedestrianState } from '../../sim/pedestrians.ts';
import { Animals } from '../../sim/animals.ts';
import { Dog, dogBowlPosition } from '../../sim/dog.ts';
import type { DogState } from '../../sim/dog.ts';
import type { DogContext } from '../../sim/dog.ts';
import { createRng } from '../../sim/rng.ts';
import { weatherAt } from '../../sim/weather.ts';
import type { WeatherState } from '../../sim/weather.ts';
import { computeState } from '../../sim/state.ts';
import type { SimState } from '../../sim/state.ts';
import type { HouseBox } from '../../sim/home.ts';

/** Fastest a pedestrian body may move: 3 m per real second, in game seconds. */
export const MAX_WALK_SPEED_M_PER_GAME_SECOND = 3 / 60;
/** Fastest the car may move: 25 m/s, in game seconds. */
export const MAX_CAR_SPEED_M_PER_GAME_SECOND = 25 / 60;

export interface ScenarioOptions {
  seed?: number;
  /** Game minutes since midnight of the first day. Default 06:00. */
  startMinutes?: number;
  /** 1-based day of year. Default 1 (a Monday). */
  startDayOfYear?: number;
  speed?: Speed;
  needs?: Partial<Needs>;
  body?: { x: number; z: number };
  /** A request queued before the first tick. */
  goal?: ActionRequest;
  /** Pin the sky, so a run does not depend on the season (null = real weather). */
  weather?: WeatherState | null;
  /** Record a track per traffic car (off by default: 80 cars × 8640 ticks). */
  recordCars?: boolean;
  /**
   * Tick the ambient life (pedestrians, dog, traffic, animals). Money-only and
   * graph tests turn it off: it cannot change their result and costs most of
   * the runtime on a long run.
   */
  ambient?: boolean;
}

export interface TrackPoint {
  /** Game seconds since the life began. */
  t: number;
  x: number;
  z: number;
  /** The action running at this tick, for narrative checks. */
  kind?: ActionKind;
}

export interface Track {
  id: string;
  points: TrackPoint[];
}

/** One tick's live state, handed to `run`'s callback. */
export interface ScenarioTick {
  tick: number;
  clock: ClockState;
  totalSeconds: number;
  hero: { x: number; z: number };
  action: ActionKind | null;
  npcs: NpcState[];
  pedestrians: PedestrianState[];
  cars: CarSnapshot[];
  dog: DogState;
  car: PlayerCarView;
  cash: number;
  debt: number;
}

export interface Scenario {
  world: WorldData;
  clock: SimClock;
  /** Replaced by `placeAt`, so read it through the scenario, never a copy. */
  readonly agent: CharacterAgent;
  readonly npcs: Npc[];
  readonly pedestrians: PedestrianCrowd;
  readonly animals: Animals;
  readonly dog: Dog;
  readonly traffic: Traffic;
  readonly car: PlayerCar;
  /** One fixed tick (10 game seconds at 1×, like the worker). */
  step(): ScenarioTick;
  /** Advance `gameMinutes` of game time, calling `onTick` after each tick. */
  run(gameMinutes: number, onTick?: (tick: ScenarioTick) => void): void;
  /** Queue a request for the brain to run (a goal from the test). */
  give(request: ActionRequest): void;
  /** Teleport the body, for test setup only. Ends the current action. */
  placeAt(point: { x: number; z: number }): void;
  /** Stand next to a smart object (within its reach). */
  placeAtObject(objectId: string, registry?: { get(id: string): { position: { x: number; z: number } } | undefined }): void;
  tracks(): { hero: Track; npcs: Track[]; dog: Track; cars: Track[] };
  /** The state the renderer would receive, for text and pose checks. */
  state(): SimState;
}

export function createScenario(options: ScenarioOptions = {}): Scenario {
  const world = createWorld();
  const clock = new SimClock({
    startMinutes: options.startMinutes ?? 6 * 60,
    ...(options.startDayOfYear === undefined ? {} : { startDayOfYear: options.startDayOfYear }),
  });
  clock.setSpeed(options.speed ?? 1);

  const start = options.body ?? { x: -45, z: -13 };
  let agent = new CharacterAgent({ ...NEED_START, ...options.needs }, start);
  const npcs = createNpcs(world, clock.state);
  const pedestrians = new PedestrianCrowd(
    world.graph,
    options.seed ?? 0x9ed2,
    undefined,
    world.solids,
    createCrossingGate(world.graph, world.lanes.junctions, () => clock.secondsOfDay),
  );
  const animals = new Animals(options.seed ?? 0xa419);
  const bowl = dogBowlPosition(world.home.footprint.door);
  const dog = new Dog(bowl, createRng((options.seed ?? 0xd09) >>> 0));
  const traffic = new Traffic(world.lanes.graph, world.lanes.junctions, options.seed ?? 1);
  const spots = parkingSpots(world.lanes);
  const car = new PlayerCar(world.lanes.graph, world.lanes.junctions, spots);
  const gate = createCrossingGate(world.graph, world.lanes.junctions, () => clock.secondsOfDay);

  const weatherFor = (): WeatherState | undefined =>
    options.weather === null ? undefined : (options.weather ?? weatherAt(clock.state));
  const ambient = options.ambient ?? true;

  const dogContext: DogContext = {
    owner: { x: start.x, z: start.z, moving: false },
    home: world.home.footprint.door,
    bowl,
    park: world.park.footprint.door,
    takeMeal: () => {
      if (agent.foodStock <= 0) return false;
      agent.foodStock -= 1;
      return true;
    },
  };

  const agentWorld: AgentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
    gate,
    car,
    parking: spots,
    traffic: () => traffic.snapshots(),
    solids: world.solids,
  };

  if (options.goal) agent.queue.enqueue(options.goal);

  const heroTrack: Track = { id: 'alex', points: [] };
  const npcTracks: Track[] = npcs.map((npc) => ({ id: npc.definition.id, points: [] }));
  const dogTrack: Track = { id: 'biscuit', points: [] };
  const carTracks = new Map<number, Track>();
  let ticks = 0;

  const scratchNpcs: NpcState[] = [];
  const scratchPeds: PedestrianState[] = [];

  function info(): ScenarioTick {
    const pos = agent.position;
    return {
      tick: ticks,
      clock: clock.state,
      totalSeconds: clock.totalSecondsElapsed,
      hero: { x: pos.x, z: pos.z },
      action: agent.current ? agent.current.kind : null,
      npcs: npcStates(npcs, scratchNpcs),
      pedestrians: pedestrians.snapshot(scratchPeds),
      cars: traffic.snapshots(),
      dog: dog.snapshot(),
      car: car.pose(),
      cash: agent.ledger.cash,
      debt: agent.ledger.debt,
    };
  }

  function record(): void {
    const t = clock.totalSecondsElapsed;
    const pos = agent.position;
    const kind = agent.current?.kind;
    heroTrack.points.push({ t, x: pos.x, z: pos.z, ...(kind ? { kind } : {}) });
    for (let i = 0; i < npcs.length; i += 1) {
      const p = npcs[i]!.position;
      npcTracks[i]!.points.push({ t, x: p.x, z: p.z });
    }
    const d = dog.position;
    dogTrack.points.push({ t, x: d.x, z: d.z });
    if (options.recordCars) {
      for (const snapshot of traffic.snapshots()) {
        let track = carTracks.get(snapshot.id);
        if (!track) {
          track = { id: `car_${snapshot.id}`, points: [] };
          carTracks.set(snapshot.id, track);
        }
        track.points.push({ t, x: snapshot.x, z: snapshot.z });
      }
    }
  }

  function step(): ScenarioTick {
    clock.tick();
    const gameSeconds = GAME_SECONDS_PER_TICK * clock.speed;
    const minutes = gameSeconds / 60;
    agentWorld.clock = clock.state;
    agent.tick(minutes, agentWorld);
    for (const npc of npcs) npc.tick(minutes, clock.state);
    const hero = agent.position;
    if (ambient) {
      pedestrians.tick(
        gameSeconds,
        {
          x: hero.x,
          z: hero.z,
          heading: agent.current?.bodySnapshot?.heading ?? 0,
          moving: agent.current?.bodySnapshot?.moving ?? false,
        },
        clock.state,
        weatherFor(),
      );
      dogContext.owner.x = hero.x;
      dogContext.owner.z = hero.z;
      dogContext.owner.moving = agent.current?.bodySnapshot?.moving ?? false;
      dog.tick(minutes, dogContext);
      traffic.setDensity(trafficTargetCount(clock.state));
      traffic.tick(
        gameSeconds,
        clock.secondsOfDay,
        pedestrians.snapshot(scratchPeds),
        car.pose().lane ?? null,
      );
      pedestrians.separate(
        {
          x: hero.x,
          z: hero.z,
          heading: agent.current?.bodySnapshot?.heading ?? 0,
          moving: agent.current?.bodySnapshot?.moving ?? false,
        },
        traffic.snapshots(),
      );
      animals.tick(gameSeconds, clock.state, hero, traffic.snapshots());
    }
    ticks += 1;
    record();
    return info();
  }

  function run(gameMinutes: number, onTick?: (tick: ScenarioTick) => void): void {
    const totalTicks = Math.round(
      (gameMinutes * 60) / (GAME_SECONDS_PER_TICK * clock.speed),
    );
    for (let i = 0; i < totalTicks; i += 1) {
      const tick = step();
      if (onTick) onTick(tick);
    }
  }

  function give(request: ActionRequest): void {
    agent.queue.enqueue(request);
  }

  function placeAt(point: { x: number; z: number }): void {
    const saved = agent.toSave();
    saved.bodyX = point.x;
    saved.bodyZ = point.z;
    saved.action = null;
    saved.pending = null;
    agent = CharacterAgent.restore(saved);
  }

  function placeAtObject(
    objectId: string,
    registry: { get(id: string): { position: { x: number; z: number } } | undefined } = world.registry,
  ): void {
    const object = registry.get(objectId);
    if (!object) throw new Error(`unknown smart object: ${objectId}`);
    // One metre clear of the object, inside the default 1.5 m reach.
    placeAt({ x: object.position.x + 1, z: object.position.z });
  }

  function state(): SimState {
    const pos = agent.position;
    const body = agent.current?.bodySnapshot ?? {
      x: pos.x,
      z: pos.z,
      heading: 0,
      moving: false,
    };
    return computeState(
      clock,
      ticks,
      body,
      agent.current ? { kind: agent.current.kind } : null,
      agent.needs,
      agent.history,
      agent.foodStock,
      agent.ledger,
    );
  }

  return {
    world,
    clock,
    get agent() {
      return agent;
    },
    npcs,
    pedestrians,
    animals,
    dog,
    traffic,
    car,
    step,
    run,
    give,
    placeAt,
    placeAtObject,
    state,
    tracks: () => ({
      hero: heroTrack,
      npcs: npcTracks,
      dog: dogTrack,
      cars: [...carTracks.values()],
    }),
  };
}

// ---------------------------------------------------------------- solids

/** A rectangle of ground a body must not enter. */
export interface Solid {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** 'footprint' | 'wall' | 'furniture' … for readable violations. */
  kind: string;
  label: string;
}

function solidFromBox(box: HouseBox, kind: string, label: string): Solid {
  return {
    minX: box.x - box.w / 2,
    maxX: box.x + box.w / 2,
    minZ: box.z - box.d / 2,
    maxZ: box.z + box.d / 2,
    kind,
    label,
  };
}

/**
 * The building footprints the world data publishes. A building without a
 * footprint in data (school, airport, farmsteads) cannot be checked here and is
 * listed in BUGS.md instead of being silently skipped.
 */
export function worldFootprints(world: WorldData): Solid[] {
  const rect = (
    id: string,
    f: { minX: number; maxX: number; minZ: number; maxZ: number },
  ): Solid => ({ minX: f.minX, maxX: f.maxX, minZ: f.minZ, maxZ: f.maxZ, kind: 'footprint', label: id });
  const out: Solid[] = [
    rect(world.home.id, world.home.footprint),
    rect(world.office.id, world.office.footprint),
    rect(world.shop.id, world.shop.footprint),
    rect(world.park.id, world.park.footprint),
  ];
  for (const building of world.district.buildings) out.push(rect(building.id, building.footprint));
  for (const building of world.services.buildings) out.push(rect(building.id, building.footprint));
  return out;
}

/** Every wall box in the world, as a solid a body centre must stay out of. */export function worldWalls(world: WorldData): Solid[] {
  const groups: { id: string; boxes: readonly HouseBox[] }[] = [
    { id: world.home.id, boxes: [...world.home.boxes, ...world.home.interior] },
    { id: world.office.id, boxes: [...world.office.boxes, ...world.office.interior] },
    { id: world.shop.id, boxes: world.shop.boxes },
    { id: 'district', boxes: world.district.boxes },
    { id: 'services', boxes: world.services.boxes },
    { id: 'school', boxes: world.school.boxes },
    { id: 'farm', boxes: world.farm.boxes },
    { id: 'airport', boxes: world.airport.boxes },
  ];
  const out: Solid[] = [];
  for (const group of groups) {
    for (const box of group.boxes) {
      if (box.kind !== 'wall') continue;
      out.push(solidFromBox(box, 'wall', group.id));
    }
  }
  return out;
}

// ---------------------------------------------------------------- asserts

export interface Positioned {
  id: string | number;
  x: number;
  z: number;
}

/** Pairs of agents closer than `minDist` metres. Empty = nobody overlaps. */
export function assertNoOverlap(agents: readonly Positioned[], minDist: number): string[] {
  const violations: string[] = [];
  for (let i = 0; i < agents.length; i += 1) {
    for (let j = i + 1; j < agents.length; j += 1) {
      const a = agents[i]!;
      const b = agents[j]!;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d < minDist) {
        violations.push(`${a.id} and ${b.id} are ${d.toFixed(2)} m apart (min ${minDist} m)`);
      }
    }
  }
  return violations;
}

/** Every solid the point is inside (bounds shrunk by `margin`). Empty = clear. */export function assertNotInside(
  solids: readonly Solid[],
  pos: { x: number; z: number },
  margin = 0,
): string[] {
  const violations: string[] = [];
  for (const s of solids) {
    if (
      pos.x > s.minX + margin &&
      pos.x < s.maxX - margin &&
      pos.z > s.minZ + margin &&
      pos.z < s.maxZ - margin
    ) {
      violations.push(
        `(${pos.x.toFixed(2)}, ${pos.z.toFixed(2)}) is inside ${s.kind} of ${s.label}`,
      );
    }
  }
  return violations;
}

/**
 * Jumps in a track: a move faster than `maxSpeed` metres per game second, or a
 * move between two ticks with no time passing (a teleport). Empty = continuous.
 */export function assertContinuous(track: Track, maxSpeed: number): string[] {
  const violations: string[] = [];
  for (let i = 1; i < track.points.length; i += 1) {
    const a = track.points[i - 1]!;
    const b = track.points[i]!;
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const dt = b.t - a.t;
    if (dt <= 0) {
      if (dist > 0.001) {
        violations.push(`${track.id} moved ${dist.toFixed(2)} m between ticks at t=${b.t}`);
      }
      continue;
    }
    const speed = dist / dt;
    if (speed > maxSpeed) {
      violations.push(
        `${track.id} moved ${speed.toFixed(4)} m/game-s at t=${b.t} (max ${maxSpeed})`,
      );
    }
  }
  return violations;
}

/** Coordinate pairs, raw node ids, snake_case ids and the words undefined/null. */const COORDINATE = /\(?-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?\)?/;
const NODE_ID = /\bnode_[a-z0-9_]+/;
const NUMBERED_ID = /\bn\d+\b/;
const SNAKE_ID = /\b[a-z][a-z0-9]*(_[a-z0-9]+)+\b/;
const UNDEFINED = /\b(undefined|null)\b/;

/** Violations in a list of user-facing strings. Empty = clean for a player. */
export function assertTextClean(strings: readonly string[]): string[] {
  const violations: string[] = [];
  for (const text of strings) {
    if (COORDINATE.test(text)) violations.push(`coordinate in "${text}"`);
    if (NODE_ID.test(text)) violations.push(`raw node id in "${text}"`);
    if (NUMBERED_ID.test(text)) violations.push(`raw node number in "${text}"`);
    if (SNAKE_ID.test(text)) violations.push(`snake_case id in "${text}"`);
    if (UNDEFINED.test(text)) violations.push(`undefined/null in "${text}"`);
  }
  return violations;
}
