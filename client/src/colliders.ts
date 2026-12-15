// Debug overlay of the solid world (UPGRADES.md step F.2 rule 5): one box per
// wall, one ring per furniture collider, one dot per doorway. Toggled with C.
// Three.js lives only in /client; the collider data is sim/colliders.ts, drawn
// here and never modified.
import * as THREE from 'three';
import type { CollisionWorld } from '../../sim/colliders.ts';
import { glowMaterial, lineMaterial } from './palette.ts';

const WALL_Y = 0.45;
const DOORWAY_Y = 0.9;

export interface ColliderView {
  group: THREE.Group;
  readonly visible: boolean;
  toggle(): void;
}

export function createColliderView(world: CollisionWorld): ColliderView {
  const group = new THREE.Group();

  // Walls as outlines: far cheaper than filled boxes and readable from above.
  const wallPositions: number[] = [];
  const wallColours: number[] = [];
  const wall = new THREE.Color(0xff6a5a);
  const edge = (x0: number, z0: number, x1: number, z1: number): void => {
    wallPositions.push(x0, WALL_Y, z0, x1, WALL_Y, z1);
    for (let i = 0; i < 2; i += 1) wallColours.push(wall.r, wall.g, wall.b);
  };
  for (const w of world.walls) {
    edge(w.minX, w.minZ, w.maxX, w.minZ);
    edge(w.maxX, w.minZ, w.maxX, w.maxZ);
    edge(w.maxX, w.maxZ, w.minX, w.maxZ);
    edge(w.minX, w.maxZ, w.minX, w.minZ);
  }
  const wallGeometry = new THREE.BufferGeometry();
  wallGeometry.setAttribute('position', new THREE.Float32BufferAttribute(wallPositions, 3));
  wallGeometry.setAttribute('color', new THREE.Float32BufferAttribute(wallColours, 3));
  group.add(new THREE.LineSegments(wallGeometry, lineMaterial));

  // Furniture as flat rings on the ground, one merged line set.
  const furniturePositions: number[] = [];
  const furnitureColours: number[] = [];
  const furniture = new THREE.Color(0xffc24a);
  const ringSegments = 12;
  for (const item of world.furniture) {
    for (let i = 0; i < ringSegments; i += 1) {
      const a = (i / ringSegments) * Math.PI * 2;
      const b = ((i + 1) / ringSegments) * Math.PI * 2;
      furniturePositions.push(
        item.x + Math.cos(a) * item.r, WALL_Y, item.z + Math.sin(a) * item.r,
        item.x + Math.cos(b) * item.r, WALL_Y, item.z + Math.sin(b) * item.r,
      );
      for (let n = 0; n < 2; n += 1) furnitureColours.push(furniture.r, furniture.g, furniture.b);
    }
  }
  if (world.furniture.length > 0) {
    const furnitureGeometry = new THREE.BufferGeometry();
    furnitureGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(furniturePositions, 3),
    );
    furnitureGeometry.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(furnitureColours, 3),
    );
    group.add(new THREE.LineSegments(furnitureGeometry, lineMaterial));
  }

  // Doorways as small glowing cubes, so an opening reads as an opening.
  if (world.doorways.length > 0) {
    const dotGeometry = new THREE.BoxGeometry(0.4, 0.4, 0.4);
    const dots = new THREE.InstancedMesh(dotGeometry, glowMaterial, world.doorways.length);
    const matrix = new THREE.Matrix4();
    world.doorways.forEach((doorway, i) => {
      matrix.makeTranslation(doorway.x, DOORWAY_Y, doorway.z);
      dots.setMatrixAt(i, matrix);
    });
    dots.instanceMatrix.needsUpdate = true;
    group.add(dots);
  }

  group.visible = false;
  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() === 'c') group.visible = !group.visible;
  });

  return {
    group,
    get visible() {
      return group.visible;
    },
    toggle: () => {
      group.visible = !group.visible;
    },
  };
}
