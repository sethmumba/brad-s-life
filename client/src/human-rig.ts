// Low-poly human bodies and their baked animation (instruction.md step 11.3).
//
// One humanoid built from boxes, about 1.75 m tall, with every animation clip
// baked into a float texture: a vertex-animation texture (VAT). The renderer
// draws it as instanced geometry, so a crowd costs one draw call and the
// per-vertex animation costs the CPU nothing. Pure TypeScript and no Three.js,
// so the bake runs and is tested headless; /sim and /mind never see it.
//
// The parts hang off a tiny joint hierarchy (hip, neck, shoulders, knees). A
// clip is a list of key poses; each frame is sampled with a smoothstep between
// keys and skinned on the CPU once at build time.
export type HumanClip = 'idle' | 'walk' | 'sit' | 'sleep' | 'eat' | 'talk' | 'drive';

export const HUMAN_CLIPS: readonly HumanClip[] = [
  'idle',
  'walk',
  'sit',
  'sleep',
  'eat',
  'talk',
  'drive',
];

/** Frames per clip. Every clip uses the same count, so a row index is cheap. */
export const VAT_FRAMES = 16;

/** Height of the standing body, metres. Callers stand it on the ground by this. */
export const HUMAN_HEIGHT = 1.77;

/** Vertex colour regions the shader maps to an instance's skin/hair/clothes. */
export const REGION_SKIN = 0;
export const REGION_SHIRT = 1;
export const REGION_TROUSERS = 2;
export const REGION_DARK = 3;
export const REGION_HAIR = 4;

const HIP_Y = 0.9;
const HIP_X = 0.1;
const NECK_Y = 1.45;
const SHOULDER_Y = 1.55;
const SHOULDER_X = 0.26;

type JointName =
  | 'torso'
  | 'head'
  | 'armL'
  | 'armR'
  | 'legL'
  | 'legR'
  | 'footL'
  | 'footR';

interface PartDef {
  joint: JointName;
  region: number;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
}

// Ten boxes: pelvis, torso, head, hair, two arms, two legs, two shoes.
const PARTS: readonly PartDef[] = [
  { joint: 'torso', region: REGION_TROUSERS, x: 0, y: 0.97, z: 0, w: 0.36, h: 0.16, d: 0.22 },
  { joint: 'torso', region: REGION_SHIRT, x: 0, y: 1.23, z: 0, w: 0.4, h: 0.42, d: 0.23 },
  { joint: 'head', region: REGION_SKIN, x: 0, y: 1.6, z: 0, w: 0.22, h: 0.25, d: 0.21 },
  { joint: 'head', region: REGION_HAIR, x: 0, y: 1.74, z: 0, w: 0.24, h: 0.06, d: 0.22 },
  { joint: 'armL', region: REGION_SKIN, x: -SHOULDER_X, y: 1.32, z: 0, w: 0.09, h: 0.56, d: 0.1 },
  { joint: 'armR', region: REGION_SKIN, x: SHOULDER_X, y: 1.32, z: 0, w: 0.09, h: 0.56, d: 0.1 },
  { joint: 'legL', region: REGION_TROUSERS, x: -HIP_X, y: 0.5, z: 0, w: 0.13, h: 0.56, d: 0.14 },
  { joint: 'legR', region: REGION_TROUSERS, x: HIP_X, y: 0.5, z: 0, w: 0.13, h: 0.56, d: 0.14 },
  { joint: 'footL', region: REGION_DARK, x: -HIP_X, y: 0.09, z: 0.03, w: 0.14, h: 0.12, d: 0.24 },
  { joint: 'footR', region: REGION_DARK, x: HIP_X, y: 0.09, z: 0.03, w: 0.14, h: 0.12, d: 0.24 },
];

/** Joint rotation for one frame, radians about the X axis (sagittal plane). */
interface Pose {
  torso: number;
  head: number;
  armLX: number;
  armRX: number;
  legLX: number;
  legRX: number;
  footLX: number;
  footRX: number;
  /** Whole-body lean about the hips; negative lies the body on its back. */
  lean: number;
  /** Whole-body vertical offset, metres: sit, sleep and the walk bob. */
  drop: number;
}

