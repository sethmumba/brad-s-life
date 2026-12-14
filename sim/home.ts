// The main character's rented house: low-poly box furniture laid out in data, so
// the client renders it and the sim registers each piece as a smart object.
// No DOM, no Three.js (world.md §8/§10).
//
// Footprint 8 m x 8 m on the north side of the main street. Open roof: the
// camera can see inside without interior load/unload logic (Step 11.1).

import { SmartObjectRegistry } from './smart-objects.ts';

export const HOME_ID = 'home_alex';
export const WALL_HEIGHT = 2.8;
export const WALL_THICKNESS = 0.2;
export const DOOR_WIDTH = 1.2;

/** House footprint and front-door position, for the entrance link later. */
export interface HomeFootprint {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  door: { x: number; z: number };
}

export interface HouseBox {
  /** Centre of the box on the ground plane. */
  x: number;
  z: number;
  /** Width (x), depth (z), height (y). */
  w: number;
  d: number;
  h: number;
  /** Centre height, so stacked or raised boxes need no extra field. */
  y: number;
  colour: number;
  /** 'wall' | 'floor' | 'furniture' | 'door' | 'prop' | 'roof' — for tests and later logic. */
  kind: 'wall' | 'floor' | 'furniture' | 'door' | 'prop' | 'roof';
  /** Smart object id this box represents, when it is furniture. */
  objectId?: string;
}

export interface Home {
  id: string;
  footprint: HomeFootprint;
  boxes: HouseBox[];
  /**
   * Interior detail (step 11.1): partition walls, room floor patches and props.
   * Kept out of `boxes` so the renderer can draw the shell cheaply and load the
   * detail only while the camera is near the house.
   */
  interior: HouseBox[];
  /**
   * The roof, separate from the shell (step 11.2), so the renderer can hide it
   * while the character or camera is inside. Shape and height are visual only.
   */
  roofs: HouseBox[];
  registry: SmartObjectRegistry;
}

/** A building's roof boxes plus where they are, for the renderer's cutaway. */
export interface RoofGroup {
  id: string;
  footprint: { minX: number; maxX: number; minZ: number; maxZ: number };
  boxes: HouseBox[];
}

const FLOOR_T = 0.1;

function box(
  kind: HouseBox['kind'],
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  colour: number,
  objectId?: string,
): HouseBox {
  return { kind, x, z, w, d, h, y: FLOOR_T + h / 2, colour, objectId };
}

