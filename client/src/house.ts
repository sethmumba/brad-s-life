// Renders a building from its headless box data (sim/home.ts, sim/office.ts,
// sim/district.ts). Instanced per colour so a whole building is a handful of
// draw calls. Geometry and materials are shared across every building, so the
// whole town uses one small palette rather than a material per box
// (CLAUDE.md §5). Three.js lives only in /client.
import * as THREE from 'three';
import type { HouseBox } from '../../sim/home.ts';
import { materialFor } from './palette.ts';

export interface BuildingMesh {
  group: THREE.Group;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);

const scratchPosition = new THREE.Vector3();
const scratchScale = new THREE.Vector3();
const scratchQuat = new THREE.Quaternion();
const scratchMatrix = new THREE.Matrix4();

export function createBuildingMesh(boxes: readonly HouseBox[]): BuildingMesh {
  const group = new THREE.Group();

  // Bucket boxes by colour: one InstancedMesh per colour keeps draw calls low
  // without needing a material per box.
  const byColour = new Map<number, HouseBox[]>();
  for (const b of boxes) {
    const list = byColour.get(b.colour);
    if (list) list.push(b);
    else byColour.set(b.colour, [b]);
  }

  for (const [colour, list] of byColour) {
    const mesh = new THREE.InstancedMesh(unitBox, materialFor(colour), list.length);
    for (let i = 0; i < list.length; i += 1) {
      const b = list[i]!;
      scratchPosition.set(b.x, b.y, b.z);
      scratchScale.set(b.w, b.h, b.d);
      scratchMatrix.compose(scratchPosition, scratchQuat, scratchScale);
      mesh.setMatrixAt(i, scratchMatrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }

  return { group };
}
