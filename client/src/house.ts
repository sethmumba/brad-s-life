// Renders a building from its headless box data (sim/home.ts, sim/office.ts,
// sim/district.ts). Instanced per atlas cell so a whole building is a handful of
// draw calls. Every box shares one atlas material and is tinted per instance,
// so the whole town costs one material rather than one per colour
// (CLAUDE.md §5). Three.js lives only in /client.
//
// Step 12.2 adds chunk streaming: boxes are bucketed by the 100 m square they
// sit in, and each square also gets one flat far proxy slab. Distant squares
// swap to the proxy (one draw call) and far ones stop drawing at all.
// Step 12.3 adds the atlas: the per-colour buckets became per-cell buckets with
// per-instance tints, and the far proxy is a single tinted instance.
import * as THREE from 'three';
import type { HouseBox } from '../../sim/home.ts';
import {
  atlasCellForColour,
  atlasGeometry,
  setInstanceColour,
  tintedMesh,
  townMaterial,
} from './palette.ts';
import type { ChunkStream } from './chunk-stream.ts';
import { chunkKey } from './chunk-stream.ts';

export interface BuildingMesh {
  group: THREE.Group;
}

const unitBox = new THREE.BoxGeometry(1, 1, 1);

const scratchPosition = new THREE.Vector3();
const scratchScale = new THREE.Vector3();
const scratchQuat = new THREE.Quaternion();
const scratchMatrix = new THREE.Matrix4();

/** Height of a far proxy slab, metres: the wall height, roughly. */
const FAR_PROXY_HEIGHT = 2.8;

export function createBuildingMesh(
  boxes: readonly HouseBox[],
  chunks?: ChunkStream,
): BuildingMesh {
  const group = new THREE.Group();

  // Bucket by chunk, then by atlas cell: one InstancedMesh per (chunk, cell)
  // keeps draw calls low and lets a chunk be hidden on its own.
  const byChunk = new Map<string, HouseBox[]>();
  for (const b of boxes) {
    const key = chunkKey(b.x, b.z);
    const list = byChunk.get(key);
    if (list) list.push(b);
    else byChunk.set(key, [b]);
  }

  for (const [key, list] of byChunk) {
    const chunkGroup = new THREE.Group();
    const byCell = new Map<number, HouseBox[]>();
    for (const b of list) {
      const cell = atlasCellForColour(b.colour);
      const bucket = byCell.get(cell);
      if (bucket) bucket.push(b);
      else byCell.set(cell, [b]);
    }
    for (const [cell, cellBoxes] of byCell) {
      const mesh = new THREE.InstancedMesh(
        atlasGeometry(unitBox, cell),
        townMaterial,
        cellBoxes.length,
      );
      for (let i = 0; i < cellBoxes.length; i += 1) {
        const b = cellBoxes[i]!;
        scratchPosition.set(b.x, b.y, b.z);
        scratchScale.set(b.w, b.h, b.d);
        scratchMatrix.compose(scratchPosition, scratchQuat, scratchScale);
        mesh.setMatrixAt(i, scratchMatrix);
        setInstanceColour(mesh, i, b.colour);
      }
      mesh.instanceMatrix.needsUpdate = true;
      chunkGroup.add(mesh);
    }
    group.add(chunkGroup);
    if (chunks) chunks.add(key, chunkGroup, farProxy(list));
  }

  // A building drawn without a stream (the interiors load on approach) has no
  // LOD: it is only ever built while the camera is near it.
  return { group };
}

/**
 * One slab per chunk standing in for the real detail at distance. Colour comes
 * from the wall boxes where there are any, so a far farmyard still reads warm.
 */
function farProxy(boxes: readonly HouseBox[]): THREE.Group | null {
  const walls = boxes.filter((b) => b.kind === 'wall');
  const source = walls.length > 0 ? walls : boxes;
  if (source.length === 0) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const b of source) {
    minX = Math.min(minX, b.x - b.w / 2);
    maxX = Math.max(maxX, b.x + b.w / 2);
    minZ = Math.min(minZ, b.z - b.d / 2);
    maxZ = Math.max(maxZ, b.z + b.d / 2);
  }
  const proxyBox = source[0]!;
  const mesh = tintedMesh(
    unitBox,
    atlasCellForColour(proxyBox.colour),
    proxyBox.colour,
  );
  scratchPosition.set((minX + maxX) / 2, FAR_PROXY_HEIGHT / 2, (minZ + maxZ) / 2);
  scratchScale.set(maxX - minX, FAR_PROXY_HEIGHT, maxZ - minZ);
  scratchMatrix.compose(scratchPosition, scratchQuat, scratchScale);
  mesh.setMatrixAt(0, scratchMatrix);
  mesh.instanceMatrix.needsUpdate = true;
  const proxy = new THREE.Group();
  proxy.add(mesh);
  return proxy;
}
