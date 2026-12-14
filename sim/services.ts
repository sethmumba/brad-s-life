// Town services (instruction.md step 10.4, world.md §2.1): the clinic, bank, gym,
// café, library, cinema, post office, police station and fire station, each a
// location with smart objects. The café and clinic shells already exist in
// `district.ts`, so only their counters and tables are added here; the other
// seven get a shell on a short access spur east of town. Data only: no Three.js,
// no DOM.

import { DOOR_WIDTH, WALL_HEIGHT, WALL_THICKNESS, roofBox } from './home.ts';
import type { HouseBox } from './home.ts';
import type { DistrictBuilding } from './district.ts';
import { WINDOW_COLOUR } from './district.ts';
import type { Graph } from './graph.ts';
import type { ActionKind } from './actions.ts';
import { ALWAYS_OPEN, dailyHours, weekdayHours } from './location.ts';
import type { Location } from './location.ts';
import { SmartObjectRegistry } from './smart-objects.ts';
import type { SmartObject } from './smart-objects.ts';

const FLOOR_T = 0.1;

/** A shopfront on the services spur: a box with one door and a sign band. */
interface ServiceSite {
  id: string;
  name: string;
  type: string;
  district: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Side the door faces; the spur walks along z = 10. */
  door: 'north' | 'south';
  wall: number;
  roof: number;
  roles: readonly string[];
  hours: Location['openingHours'];
}

/**
 * The new shells east of town, in a row either side of the spur at z = 10.
 * North row sits at z 0–8 with its doors facing the spur; south row at z 12+
 * faces back north. All of it is east of the main road, which ends at x = 80.
 */
const SITES: readonly ServiceSite[] = [
  {
    id: 'bank_town',
    name: 'Brightwater Bank',
    type: 'bank',
    district: 'centre',
    minX: 81,
    maxX: 89,
    minZ: 0,
    maxZ: 8,
    door: 'south',
    wall: 0xd9d2b8,
    roof: 0x5f6b72,
    roles: ['banker'],
    hours: weekdayHours([9 * 60, 20 * 60]),
  },
  {
    id: 'police_station',
    name: 'Brightwater Police Station',
    type: 'police',
    district: 'centre',
    minX: 90,
    maxX: 98,
    minZ: 0,
    maxZ: 8,
    door: 'south',
    wall: 0xcfd8dc,
    roof: 0x2f4a6b,
    roles: ['police'],
    hours: ALWAYS_OPEN,
  },
  {
    id: 'fire_station',
    name: 'Brightwater Fire Station',
    type: 'fire',
    district: 'centre',
    minX: 99,
    maxX: 107,
    minZ: 0,
    maxZ: 8,
    door: 'south',
    wall: 0xd8c4c4,
    roof: 0x8a3a3a,
    roles: ['firefighter'],
    hours: ALWAYS_OPEN,
  },
  {
    id: 'library_town',
    name: 'Brightwater Library',
    type: 'library',
    district: 'centre',
    minX: 108,
    maxX: 116,
    minZ: 0,
    maxZ: 8,
    door: 'south',
    wall: 0xe6dcc4,
    roof: 0x7b5a3a,
    roles: ['librarian'],
    hours: weekdayHours([9 * 60, 18 * 60]),
  },
  {
    id: 'post_office',
    name: 'Brightwater Post Office',
    type: 'post_office',
    district: 'centre',
    minX: 81,
    maxX: 89,
    minZ: 12,
    maxZ: 20,
    door: 'north',
    wall: 0xc9c2a8,
    roof: 0x3a6b4a,
    roles: ['postal_worker'],
    hours: weekdayHours([9 * 60, 20 * 60]),
  },
  {
    id: 'gym_town',
    name: 'Brightwater Gym',
    type: 'gym',
    district: 'centre',
    minX: 90,
    maxX: 98,
    minZ: 12,
    maxZ: 20,
    door: 'north',
    wall: 0xcdd6dd,
    roof: 0x4a4f57,
    roles: ['trainer'],
    hours: dailyHours([6 * 60, 22 * 60]),
  },
  {
    id: 'cinema_town',
    name: 'Brightwater Cinema',
    type: 'cinema',
    district: 'centre',
    minX: 99,
    maxX: 116,
    minZ: 12,
    maxZ: 24,
    door: 'north',
    wall: 0x6b5a72,
    roof: 0x2f2a3a,
    roles: ['usher'],
    hours: dailyHours([12 * 60, 23 * 60]),
  },
];