const REST: Pose = {
  torso: 0,
  head: 0,
  armLX: 0,
  armRX: 0,
  legLX: 0,
  legRX: 0,
  footLX: 0,
  footRX: 0,
  lean: 0,
  drop: 0,
};

function pose(overrides: Partial<Pose>): Pose {
  return { ...REST, ...overrides };
}

interface Keyframe {
  t: number;
  pose: Pose;
}

// Positive leg/arm angles swing forward; the whole clip loops.
const CLIP_KEYS: Record<HumanClip, readonly Keyframe[]> = {
  idle: [
    { t: 0, pose: pose({ armLX: 0.04, armRX: -0.04 }) },
    { t: 0.5, pose: pose({ lean: 0.015, head: 0.02, armLX: 0.07, armRX: -0.07 }) },
    { t: 1, pose: pose({ armLX: 0.04, armRX: -0.04 }) },
  ],
  walk: [
    { t: 0, pose: pose({ legLX: 0.6, legRX: -0.6, armLX: -0.5, armRX: 0.5, footRX: 0.3 }) },
    { t: 0.25, pose: pose({ legLX: 0.1, legRX: 0.1, lean: 0.04 }) },
    { t: 0.5, pose: pose({ legLX: -0.6, legRX: 0.6, armLX: 0.5, armRX: -0.5, footLX: 0.3 }) },
    { t: 0.75, pose: pose({ legLX: 0.1, legRX: 0.1, lean: 0.04 }) },
    { t: 1, pose: pose({ legLX: 0.6, legRX: -0.6, armLX: -0.5, armRX: 0.5, footRX: 0.3 }) },
  ],
  sit: [
    {
      t: 0,
      pose: pose({
        drop: -0.44,
        legLX: -1.5,
        legRX: -1.5,
        footLX: 1.4,
        footRX: 1.4,
        armLX: 0.4,
        armRX: 0.4,
        lean: 0.06,
      }),
    },
    {
      t: 1,
      pose: pose({
        drop: -0.44,
        legLX: -1.5,
        legRX: -1.5,
        footLX: 1.4,
        footRX: 1.4,
        armLX: 0.44,
        armRX: 0.44,
        lean: 0.07,
      }),
    },
  ],
  sleep: [
    {
      t: 0,
      pose: pose({ drop: -0.68, lean: -1.45, legLX: 0.08, legRX: 0.08, armLX: 0.1, armRX: 0.1 }),
    },
    {
      t: 1,
      pose: pose({ drop: -0.7, lean: -1.45, legLX: 0.05, legRX: 0.05, armLX: 0.12, armRX: 0.12 }),
    },
  ],
  // Eating standing up (the sim eats at the fridge or table, not always in a
  // chair): one hand lifts to the mouth and back while the body stays upright.
  eat: [
    { t: 0, pose: pose({ armRX: 0.55, armLX: 0.1, lean: 0.03 }) },
    { t: 0.4, pose: pose({ armRX: 1.45, armLX: 0.12, lean: 0.06, head: -0.08 }) },
    { t: 0.7, pose: pose({ armRX: 1.1, armLX: 0.1, lean: 0.04, head: 0.02 }) },
    { t: 1, pose: pose({ armRX: 0.55, armLX: 0.1, lean: 0.03 }) },
  ],
  talk: [
    { t: 0, pose: pose({ head: 0.04, armLX: 0.3, armRX: 0.35, lean: 0.02 }) },
    { t: 0.33, pose: pose({ head: -0.05, armLX: 0.5, armRX: 0.2, lean: 0.02 }) },
    { t: 0.66, pose: pose({ head: 0.06, armLX: 0.25, armRX: 0.55, lean: 0.03 }) },
    { t: 1, pose: pose({ head: 0.04, armLX: 0.3, armRX: 0.35, lean: 0.02 }) },
  ],
  drive: [
    {
      t: 0,
      pose: pose({ drop: -0.44, legLX: -1.4, legRX: -1.4, footLX: 1.4, footRX: 1.4, armLX: 1.2, armRX: 1.2, lean: 0.1 }),
    },
    {
      t: 1,
      pose: pose({ drop: -0.44, legLX: -1.4, legRX: -1.4, footLX: 1.4, footRX: 1.4, armLX: 1.23, armRX: 1.23, lean: 0.11 }),
    },
  ],
};

