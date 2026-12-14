// Biscuit on screen (instruction.md step 8.7): a small low-poly dog from two
// instanced boxes (body + head) plus a tail. Visuals are skins over sim data —
// the pose comes from SimState.dog each tick, smoothed to 60 fps like the NPCs.
// Three.js lives only in /client.
// Step 12.3: the three boxes share the town's atlas material and are tinted per
// mesh, so the dog adds no material.
import * as THREE from 'three';
import type { DogState } from '../../sim/dog.ts';
import { atlasCellForColour, tintedMesh } from './palette.ts';

const BODY_COLOUR = 0x9a6b3c;
const DARK_COLOUR = 0x5a3f24;
const SCALE = 0.7;

export interface DogMesh {
  group: THREE.Group;
  update(dog: DogState): void;
  smooth(dtSeconds: number): void;
}

export function createDogMesh(): DogMesh {
  const group = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const furCell = atlasCellForColour(BODY_COLOUR);
  const darkCell = atlasCellForColour(DARK_COLOUR);

  const holder = new THREE.Group();
  const body = tintedMesh(box, furCell, BODY_COLOUR);
  body.scale.set(0.5 * SCALE, 0.34 * SCALE, 0.95 * SCALE);
  body.position.y = 0.36 * SCALE;
  const head = tintedMesh(box, furCell, BODY_COLOUR);
  head.scale.set(0.32 * SCALE, 0.3 * SCALE, 0.32 * SCALE);
  head.position.set(0, 0.5 * SCALE, 0.52 * SCALE);
  const legs = tintedMesh(box, darkCell, DARK_COLOUR);
  legs.scale.set(0.44 * SCALE, 0.2 * SCALE, 0.8 * SCALE);
  legs.position.y = 0.09 * SCALE;
  holder.add(body, head, legs);
  group.add(holder);

  const target = { x: 0, z: 0, heading: 0 };
  let placed = false;
  let bob = 0;

  function update(dog: DogState): void {
    target.x = dog.x;
    target.z = dog.z;
    target.heading = dog.heading;
    if (!placed) {
      placed = true;
      holder.position.set(dog.x, 0, dog.z);
      holder.rotation.y = dog.heading;
    }
  }

  function smooth(dt: number): void {
    if (!placed) return;
    const k = 1 - Math.exp(-16 * dt);
    holder.position.x += (target.x - holder.position.x) * k;
    holder.position.z += (target.z - holder.position.z) * k;
    let d = ((target.heading - holder.rotation.y + Math.PI) % (2 * Math.PI)) - Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    holder.rotation.y += d * k;
    // A trot reads from a small vertical bob while Biscuit is moving.
    bob += dt * 14;
    holder.position.y = Math.abs(Math.sin(bob)) * 0.06;
  }

  return { group, update, smooth };
}