/** Shell boxes for one site: floor, walls with a door gap, roof and sign band. */
function shellBoxes(site: ServiceSite): HouseBox[] {
  const { minX, maxX, minZ, maxZ, door } = site;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const t = WALL_THICKNESS;
  const wall = (x: number, z: number, ww: number, dd: number): HouseBox => ({
    kind: 'wall',
    x,
    z,
    w: ww,
    d: dd,
    h: WALL_HEIGHT,
    y: FLOOR_T + WALL_HEIGHT / 2,
    colour: site.wall,
  });
  const doorZ = door === 'south' ? maxZ - t / 2 : minZ + t / 2;
  const solidZ = door === 'south' ? minZ + t / 2 : maxZ - t / 2;
  const left = cx - DOOR_WIDTH / 2 - minX;
  const right = maxX - (cx + DOOR_WIDTH / 2);

  return [
    { kind: 'floor', x: cx, z: cz, w, d, h: FLOOR_T, y: FLOOR_T / 2, colour: 0xc9c2a8 },
    wall(cx, solidZ, w, t),
    wall(minX + t / 2, cz, t, d - 2 * t),
    wall(maxX - t / 2, cz, t, d - 2 * t),
    wall(minX + left / 2, doorZ, left, t),
    wall(cx + DOOR_WIDTH / 2 + right / 2, doorZ, right, t),
    {
      kind: 'door',
      x: cx,
      z: doorZ,
      w: DOOR_WIDTH,
      d: 0.1,
      h: 2.1,
      y: FLOOR_T + 1.05,
      colour: 0x5170b0,
    },
    {
      kind: 'wall',
      x: cx,
      z: door === 'south' ? maxZ + 0.05 : minZ - 0.05,
      w: Math.min(w * 0.6, 4),
      d: 0.1,
      h: 0.6,
      y: FLOOR_T + 2.3,
      colour: site.roof,
    },
    // One street-facing window either side of the door, so the precinct lights
    // at night like the rest of the town (night.ts reads the window colour).
    ...windowBoxes(site, doorZ),
  ];
}

/** Two panes on the door side, at the shared window colour. */
function windowBoxes(site: ServiceSite, doorZ: number): HouseBox[] {
  const { minX, maxX, door } = site;
  const cx = (minX + maxX) / 2;
  const away = door === 'south' ? -0.06 : 0.06;
  const half = Math.min((maxX - minX) / 2 - DOOR_WIDTH / 2 - 0.6, 2.6);
  if (half <= 0.5) return [];
  return [-1, 1].map((side) => ({
    kind: 'furniture' as const,
    x: cx + side * (DOOR_WIDTH / 2 + half / 2 + 0.3),
    z: doorZ + away,
    w: half,
    d: 0.08,
    h: 1.1,
    y: FLOOR_T + 1.6,
    colour: WINDOW_COLOUR,
  }));
}

/** One object to register, placed from its site's centre. */
interface ServiceObject {
  id: string;
  type: string;
  /** Offset from the site centre, so the table above stays readable. */
  dx: number;
  dz: number;
  offers: readonly string[];
  useTime: number;
  effects: Record<string, number>;
  capacity: number;
  reach?: number;
}