/** Sample a clip at `t` in [0, 1), smoothing between keys. */
export function poseAt(clip: HumanClip, t: number): Pose {
  const keys = CLIP_KEYS[clip];
  const u = t <= 0 ? 0 : t >= 1 ? 0.999999 : t;
  let i = 0;
  while (i < keys.length - 2 && u > keys[i + 1]!.t) i += 1;
  const a = keys[i]!;
  const b = keys[i + 1]!;
  const span = b.t - a.t || 1;
  const k = (u - a.t) / span;
  const s = k * k * (3 - 2 * k);
  const mix = (x: number, y: number): number => x + (y - x) * s;
  return {
    torso: mix(a.pose.torso, b.pose.torso),
    head: mix(a.pose.head, b.pose.head),
    armLX: mix(a.pose.armLX, b.pose.armLX),
    armRX: mix(a.pose.armRX, b.pose.armRX),
    legLX: mix(a.pose.legLX, b.pose.legLX),
    legRX: mix(a.pose.legRX, b.pose.legRX),
    footLX: mix(a.pose.footLX, b.pose.footLX),
    footRX: mix(a.pose.footRX, b.pose.footRX),
    lean: mix(a.pose.lean, b.pose.lean),
    drop: mix(a.pose.drop, b.pose.drop),
  };
}

// ---- Box geometry and skinning ----

type Vec3 = readonly [number, number, number];

interface Vertex {
  part: number;
  /** Offset from the part's joint pivot, rotated per frame. */
  px: number;
  py: number;
  pz: number;
  region: number;
  normal: Vec3;
}

/** The pivot a part swings about. */
function jointOrigin(joint: JointName): Vec3 {
  switch (joint) {
    case 'torso':
      return [0, HIP_Y, 0];
    case 'head':
      return [0, NECK_Y, 0];
    case 'armL':
      return [-SHOULDER_X, SHOULDER_Y, 0];
    case 'armR':
      return [SHOULDER_X, SHOULDER_Y, 0];
    case 'legL':
      return [-HIP_X, HIP_Y, 0];
    case 'legR':
      return [HIP_X, HIP_Y, 0];
    case 'footL':
      return [-HIP_X, HIP_Y, 0];
    case 'footR':
      return [HIP_X, HIP_Y, 0];
  }
}

/** Angle a joint rotates by this frame. Feet ride on their shin's angle plus a flex. */
function jointAngle(joint: JointName, p: Pose): number {
  switch (joint) {
    case 'torso':
      return p.torso;
    case 'head':
      return p.head;
    case 'armL':
      return p.armLX;
    case 'armR':
      return p.armRX;
    case 'legL':
      return p.legLX;
    case 'legR':
      return p.legRX;
    case 'footL':
      return p.legLX + p.footLX;
    case 'footR':
      return p.legRX + p.footRX;
  }
}

function rotateX(x: number, y: number, z: number, angle: number): [number, number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [x, y * c - z * s, y * s + z * c];
}

export interface HumanMeshData {
  positions: Float32Array;
  /** One row per (clip, frame); two texels of four floats per vertex. */
  vat: Float32Array;
  /** Mesh-local region id per vertex, fed to the shader as `aRegion`. */
  regions: Float32Array;
  /** VAT texture size, so the caller can make the texture fit. */
  vatWidth: number;
  vatHeight: number;
  vertexCount: number;
}

/**
 * Build the human mesh and its VAT. `vat` is laid out row-major,
 * row = clip * VAT_FRAMES + frame, and within a row each vertex owns two texels:
 * (x, y, z, 0) then (nx, ny, nz, 0). Positions are metres, feet at the origin.
 */
