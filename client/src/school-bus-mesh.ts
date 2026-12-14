// The school bus on screen (instruction.md step 10.2): one reusable group, moved
// along the side street from SimState.school.bus. A bus is a long yellow box with
// a window band and dark wheels — three meshes, not one per instance, because
// there is only ever one bus. Three.js lives only in /client.
// Step 12.3: every part shares the town's atlas material and is tinted per part.
import * as THREE from 'three';
import type { SchoolBusState } from '../../sim/school.ts';
import {
  atlasCellForColour,
  atlasGeometry,
  setInstanceColour,
  tintedMesh,
  townMaterial,
} from './palette.ts';

const LENGTH = 9;
const WIDTH = 2.4;
const HEIGHT = 2.6;
const WHEEL_RADIUS = 0.5;
const BODY_COLOUR = 0xd9b44a;
const GLASS_COLOUR = 0x9fc6d8;
const WHEEL_COLOUR = 0x3a3f47;

export interface SchoolBusMesh {
  group: THREE.Group;
  /** Place the bus for the latest state; hide it when it is in its yard. */
  update(bus: SchoolBusState): void;
  /** Ease toward the target each frame, like the cars. */
  smooth(dtSeconds: number): void;
}

export function createSchoolBusMesh(): SchoolBusMesh {
  const group = new THREE.Group();
  const body = tintedMesh(
    new THREE.BoxGeometry(WIDTH, HEIGHT, LENGTH),
    atlasCellForColour(BODY_COLOUR),
    BODY_COLOUR,
  );
  body.position.y = HEIGHT / 2 + WHEEL_RADIUS;
  group.add(body);

  // Window band, a thin box on each side so the bus reads at a distance.
  for (const side of [-1, 1]) {
    const band = tintedMesh(
      new THREE.BoxGeometry(0.06, 0.8, LENGTH * 0.78),
      atlasCellForColour(GLASS_COLOUR),
      GLASS_COLOUR,
    );
    band.position.set((side * WIDTH) / 2, 1.85, 0);
    group.add(band);
  }

  // Four wheels in one instanced mesh, so the whole bus is four draw calls.
  const wheels = new THREE.InstancedMesh(
    atlasGeometry(
      new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.3, 8),
      atlasCellForColour(WHEEL_COLOUR),
    ),
    townMaterial,
    4,
  );
  const wheelMatrix = new THREE.Matrix4();
  const wheelQuat = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 0, 1),
    Math.PI / 2,
  );
  const wheelPos = new THREE.Vector3();
  const unit = new THREE.Vector3(1, 1, 1);
  let w = 0;
  for (const x of [-WIDTH / 2, WIDTH / 2]) {
    for (const z of [-LENGTH / 2 + 1.6, LENGTH / 2 - 1.6]) {
      wheelPos.set(x, WHEEL_RADIUS, z);
      wheelMatrix.compose(wheelPos, wheelQuat, unit);
      wheels.setMatrixAt(w, wheelMatrix);
      setInstanceColour(wheels, w, WHEEL_COLOUR);
      w += 1;
    }
  }
  wheels.instanceMatrix.needsUpdate = true;
  group.add(wheels);
  group.visible = false;

  let targetX = 0;
  let targetZ = 0;
  let targetHeading = 0;
  let visible = false;

  function update(bus: SchoolBusState): void {
    targetX = bus.x;
    targetZ = bus.z;
    targetHeading = bus.heading;
    visible = bus.visible;
    group.visible = visible;
    if (!visible) return;
    // First placement snaps, so the bus never slides in from the origin.
    if (!Number.isFinite(group.position.x) || group.position.x === 0) {
      group.position.set(targetX, 0, targetZ);
      group.rotation.y = targetHeading;
    }
  }

  function smooth(dt: number): void {
    if (!visible) return;
    const k = 1 - Math.exp(-10 * dt);
    group.position.x += (targetX - group.position.x) * k;
    group.position.z += (targetZ - group.position.z) * k;
    let d = ((targetHeading - group.rotation.y + Math.PI) % (2 * Math.PI)) - Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    group.rotation.y += d * k;
  }

  return { group, update, smooth };
}
