// One small town palette and one shared atlas (CLAUDE.md §5: under 15
// materials, one texture atlas). Sim data carries a colour per box for
// readability; the renderer snaps each one to the nearest palette entry and
// tints it per instance, so the whole town costs ONE Lambert material.
//
// Step 12.3: the atlas is a 4x4 grid of neutral grey patterns (plain, brick,
// shingle, planks, glass, foliage, ...). Each mesh's geometry has its UVs
// remapped into one cell, and an InstancedMesh's instance colour multiplies
// the pattern, so a shingle roof is a tint, not a material. Because the
// patterns are grey, the tint alone chooses the palette colour, and adding a
// new look is one cell plus one tint, never a new material.
//
// Every repeated mesh in the client draws with `townMaterial`; the few unlit
// things (traffic lamps, festival bulbs, arrows, night glow) share `glowMaterial`
// or `nightGlowMaterial`, and both debug line overlays share `lineMaterial`.
// That is the whole material budget below the humans' VAT shader.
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

/** Atlas cells, one per look. Grey patterns, so a tint sets the colour. */
export const CELL = {
  plain: 0,
  panel: 1,
  brick: 2,
  shingle: 3,
  planks: 4,
  glass: 5,
  grass: 6,
  water: 7,
  metal: 8,
  rubber: 9,
  foliage: 10,
  tiles: 11,
  asphalt: 12,
  soil: 13,
  fabric: 14,
  blank: 15,
} as const;

/** Which atlas cell each TOWN_PALETTE entry uses, in palette order. */
const PALETTE_CELLS: readonly number[] = [
  CELL.asphalt,
  CELL.tiles,
  CELL.panel,
  CELL.panel,
  CELL.shingle,
  CELL.shingle,
  CELL.planks,
  CELL.glass,
  CELL.metal,
  CELL.grass,
  CELL.grass,
  CELL.soil,
  CELL.grass,
];

const paletteCell = new Map<number, number>(
  TOWN_PALETTE.map((colour, i) => [colour, PALETTE_CELLS[i]!]),
);

/** The atlas cell a sim colour's nearest palette entry uses. */
export function atlasCellForColour(colour: number): number {
  return paletteCell.get(quantiseColour(colour)) ?? CELL.plain;
}

export const ATLAS_GRID = 4;
/** One texture for every town surface (CLAUDE.md §5). */
const ATLAS_PIXELS = 512;

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

type Painter = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rng: () => number,
) => void;

function speckle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rng: () => number,
  shades: readonly string[],
  count: number,
  maxDot: number,
): void {
  for (let i = 0; i < count; i += 1) {
    ctx.fillStyle = shades[Math.floor(rng() * shades.length)]!;
    const dot = 1 + rng() * maxDot;
    ctx.fillRect(x + rng() * size, y + rng() * size, dot, dot);
  }
}

