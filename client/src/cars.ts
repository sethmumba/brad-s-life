// Renders the rule-based traffic (sim/traffic.ts) as instanced low-poly cars.
// One body box and one cabin box per car, two instanced meshes for the whole
// fleet, updated in place each frame. Three.js lives only in /client.
import * as THREE from 'three';
import type { CarSnapshot } from '../../sim/traffic.ts';
import { CAR_LENGTH } from '../../sim/traffic.ts';
import { materialFor } from './palette.ts';

const CAR_WIDTH = 1.8;
const BODY_HEIGHT = 0.7;
const CABIN_HEIGHT = 0.55;

/** A few body colours, assigned per car so the fleet is not one grey blob. */
const BODY_COLOURS = [0xc84a3c, 0x3d6fa8, 0xe6dcc4, 0x5f8f4e, 0x8d5b46];

export interface CarFleet {
  group: THREE.Group;
  /** Draw the first `count` snapshots (the scratch array can be longer). */
  update(snapshots: readonly CarSnapshot[], count?: number): void;
}

export function createCarFleet(count: number): CarFleet {
  const group = new THREE.Group();
  const bodyGeometry = new THREE.BoxGeometry(CAR_WIDTH, BODY_HEIGHT, CAR_LENGTH);
  const cabinGeometry = new THREE.BoxGeometry(CAR_WIDTH * 0.85, CABIN_HEIGHT, CAR_LENGTH * 0.45);

  // One mesh per colour, so body colours are buckets rather than materials.
  const byColour = new Map<number, THREE.InstancedMesh>();
  for (const colour of BODY_COLOURS) {
    byColour.set(
      colour,
      new THREE.InstancedMesh(bodyGeometry, materialFor(colour), count),
    );
  }
  const cabins = new THREE.InstancedMesh(
    cabinGeometry,
    materialFor(0x9fc6d8),
    count,
  );
  for (const mesh of byColour.values()) {
    mesh.frustumCulled = false; // one instance moves across the map; a static bound would cull it
    group.add(mesh);
  }
  cabins.frustumCulled = false;
  group.add(cabins);

  const scratchPos = new THREE.Vector3();
  const scratchQuat = new THREE.Quaternion();
  const scratchScale = new THREE.Vector3(1, 1, 1);
  const scratchMatrix = new THREE.Matrix4();
  const yAxis = new THREE.Vector3(0, 1, 0);
  // Per-colour counters, so each bucket's instances pack from 0.
  const filled = new Map<number, number>();

  function update(snapshots: readonly CarSnapshot[], count = snapshots.length): void {
    filled.clear();
    const drawn = Math.min(count, snapshots.length);
    for (let i = 0; i < drawn; i += 1) {
      const car = snapshots[i]!;
      const colourIndex = car.id % BODY_COLOURS.length;
      const colour = BODY_COLOURS[colourIndex]!;
      const mesh = byColour.get(colour)!;
      const slot = filled.get(colour) ?? 0;
      filled.set(colour, slot + 1);

      scratchQuat.setFromAxisAngle(yAxis, car.heading);

      scratchPos.set(car.x, BODY_HEIGHT / 2 + 0.05, car.z);
      scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
      mesh.setMatrixAt(slot, scratchMatrix);

      scratchPos.set(car.x, BODY_HEIGHT + CABIN_HEIGHT / 2, car.z);
      scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
      cabins.setMatrixAt(car.id, scratchMatrix);
    }
    for (const [colour, mesh] of byColour) {
      mesh.count = filled.get(colour) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    cabins.count = drawn;
    cabins.instanceMatrix.needsUpdate = true;
  }

  return { group, update };
}