/** What each service offers. The café and clinic sit in the district shells. */
const SERVICE_OBJECTS: Record<string, readonly ServiceObject[]> = {
  bank_town: [
    { id: 'counter_bank', type: 'bank_counter', dx: -1.5, dz: 0, offers: ['pay_bills'], useTime: 10, effects: { stress: -6 }, capacity: 2, reach: 2 },
  ],
  police_station: [
    { id: 'desk_police', type: 'front_desk', dx: 0, dz: -0.5, offers: ['wait', 'social'], useTime: 20, effects: { stress: -2, social: 5 }, capacity: 2, reach: 2 },
  ],
  fire_station: [
    { id: 'desk_fire', type: 'front_desk', dx: 0, dz: -0.5, offers: ['wait', 'social'], useTime: 20, effects: { stress: -2, social: 5 }, capacity: 2, reach: 2 },
  ],
  library_town: [
    { id: 'table_library', type: 'reading_table', dx: 0, dz: 0, offers: ['study'], useTime: 45, effects: { fun: 10, stress: -6, social: 4 }, capacity: 4, reach: 2 },
  ],
  post_office: [
    { id: 'counter_post', type: 'post_counter', dx: 0, dz: 0, offers: ['pay_bills'], useTime: 10, effects: { stress: -4 }, capacity: 2, reach: 2 },
  ],
  gym_town: [
    { id: 'bench_gym', type: 'gym_equipment', dx: -1.5, dz: 0, offers: ['exercise'], useTime: 45, effects: { fun: 16, health: 5, hygiene: -8, energy: -5 }, capacity: 2, reach: 2 },
  ],
  cinema_town: [
    { id: 'seat_cinema', type: 'cinema_seat', dx: 0, dz: 1, offers: ['relax'], useTime: 90, effects: { fun: 26, social: 8, stress: -10 }, capacity: 6, reach: 2 },
  ],
  // The café and clinic shells belong to the district; these objects go inside.
  cafe_corner: [
    { id: 'table_cafe', type: 'cafe_table', dx: 4, dz: 4, offers: ['eat', 'drink', 'social'], useTime: 30, effects: { hunger: 38, fun: 8, social: 10 }, capacity: 2, reach: 2 },
  ],
  clinic_town: [
    { id: 'desk_clinic_heal', type: 'clinic_desk', dx: 0, dz: 2, offers: ['heal'], useTime: 30, effects: { health: 22, stress: -12 }, capacity: 2, reach: 2 },
  ],
};

export interface ServiceTrip {
  locationId: string;
  kind: ActionKind;
  /** 0 = Monday. One trip per service per week keeps the town used. */
  weekday: number;
  fromHour: number;
  toHour: number;
  bonus: number;
}

/**
 * The character's week of errands: one service a day, each in the hours that
 * place is natural. A bonus only applies inside its window and on its weekday,
 * so the week reads as a routine rather than a random walk. Every window sits
 * inside the place's opening hours.
 */
export const SERVICE_TRIPS: readonly ServiceTrip[] = [
  { locationId: 'bank_town', kind: 'pay_bills', weekday: 0, fromHour: 17, toHour: 20, bonus: 1.4 },
  { locationId: 'clinic_town', kind: 'heal', weekday: 1, fromHour: 17, toHour: 19, bonus: 1.1 },
  { locationId: 'gym_town', kind: 'exercise', weekday: 2, fromHour: 17, toHour: 20, bonus: 1.2 },
  { locationId: 'library_town', kind: 'study', weekday: 3, fromHour: 17, toHour: 19, bonus: 1.2 },
  { locationId: 'post_office', kind: 'pay_bills', weekday: 4, fromHour: 17, toHour: 20, bonus: 1.4 },
  { locationId: 'cinema_town', kind: 'relax', weekday: 5, fromHour: 18, toHour: 22, bonus: 1.3 },
  { locationId: 'cafe_corner', kind: 'eat', weekday: 6, fromHour: 8, toHour: 11, bonus: 1.3 },
];

/**
 * Bonus for a service errand at this moment. 0 outside its weekday and window.
 * `billsDue` is false once the day's bill trip is done, or when nothing is
 * owed, so a bank visit is never made for nothing.
 */
export function serviceTripBonus(
  clock: { weekday: number; hour: number },
  kind: ActionKind,
  locationId: string | undefined,
  billsDue: boolean,
): number {
  if (!locationId) return 0;
  for (const trip of SERVICE_TRIPS) {
    if (trip.locationId !== locationId || trip.kind !== kind) continue;
    if (clock.weekday !== trip.weekday) continue;
    if (clock.hour < trip.fromHour || clock.hour >= trip.toHour) continue;
    // The bank is meaningless with nothing owed.
    if (kind === 'pay_bills' && !billsDue) return 0;
    return trip.bonus;
  }
  return 0;
}

export interface Services {
  boxes: HouseBox[];
  registry: SmartObjectRegistry;
  locations: Location[];
  /** One entry per new shell, so night windows light the services too. */
  buildings: DistrictBuilding[];
  /** Every service roof, separate for the cutaway (step 11.2). */
  roofs: HouseBox[];
}