export function createHumanMesh(): HumanMeshData {
  const positions: number[] = [];
  const regions: number[] = [];
  const vertices: Vertex[] = [];

  for (let partIndex = 0; partIndex < PARTS.length; partIndex += 1) {
    const part = PARTS[partIndex]!;
    const pivot = jointOrigin(part.joint);
    const hw = part.w / 2;
    const hh = part.h / 2;
    const hd = part.d / 2;
    // Six faces, each its own normal so box edges stay sharp.
    const faces: { n: Vec3; c: Vec3[] }[] = [
      { n: [1, 0, 0], c: [[hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd], [hw, -hh, hd]] },
      { n: [-1, 0, 0], c: [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]] },
      { n: [0, 1, 0], c: [[-hw, hh, -hd], [-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd]] },
      { n: [0, -1, 0], c: [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]] },
      { n: [0, 0, 1], c: [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]] },
      { n: [0, 0, -1], c: [[-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd], [hw, -hh, -hd]] },
    ];
    for (const face of faces) {
      // Two triangles per face, 0-1-2 then 0-2-3, matching the winding above.
      for (const vi of [0, 1, 2, 0, 2, 3]) {
        const local = face.c[vi]!;
        const x = part.x + local[0];
        const y = part.y + local[1];
        const z = part.z + local[2];
        positions.push(x, y, z);
        regions.push(part.region);
        vertices.push({
          part: partIndex,
          px: x - pivot[0],
          py: y - pivot[1],
          pz: z - pivot[2],
          region: part.region,
          normal: face.n,
        });
      }
    }
  }

  const vertexCount = vertices.length;
  const texelsPerVertex = 2;
  const vatWidth = vertexCount * texelsPerVertex;
  const vatHeight = HUMAN_CLIPS.length * VAT_FRAMES;
  const vat = new Float32Array(vatWidth * vatHeight * 4);

  for (let c = 0; c < HUMAN_CLIPS.length; c += 1) {
    const clip = HUMAN_CLIPS[c]!;
    for (let f = 0; f < VAT_FRAMES; f += 1) {
      const p = poseAt(clip, f / VAT_FRAMES);
      const row = c * VAT_FRAMES + f;
      const rowBase = row * vatWidth * 4;
      for (let v = 0; v < vertexCount; v += 1) {
        const vert = vertices[v]!;
        const part = PARTS[vert.part]!;
        const pivot = jointOrigin(part.joint);
        const angle = jointAngle(part.joint, p);
        // Swing the part about its joint, then lean the whole body about the hips.
        const [rx, ry, rz] = rotateX(vert.px, vert.py, vert.pz, angle);
        const [nx, ny, nz] = rotateX(vert.normal[0], vert.normal[1], vert.normal[2], angle);
        const [jx, jy, jz] = pivot;
        // +lean tips the body forward (toward +Z, the facing direction).
        const [lx, ly, lz] = rotateX(rx, ry + jy - HIP_Y, rz, p.lean);
        const [onx, ony, onz] = rotateX(nx, ny, nz, p.lean);
        const px = jx + lx;
        const py = ly + HIP_Y + p.drop;
        const pz = jz + lz;
        const base = rowBase + v * texelsPerVertex * 4;
        vat[base] = px;
        vat[base + 1] = py;
        vat[base + 2] = pz;
        vat[base + 4] = onx;
        vat[base + 5] = ony;
        vat[base + 6] = onz;
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    vat,
    regions: new Float32Array(regions),
    vatWidth,
    vatHeight,
    vertexCount,
  };
}

// ---- Instance appearance ----

/** Skin and hair tones, chosen deterministically, so the town is varied but stable. */
const SKIN_TONES = [0xf1c9a5, 0xd9a066, 0xb07a52, 0x8a5a3c, 0x6b4530];
const HAIR_TONES = [0x2a211c, 0x4a3226, 0x7a5530, 0xc9a25a, 0x8c8c8c];
const SHIRTS = [0x5170b0, 0x8d5b46, 0x5f8f4e, 0xc84a3c, 0x9a7a3c, 0x6f7b86];

export interface HumanLook {
  skin: number;
  hair: number;
  shirt: number;
  trousers: number;
  dark: number;
}

/** A stable look per id: same person, same clothes, every visit. */
export function lookFor(id: string | number): HumanLook {
  const text = String(id);
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  const pick = <T>(list: readonly T[]): T => list[hash % list.length]!;
  return {
    skin: pick(SKIN_TONES),
    hair: pick(HAIR_TONES),
    shirt: pick(SHIRTS),
    trousers: 0x3a3f47,
    dark: 0x22262b,
  };
}
