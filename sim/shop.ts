// The supermarket: a low-poly box building south of the main street with
// shelves and a till registered as smart objects that offer `buy`. Data only:
// the sim registers the objects, the client renders the boxes. No DOM, no
// Three.js (world.md §8/§9).

import { SmartObjectRegistry } from './smart-objects.ts';
import { DOOR_WIDTH, WALL_THICKNESS, WALL_HEIGHT, roofBox } from './home.ts';
import type { HomeFootprint, HouseBox } from './home.ts';

export const SHOP_ID = 'supermarket_main';

export interface Shop {
  id: string;
  footprint: HomeFootprint;
  boxes: HouseBox[];
  /** The roof, separate for the cutaway (step 11.2). */
  roofs: HouseBox[];
  registry: SmartObjectRegistry;
}

const FLOOR_T = 0.1;

export function createShop(): Shop {
  const minX = -30;
  const maxX = -20;
  const minZ = 11;
  const maxZ = 19;
  const cx = (minX + maxX) / 2; // -25
  const cz = (minZ + maxZ) / 2; // 15
  const halfT = WALL_THICKNESS / 2;

  const boxes: HouseBox[] = [
    {
      kind: 'floor',
      x: cx,
      z: cz,
      w: maxX - minX,
      d: maxZ - minZ,
      h: FLOOR_T,
      y: FLOOR_T / 2,
      colour: 0xc9c2a8,
    },
  ];

  const wallColour = 0xe6dcc4;
  const wall = (x: number, z: number, w: number, d: number): HouseBox => ({
    kind: 'wall',
    x,
    z,
    w,
    d,
    h: WALL_HEIGHT,
    y: FLOOR_T + WALL_HEIGHT / 2,
    colour: wallColour,
  });

  // Door on the north wall, facing the main street; that wall is split around it.
  boxes.push(wall(cx, maxZ - halfT, maxX - minX, WALL_THICKNESS));
  const doorEdge = DOOR_WIDTH / 2;
  const leftSpan = cx - doorEdge - minX;
  const rightSpan = maxX - (cx + doorEdge);
  boxes.push(
    wall(minX + leftSpan / 2, minZ + halfT, leftSpan, WALL_THICKNESS),
    wall(cx + doorEdge + rightSpan / 2, minZ + halfT, rightSpan, WALL_THICKNESS),
    wall(minX + halfT, cz, WALL_THICKNESS, maxZ - minZ - 2 * WALL_THICKNESS),
    wall(maxX - halfT, cz, WALL_THICKNESS, maxZ - minZ - 2 * WALL_THICKNESS),
  );

  boxes.push({
    kind: 'door',
    x: cx,
    z: minZ + halfT,
    w: DOOR_WIDTH,
    d: 0.1,
    h: 2.1,
    y: FLOOR_T + 2.1 / 2,
    colour: 0x4c6a4f,
  });

  const furniture: {
    id: string;
    type: string;
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    colour: number;
    offers: readonly string[];
    useTime: number;
    effects: Record<string, number>;
    capacity: number;
  }[] = [
    {
      id: 'shelf_supermarket',
      type: 'shop_shelf',
      x: -25,
      z: 16.5,
      w: 6,
      d: 1,
      h: 1.6,
      colour: 0x9fb59a,
      offers: ['buy'],
      useTime: 10,
      effects: {},
      capacity: 2,
    },
    {
      id: 'till_supermarket',
      type: 'till',
      x: -21.6,
      z: 13,
      w: 1.4,
      d: 1,
      h: 1.1,
      colour: 0x7b7460,
      offers: ['buy'],
      useTime: 8,
      effects: {},
      capacity: 1,
    },
  ];

  const registry = new SmartObjectRegistry();
  for (const item of furniture) {
    boxes.push({
      kind: 'furniture',
      x: item.x,
      z: item.z,
      w: item.w,
      d: item.d,
      h: item.h,
      y: FLOOR_T + item.h / 2,
      colour: item.colour,
      objectId: item.id,
    });
    registry.add({
      id: item.id,
      type: item.type,
      location: SHOP_ID,
      position: { x: item.x, z: item.z },
      offers: item.offers as SmartObjectOffers,
      useTime: item.useTime,
      effects: item.effects as SmartObjectEffects,
      capacity: item.capacity,
    });
  }

  return {
    id: SHOP_ID,
    footprint: { minX, maxX, minZ, maxZ, door: { x: cx, z: minZ } },
    boxes,
    roofs: [roofBox(minX, maxX, minZ, maxZ, 0x5f6b72)],
    registry,
  };
}

// Narrow casts so the data table above stays readable; the registry validates
// the actual values at runtime either way.
type SmartObjectOffers = Parameters<SmartObjectRegistry['add']>[0]['offers'];
type SmartObjectEffects = Parameters<SmartObjectRegistry['add']>[0]['effects'];
