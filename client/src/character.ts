import * as THREE from 'three';

const RADIUS = 0.3;
const LENGTH = 1.1; // straight part; total height = LENGTH + 2 * RADIUS = 1.7 m
const GROUND_CLEARANCE = 0.02; // avoids z-fighting with the ground plane

/** Distance from the ground to the capsule's centre, so it stands on it. */
export const CHARACTER_Y = LENGTH / 2 + RADIUS + GROUND_CLEARANCE;

// Procedural motion, no animation system: the capsule bobs and leans while it
// walks and breathes while idle, so the two states look different for ~nothing.
/** Metres of travel per whole bob cycle. */
export const BOB_STRIDE_M = 1.4;
const BOB_HEIGHT = 0.05; // metres
const LEAN = 0.1; // radians forward lean while walking
const BREATH = 0.012; // metres, idle only
const POSE_DAMP = 8; // how fast a pose change eases in

/** Coarse body pose for the current action. Cheap stand-ins for animation. */
export type CharacterPose = 'stand' | 'sit' | 'lie' | 'eat';

interface PoseTarget {
  y: number;
  rotX: number;
}

// Base transform per pose; bob/lean are added on top of it.
const POSES: Record<CharacterPose, PoseTarget> = {
  stand: { y: CHARACTER_Y, rotX: 0 },
  sit: { y: CHARACTER_Y - 0.45, rotX: -0.1 },
  lie: { y: RADIUS + GROUND_CLEARANCE, rotX: -Math.PI / 2 },
  eat: { y: CHARACTER_Y, rotX: 0.25 },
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
  const geometry = new THREE.CapsuleGeometry(RADIUS, LENGTH, 4, 8);
  const material = new THREE.MeshLambertMaterial({ color: 0x2f6fd0 });
  const body = new THREE.Mesh(geometry, material);
  body.position.y = CHARACTER_Y;

  // A parent group carries position + heading; the body child carries bob/lean.
  const group = new THREE.Group();
  group.add(body);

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
  label.position.y = LENGTH + RADIUS * 2 + 0.35;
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

  let phase = 0;
  let lean = 0; // damped, so stopping settles instead of snapping upright
  let idleTime = 0;
  // Smoothed pose transform, so sitting/lying eases in instead of snapping.
  let poseY = CHARACTER_Y;
  let poseRotX = 0;

  function update(
    dt: number,
    moving: boolean,
    distanceMoved: number,
    pose: CharacterPose = 'stand',
  ): void {
    if (moving && distanceMoved > 0) {
      // Clamp a teleport (a long frame) so the phase cannot jump wildly.
      phase += (Math.min(distanceMoved, 2) / BOB_STRIDE_M) * Math.PI * 2;
      if (phase > Math.PI * 2) phase %= Math.PI * 2;
    }
    idleTime += dt;

    const targetLean = moving ? LEAN : 0;
    lean += (targetLean - lean) * (1 - Math.exp(-12 * dt));

    const target = POSES[pose];
    const k = 1 - Math.exp(-POSE_DAMP * dt);
    poseY += (target.y - poseY) * k;
    poseRotX += (target.rotX - poseRotX) * k;

    // One bob per stride; idle uses a slow breath instead.
    const bob = moving
      ? BOB_HEIGHT * Math.abs(Math.sin(phase))
      : BREATH * Math.sin(idleTime * 2);
    body.position.y = poseY + bob;
    body.rotation.x = poseRotX + lean;
  }

  return { group, update, setActionLabel, setLabelDistance };
}
