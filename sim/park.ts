// The neighbourhood park: grass, two benches and a pond, laid out in data so
// the client renders it and the sim registers the benches as smart objects
// (instruction.md step 4.6). No DOM, no Three.js.
//
// The benches offer `social`, so the "friend visit placeholder" is simply the
// character walking to the park and sitting down to talk: no person store
// exists until Phase 8.

import { SmartObjectRegistry } from './smart-objects.ts';

import type { HomeFootprint, HouseBox } from './home.ts';

export const PARK_ID = 'park_central';

export interface Park {
  id: string;
  footprint: HomeFootprint;
  boxes: HouseBox[];
  registry: SmartObjectRegistry;
}

const FLOOR_T = 0.1;

export function createPark(): Park {
  const minX = 8;
  const maxX = 32;
  const minZ = 6;
  const maxZ = 24;
  const cx = (minX + maxX) / 2; // 20
  const cz = (minZ + maxZ) / 2; // 15


  const boxes: HouseBox[] = [
    {
      kind: 'floor',
      x: cx,
      z: cz,
      w: maxX - minX,
      d: maxZ - minZ,
      h: FLOOR_T,
      y: FLOOR_T / 2,
      colour: 0x5f8f4e,
    },
    // Pond: a flat blue slab, scenery only.
    {
      kind: 'furniture',
      x: 13,
      z: 19,
      w: 6,
      d: 4,
      h: 0.15,
      y: FLOOR_T + 0.075,
      colour: 0x3f7fa8,
    },
  ];

  const benches: {
    id: string;
    x: number;
    z: number;
    offers: readonly string[];
    useTime: number;
    effects: Record<string, number>;
  }[] = [
    {
      id: 'bench_park',
      x: 20,
      z: 12,
      offers: ['relax', 'social', 'rest'],
      useTime: 40,
      effects: { fun: 18, social: 25, stress: -15 },
    },
    {
      id: 'bench_park_east',
      x: 28,
      z: 12,
      offers: ['relax', 'social', 'rest'],
      useTime: 40,
      effects: { fun: 18, social: 25, stress: -15 },
    },
  ];

  const registry = new SmartObjectRegistry();
  for (const bench of benches) {
    boxes.push({
      kind: 'furniture',
      x: bench.x,
      z: bench.z,
      w: 1.8,
      d: 0.6,
      h: 0.85,
      y: FLOOR_T + 0.425,
      colour: 0x8a6a4a,
      objectId: bench.id,
    });
    registry.add({
      id: bench.id,
      type: 'bench',
      location: PARK_ID,
      position: { x: bench.x, z: bench.z },
      offers: bench.offers as SmartObjectOffers,
      useTime: bench.useTime,
      effects: bench.effects as SmartObjectEffects,
      capacity: 2,
    });
  }

  return {
    id: PARK_ID,
    footprint: { minX, maxX, minZ, maxZ, door: { x: 14, z: minZ } },
    boxes,
    registry,
  };
}

// Narrow casts so the data table stays readable; the registry validates the
// actual values at runtime either way.
type SmartObjectOffers = Parameters<SmartObjectRegistry['add']>[0]['offers'];
type SmartObjectEffects = Parameters<SmartObjectRegistry['add']>[0]['effects'];
