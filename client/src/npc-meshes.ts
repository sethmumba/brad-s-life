// Tier-2 NPCs on screen (instruction.md steps 8.2, 8.6): one capsule per named
// person, plus a name label shown on hover. Visuals are skins over sim data —
// positions, names and the roster come from the worker's SimState, so adding a
// person needs no change here. Capsules are made on first sighting and share a
// handful of clothing colours, keeping the material count low.
// Three.js lives only in /client.
import * as THREE from 'three';
import type { NpcState } from '../../sim/state.ts';
import { CHARACTER_Y } from './character.ts';

const RADIUS = 0.28;
const LENGTH = 1.0;
/** Metres the name pill floats above the head. */
const LABEL_HEIGHT_M = 0.66;
const LABEL_CANVAS_W = 384;
const LABEL_CANVAS_H = 64;
const LABEL_FONT = '600 24px ui-monospace, Consolas, monospace';

/** A few clothing colours, shared by every capsule (under the material budget). */
const CLOTHING = [0xb0648a, 0x4f9a72, 0x9a7a3c, 0x5170b0, 0x8a5a4a, 0x5f7f8f];
const materials = new Map<number, THREE.MeshLambertMaterial>();

/** Stable colour per person, so the same meat sack stays the same tint. */
function colourFor(npcId: string): number {
  let hash = 0;
  for (let i = 0; i < npcId.length; i += 1) hash = (hash * 31 + npcId.charCodeAt(i)) >>> 0;
  return CLOTHING[hash % CLOTHING.length]!;
}

interface Tracked {
  holder: THREE.Group;
  mesh: THREE.Mesh;
  label: THREE.Sprite;
  x: number;
  z: number;
  heading: number;
  /** Set once the body has been seen, so the first paint does not slide. */
  placed: boolean;
}

export interface NpcMesh {
  group: THREE.Group;
  /** Retarget every NPC capsule from the latest state (6 Hz). */
  update(npcs: readonly NpcState[]): void;
  /** Ease the capsules toward their targets every frame, so 6 Hz reads smooth. */
  smooth(dtSeconds: number): void;
  /** Show the name of whichever NPC is hovered; null hides all labels. */
  setHovered(npcId: string | null): void;
  /** Raycast targets, so the client can tell which capsule was hovered. */
  pickables(): THREE.Object3D[];
  /** Map a picked object back to its NPC id. */
  npcIdFor(object: THREE.Object3D): string | null;
}

/** A fixed-size canvas pill with one name; repainted never (names never change). */
function nameLabel(name: string): THREE.Sprite {
  const hasDom = typeof document !== 'undefined';
  const canvas = hasDom ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = LABEL_CANVAS_W;
    canvas.height = LABEL_CANVAS_H;
  }
  const ctx = canvas?.getContext('2d') ?? null;
  const texture = new THREE.CanvasTexture(canvas ?? undefined);
  texture.minFilter = THREE.LinearFilter;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }),
  );
  sprite.visible = false;
  if (!ctx || !canvas) return sprite;

  ctx.font = LABEL_FONT;
  const width = Math.min(
    LABEL_CANVAS_W,
    Math.ceil(ctx.measureText(name).width) + 24,
  );
  const r = LABEL_CANVAS_H / 2 - 2;
  ctx.fillStyle = 'rgba(8, 16, 24, 0.8)';
  ctx.beginPath();
  ctx.moveTo(2 + r, 2);
  ctx.lineTo(width - 2 - r, 2);
  ctx.arcTo(width - 2, 2, width - 2, 2 + r, r);
  ctx.lineTo(width - 2, LABEL_CANVAS_H - 2 - r);
  ctx.arcTo(width - 2, LABEL_CANVAS_H - 2, width - 2 - r, LABEL_CANVAS_H - 2, r);
  ctx.lineTo(2 + r, LABEL_CANVAS_H - 2);
  ctx.arcTo(2, LABEL_CANVAS_H - 2, 2, LABEL_CANVAS_H - 2 - r, r);
  ctx.lineTo(2, 2 + r);
  ctx.arcTo(2, 2, 2 + r, 2, r);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#eaf4ff';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 12, LABEL_CANVAS_H / 2 + 1);
  texture.needsUpdate = true;
  sprite.scale.set((LABEL_HEIGHT_M * width) / LABEL_CANVAS_H, LABEL_HEIGHT_M, 1);
  return sprite;
}

export function createNpcMeshes(): NpcMesh {
  const group = new THREE.Group();
  const geometry = new THREE.CapsuleGeometry(RADIUS, LENGTH, 4, 8);
  const byId = new Map<string, Tracked>();
  const pickableToId = new Map<THREE.Object3D, string>();
  const pickables: THREE.Object3D[] = [];

  function add(npc: NpcState): Tracked {
    // One material per clothing colour, created once and shared.
    const key = colourFor(npc.id);
    const material =
      materials.get(key) ?? new THREE.MeshLambertMaterial({ color: key });
    materials.set(key, material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = CHARACTER_Y;
    mesh.userData.npcId = npc.id;
    const holder = new THREE.Group();
    holder.add(mesh);
    const label = nameLabel(npc.name);
    label.position.y = LENGTH + RADIUS * 2 + 0.35;
    holder.add(label);
    group.add(holder);
    pickableToId.set(mesh, npc.id);
    pickables.push(mesh);
    const tracked: Tracked = {
      holder,
      mesh,
      label,
      x: npc.x,
      z: npc.z,
      heading: npc.heading,
      placed: false,
    };
    byId.set(npc.id, tracked);
    return tracked;
  }

  function update(npcs: readonly NpcState[]): void {
    for (const npc of npcs) {
      const tracked = byId.get(npc.id) ?? add(npc);
      tracked.x = npc.x;
      tracked.z = npc.z;
      tracked.heading = npc.heading;
      if (!tracked.placed) {
        // First sighting: sit on the body, no slide from the origin.
        tracked.placed = true;
        tracked.holder.position.set(npc.x, 0, npc.z);
        tracked.holder.rotation.y = npc.heading;
      }
    }
  }

  // Damped follow, so a 6 Hz sim still glides at 60 fps without an allocation.
  function smooth(dt: number): void {
    const k = 1 - Math.exp(-14 * dt);
    for (const tracked of byId.values()) {
      if (!tracked.placed) continue;
      const holder = tracked.holder;
      holder.position.x += (tracked.x - holder.position.x) * k;
      holder.position.z += (tracked.z - holder.position.z) * k;
      let d = ((tracked.heading - holder.rotation.y + Math.PI) % (2 * Math.PI)) - Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      holder.rotation.y += d * k;
    }
  }

  function setHovered(npcId: string | null): void {
    for (const [id, tracked] of byId) tracked.label.visible = id === npcId;
  }

  function npcIdFor(object: THREE.Object3D): string | null {
    let node: THREE.Object3D | null = object;
    while (node) {
      const id = node.userData.npcId;
      if (typeof id === 'string') return id;
      node = node.parent;
    }
    return pickableToId.get(object) ?? null;
  }

  return { group, update, smooth, setHovered, pickables: () => pickables, npcIdFor };
}
