// Farmland on screen (instruction.md step 10.1): each crop field drawn as a
// flat slab whose colour follows the season's crop stage, and the dirt track
// drawn from map data. A handful of instanced meshes, so the whole north end of
// the map costs a few draw calls. Data comes from /sim/farm.ts; this file only
// draws it. Three.js lives only in /client.
//
// Step 12.2: each field is bucketed by its 100 m chunk and streamed, so the
// farms only draw while the camera is north of town. A field has no cheaper
// proxy: its one slab already is the far view.
// Step 12.3: one atlas geometry per crop stage and a per-instance tint, so the
// season change is an instance-colour write instead of a material swap.
import * as THREE from 'three';
import type { Season } from '../../sim/clock.ts';
import type { CropStage, FarmField } from '../../sim/farm.ts';
import type { TownMap } from '../../sim/map.ts';
import {
  atlasCellForColour,
  atlasGeometry,
  setInstanceColour,
  townMaterial,
} from './palette.ts';
import type { ChunkStream } from './chunk-stream.ts';
import { chunkKey } from './chunk-stream.ts';

// The farmsteads' own ground slabs top out at 0.1, so a field has to float just
// above that to be seen at all.
const FIELD_Y = 0.13;
const TRACK_Y = 0.015;
const TRACK_COLOUR = 0x7a6242;

/** How a crop looks at each stage: bare soil, shoots, grown, ready to cut. */
const STAGE_COLOUR: Record<CropStage, number> = {
  bare: 0x6b5334,
  sprouting: 0x8a9a3c,
  growing: 0x445c33,
  harvest: 0xd9b44a,
};

export interface FarmMesh {
  group: THREE.Group;
  /** Re-colour the fields for a season (called when the season changes). */
  setSeason(season: Season): void;
}

export function createFarmMesh(
  fields: readonly FarmField[],
  map: TownMap,
  stageOf: (field: FarmField, season: Season) => CropStage,
  chunks?: ChunkStream,
): FarmMesh {
  const group = new THREE.Group();

  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const meshes: { field: FarmField; mesh: THREE.InstancedMesh }[] = [];
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();

  // One instanced slab per field, held inside its chunk's group so the whole
  // block of fields can unload at once.
  const byChunk = new Map<string, THREE.Group>();
  for (const field of fields) {
    const cx = (field.minX + field.maxX) / 2;
    const cz = (field.minZ + field.maxZ) / 2;
    const key = chunkKey(cx, cz);
    let chunkGroup = byChunk.get(key);
    if (!chunkGroup) {
      chunkGroup = new THREE.Group();
      byChunk.set(key, chunkGroup);
      group.add(chunkGroup);
    }
    const bare = STAGE_COLOUR.bare;
    const mesh = new THREE.InstancedMesh(
      atlasGeometry(geometry, atlasCellForColour(bare)),
      townMaterial,
      1,
    );
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    position.set(cx, FIELD_Y, cz);
    scale.set(field.maxX - field.minX, 0.04, field.maxZ - field.minZ);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(0, matrix);
    mesh.instanceMatrix.needsUpdate = true;
    setInstanceColour(mesh, 0, bare);
    // Tagged so the headless check can read the crop stage tint (step 12.3).
    mesh.userData.field = field.id;
    meshes.push({ field, mesh });
    chunkGroup.add(mesh);
  }

  // Dirt track along the farm lane (step 10.1), a brown strip from map data.
  for (const track of map.tracks) {
    const mesh = new THREE.InstancedMesh(
      atlasGeometry(geometry, atlasCellForColour(TRACK_COLOUR)),
      townMaterial,
      1,
    );
    position.set(track.cx, TRACK_Y, track.cz);
    scale.set(track.w, 0.04, track.h);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(0, matrix);
    mesh.instanceMatrix.needsUpdate = true;
    setInstanceColour(mesh, 0, TRACK_COLOUR);
    group.add(mesh);
  }

  if (chunks) {
    for (const [key, chunkGroup] of byChunk) chunks.add(key, chunkGroup);
  }

  function setSeason(season: Season): void {
    for (const { field, mesh } of meshes) {
      setInstanceColour(mesh, 0, STAGE_COLOUR[stageOf(field, season)]);
    }
  }

  return { group, setSeason };
}
