// Location-level people (instruction.md step 9.1, world.md §5 Tier 3).
//
// Far from Alex the town's unnamed people exist only as a number per location
// ("16 people in the park"). When Alex comes near, a share of that number
// materialises as bodies the renderer can draw, and they vanish again when he
// walks away.
//
// Nobody here has state. A body's spot is a hash of (location, index) plus the
// clock, so the same moment always looks the same, the sim stays deterministic,
// and no per-person memory is needed at all. No DOM, no Three.js.

import type { ClockState } from './clock.ts';
import type { WorldData } from './world.ts';
import { weatherCrowdFactor } from './weather.ts';
import type { WeatherState } from './weather.ts';
import { isOutdoorPhase, schoolPhaseAt, SCHOOL_YARD } from './school.ts';
import { isSchoolHoliday } from './calendar.ts';
import { AIRPORT_IDLE_PEOPLE, AIRPORT_PASSENGERS, airportBusyHour } from './airport.ts';

export type CrowdPlace = 'shop' | 'cafe' | 'school' | 'clinic' | 'park' | 'office' | 'airport';

export interface CrowdHub {
  id: string;
  name: string;
  place: CrowdPlace;
  x: number;
  z: number;
  /** How far bodies scatter around the spot, metres. */
  radius: number;
  /** Where the crowd stands right now, when it moves through the day (the
   *  school yard at break, the door during lessons). Defaults to x/z. */
  anchor?: (clock: ClockState) => { x: number; z: number };
}

export interface CrowdPersonState {
  /** Which place this body belongs to. */
  locationId: string;
  x: number;
  z: number;
  heading: number;
  /** 0..5 clothing slot, indexing the renderer's shared colours. */
  colour: number;
}

export interface CrowdCountState {
  locationId: string;
  name: string;
  count: number;
}

export interface CrowdState {
  /** Local locations and how many people are at each, bodies or not. */
  counts: CrowdCountState[];
  /** The people close enough to draw. */
  people: CrowdPersonState[];
}

/** Bodies drawn at once. The rest stay numbers (performance budget, §5). */
export const MAX_CROWD_VISIBLE = 64;
/** Locations further than this from Alex are counts only. */
export const CROWD_NEAR_METRES = 60;
/** Bodies only appear inside this distance, so they fade in via the fog. */
export const CROWD_MATERIALISE_METRES = 45;
/** How many local locations the HUD names. */
export const CROWD_COUNT_LIMIT = 4;

