// Traffic lights and zebra crossings (sim data in /sim/signals.ts and /sim/map.ts).
// One instanced head per approach, coloured from the same signal function the
// cars obey, so what you see is what they see. Three.js 0.187: instance colours
// per head, one draw call for every light in town.
// Step 12.3: heads share the town's glow material, poles and stripes share its
// lit atlas material, all tinted per instance — no materials of their own.
import * as THREE from 'three';
import type { LaneJunction } from '../../sim/lanes.ts';
import { junctionSignals } from '../../sim/signals.ts';
import {
  atlasCellForColour,
  atlasGeometry,
  glowMaterial,
  setInstanceColour,
  townMaterial,
} from './palette.ts';

const POLE_HEIGHT = 3;
const HEAD_RADIUS = 0.22;
const POLE_COLOUR = 0x39404a;
const STRIPE_COLOUR = 0xf2f0e6;

const GREEN = 0x3ddc6a;
const RED = 0xff4b3d;

export interface TrafficLightView {
  group: THREE.Group;
  update(clock: { hour: number; minute: number; second: number }): void;
}

/** White stripes on every crossing edge, so a zebra crossing reads as one. */
export function createZebraStripes(
  crossings: readonly { ax: number; az: number; bx: number; bz: number; width: number }[],
): THREE.InstancedMesh {
  const STRIPE_GAP = 0.9;
  const STRIPE_WIDTH = 0.45;
  const stripes: { x: number; z: number; angle: number; length: number }[] = [];
  for (const c of crossings) {
    const dx = c.bx - c.ax;
    const dz = c.bz - c.az;
    const length = Math.hypot(dx, dz);
    if (length < 0.5) continue;
    const ux = dx / length;
    const uz = dz / length;
    const angle = Math.atan2(dx, dz);
    // Walk along the crossing, laying a stripe across the road each step.
    for (let t = STRIPE_GAP / 2; t < length; t += STRIPE_GAP) {
      stripes.push({
        x: c.ax + ux * t,
        z: c.az + uz * t,
        angle,
        length: c.width,
      });
    }
  }
  const geometry = new THREE.BoxGeometry(STRIPE_WIDTH, 0.02, 1);
  const mesh = new THREE.InstancedMesh(
    atlasGeometry(geometry, atlasCellForColour(STRIPE_COLOUR)),
    townMaterial,
    stripes.length,
  );
  mesh.frustumCulled = false;
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const matrix = new THREE.Matrix4();
  const yAxis = new THREE.Vector3(0, 1, 0);
  stripes.forEach((s, i) => {
    pos.set(s.x, 0.08, s.z);
    quat.setFromAxisAngle(yAxis, s.angle + Math.PI / 2);
    scale.set(1, 1, s.length);
    matrix.compose(pos, quat, scale);
    mesh.setMatrixAt(i, matrix);
    setInstanceColour(mesh, i, STRIPE_COLOUR);
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

export function createTrafficLights(junctions: readonly LaneJunction[]): TrafficLightView {
  const group = new THREE.Group();

  const approaches = junctions.flatMap((j) =>
    Object.keys(j.approaches).map((nodeId) => ({ junction: j, nodeId })),
  );
  const count = approaches.length;

  const poleGeometry = new THREE.CylinderGeometry(0.06, 0.08, POLE_HEIGHT, 5);
  const poles = new THREE.InstancedMesh(
    atlasGeometry(poleGeometry, atlasCellForColour(POLE_COLOUR)),
    townMaterial,
    count,
  );
  poles.frustumCulled = false;

  // The lamp itself: a small sphere on top of the pole, one instance-coloured
  // head per approach so green/red flips without touching materials.
  const lampGeometry = new THREE.SphereGeometry(HEAD_RADIUS, 6, 4);
  const lamps = new THREE.InstancedMesh(lampGeometry, glowMaterial, count);
  lamps.name = 'signal-lamps';
  lamps.frustumCulled = false;
  for (let i = 0; i < count; i += 1) {
    setInstanceColour(lamps, i, GREEN);
    setInstanceColour(poles, i, POLE_COLOUR);
  }

  const scratchPos = new THREE.Vector3();
  const scratchQuat = new THREE.Quaternion();
  const scratchScale = new THREE.Vector3(1, 1, 1);
  const scratchMatrix = new THREE.Matrix4();

  approaches.forEach(({ nodeId }, i) => {
    // The lane node id is "x,z"; the sign sits just outside the lane.
    const [x, z] = nodeId.split(',').map(Number);
    scratchPos.set(x! + 0.9, POLE_HEIGHT / 2, z! + 0.9);
    scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
    poles.setMatrixAt(i, scratchMatrix);

    scratchPos.set(x! + 0.9, POLE_HEIGHT, z! + 0.9);
    scratchMatrix.compose(scratchPos, scratchQuat, scratchScale);
    lamps.setMatrixAt(i, scratchMatrix);
  });
  poles.instanceMatrix.needsUpdate = true;
  lamps.instanceMatrix.needsUpdate = true;

  let lastSignature = '';

  function update(clock: { hour: number; minute: number; second: number }): void {
    const signals = junctions.map((j) => junctionSignals(j, clock));
    // Only touch instance colours when a light actually changes: the sim runs
    // at 6 Hz, the renderer at 60.
    const signature = signals.map((s) => Object.values(s).join('')).join('|');
    if (signature === lastSignature) return;
    lastSignature = signature;

    let i = 0;
    for (const signalRecord of signals) {
      for (const signal of Object.values(signalRecord)) {
        setInstanceColour(lamps, i, signal === 'green' ? GREEN : RED);
        i += 1;
      }
    }
  }

  group.add(poles, lamps);
  return { group, update };
}
