// Biscuit on screen (instruction.md step 8.7): a small low-poly dog from two
// instanced boxes (body + head) plus a tail. Visuals are skins over sim data —
// the pose comes from SimState.dog each tick, smoothed to 60 fps like the NPCs.
// Three.js lives only in /client.
import * as THREE from 'three';
import type { DogState } from '../../sim/dog.ts';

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
  // One material each, shared: two draw calls for the whole animal.
  const fur = new THREE.MeshLambertMaterial({ color: BODY_COLOUR });
  const dark = new THREE.MeshLambertMaterial({ color: DARK_COLOUR });
  const box = new THREE.BoxGeometry(1, 1, 1);

  const holder = new THREE.Group();
  const body = new THREE.Mesh(box, fur);
  body.scale.set(0.5 * SCALE, 0.34 * SCALE, 0.95 * SCALE);
  body.position.y = 0.36 * SCALE;
  const head = new THREE.Mesh(box, fur);
  head.scale.set(0.32 * SCALE, 0.3 * SCALE, 0.32 * SCALE);
  head.position.set(0, 0.5 * SCALE, 0.52 * SCALE);
  const legs = new THREE.Mesh(box, dark);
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
