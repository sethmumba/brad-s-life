import * as THREE from 'three';

const RADIUS = 0.3;
const LENGTH = 1.1; // straight part; total height = LENGTH + 2 * RADIUS = 1.7 m
const GROUND_CLEARANCE = 0.02; // avoids z-fighting with the ground plane

/** Distance from the ground to the capsule's centre, so it stands on it. */
export const CHARACTER_Y = LENGTH / 2 + RADIUS + GROUND_CLEARANCE;

// Placeholder body until Step 11.3 swaps in a low-poly human. The capsule mesh
// is centred on its origin, so y is half the total height to stand it on the
// ground; later movement code moves the mesh and y stays the same offset.
export function createCharacter(): THREE.Mesh {
  const geometry = new THREE.CapsuleGeometry(RADIUS, LENGTH, 4, 8);
  const material = new THREE.MeshLambertMaterial({ color: 0x2f6fd0 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = CHARACTER_Y;
  return mesh;
}
