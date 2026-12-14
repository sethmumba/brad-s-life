// Chunk streaming and distance LOD (instruction.md step 12.2).
//
// The world is cut into 100 m squares. Each chunk registers a near-detail
// object and, optionally, a cheaper far-detail one. Every frame this module
// picks one of the two by camera distance and unloads the rest, so only what is
// near the camera is drawn. Fog hides the switch, and the threshold grows with
// camera altitude so the overview camera still sees the whole map.
//
// `update` only reads numbers and writes `.visible` flags, so it allocates
// nothing per frame. No Three.js and no DOM: the objects are typed by the one
// property this module touches, which keeps the maths unit-testable headless.

export const CHUNK_SIZE = 100;

/** The 100 m square a world point falls in, as a stable string key. */
export function chunkKey(x: number, z: number): string {
  return `${Math.floor(x / CHUNK_SIZE)}:${Math.floor(z / CHUNK_SIZE)}`;
}

/** Centre of the square named by `key`, in world metres. */
export function chunkCentre(key: string): { x: number; z: number } {
  const [cx, cz] = key.split(':').map(Number);
  const half = CHUNK_SIZE / 2;
  return {
    x: (Number.isFinite(cx) ? cx! : 0) * CHUNK_SIZE + half,
    z: (Number.isFinite(cz) ? cz! : 0) * CHUNK_SIZE + half,
  };
}

/** Which detail level a chunk draws at its distance from the camera. */
export type LodLevel = 'near' | 'far' | 'hidden';

export function lodFor(distance: number, nearM: number, farM: number): LodLevel {
  if (distance <= nearM) return 'near';
  if (distance <= farM) return 'far';
  return 'hidden';
}

/** The one property the streamer needs, so tests can pass plain objects. */
export interface ChunkView {
  visible: boolean;
}

export interface ChunkStats {
  near: number;
  far: number;
  hidden: number;
}

export interface ChunkStream {
  readonly nearM: number;
  readonly farM: number;
  /** Register a chunk's near-detail view and, optionally, its far proxy. */
  add(key: string, near: ChunkView, far?: ChunkView | null): void;
  update(cameraX: number, cameraZ: number, cameraY?: number): void;
  /** Counts from the last update; mutated in place, so do not retain it. */
  readonly stats: ChunkStats;
}

/** Extra metres of draw range per metre of camera altitude. */
const ALTITUDE_STRETCH = 1.5;
/** Cap: the highest camera the rig can reach is the overview at ~260 m. */
const ALTITUDE_STRETCH_MAX = 260 * ALTITUDE_STRETCH;

export function createChunkStream(nearM = 70, farM = 160): ChunkStream {
  interface Entry {
    x: number;
    z: number;
    near: ChunkView;
    far: ChunkView | null;
    level: LodLevel | null;
  }
  const entries: Entry[] = [];
  const stats: ChunkStats = { near: 0, far: 0, hidden: 0 };

  function add(key: string, near: ChunkView, far?: ChunkView | null): void {
    const centre = chunkCentre(key);
    entries.push({ x: centre.x, z: centre.z, near, far: far ?? null, level: null });
  }

  function update(cameraX: number, cameraZ: number, cameraY = 0): void {
    // The overview camera sits 175 m up; without this the whole town would be
    // past the unload distance and the map would go blank.
    const stretch = Math.min(Math.max(0, cameraY) * ALTITUDE_STRETCH, ALTITUDE_STRETCH_MAX);
    const nearLimit = nearM + stretch;
    const farLimit = farM + stretch;
    let nearCount = 0;
    let farCount = 0;
    let hiddenCount = 0;

    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i]!;
      const distance = Math.hypot(cameraX - entry.x, cameraY, cameraZ - entry.z);
      const level = lodFor(distance, nearLimit, farLimit);
      if (level === 'near') nearCount += 1;
      else if (level === 'far') farCount += 1;
      else hiddenCount += 1;
      if (level === entry.level) continue;
      entry.level = level;
      if (level === 'near') {
        entry.near.visible = true;
        if (entry.far) entry.far.visible = false;
      } else if (level === 'far') {
        // No far proxy means the detail version is all there is.
        entry.near.visible = entry.far === null;
        if (entry.far) entry.far.visible = true;
      } else {
        entry.near.visible = false;
        if (entry.far) entry.far.visible = false;
      }
    }

    stats.near = nearCount;
    stats.far = farCount;
    stats.hidden = hiddenCount;
  }

  return { nearM, farM, add, update, stats };
}
