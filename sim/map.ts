// Hand-made test map: 3 roads (one crossing the other, one branching east),
// sidewalks along each road, sidewalks crossing the roads as zebra crossings.
// All data is headless (no Three.js, no DOM) so the client and tests share it.
//
// Coordinates are metres, x east, z south. Road centre lines: the main street
// on z = 0 (x -80..80), the cross street on x = 0 (z -60..60), and the side
// street on z = -40 (x -4..80). Sidewalk centre lines run 5 m off each road.

import { Graph } from './graph.ts';
import type { EdgeType } from './graph.ts';

export const ROAD_WIDTH = 8;
export const SIDEWALK_WIDTH = 2;
export const CROSSING_WIDTH = 2.4;
/** Sidewalk centre line offset from a road's centre line. */
export const SIDEWALK_OFFSET = 5;

export interface Rect {
  cx: number;
  cz: number;
  w: number;
  h: number;
}

export interface TownMap {
  roads: Rect[];
  /** Dirt farm tracks (step 10.1): drawn brown, never lit, never a lane. */
  tracks: Rect[];
  intersections: { x: number; z: number }[];
  graph: Graph;
}

/** Stable node id from a coordinate, so two runs build the same graph. */
export function nodeId(x: number, z: number): string {
  return `${x},${z}`;
}

interface Polyline {
  points: [number, number][];
  type: EdgeType;
}

// Sidewalk runs and crossings. Shared coordinates join the network at corners,
// so a pedestrian can turn and cross without extra glue code.
const POLYLINES: Polyline[] = [
  // Main street (z = 0): north sidewalk (z = -5) and south (z = 5).
  { type: 'sidewalk', points: [[-80, -5], [-5, -5]] },
  { type: 'crossing', points: [[-5, -5], [5, -5]] },
  { type: 'sidewalk', points: [[5, -5], [80, -5]] },
  { type: 'sidewalk', points: [[-80, 5], [-5, 5]] },
  { type: 'crossing', points: [[-5, 5], [5, 5]] },
  { type: 'sidewalk', points: [[5, 5], [80, 5]] },
  // Cross street (x = 0): west sidewalk (x = -5) and east (x = 5), split at the
  // side street and at the main street so a crossing sits on each road.
  { type: 'sidewalk', points: [[-5, -60], [-5, -45]] },
  { type: 'crossing', points: [[-5, -45], [-5, -35]] },
  { type: 'sidewalk', points: [[-5, -35], [-5, -5]] },
  { type: 'crossing', points: [[-5, -5], [-5, 5]] },
  { type: 'sidewalk', points: [[-5, 5], [-5, 60]] },
  { type: 'sidewalk', points: [[5, -60], [5, -45]] },
  { type: 'crossing', points: [[5, -45], [5, -35]] },
  { type: 'sidewalk', points: [[5, -35], [5, -5]] },
  { type: 'crossing', points: [[5, -5], [5, 5]] },
  // Split at z = 49 so the airport access road can join the street here.
  { type: 'sidewalk', points: [[5, 5], [5, 49]] },
  { type: 'sidewalk', points: [[5, 49], [5, 60]] },
  // Airport access road (step 10.3): a pavement out to the terminal door.
  { type: 'sidewalk', points: [[5, 49], [40, 49]] },
  // Side street (z = -40): sidewalks east of the cross street.
  { type: 'sidewalk', points: [[5, -45], [80, -45]] },
  { type: 'sidewalk', points: [[5, -35], [80, -35]] },
  // Town services (step 10.4): a spur south from the end of the main street,
  // then east between the two rows of service buildings. A vertex at each door
  // keeps the walk from snapping to a far corner.
  { type: 'sidewalk', points: [[80, 5], [80, 10]] },
  { type: 'sidewalk', points: [[80, 10], [85, 10], [94, 10], [103, 10], [107.5, 10], [112, 10]] },
  // Farm track (step 10.1): a dirt lane west from the cross street to the last
  // farm, with a spur north to each farm gate and one to the farm shop door.
  // It joins the walk graph at the (-5, -45) crossing node, so a walk to the
  // farm shop is an ordinary route from town.
  {
    type: 'farm_track',
    points: [
      [-5, -45],
      [-11, -45],
      [-24, -45],
      [-42, -45],
      [-60, -45],
      [-77, -45],
      [-88, -45],
    ],
  },
  { type: 'farm_track', points: [[-11, -45], [-11, -46]] },
  { type: 'farm_track', points: [[-24, -45], [-24, -47]] },
  { type: 'farm_track', points: [[-42, -45], [-42, -47]] },
  { type: 'farm_track', points: [[-60, -45], [-60, -47]] },
  { type: 'farm_track', points: [[-77, -45], [-77, -47]] },
  // Hiking trail (step 10.5): up into the north-east woods from the top of the
  // cross street, across the river on the footbridge, and out to the lookout.
  // A `park_path` segment, so it is a walk like any other and the client draws
  // it as a dirt path rather than pavement.
  {
    type: 'park_path',
    points: [
      [5, -60],
      [12, -64],
      [24, -70],
      [38, -75],
      [44, -75],
      [52, -75],
      [62, -72],
      [72, -66],
      [78, -60],
    ],
  },
];

export function createTestMap(): TownMap {
  const graph = new Graph();
  for (const line of POLYLINES) addPolyline(graph, line);
  return {
    roads: [
      { cx: 0, cz: 0, w: 160, h: ROAD_WIDTH }, // main, x -80..80
      { cx: 0, cz: 0, w: ROAD_WIDTH, h: 120 }, // cross, z -60..60
      { cx: 38, cz: -40, w: 84, h: ROAD_WIDTH }, // side, x -4..80
    ],
    // The farm track holds its line at z -45 from x -88..-5; the thin spurs are
    // part of the same gravel and are not worth their own slabs.
    tracks: [{ cx: -46.5, cz: -45, w: 83, h: 4 }],
    intersections: [
      { x: 0, z: 0 },
      { x: 0, z: -40 },
    ],
    graph,
  };
}

function addPolyline(graph: Graph, { points, type }: Polyline): void {
  for (const [x, z] of points) {
    const id = nodeId(x, z);
    if (!graph.hasNode(id)) graph.addNode(id, { x, z });
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    const [ax, az] = points[i]!;
    const [bx, bz] = points[i + 1]!;
    const a = nodeId(ax, az);
    const b = nodeId(bx, bz);
    if (!graph.findEdge(a, b)) graph.addEdge(a, b, type);
  }
}