function hash(a: number, b: number): number {
  let h = (Math.imul(a >>> 0, 374761393) + Math.imul(b >>> 0, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 1 at `peak`, falling off with `width` hours either side. */
function bell(t: number, peak: number, width: number): number {
  const d = (t - peak) / width;
  return Math.exp(-0.5 * d * d);
}

function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

/**
 * The places with a public crowd: shops, cafés, the school, the clinic, the
 * park and the office. Houses have nobody to show — there are no interiors.
 */
export function createCrowdHubs(world: WorldData): CrowdHub[] {
  const hubs: CrowdHub[] = [];
  for (const building of world.district.buildings) {
    const place = crowdPlaceFor(building.type);
    if (!place) continue;
    const door = building.footprint.door;
    hubs.push({
      id: building.id,
      name: building.name,
      place,
      x: door.x,
      z: door.z,
      radius: place === 'school' ? 8 : 4,
      // The school is a campus (step 10.2): at break the bell sends everyone
      // into the yard, the rest of the day they are at the door.
      ...(place === 'school'
        ? {
            anchor: (clock: ClockState) =>
              isOutdoorPhase(
                schoolPhaseAt(clock.hour, clock.weekday, clock.minute, clock.dayOfYear),
              )
                ? { x: SCHOOL_YARD.x, z: SCHOOL_YARD.z }
                : { x: door.x, z: door.z },
          }
        : {}),
    });
  }
  hubs.push(
    {
      id: world.shop.id,
      name: 'Main Street Supermarket',
      place: 'shop',
      x: world.shop.footprint.door.x,
      z: world.shop.footprint.door.z,
      radius: 4,
    },
    {
      id: world.park.id,
      name: 'Central Park',
      place: 'park',
      x: world.park.footprint.door.x,
      z: world.park.footprint.door.z,
      radius: 10,
    },
    {
      id: world.office.id,
      name: 'Brightwater Logistics',
      place: 'office',
      x: world.office.footprint.door.x,
      z: world.office.footprint.door.z,
      radius: 4,
    },
    // The airport terminal (step 10.3): passengers wait in the building, so the
    // crowd sits at the door rather than out on the apron.
    {
      id: world.airport.location.id,
      name: world.airport.location.name,
      place: 'airport',
      x: world.airport.location.entrances[0]!.x,
      z: world.airport.location.entrances[0]!.z,
      radius: 6,
    },
  );
  return hubs;
}

function crowdPlaceFor(type: string): CrowdPlace | null {
  switch (type) {
    case 'shop':
    case 'cafe':
    case 'school':
    case 'clinic':
      return type;
    default:
      return null;
  }
}

/** How many people a place holds at this clock time, before day-to-day sway. */
function baseCount(place: CrowdPlace, t: number, weekday: number, dayOfYear?: number): number {
  const weekend = weekday >= 5;
  switch (place) {
    case 'shop':
      return t < 8 || t >= 21 ? 0 : 3 + 7 * bell(t, 12, 3);
    case 'cafe':
      // Café by day, the town's late bar after dark (step 9.6): a small crowd
      // queues and sits there until around midnight.
      if (t < 7) return 0;
      return 2 + 6 * bell(t, 8.5, 1.5) + 4 * bell(t, 13, 2) + 5 * bell(t, 22, 2);
    case 'school':
      // School holidays empty the school just like a weekend (step 10.7).
      if (weekend || (dayOfYear !== undefined && isSchoolHoliday(dayOfYear))) return 0;
      return t < 8.5 || t >= 15.5 ? 0 : 30;
    case 'clinic':
      return weekend || t < 8 || t >= 18 ? 0 : 2 + 4 * bell(t, 11, 2.5);
    case 'park':
      return t < 7 || t >= 21 ? 0 : 2 + 9 * bell(t, 16, 3);
    case 'office':
      return weekend || t < 8 || t >= 18 ? 0 : 10;
    case 'airport':
      // Open whenever the terminal is staffed; a flight due doubles the crowd.
      if (t < 6 || t >= 22) return 0;
      return airportBusyHour(Math.floor(t), weekday) ? AIRPORT_PASSENGERS : AIRPORT_IDLE_PEOPLE;
  }
}

/** People at one place right now. Stable within the hour, varies by day. */
export function crowdCountAt(
  hub: CrowdHub,
  clock: ClockState,
  weather?: WeatherState,
): number {
  // Hour granularity on purpose: a crowd that changes every game minute would
  // pop bodies in and out under Alex's eyes.
  const base = baseCount(hub.place, clock.hour, clock.weekday, clock.dayOfYear);
  if (base === 0) return 0;
  const sway = 0.75 + 0.5 * hash(hashId(hub.id), clock.dayOfYear * 24 + clock.hour);
  // Weather empties the park and thins the queue outside the shop (step 9.5).
  return Math.max(0, Math.round(base * sway * weatherCrowdFactor(weather)));
}

/**
 * Counts for the local places, and bodies for the nearest of them. `out` is
 * reused by the caller, so a per-tick call allocates nothing.
 *
 * Bodies stand where the hash puts them. They do not walk: at this level a
 * person is a mark, not an agent, and Alex passes through in seconds.
 */
export function crowdStates(
  hubs: readonly CrowdHub[],
  clock: ClockState,
  focus: { x: number; z: number },
  out: CrowdState,
  weather?: WeatherState,
): CrowdState {
  out.counts.length = 0;
  out.people.length = 0;

  const local: { hub: CrowdHub; distance: number; count: number }[] = [];
  for (const hub of hubs) {
    const distance = Math.hypot(hub.x - focus.x, hub.z - focus.z);
    if (distance > CROWD_NEAR_METRES + hub.radius) continue;
    const count = crowdCountAt(hub, clock, weather);
    if (count <= 0) continue;
    local.push({ hub, distance, count });
  }
  // Busiest first for the HUD; nearest first for the bodies.
  local.sort((a, b) => b.count - a.count || a.distance - b.distance);
  for (const entry of local.slice(0, CROWD_COUNT_LIMIT)) {
    out.counts.push({
      locationId: entry.hub.id,
      name: entry.hub.name,
      count: entry.count,
    });
  }
  local.sort((a, b) => a.distance - b.distance);

  for (const { hub, distance, count } of local) {
    if (distance > CROWD_MATERIALISE_METRES + hub.radius) continue;
    const spot = hub.anchor ? hub.anchor(clock) : hub;
    const seed = hashId(hub.id);
    for (let i = 0; i < count && out.people.length < MAX_CROWD_VISIBLE; i += 1) {
      const angle = hash(seed, i) * Math.PI * 2;
      const spread = hub.radius * Math.sqrt(hash(seed, i + 7919));
      out.people.push({
        locationId: hub.id,
        x: spot.x + Math.cos(angle) * spread,
        z: spot.z + Math.sin(angle) * spread,
        // Facing outward from the place, so the crowd does not all stare one way.
        heading: angle + Math.PI / 2,
        colour: Math.floor(hash(seed, i + 15485863) * 6) % 6,
      });
    }
  }
  return out;
}
