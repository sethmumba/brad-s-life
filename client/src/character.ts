import * as THREE from 'three';

const RADIUS = 0.3;
const LENGTH = 1.1; // straight part; total height = LENGTH + 2 * RADIUS = 1.7 m
const GROUND_CLEARANCE = 0.02; // avoids z-fighting with the ground plane

/** Distance from the ground to the capsule's centre, so it stands on it. */
export const CHARACTER_Y = LENGTH / 2 + RADIUS + GROUND_CLEARANCE;

// Procedural motion, no animation system: the capsule bobs and leans while it
// walks and breathes while idle, so the two states look different for ~nothing.
/** Metres of travel per whole bob cycle. */
export const BOB_STRIDE_M = 1.4;
const BOB_HEIGHT = 0.05; // metres
const LEAN = 0.1; // radians forward lean while walking
const BREATH = 0.012; // metres, idle only

export interface Character {
  group: THREE.Group;
  /** dt in real seconds; distanceMoved in metres since the last frame. */
  update(dtSeconds: number, moving: boolean, distanceMoved: number): void;
}

export function createCharacter(): Character {
  const geometry = new THREE.CapsuleGeometry(RADIUS, LENGTH, 4, 8);
  const material = new THREE.MeshLambertMaterial({ color: 0x2f6fd0 });
  const body = new THREE.Mesh(geometry, material);
  body.position.y = CHARACTER_Y;

  // A parent group carries position + heading; the body child carries bob/lean.
  const group = new THREE.Group();
  group.add(body);

  let phase = 0;
  let lean = 0; // damped, so stopping settles instead of snapping upright
  let idleTime = 0;

  function update(dt: number, moving: boolean, distanceMoved: number): void {
    if (moving && distanceMoved > 0) {
      // Clamp a teleport (a long frame) so the phase cannot jump wildly.
      phase += (Math.min(distanceMoved, 2) / BOB_STRIDE_M) * Math.PI * 2;
      if (phase > Math.PI * 2) phase %= Math.PI * 2;
    }
    idleTime += dt;

    const targetLean = moving ? LEAN : 0;
    lean += (targetLean - lean) * (1 - Math.exp(-12 * dt));

    // One bob per stride; idle uses a slow breath instead.
    const bob = moving
      ? BOB_HEIGHT * Math.abs(Math.sin(phase))
      : BREATH * Math.sin(idleTime * 2);
    body.position.y = CHARACTER_Y + bob;
    body.rotation.x = lean;
  }

  return { group, update };
}
