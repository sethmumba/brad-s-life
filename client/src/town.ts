// Renders the tiny test map: roads (dark grey), sidewalks and crossings (light
// grey) as instanced boxes, plus an optional debug overlay of the graph.
// Three.js lives only in /client; the map data itself stays in /sim/map.ts.
// Step 12.3: every surface is one instanced mesh per atlas cell, tinted per
// instance, so the whole map shares the town's one material.
import * as THREE from 'three';
import type { Graph } from '../../sim/graph.ts';
import type { EdgeType } from '../../sim/graph.ts';
import type { TownMap } from '../../sim/map.ts';
import { CROSSING_WIDTH, SIDEWALK_WIDTH } from '../../sim/map.ts';
import {
  atlasCellForColour,
  atlasGeometry,
  glowMaterial,
  lineMaterial,
  setInstanceColour,
  townMaterial,
} from './palette.ts';

const ROAD_Y = 0.01;
const WALK_Y = 0.02;
const GRAPH_Y = 0.06;
/** Dirt path width: wide enough to read, narrow enough not to look like a lane. */
const TRAIL_WIDTH = 2;

interface Segment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  width: number;
}

export interface Town {
  group: THREE.Group;
  toggleGraph(): void;
  readonly graphVisible: boolean;
}

export function createTown(map: TownMap): Town {
  const group = new THREE.Group();

  // Road rectangles come in both orientations; normalise each to a centre-line
  // segment so one instancing path draws them all.
  const roadSegments: Segment[] = map.roads.map((r) =>
    r.w >= r.h
      ? { ax: r.cx - r.w / 2, az: r.cz, bx: r.cx + r.w / 2, bz: r.cz, width: r.h }
      : { ax: r.cx, az: r.cz - r.h / 2, bx: r.cx, bz: r.cz + r.h / 2, width: r.w },
  );

  group.add(
    instancedSegments(roadSegments, 0x3a3f47, ROAD_Y),
    instancedSegments(walkSegments(map.graph), 0xa9b0b8, WALK_Y),
    // The hiking trail is a dirt path (step 10.5), drawn from the same graph
    // data that the walker follows. The farm track keeps its own slab.
    instancedSegments(pathSegments(map.graph, ['park_path'], TRAIL_WIDTH), 0x7c5738, WALK_Y),
  );

  const debug = buildGraphOverlay(map.graph);
  debug.visible = false;
  group.add(debug);

  const onKey = (event: KeyboardEvent): void => {
    if (event.key.toLowerCase() === 'g') debug.visible = !debug.visible;
  };
  window.addEventListener('keydown', onKey);

  return {
    group,
    toggleGraph: () => {
      debug.visible = !debug.visible;
    },
    get graphVisible() {
      return debug.visible;
    },
  };
}

/** Sidewalk and crossing edges straight from the graph, so view matches data. */
function walkSegments(graph: Graph): Segment[] {
  return graph
    .edges()
    .filter((e) => e.type === 'sidewalk' || e.type === 'crossing')
    .map((e) => {
      const a = graph.getNode(e.from);
      const b = graph.getNode(e.to);
      return {
        ax: a.x,
        az: a.z,
        bx: b.x,
        bz: b.z,
        width: e.type === 'crossing' ? CROSSING_WIDTH : SIDEWALK_WIDTH,
      };
    });
}

/** Dirt edges (farm track, hiking trail) drawn from the same graph data. */
function pathSegments(
  graph: Graph,
  kinds: readonly EdgeType[],
  width: number,
): Segment[] {
  return graph
    .edges()
    .filter((e) => kinds.includes(e.type))
    .map((e) => {
      const a = graph.getNode(e.from);
      const b = graph.getNode(e.to);
      return { ax: a.x, az: a.z, bx: b.x, bz: b.z, width };
    });
}

// Unit box; per-instance scale/rotation/translation place each segment flat.
const unitBox = new THREE.BoxGeometry(1, 0.1, 1);

const scratchPos = new THREE.Vector3();
const scratchQuat = new THREE.Quaternion();
const scratchScale = new THREE.Vector3();
const scratchMatrix = new THREE.Matrix4();
const yAxis = new THREE.Vector3(0, 1, 0);

function instancedSegments(
  segments: Segment[],
  colour: number,
  y: number,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(
    atlasGeometry(unitBox, atlasCellForColour(colour)),
    townMaterial,
    segments.length,
  );
  for (let i = 0; i < segments.length; i += 1) {
    const s = segments[i]!;
    const dx = s.bx - s.ax;
    const dz = s.bz - s.az;
    const length = Math.hypot(dx, dz);
    scratchPos.set((s.ax + s.bx) / 2, y, (s.az + s.bz) / 2);
    scratchQuat.setFromAxisAngle(yAxis, Math.atan2(dx, dz));
    scratchScale.set(s.width, 1, length);
    scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
    mesh.setMatrixAt(i, scratchMatrix);
    setInstanceColour(mesh, i, colour);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

// All edges share one gold so the overlay reads as a single network; the type
// is still read so a future per-type colour is one table entry.
const KIND_COLOURS: Record<EdgeType, number> = {
  sidewalk: 0xffc24a,
  road: 0xffc24a,
  crossing: 0xffc24a,
  park_path: 0xffc24a,
  farm_track: 0xffc24a,
};

function buildGraphOverlay(graph: Graph): THREE.Group {
  const overlay = new THREE.Group();
  const edges = graph.edges();
  const linePositions = new Float32Array(edges.length * 2 * 3);
  const lineColours = new Float32Array(edges.length * 2 * 3);
  const colour = new THREE.Color();
  for (let i = 0; i < edges.length; i += 1) {
    const a = graph.getNode(edges[i]!.from);
    const b = graph.getNode(edges[i]!.to);
    const o = i * 6;
    linePositions[o] = a.x;
    linePositions[o + 1] = GRAPH_Y;
    linePositions[o + 2] = a.z;
    linePositions[o + 3] = b.x;
    linePositions[o + 4] = GRAPH_Y;
    linePositions[o + 5] = b.z;
    colour.setHex(KIND_COLOURS[edges[i]!.type]);
    for (const c of [o, o + 3]) {
      lineColours[c] = colour.r;
      lineColours[c + 1] = colour.g;
      lineColours[c + 2] = colour.b;
    }
  }
  const lineGeom = new THREE.BufferGeometry();
  lineGeom.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  lineGeom.setAttribute('color', new THREE.BufferAttribute(lineColours, 3));
  overlay.add(new THREE.LineSegments(lineGeom, lineMaterial));

  const nodeIds = graph.nodes();
  const nodeGeom = atlasGeometry(new THREE.BoxGeometry(0.35, 0.35, 0.35), 0);
  const nodes = new THREE.InstancedMesh(nodeGeom, glowMaterial, nodeIds.length);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < nodeIds.length; i += 1) {
    const n = nodeIds[i]!;
    matrix.makeTranslation(n.x, GRAPH_Y, n.z);
    nodes.setMatrixAt(i, matrix);
    setInstanceColour(nodes, i, 0x59e0ff);
  }
  nodes.instanceMatrix.needsUpdate = true;
  overlay.add(nodes);
  return overlay;
}
