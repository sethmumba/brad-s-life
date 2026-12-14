// Roofs as one instanced mesh per atlas cell, with a per-building hide list
// (instruction.md step 11.2, atlas in step 12.3). All roofs share a unit box,
// the town's one atlas material, and a per-instance tint, so the whole skyline
// costs a handful of draw calls. A hidden roof shrinks its own instance to
// nothing instead of rebuilding the mesh or fading a material, and the draw
// calls it shares with other roofs simply draw fewer instances.
//
// Shortcut: hides a roof by scaling its instance, not by swapping instances;
// fine while roofs are static flats. Rebuild if roofs ever animate.
import * as THREE from 'three';
import type { RoofGroup } from '../../sim/home.ts';
import {
  atlasCellForColour,
  atlasGeometry,
  setInstanceColour,
  townMaterial,
} from './palette.ts';

const unitBox = new THREE.BoxGeometry(1, 1, 1);

/** Seconds a roof takes to shrink away or grow back. */
const ROOF_FADE_SECONDS = 0.25;

/** A building footprint: the roofs whose centres fall inside it hide. */
export interface RoofFootprint {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RoofMesh {
  group: THREE.Group;
  /**
   * Hide every roof whose centre falls inside `inside`; null shows all.
   * `dt` drives the shrink/grow fade so a doorway crossing never pops.
   */
  setHidden(revealHidden: boolean, inside: RoofFootprint | null, dt?: number): void;
  /** Force all roofs on/off, for the R key and the headless check. */
  readonly roofsOn: boolean;
  setRoofsOn(on: boolean): void;
  /** Roofs hidden by the last update, for the headless check. */
  readonly hidden: number;
}

/** One roof's instance record, so the cutaway can hide just that instance. */
interface TrackedRoof {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  colour: number;
  mesh: THREE.InstancedMesh;
  index: number;
}

export function createRoofMesh(groups: readonly RoofGroup[]): RoofMesh {
  const group = new THREE.Group();

  // Bucket by atlas cell, exactly like createBuildingMesh: one InstancedMesh
  // per cell. Track each roof's instance so hide/show touches one matrix.
  const byCell = new Map<number, RoofGroup['boxes'][number][]>();
  for (const roofGroup of groups) {
    for (const box of roofGroup.boxes) {
      const cell = atlasCellForColour(box.colour);
      const list = byCell.get(cell);
      if (list) list.push(box);
      else byCell.set(cell, [box]);
    }
  }

  const scratchPosition = new THREE.Vector3();
  const scratchScale = new THREE.Vector3();
  const scratchQuat = new THREE.Quaternion();
  const scratchMatrix = new THREE.Matrix4();
  const tracked: TrackedRoof[] = [];

  for (const [cell, list] of byCell) {
    const mesh = new THREE.InstancedMesh(
      atlasGeometry(unitBox, cell),
      townMaterial,
      list.length,
    );
    for (let i = 0; i < list.length; i += 1) {
      const b = list[i]!;
      scratchPosition.set(b.x, b.y, b.z);
      scratchScale.set(b.w, b.h, b.d);
      scratchMatrix.compose(scratchPosition, scratchQuat, scratchScale);
      mesh.setMatrixAt(i, scratchMatrix);
      setInstanceColour(mesh, i, b.colour);
      tracked.push({
        x: b.x,
        y: b.y,
        z: b.z,
        w: b.w,
        h: b.h,
        d: b.d,
        colour: b.colour,
        mesh,
        index: i,
      });
    }
    mesh.instanceMatrix.needsUpdate = true;
    group.add(mesh);
  }

  let roofsOn = true;
  // 1 = roof fully drawn, 0 = shrunk away. Eased toward the target each frame,
  // and the matrix is only rewritten while a value is actually moving.
  const shown = new Float32Array(tracked.length).fill(1);
  const meshes = group.children.filter(
    (child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh,
  );
  let hiddenCount = 0;

  function writeFactor(roof: TrackedRoof, factor: number): void {
    // Scale from the roof's own centre, so a shrinking roof sinks into its own
    // slab line rather than sliding sideways.
    const e = factor * factor * (3 - 2 * factor);
    scratchPosition.set(roof.x, roof.y, roof.z);
    scratchScale.set(roof.w * e, roof.h * e, roof.d * e);
    scratchMatrix.compose(scratchPosition, scratchQuat, scratchScale);
    roof.mesh.setMatrixAt(roof.index, scratchMatrix);
    roof.mesh.instanceMatrix.needsUpdate = true;
  }

  function setHidden(
    revealHidden: boolean,
    inside: RoofFootprint | null,
    dt = 0.016,
  ): void {
    // The R key hides the whole roof layer with a visible flag, no matrix work.
    const layerOn = roofsOn && revealHidden;
    for (const mesh of meshes) if (mesh.visible !== layerOn) mesh.visible = layerOn;
    if (!layerOn) return;

    const step = dt / ROOF_FADE_SECONDS;
    let hidden = 0;
    for (let i = 0; i < tracked.length; i += 1) {
      const roof = tracked[i]!;
      // Inside the camera's own building: hide just that roof by shrinking its
      // instance. A point test, no raycast, no material swap.
      const target =
        inside !== null &&
        roof.x > inside.minX &&
        roof.x < inside.maxX &&
        roof.z > inside.minZ &&
        roof.z < inside.maxZ
          ? 0
          : 1;
      if (target === 0) hidden += 1;
      const now = shown[i]!;
      if (now === target) continue;
      const next = target > now ? Math.min(target, now + step) : Math.max(target, now - step);
      shown[i] = next;
      writeFactor(roof, next);
    }
    hiddenCount = hidden;
  }

  return {
    group,
    setHidden,
    get roofsOn() {
      return roofsOn;
    },
    setRoofsOn(on: boolean) {
      roofsOn = on;
    },
    get hidden() {
      return hiddenCount;
    },
  };
}
