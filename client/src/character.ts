// The main character on screen (instruction.md steps 1.4, 2.6, 11.3).
//
// Alex is one low-poly human from human-rig.ts, drawn from his own instanced
// geometry so he shares the crowd's shader and VAT and costs one draw call. The
// clip follows the sim action (walk, sit, sleep, eat, talk, drive, idle) and the
// walk phase follows distance travelled, so a 6 Hz sim still reads smooth.
// Three.js lives only in /client.
import * as THREE from 'three';
import { createHumanBatch } from './human-mesh.ts';
import type { HumanBatch, HumanClip } from './human-mesh.ts';
import { HUMAN_HEIGHT, lookFor } from './human-rig.ts';

/** Alex's body is the reference height, so every other human scales from it. */
export const CHARACTER_Y = HUMAN_HEIGHT;
/** Metres of travel per walk cycle; matched to the baked clip's stride. */
export const BOB_STRIDE_M = 1.4;

/** Coarse body pose for the current action. Maps straight onto a baked clip. */
export type CharacterPose =
  | 'stand'
  | 'sit'
  | 'lie'
  | 'eat'
  | 'talk'
  | 'drive';

const POSE_CLIP: Record<CharacterPose, HumanClip> = {
  stand: 'idle',
  sit: 'sit',
  lie: 'sleep',
  eat: 'eat',
  talk: 'talk',
  drive: 'drive',
};

// The label is a small pill: a rounded translucent capsule with 12 px-scale
// text, so it stays readable at any zoom instead of a big square block.
const LABEL_FONT = '600 22px ui-monospace, Consolas, monospace';
const LABEL_PAD = 12;
const LABEL_HEIGHT_M = 0.7;
// Fixed canvas size: resizing a canvas after its texture was first uploaded
// leaves the GPU copy at the old size, so the label renders the previous text.
const LABEL_CANVAS_W = 512;
const LABEL_CANVAS_H = 64;

// Above this camera distance the label fades out, so a far view is uncluttered.
const LABEL_FADE_NEAR = 22;
const LABEL_FADE_FAR = 30;

export interface Character {
  group: THREE.Group;
  /**
   * dt in real seconds; distanceMoved in metres since the last frame; pose is
   * the body pose for the current action (defaults to standing).
   */
  update(
    dtSeconds: number,
    moving: boolean,
    distanceMoved: number,
    pose?: CharacterPose,
  ): void;
  /** Text shown above the head; '' hides the label. Repaints only on change. */
  setActionLabel(text: string): void;
  /** Camera distance in metres; the label fades out when the view is far. */
  setLabelDistance(distance: number): void;
}

