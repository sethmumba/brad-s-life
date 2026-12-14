// Residential district and town centre, first pass (instruction.md step 4.7).
// Box buildings only: the client draws them and the character walks past them.
// Nothing here is interactive yet — the new shops, the school and the clinic get
// their locations and smart objects in later steps (world.md §2.1, §9).
// Data only: no Three.js, no DOM.

import { DOOR_WIDTH, WALL_THICKNESS, WALL_HEIGHT, roofBox } from './home.ts';
import type { HomeFootprint, HouseBox } from './home.ts';

export interface DistrictBuilding {
  id: string;
  name: string;
  type: 'house' | 'apartment' | 'shop' | 'cafe' | 'school' | 'clinic';
  district: 'residential' | 'centre';
  footprint: HomeFootprint;
  boxes: HouseBox[];
  /** Roof kept separate, so the cutaway hides it (step 11.2). */
  roofs: HouseBox[];
}

export interface District {
  buildings: DistrictBuilding[];
  /** Every box of every building, flat, so one call can instance them all. */
  boxes: HouseBox[];
  /** Every building's roof, flat, for the cutaway renderer (step 11.2). */
  roofs: HouseBox[];
}

const FLOOR_T = 0.1;

type DoorSide = 'north' | 'south' | 'east' | 'west';

/** One building's layout. Colours are style choices, not random. */
interface BuildingSpec {
  id: string;
  name: string;
  type: DistrictBuilding['type'];
  district: DistrictBuilding['district'];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  door: DoorSide;
  wall: number;
  roof: number;
  /** Street-facing glass panels (houses and shops only). */
  glass?: boolean;
}

/** Shared glass colour, so every window in the town is one instanced bucket. */
export const WINDOW_COLOUR = 0x9fc6d8;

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

function boxesFor(spec: BuildingSpec): HouseBox[] {
  const { minX, maxX, minZ, maxZ, door } = spec;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const halfT = WALL_THICKNESS / 2;
  const horizontalDoor = door === 'north' || door === 'south';

  const boxes: HouseBox[] = [
    {
      kind: 'floor',
      x: cx,
      z: cz,
      w: width,
      d: depth,
      h: FLOOR_T,
      y: FLOOR_T / 2,
      colour: spec.type === 'house' ? 0x8a6a4a : 0xc9c2a8,
    },
  ];

  // The wall opposite the door runs the full span; the two side walls stop short
  // of it; the door wall is split around the gap.
  if (horizontalDoor) {
    const doorZ = door === 'north' ? minZ + halfT : maxZ - halfT;
    const solidZ = door === 'north' ? maxZ - halfT : minZ + halfT;
    boxes.push(wallBox(cx, solidZ, width, WALL_THICKNESS, spec.wall));
    boxes.push(
      wallBox(minX + halfT, cz, WALL_THICKNESS, depth - 2 * WALL_THICKNESS, spec.wall),
      wallBox(maxX - halfT, cz, WALL_THICKNESS, depth - 2 * WALL_THICKNESS, spec.wall),
    );
    const doorEdge = DOOR_WIDTH / 2;
    const leftSpan = cx - doorEdge - minX;
    const rightSpan = maxX - (cx + doorEdge);
    boxes.push(
      wallBox(minX + leftSpan / 2, doorZ, leftSpan, WALL_THICKNESS, spec.wall),
      wallBox(cx + doorEdge + rightSpan / 2, doorZ, rightSpan, WALL_THICKNESS, spec.wall),
    );
    if (spec.glass) {
      addGlass(boxes, minX + leftSpan / 2, doorZ, leftSpan, 'x', door === 'north' ? -1 : 1);
      addGlass(boxes, cx + doorEdge + rightSpan / 2, doorZ, rightSpan, 'x', door === 'north' ? -1 : 1);
    }
    boxes.push(doorPanel(cx, doorZ, DOOR_WIDTH, 0.1));
  } else {
    const doorX = door === 'west' ? minX + halfT : maxX - halfT;
    const solidX = door === 'west' ? maxX - halfT : minX + halfT;
    boxes.push(wallBox(solidX, cz, WALL_THICKNESS, depth, spec.wall));
    boxes.push(
      wallBox(cx, minZ + halfT, width - 2 * WALL_THICKNESS, WALL_THICKNESS, spec.wall),
      wallBox(cx, maxZ - halfT, width - 2 * WALL_THICKNESS, WALL_THICKNESS, spec.wall),
    );
    const doorEdge = DOOR_WIDTH / 2;
    const nearSpan = cz - doorEdge - minZ;
    const farSpan = maxZ - (cz + doorEdge);
    boxes.push(
      wallBox(doorX, minZ + nearSpan / 2, WALL_THICKNESS, nearSpan, spec.wall),
      wallBox(doorX, cz + doorEdge + farSpan / 2, WALL_THICKNESS, farSpan, spec.wall),
    );
    if (spec.glass) {
      const side = door === 'west' ? -1 : 1;
      addGlass(boxes, doorX, minZ + nearSpan / 2, nearSpan, 'z', side);
      addGlass(boxes, doorX, cz + doorEdge + farSpan / 2, farSpan, 'z', side);
    }
    boxes.push(doorPanel(doorX, cz, 0.1, DOOR_WIDTH));
  }

  // The roof is its own group (step 11.2): the shell here carries walls, floor,
  // door and windows, and the cutaway renderer hides the roof independently.
  return boxes;
}

