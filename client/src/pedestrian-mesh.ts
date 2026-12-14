// Tier-3 pedestrians on screen (instruction.md steps 9.2, 11.3): one instanced
// human batch for every walking person near Alex, so any number of them costs
// one draw call and one shared shader. Positions come from SimState.pedestrians
// (6 Hz); each body is eased toward its target every frame so the walk reads
// smooth at 60 fps. Three.js lives only in /client.
import * as THREE from 'three';
import type { PedestrianState } from '../../sim/pedestrians.ts';
import { createHumanBatch } from './human-mesh.ts';
import type { HumanBatch } from './human-mesh.ts';
import { lookFor } from './human-rig.ts';

const MAX = 32;

/** Children read as children from a smaller body, at no geometry cost. */
function scaleFor(role: PedestrianState['role']): number {
  return role === 'schoolchild' ? 0.72 : 1;
}

/** A stable per-person phase, so a crowd never marches in lockstep. */
function phaseFor(id: number): number {
  return ((id * 0.6180339887) % 1 + 1) % 1;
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
  moving: boolean;
  /** Metres walked, to phase the walk clip. */
  stride: number;
  /** Where the previous slot's clip handed over. */
  blend: number;
  wasMoving: boolean;
  phase: number;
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
  const batch: HumanBatch = createHumanBatch(MAX);
  const mesh = batch.mesh;
  group.add(mesh);

  const tracked = new Map<number, Tracked>();
  // The id occupying each instance slot this pass.
  const slotIds: number[] = [];
  let shown = 0;

  function update(people: readonly PedestrianState[]): void {
    const n = Math.min(people.length, MAX);
    slotIds.length = n;
    for (let i = 0; i < n; i += 1) {
      const person = people[i]!;
      slotIds[i] = person.id;
      let t = tracked.get(person.id);
      if (!t) {
        // First sighting: draw it where it already stands, no slide from origin.
        t = {
          tx: person.x,
          tz: person.z,
          theading: person.heading,
          x: person.x,
          z: person.z,
          heading: person.heading,
          scale: scaleFor(person.role),
          moving: person.moving,
          stride: 0,
          blend: 1,
          wasMoving: person.moving,
          phase: phaseFor(person.id),
        };
        tracked.set(person.id, t);
        batch.setLook(i, lookFor(person.id));
        batch.setInstance(i, t.x, t.z, t.heading, t.scale);
        batch.setAnim(i, person.moving ? 'walk' : 'idle', t.phase);
      } else {
        t.tx = person.x;
        t.tz = person.z;
        t.theading = person.heading;
        t.moving = person.moving;
      }
    }
    // Forget anyone who left the pool (despawned or out of range).
    if (tracked.size > n) {
      const live = new Set(slotIds);
      for (const id of tracked.keys()) if (!live.has(id)) tracked.delete(id);
    }
    mesh.visible = n > 0;
    batch.setCount(n);
    shown = n;
  }

  function smooth(dt: number): void {
    const k = 1 - Math.exp(-14 * dt);
    for (let i = 0; i < slotIds.length; i += 1) {
      const t = tracked.get(slotIds[i]!);
      if (!t) continue;
      const lastX = t.x;
      const lastZ = t.z;
      t.x += (t.tx - t.x) * k;
      t.z += (t.tz - t.z) * k;
      let d = ((t.theading - t.heading + Math.PI) % (2 * Math.PI)) - Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      t.heading += d * k;

      // The clip follows whether the body actually moved this frame, so a
      // pedestrian waiting at a light stands still instead of moonwalking.
      const moved = Math.hypot(t.x - lastX, t.z - lastZ);
      const walking = moved > 0.003;
      if (walking) {
        t.stride = (t.stride + moved / 1.4) % 1;
        t.phase = t.stride;
      } else {
        t.phase = (t.phase + dt * 0.5) % 1;
      }
      if (walking !== t.wasMoving) {
        t.wasMoving = walking;
        t.blend = 0;
      }
      if (t.blend < 1) t.blend = Math.min(1, t.blend + dt * 5);
      const clip = walking ? 'walk' : 'idle';
      batch.setAnim(
        i,
        clip,
        t.phase,
        walking ? 'idle' : 'walk',
        t.phase,
        t.blend,
      );
      batch.setInstance(i, t.x, t.z, t.heading, t.scale);
    }
    if (slotIds.length > 0) batch.upload();
  }

  return { group, update, smooth, visible: () => shown };
}
