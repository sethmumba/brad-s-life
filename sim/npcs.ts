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
import { ALWAYS_OPEN, LocationRegistry, dailyHours } from './location.ts';
import type { Location } from './location.ts';
import { NEED_START } from './needs.ts';
import type { Needs } from './needs.ts';
import { OFFICE_ID } from './office.ts';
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

const HOMES: readonly NpcHomeSpec[] = [
  { locationId: 'home_mother', name: "Diane's house", buildingId: 'house_west_1', cx: -67, cz: -15 },
  { locationId: 'home_friend', name: "Sam's flat", buildingId: 'house_cross_1', cx: -15, cz: -29 },
  { locationId: 'home_boss', name: "Grace's house", buildingId: 'house_west_4', cx: -21, cz: -14.5 },
];

const NIGHT: Schedule['blocks'][number] = {
  startHour: 23,
  endHour: 31,
  label: 'night',
  prefer: ['sleep'],
  bonus: 0.6,
};

export const NPC_DEFINITIONS: readonly NpcDefinition[] = [
  {
    id: 'npc_mother',
    name: 'Diane Morgan',
    age: 61,
    job: 'retired teacher, lives across town',
    personality: 'warm, fusses over Alex, keeps a tidy house',
    homeLocationId: 'home_mother',
    schedule: {
      blocks: [
        { ...NIGHT, startHour: 22, endHour: 30 },
        { startHour: 7, endHour: 10, label: 'wake', prefer: ['shower', 'eat'], bonus: 0.3 },
        { startHour: 12, endHour: 14, label: 'lunch', prefer: ['eat'], bonus: 0.2 },
        { startHour: 15, endHour: 22, label: 'evening', prefer: ['relax'], bonus: 0.3 },
      ],
    },
  },
  {
    id: 'npc_friend',
    name: 'Sam Okafor',
    age: 28,
    job: 'cook at Corner Café, Mon–Fri 08:00–16:00',
    personality: 'easygoing, quick with a joke, always tired after the lunch rush',
    homeLocationId: 'home_friend',
    workLocationId: CAFE_ID,
    schedule: {
      blocks: [
        { ...NIGHT },
        { startHour: 7, endHour: 9, label: 'breakfast', prefer: ['eat'], bonus: 0.3 },
        { startHour: 8, endHour: 16, label: 'work', prefer: ['work'], bonus: 0.5 },
        { startHour: 12, endHour: 13, label: 'lunch', prefer: ['eat'], bonus: 0.2 },
        { startHour: 16, endHour: 23, label: 'evening', prefer: ['relax'], bonus: 0.3 },
      ],
    },
  },
  {
    id: 'npc_boss',
    name: 'Grace Whitfield',
    age: 46,
    job: 'office manager at Brightwater Logistics, Mon–Fri 09:00–17:00',
    personality: 'brisk but fair, expects people to be on time',
    homeLocationId: 'home_boss',
    workLocationId: OFFICE_ID,
    schedule: {
      blocks: [
        { ...NIGHT },
        { startHour: 7, endHour: 9, label: 'wake', prefer: ['shower', 'eat'], bonus: 0.3 },
        { startHour: 9, endHour: 17, label: 'work', prefer: ['work'], bonus: 0.5 },
        { startHour: 12, endHour: 13, label: 'lunch', prefer: ['eat'], bonus: 0.2 },
        { startHour: 17, endHour: 23, label: 'evening', prefer: ['relax', 'eat'], bonus: 0.3 },
      ],
    },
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
 * Build the three Tier-2 people beside the main character. Their furniture and
 * workplace live in their own registries, so nothing here changes Alex's world.
 */
export function createNpcs(world: WorldData, clock: ClockState): Npc[] {
  const door = (buildingId: string): { x: number; z: number } => {
    const building = world.district.buildings.find((b) => b.id === buildingId);
    if (!building) throw new Error(`unknown building for an NPC home: ${buildingId}`);
    return building.footprint.door;
  };

  const locations = new LocationRegistry();
  for (const location of world.locations.all()) locations.add(location);
  locations.add(cafeLocation(world.graph, door(CAFE_ID)));

  const homeObjectsById = new Map<string, SmartObject[]>();
  for (const spec of HOMES) {
    const objects = homeObjects(spec);
    homeObjectsById.set(spec.locationId, objects);
    locations.add(homeLocation(spec, door(spec.buildingId), objects, world.graph));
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
