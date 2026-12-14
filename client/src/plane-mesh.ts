// Aircraft on the runway (instruction.md step 10.3): one reusable group per
// plane in SimState.planes, moved along the runway from the sim's timetable.
// There are never many aircraft on the ground, so two groups are created once
// and hidden when there are fewer flights due. Three.js lives only in /client.
// Step 12.3: the parts share the town's one atlas material and are tinted per
// mesh, so an aircraft adds no material.
import * as THREE from 'three';
import type { AirportPlaneState } from '../../sim/airport.ts';
import { atlasCellForColour, tintedMesh } from './palette.ts';

const FUSELAGE_LENGTH = 14;
const FUSELAGE_RADIUS = 1.5;
const WING_SPAN = 13;

const BODY_COLOUR = 0xe6dcc4;
const WING_COLOUR = 0xa9b0b8;
const STRIPE_COLOUR = 0x5170b0;

export interface PlaneMesh {
  group: THREE.Group;
  /** Place the aircraft for the latest state; hide any spare groups. */
  update(planes: readonly AirportPlaneState[]): void;
  /** Ease toward the target each frame, like the cars. */
  smooth(dtSeconds: number): void;
}

/** One aircraft group: fuselage, wings, tail and a cabin stripe. */
function createPlane(): THREE.Group {
  const plane = new THREE.Group();

  const body = tintedMesh(
    new THREE.CylinderGeometry(FUSELAGE_RADIUS, FUSELAGE_RADIUS * 0.6, FUSELAGE_LENGTH, 8),
    atlasCellForColour(BODY_COLOUR),
    BODY_COLOUR,
  );
  // Cylinder lies along Y by default; lay it along the runway (X).
  body.rotation.z = Math.PI / 2;
  body.position.y = FUSELAGE_RADIUS + 0.6;
  plane.add(body);

  const nose = tintedMesh(
    new THREE.SphereGeometry(FUSELAGE_RADIUS, 8, 6),
    atlasCellForColour(BODY_COLOUR),
    BODY_COLOUR,
  );
  nose.position.set(FUSELAGE_LENGTH / 2, FUSELAGE_RADIUS + 0.6, 0);
  plane.add(nose);

  const wing = tintedMesh(
    new THREE.BoxGeometry(2.4, 0.3, WING_SPAN),
    atlasCellForColour(WING_COLOUR),
    WING_COLOUR,
  );
  wing.position.y = FUSELAGE_RADIUS + 0.5;
  plane.add(wing);

  const tail = tintedMesh(
    new THREE.BoxGeometry(0.3, 2.2, 4),
    atlasCellForColour(STRIPE_COLOUR),
    STRIPE_COLOUR,
  );
  tail.position.set(-FUSELAGE_LENGTH / 2 + 1, FUSELAGE_RADIUS + 1.9, 0);
  plane.add(tail);

  const stripe = tintedMesh(
    new THREE.BoxGeometry(FUSELAGE_LENGTH * 0.8, 0.28, FUSELAGE_RADIUS * 2 + 0.06),
    atlasCellForColour(STRIPE_COLOUR),
    STRIPE_COLOUR,
  );
  stripe.position.y = FUSELAGE_RADIUS + 0.8;
  plane.add(stripe);

  plane.visible = false;
  return plane;
}

/** How many aircraft the pool holds: one landing while another waits, plus one. */
const PLANE_POOL = 2;

interface Target {
  x: number;
  z: number;
  heading: number;
}

export function createPlaneMesh(): PlaneMesh {
  const group = new THREE.Group();
  const planes: THREE.Group[] = [];
  const targets: Target[] = [];
  const visible: boolean[] = [];
  for (let i = 0; i < PLANE_POOL; i += 1) {
    const plane = createPlane();
    planes.push(plane);
    targets.push({ x: 0, z: 0, heading: 0 });
    visible.push(false);
    group.add(plane);
  }

  function update(state: readonly AirportPlaneState[]): void {
    for (let i = 0; i < PLANE_POOL; i += 1) {
      const plane = planes[i]!;
      const source = state[i];
      if (!source) {
        visible[i] = false;
        plane.visible = false;
        continue;
      }
      const target = targets[i]!;
      target.x = source.x;
      target.z = source.z;
      target.heading = source.heading;
      // First placement snaps, so an aircraft never glides in from the origin.
      if (!visible[i]) {
        plane.position.set(source.x, 0, source.z);
        plane.rotation.y = source.heading;
      }
      visible[i] = true;
      plane.visible = true;
    }
  }

  function smooth(dt: number): void {
    const k = 1 - Math.exp(-8 * dt);
    for (let i = 0; i < PLANE_POOL; i += 1) {
      if (!visible[i]) continue;
      const plane = planes[i]!;
      const target = targets[i]!;
      plane.position.x += (target.x - plane.position.x) * k;
      plane.position.z += (target.z - plane.position.z) * k;
      let d = ((target.heading - plane.rotation.y + Math.PI) % (2 * Math.PI)) - Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      plane.rotation.y += d * k;
    }
  }

  return { group, update, smooth };
}
