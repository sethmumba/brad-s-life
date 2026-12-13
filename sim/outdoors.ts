// The hills north-east of town (instruction.md step 10.5, world.md geography):
// wooded slopes, a hiking trail up to a lookout, a river with a footbridge and
// the wildlife that lives there. Data only: no Three.js, no DOM. The trail is a
// polyline in `map.ts` (edge type `park_path`) so it is part of the walk graph
// like any sidewalk; this module adds the trailhead location, its smart objects,
// the hill/tree/river shapes the renderer draws and the ground boxes a walker
// can stand on.

import type { HouseBox } from './home.ts';
import type { Rect } from './map.ts';
import { dailyHours } from './location.ts';
import type { Location } from './location.ts';
import { createRng } from './rng.ts';
import { SmartObjectRegistry } from './smart-objects.ts';

export const HILLS_ID = 'hills_trail';

const FLOOR_T = 0.1;

/** A round hill the renderer draws as a low-poly cone. */
export interface Hill {
  x: number;
  z: number;
  radius: number;
  height: number;
}

/** One instanced tree: a trunk and a canopy at this spot. */
export interface Tree {
  x: number;
  z: number;
  scale: number;
}

/** The forest area, north of the side street and east of the farm track. */
const FOREST = { minX: 8, maxX: 90, minZ: -90, maxZ: -54 } as const;

/** Where the trail crosses the river; the footbridge spans this stretch. */
const RIVER = { cx: 46, cz: -76.5, w: 6, h: 37 };
const BRIDGE = { cx: 47, cz: -75, w: 14, h: 4 };

/** The trail, matching the `park_path` polyline in `map.ts`. */
const TRAIL: readonly [number, number][] = [
  [5, -60],
  [12, -64],
  [24, -70],
  [38, -75],
  [44, -75],
  [52, -75],
  [62, -72],
  [72, -66],
  [78, -60],
];

const HILLS: readonly Hill[] = [
  { x: 26, z: -88, radius: 9, height: 7 },
  { x: 56, z: -90, radius: 10, height: 8 },
  { x: 76, z: -84, radius: 9, height: 7 },
  { x: 88, z: -68, radius: 8, height: 6 },
  { x: 12, z: -86, radius: 8, height: 5 },
];

/** The trailhead signpost and the lookout bench, both hike targets. */
export const TRAILHEAD = { x: 14, z: -66 } as const;
export const LOOKOUT = { x: 76.5, z: -58 } as const;

export interface Outdoors {
  location: Location;
  registry: SmartObjectRegistry;
  boxes: HouseBox[];
  hills: readonly Hill[];
  trees: readonly Tree[];
  river: readonly Rect[];
  bridges: readonly Rect[];
}

/** Distance from a point to the trail line, so trees keep off the path. */
function distanceToTrail(x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < TRAIL.length - 1; i += 1) {
    const [ax, az] = TRAIL[i]!;
    const [bx, bz] = TRAIL[i + 1]!;
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    let t = lenSq === 0 ? 0 : ((x - ax) * dx + (z - az) * dz) / lenSq;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - (ax + t * dx), z - (az + t * dz));
    if (d < best) best = d;
  }
  return best;
}

/**
 * Tree positions on a jittered grid, seeded so every run plants the same
 * forest. Trees keep clear of the trail, the river, the trailhead and the
 * lookout, and each hill carries a few up its slope.
 */
