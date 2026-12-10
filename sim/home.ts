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
  /** 'wall' | 'floor' | 'furniture' | 'door' — for tests and later logic. */
  kind: 'wall' | 'floor' | 'furniture' | 'door';
  /** Smart object id this box represents, when it is furniture. */
  objectId?: string;
}

export interface Home {
  id: string;
  footprint: HomeFootprint;
  boxes: HouseBox[];
  registry: SmartObjectRegistry;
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
    registry,
  };
}

// Narrow casts so the data table above stays readable; the registry validates
// the actual values at runtime either way.
type SmartObjectOffers = Parameters<SmartObjectRegistry['add']>[0]['offers'];
type SmartObjectEffects = Parameters<SmartObjectRegistry['add']>[0]['effects'];
