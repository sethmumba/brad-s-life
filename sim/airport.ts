// Brightwater Regional Airport (instruction.md step 10.3, world.md §2.1): one
// runway south-east of town, a terminal with its check-in, gate and café, a
// control tower, a hangar, a car park and a taxi rank. Planes run a fixed
// timetable: because a plane's place is a pure function of the clock, there is
// no state to save and a replayed day shows the same arrivals. Data only: no
// Three.js, no DOM.

import type { Graph } from './graph.ts';
import type { HouseBox } from './home.ts';
import { WALL_HEIGHT, WALL_THICKNESS } from './home.ts';
import { dailyHours } from './location.ts';
import type { Location } from './location.ts';
import { SmartObjectRegistry } from './smart-objects.ts';

export const AIRPORT_ID = 'airport_terminal';
const FLOOR_T = 0.1;

/** The terminal shell, west door onto the forecourt. */
export const AIRPORT_TERMINAL = { minX: 40, maxX: 60, minZ: 44, maxZ: 54 } as const;
/** The front door, where the walk from town ends. */
export const AIRPORT_DOOR = { x: AIRPORT_TERMINAL.minX, z: 49 } as const;
/** The runway, west to east along the south edge of the airport. */
const RUNWAY = { x0: 30, x1: 118, z: 68, width: 12 } as const;
/** Where an aircraft waits between arrival and departure. */
const STAND_X = 50;
/** The taxi rank in the forecourt, east of the car park. */
const TAXI_RANK = { x: 35.5, z: 42 } as const;

export const AIRPORT_DOOR_ID = 'front_door';

// --------------------------------------------------------------- timetable

/** Which days a flight runs. A regional field keeps a thin Sunday service. */
export type FlightDays = 'daily' | 'sunday';

export interface Flight {
  id: string;
  days: FlightDays;
  /** Minutes after midnight the aircraft touches down. */
  arriveMinute: number;
  /** Minutes after midnight it leaves the stand. */
  departMinute: number;
}

/** A few flights a day, spread across the morning, midday and evening. */
export const FLIGHTS: readonly Flight[] = [
  { id: 'bw101', days: 'daily', arriveMinute: 7 * 60 + 30, departMinute: 8 * 60 + 5 },
  { id: 'bw204', days: 'daily', arriveMinute: 12 * 60 + 15, departMinute: 12 * 60 + 55 },
  { id: 'bw318', days: 'daily', arriveMinute: 17 * 60 + 40, departMinute: 18 * 60 + 20 },
  { id: 'bw450', days: 'sunday', arriveMinute: 10 * 60, departMinute: 10 * 60 + 40 },
];

/** Today's flights, in timetable order. */
export function flightsOn(weekday: number): Flight[] {
  return FLIGHTS.filter(
    (flight) => flight.days === 'daily' || (flight.days === 'sunday' && weekday === 6),
  );
}

export type PlanePhase = 'landing' | 'parked' | 'takeoff';

/** One aircraft on the ground, as the renderer and the HUD need it. */
export interface AirportPlaneState {
  /** The flight id doubles as the aircraft's id for this visit. */
  id: string;
  phase: PlanePhase;
  x: number;
  z: number;
  heading: number;
}

/** Game minutes from touchdown to the stand, and from the stand to the sky. */
export const PLANE_LAND_MINUTES = 3;
export const PLANE_TAKEOFF_MINUTES = 3;

/**
 * The aircraft on the ground right now. Empty when nothing is due: a plane
 * pops into being on the western threshold and is gone once it has rolled out,
 * which is what a distant field looks like from town anyway.
 */