function plantTrees(): Tree[] {
  const rng = createRng(0x5e17);
  const trees: Tree[] = [];
  for (let x = FOREST.minX; x <= FOREST.maxX; x += 5) {
    for (let z = FOREST.minZ; z <= FOREST.maxZ; z += 5) {
      const tx = x + (rng() - 0.5) * 4;
      const tz = z + (rng() - 0.5) * 4;
      if (rng() < 0.25) continue; // thin the woods so they do not read as a hedge
      if (distanceToTrail(tx, tz) < 3) continue;
      if (tx > RIVER.cx - RIVER.w / 2 - 1 && tx < RIVER.cx + RIVER.w / 2 + 1) continue;
      if (Math.hypot(tx - TRAILHEAD.x, tz - TRAILHEAD.z) < 5) continue;
      if (Math.hypot(tx - LOOKOUT.x, tz - LOOKOUT.z) < 5) continue;
      // Hill tops are open ground, so a cone never swallows a tree.
      if (HILLS.some((h) => Math.hypot(tx - h.x, tz - h.z) < h.radius)) continue;
      trees.push({ x: tx, z: tz, scale: 0.8 + rng() * 0.6 });
    }
  }
  return trees;
}

/** The trailhead sign, the lookout bench, the bridge deck and its rails. */
function outdoorsBoxes(): HouseBox[] {
  const box = (
    kind: HouseBox['kind'],
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    colour: number,
    y: number,
  ): HouseBox => ({ kind, x, z, w, d, h, y, colour });

  return [
    // Signpost by the trailhead: a post and a plate pointing up the hill.
    box('furniture', TRAILHEAD.x, TRAILHEAD.z, 0.2, 0.2, 2.2, 0x7c5738, FLOOR_T + 1.1),
    box('furniture', TRAILHEAD.x, TRAILHEAD.z, 1.4, 0.15, 0.6, 0xd9b44a, FLOOR_T + 2.0),
    // Lookout bench at the top of the trail.
    box('furniture', LOOKOUT.x, LOOKOUT.z, 1.8, 0.6, 0.85, 0x8a6a4a, FLOOR_T + 0.425),
    // Footbridge: a deck just above the water and a rail either side.
    box('floor', BRIDGE.cx, BRIDGE.cz, BRIDGE.w, BRIDGE.h, 0.25, 0x9a7f52, 0.125),
    box('furniture', BRIDGE.cx, BRIDGE.cz - BRIDGE.h / 2, BRIDGE.w, 0.12, 1, 0x7c5738, 0.75),
    box('furniture', BRIDGE.cx, BRIDGE.cz + BRIDGE.h / 2, BRIDGE.w, 0.12, 1, 0x7c5738, 0.75),
  ];
}

/**
 * The hills, their trail and its two hike stops. The entrance sits on the
 * trail's first node, so a walk from town is an ordinary route.
 */
export function createOutdoors(graph: { nearest(x: number, z: number): { id: string } | null }): Outdoors {
  const registry = new SmartObjectRegistry();
  registry.add({
    id: 'trailhead_hills',
    type: 'trailhead',
    location: HILLS_ID,
    position: { x: TRAILHEAD.x, z: TRAILHEAD.z },
    offers: ['hike'],
    useTime: 90,
    effects: { fun: 30, stress: -25, health: 6 },
    capacity: 4,
    reach: 2.5,
  });
  registry.add({
    id: 'lookout_hills',
    type: 'bench',
    location: HILLS_ID,
    position: { x: LOOKOUT.x, z: LOOKOUT.z },
    offers: ['hike'],
    useTime: 75,
    effects: { fun: 26, stress: -20, health: 5 },
    capacity: 4,
    reach: 2.5,
  });

  const entrance = graph.nearest(TRAIL[0]![0], TRAIL[0]![1]);
  return {
    location: {
      id: HILLS_ID,
      name: 'Brightwater Hills Trail',
      type: 'trail',
      district: 'countryside',
      openingHours: dailyHours([7 * 60, 20 * 60]),
      roles: [],
      entrances: [
        {
          id: 'trailhead',
          x: TRAIL[0]![0],
          z: TRAIL[0]![1],
          nodeId: entrance ? entrance.id : '',
        },
      ],
      smartObjectIds: registry.all().map((object) => object.id),
    },
    registry,
    boxes: outdoorsBoxes(),
    hills: HILLS,
    trees: plantTrees(),
    river: [RIVER],
    bridges: [BRIDGE],
  };
}
