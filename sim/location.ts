// Locations as nodes of the town (world.md §9): a place with opening hours,
// roles, entrances and the smart objects inside it. Opening hours are real
// constraints the brain must plan around, so the check lives in the sim.
// No DOM, no Three.js.

import type { ClockState } from './clock.ts';
import type { SmartObject, SmartObjectRegistry } from './smart-objects.ts';

export const MINUTES_PER_DAY = 24 * 60;
export const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;

/** The clock fields an opening-hours check needs (weekday 0 = Monday). */
export type ClockTime = Pick<ClockState, 'weekday' | 'hour' | 'minute'>;

/**
 * Open/close window in minutes after midnight. `close` may run past midnight,
 * so a bar open 18:00–02:00 is `[1080, 1560]`.
 */
export type DayHours = readonly [open: number, close: number];

export interface OpeningHours {
  /** Seven entries, Monday first; null means closed that weekday. */
  week: readonly (DayHours | null)[];
}

export interface Entrance {
  id: string;
  x: number;
  z: number;
  /** Pedestrian graph node this entrance is linked to. */
  nodeId: string;
}

export interface Location {
  id: string;
  name: string;
  type: string;
  district?: string;
  openingHours: OpeningHours;
  /** Who works here (NPC ids arrive in Phase 8). */
  roles: readonly string[];
  entrances: readonly Entrance[];
  /** Ids of the smart objects inside; the registry holds the objects. */
  smartObjectIds: readonly string[];
  capacity?: number;
}

export const ALWAYS_OPEN: OpeningHours = dailyHours([0, MINUTES_PER_DAY]);

/** Same window every day of the week. */
export function dailyHours(window: DayHours): OpeningHours {
  const week = Array.from(
    { length: 7 },
    () => [window[0], window[1]] as DayHours,
  );
  return { week };
}

/** Monday–Friday window, closed at weekends. */
export function weekdayHours(window: DayHours): OpeningHours {
  const week: (DayHours | null)[] = [];
  for (let d = 0; d < 7; d += 1) {
    week.push(d < 5 ? [window[0], window[1]] : null);
  }
  return { week };
}

/** Monday 00:00 = 0, Sunday 23:59 = 10079. */
export function minutesIntoWeek(time: ClockTime): number {
  return time.weekday * MINUTES_PER_DAY + time.hour * 60 + time.minute;
}

export function assertOpeningHours(hours: OpeningHours): void {
  if (!Array.isArray(hours.week) || hours.week.length !== 7) {
    throw new Error('opening hours need exactly 7 weekdays');
  }
  for (const day of hours.week) {
    if (!day) continue;
    const [open, close] = day;
    if (!Number.isInteger(open) || open < 0 || open >= MINUTES_PER_DAY) {
      throw new Error(`bad opening minute: ${open}`);
    }
    if (!Number.isInteger(close) || close <= open || close > 2 * MINUTES_PER_DAY) {
      throw new Error(`bad closing minute: ${close}`);
    }
  }
}

/** True when the window covers the given clock time; close is exclusive. */
export function isOpen(hours: OpeningHours, time: ClockTime): boolean {
  const t = minutesIntoWeek(time);
  for (let d = 0; d < 7; d += 1) {
    const day = hours.week[d];
    if (!day) continue;
    const start = d * MINUTES_PER_DAY + day[0];
    const end = d * MINUTES_PER_DAY + day[1];
    // Check next week too, so a Sunday-night window spilling into Monday works.
    if (
      (t >= start && t < end) ||
      (t + MINUTES_PER_WEEK >= start && t + MINUTES_PER_WEEK < end)
    ) {
      return true;
    }
  }
  return false;
}

function assertLocation(location: Location): void {
  if (!location.id) throw new Error('location needs an id');
  assertOpeningHours(location.openingHours);
  const entranceIds = new Set<string>();
  for (const entrance of location.entrances) {
    if (!entrance.id) throw new Error(`location ${location.id}: entrance needs an id`);
    if (entranceIds.has(entrance.id)) {
      throw new Error(`location ${location.id}: duplicate entrance ${entrance.id}`);
    }
    if (!Number.isFinite(entrance.x) || !Number.isFinite(entrance.z)) {
      throw new Error(`location ${location.id}: bad entrance position`);
    }
    if (!entrance.nodeId) {
      throw new Error(`location ${location.id}: entrance ${entrance.id} has no graph node`);
    }
    entranceIds.add(entrance.id);
  }
  if (new Set(location.smartObjectIds).size !== location.smartObjectIds.length) {
    throw new Error(`location ${location.id}: duplicate smart object id`);
  }
}

export class LocationRegistry {
  private readonly locations = new Map<string, Location>();

  add(location: Location): void {
    assertLocation(location);
    if (this.locations.has(location.id)) {
      throw new Error(`duplicate location id: ${location.id}`);
    }
    this.locations.set(location.id, {
      ...location,
      roles: [...location.roles],
      entrances: location.entrances.map((e) => ({ ...e })),
      smartObjectIds: [...location.smartObjectIds],
      openingHours: { week: location.openingHours.week.map((d) => (d ? ([d[0], d[1]] as DayHours) : null)) },
    });
  }

  get(id: string): Location | undefined {
    return this.locations.get(id);
  }

  /** Throws on an unknown id, like `Graph.getNode`. */
  require(id: string): Location {
    const location = this.locations.get(id);
    if (!location) throw new Error(`unknown location: ${id}`);
    return location;
  }

  all(): Location[] {
    return [...this.locations.values()];
  }

  isOpen(id: string, time: ClockTime): boolean {
    return isOpen(this.require(id).openingHours, time);
  }

  /** Locations that list this role, in registration order. */
  byRole(role: string): Location[] {
    return this.all().filter((l) => l.roles.includes(role));
  }

  /** The objects whose `location` is this one, in registry order. */
  objectsAt(id: string, objects: SmartObjectRegistry): SmartObject[] {
    this.require(id);
    return objects.all().filter((o) => o.location === id);
  }
}
