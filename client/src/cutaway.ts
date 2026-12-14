// Cutaway and interior plumbing for step 11.2, kept out of main.ts so the
// frame loop stays readable.
//
// A building counts as "entered" when the character or the camera is inside its
// footprint (the same bounds the sim builds from). Its roof hides by instance
// and its interior stays drawn, both driven by that one point test.
import * as THREE from 'three';
import type { HouseBox, RoofGroup } from '../../sim/home.ts';
import { createBuildingMesh } from './house.ts';
import type { BuildingMesh } from './house.ts';
import { createRoofMesh } from './roofs.ts';
import type { RoofMesh } from './roofs.ts';
import { enableTownShadows } from './palette.ts';

/** A building whose interior the cutaway loads on approach (home, office). */
export interface CutawayInterior {
  id: string;
  footprint: { minX: number; maxX: number; minZ: number; maxZ: number };
  boxes: readonly HouseBox[];
}

export interface Cutaway {
  group: THREE.Group;
  /** Hide the roof over whichever building the character or camera is in. */
  update(characterX: number, characterZ: number, cameraPos: THREE.Vector3, dt?: number): void;
  /** Toggle roofs with R (true = roofs shown). */
  setRoofsOn(on: boolean): void;
  readonly roofsOn: boolean;
  /** Debug: is the given building's interior loaded and visible right now? */
  interiorState(id: string): { loaded: boolean; visible: boolean } | null;
  /** Roofs hidden by the last update, for the headless check. */
  readonly hiddenRoofs: number;
}

function contains(
  footprint: { minX: number; maxX: number; minZ: number; maxZ: number },
  x: number,
  z: number,
): boolean {
  return x > footprint.minX && x < footprint.maxX && z > footprint.minZ && z < footprint.maxZ;
}

export function createCutaway(
  roofs: readonly RoofGroup[],
  interiors: readonly CutawayInterior[],
): Cutaway {
  const group = new THREE.Group();
  const roofMesh: RoofMesh = createRoofMesh(roofs);
  // Named so the headless check can tell the roof layer from the interiors.
  roofMesh.group.name = 'roofs';
  group.add(roofMesh.group);

  // Interiors load on first approach, like the home in step 11.1, then show
  // only while the camera is near (INTERIOR_RANGE) — a building you never visit
  // costs nothing beyond its shell and roof.
  const INTERIOR_RANGE = 45;
  const loaded = new Map<string, BuildingMesh>();

  // One warm point light per interior (step 11.2 point 6), never per object.
  // Kept in the scene always with intensity ramped to 0 when the room is away:
  // toggling `.visible` would change the light count and recompile every
  // material as you walk in and out.
  const lights = new Map<string, THREE.PointLight>();
  for (const interior of interiors) {
    const light = new THREE.PointLight(0xffd9a8, 0, 9, 1.6);
    light.position.set(
      (interior.footprint.minX + interior.footprint.maxX) / 2,
      2.2,
      (interior.footprint.minZ + interior.footprint.maxZ) / 2,
    );
    lights.set(interior.id, light);
    group.add(light);
  }
  const INDOOR_LIGHT_INTENSITY = 1.1;

  let roofsOn = true;

  function update(
    characterX: number,
    characterZ: number,
    cameraPos: THREE.Vector3,
    dt = 0.016,
  ): void {
    // Which building are we in? The character wins; else the camera (an
    // overview or fly camera inside the footprint still needs the cutaway).
    // Plain loops, not find(): no closure allocated per frame.
    let hide: RoofGroup | null = null;
    for (let i = 0; i < roofs.length && hide === null; i += 1) {
      const r = roofs[i]!;
      if (contains(r.footprint, characterX, characterZ)) hide = r;
    }
    for (let i = 0; i < roofs.length && hide === null; i += 1) {
      const r = roofs[i]!;
      if (contains(r.footprint, cameraPos.x, cameraPos.z)) hide = r;
    }

    // Hide the roofs over that footprint (a few comparisons per roof).
    roofMesh.setHidden(true, hide ? hide.footprint : null, dt);

    // Interiors: build lazily on approach, then show only while the camera is
    // near. Two buildings so far, so a plain loop is the cheapest shape. No
    // allocation here: the centre is computed inline from the footprint.
    for (const interior of interiors) {
      const centreX = (interior.footprint.minX + interior.footprint.maxX) / 2;
      const centreZ = (interior.footprint.minZ + interior.footprint.maxZ) / 2;
      const near = Math.hypot(cameraPos.x - centreX, cameraPos.z - centreZ) < INTERIOR_RANGE;
      let mesh = loaded.get(interior.id);
      if (near && !mesh) {
        mesh = createBuildingMesh(interior.boxes);
        // Built after the scene-wide shadow sweep, so join it here (step 12.4).
        enableTownShadows(mesh.group);
        loaded.set(interior.id, mesh);
        group.add(mesh.group);
      }
      if (mesh) mesh.group.visible = near;
      // The room's own lamp comes on only while the room is drawn.
      const light = lights.get(interior.id);
      if (light) light.intensity = near ? INDOOR_LIGHT_INTENSITY : 0;
    }
  }

  return {
    group,
    update,
    setRoofsOn(on: boolean) {
      roofsOn = on;
      roofMesh.setRoofsOn(on);
    },
    get roofsOn() {
      return roofsOn;
    },
    interiorState(id: string) {
      if (!interiors.some((i) => i.id === id)) return null;
      const mesh = loaded.get(id);
      return { loaded: mesh !== undefined, visible: mesh?.group.visible ?? false };
    },
    get hiddenRoofs() {
      return roofMesh.hidden;
    },
  };
}
