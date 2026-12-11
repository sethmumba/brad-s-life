// Debug view of the road lane graph (instruction.md step 5.1): one line per
// directed lane, coloured by kind, plus an arrow on every lane so its direction
// is readable. Toggled with L. Three.js lives only in /client; the lane data is
// sim/lanes.ts.
import * as THREE from 'three';
import type { LaneEdgeKind, LaneGraph } from '../../sim/lanes.ts';

const LINE_Y = 0.07;

const KIND_COLOURS: Record<LaneEdgeKind, number> = {
  lane: 0xffc24a,
  turn: 0x59e0ff,
  uturn: 0xff6aa8,
  driveway: 0xb9c26a,
};

export interface LaneView {
  group: THREE.Group;
  readonly visible: boolean;
  toggle(): void;
}

export function createLaneView(graph: LaneGraph): LaneView {
  const group = new THREE.Group();

  const edges = graph.edges();
  const byKind = new Map<LaneEdgeKind, number[]>();
  // Arrow triangles: a unit cone laid flat, pointing +Z (the heading convention
  // used everywhere else in the client).
  const arrowGeometry = new THREE.ConeGeometry(0.45, 1.6, 4);
  arrowGeometry.rotateX(Math.PI / 2);
  const arrows = new THREE.InstancedMesh(
    arrowGeometry,
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    edges.length,
  );

  const scratchPos = new THREE.Vector3();
  const scratchQuat = new THREE.Quaternion();
  const scratchScale = new THREE.Vector3(1, 1, 1);
  const scratchMatrix = new THREE.Matrix4();
  const yAxis = new THREE.Vector3(0, 1, 0);

  edges.forEach((edge, index) => {
    const a = graph.getNode(edge.from);
    const b = graph.getNode(edge.to);
    let list = byKind.get(edge.kind);
    if (!list) byKind.set(edge.kind, (list = []));
    list.push(a.x, LINE_Y, a.z, b.x, LINE_Y, b.z);

    // One arrow per lane, halfway along, so long lanes and short turn edges
    // both show their direction.
    scratchPos.set((a.x + b.x) / 2, LINE_Y + 0.05, (a.z + b.z) / 2);
    scratchQuat.setFromAxisAngle(yAxis, Math.atan2(b.x - a.x, b.z - a.z));
    scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
    arrows.setMatrixAt(index, scratchMatrix);
  });
  arrows.instanceMatrix.needsUpdate = true;

  // One LineSegments per kind: three draw calls for the whole network.
  for (const [kind, list] of byKind) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(list), 3),
    );
    group.add(
      new THREE.LineSegments(
        geometry,
        new THREE.LineBasicMaterial({ color: KIND_COLOURS[kind] }),
      ),
    );
  }
  group.add(arrows);
  group.visible = false;

  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() === 'l') group.visible = !group.visible;
  });

  return {
    group,
    get visible() {
      return group.visible;
    },
    toggle: () => {
      group.visible = !group.visible;
    },
  };
}
