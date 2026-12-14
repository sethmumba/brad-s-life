// The winter festival on screen (instruction.md step 10.7): strings of lights
// across the park, shown only on the festival evening. One InstancedMesh with
// the town's glow material, so it is a single draw call and adds no real light
// to the scene. Where and when come from /sim/calendar.ts; Three.js stays in
// /client.
import * as THREE from 'three';
import { FESTIVAL_DAY } from '../../sim/calendar.ts';
import { glowMaterial, setInstanceColour } from './palette.ts';

const LIGHT_Y = 3;
const STAGE = { x: 22, z: 19 };
const BULB_COLOUR = 0xffd28a;

export interface FestivalMesh {
  group: THREE.Group;
  /** Show the lights for this clock time (cheap; called every frame). */
  update(dayOfYear: number, hour: number): void;
}

export function createFestivalMesh(park: {
  footprint: { minX: number; maxX: number; minZ: number; maxZ: number };
}): FestivalMesh {
  const group = new THREE.Group();
  const bulbs: { x: number; z: number }[] = [];
  const minX = park.footprint.minX + 2;
  const maxX = park.footprint.maxX - 2;
  // Two strings across the park plus a ring over the stage.
  for (let x = minX; x <= maxX; x += 2) {
    bulbs.push({ x, z: park.footprint.minZ + 3 });
    bulbs.push({ x, z: park.footprint.maxZ - 3 });
  }
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    bulbs.push({
      x: STAGE.x + Math.cos(angle) * 2.2,
      z: STAGE.z + Math.sin(angle) * 2.2,
    });
  }

  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.22, 0.22, 0.22),
    glowMaterial,
    bulbs.length,
  );
  const matrix = new THREE.Matrix4();
  bulbs.forEach((bulb, i) => {
    matrix.makeTranslation(bulb.x, LIGHT_Y, bulb.z);
    mesh.setMatrixAt(i, matrix);
    setInstanceColour(mesh, i, BULB_COLOUR);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.name = 'festival-lights';
  mesh.visible = false;
  group.add(mesh);

  function update(dayOfYear: number, hour: number): void {
    mesh.visible = dayOfYear === FESTIVAL_DAY && hour >= 17;
  }

  return { group, update };
}
