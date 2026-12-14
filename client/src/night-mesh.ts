// Night life on screen (instruction.md step 9.6): warm lit windows at dusk and
// street lamps along every road. Both are instanced, so a whole town of lights
// costs two draw calls. Data comes from /sim/night.ts; this file only draws it.
// Step 12.3: the glow shares the town's night material and is tinted per
// instance, so it adds no material of its own.
import * as THREE from 'three';
import type { DistrictBuilding } from '../../sim/district.ts';
import { WINDOW_COLOUR } from '../../sim/district.ts';
import type { TownMap } from '../../sim/map.ts';
import { nightLevel, streetLights, windowLit } from '../../sim/night.ts';
import {
  atlasCellForColour,
  atlasGeometry,
  nightGlowMaterial,
  setInstanceColour,
  townMaterial,
} from './palette.ts';

const LAMP_COLOUR = 0xffd28a;
const WINDOW_COLOUR_LIT = 0xffd9a0;
const LAMP_RADIUS = 0.18;

export interface NightMesh {
  group: THREE.Group;
  /** Light the town for this clock time (called every frame, cheap). */
  update(hour: number, minute: number): void;
  /** Windows glowing at the last update, for the headless check. */
  readonly litWindows: number;
}

export function createNightMesh(map: TownMap, buildings: readonly DistrictBuilding[]): NightMesh {
  const group = new THREE.Group();

  // Every window box from the district data, one instance each. The window mesh
  // itself still draws them by day; this is the glow on top.
  const windows = buildings.flatMap((building) => {
    const found: {
      x: number;
      y: number;
      z: number;
      w: number;
      h: number;
      d: number;
      buildingId: string;
      kind: string;
      index: number;
    }[] = [];
    for (const box of building.boxes) {
      if (box.colour !== WINDOW_COLOUR) continue;
      found.push({
        x: box.x,
        y: box.y,
        z: box.z,
        w: box.w,
        h: box.h,
        d: box.d,
        buildingId: building.id,
        kind: building.type,
        index: found.length,
      });
    }
    return found;
  });

  const windowMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    nightGlowMaterial,
    Math.max(1, windows.length),
  );
  windowMesh.frustumCulled = false;
  windowMesh.count = windows.length;
  for (let i = 0; i < windows.length; i += 1) setInstanceColour(windowMesh, i, WINDOW_COLOUR_LIT);
  group.add(windowMesh);

  // Lamps: one thin post per light and one small warm head.
  const lamps = streetLights(map);
  const postMesh = new THREE.InstancedMesh(
    atlasGeometry(new THREE.CylinderGeometry(0.07, 0.09, 1, 4), atlasCellForColour(0x2f3338)),
    townMaterial,
    lamps.length,
  );
  const headMesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(LAMP_RADIUS, 5, 4),
    nightGlowMaterial,
    lamps.length,
  );
  postMesh.frustumCulled = false;
  headMesh.frustumCulled = false;
  for (let i = 0; i < lamps.length; i += 1) {
    setInstanceColour(postMesh, i, 0x2f3338);
    setInstanceColour(headMesh, i, LAMP_COLOUR);
  }
  group.add(postMesh, headMesh);

  // Scratch objects, allocated once: the frame loop must not allocate (§5).
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();
  const lampQuat = new THREE.Quaternion();

  for (let i = 0; i < lamps.length; i += 1) {
    const lamp = lamps[i]!;
    position.set(lamp.x, lamp.height / 2, lamp.z);
    scale.set(1, lamp.height, 1);
    matrix.compose(position, lampQuat, scale);
    postMesh.setMatrixAt(i, matrix);
    position.set(lamp.x, lamp.height, lamp.z);
    scale.set(1, 1, 1);
    matrix.compose(position, lampQuat, scale);
    headMesh.setMatrixAt(i, matrix);
  }
  postMesh.instanceMatrix.needsUpdate = true;
  headMesh.instanceMatrix.needsUpdate = true;

  let windowsDrawn = -1;
  let lastKey = '';
  function update(hour: number, minute: number): void {
    const key = `${hour}:${minute}`;
    if (key === lastKey) return;
    lastKey = key;
    const level = nightLevel({ hour, minute });
    // One shared glow material: opacity is the whole layer's brightness.
    nightGlowMaterial.opacity = level;
    postMesh.visible = level > 0.02;
    headMesh.visible = level > 0.02;

    // Which windows glow only changes by the game minute, so this loop runs at
    // most once per minute instead of every frame.
    let drawn = 0;
    for (let i = 0; i < windows.length; i += 1) {
      const box = windows[i]!;
      if (!windowLit(box.buildingId, box.kind, box.index, { hour, minute })) continue;
      // Slightly proud of the wall so the glow is not buried in the glass.
      position.set(box.x, box.y, box.z);
      scale.set(box.w + 0.12, box.h + 0.12, box.d + 0.12);
      matrix.compose(position, quat, scale);
      windowMesh.setMatrixAt(drawn, matrix);
      drawn += 1;
    }
    windowMesh.count = drawn;
    windowMesh.instanceMatrix.needsUpdate = true;
    windowsDrawn = drawn;
  }

  return {
    group,
    update,
    get litWindows() {
      return windowsDrawn;
    },
  };
}
