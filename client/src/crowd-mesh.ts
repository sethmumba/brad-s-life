// Location-level crowd on screen (instruction.md steps 9.1, 11.3): one
// instanced human batch for every materialised body, so any number of people
// costs one draw call. Bodies come from SimState.crowd.people, which the worker
// only fills near Alex; when he walks away the list empties and the instances
// hide. Three.js lives only in /client.
import * as THREE from 'three';
import type { CrowdPersonState } from '../../sim/crowd.ts';
import { createHumanBatch } from './human-mesh.ts';
import type { HumanBatch } from './human-mesh.ts';
import { lookFor } from './human-rig.ts';

/** Six clothing colours, matching the slots the sim hands out (0..5). */
export const CROWD_COLOURS = [0x7a6f92, 0x92725a, 0x5f8f7a, 0x8f5f66, 0x6b7d97, 0x9a8a5f];
const MAX = 64;

/** A stand-in idle phase per body, so a crowd is not one breathing person. */
function phaseFor(colour: number, index: number): number {
  return ((colour * 0.37 + index * 0.618) % 1 + 1) % 1;
}

export interface CrowdMesh {
  group: THREE.Group;
  /** Retarget the instances from the latest state (6 Hz). */
  update(people: readonly CrowdPersonState[]): void;
  /** Count of bodies currently shown, for the stats/HUD. */
  visible(): number;
}

export function createCrowdMesh(): CrowdMesh {
  const group = new THREE.Group();
  const batch: HumanBatch = createHumanBatch(MAX);
  const mesh = batch.mesh;
  group.add(mesh);

  // Lazy per-slot setup: a body keeps its look while its slot keeps its owner.
  // Compared field by field, so the 6 Hz update allocates no strings.
  const ownerAt: { locationId: string | null; colour: number }[] = Array.from(
    { length: MAX },
    () => ({ locationId: null, colour: -1 }),
  );
  let shown = 0;

  function update(people: readonly CrowdPersonState[]): void {
    const n = Math.min(people.length, MAX);
    for (let i = 0; i < n; i += 1) {
      const person = people[i]!;
      const owner = ownerAt[i]!;
      // A crowd body barely moves, so the slot is retargeted only on change.
      if (owner.locationId !== person.locationId || owner.colour !== person.colour) {
        owner.locationId = person.locationId;
        owner.colour = person.colour;
        batch.setLook(i, {
          ...lookFor(person.locationId + person.colour),
          shirt: CROWD_COLOURS[person.colour % CROWD_COLOURS.length]!,
        });
        batch.setAnim(i, 'idle', phaseFor(person.colour, i) / 2);
      }
      batch.setInstance(i, person.x, person.z, person.heading, 1);
    }
    // Instances past `count` are not drawn, so walking away hides everyone.
    mesh.visible = n > 0;
    batch.setCount(n);
    if (n > 0) batch.upload();
    shown = n;
  }

  return { group, update, visible: () => shown };
}
