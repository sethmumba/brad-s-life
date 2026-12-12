// Night life (instruction.md step 9.6): how dark it is, which windows are lit,
// and where the street lamps stand. Pure functions of the clock and the map, so
// the renderer draws the same night the sim reasons about and a headless test
// can check it. No Three.js, no DOM.

import type { ClockTime } from './location.ts';
import type { TownMap } from './map.ts';
import { SIDEWALK_WIDTH } from './map.ts';

/** The clock fields these night rules read; a full ClockState also fits. */
export type NightTime = Pick<ClockTime, 'hour' | 'minute'>;

/** Dusk begins, full dark at NIGHT_FULL_HOUR; dawn runs to DAWN_END_HOUR. */
export const DUSK_START_HOUR = 19;
export const NIGHT_FULL_HOUR = 21;
export const DAWN_START_HOUR = 5;
export const DAWN_END_HOUR = 7;

/** 0 = broad daylight, 1 = full night. Ramped, so lights fade not switch. */
export function nightLevel(clock: NightTime): number {
  const t = clock.hour + clock.minute / 60;
  if (t >= DUSK_START_HOUR && t < NIGHT_FULL_HOUR) {
    return (t - DUSK_START_HOUR) / (NIGHT_FULL_HOUR - DUSK_START_HOUR);
  }
  if (t >= NIGHT_FULL_HOUR || t < DAWN_START_HOUR) return 1;
  if (t < DAWN_END_HOUR) {
    return 1 - (t - DAWN_START_HOUR) / (DAWN_END_HOUR - DAWN_START_HOUR);
  }
  return 0;
}

function hash(id: string, index: number): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  h = (h + Math.imul(index + 1, 2654435761)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Shops, the café and the school only show light while they are open. */
function openAfterDark(type: string, t: number): boolean {
  switch (type) {
    case 'shop':
      return t >= 7 && t < 21;
    case 'clinic':
      return t >= 8 && t < 18;
    case 'school':
      return t >= 8 && t < 16;
    case 'cafe':
      // The same room is the late bar, so it burns light past midnight.
      return t >= 7 || t < 1;
    default:
      return true;
  }
}

/** True when this window should glow now. Residences light most windows; a
 * commercial window is dark once the place has closed. */
export function windowLit(
  buildingId: string,
  buildingType: string,
  index: number,
  clock: NightTime,
): boolean {
  const level = nightLevel(clock);
  if (level <= 0.05) return false;
  const t = clock.hour + clock.minute / 60;
  if (!openAfterDark(buildingType, t)) return false;
  // Most homes are occupied, so the roll decides which windows stay dark.
  return hash(buildingId, index) < 0.55 + 0.35 * level;
}

export interface StreetLight {
  x: number;
  z: number;
  /** Lamp height; the renderer reads it so the mesh matches the data. */
  height: number;
}

const LAMP_HEIGHT = 4.2;
const LAMP_SPACING = 20;
const LAMP_INSET = 10;

/**
 * Lamps along both sidewalks of every road, every 20 m. Derived from the map,
 * so a new road gets its lights for free.
 */
export function streetLights(map: TownMap): StreetLight[] {
  const lamps: StreetLight[] = [];
  for (const road of map.roads) {
    const horizontal = road.w >= road.h;
    // Centre line of the sidewalk strip beside this road.
    const offset = (horizontal ? road.h : road.w) / 2 + SIDEWALK_WIDTH / 2;
    const lo = (horizontal ? road.cx - road.w / 2 : road.cz - road.h / 2) + LAMP_INSET;
    const hi = (horizontal ? road.cx + road.w / 2 : road.cz + road.h / 2) - LAMP_INSET;
    for (let along = lo; along <= hi; along += LAMP_SPACING) {
      for (const side of [-1, 1]) {
        lamps.push(
          horizontal
            ? { x: along, z: road.cz + side * offset, height: LAMP_HEIGHT }
            : { x: road.cx + side * offset, z: along, height: LAMP_HEIGHT },
        );
      }
    }
  }
  return lamps;
}