const PAINTERS: readonly (Painter | undefined)[] = [
  // 0 plain: a faint grain, so a flat wall is not a dead colour.
  (ctx, x, y, size, rng) => speckle(ctx, x, y, size, rng, ['#cccccc', '#dadada'], 120, 2),
  // 1 panel: plaster with panel seams.
  (ctx, x, y, size, rng) => {
    ctx.strokeStyle = '#b9b9b9';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
    ctx.beginPath();
    ctx.moveTo(x, y + size / 2);
    ctx.lineTo(x + size, y + size / 2);
    ctx.stroke();
    speckle(ctx, x, y, size, rng, ['#d6d6d6', '#c7c7c7'], 60, 1.5);
  },
  // 2 brick: offset courses.
  (ctx, x, y, size) => {
    const course = size / 8;
    ctx.fillStyle = '#c3c3c3';
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#dadada';
    for (let row = 0; row < 8; row += 1) {
      const offset = (row % 2) * (size / 8);
      for (let col = -1; col < 4; col += 1) {
        ctx.fillRect(x + offset + col * (size / 4) + 2, y + row * course + 2, size / 4 - 4, course - 4);
      }
    }
  },
  // 3 shingle: overlapping rows.
  (ctx, x, y, size) => {
    const row = size / 10;
    ctx.strokeStyle = '#a9a9a9';
    ctx.lineWidth = 2;
    for (let i = 1; i < 10; i += 1) {
      ctx.beginPath();
      ctx.moveTo(x, y + i * row);
      ctx.lineTo(x + size, y + i * row);
      ctx.stroke();
    }
    ctx.strokeStyle = '#c2c2c2';
    ctx.lineWidth = 1;
    for (let i = 0; i < 10; i += 1) {
      const offset = (i % 2) * (size / 6);
      for (let j = 0; j < 3; j += 1) {
        const px = x + offset + j * (size / 3);
        ctx.beginPath();
        ctx.moveTo(px, y + i * row);
        ctx.lineTo(px, y + (i + 1) * row);
        ctx.stroke();
      }
    }
  },
  // 4 planks: long boards with grain.
  (ctx, x, y, size, rng) => {
    const width = size / 5;
    ctx.strokeStyle = '#b0b0b0';
    ctx.lineWidth = 2;
    for (let i = 1; i < 5; i += 1) {
      ctx.beginPath();
      ctx.moveTo(x + i * width, y);
      ctx.lineTo(x + i * width, y + size);
      ctx.stroke();
    }
    ctx.strokeStyle = '#cfcfcf';
    ctx.lineWidth = 1;
    for (let i = 0; i < 40; i += 1) {
      const gx = x + rng() * size;
      const gy = y + rng() * size;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx, gy + 8 + rng() * 20);
      ctx.stroke();
    }
  },
  // 5 glass: a couple of diagonal sheens.
  (ctx, x, y, size) => {
    ctx.fillStyle = '#c9c9c9';
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.moveTo(x, y + size * 0.25);
    ctx.lineTo(x + size * 0.7, y);
    ctx.lineTo(x + size, y);
    ctx.lineTo(x, y + size * 0.55);
    ctx.closePath();
    ctx.fill();
  },
  // 6 grass: fine speckle.
  (ctx, x, y, size, rng) =>
    speckle(ctx, x, y, size, rng, ['#c3c3c3', '#dcdcdc', '#b2b2b2'], 260, 2),
  // 7 water: gentle horizontal ripples.
  (ctx, x, y, size) => {
    ctx.fillStyle = '#cccccc';
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 14; i += 1) {
      ctx.beginPath();
      for (let px = 0; px <= size; px += 8) {
        const py = y + i * (size / 14) + Math.sin(px * 0.08 + i) * 2;
        if (px === 0) ctx.moveTo(x + px, py);
        else ctx.lineTo(x + px, py);
      }
      ctx.stroke();
    }
  },
  // 8 metal: brushed vertical lines.
  (ctx, x, y, size, rng) => {
    ctx.fillStyle = '#d2d2d2';
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = 'rgba(160,160,160,0.5)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 60; i += 1) {
      const px = x + rng() * size;
      ctx.beginPath();
      ctx.moveTo(px, y);
      ctx.lineTo(px, y + size);
      ctx.stroke();
    }
  },
  // 9 rubber: tread stripes.
  (ctx, x, y, size) => {
    ctx.fillStyle = '#bdbdbd';
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = '#8f8f8f';
    ctx.lineWidth = 5;
    for (let i = -size; i < size * 2; i += 18) {
      ctx.beginPath();
      ctx.moveTo(x + i, y + size);
      ctx.lineTo(x + i + size, y);
      ctx.stroke();
    }
  },
  // 10 foliage: soft blobs so a distant canopy has texture.
  (ctx, x, y, size, rng) => {
    const shades = ['#c6c6c6', '#d9d9d9', '#b4b4b4', '#cfcfcf'];
    for (let i = 0; i < 70; i += 1) {
      ctx.fillStyle = shades[Math.floor(rng() * shades.length)]!;
      const radius = 3 + rng() * 9;
      ctx.beginPath();
      ctx.arc(x + rng() * size, y + rng() * size, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  // 11 pavement: square slabs.
  (ctx, x, y, size) => {
    ctx.fillStyle = '#d2d2d2';
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = '#b4b4b4';
    ctx.lineWidth = 2;
    for (let i = 1; i < 4; i += 1) {
      ctx.beginPath();
      ctx.moveTo(x + (i * size) / 4, y);
      ctx.lineTo(x + (i * size) / 4, y + size);
      ctx.moveTo(x, y + (i * size) / 4);
      ctx.lineTo(x + size, y + (i * size) / 4);
      ctx.stroke();
    }
  },
  // 12 asphalt: dense dark speckle.
  (ctx, x, y, size, rng) =>
    speckle(ctx, x, y, size, rng, ['#bababa', '#c8c8c8', '#aeaeae'], 500, 1.5),
  // 13 soil: clods.
  (ctx, x, y, size, rng) => {
    for (let i = 0; i < 200; i += 1) {
      ctx.fillStyle = rng() > 0.5 ? '#bcbcbc' : '#d0d0d0';
      const w = 2 + rng() * 5;
      ctx.fillRect(x + rng() * size, y + rng() * size, w, w * 0.6);
    }
  },
  // 14 fabric: a soft crosshatch.
  (ctx, x, y, size) => {
    ctx.fillStyle = '#d4d4d4';
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = 'rgba(178,178,178,0.5)';
    ctx.lineWidth = 1;
    for (let i = 0; i < size; i += 4) {
      ctx.beginPath();
      ctx.moveTo(x + i, y);
      ctx.lineTo(x + i, y + size);
      ctx.moveTo(x, y + i);
      ctx.lineTo(x + size, y + i);
      ctx.stroke();
    }
  },
  // 15 blank: untouched white.
  undefined,
];

function buildAtlasTexture(): THREE.CanvasTexture {
  const size = ATLAS_PIXELS;
  const cell = size / ATLAS_GRID;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < ATLAS_GRID * ATLAS_GRID; i += 1) {
    const painter = PAINTERS[i];
    if (!painter) continue;
    const x = (i % ATLAS_GRID) * cell;
    const y = Math.floor(i / ATLAS_GRID) * cell;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, cell, cell);
    ctx.clip();
    painter(ctx, x, y, cell, seeded(i * 2654435761 + 7));
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 1;
  return texture;
}

// One atlas, shared by every town surface. Skipped headless (unit tests import
// client modules in Node, where there is no document) — the material still
// works, it just loses the pattern.
const atlas = typeof document !== 'undefined' ? buildAtlasTexture() : null;

/** The one lit material for every repeated town mesh (instance colours tint it). */
export const townMaterial = new THREE.MeshLambertMaterial(atlas ? { map: atlas } : {});

/** Unlit things that read as light: traffic lamps, festival bulbs, debug arrows. */
export const glowMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });

