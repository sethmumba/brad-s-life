// One small town palette (CLAUDE.md §5: under ~15 materials, one palette per
// district). Sim data carries a colour per box for readability; the renderer
// snaps each one to the nearest palette entry, so the whole town shares a
// handful of instanced materials instead of one per colour value.
import * as THREE from 'three';

export const TOWN_PALETTE: readonly number[] = [
  0x3a3f47, // asphalt
  0xa9b0b8, // pavement
  0xe6dcc4, // cream wall / floor
  0xcfd8c4, // sage wall
  0x8d5b46, // roof tile
  0x5f6b72, // slate roof / metal
  0x7c5738, // wood floor / door
  0x9fc6d8, // glass
  0x5170b0, // accent blue (bed, water)
  0x5f8f4e, // green (park, shelves, doors)
  // Crop stages (step 10.1) need their own entries: the quantiser would fold a
  // young or ripe field onto the plain green and the seasons would not read.
  0x8a9a3c, // young crop
  0xd9b44a, // ripe crop
  0x445c33, // grown crop
];

function channels(hex: number): [number, number, number] {
  return [(hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff];
}

/** Nearest palette entry by plain RGB distance: cheap and close enough here. */
export function quantiseColour(hex: number): number {
  const [r, g, b] = channels(hex);
  let best = TOWN_PALETTE[0]!;
  let bestDistance = Infinity;
  for (const candidate of TOWN_PALETTE) {
    const [cr, cg, cb] = channels(candidate);
    const distance = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
}

const materials = new Map<number, THREE.MeshLambertMaterial>();

export function materialFor(colour: number): THREE.MeshLambertMaterial {
  const key = quantiseColour(colour);
  let mat = materials.get(key);
  if (!mat) {
    mat = new THREE.MeshLambertMaterial({ color: key });
    materials.set(key, mat);
  }
  return mat;
}
