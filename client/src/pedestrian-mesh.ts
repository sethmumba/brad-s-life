// Tier-3 pedestrians on screen (instruction.md step 9.2): one InstancedMesh for
// every walking person near Alex, so any number of them costs one draw call.
// Positions come from SimState.pedestrians (6 Hz); each body is eased toward its
// target every frame so the walk reads smooth at 60 fps, like the NPCs.
// Three.js lives only in /client.
import * as THREE from 'three';
import type { PedestrianState } from '../../sim/pedestrians.ts';
import { CHARACTER_Y } from './character.ts';
import { CROWD_COLOURS } from './crowd-mesh.ts';

const RADIUS = 0.24;
const LENGTH = 0.92;
const MAX = 32;

/** Children read as children from a smaller body, at no geometry cost. */
function scaleFor(role: PedestrianState['role']): number {
  return role === 'schoolchild' ? 0.72 : 1;
}

interface Tracked {
  /** Latest target from the sim. */
  tx: number;
  tz: number;
  theading: number;
  /** Where the body is drawn this frame. */
  x: number;
  z: number;
  heading: number;
  scale: number;
}

export interface PedestrianMesh {
  group: THREE.Group;
  /** Retarget the instances from the latest state (6 Hz). */
  update(people: readonly PedestrianState[]): void;
  /** Ease every body toward its target each frame. */
  smooth(dtSeconds: number): void;
  /** Count of bodies currently shown, for checks and the HUD. */
  visible(): number;
}

export function createPedestrianMesh(): PedestrianMesh {
  const group = new THREE.Group();
  const geometry = new THREE.CapsuleGeometry(RADIUS, LENGTH, 3, 6);
  const material = new THREE.MeshLambertMaterial();
  const mesh = new THREE.InstancedMesh(geometry, material, MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  const colour = new THREE.Color();
  for (let i = 0; i < MAX; i += 1) {
    colour.setHex(CROWD_COLOURS[i % CROWD_COLOURS.length]!);
    mesh.setColorAt(i, colour);
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  group.add(mesh);

  const tracked = new Map<number, Tracked>();
  // The id occupying each instance slot this pass.
  const slotIds: number[] = [];
  let shown = 0;

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scaleVec = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  function update(people: readonly PedestrianState[]): void {
    const n = Math.min(people.length, MAX);
    slotIds.length = n;
    for (let i = 0; i < n; i += 1) {
      const person = people[i]!;
      slotIds[i] = person.id;
      const t = tracked.get(person.id);
      if (t) {
        t.tx = person.x;
        t.tz = person.z;
        t.theading = person.heading;
      } else {
        // First sighting: draw it where it already stands, no slide from origin.
        tracked.set(person.id, {
          tx: person.x,
          tz: person.z,
          theading: person.heading,
          x: person.x,
          z: person.z,
          heading: person.heading,
          scale: scaleFor(person.role),
        });
      }
    }
    // Forget anyone who left the pool (despawned or out of range).
    if (tracked.size > n) {
      const live = new Set(slotIds);
      for (const id of tracked.keys()) if (!live.has(id)) tracked.delete(id);
    }
    mesh.count = n;
    shown = n;
  }

  function smooth(dt: number): void {
    const k = 1 - Math.exp(-14 * dt);
    for (let i = 0; i < slotIds.length; i += 1) {
      const t = tracked.get(slotIds[i]!);
      if (!t) continue;
      t.x += (t.tx - t.x) * k;
      t.z += (t.tz - t.z) * k;
      let d = ((t.theading - t.heading + Math.PI) % (2 * Math.PI)) - Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      t.heading += d * k;
      position.set(t.x, CHARACTER_Y, t.z);
      quaternion.setFromAxisAngle(up, t.heading);
      scaleVec.set(t.scale, t.scale, t.scale);
      matrix.compose(position, quaternion, scaleVec);
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  return { group, update, smooth, visible: () => shown };
}
