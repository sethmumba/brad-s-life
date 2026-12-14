// The character's workplace: Brightwater Logistics office, a low-poly box
// building north of the main street with a desk, a coffee machine and a meeting
// table registered as smart objects. Data only: the sim registers the objects,
// the client renders the boxes. No DOM, no Three.js (world.md §8/§9).

import { SmartObjectRegistry } from './smart-objects.ts';
import { DOOR_WIDTH, WALL_THICKNESS, WALL_HEIGHT, roofBox } from './home.ts';
import type { HomeFootprint, HouseBox } from './home.ts';

export const OFFICE_ID = 'office_brightwater_logistics';

export interface Office {
  id: string;
  footprint: HomeFootprint;
  boxes: HouseBox[];
  /**
   * Detail drawn only while the camera is near (step 11.2), the same
   * load-on-demand path as the home interior.
   */
  interior: HouseBox[];
  /**
   * People working in the office (step 11.3): positions only, so the renderer
   * can draw them as low-poly humans. Visual data, no simulation here.
   */
  people: readonly OfficePerson[];
  /** The roof, separate so the cutaway can hide it (step 11.2). */
  roofs: HouseBox[];
  registry: SmartObjectRegistry;
}

/** A person sitting in the office, for the renderer to skin. */
export interface OfficePerson {
  x: number;
  z: number;
  heading: number;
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
    interior: createOfficeInterior(minX, maxX, minZ, maxZ),
    // Two coworkers on the office chairs, facing their desks (south is -Z in
    // front of the chair, so they face -Z with the desk at z = -16.5).
    people: [
      { x: 12.4, z: -15.72, heading: Math.PI },
      { x: 13.9, z: -15.72, heading: Math.PI },
    ],
    roofs: [roofBox(minX, maxX, minZ, maxZ, 0x5f6b72)],
    registry,
  };
}

/**
 * The office's own detail (step 11.2): an open-plan desk cluster with coworker
 * chairs and monitors, a run of collaboration desks along the north wall, a
 * glass-walled meeting room in the north-east corner, and two coworkers seated
 * at their desks. Pure data, deterministic, and only drawn while the camera is
 * near.
 */
function createOfficeInterior(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): HouseBox[] {
  const detail: HouseBox[] = [];
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const halfT = WALL_THICKNESS / 2;
  const FLOOR_Y = 0.1;

  const prop = (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    colour: number,
    base = FLOOR_Y,
  ): HouseBox => ({ kind: 'prop', x, z, w, d, h, y: base + h / 2, colour });

  // Carpet patch over the whole floor, a few mm proud of the shell floor.
  detail.push({
    kind: 'floor',
    x: cx,
    z: cz,
    w: maxX - minX - 0.4,
    d: maxZ - minZ - 0.4,
    h: 0.02,
    y: 0.11,
    colour: 0x6f7b86,
  });

  // Open-plan desk cluster, two coworker desks beside Alex's registered one at
  // (15, -16.5), each with a chair, a monitor and a coworker. The coworkers
  // themselves are `people` data (step 11.3), drawn as low-poly humans.
  for (const x of [12.4, 13.9]) {
    detail.push(prop(x, -16.5, 1.6, 0.85, 0.74, 0x8a6a4a)); // desk
    detail.push(prop(x, -15.7, 0.9, 0.55, 0.95, 0x3a3f47)); // chair
    detail.push(prop(x, -17.05, 0.42, 0.04, 0.28, 0x4a4f57, 0.84)); // monitor
  }

  // A collaboration bench along the north wall with laptops.
  detail.push(prop(12.9, -18.55, 4.6, 0.6, 0.74, 0x7c5738));
  for (const x of [11.6, 13.0, 14.4]) {
    detail.push(prop(x, -17.9, 0.5, 0.5, 0.28, 0x4a4f57, 0.74));
  }

  // Glass-walled meeting room in the north-east corner, entered from the south
  // so Alex can walk in to the registered meeting table (18, -13.4). Its north
  // and east sides are the building's own walls.
  const roomMinX = 16.2;
  const roomSouthZ = -12.6;
  const glass = 0x9fc6d8;
  detail.push(prop(roomMinX, (minZ + roomSouthZ) / 2, 0.06, roomSouthZ - minZ, WALL_HEIGHT, glass));
  // South glass wall split around a 1 m doorway at x = 18.
  detail.push(prop((roomMinX + 17.5) / 2, roomSouthZ, 17.5 - roomMinX, 0.06, WALL_HEIGHT, glass));
  detail.push(prop((18.5 + (maxX - halfT)) / 2, roomSouthZ, maxX - halfT - 18.5, 0.06, WALL_HEIGHT, glass));
  // Four chairs around the meeting table, plus a plant and a cabinet by the door.
  for (const x of [17.1, 18.9]) {
    detail.push(prop(x, -14.2, 0.5, 0.5, 0.9, 0x3a3f47));
    detail.push(prop(x, -12.9, 0.5, 0.5, 0.9, 0x3a3f47));
  }
  detail.push(prop(10.6, -11.8, 0.5, 0.5, 0.9, 0x5f8f4e));
  detail.push(prop(11.8, -11.75, 0.6, 0.5, 1.2, 0x5f6b72));

  return detail;
}

// Narrow casts so the data table above stays readable; the registry validates
// the actual values at runtime either way.
type SmartObjectOffers = Parameters<SmartObjectRegistry['add']>[0]['offers'];
type SmartObjectEffects = Parameters<SmartObjectRegistry['add']>[0]['effects'];
