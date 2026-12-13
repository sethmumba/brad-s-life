// Tier-2 NPCs (instruction.md step 8.1): named people with a job, a home, a
// routine, a personality and their own needs, all run by the same utility AI as
// the main character. Only the automatic layer runs here; the LLM joins them
// for conversations in step 8.5. Each NPC has its own smart-object registry, so
// their furniture never leaks into Alex's brain and Alex's stays unchanged.
// No DOM, no Three.js.

import { CharacterAgent } from './agent.ts';
import type { AgentWorld } from './agent.ts';
import type { ClockState } from './clock.ts';
import type { Graph } from './graph.ts';
import { ALWAYS_OPEN, LocationRegistry, dailyHours, weekdayHours } from './location.ts';
import type { Location } from './location.ts';
import { NEED_START } from './needs.ts';
import type { Needs } from './needs.ts';
import { OFFICE_ID } from './office.ts';
import { SHOP_ID } from './shop.ts';
import { FARM_SHOP_ID } from './farm.ts';
import type { Schedule } from './schedule.ts';
import { SmartObjectRegistry } from './smart-objects.ts';
import type { SmartObject } from './smart-objects.ts';
import type { NpcState } from './state.ts';
import type { WorldData } from './world.ts';

export interface NpcDefinition {
  id: string;
  name: string;
  age: number;
  job: string;
  /** One line, for prompts and the inspector (step 8.5). */
  personality: string;
  homeLocationId: string;
  workLocationId?: string;
  schedule: Schedule;
}

/** The café, added as an NPC workplace for Sam (step 8.1). */
export const CAFE_ID = 'cafe_corner';
/** Workplaces that only NPCs use (steps 8.6): the clinic and the school. */
export const CLINIC_ID = 'clinic_town';
export const SCHOOL_ID = 'school_primary';

/** A home's furniture, placed relative to the flat's centre. */
const HOME_FURNITURE = [
  { kind: 'bed', type: 'bed', dx: -2.2, dz: -2.2, offers: ['sleep', 'nap'], useTime: 480, effects: { energy: 70, stress: -15 } },
  { kind: 'fridge', type: 'fridge', dx: 2.4, dz: -2.6, offers: ['eat'], useTime: 30, effects: { hunger: 45 } },
  { kind: 'sofa', type: 'sofa', dx: 0, dz: 2.2, offers: ['relax'], useTime: 45, effects: { fun: 20, stress: -8 } },
  { kind: 'shower', type: 'shower', dx: -2.8, dz: 2.2, offers: ['hygiene'], useTime: 20, effects: { hygiene: 55 } },
  { kind: 'toilet', type: 'toilet', dx: 2.8, dz: 2.2, offers: ['bladder'], useTime: 10, effects: { bladder: 90, hygiene: -2 } },
] as const;

interface NpcHomeSpec {
  locationId: string;
  name: string;
  /** District building whose shell and door the flat uses (step 4.7 data). */
  buildingId: string;
  cx: number;
  cz: number;
}

/**
 * Homes for the named people (step 8.6: ~12 people). Not everyone gets a
 * different house: the flat block hosts six households, and two people share
 * the Nguyens' house, the way a town really looks. Each flat has its own centre
 * inside the shell, far enough from its neighbours for its furniture to fit.
 */
const HOMES: readonly NpcHomeSpec[] = [
  { locationId: 'home_mother', name: "Diane's house", buildingId: 'house_west_1', cx: -67, cz: -15 },
  { locationId: 'home_friend', name: "Sam's flat", buildingId: 'house_cross_1', cx: -15, cz: -29 },
  { locationId: 'home_boss', name: "Grace's house", buildingId: 'house_west_4', cx: -21, cz: -14.5 },
  { locationId: 'home_neighbour', name: "Linh & Gus's house", buildingId: 'house_west_2', cx: -57, cz: -14.5 },
  { locationId: 'home_shopkeeper', name: "Tom's house", buildingId: 'house_west_3', cx: -31, cz: -15 },
  { locationId: 'home_sister', name: "Emma's flat", buildingId: 'apartment_block', cx: -72, cz: 14.2 },
  { locationId: 'home_rival', name: "Victor's flat", buildingId: 'apartment_block', cx: -65, cz: 14.2 },
  { locationId: 'home_walker', name: "Priya's flat", buildingId: 'apartment_block', cx: -58, cz: 14.2 },
  { locationId: 'home_doctor', name: "Dr Osei's flat", buildingId: 'apartment_block', cx: -72, cz: 20.2 },
  { locationId: 'home_teacher', name: "Nadia's flat", buildingId: 'apartment_block', cx: -65, cz: 20.2 },
  { locationId: 'home_farmer', name: "Hollis's flat", buildingId: 'apartment_block', cx: -58, cz: 20.2 },
];

