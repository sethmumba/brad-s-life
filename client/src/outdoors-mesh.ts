// The hills on screen (instruction.md step 10.5): low-poly cones for the
// slopes, two InstancedMeshes for the whole forest (trunks and canopies) and a
// flat slab for the river. Shapes and positions come from /sim/outdoors.ts, so
// nothing here decides where anything is. Three.js lives only in /client.
//
// Step 12.2: hills, forest and river are bucketed by their 100 m chunk and
// streamed with a far proxy (one canopy-coloured slab per chunk), so the forest
// costs nothing until the camera is near the hills.
import * as THREE from 'three';
import type { Outdoors, Tree } from '../../sim/outdoors.ts';
import type { Season } from '../../sim/clock.ts';
import { SEASON_LOOK } from '../../sim/calendar.ts';
import { materialFor } from './palette.ts';
import type { ChunkStream } from './chunk-stream.ts';
import { chunkKey } from './chunk-stream.ts';

const RIVER_Y = 0.05;
/** Rough canopy-top height of a far tree block, metres. */
const FAR_CANOPY_Y = 3;

export interface OutdoorsMesh {
  group: THREE.Group;
  /** Trees and hills currently drawn, for checks and the HUD. */
  readonly treeCount: number;
  /** Re-tint the forest canopy for the season (step 10.7). */
  setSeason(season: Season): void;
}

export function createOutdoorsMesh(outdoors: Outdoors, chunks?: ChunkStream): OutdoorsMesh {
  const group = new THREE.Group();

  // Bucket hills and trees by chunk, so the forest can unload as one unit.
  const treesByChunk = new Map<string, Tree[]>();
  for (const tree of outdoors.trees) {
    const key = chunkKey(tree.x, tree.z);
    const list = treesByChunk.get(key);
    if (list) list.push(tree);
    else treesByChunk.set(key, [tree]);
  }
  const hillsByChunk = new Map<string, typeof outdoors.hills[number][]>();
  for (const hill of outdoors.hills) {
    const key = chunkKey(hill.x, hill.z);
    const list = hillsByChunk.get(key);
    if (list) list.push(hill);
    else hillsByChunk.set(key, [hill]);
  }

  // One shared cone geometry, scaled per hill, shared by every hill chunk.
  const hillGeometry = new THREE.ConeGeometry(1, 1, 7, 1);
  const hillMaterial = materialFor(0x445c33);

  const chunkKeys = new Set([...treesByChunk.keys(), ...hillsByChunk.keys()]);
  const canopies: THREE.InstancedMesh[] = [];
  for (const key of chunkKeys) {
    const chunkGroup = new THREE.Group();
    for (const hill of hillsByChunk.get(key) ?? []) {
      const mesh = new THREE.Mesh(hillGeometry, hillMaterial);
      mesh.position.set(hill.x, hill.height / 2, hill.z);
      mesh.scale.set(hill.radius, hill.height, hill.radius);
      chunkGroup.add(mesh);
    }
    const trees = treesByChunk.get(key) ?? [];
    if (trees.length > 0) {
      const canopy = instancedTrees(
        trees,
        new THREE.ConeGeometry(1, 2.4, 5, 1),
        2.5,
        SEASON_LOOK.spring.canopy,
      );
      canopies.push(canopy);
      chunkGroup.add(
        instancedTrees(trees, new THREE.BoxGeometry(0.35, 2.2, 0.35), 1.1, 0x7c5738),
        canopy,
      );
    }
    group.add(chunkGroup);
    if (chunks) chunks.add(key, chunkGroup, trees.length > 0 ? farForest(trees) : null);
  }

  // River: flat slabs at water level, drawn above the ground plane. One slab
  // list, one draw call; the river is a single narrow strip and stays cheap.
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

  // The palette caches materials, so each canopy chunk gets its own copy: the
  // season tint must not recolour every other cone in the town.
  const canopyMaterials = canopies.map((canopy) => {
    const material = (canopy.material as THREE.MeshLambertMaterial).clone();
    canopy.material = material;
    return material;
  });

  function setSeason(season: Season): void {
    for (const material of canopyMaterials) {
      material.color.setHex(SEASON_LOOK[season].canopy);
    }
  }

  return { group, treeCount: outdoors.trees.length, setSeason };
}

/** One canopy-coloured slab over a chunk's trees, for the far view. */
function farForest(trees: readonly Tree[]): THREE.Group {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const tree of trees) {
    minX = Math.min(minX, tree.x);
    maxX = Math.max(maxX, tree.x);
    minZ = Math.min(minZ, tree.z);
    maxZ = Math.max(maxZ, tree.z);
  }
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    materialFor(SEASON_LOOK.spring.canopy),
    1,
  );
  const position = new THREE.Vector3((minX + maxX) / 2, FAR_CANOPY_Y, (minZ + maxZ) / 2);
  const scale = new THREE.Vector3(Math.max(maxX - minX, 2), 2, Math.max(maxZ - minZ, 2));
  mesh.setMatrixAt(0, new THREE.Matrix4().compose(position, new THREE.Quaternion(), scale));
  mesh.instanceMatrix.needsUpdate = true;
  const group = new THREE.Group();
  group.add(mesh);
  return group;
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