export function airportPlanesAt(
  hour: number,
  minute: number,
  weekday: number,
): AirportPlaneState[] {
  const now = hour * 60 + minute;
  const planes: AirportPlaneState[] = [];
  for (const flight of flightsOn(weekday)) {
    const landEnd = flight.arriveMinute + PLANE_LAND_MINUTES;
    const takeEnd = flight.departMinute + PLANE_TAKEOFF_MINUTES;
    let x: number;
    let phase: PlanePhase;
    if (now >= flight.arriveMinute && now < landEnd) {
      const p = (now - flight.arriveMinute) / PLANE_LAND_MINUTES;
      x = RUNWAY.x0 + (STAND_X - RUNWAY.x0) * p;
      phase = 'landing';
    } else if (now >= landEnd && now < flight.departMinute) {
      x = STAND_X;
      phase = 'parked';
    } else if (now >= flight.departMinute && now < takeEnd) {
      const p = (now - flight.departMinute) / PLANE_TAKEOFF_MINUTES;
      x = STAND_X + (RUNWAY.x1 - STAND_X) * p;
      phase = 'takeoff';
    } else {
      continue;
    }
    planes.push({ id: flight.id, phase, x, z: RUNWAY.z, heading: Math.PI / 2 });
  }
  return planes;
}

/** Passengers and staff in the terminal at this hour, for the crowd. */
export const AIRPORT_PASSENGERS = 14;
export const AIRPORT_IDLE_PEOPLE = 3;

/**
 * True while a flight is due in or out around this hour. Hour granularity on
 * purpose: crowds are counted per hour so bodies do not pop in and out every
 * game minute (see `sim/crowd.ts`).
 */
export function airportBusyHour(hour: number, weekday: number): boolean {
  return flightsOn(weekday).some((flight) => {
    const from = Math.floor(flight.arriveMinute / 60) - 1;
    const to = Math.floor(flight.departMinute / 60);
    return hour >= from && hour <= to;
  });
}

// ------------------------------------------------------------------ boxes

function wallBox(x: number, z: number, w: number, d: number, colour: number): HouseBox {
  return {
    kind: 'wall',
    x,
    z,
    w,
    d,
    h: WALL_HEIGHT,
    y: FLOOR_T + WALL_HEIGHT / 2,
    colour,
  };
}

function flat(x: number, z: number, w: number, d: number, colour: number, h = FLOOR_T): HouseBox {
  return { kind: 'floor', x, z, w, d, h, y: h / 2, colour };
}

/** The terminal: floor, walls with a west door, a roof and a sign band. */
function terminalBoxes(): HouseBox[] {
  const { minX, maxX, minZ, maxZ } = AIRPORT_TERMINAL;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const t = WALL_THICKNESS;
  const doorZ = AIRPORT_DOOR.z;
  const doorHalf = 1.2;
  const nearSpan = doorZ - doorHalf - minZ;
  const farSpan = maxZ - (doorZ + doorHalf);

  return [
    flat(cx, cz, w, d, 0xc9c2a8),
    wallBox(cx, minZ + t / 2, w, t, 0xe6dcc4),
    wallBox(cx, maxZ - t / 2, w, t, 0xe6dcc4),
    wallBox(maxX - t / 2, cz, t, d - 2 * t, 0xe6dcc4),
    wallBox(minX + t / 2, minZ + nearSpan / 2, t, nearSpan, 0xe6dcc4),
    wallBox(minX + t / 2, doorZ + doorHalf + farSpan / 2, t, farSpan, 0xe6dcc4),
    { kind: 'door', x: minX + t / 2, z: doorZ, w: 0.1, d: 2.4, h: 2.1, y: FLOOR_T + 1.05, colour: 0x5170b0 },
    { kind: 'roof', x: cx, z: cz, w: w + 0.8, d: d + 0.8, h: 0.4, y: FLOOR_T + WALL_HEIGHT + 0.2, colour: 0x5f6b72 },
    // Windows down the runway side, so the terminal reads from the airfield.
    { kind: 'furniture', x: cx, z: maxZ + 0.06, w: w * 0.7, d: 0.08, h: 1.1, y: FLOOR_T + 1.7, colour: 0x9fc6d8 },
    // Sign band over the entrance.
    { kind: 'wall', x: minX - 0.05, z: cz, w: 0.1, d: 4, h: 0.6, y: FLOOR_T + 2.3, colour: 0x5170b0 },
  ];
}

