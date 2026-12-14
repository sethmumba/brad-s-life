// Minimap (instruction.md step 11.4, world.md §11): a small top-down map of the
// town with the roads, buildings, the places Alex can walk to and a dot for
// Alex. The static map is painted once, then blitted each update, so a frame
// only moves dots. Clicking the map walks Alex to the nearest path node.
// Canvas 2D only; no Three.js.
import { CROWD_NEAR_METRES } from '../../sim/crowd.ts';
import type { SimState } from '../../sim/state.ts';
import type { WorldData } from '../../sim/world.ts';
import { hudPanel } from './hud-root.ts';
import { miniToWorld, worldToMini } from './pick.ts';
import type { WorldBounds } from './pick.ts';
import type { WorldIndex } from './world-index.ts';

const SIZE = 180;
const PAD = 6;
const DOT = 3;
const BACKGROUND = 'rgba(8, 16, 24, 0.85)';
const GROUND = '#2c3d2c';
const ROAD = '#565d66';
const BUILDING = '#8d7a5f';
const PLACE = '#ffd76b';
const ALEX = '#59e0ff';
const NPC = '#f2f2f2';

/** Fixed bounds around the built world, plus the near-camera halo radius. */
function boundsFor(world: WorldData): WorldBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const take = (x: number, z: number): void => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  };
  for (const road of world.map.roads) {
    take(road.cx - road.w / 2, road.cz - road.h / 2);
    take(road.cx + road.w / 2, road.cz + road.h / 2);
  }
  for (const building of [...world.district.buildings, ...world.services.buildings]) {
    take(building.footprint.minX, building.footprint.minZ);
    take(building.footprint.maxX, building.footprint.maxZ);
  }
  for (const field of world.farm.fields) {
    take(field.minX, field.minZ);
    take(field.maxX, field.maxZ);
  }
  const airportDoor = world.airport.location.entrances[0];
  if (airportDoor) take(airportDoor.x, airportDoor.z);
  return { minX: minX - 8, maxX: maxX + 8, minZ: minZ - 8, maxZ: maxZ + 8 };
}

export interface Minimap {
  element: HTMLDivElement;
  /** Move the dots. */
  update(state: SimState): void;
}

/**
 * Draw the fixed part of the map into a context: ground, roads, building
 * rectangles and door pins. Pure canvas work, so the headless check can paint
 * it into its own canvas and confirm the map has content.
 */
export function paintMinimap(
  paint: CanvasRenderingContext2D,
  world: WorldData,
  index: WorldIndex,
  bounds: WorldBounds,
  width: number,
  height: number,
  unit: number,
): void {
  paint.fillStyle = BACKGROUND;
  paint.fillRect(0, 0, width, height);
  paint.fillStyle = GROUND;
  paint.fillRect(PAD * unit, PAD * unit, width - 2 * PAD * unit, height - 2 * PAD * unit);

  paint.strokeStyle = ROAD;
  paint.lineWidth = 3 * unit;
  for (const road of world.map.roads) {
    const a = worldToMini(road.cx - road.w / 2, road.cz - road.h / 2, bounds, width, height);
    const b = worldToMini(road.cx + road.w / 2, road.cz + road.h / 2, bounds, width, height);
    paint.beginPath();
    paint.moveTo(a.px, a.py);
    paint.lineTo(b.px, b.py);
    paint.stroke();
  }

  // Every building, one rect each at the shared building colour.
  paint.fillStyle = BUILDING;
  for (const building of index.buildings) {
    if (building.kind === 'park' || building.kind === 'market') continue;
    const a = worldToMini(building.rect.minX, building.rect.minZ, bounds, width, height);
    const b = worldToMini(building.rect.maxX, building.rect.maxZ, bounds, width, height);
    paint.fillRect(
      a.px,
      a.py,
      Math.max(1.5 * unit, b.px - a.px),
      Math.max(1.5 * unit, b.py - a.py),
    );
  }

  // Doors, so the map shows where places open onto the street.
  paint.fillStyle = PLACE;
  for (const location of world.locations.all()) {
    for (const entrance of location.entrances) {
      const p = worldToMini(entrance.x, entrance.z, bounds, width, height);
      paint.beginPath();
      paint.arc(p.px, p.py, 2 * unit, 0, Math.PI * 2);
      paint.fill();
    }
  }
}

/** The world rectangle the minimap shows, padded a little past the built town. */
export function minimapBounds(world: WorldData): WorldBounds {
  return boundsFor(world);
}

export function createMinimap(
  host: HTMLElement,
  world: WorldData,
  index: WorldIndex,
  onWalk: (x: number, z: number) => void,
): Minimap {
  const panel = hudPanel();
  panel.id = 'minimap';
  panel.style.padding = '4px';
  const dpr = Math.min(2, Math.max(1, Math.round(window.devicePixelRatio)));
  const canvas = document.createElement('canvas');
  const w = SIZE * dpr;
  canvas.width = w;
  canvas.height = w;
  canvas.style.width = `${SIZE}px`;
  canvas.style.height = `${SIZE}px`;
  canvas.style.display = 'block';
  canvas.style.cursor = 'crosshair';
  canvas.style.borderRadius = '4px';
  panel.appendChild(canvas);
  host.appendChild(panel);

  const bounds = boundsFor(world);
  const ctx = canvas.getContext('2d');

  function toPx(x: number, z: number): { px: number; py: number } {
    return worldToMini(x, z, bounds, w, w);
  }

  // The static map, painted once into an offscreen canvas.
  const base = document.createElement('canvas');
  base.width = w;
  base.height = w;
  const paint = base.getContext('2d');
  if (paint) paintMinimap(paint, world, index, bounds, w, w, dpr);

  // A re-used world-units-to-pixels scale, for the materialise halo.
  const scale = w / Math.max(1e-6, bounds.maxX - bounds.minX);

  function update(state: SimState): void {
    if (!ctx) return;
    ctx.clearRect(0, 0, w, w);
    ctx.drawImage(base, 0, 0);

    // Named people: white dots. Far ones are still on the map, just faint.
    ctx.fillStyle = NPC;
    for (const npc of state.npcs ?? []) {
      const p = toPx(npc.x, npc.z);
      ctx.beginPath();
      ctx.arc(p.px, p.py, 1.8 * dpr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Alex: a ring that clears and dims when the clock is running, so the map
    // says whether time is passing; a solid dot always sits on his spot.
    const alex = toPx(state.character.x, state.character.z);
    const pulse = state.speed === 0 ? 1 : 0.55 + 0.45 * Math.sin(performance.now() / 300);
    ctx.strokeStyle = ALEX;
    ctx.lineWidth = 1.5 * dpr;
    ctx.globalAlpha = pulse;
    ctx.beginPath();
    ctx.arc(alex.px, alex.py, (DOT + 3) * dpr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = ALEX;
    ctx.beginPath();
    ctx.arc(alex.px, alex.py, DOT * dpr, 0, Math.PI * 2);
    ctx.fill();

    // The materialise radius, so the map shows how far the crowd is drawn.
    ctx.strokeStyle = 'rgba(89,224,255,0.25)';
    ctx.beginPath();
    ctx.arc(alex.px, alex.py, CROWD_NEAR_METRES * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  canvas.addEventListener('click', (event) => {
    const rect = canvas.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * w;
    const py = ((event.clientY - rect.top) / rect.height) * w;
    const point = miniToWorld(px, py, bounds, w, w);
    onWalk(point.x, point.z);
  });

  return { element: panel, update };
}