/** A sign band over the entrance on shops, cafés and the clinic. */
function signBand(boxes: HouseBox[], spec: BuildingSpec): void {
  if (spec.type === 'house' || spec.type === 'school') return;
  const { minX, maxX, minZ, maxZ, door } = spec;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const horizontalDoor = door === 'north' || door === 'south';
  boxes.push({
    kind: 'wall',
    x: horizontalDoor ? cx : door === 'west' ? minX - 0.05 : maxX + 0.05,
    z: horizontalDoor ? (door === 'north' ? minZ - 0.05 : maxZ + 0.05) : cz,
    w: horizontalDoor ? Math.min(width * 0.6, 4) : 0.1,
    d: horizontalDoor ? 0.1 : Math.min(depth * 0.6, 4),
    h: 0.6,
    y: FLOOR_T + 2.3,
    colour: spec.roof,
  });
}

/** One window panel sitting just outside the wall span it lights. */
function addGlass(
  boxes: HouseBox[],
  x: number,
  z: number,
  span: number,
  axis: 'x' | 'z',
  outward: number,
): void {
  const w = Math.min(span - 0.6, 1.8);
  if (w <= 0.4) return;
  boxes.push({
    kind: 'furniture',
    x: axis === 'x' ? x : x + outward * 0.06,
    z: axis === 'z' ? z : z + outward * 0.06,
    w: axis === 'x' ? w : 0.08,
    d: axis === 'z' ? w : 0.08,
    h: 1,
    y: FLOOR_T + 1.55,
    colour: WINDOW_COLOUR,
  });
}

function doorPanel(x: number, z: number, w: number, d: number): HouseBox {
  return {
    kind: 'door',
    x,
    z,
    w,
    d,
    h: 2.1,
    y: FLOOR_T + 2.1 / 2,
    colour: 0x6b4a2f,
  };
}

function doorPoint(spec: BuildingSpec): { x: number; z: number } {
  const cx = (spec.minX + spec.maxX) / 2;
  const cz = (spec.minZ + spec.maxZ) / 2;
  switch (spec.door) {
    case 'north':
      return { x: cx, z: spec.minZ };
    case 'south':
      return { x: cx, z: spec.maxZ };
    case 'west':
      return { x: spec.minX, z: cz };
    default:
      return { x: spec.maxX, z: cz };
  }
}

