// Farmland (instruction.md step 10.1, world.md §2.1): four working farms north
// of town along a dirt track — farmhouses, barns, silos, fenced paddocks,
// seasonal crop fields, a tractor in each yard and a farm shop where the farmer
// sells. Data only: the client draws these boxes and fields, the sim registers
// the shop's produce stand and runs the farm animals from the same paddock
// table. No Three.js, no DOM.

import type { Graph } from './graph.ts';
import type { Season } from './clock.ts';
import { dailyHours } from './location.ts';
import type { Location } from './location.ts';
import { SmartObjectRegistry } from './smart-objects.ts';
import { WALL_HEIGHT, WALL_THICKNESS, roofBox } from './home.ts';
import type { HouseBox } from './home.ts';

const FLOOR_T = 0.1;
const FENCE_H = 1;
/** Half the width of the gap in the paddock fence at the gate. */
const GATE_HALF = 1.2;

// ---------------------------------------------------------------- crops

export type FarmCrop = 'wheat' | 'corn' | 'vegetables' | 'orchard';

/** How a crop looks: bare soil, young shoots, grown green, ready to cut. */
export type CropStage = 'bare' | 'sprouting' | 'growing' | 'harvest';

export const FARM_CROP_STAGES: readonly CropStage[] = [
  'bare',
  'sprouting',
  'growing',
  'harvest',
];

/** Each crop's stage in each season, so the north changes through the year. */
const STAGES: Record<FarmCrop, Record<Season, CropStage>> = {
  wheat: { spring: 'sprouting', summer: 'growing', autumn: 'harvest', winter: 'bare' },
  corn: { spring: 'sprouting', summer: 'growing', autumn: 'harvest', winter: 'bare' },
  vegetables: { spring: 'sprouting', summer: 'harvest', autumn: 'growing', winter: 'bare' },
  orchard: { spring: 'sprouting', summer: 'growing', autumn: 'harvest', winter: 'bare' },
};

export function cropStage(crop: FarmCrop, season: Season): CropStage {
  return STAGES[crop][season];
}

// ------------------------------------------------------------- livestock

export type FarmSpecies = 'cow' | 'sheep' | 'pig' | 'chicken';

export const FARM_SPECIES: readonly FarmSpecies[] = ['cow', 'sheep', 'pig', 'chicken'];

/** Feeding times (game hour) shared by every farm animal. */
export const FEED_HOURS: readonly number[] = [7, 16];
/** The animals hang about the trough for this many game minutes. */
export const FEED_WINDOW_MINUTES = 45;

