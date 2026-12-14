// Tier-2 NPCs on screen (instruction.md steps 8.2, 8.6, 11.3): one instanced
// human batch for every named person, plus a name label shown on hover. Visuals
// are skins over sim data — positions, names and the roster come from the
// worker's SimState, so adding a person needs no change here. The batch shares
// the crowd's shader and VAT, so all the named people cost one draw call.
// Three.js lives only in /client.
import * as THREE from 'three';
import type { NpcState } from '../../sim/state.ts';
import { createHumanBatch } from './human-mesh.ts';
import type { HumanBatch, HumanClip } from './human-mesh.ts';
import { HUMAN_HEIGHT, lookFor } from './human-rig.ts';
import { planPeople } from './people-lod.ts';

const MAX = 16;
/** Metres the name pill floats above the head. */
const LABEL_HEIGHT_M = 0.66;
const LABEL_CANVAS_W = 384;
const LABEL_CANVAS_H = 64;
const LABEL_FONT = '600 24px ui-monospace, Consolas, monospace';
/** How close the cursor must be, in screen heights, to hover a person. */
const HOVER_RADIUS = 0.06;

interface Tracked {
  label: THREE.Sprite;
  /** Latest target from the sim. */
  tx: number;
  tz: number;
  theading: number;
  /** Where the body is drawn this frame. */
  x: number;
  z: number;
  heading: number;
  moving: boolean;
  /** What they are doing, so a seated person sits instead of standing. */
  action: NpcState['action'];
  /** Metres walked, to phase the walk clip. */
  stride: number;
  phase: number;
  clip: HumanClip;
  prevClip: HumanClip;
  blend: number;
  wasMoving: boolean;
  /** Set once the body has been seen, so the first paint does not slide. */
  placed: boolean;
  /** Distance LOD (step 12.2): false while the camera is far, so not drawn. */
  drawn: boolean;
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

/** The clip a named person's action reads as, when they are not walking. */
function clipForAction(action: NpcState['action']): HumanClip {
  switch (action) {
    case 'sleep':
      return 'sleep';
    case 'relax':
    case 'work':
    case 'eat':
    case 'study':
    case 'pay_bills':
      return 'sit';
    case 'talk_to':
      return 'talk';
    default:
      return 'idle';
  }
}

export interface NpcMesh {
  group: THREE.Group;
  /** Retarget every NPC body from the latest state (6 Hz). Bodies far from
   *  the camera are dropped (step 12.2 distance LOD). */
  update(npcs: readonly NpcState[], cameraX?: number, cameraZ?: number): void;
  /** Ease the bodies toward their targets every frame, so 6 Hz reads smooth. */
  smooth(dtSeconds: number): void;
  /** Show the name of whichever NPC is hovered; null hides all labels. */
  setHovered(npcId: string | null): void;
  /** The NPC nearest the cursor in screen space, or null. */
  pickAt(ndcX: number, ndcY: number, camera: THREE.Camera): string | null;
  /** Ids currently drawn, in batch-slot order, for checks and the HUD. */
  ids(): readonly string[];
  /** Is this body drawn right now? False when distance LOD dropped it. */
  isDrawn(id: string): boolean;
}

export function createNpcMeshes(): NpcMesh {
  const group = new THREE.Group();
  const batch: HumanBatch = createHumanBatch(MAX);
  group.add(batch.mesh);
  const byId = new Map<string, Tracked>();
  const slotIds: (string | null)[] = new Array(MAX).fill(null);
  // Reused by update(), so the 6 Hz update allocates nothing.
  const distances: number[] = [];
  const wasDrawn: boolean[] = [];
  // The body whose look each batch slot was painted for. LOD packs bodies into
  // different slots as they come and go, so a slot's colours must follow it.
  const slotOwner: (string | null)[] = new Array(MAX).fill(null);
  let count = 0;
  let hoveredId: string | null = null;

  // Scratch for the screen-space hover test.
  const projected = new THREE.Vector3();

  function add(npc: NpcState, slot: number): Tracked {
    batch.setLook(slot, lookFor(npc.id));
    const label = nameLabel(npc.name);
    // Tag for the headless check and the inspector, which find the pill by id.
    label.userData.npcId = npc.id;
    label.position.set(npc.x, HUMAN_HEIGHT + 0.35, npc.z);
    group.add(label);
    const tracked: Tracked = {
      label,
      tx: npc.x,
      tz: npc.z,
      theading: npc.heading,
      x: npc.x,
      z: npc.z,
      heading: npc.heading,
      moving: npc.moving,
      action: npc.action,
      stride: 0,
      phase: 0,
      clip: 'idle',
      prevClip: 'idle',
      blend: 1,
      wasMoving: npc.moving,
      placed: false,
      drawn: true,
    };
    byId.set(npc.id, tracked);
    return tracked;
  }

  /** Copy the sim's latest state onto a tracked body (first sighting snaps). */
  function applyState(tracked: Tracked, npc: NpcState): void {
    tracked.tx = npc.x;
    tracked.tz = npc.z;
    tracked.theading = npc.heading;
    tracked.moving = npc.moving;
    tracked.action = npc.action;
    if (!tracked.placed) {
      // First sighting: sit on the body, no slide from the origin.
      tracked.placed = true;
      tracked.x = npc.x;
      tracked.z = npc.z;
      tracked.heading = npc.heading;
    }
  }

  function update(npcs: readonly NpcState[], cameraX = 0, cameraZ = 0): void {
    // Step 12.2: a named person's sim runs everywhere, so without LOD all of
    // them would be drawn from the overview. Bodies far from the camera keep
    // simulating but are not uploaded to the batch.
    distances.length = 0;
    wasDrawn.length = 0;
    for (const npc of npcs) {
      const tracked = byId.get(npc.id);
      distances.push(Math.hypot((tracked?.x ?? npc.x) - cameraX, (tracked?.z ?? npc.z) - cameraZ));
      wasDrawn.push(tracked?.drawn ?? true);
    }
    const plan = planPeople(distances, wasDrawn);
    let slot = 0;
    for (let i = 0; i < npcs.length; i += 1) {
      const npc = npcs[i]!;
      const tracked = byId.get(npc.id);
      if (!tracked) {
        // First sighting at a drawn slot: sit the body where the sim put it.
        const created = add(npc, slot);
        created.drawn = true;
        slotIds[slot] = npc.id;
        slotOwner[slot] = npc.id;
        batch.setInstance(slot, created.x, created.z, created.heading, 1);
        slot += 1;
        continue;
      }
      applyState(tracked, npc);
      const drawn = plan[i] === 'detail';
      if (drawn !== tracked.drawn) {
        tracked.drawn = drawn;
        if (drawn) {
          // Re-entering the drawn band: sit on the sim's spot instead of
          // gliding across the map from wherever it was last drawn.
          tracked.x = tracked.tx;
          tracked.z = tracked.tz;
          tracked.heading = tracked.theading;
        } else {
          tracked.label.visible = false;
        }
      }
      if (!drawn) continue;
      slotIds[slot] = npc.id;
      if (slotOwner[slot] !== npc.id) {
        slotOwner[slot] = npc.id;
        batch.setLook(slot, lookFor(npc.id));
      }
      batch.setInstance(slot, tracked.x, tracked.z, tracked.heading, 1);
      batch.setAnim(slot, tracked.clip, tracked.phase, tracked.prevClip, tracked.phase, tracked.blend);
      if (hoveredId === npc.id) tracked.label.visible = true;
      slot += 1;
    }
    // Bodies past `count` are not drawn, and their labels hide with them.
    for (let j = Math.min(slot, MAX); j < MAX; j += 1) {
      slotIds[j] = null;
      slotOwner[j] = null;
    }
    count = slot;
    batch.mesh.visible = count > 0;
    batch.setCount(count);
    if (count > 0) batch.upload();
  }

  // Damped follow, so a 6 Hz sim still glides at 60 fps without an allocation.
  function smooth(dt: number): void {
    const k = 1 - Math.exp(-14 * dt);
    for (let i = 0; i < count; i += 1) {
      const id = slotIds[i];
      const tracked = id ? byId.get(id) : undefined;
      if (!tracked) continue;
      const lastX = tracked.x;
      const lastZ = tracked.z;
      tracked.x += (tracked.tx - tracked.x) * k;
      tracked.z += (tracked.tz - tracked.z) * k;
      let d = ((tracked.theading - tracked.heading + Math.PI) % (2 * Math.PI)) - Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      tracked.heading += d * k;

      const moved = Math.hypot(tracked.x - lastX, tracked.z - lastZ);
      const walking = moved > 0.003;
      if (walking) {
        tracked.stride = (tracked.stride + moved / 1.4) % 1;
        tracked.phase = tracked.stride;
      } else {
        tracked.phase = (tracked.phase + dt * 0.5) % 1;
      }
      const clip: HumanClip = walking ? 'walk' : clipForAction(tracked.action);
      if (clip !== tracked.clip) {
        tracked.prevClip = tracked.clip;
        tracked.clip = clip;
        tracked.blend = 0;
      }
      if (tracked.blend < 1) tracked.blend = Math.min(1, tracked.blend + dt * 5);
      batch.setInstance(i, tracked.x, tracked.z, tracked.heading, 1);
      batch.setAnim(
        i,
        tracked.clip,
        tracked.phase,
        tracked.prevClip,
        tracked.phase,
        tracked.blend,
      );
      tracked.label.position.set(tracked.x, HUMAN_HEIGHT + 0.35, tracked.z);
    }
    if (count > 0) batch.upload();
  }

  function setHovered(npcId: string | null): void {
    hoveredId = npcId;
    for (const [id, tracked] of byId) tracked.label.visible = id === npcId;
  }

  // The bodies are drawn by a VAT shader, so there is no instance matrix for the
  // raycaster to use. Project each head to the screen and take the nearest.
  function pickAt(ndcX: number, ndcY: number, camera: THREE.Camera): string | null {
    let best: string | null = null;
    let bestDist = HOVER_RADIUS;
    for (let i = 0; i < count; i += 1) {
      const id = slotIds[i];
      const tracked = id ? byId.get(id) : undefined;
      if (!id || !tracked) continue;
      projected.set(tracked.x, HUMAN_HEIGHT * 0.55, tracked.z).project(camera);
      if (projected.z > 1) continue;
      const dist = Math.hypot(projected.x - ndcX, projected.y - ndcY);
      if (dist < bestDist) {
        bestDist = dist;
        best = id;
      }
    }
    return best;
  }

  return {
    group,
    update,
    smooth,
    setHovered,
    pickAt,
    ids: () => slotIds.slice(0, count).filter((id): id is string => id !== null),
    isDrawn: (id) => byId.get(id)?.drawn ?? false,
  };
}