// Street-facing doors: every building sits behind a sidewalk and faces the
// street that serves it. Positions are chosen to stay clear of the existing
// home, office, supermarket and park footprints.
const SPECS: BuildingSpec[] = [
  // Residential row north of Main Street, west of the home.
  {
    id: 'house_west_1',
    name: '8 Willow Lane',
    type: 'house',
    district: 'residential',
    minX: -71,
    maxX: -63,
    minZ: -19,
    maxZ: -11,
    door: 'south',
    wall: 0xe6dcc4,
    roof: 0x8d5b46,
    glass: true,
  },
  {
    id: 'house_west_2',
    name: '10 Willow Lane',
    type: 'house',
    district: 'residential',
    minX: -61,
    maxX: -53,
    minZ: -18,
    maxZ: -11,
    door: 'south',
    wall: 0xcfd8c4,
    roof: 0x5f6b72,
    glass: true,
  },
  {
    id: 'house_west_3',
    name: '2 Willow Lane',
    type: 'house',
    district: 'residential',
    minX: -35,
    maxX: -27,
    minZ: -19,
    maxZ: -11,
    door: 'south',
    wall: 0xe6dcc4,
    roof: 0x8d5b46,
    glass: true,
  },
  {
    id: 'house_west_4',
    name: '4 Willow Lane',
    type: 'house',
    district: 'residential',
    minX: -25,
    maxX: -17,
    minZ: -18,
    maxZ: -11,
    door: 'south',
    wall: 0xe6dcc4,
    roof: 0x5f6b72,
    glass: true,
  },
  // Terrace facing the cross street, up near the side street.
  {
    id: 'house_cross_1',
    name: '31 Cross Street',
    type: 'house',
    district: 'residential',
    minX: -19,
    maxX: -11,
    minZ: -33,
    maxZ: -25,
    door: 'east',
    wall: 0xe6dcc4,
    roof: 0x8d5b46,
    glass: true,
  },
  // Flats south of the main street, west of the supermarket (step 8.6).
  {
    id: 'apartment_block',
    name: 'Riverside Apartments',
    type: 'apartment',
    district: 'residential',
    minX: -75,
    maxX: -55,
    minZ: 11,
    maxZ: 23,
    door: 'north',
    wall: 0xcfd8c4,
    roof: 0x5f6b72,
    glass: true,
  },
  // Town centre shops on the other side of the cross street.
  {
    id: 'cafe_corner',
    name: 'Corner Café',
    type: 'cafe',
    district: 'centre',
    minX: 9,
    maxX: 17,
    minZ: -32,
    maxZ: -24,
    door: 'west',
    wall: 0xcfd8c4,
    roof: 0x8d5b46,
    glass: true,
  },
  {
    id: 'bakery_main',
    name: 'Main Street Bakery',
    type: 'shop',
    district: 'centre',
    minX: 19,
    maxX: 27,
    minZ: -32,
    maxZ: -24,
    door: 'south',
    wall: 0xe6dcc4,
    roof: 0x8d5b46,
    glass: true,
  },
  // Clinic south of Main Street, east of the park.
  {
    id: 'clinic_town',
    name: 'Brightwater Clinic',
    type: 'clinic',
    district: 'centre',
    minX: 44,
    maxX: 54,
    minZ: 10,
    maxZ: 18,
    door: 'north',
    wall: 0xcfd8c4,
    roof: 0x5f6b72,
    glass: true,
  },
  // School campus behind the side-street sidewalk, north-east of the centre.
  {
    id: 'school_primary',
    name: 'Brightwater Primary School',
    type: 'school',
    district: 'residential',
    minX: 44,
    maxX: 62,
    minZ: -30,
    maxZ: -12,
    door: 'south',
    wall: 0xe6dcc4,
    roof: 0x5f6b72,
    glass: true,
  },
];

function toBuilding(spec: BuildingSpec): DistrictBuilding {
  const boxes = boxesFor(spec);
  // Sign bands stay on the shell: they sit on the wall, not the roof.
  signBand(boxes, spec);
  return {
    id: spec.id,
    name: spec.name,
    type: spec.type,
    district: spec.district,
    footprint: {
      minX: spec.minX,
      maxX: spec.maxX,
      minZ: spec.minZ,
      maxZ: spec.maxZ,
      door: doorPoint(spec),
    },
    boxes,
    roofs: [roofBox(spec.minX, spec.maxX, spec.minZ, spec.maxZ, spec.roof, 0.5)],
  };
}

/** The first-pass town: houses in the west, shops and services in the centre. */
export function createDistrict(): District {
  const buildings = SPECS.map(toBuilding);
  const boxes: HouseBox[] = [];
  const roofs: HouseBox[] = [];
  for (const building of buildings) {
    boxes.push(...building.boxes);
    roofs.push(...building.roofs);
  }
  return { buildings, boxes, roofs };
}
