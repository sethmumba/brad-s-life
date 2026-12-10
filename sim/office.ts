// The character's workplace: Brightwater Logistics office, a low-poly box
// building north of the main street with a desk, a coffee machine and a meeting
// table registered as smart objects. Data only: the sim registers the objects,
// the client renders the boxes. No DOM, no Three.js (world.md §8/§9).

import { SmartObjectRegistry } from './smart-objects.ts';
import { DOOR_WIDTH, WALL_THICKNESS, WALL_HEIGHT } from './home.ts';
import type { HomeFootprint, HouseBox } from './home.ts';

export const OFFICE_ID = 'office_brightwater_logistics';

export interface Office {
  id: string;
  footprint: HomeFootprint;
  boxes: HouseBox[];
  registry: SmartObjectRegistry;
}

const FLOOR_T = 0.1;

export function createOffice(): Office {
  const minX = 10;
  const maxX = 20;
  const minZ = -19;
  const maxZ = -11;
  const cx = (minX + maxX) / 2; // 15
  const cz = (minZ + maxZ) / 2; // -15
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
      colour: 0xb0a68c,
    },
  ];

  const wallColour = 0xcdd6dd;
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

  // North wall full width; south wall split around the front door at x = cx.
  boxes.push(wall(cx, minZ + halfT, maxX - minX, WALL_THICKNESS));
  const doorEdge = DOOR_WIDTH / 2;
  const leftSpan = cx - doorEdge - minX;
  const rightSpan = maxX - (cx + doorEdge);
  boxes.push(
    wall(minX + leftSpan / 2, maxZ - halfT, leftSpan, WALL_THICKNESS),
    wall(cx + doorEdge + rightSpan / 2, maxZ - halfT, rightSpan, WALL_THICKNESS),
    wall(minX + halfT, cz, WALL_THICKNESS, maxZ - minZ - 2 * WALL_THICKNESS),
    wall(maxX - halfT, cz, WALL_THICKNESS, maxZ - minZ - 2 * WALL_THICKNESS),
  );

  boxes.push({
    kind: 'door',
    x: cx,
    z: maxZ - halfT,
    w: DOOR_WIDTH,
    d: 0.1,
    h: 2.1,
    y: FLOOR_T + 2.1 / 2,
    colour: 0x3a3f47,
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
      id: 'desk_office',
      type: 'desk',
      x: 15,
      z: -16.5,
      w: 1.8,
      d: 0.9,
      h: 0.75,
      colour: 0x8a6a4a,
      offers: ['work', 'study'],
      useTime: 120,
      effects: { stress: 5 },
      capacity: 1,
    },
    {
      id: 'coffee_office',
      type: 'coffee_machine',
      x: 10.9,
      z: -12.6,
      w: 0.6,
      d: 0.6,
      h: 1.1,
      colour: 0x4a4f57,
      offers: ['drink', 'rest'],
      useTime: 5,
      effects: { stress: -4, fun: 4, energy: 2 },
      capacity: 1,
    },
    {
      id: 'meeting_office',
      type: 'meeting_table',
      x: 18,
      z: -13.4,
      w: 2.2,
      d: 1.1,
      h: 0.75,
      colour: 0x6f7680,
      offers: ['social'],
      useTime: 30,
      effects: { stress: -2, social: 8 },
      capacity: 4,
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
      location: OFFICE_ID,
      position: { x: item.x, z: item.z },
      offers: item.offers as SmartObjectOffers,
      useTime: item.useTime,
      effects: item.effects as SmartObjectEffects,
      capacity: item.capacity,
    });
  }

  return {
    id: OFFICE_ID,
    footprint: { minX, maxX, minZ, maxZ, door: { x: cx, z: maxZ } },
    boxes,
    registry,
  };
}

// Narrow casts so the data table above stays readable; the registry validates
// the actual values at runtime either way.
type SmartObjectOffers = Parameters<SmartObjectRegistry['add']>[0]['offers'];
type SmartObjectEffects = Parameters<SmartObjectRegistry['add']>[0]['effects'];