/** Paving, runway markings, apron, tower, hangar, car park and taxi rank. */
function groundBoxes(): HouseBox[] {
  const boxes: HouseBox[] = [
    // Runway and its apron.
    flat((RUNWAY.x0 + RUNWAY.x1) / 2, RUNWAY.z, RUNWAY.x1 - RUNWAY.x0, RUNWAY.width, 0x3a3f47),
    flat(55, 58, 22, 6, 0xa9b0b8),
    // Car park, taxi rank, forecourt. All north of the access road (z ≈ 49),
    // so the pavement from town stays clear.
    flat(20, 42, 24, 9, 0x5f6b72),
    flat(TAXI_RANK.x, TAXI_RANK.z, 7, 4, 0xa9b0b8),
    flat(37, 46, 6, 5, 0xa9b0b8),
  ];

  // Runway centre line, dashed, and a threshold bar at each end.
  for (let i = 0; i < 9; i += 1) {
    boxes.push(flat(RUNWAY.x0 + 6 + i * 9, RUNWAY.z, 5, 0.5, 0xe6dcc4, 0.04));
  }
  boxes.push(flat(RUNWAY.x0 + 0.6, RUNWAY.z, 1.2, RUNWAY.width - 2, 0xe6dcc4, 0.04));
  boxes.push(flat(RUNWAY.x1 - 0.6, RUNWAY.z, 1.2, RUNWAY.width - 2, 0xe6dcc4, 0.04));

  // Car-park bays.
  for (let i = 0; i < 4; i += 1) {
    boxes.push(flat(11 + i * 5, 42, 0.15, 7, 0xe6dcc4, 0.03));
  }

  // Control tower: a tall shaft with a glazed cab on top.
  boxes.push(wallBox(69, 47, 6, 6, 0xcfd8c4));
  boxes.push({
    kind: 'furniture',
    x: 69,
    z: 47,
    w: 7,
    d: 7,
    h: 3,
    y: FLOOR_T + WALL_HEIGHT + 1.5,
    colour: 0x9fc6d8,
  });
  boxes.push({
    kind: 'roof',
    x: 69,
    z: 47,
    w: 7.6,
    d: 7.6,
    h: 0.3,
    y: FLOOR_T + WALL_HEIGHT + 3.15,
    colour: 0x5f6b72,
  });

  // Hangar west of the runway, with its door facing the apron.
  boxes.push(...hangarBoxes());

  // Two taxis waiting at the rank.
  for (const x of [TAXI_RANK.x - 1.6, TAXI_RANK.x + 1.6]) {
    boxes.push({
      kind: 'furniture',
      x,
      z: TAXI_RANK.z,
      w: 1.8,
      d: 4,
      h: 1.4,
      y: FLOOR_T + 0.7,
      colour: 0xd9b44a,
    });
  }

  return boxes;
}

function hangarBoxes(): HouseBox[] {
  const minX = 12;
  const maxX = 26;
  const minZ = 58;
  const maxZ = 70;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const t = WALL_THICKNESS;
  return [
    flat(cx, cz, w, d, 0x7b7460),
    wallBox(cx, minZ + t / 2, w, t, 0x5f6b72),
    wallBox(minX + t / 2, cz, t, d - 2 * t, 0x5f6b72),
    wallBox(maxX - t / 2, cz, t, d - 2 * t, 0x5f6b72),
    // The open front, a darker slab instead of a door.
    { kind: 'door', x: cx, z: maxZ - t / 2, w: w * 0.7, d: 0.1, h: 3.4, y: FLOOR_T + 1.7, colour: 0x3a3f47 },
    { kind: 'roof', x: cx, z: cz, w: w + 0.6, d: d + 0.6, h: 0.4, y: FLOOR_T + 3.6, colour: 0x5f6b72 },
  ];
}