export function createHome(): Home {
  const minX = -49;
  const maxX = -41;
  const minZ = -19;
  const maxZ = -11;
  const cx = (minX + maxX) / 2; // -45

  const boxes: HouseBox[] = [];
  const floorH = FLOOR_T;
  boxes.push({
    kind: 'floor',
    x: cx,
    z: (minZ + maxZ) / 2,
    w: maxX - minX,
    d: maxZ - minZ,
    h: floorH,
    y: floorH / 2,
    colour: 0x8a6a4a,
  });

  const wallColour = 0xe4d6b8;
  const halfT = WALL_THICKNESS / 2;
  // North wall runs the full width; the south wall is split around the door.
  boxes.push(
    box('wall', cx, minZ + halfT, maxX - minX, WALL_THICKNESS, WALL_HEIGHT, wallColour),
  );
  const doorEdge = DOOR_WIDTH / 2;
  const leftSpan = cx - doorEdge - minX;
  const rightSpan = maxX - (cx + doorEdge);
  boxes.push(
    box(
      'wall',
      minX + leftSpan / 2,
      maxZ - halfT,
      leftSpan,
      WALL_THICKNESS,
      WALL_HEIGHT,
      wallColour,
    ),
    box(
      'wall',
      cx + doorEdge + rightSpan / 2,
      maxZ - halfT,
      rightSpan,
      WALL_THICKNESS,
      WALL_HEIGHT,
      wallColour,
    ),
    // West and east walls stop short of the north/south strips to avoid overlap.
    box('wall', minX + halfT, (minZ + maxZ) / 2, WALL_THICKNESS, maxZ - minZ - 2 * WALL_THICKNESS, WALL_HEIGHT, wallColour),
    box('wall', maxX - halfT, (minZ + maxZ) / 2, WALL_THICKNESS, maxZ - minZ - 2 * WALL_THICKNESS, WALL_HEIGHT, wallColour),
  );

  // Door panel, slightly proud of the gap so it reads from outside.
  boxes.push(box('door', cx, maxZ - halfT, DOOR_WIDTH, 0.1, 2.1, 0x6b4a2f));

  // Furniture, each registered as a smart object at the same position.
  const furniture: { id: string; type: string; box: HouseBox; offers: readonly string[]; useTime: number; effects: Record<string, number>; reach?: number }[] = [
    {
      id: 'bed_home',
      type: 'bed',
      box: box('furniture', -47.6, -17.4, 1.8, 2.2, 0.6, 0x5170b0, 'bed_home'),
      offers: ['sleep', 'nap'],
      useTime: 480,
      effects: { energy: 70, stress: -15, hygiene: -3 },
    },
    {
      id: 'fridge_home',
      type: 'fridge',
      box: box('furniture', -42.1, -18.1, 0.9, 0.9, 1.9, 0xdde3e8, 'fridge_home'),
      offers: ['eat', 'cook'],
      useTime: 30,
      effects: { hunger: 45, fun: 3, hygiene: -2 },
    },
    {
      id: 'shower_home',
      type: 'shower',
      box: box('furniture', -48.2, -12.4, 1.0, 1.0, 2.2, 0x9ec4d8, 'shower_home'),
      offers: ['hygiene'],
      useTime: 20,
      effects: { hygiene: 55, stress: -5 },
    },
    {
      id: 'sofa_home',
      type: 'sofa',
      box: box('furniture', -44.6, -17.7, 2.2, 0.9, 0.85, 0x95583f, 'sofa_home'),
      offers: ['relax', 'fun', 'social'],
      useTime: 45,
      effects: { fun: 20, stress: -10, social: 5 },
      reach: 2,
    },
  ];

  const registry = new SmartObjectRegistry();
  for (const item of furniture) {
    boxes.push(item.box);
    registry.add({
      id: item.id,
      type: item.type,
      location: HOME_ID,
      position: { x: item.box.x, z: item.box.z },
      // Offers are validated against the fixed OFFERS list by the registry.
      offers: item.offers as SmartObjectOffers,
      useTime: item.useTime,
      effects: item.effects as SmartObjectEffects,
      capacity: 1,
      ...(item.reach === undefined ? {} : { reach: item.reach }),
    });
  }

  return {
    id: HOME_ID,
    footprint: { minX, maxX, minZ, maxZ, door: { x: cx, z: maxZ } },
    boxes,
    interior: createInterior(minX, maxX, minZ, maxZ),
    roofs: [roofBox(minX, maxX, minZ, maxZ, 0x8d5b46)],
    registry,
  };
}

/**
 * A roof for one building (step 11.2): its own data group, so the renderer can
 * hide it while the character or camera is inside without touching the walls.
 * Shape and height are visual only; the footprint comes from the shell data.
 */
export interface RoofGroup {
  id: string;
  footprint: { minX: number; maxX: number; minZ: number; maxZ: number };
  boxes: HouseBox[];
}

/**
 * A flat roof slab with a small overhang, centred over a footprint (step 11.2).
 * Its own box kind so the renderer can hide it independently of the walls.
 */
export function roofBox(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  colour: number,
  overhang = 0.7,
): HouseBox {
  const h = 0.4;
  return {
    kind: 'roof',
    x: (minX + maxX) / 2,
    z: (minZ + maxZ) / 2,
    w: maxX - minX + overhang * 2,
    d: maxZ - minZ + overhang * 2,
    h,
    y: FLOOR_T + WALL_HEIGHT + h / 2,
    colour,
  };
}

/**
 * Interior detail (step 11.1): two small rooms (bedroom north-west, bathroom
 * south-west) built as partition walls with door gaps, per-room floor patches,
 * and props. Pure data, deterministic, and drawn only when the camera is near
 * (see the client's distance toggle), so it costs nothing far away.
 */
