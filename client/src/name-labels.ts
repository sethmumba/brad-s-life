// Name pills for the named people (instruction.md steps 8.2, 11.3; atlas in
// step 12.3). Every name is painted once into ONE canvas atlas, and each label
// is a small billboard mesh whose UVs sit on its own row, so sixteen NPCs share
// a single material instead of owning a SpriteMaterial each (CLAUDE.md §5:
// under 15 materials, one texture atlas).
//
// Labels never change text, so nothing repaints after build. The mesh is turned
// toward the camera each frame by the caller copying its quaternion.
import * as THREE from 'three';

const COLUMNS = 1;
const ROWS = 16;
const CELL_WIDTH = 512;
const CELL_HEIGHT = 64;
const LABEL_FONT = '600 24px ui-monospace, Consolas, monospace';
const PAD = 12;

export interface NameLabel {
  mesh: THREE.Mesh;
}

interface LabelAtlas {
  /** Draw a name into the next free row and return a billboard for it. */
  label(name: string): NameLabel;
  /** The one shared material (checked by the step check). */
  readonly material: THREE.MeshBasicMaterial;
}

export function createNameLabels(): LabelAtlas {
  const hasDom = typeof document !== 'undefined';
  const canvas = hasDom ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = CELL_WIDTH * COLUMNS;
    canvas.height = CELL_HEIGHT * ROWS;
  }
  const ctx = canvas?.getContext('2d') ?? null;
  const texture = new THREE.CanvasTexture(canvas ?? undefined);
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  let used = 0;

  function label(name: string): NameLabel {
    const row = used % ROWS;
    used += 1;
    let width = CELL_WIDTH;
    if (ctx && canvas) {
      ctx.font = LABEL_FONT;
      width = Math.min(CELL_WIDTH, Math.ceil(ctx.measureText(name).width) + PAD * 2);
      const x = 0;
      const y = row * CELL_HEIGHT;
      const r = CELL_HEIGHT / 2 - 2;
      ctx.fillStyle = 'rgba(8, 16, 24, 0.8)';
      ctx.beginPath();
      ctx.moveTo(x + 2 + r, y + 2);
      ctx.lineTo(x + width - 2 - r, y + 2);
      ctx.arcTo(x + width - 2, y + 2, x + width - 2, y + 2 + r, r);
      ctx.lineTo(x + width - 2, y + CELL_HEIGHT - 2 - r);
      ctx.arcTo(x + width - 2, y + CELL_HEIGHT - 2, x + width - 2 - r, y + CELL_HEIGHT - 2, r);
      ctx.lineTo(x + 2 + r, y + CELL_HEIGHT - 2);
      ctx.arcTo(x + 2, y + CELL_HEIGHT - 2, x + 2, y + CELL_HEIGHT - 2 - r, r);
      ctx.lineTo(x + 2, y + 2 + r);
      ctx.arcTo(x + 2, y + 2, x + 2 + r, y + 2, r);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#eaf4ff';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, x + PAD, y + CELL_HEIGHT / 2 + 1);
      texture.needsUpdate = true;
    }
    // Row `row`, columns 0..width/CELL_WIDTH of the shared texture.
    const u1 = width / CELL_WIDTH;
    const v0 = 1 - ((row + 1) * CELL_HEIGHT) / (CELL_HEIGHT * ROWS);
    const v1 = 1 - (row * CELL_HEIGHT) / (CELL_HEIGHT * ROWS);
    const geometry = new THREE.PlaneGeometry(1, 1);
    const uv = geometry.getAttribute('uv');
    uv.setXY(0, 0, v1);
    uv.setXY(1, u1, v1);
    uv.setXY(2, 0, v0);
    uv.setXY(3, u1, v0);
    uv.needsUpdate = true;
    const mesh = new THREE.Mesh(geometry, material);
    // A pill keeps the text's aspect: scale is decided from the measured width.
    const height = 0.66;
    mesh.scale.set((height * width) / CELL_HEIGHT, height, 1);
    mesh.visible = false;
    return { mesh };
  }

  return { label, material };
}
