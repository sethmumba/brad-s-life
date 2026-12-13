// The hills on screen (instruction.md step 10.5): low-poly cones for the
// slopes, two InstancedMeshes for the whole forest (trunks and canopies) and a
// flat slab for the river. Shapes and positions come from /sim/outdoors.ts, so
// nothing here decides where anything is. Three.js lives only in /client.
import * as THREE from 'three';
import type { Outdoors, Tree } from '../../sim/outdoors.ts';
import { materialFor } from './palette.ts';

const RIVER_Y = 0.05;

export interface OutdoorsMesh {
  group: THREE.Group;
  /** Trees and hills currently drawn, for checks and the HUD. */
  readonly treeCount: number;
}

export function createOutdoorsMesh(outdoors: Outdoors): OutdoorsMesh {
  const group = new THREE.Group();

  // Hills: one shared cone geometry, scaled per hill. A cone is four faces at
  // low segment counts, which is all a stylised slope needs.
  const hillGeometry = new THREE.ConeGeometry(1, 1, 7, 1);
  const hillMaterial = materialFor(0x445c33);
  for (const hill of outdoors.hills) {
    const mesh = new THREE.Mesh(hillGeometry, hillMaterial);
    mesh.position.set(hill.x, hill.height / 2, hill.z);
    mesh.scale.set(hill.radius, hill.height, hill.radius);
    group.add(mesh);
  }

  // Forest: a trunk and a canopy per tree, instanced so the whole wood is two
  // draw calls whatever its size.
  group.add(
    instancedTrees(outdoors.trees, new THREE.BoxGeometry(0.35, 2.2, 0.35), 1.1, 0x7c5738),
    instancedTrees(outdoors.trees, new THREE.ConeGeometry(1, 2.4, 5, 1), 2.5, 0x445c33),
  );

  // River: flat slabs at water level, drawn above the ground plane.
  const water = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 0.12, 1),
    materialFor(0x5170b0),
    outdoors.river.length,
  );
  const matrix = new THREE.Matrix4();
  outdoors.river.forEach((r, i) => {
    matrix.makeScale(r.w, 1, r.h);
    matrix.setPosition(r.cx, RIVER_Y, r.cz);
    water.setMatrixAt(i, matrix);
  });
  water.instanceMatrix.needsUpdate = true;
  group.add(water);

  return { group, treeCount: outdoors.trees.length };
}

function instancedTrees(
  trees: readonly Tree[],
  geometry: THREE.BufferGeometry,
  lift: number,
  colour: number,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, materialFor(colour), trees.length);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  for (let i = 0; i < trees.length; i += 1) {
    const tree = trees[i]!;
    position.set(tree.x, lift * tree.scale, tree.z);
    scale.set(tree.scale, tree.scale, tree.scale);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(i, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}