function createInterior(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): HouseBox[] {
  const detail: HouseBox[] = [];
  const halfT = WALL_THICKNESS / 2;
  const innerH = WALL_HEIGHT;

  // Walls thinner and shorter than the shell, so they read as partitions.
  const part = (x: number, z: number, w: number, d: number): HouseBox => ({
    kind: 'wall',
    x,
    z,
    w,
    d,
    h: innerH,
    y: FLOOR_T + innerH / 2,
    // Sage, not the shell's cream, so interior rooms read as separate spaces.
    colour: 0xcfd8c4,
  });

  // Bedroom: x minX..-46, z -19..-16.2. South wall is solid; the doorway is in
  // the east wall, so the room is entered from the living area.
  const bedroomEast = -46;
  const bedroomSouth = -16.2;
  const bedroomDoorZ = -17.1;
  detail.push(part((minX + bedroomEast) / 2, bedroomSouth, bedroomEast - minX, WALL_THICKNESS));
  detail.push(
    part(bedroomEast, (minZ + bedroomDoorZ - 0.5) / 2, WALL_THICKNESS, bedroomDoorZ - 0.5 - minZ),
    part(bedroomEast, (bedroomDoorZ + 0.5 + bedroomSouth) / 2, WALL_THICKNESS, bedroomSouth - bedroomDoorZ - 0.5),
  );

  // Bathroom: x minX..-46, z -14.2..-11. North wall solid, doorway in the east.
  const bathNorth = -14.2;
  const bathDoorZ = -12.9;
  detail.push(part((minX + bedroomEast) / 2, bathNorth, bedroomEast - minX, WALL_THICKNESS));
  detail.push(
    part(bedroomEast, (bathNorth + bathDoorZ - 0.5) / 2, WALL_THICKNESS, bathDoorZ - 0.5 - bathNorth),
    part(bedroomEast, (bathDoorZ + 0.5 + maxZ) / 2, WALL_THICKNESS, maxZ - bathDoorZ - 0.5),
  );

  // Per-room floor patches, a few mm proud of the shell floor so the rooms read
  // at a glance without z-fighting.
  const patch = (x: number, z: number, w: number, d: number, colour: number): HouseBox => ({
    kind: 'floor',
    x,
    z,
    w,
    d,
    h: 0.02,
    y: FLOOR_T + 0.01,
    colour,
  });
  detail.push(
    patch((minX + bedroomEast) / 2, (minZ + bedroomSouth) / 2, bedroomEast - minX, bedroomSouth - minZ, 0x7c5738),
    patch((minX + bedroomEast) / 2, (bathNorth + maxZ) / 2, bedroomEast - minX, maxZ - bathNorth, 0xa9b0b8),
  );

  // Props: non-interactive detail (no smart object behind them).
  const prop = (x: number, z: number, w: number, d: number, h: number, colour: number, base = FLOOR_T): HouseBox => ({
    kind: 'prop',
    x,
    z,
    w,
    d,
    h,
    y: base + h / 2,
    colour,
  });

  detail.push(
    // Living room: rug, coffee table, floor lamp, plant by the door.
    prop(-45.4, -14.6, 2.0, 1.4, 0.02, 0x8d5b46, FLOOR_T),
    prop(-45.4, -14.6, 1.0, 0.6, 0.35, 0x7c5738),
    prop(-44.2, -16.4, 0.3, 0.3, 1.5, 0x5f6b72),
    prop(-44.0, -11.9, 0.4, 0.4, 0.7, 0x5f8f4e),
    // Kitchen: counter run and a shelf, both beside the fridge.
    prop(-42.6, -12.4, 1.8, 0.6, 0.9, 0x5f6b72),
    prop(-42.6, -12.4, 0.5, 0.5, 0.06, 0x9fc6d8, FLOOR_T + 0.9),
    prop(-43.6, -18.4, 1.2, 0.3, 1.8, 0x7c5738),
    // Bedroom: a rug under the bed corner and a picture on its south wall.
    prop(-47.4, -17.6, 1.4, 1.0, 0.02, 0x8d5b46, FLOOR_T),
    prop(-47.5, bedroomSouth - halfT - 0.03, 0.9, 0.05, 0.6, 0x8d5b46, 1.3),
    // Bathroom: mirror above the shower and a towel rail on the east wall.
    prop(-48.6, bathNorth + halfT + 0.03, 0.6, 0.05, 0.8, 0x9fc6d8, 1.3),
    prop(minX + halfT + 0.03, -12.4, 0.05, 0.8, 0.06, 0xa9b0b8, 1.2),
  );

  return detail;
}

// Narrow casts so the data table above stays readable; the registry validates
// the actual values at runtime either way.
type SmartObjectOffers = Parameters<SmartObjectRegistry['add']>[0]['offers'];
type SmartObjectEffects = Parameters<SmartObjectRegistry['add']>[0]['effects'];
