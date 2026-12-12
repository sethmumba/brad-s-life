// Location-level crowd on screen (instruction.md step 9.1): one InstancedMesh
// for every materialised body, so any number of people costs one draw call.
// Bodies come from SimState.crowd.people, which the worker only fills near
// Alex; when he walks away the list empties and the instances hide.
// Three.js lives only in /client.
import * as THREE from 'three';
import type { CrowdPersonState } from '../../sim/crowd.ts';
import { CHARACTER_Y } from './character.ts';

const RADIUS = 0.26;
const LENGTH = 0.96;
/** Six clothing colours, matching the slots the sim hands out (0..5). */
export const CROWD_COLOURS = [0x7a6f92, 0x92725a, 0x5f8f7a, 0x8f5f66, 0x6b7d97, 0x9a8a5f];
const MAX = 64;

export interface CrowdMesh {
  group: THREE.Group;
  /** Retarget the instances from the latest state (6 Hz). */
  update(people: readonly CrowdPersonState[]): void;
  /** Count of bodies currently shown, for the stats/HUD. */
  visible(): number;
}

export function createCrowdMesh(): CrowdMesh {
  const group = new THREE.Group();
  const geometry = new THREE.CapsuleGeometry(RADIUS, LENGTH, 3, 6);
  const material = new THREE.MeshLambertMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  // One colour per instance, from the shared palette; set once, never again.
  const colour = new THREE.Color();
  for (let i = 0; i < MAX; i += 1) {
    colour.setHex(CROWD_COLOURS[i % CROWD_COLOURS.length]!);
    mesh.setColorAt(i, colour);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  group.add(mesh);

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let shown = 0;

  function update(people: readonly CrowdPersonState[]): void {
    const n = Math.min(people.length, MAX);
    for (let i = 0; i < n; i += 1) {
      const person = people[i]!;
      position.set(person.x, CHARACTER_Y, person.z);
      quaternion.setFromAxisAngle(up, person.heading);
      scale.set(1, 1, 1);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(i, matrix);
    }
    // Instances past `count` are not drawn, so walking away hides everyone.
    mesh.count = n;
    shown = n;
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { group, update, visible: () => shown };
}