const NIGHT: Schedule['blocks'][number] = {
  startHour: 23,
  endHour: 31,
  label: 'night',
  prefer: ['sleep'],
  bonus: 0.6,
};

/** A nine-to-five weekday routine, shared by the people with a job. */
function workSchedule(workStartHour: number, workEndHour: number): Schedule {
  return {
    blocks: [
      { ...NIGHT },
      { startHour: 7, endHour: 9, label: 'wake', prefer: ['shower', 'eat'], bonus: 0.3 },
      { startHour: workStartHour, endHour: workEndHour, label: 'work', prefer: ['work'], bonus: 0.5 },
      { startHour: 12, endHour: 13, label: 'lunch', prefer: ['eat'], bonus: 0.2 },
      { startHour: workEndHour, endHour: 23, label: 'evening', prefer: ['relax', 'eat'], bonus: 0.3 },
    ],
  };
}

/** A retired or stay-at-home day: slow mornings, lunch, an evening in. */
const HOME_SCHEDULE: Schedule = {
  blocks: [
    { ...NIGHT, startHour: 22, endHour: 30 },
    { startHour: 7, endHour: 10, label: 'wake', prefer: ['shower', 'eat'], bonus: 0.3 },
    { startHour: 12, endHour: 14, label: 'lunch', prefer: ['eat'], bonus: 0.2 },
    { startHour: 15, endHour: 22, label: 'evening', prefer: ['relax'], bonus: 0.3 },
  ],
};

