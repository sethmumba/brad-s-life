// Tier-2 NPCs on screen (instruction.md step 8.2): one differently coloured
// capsule per named person, plus a name label shown on hover. Visuals are skins
// over sim data — positions and names come from the worker's SimState.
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

/** A stable colour per NPC id (one material each). */
const NPCS: ReadonlyArray<{ id: string; name: string; colour: number }> = [
  { id: 'npc_mother', name: 'Diane Morgan', colour: 0xb0648a },
  { id: 'npc_friend', name: 'Sam Okafor', colour: 0x4f9a72 },
  { id: 'npc_boss', name: 'Grace Whitfield', colour: 0x9a7a3c },
];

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
  const holders = new Map<string, THREE.Group>();
  const labels = new Map<string, THREE.Sprite>();
  const targets = new Map<string, { x: number; z: number; heading: number }>();
  const pickables: THREE.Object3D[] = [];

  for (const spec of NPCS) {
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshLambertMaterial({ color: spec.colour }),
    );
    mesh.position.y = CHARACTER_Y;
    mesh.userData.npcId = spec.id;
    const holder = new THREE.Group();
    holder.add(mesh);
    const label = nameLabel(spec.name);
    label.position.y = LENGTH + RADIUS * 2 + 0.35;
    holder.add(label);
    holders.set(spec.id, holder);
    labels.set(spec.id, label);
    group.add(holder);
    pickables.push(mesh);
  }

  function update(npcs: readonly NpcState[]): void {
    for (const npc of npcs) {
      const holder = holders.get(npc.id);
      if (!holder) continue;
      const target = targets.get(npc.id);
      if (!target) {
        // First sighting: sit on the body, no slide from the origin.
        targets.set(npc.id, { x: npc.x, z: npc.z, heading: npc.heading });
        holder.position.set(npc.x, 0, npc.z);
        holder.rotation.y = npc.heading;
        continue;
      }
      target.x = npc.x;
      target.z = npc.z;
      target.heading = npc.heading;
    }
  }

  // Damped follow, so a 6 Hz sim still glides at 60 fps without an allocation.
  function smooth(dt: number): void {
    const k = 1 - Math.exp(-14 * dt);
    for (const [id, target] of targets) {
      const holder = holders.get(id);
      if (!holder) continue;
      holder.position.x += (target.x - holder.position.x) * k;
      holder.position.z += (target.z - holder.position.z) * k;
      let d = ((target.heading - holder.rotation.y + Math.PI) % (2 * Math.PI)) - Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      holder.rotation.y += d * k;
    }
  }

  function setHovered(npcId: string | null): void {
    for (const [id, label] of labels) label.visible = id === npcId;
  }

  function npcIdFor(object: THREE.Object3D): string | null {
    let node: THREE.Object3D | null = object;
    while (node) {
      const id = node.userData.npcId;
      if (typeof id === 'string') return id;
      node = node.parent;
    }
    return null;
  }

  return { group, update, smooth, setHovered, pickables: () => pickables, npcIdFor };
}