export function createCharacter(): Character {
  // One instance of the shared human batch. The body sits at the group origin,
  // so the group keeps carrying world position and heading as before.
  const batch: HumanBatch = createHumanBatch(1);
  const group = new THREE.Group();
  group.add(batch.mesh);
  batch.setLook(0, lookFor('alex'));
  // Identity instance: the group carries position and heading, so the bake's
  // local body must sit at the origin at scale 1.
  batch.setInstance(0, 0, 0, 0, 1);
  batch.setAnim(0, 'idle', 0);
  batch.setCount(1);
  batch.upload();

  // ---- Action label ----
  // One fixed-size canvas + one sprite, repainted only when the text changes,
  // so per-frame cost is zero. Skipped headless (unit tests import this module
  // in Node, where there is no document).
  const hasDom = typeof document !== 'undefined';
  const canvas = hasDom ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = LABEL_CANVAS_W;
    canvas.height = LABEL_CANVAS_H;
  }
  const ctx = canvas?.getContext('2d') ?? null;
  const texture = new THREE.CanvasTexture(canvas ?? undefined);
  texture.minFilter = THREE.LinearFilter;
  const labelMaterial = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  });
  const label = new THREE.Sprite(labelMaterial);
  label.position.y = HUMAN_HEIGHT + 0.3;
  label.scale.set(1.4, LABEL_HEIGHT_M, 1);
  label.visible = false;
  group.add(label);
  let labelText = '';
  let labelOpacity = 1;
  let labelDistance = 0;

  // A rounded translucent pill behind the text: one path, no blur, so it
  // composites cheaply and reads as a badge rather than a block.
  function drawPill(ctx: CanvasRenderingContext2D, width: number): void {
    const r = LABEL_CANVAS_H / 2 - 2;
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
  }

  function setActionLabel(text: string): void {
    if (text === labelText) return;
    labelText = text;
    if (!ctx || !canvas || text === '') {
      label.visible = false;
      return;
    }
    // Fill only as much of the canvas as the text needs; scale keeps the aspect.
    ctx.font = LABEL_FONT;
    const width = Math.min(
      LABEL_CANVAS_W,
      Math.ceil(ctx.measureText(text).width) + LABEL_PAD * 2,
    );
    ctx.clearRect(0, 0, LABEL_CANVAS_W, LABEL_CANVAS_H);
    ctx.fillStyle = 'rgba(8, 16, 24, 0.78)';
    drawPill(ctx, width);
    ctx.fillStyle = '#eaf4ff';
    ctx.font = LABEL_FONT;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, LABEL_PAD, LABEL_CANVAS_H / 2 + 1);
    texture.needsUpdate = true;
    label.userData.text = text; // read by debug checks
    // Keep the sprite's aspect ratio so the text is not stretched.
    label.scale.set((LABEL_HEIGHT_M * width) / LABEL_CANVAS_H, LABEL_HEIGHT_M, 1);
    label.visible = true;
    applyLabelOpacity();
  }

  function applyLabelOpacity(): void {
    labelMaterial.opacity = labelOpacity;
    label.visible = labelText !== '' && labelOpacity > 0.01;
  }

  function setLabelDistance(distance: number): void {
    if (distance === labelDistance) return;
    labelDistance = distance;
    const next =
      distance <= LABEL_FADE_NEAR
        ? 1
        : distance >= LABEL_FADE_FAR
          ? 0
          : 1 - (distance - LABEL_FADE_NEAR) / (LABEL_FADE_FAR - LABEL_FADE_NEAR);
    if (Math.abs(next - labelOpacity) < 0.02) return;
    labelOpacity = next;
    if (labelText) applyLabelOpacity();
  }
  // ----------------------

  let walkPhase = 0;
  let idleClock = 0;
  // The clip on screen and the clip easing in, so a pose change crossfades.
  let clip: HumanClip = 'idle';
  let prevClip: HumanClip = 'idle';
  let blend = 1;
  let prevPhase = 0;
  let phase = 0;

  function update(
    dt: number,
    moving: boolean,
    distanceMoved: number,
    pose: CharacterPose = 'stand',
  ): void {
    idleClock += dt;
    const next = moving && pose === 'stand' ? 'walk' : POSE_CLIP[pose];

    // Distance drives the walk clip's phase; idle, sit and sleep breathe on the
    // clock instead. A clamp stops a teleport (a long frame) from jumping it.
    if (next === 'walk' && distanceMoved > 0) {
      walkPhase += Math.min(distanceMoved, 2) / BOB_STRIDE_M;
      walkPhase %= 1;
    }
    // A one-second walk cycle, a two-second idle breath, so they read at once.
    const clipLength = next === 'walk' ? 1 : 2;
    phase = next === 'walk' ? walkPhase : (idleClock / clipLength) % 1;

    if (next !== clip) {
      // Start the crossfade from whatever was on screen, at its current phase.
      prevClip = clip;
      prevPhase = phase;
      blend = 0;
      clip = next;
    }
    if (blend < 1) {
      blend = Math.min(1, blend + dt * 5); // ~0.2 s crossfade
    }
    batch.setAnim(0, clip, phase, prevClip, prevPhase, blend);
    batch.upload();
  }

  return { group, update, setActionLabel, setLabelDistance };
}