export const NPC_DEFINITIONS: readonly NpcDefinition[] = [
  {
    id: 'npc_mother',
    name: 'Diane Morgan',
    age: 61,
    job: 'retired teacher, lives across town',
    personality: 'warm, fusses over Alex, keeps a tidy house',
    homeLocationId: 'home_mother',
    schedule: HOME_SCHEDULE,
  },
  {
    id: 'npc_friend',
    name: 'Sam Okafor',
    age: 28,
    job: 'cook at Corner Café, Mon–Fri 08:00–16:00',
    personality: 'easygoing, quick with a joke, always tired after the lunch rush',
    homeLocationId: 'home_friend',
    workLocationId: CAFE_ID,
    schedule: workSchedule(8, 16),
  },
  {
    id: 'npc_boss',
    name: 'Grace Whitfield',
    age: 46,
    job: 'office manager at Brightwater Logistics, Mon–Fri 09:00–17:00',
    personality: 'brisk but fair, expects people to be on time',
    homeLocationId: 'home_boss',
    workLocationId: OFFICE_ID,
    schedule: workSchedule(9, 17),
  },
  {
    id: 'npc_sister',
    name: 'Emma Morgan',
    age: 22,
    job: 'university student and barista, Mon–Fri 10:00–18:00',
    personality: 'sharp, restless, teases Alex but shows up when it counts',
    homeLocationId: 'home_sister',
    workLocationId: CAFE_ID,
    schedule: workSchedule(10, 18),
  },
  {
    id: 'npc_rival',
    name: 'Victor Hale',
    age: 34,
    job: 'sales rep at Brightwater Logistics, Mon–Fri 09:00–17:00',
    personality: 'smooth, competitive, polite with a knife behind the smile',
    homeLocationId: 'home_rival',
    workLocationId: OFFICE_ID,
    schedule: workSchedule(9, 17),
  },
  {
    id: 'npc_neighbour',
    name: 'Linh Nguyen',
    age: 39,
    job: 'nurse at Brightwater Clinic, shifts vary',
    personality: 'calm, direct, always carrying a tote bag of something',
    homeLocationId: 'home_neighbour',
    workLocationId: CLINIC_ID,
    schedule: workSchedule(8, 16),
  },
  {
    id: 'npc_walker',
    name: 'Priya Raman',
    age: 31,
    job: 'freelance designer, walks other people’s dogs',
    personality: 'chatty, observant, knows every dog in the neighbourhood',
    homeLocationId: 'home_walker',
    schedule: HOME_SCHEDULE,
  },
  {
    id: 'npc_shopkeeper',
    name: 'Tom Barlow',
    age: 57,
    job: 'shopkeeper at Main Street Supermarket, Mon–Fri 08:00–20:00',
    personality: 'gruff, fair, remembers what you bought last week',
    homeLocationId: 'home_shopkeeper',
    workLocationId: SHOP_ID,
    schedule: workSchedule(8, 20),
  },
  {
    id: 'npc_doctor',
    name: 'Dr Kofi Osei',
    age: 44,
    job: 'doctor at Brightwater Clinic, Mon–Fri 09:00–17:00',
    personality: 'patient, dry humour, asks one more question than you expect',
    homeLocationId: 'home_doctor',
    workLocationId: CLINIC_ID,
    schedule: workSchedule(9, 17),
  },
  {
    id: 'npc_farmer',
    name: 'Maggie Hollis',
    age: 52,
    job: 'farmer at Hollis Farm, up before dawn',
    personality: 'plain-spoken, generous, smells of soil and coffee',
    homeLocationId: 'home_farmer',
    workLocationId: FARM_SHOP_ID,
    schedule: workSchedule(6, 14),
  },
  {
    id: 'npc_teacher',
    name: 'Nadia Reid',
    age: 35,
    job: 'teacher at Brightwater Primary, Mon–Fri 08:00–15:00',
    personality: 'bright, firm, always covered in glitter',
    homeLocationId: 'home_teacher',
    workLocationId: SCHOOL_ID,
    schedule: workSchedule(8, 15),
  },
  {
    id: 'npc_mailman',
    name: 'Gus Peralta',
    age: 49,
    job: 'retired postman, walks his old round for the exercise',
    personality: 'chatty, unbothered, waves at everyone on his route',
    homeLocationId: 'home_neighbour',
    schedule: HOME_SCHEDULE,
  },
];

function homeObjects(spec: NpcHomeSpec): SmartObject[] {
  return HOME_FURNITURE.map((item) => ({
    id: `${item.kind}_${spec.locationId}`,
    type: item.type,
    location: spec.locationId,
    position: { x: spec.cx + item.dx, z: spec.cz + item.dz },
    offers: item.offers as SmartObjectOffers,
    useTime: item.useTime,
    effects: item.effects as SmartObjectEffects,
    capacity: 1,
  }));
}

function homeLocation(
  spec: NpcHomeSpec,
  door: { x: number; z: number },
  objects: readonly SmartObject[],
  graph: Graph,
): Location {
  const node = graph.nearest(door.x, door.z);
  return {
    id: spec.locationId,
    name: spec.name,
    type: 'house',
    openingHours: ALWAYS_OPEN,
    roles: [],
    entrances: [{ id: 'front_door', x: door.x, z: door.z, nodeId: node ? node.id : '' }],
    smartObjectIds: objects.map((object) => object.id),
  };
}

function cafeLocation(graph: Graph, door: { x: number; z: number }): Location {
  const node = graph.nearest(door.x, door.z);
  return {
    id: CAFE_ID,
    name: 'Corner Café',
    type: 'cafe',
    district: 'centre',
    openingHours: dailyHours([7 * 60, 22 * 60]),
    roles: ['cook'],
    entrances: [{ id: 'front_door', x: door.x, z: door.z, nodeId: node ? node.id : '' }],
    smartObjectIds: ['counter_cafe'],
  };
}

/** The café counter Sam works behind. Only NPC registries include it. */
function cafeCounter(): SmartObject {
  return {
    id: 'counter_cafe',
    type: 'counter',
    location: CAFE_ID,
    position: { x: 13, z: -28.5 },
    offers: ['work'],
    useTime: 120,
    effects: { stress: 5 },
    capacity: 1,
  };
}


