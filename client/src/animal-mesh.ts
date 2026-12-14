// Tier-4 animals on screen (instruction.md step 9.4): birds, ducks, cats and
// deer, each species one InstancedMesh, so the whole wildlife of the town costs
// ten draw calls and one material. Positions come from SimState.animals (6 Hz);
// bodies are eased toward their targets each frame like the pedestrians.
// Species differ by geometry and tint only — the sim knows nothing about how
// they look. Step 12.3: the town's one atlas material is shared and each
// species is a per-instance tint. Three.js lives only in /client.
import * as THREE from 'three';
import type { AnimalSpecies, AnimalState } from '../../sim/animals.ts';
import { atlasCellForColour, atlasGeometry, setInstanceColour, townMaterial } from './palette.ts';

/** Per-species body colour; one material shared by all, a tint per instance. */
const SPECIES_COLOUR: Record<AnimalSpecies, number> = {
  bird: 0x3a3f4a,
  duck: 0xb9a06a,
  cat: 0x8a7461,
  deer: 0x8d6a44,
  rabbit: 0xb7ab9c,
  fox: 0xc2673a,
  cow: 0xd7d2c8,
  sheep: 0xe7e2d6,
  pig: 0xd79a92,
  chicken: 0xc9b48a,
};

/** Cap per species: the sim never asks for more than these. */
const MAX_PER_SPECIES: Record<AnimalSpecies, number> = {
  bird: 16,
  duck: 8,
  cat: 8,
  deer: 8,
  rabbit: 8,
  fox: 8,
  cow: 8,
  sheep: 8,
  pig: 8,
  chicken: 8,
};

/** Body scale relative to a pedestrian, per species. */
const BODY_SCALE: Record<AnimalSpecies, number> = {
  bird: 0.22,
  duck: 0.3,
  cat: 0.34,
  deer: 0.75,
  rabbit: 0.22,
  fox: 0.4,
  cow: 0.95,
  sheep: 0.7,
  pig: 0.62,
  chicken: 0.28,
};

/** Capsule half-height before scaling, so a standing animal sits on the ground
 * instead of sinking through it. Birds use the sim's flight height directly. */
const HALF_HEIGHT: Record<AnimalSpecies, number> = {
  bird: 0,
  duck: 0.26 + 0.25,
  cat: 0.26 + 0.25,
  deer: 0.3 + 0.5,
  rabbit: 0.2 + 0.14,
  fox: 0.22 + 0.2,
  cow: 0.32 + 0.6,
  sheep: 0.3 + 0.4,
  pig: 0.3 + 0.32,
  chicken: 0.2 + 0.18,
};

const SPECIES: readonly AnimalSpecies[] = [
  'bird',
  'duck',
  'cat',
  'deer',
  'rabbit',
  'fox',
  'cow',
  'sheep',
  'pig',
  'chicken',
];

interface Tracked {
  tx: number;
  ty: number;
  tz: number;
  theading: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  scale: number;
}

export interface AnimalMesh {
  group: THREE.Group;
  /** Retarget the instances from the latest state (6 Hz). */
  update(animals: readonly AnimalState[]): void;
  /** Ease every body toward its target each frame. */
  smooth(dtSeconds: number): void;
  /** Count of bodies currently shown, for checks and the HUD. */
  visible(): number;
}

export function createAnimalMesh(): AnimalMesh {
  const group = new THREE.Group();
  const meshes = new Map<AnimalSpecies, THREE.InstancedMesh>();
  for (const species of SPECIES) {
    // A capsule reads as a body at this size for every species; the deer and the
    // cow are taller, the chicken a squat ball, so a herd is not one clone.
    const tall = species === 'deer' || species === 'cow';
    const geometry = new THREE.CapsuleGeometry(
      tall ? 0.3 : 0.26,
      tall ? 1.0 : species === 'chicken' ? 0.2 : 0.5,
      2,
      6,
    );
    const colour = SPECIES_COLOUR[species];
    const mesh = new THREE.InstancedMesh(
      atlasGeometry(geometry, atlasCellForColour(colour)),
      townMaterial,
      MAX_PER_SPECIES[species],
    );
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    for (let i = 0; i < MAX_PER_SPECIES[species]; i += 1) {
      setInstanceColour(mesh, i, colour);
    }
    meshes.set(species, mesh);
    group.add(mesh);
  }

  const tracked = new Map<number, Tracked>();
  // Slot assignment per species this pass: ids in draw order.
  const slots = new Map<AnimalSpecies, number[]>();
  for (const species of SPECIES) slots.set(species, []);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scaleVec = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let shown = 0;

  function update(animals: readonly AnimalState[]): void {
    for (const ids of slots.values()) ids.length = 0;
    let visible = 0;
    for (const animal of animals) {
      const mesh = meshes.get(animal.species);
      const ids = slots.get(animal.species);
      if (!mesh || !ids) continue;
      if (ids.length >= MAX_PER_SPECIES[animal.species]) continue;
      ids.push(animal.id);
      visible += 1;
      const t = tracked.get(animal.id);
      if (t) {
        t.tx = animal.x;
        t.ty = animal.y;
        t.tz = animal.z;
        t.theading = animal.heading;
      } else {
        tracked.set(animal.id, {
          tx: animal.x,
          ty: animal.y,
          tz: animal.z,
          theading: animal.heading,
          x: animal.x,
          y: animal.y,
          z: animal.z,
          heading: animal.heading,
          scale: BODY_SCALE[animal.species] * animal.scale,
        });
      }
    }
    if (tracked.size > visible) {
      const live = new Set<number>();
      for (const ids of slots.values()) for (const id of ids) live.add(id);
      for (const id of tracked.keys()) if (!live.has(id)) tracked.delete(id);
    }
    for (const [species, mesh] of meshes) {
      mesh.count = slots.get(species)!.length;
    }
    shown = visible;
  }

  function smooth(dt: number): void {
    const k = 1 - Math.exp(-14 * dt);
    for (const [species, mesh] of meshes) {
      const ids = slots.get(species)!;
      for (let i = 0; i < ids.length; i += 1) {
        const t = tracked.get(ids[i]!);
        if (!t) continue;
        t.x += (t.tx - t.x) * k;
        t.y += (t.ty - t.y) * k;
        t.z += (t.tz - t.z) * k;
        let d = ((t.theading - t.heading + Math.PI) % (2 * Math.PI)) - Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        t.heading += d * k;
        position.set(t.x, t.y + HALF_HEIGHT[species] * t.scale, t.z);
        quaternion.setFromAxisAngle(up, t.heading);
        scaleVec.set(t.scale, t.scale, t.scale);
        matrix.compose(position, quaternion, scaleVec);
        mesh.setMatrixAt(i, matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return { group, update, smooth, visible: () => shown };
}
