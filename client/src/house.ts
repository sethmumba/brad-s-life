// Renders the main character's house from its headless box data (sim/home.ts).
// Instanced per colour so the whole house is a handful of draw calls. Three.js
// lives only in /client.
import * as THREE from 'three';
import type { Home, HouseBox } from '../../sim/home.ts';

export interface HomeMesh {
  group: THREE.Group;
}

export function createHomeMesh(home: Home): HomeMesh {
  const group = new THREE.Group();

  // Bucket boxes by colour: one InstancedMesh per colour keeps draw calls low
  // without needing a material per box (CLAUDE.md §5).
  const byColour = new Map<number, HouseBox[]>();
  for (const b of home.boxes) {
    const list = byColour.get(b.colour);
    if (list) list.push(b);
    else byColour.set(b.colour, [b]);
  }

  for (const [colour, boxes] of byColour) {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshLambertMaterial({ color: colour });
    const mesh = new THREE.InstancedMesh(geometry, material, boxes.length);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < boxes.length; i += 1) {
      const b = boxes[i]!;
      matrix.compose(
        new THREE.Vector3(b.x, b.y, b.z),
        new THREE.Quaternion(),
        new THREE.Vector3(b.w, b.h, b.d),
      );
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }

  return { group };
}