/** Clinic desk: the town has no clinic location of its own, so this builds one
 *  beside the district shell. The school's location comes from `school.ts`. */
function clinicWorkplace(
  door: { x: number; z: number },
  graph: Graph,
): { location: Location; object: SmartObject } {
  const node = graph.nearest(door.x, door.z);
  // One step inside the door, so the worker is not standing in the doorway.
  const position = { x: door.x, z: door.z + 1.5 };
  const object: SmartObject = {
    id: 'desk_clinic',
    type: 'desk',
    location: CLINIC_ID,
    position,
    offers: ['work'],
    useTime: 120,
    effects: { stress: 3 },
    capacity: 4,
  };
  return {
    object,
    location: {
      id: CLINIC_ID,
      name: 'Brightwater Clinic',
      type: 'clinic',
      openingHours: weekdayHours([7 * 60, 19 * 60]),
      roles: [],
      entrances: [{ id: 'front_door', x: door.x, z: door.z, nodeId: node ? node.id : '' }],
      smartObjectIds: [object.id],
    },
  };
}

/** The teacher's desk, one step inside the school door. It lives only in her own
 *  registry; the school's public objects are in `school.ts` (step 10.2). */
function schoolDesk(
  door: { x: number; z: number },
): SmartObject {
  return {
    id: 'desk_school',
    type: 'desk',
    location: SCHOOL_ID,
    position: { x: door.x, z: door.z + 1.5 },
    offers: ['work', 'study'],
    useTime: 120,
    effects: { stress: 3 },
    capacity: 4,
  };
}

/**
 * The shop till, which is Tom's work object (step 8.6). The real till offers
 * `buy` only, because it is Alex's shopping target; the shopkeeper needs a
 * `work` object behind it.
 */
function shopCounter(): SmartObject {
  return {
    id: 'counter_shop_npc',
    type: 'counter',
    location: SHOP_ID,
    position: { x: -21.6, z: 12.2 },
    offers: ['work'],
    useTime: 120,
    effects: { stress: 3 },
    capacity: 1,
  };
}

/**
 * Maggie's counter in the farm shop (step 10.1). It used to be a stall in the
 * park; now the farms are real, so she serves behind the produce stand she
 * sells from, exactly where a customer walks up to it.
 */
function marketStall(): SmartObject {
  return {
    id: 'counter_farm_shop',
    type: 'counter',
    location: FARM_SHOP_ID,
    position: { x: -11.6, z: -50.4 },
    offers: ['work'],
    useTime: 120,
    effects: { stress: 2 },
    capacity: 1,
  };
}

export class Npc {
  readonly definition: NpcDefinition;
  readonly needs: Needs;
  readonly agent: CharacterAgent;
  private readonly world: AgentWorld;
  private heading = Math.PI;

  constructor(definition: NpcDefinition, needs: Needs, agent: CharacterAgent, world: AgentWorld) {
    this.definition = definition;
    this.needs = needs;
    this.agent = agent;
    this.world = world;
  }

  get history() {
    return this.agent.history;
  }

  get position(): { x: number; z: number } {
    return this.agent.position;
  }

  /**
   * The body as the renderer needs it (step 8.2): heading and motion from the
   * walk action when one runs, else the last facing kept by this NPC.
   */
  body(): { x: number; z: number; heading: number; moving: boolean } {
    const snap = this.agent.current?.bodySnapshot;
    if (snap) return { x: snap.x, z: snap.z, heading: snap.heading, moving: snap.moving };
    const pos = this.agent.position;
    return { x: pos.x, z: pos.z, heading: this.heading, moving: false };
  }

  /** Advance this person's own day by `gameMinutes` at the clock's current time. */
  tick(gameMinutes: number, clock: ClockState): void {
    this.world.clock = clock;
    this.agent.tick(gameMinutes, this.world);
    const snap = this.agent.current?.bodySnapshot;
    if (snap && snap.moving) this.heading = snap.heading;
  }
}