/** Windows at dusk and street-lamp heads: additive, faded by one opacity. */
export const nightGlowMaterial = new THREE.MeshBasicMaterial({
  color: 0xffffff,
  transparent: true,
  opacity: 0,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

/** Both debug line overlays (lane graph, walk graph) in one vertex-coloured line. */
export const lineMaterial = new THREE.LineBasicMaterial({ vertexColors: true });

/**
 * Mark every town-material mesh under `root` as a shadow caster and receiver
 * (step 12.4). The humans' VAT shader is skipped on purpose: its depth pass
 * would lose the animation, so a static silhouette would read as a bug.
 */
export function enableTownShadows(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && mesh.material === townMaterial) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
}

const scratchColour = new THREE.Color();

/** Set one instance's tint. The shared material stays white; colour is per instance. */
export function setInstanceColour(
  mesh: THREE.InstancedMesh,
  index: number,
  colour: number,
): void {
  mesh.setColorAt(index, scratchColour.setHex(colour));
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** UV rectangle of one atlas cell, in UV space (v grows upward). */
export function atlasCellRect(cell: number): { u0: number; v0: number; u1: number } {
  const size = 1 / ATLAS_GRID;
  const wrapped =
    ((cell % (ATLAS_GRID * ATLAS_GRID)) + ATLAS_GRID * ATLAS_GRID) %
    (ATLAS_GRID * ATLAS_GRID);
  const col = wrapped % ATLAS_GRID;
  // Canvas row 0 is the top of the image; UV v grows upward, so rows flip.
  const row = Math.floor(wrapped / ATLAS_GRID);
  return {
    u0: col * size,
    u1: (col + 1) * size,
    v0: 1 - (row + 1) * size,
  };
}

function mapUvToCell(
  geometry: THREE.BufferGeometry,
  cell: number,
  repeat: number,
): THREE.BufferGeometry {
  const uv = geometry.getAttribute('uv');
  if (!uv) return geometry;
  const { u0, v0, u1 } = atlasCellRect(cell);
  const span = u1 - u0;
  const inset = span * 0.5;
  for (let i = 0; i < uv.count; i += 1) {
    const fracU = (((uv.getX(i) * repeat) % 1) + 1) % 1;
    const fracV = (((uv.getY(i) * repeat) % 1) + 1) % 1;
    // Clamp inside the cell so a bilinear tap never bleeds a neighbouring cell.
    const su = Math.min(Math.max(fracU, inset), 1 - inset);
    const sv = Math.min(Math.max(fracV, inset), 1 - inset);
    uv.setXY(i, u0 + su * span, v0 + sv * span);
  }
  uv.needsUpdate = true;
  return geometry;
}

const cellGeometries = new WeakMap<
  THREE.BufferGeometry,
  Map<number, THREE.BufferGeometry>
>();

/**
 * A copy of `base` whose UVs sit inside one atlas cell (optionally tiled
 * `repeat` times within it). Cached per (geometry, cell, repeat), so a hundred
 * building chunks share sixteen small geometries.
 */
export function atlasGeometry(
  base: THREE.BufferGeometry,
  cell: number,
  repeat = 1,
): THREE.BufferGeometry {
  const key = cell + repeat * 1000;
  let byCell = cellGeometries.get(base);
  if (!byCell) {
    byCell = new Map();
    cellGeometries.set(base, byCell);
  }
  let mapped = byCell.get(key);
  if (!mapped) {
    mapped = mapUvToCell(base.clone(), cell, repeat);
    byCell.set(key, mapped);
  }
  return mapped;
}

const identity = new THREE.Matrix4();

/**
 * A one-instance instanced mesh, so a singular prop (the dog, a plane part)
 * shares the town's material and can still be tinted. Its object transform
 * works exactly like a Mesh's.
 */
export function tintedMesh(
  base: THREE.BufferGeometry,
  cell: number,
  colour: number,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(atlasGeometry(base, cell), townMaterial, 1);
  mesh.setMatrixAt(0, identity);
  mesh.instanceMatrix.needsUpdate = true;
  setInstanceColour(mesh, 0, colour);
  return mesh;
}