/** Build the services precinct and register its smart objects. */
export function createServices(graph: Graph): Services {
  const registry = new SmartObjectRegistry();
  const locations: Location[] = [];
  const boxes: HouseBox[] = [];
  const roofs: HouseBox[] = [];
  const buildings: DistrictBuilding[] = [];

  for (const site of SITES) {
    const shell = shellBoxes(site);
    const roofsHere = [roofBox(site.minX, site.maxX, site.minZ, site.maxZ, site.roof)];
    boxes.push(...shell);
    roofs.push(...roofsHere);
    buildings.push({
      id: site.id,
      name: site.name,
      type: site.type as DistrictBuilding['type'],
      district: site.district as DistrictBuilding['district'],
      footprint: {
        minX: site.minX,
        maxX: site.maxX,
        minZ: site.minZ,
        maxZ: site.maxZ,
        door: {
          x: (site.minX + site.maxX) / 2,
          z: site.door === 'south' ? site.maxZ : site.minZ,
        },
      },
      boxes: shell,
      roofs: roofsHere,
    });
    // Furniture boxes, so the rooms read from the street.
    for (const object of SERVICE_OBJECTS[site.id] ?? []) {
      const cx = (site.minX + site.maxX) / 2;
      const cz = (site.minZ + site.maxZ) / 2;
      boxes.push({
        kind: 'furniture',
        x: cx + object.dx,
        z: cz + object.dz,
        w: 1.6,
        d: 0.8,
        h: 1,
        y: FLOOR_T + 0.5,
        colour: site.roof,
        objectId: object.id,
      });
    }
    locations.push(locationFor(site, graph));
    for (const object of SERVICE_OBJECTS[site.id] ?? []) {
      registry.add(
        smartObject(object, site.id, (site.minX + site.maxX) / 2, (site.minZ + site.maxZ) / 2),
      );
    }
  }

  // The café and the clinic already have shells in the district; add their
  // objects and give them locations so the brain can plan a visit.
  addExisting(registry, locations, graph, 'cafe_corner', {
    name: 'Corner Café',
    type: 'cafe',
    door: { x: 9, z: -28 },
    cx: 13,
    cz: -28,
    hours: dailyHours([7 * 60, 22 * 60]),
    roles: ['cook'],
  });
  addExisting(registry, locations, graph, 'clinic_town', {
    name: 'Brightwater Clinic',
    type: 'clinic',
    door: { x: 49, z: 10 },
    cx: 49,
    cz: 12,
    hours: weekdayHours([8 * 60, 18 * 60]),
    roles: ['doctor', 'nurse'],
  });

  return { boxes, registry, locations, buildings, roofs };
}

interface ExistingSite {
  name: string;
  type: string;
  door: { x: number; z: number };
  cx: number;
  cz: number;
  hours: Location['openingHours'];
  roles: readonly string[];
}

function addExisting(
  registry: SmartObjectRegistry,
  locations: Location[],
  graph: Graph,
  id: string,
  spec: ExistingSite,
): void {
  const objects = SERVICE_OBJECTS[id] ?? [];
  for (const object of objects) registry.add(smartObject(object, id, spec.cx, spec.cz));
  const node = graph.nearest(spec.door.x, spec.door.z);
  locations.push({
    id,
    name: spec.name,
    type: spec.type,
    district: 'centre',
    openingHours: spec.hours,
    roles: [...spec.roles],
    entrances: [
      { id: 'front_door', x: spec.door.x, z: spec.door.z, nodeId: node ? node.id : '' },
    ],
    smartObjectIds: objects.map((object) => object.id),
  });
}

function smartObject(
  object: ServiceObject,
  locationId: string,
  cx: number,
  cz: number,
): SmartObject {
  return {
    id: object.id,
    type: object.type,
    location: locationId,
    position: { x: cx + object.dx, z: cz + object.dz },
    offers: object.offers as SmartObject['offers'],
    useTime: object.useTime,
    effects: object.effects as SmartObject['effects'],
    capacity: object.capacity,
    ...(object.reach === undefined ? {} : { reach: object.reach }),
  };
}

function locationFor(site: ServiceSite, graph: Graph): Location {
  const cx = (site.minX + site.maxX) / 2;
  const door = { x: cx, z: site.door === 'south' ? site.maxZ : site.minZ };
  const node = graph.nearest(door.x, door.z);
  return {
    id: site.id,
    name: site.name,
    type: site.type,
    district: site.district,
    openingHours: site.hours,
    roles: [...site.roles],
    entrances: [{ id: 'front_door', x: door.x, z: door.z, nodeId: node ? node.id : '' }],
    smartObjectIds: (SERVICE_OBJECTS[site.id] ?? []).map((object) => object.id),
  };
}