/**
 * Every NPC's body, in a stable order, for the renderer (step 8.2). Reuses one
 * array so the per-tick post allocates nothing.
 */
export function npcStates(npcs: readonly Npc[], out: NpcState[]): NpcState[] {
  out.length = npcs.length;
  for (let i = 0; i < npcs.length; i += 1) {
    const npc = npcs[i]!;
    const body = npc.body();
    const action = npc.agent.current;
    out[i] = {
      id: npc.definition.id,
      name: npc.definition.name,
      x: body.x,
      z: body.z,
      heading: body.heading,
      moving: body.moving,
      ...(action ? { action: action.kind } : {}),
    };
  }
  return out;
}

/**
 * Build the Tier-2 people beside the main character (step 8.6: ~12 people).
 * Their furniture and workplace live in their own registries, so nothing here
 * changes Alex's world.
 */
export function createNpcs(world: WorldData, clock: ClockState): Npc[] {
  const buildingDoor = (buildingId: string): { x: number; z: number } => {
    const building = world.district.buildings.find((b) => b.id === buildingId);
    if (!building) throw new Error(`unknown building for an NPC home: ${buildingId}`);
    return building.footprint.door;
  };

  const locations = new LocationRegistry();
  for (const location of world.locations.all()) locations.add(location);
  locations.add(cafeLocation(world.graph, buildingDoor(CAFE_ID)));

  // NPC-only workplaces (step 8.6): the clinic has no interior of its own, so
  // it gets one "work here" desk and a location beside its shell. The school's
  // location comes in with the world (step 10.2), so only its desk is added,
  // and only to Nadia's own registry.
  const clinicDoor = buildingDoor('clinic_town');
  const { location: clinicLocation, object: clinicDeskObject } = clinicWorkplace(
    clinicDoor,
    world.graph,
  );
  locations.add(clinicLocation);
  const workplaceObjects = new Map<string, SmartObject>([[CLINIC_ID, clinicDeskObject]]);
  // The teacher's desk sits where she starts: at the school's door.
  const schoolDeskObject = schoolDesk(buildingDoor(SCHOOL_ID));

  const homeObjectsById = new Map<string, SmartObject[]>();
  for (const spec of HOMES) {
    const objects = homeObjects(spec);
    homeObjectsById.set(spec.locationId, objects);
    locations.add(homeLocation(spec, buildingDoor(spec.buildingId), objects, world.graph));
  }

  return NPC_DEFINITIONS.map((definition) => {
    const registry = new SmartObjectRegistry();
    for (const object of homeObjectsById.get(definition.homeLocationId) ?? []) {
      registry.add(object);
    }
    if (definition.workLocationId === CAFE_ID) registry.add(cafeCounter());
    if (definition.workLocationId === OFFICE_ID) {
      const desk = world.registry.get('desk_office');
      if (desk) registry.add(desk);
    }
    if (definition.workLocationId === SHOP_ID) registry.add(shopCounter());
    if (definition.workLocationId === FARM_SHOP_ID) registry.add(marketStall());
    if (definition.workLocationId === SCHOOL_ID) registry.add(schoolDeskObject);
    const workplace = definition.workLocationId
      ? workplaceObjects.get(definition.workLocationId)
      : undefined;
    if (workplace) registry.add(workplace);

    // A home door is the front entrance of the flat they live in.
    const home = locations.require(definition.homeLocationId);
    const entrance = home.entrances[0]!;
    // A rested morning, like Alex's, so nobody naps through their own day.
    const needs: Needs = { ...NEED_START, hunger: 60, social: 50 };
    const agent = new CharacterAgent(needs, { x: entrance.x, z: entrance.z }, 6);
    const view: AgentWorld = {
      registry,
      graph: world.graph,
      clock,
      locations,
      schedule: definition.schedule,
      homeLocationId: definition.homeLocationId,
    };
    return new Npc(definition, needs, agent, view);
  });
}

// Narrow casts so the data tables above stay readable; the registry validates
// the actual values at runtime either way.
type SmartObjectOffers = Parameters<SmartObjectRegistry['add']>[0]['offers'];
type SmartObjectEffects = Parameters<SmartObjectRegistry['add']>[0]['effects'];