export interface FarmField {
  id: string;
  name: string;
  crop: FarmCrop;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** One farm's fenced grazing area, its barn and its trough (world.md §2.1). */
export interface Paddock {
  farmId: string;
  species: FarmSpecies;
  count: number;
  centre: { x: number; z: number };
  radius: number;
  /** Where the animals sleep at night. */
  barn: { x: number; z: number };
  /** Where they are fed on schedule. */
  trough: { x: number; z: number };
  feedHours: readonly number[];
}

export interface Farm {
  id: string;
  fields: FarmField[];
  paddocks: Paddock[];
  boxes: HouseBox[];
  /** Farmhouse, barn and shop roofs, separate for the cutaway (step 11.2). */
  roofs: HouseBox[];
  registry: SmartObjectRegistry;
}

interface Farmstead {
  id: string;
  name: string;
  crop: FarmCrop;
  species: FarmSpecies;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  wall: number;
  roof: number;
}

// Four farms in a row north of the farm track (z = -45). The track spurs in
// map.ts end at each farm's gate x, the middle of the south edge, and the farm
// shop sits at the east end of the track.
const FARMSTEADS: readonly Farmstead[] = [
  {
    id: 'farm_north_1',
    name: 'Hollis Farm',
    crop: 'wheat',
    species: 'cow',
    minX: -32,
    maxX: -16,
    minZ: -71,
    maxZ: -47,
    wall: 0xe6dcc4,
    roof: 0x8d5b46,
  },
  {
    id: 'farm_north_2',
    name: 'Meadowbrook Farm',
    crop: 'vegetables',
    species: 'sheep',
    minX: -50,
    maxX: -34,
    minZ: -71,
    maxZ: -47,
    wall: 0xcfd8c4,
    roof: 0x5f6b72,
  },
  {
    id: 'farm_north_3',
    name: 'Orchard Farm',
    crop: 'orchard',
    species: 'pig',
    minX: -68,
    maxX: -52,
    minZ: -71,
    maxZ: -47,
    wall: 0xe6dcc4,
    roof: 0x8d5b46,
  },
  {
    id: 'farm_north_4',
    name: 'Sunrise Farm',
    crop: 'corn',
    species: 'chicken',
    minX: -84,
    maxX: -70,
    minZ: -71,
    maxZ: -47,
    wall: 0xcfd8c4,
    roof: 0x5f6b72,
  },
];

const PADDOCK_COUNT: Record<FarmSpecies, number> = {
  cow: 2,
  sheep: 4,
  pig: 2,
  chicken: 6,
};
const PADDOCK_RADIUS = 3.2;

/** The paddock of one farmstead: a disc in the middle, barn to the north side. */
function paddockFor(s: Farmstead): Paddock {
  const gateX = (s.minX + s.maxX) / 2;
  return {
    farmId: s.id,
    species: s.species,
    count: PADDOCK_COUNT[s.species],
    centre: { x: gateX, z: s.minZ + 14 },
    radius: PADDOCK_RADIUS,
    // A point just south of the barn door, inside the paddock fence line.
    barn: { x: s.maxX - 3.7, z: s.minZ + 17.6 },
    trough: { x: gateX + 2.6, z: s.minZ + 14 },
    feedHours: FEED_HOURS,
  };
}

/** Every paddock in the world, read by the animals as their habitats. */
export const FARM_PADDOCKS: readonly Paddock[] = FARMSTEADS.map(paddockFor);

// -------------------------------------------------------------- cart shop

export const FARM_SHOP_ID = 'farm_shop';
const FARM_SHOP = { minX: -14, maxX: -8, minZ: -52, maxZ: -46 };
/** The shop's shell bounds, so the solid world can route a body out its door. */
export const FARM_SHOP_FOOTPRINT = FARM_SHOP;
export const FARM_SHOP_DOOR = {
  x: (FARM_SHOP.minX + FARM_SHOP.maxX) / 2,
  z: FARM_SHOP.maxZ,
};

// ------------------------------------------------------------- box helpers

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

/** A simple solid-walled building: floor, four walls and a door slab. */
function shell(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  wall: number,
): HouseBox[] {
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const w = maxX - minX;
  const d = maxZ - minZ;
  const t = WALL_THICKNESS;
  return [
    { kind: 'floor', x: cx, z: cz, w, d, h: FLOOR_T, y: FLOOR_T / 2, colour: 0x8a6a4a },
    wallBox(cx, minZ + t / 2, w, t, wall),
    wallBox(cx, maxZ - t / 2, w, t, wall),
    wallBox(minX + t / 2, cz, t, d - 2 * t, wall),
    wallBox(maxX - t / 2, cz, t, d - 2 * t, wall),
    {
      kind: 'door',
      x: cx,
      z: maxZ - t / 2,
      w: 1.4,
      d: 0.1,
      h: 2.1,
      y: FLOOR_T + 1.05,
      colour: 0x5c3f2a,
    },
  ];
}

/** A thin fence run between two corners, laid along x then z. */
function fence(x0: number, z0: number, x1: number, z1: number): HouseBox {
  return {
    kind: 'wall',
    x: (x0 + x1) / 2,
    z: (z0 + z1) / 2,
    w: Math.max(0.12, Math.abs(x1 - x0)),
    d: Math.max(0.12, Math.abs(z1 - z0)),
    h: FENCE_H,
    y: FLOOR_T + FENCE_H / 2,
    colour: 0x8a6a4a,
  };
}

function paddockFence(s: Farmstead, gateX: number): HouseBox[] {
  const t = 0.12;
  const north = s.minZ + 10;
  const south = s.minZ + 18;
  return [
    fence(s.minX + 0.4, north, s.maxX - 0.4, north + t),
    fence(s.minX + 0.4, north, s.minX + 0.4 + t, south),
    fence(s.maxX - 0.4 - t, north, s.maxX - 0.4, south),
    fence(s.minX + 0.4, south - t, gateX - GATE_HALF, south),
    // A gap on the barn side too, so the animals have a way home at night.
    fence(gateX + GATE_HALF, south - t, s.maxX - 8, south),
  ];
}

function farmsteadBoxes(s: Farmstead): HouseBox[] {
  const gateX = (s.minX + s.maxX) / 2;
  const yardTop = s.minZ + 18.6;
  const yardBottom = s.maxZ - 0.6;
  const boxes: HouseBox[] = [
    // One grass slab under the whole farm, so fields and yards share a base.
    {
      kind: 'floor',
      x: (s.minX + s.maxX) / 2,
      z: (s.minZ + s.maxZ) / 2,
      w: s.maxX - s.minX,
      d: s.maxZ - s.minZ,
      h: FLOOR_T,
      y: FLOOR_T / 2,
      colour: 0x6f8f52,
    },
  ];

  // Farmhouse (west of the gate corridor) and barn (east of it).
  boxes.push(...shell(s.minX + 0.5, s.minX + 5.5, yardTop, yardBottom, s.wall));
  boxes.push(
    ...shell(s.maxX - 6.8, s.maxX - 0.6, yardTop, yardBottom, 0x8a4a3a),
  );
  // Their roofs, separate for the cutaway (step 11.2).
  boxes.push(
    roofBox(s.minX + 0.5, s.minX + 5.5, yardTop, yardBottom, s.roof),
    roofBox(s.maxX - 6.8, s.maxX - 0.6, yardTop, yardBottom, 0x5f6b72),
  );

  // Silo in the paddock corner, and a tractor parked at the field headland.
  boxes.push(
    {
      kind: 'wall',
      x: s.minX + 1.8,
      z: s.minZ + 11.5,
      w: 2.2,
      d: 2.2,
      h: 6.5,
      y: FLOOR_T + 3.25,
      colour: 0xb8bcc0,
    },
    {
      kind: 'wall',
      x: s.minX + 1.8,
      z: s.minZ + 11.5,
      w: 2.6,
      d: 2.6,
      h: 0.3,
      y: FLOOR_T + 6.65,
      colour: 0x7d8085,
    },
  );
  const tx = s.minX + 8.6;
  const tz = s.minZ + 8.8;
  boxes.push(
    {
      kind: 'furniture',
      x: tx,
      z: tz,
      w: 2.2,
      d: 1.2,
      h: 1,
      y: FLOOR_T + 0.5,
      colour: 0xb04a2c,
    },
    {
      kind: 'furniture',
      x: tx - 0.4,
      z: tz,
      w: 1.2,
      d: 1,
      h: 0.8,
      y: FLOOR_T + 1.4,
      colour: 0xd7c7a8,
    },
  );

  boxes.push(...paddockFence(s, gateX));

  // Trough where the animals are fed on schedule.
  boxes.push({
    kind: 'furniture',
    x: gateX + 2.6,
    z: s.minZ + 14,
    w: 1.6,
    d: 0.6,
    h: 0.5,
    y: FLOOR_T + 0.25,
    colour: 0x7b7460,
  });

  return boxes;
}

function shopBoxes(): HouseBox[] {
  const { minX, maxX, minZ, maxZ } = FARM_SHOP;
  const boxes = shell(minX, maxX, minZ, maxZ, 0xe6dcc4);
  boxes.push(roofBox(minX, maxX, minZ, maxZ, 0x8d5b46));
  // The produce stand and till the customer walks up to (positions below).
  boxes.push(
    {
      kind: 'furniture',
      x: -11.6,
      z: -49.4,
      w: 2.6,
      d: 1,
      h: 1.2,
      y: FLOOR_T + 0.6,
      colour: 0x9fb59a,
    },
    {
      kind: 'furniture',
      x: -9.4,
      z: -50.2,
      w: 1.2,
      d: 1,
      h: 1.1,
      y: FLOOR_T + 0.55,
      colour: 0x7b7460,
    },
  );
  return boxes;
}

// ------------------------------------------------------------------- world

export function createFarm(): Farm {
  const raw: HouseBox[] = [];
  const fields: FarmField[] = [];
  for (const s of FARMSTEADS) {
    raw.push(...farmsteadBoxes(s));
    fields.push({
      id: `field_${s.id}`,
      name: `${s.name} ${s.crop} field`,
      crop: s.crop,
      minX: s.minX + 0.6,
      maxX: s.maxX - 0.6,
      minZ: s.minZ + 0.6,
      maxZ: s.minZ + 9.4,
    });
  }
  raw.push(...shopBoxes());
  // Roofs sit in their own list (step 11.2), so the cutaway can hide them
  // without touching the walls or touching any sim data.
  const boxes = raw.filter((b) => b.kind !== 'roof');
  const roofs = raw.filter((b) => b.kind === 'roof');

  const registry = new SmartObjectRegistry();
  registry.add({
    id: 'stand_farm',
    type: 'produce_stand',
    location: FARM_SHOP_ID,
    position: { x: -11.6, z: -49.4 },
    offers: ['buy'],
    useTime: 10,
    effects: {},
    capacity: 2,
  });
  registry.add({
    id: 'till_farm',
    type: 'till',
    location: FARM_SHOP_ID,
    position: { x: -9.4, z: -50.2 },
    offers: ['buy'],
    useTime: 8,
    effects: {},
    capacity: 1,
  });

  return { id: 'farmland', fields, paddocks: [...FARM_PADDOCKS], boxes, roofs, registry };
}

/** The farm shop, where Maggie sells what the farms grow (step 10.1). */
export function createFarmShopLocation(graph: Graph): Location {
  const node = graph.nearest(FARM_SHOP_DOOR.x, FARM_SHOP_DOOR.z);
  return {
    id: FARM_SHOP_ID,
    name: 'Hollis Farm Shop',
    type: 'shop',
    district: 'farmland',
    openingHours: dailyHours([8 * 60, 17 * 60]),
    roles: ['farmer'],
    entrances: [
      {
        id: 'front_door',
        x: FARM_SHOP_DOOR.x,
        z: FARM_SHOP_DOOR.z,
        nodeId: node ? node.id : '',
      },
    ],
    smartObjectIds: ['stand_farm', 'till_farm'],
  };
}