/** The hangar cafe/check-in furniture, drawn so the interior reads as a room. */
function furnitureBoxes(): HouseBox[] {
  return [
    // Check-in counter just inside the door.
    { kind: 'furniture', x: 44, z: 49, w: 0.8, d: 5, h: 1.1, y: FLOOR_T + 0.55, colour: 0x7b7460 },
    // Gate desk at the far end, facing the runway windows.
    { kind: 'furniture', x: 56, z: 50, w: 1, d: 2.4, h: 1.05, y: FLOOR_T + 0.525, colour: 0x7b7460 },
    // Café tables.
    { kind: 'furniture', x: 52, z: 47, w: 1.2, d: 1.2, h: 0.75, y: FLOOR_T + 0.375, colour: 0x8a6a4a },
    { kind: 'furniture', x: 55, z: 47, w: 1.2, d: 1.2, h: 0.75, y: FLOOR_T + 0.375, colour: 0x8a6a4a },
  ];
}

// ------------------------------------------------------------------ world

export interface Airport {
  location: Location;
  registry: SmartObjectRegistry;
  boxes: HouseBox[];
  /** Terminal and hangar roofs, separate for the cutaway (step 11.2). */
  roofs: HouseBox[];
}

/**
 * The airport's smart objects and location. `fly` is the occasional trip: the
 * check-in desk and the gate both offer it, so the utility AI can send Alex out
 * here on a Saturday and the walk in lands on a real object.
 */
export function createAirport(graph: Graph): Airport {
  const node = graph.nearest(AIRPORT_DOOR.x, AIRPORT_DOOR.z);

  const registry = new SmartObjectRegistry();
  registry.add({
    id: 'checkin_airport',
    type: 'check_in',
    location: AIRPORT_ID,
    position: { x: 44, z: 49 },
    offers: ['fly', 'wait'],
    useTime: 25,
    effects: { stress: -6 },
    capacity: 4,
    reach: 2,
  });
  registry.add({
    id: 'gate_airport',
    type: 'gate',
    location: AIRPORT_ID,
    position: { x: 56, z: 50 },
    offers: ['fly', 'wait'],
    useTime: 60,
    effects: { fun: 22, stress: -12 },
    capacity: 8,
    reach: 2,
  });
  registry.add({
    id: 'cafe_airport',
    type: 'cafe_table',
    location: AIRPORT_ID,
    position: { x: 52, z: 47 },
    offers: ['eat', 'drink', 'social'],
    useTime: 30,
    effects: { hunger: 35, fun: 8, social: 10 },
    capacity: 2,
  });
  registry.add({
    id: 'taxi_rank_airport',
    type: 'taxi_rank',
    location: AIRPORT_ID,
    position: { ...TAXI_RANK },
    offers: ['wait', 'travel'],
    useTime: 10,
    effects: { stress: -2 },
    capacity: 4,
    reach: 3,
  });

  const boxes = [...groundBoxes(), ...terminalBoxes(), ...furnitureBoxes()];
  // Roofs split out (step 11.2): the terminal slab and tower cap ride in their
  // own list so the cutaway can hide them without touching the walls.
  const roofs = boxes.filter((b) => b.kind === 'roof');
  const shell = boxes.filter((b) => b.kind !== 'roof');

  return {
    boxes: shell,
    roofs,
    registry,
    location: {
      id: AIRPORT_ID,
      name: 'Brightwater Regional Airport',
      type: 'airport',
      district: 'airport',
      // Flights run 07:30–18:20; the building is staffed a little either side.
      openingHours: dailyHours([6 * 60, 22 * 60]),
      roles: ['ground_crew'],
      entrances: [
        {
          id: AIRPORT_DOOR_ID,
          x: AIRPORT_DOOR.x,
          z: AIRPORT_DOOR.z,
          nodeId: node ? node.id : '',
        },
      ],
      smartObjectIds: registry.all().map((object) => object.id),
    },
  };
}
