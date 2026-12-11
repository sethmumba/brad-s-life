// Renders the player's own car (sim/car.ts) as one low-poly box pair, plus an
// arrow of its own so the character can tell it from the traffic. Three.js lives
// only in /client.
import * as THREE from 'three';
import type { PlayerCarView } from '../../sim/car.ts';
import { CAR_LENGTH } from '../../sim/traffic.ts';
import { materialFor } from './palette.ts';

const WIDTH = 2;
const BODY_H = 0.75;
const CABIN_H = 0.6;
const BODY_COLOUR = 0x2f6d4f;

export interface PlayerCarMesh {
  group: THREE.Group;
  update(car: PlayerCarView | undefined): void;
}

export function createPlayerCar(): PlayerCarMesh {
  const group = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(WIDTH, BODY_H, CAR_LENGTH),
    materialFor(BODY_COLOUR),
  );
  body.position.y = BODY_H / 2 + 0.05;
  group.add(body);

  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(WIDTH * 0.85, CABIN_H, CAR_LENGTH * 0.45),
    materialFor(0x9fc6d8),
  );
  cabin.position.y = BODY_H + CABIN_H / 2;
  group.add(cabin);

  group.visible = false; // until the first state arrives

  function update(car: PlayerCarView | undefined): void {
    if (!car) {
      group.visible = false;
      return;
    }
    group.visible = true;
    group.position.set(car.x, 0, car.z);
    group.rotation.y = car.heading;
  }

  return { group, update };
}
