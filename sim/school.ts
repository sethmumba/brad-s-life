// Brightwater Primary School (instruction.md step 10.2): the grounds behind the
// existing `school_primary` shell, the bell timetable the school day follows,
// and the school bus that calls before and after lessons. Data only: no
// Three.js, no DOM. The shell itself stays in `sim/district.ts` (world.md §11),
// so this module adds what a school needs on top of a building, not a second
// building.

import type { HouseBox } from './home.ts';
import { weekdayHours } from './location.ts';
import type { Location } from './location.ts';
import { SmartObjectRegistry } from './smart-objects.ts';
import { isSchoolHoliday } from './calendar.ts';

export const SCHOOL_ID = 'school_primary';

/** The bell times, in game hours (world.md §2.1: 08:30–15:00, weekdays). */
export const SCHOOL_BELL = {
  arriveHour: 8.25,
  lessonsStartHour: 8.5,
  breakHour: 10.5,
  lunchHour: 12,
  afternoonHour: 13,
  finishHour: 15,
  departHour: 15.25,
} as const;

/** What part of the school day it is, for the yard, the HUD and the bus. */
export type SchoolPhase =
  | 'closed'
  | 'arriving'
  | 'lessons'
  | 'break'
  | 'lunch'
  | 'afternoon'
  | 'home';

/** True while the bell has the children out in the yard. */
export function isOutdoorPhase(phase: SchoolPhase): boolean {
  return phase === 'break' || phase === 'lunch';
}

/**
 * Which part of the school day a clock time falls in. Weekends and school
 * holidays are closed, and so is the night either side. Break and lunch are
 * bands around their hour, so children are outdoors only while the bell has
 * rung. `dayOfYear` is optional: omit it (tests, old callers) and only the
 * weekend rule applies.
 */
export function schoolPhaseAt(
  hour: number,
  weekday: number,
  minute = 0,
  dayOfYear?: number,
): SchoolPhase {
  if (weekday >= 5) return 'closed';
  if (dayOfYear !== undefined && isSchoolHoliday(dayOfYear)) return 'closed';
  const t = hour + minute / 60;
  if (t < SCHOOL_BELL.arriveHour) return 'closed';
  if (t < SCHOOL_BELL.lessonsStartHour) return 'arriving';
  if (t < SCHOOL_BELL.breakHour) return 'lessons'; // break rings at 10:30
  if (t < SCHOOL_BELL.breakHour + 0.5) return 'break';
  if (t < SCHOOL_BELL.lunchHour) return 'lessons';
  if (t < SCHOOL_BELL.lunchHour + 0.75) return 'lunch';
  if (t < SCHOOL_BELL.afternoonHour) return 'lessons';
  if (t < SCHOOL_BELL.finishHour) return 'afternoon';
  if (t < SCHOOL_BELL.departHour) return 'home';
  return 'closed';
}

const FLOOR_T = 0.1;
/** The shell's own bounds in `district.ts`; the grounds sit east of it. */
export const SCHOOL_CAMPUS = { minX: 44, maxX: 62, minZ: -30, maxZ: -12 } as const;

/** The paved yard east of the shell: where the children are at break. */
export const SCHOOL_YARD = { x: 69, z: -21, radius: 7 } as const;
/** The bus stop: westbound lane of the side street, by the campus. */
export const SCHOOL_BUS_STOP = { x: 66, z: -42 } as const;

/** The school grounds: yard, marked pitch, bench, bin and a bus shelter. */
export function createSchoolGrounds(): HouseBox[] {
  const yard = SCHOOL_YARD;
  const pitch = { x: 82, z: -21 };
  return [
    // The yard itself, east of the shell.
    {
      kind: 'floor',
      x: yard.x,
      z: yard.z,
      w: 12,
      d: 18,
      h: FLOOR_T,
      y: FLOOR_T / 2,
      colour: 0xa9b0b8,
    },
    // Sports pitch further east on the grass, with a centre line and goals.
    {
      kind: 'floor',
      x: pitch.x,
      z: pitch.z,
      w: 14,
      d: 10,
      h: 0.04,
      y: FLOOR_T + 0.02,
      colour: 0x5f8f4e,
    },
    {
      kind: 'furniture',
      x: pitch.x,
      z: pitch.z,
      w: 14,
      d: 0.1,
      h: 0.05,
      y: FLOOR_T + 0.045,
      colour: 0xe6dcc4,
    },
    {
      kind: 'furniture',
      x: pitch.x - 6.6,
      z: pitch.z,
      w: 0.4,
      d: 2.4,
      h: 1.6,
      y: FLOOR_T + 0.8,
      colour: 0xe6dcc4,
    },
    {
      kind: 'furniture',
      x: pitch.x + 6.6,
      z: pitch.z,
      w: 0.4,
      d: 2.4,
      h: 1.6,
      y: FLOOR_T + 0.8,
      colour: 0xe6dcc4,
    },
    // A bench by the yard and a bin at its corner.
    {
      kind: 'furniture',
      x: yard.x - 4.6,
      z: -16,
      w: 1.8,
      d: 0.6,
      h: 0.85,
      y: FLOOR_T + 0.425,
      colour: 0x8a6a4a,
    },
    {
      kind: 'furniture',
      x: yard.x + 4.6,
      z: -27,
      w: 0.6,
      d: 0.6,
      h: 0.9,
      y: FLOOR_T + 0.45,
      colour: 0x5f6b72,
    },
    // The bus shelter on the sidewalk above the stop.
    {
      kind: 'furniture',
      x: SCHOOL_BUS_STOP.x,
      z: -35.5,
      w: 3.2,
      d: 0.2,
      h: 2.2,
      y: FLOOR_T + 1.1,
      colour: 0x9fc6d8,
    },
  ];
}

/**
 * The school's own smart objects and location. The desk the teacher works at is
 * registered in Nadia's own registry by `npcs.ts` (so it never becomes one of
 * Alex's work targets); the bench and the bus stop here are for anyone who
 * walks onto the campus.
 */
export function createSchool(graph: {
  nearest(x: number, z: number): { id: string } | null;
}): { location: Location; registry: SmartObjectRegistry; boxes: HouseBox[] } {
  const door = { x: (SCHOOL_CAMPUS.minX + SCHOOL_CAMPUS.maxX) / 2, z: SCHOOL_CAMPUS.maxZ };
  const node = graph.nearest(door.x, door.z);

  const registry = new SmartObjectRegistry();
  registry.add({
    id: 'bench_school',
    type: 'bench',
    location: SCHOOL_ID,
    position: { x: SCHOOL_YARD.x - 4.6, z: -16 },
    offers: ['relax', 'social', 'rest'],
    useTime: 20,
    effects: { fun: 12, social: 15, stress: -10 },
    capacity: 4,
    reach: 2,
  });
  registry.add({
    id: 'bus_stop_school',
    type: 'bus_stop',
    location: SCHOOL_ID,
    position: { ...SCHOOL_BUS_STOP },
    offers: ['wait', 'travel'],
    useTime: 5,
    effects: { stress: -2 },
    capacity: 8,
    reach: 3,
  });

  return {
    boxes: createSchoolGrounds(),
    registry,
    location: {
      id: SCHOOL_ID,
      name: 'Brightwater Primary School',
      type: 'school',
      district: 'residential',
      openingHours: weekdayHours([
        SCHOOL_BELL.lessonsStartHour * 60,
        SCHOOL_BELL.finishHour * 60,
      ]),
      roles: ['teacher'],
      entrances: [{ id: 'front_door', x: door.x, z: door.z, nodeId: node ? node.id : '' }],
      smartObjectIds: registry.all().map((o) => o.id),
    },
  };
}

// ---------------------------------------------------------------------- bus

export interface SchoolBusState {
  /** False while the bus waits in its yard past the end of the side street. */
  visible: boolean;
  x: number;
  z: number;
  heading: number;
  /** Standing at the stop with its doors open. */
  dwelling: boolean;
}

/** Where the bus waits between runs: off the east end of the side street. */
const BUS_GARAGE_X = 88;
/** Metres per real second at 1×, like the traffic. */
export const SCHOOL_BUS_SPEED = 7;
/** Game minutes it stands at the stop. */
export const SCHOOL_BUS_DWELL_MINUTES = 5;
/** Bus travel per game second: the traffic's pace, measured in game time. */
const BUS_METRES_PER_GAME_SECOND = SCHOOL_BUS_SPEED / 60;

type BusMode = 'away' | 'inbound' | 'dwelling' | 'outbound';

/**
 * The school bus on a fixed timetable: in from the east before lessons, a wait
 * at the stop for the children, then away; back after the last bell and home.
 * Location-level and deterministic: it does not use the lane graph or queue
 * behind traffic, because a school run is not a road sim. Damn lazy, that is.
 */
export class SchoolBus {
  private mode: BusMode = 'away';
  private x = BUS_GARAGE_X;
  private visibleValue = false;
  private dwellLeft = 0;
  /** The run the bus is on, so a run starts only once as the bell changes. */
  private run: 'morning' | 'afternoon' | null = null;

  get state(): SchoolBusState {
    return {
      visible: this.visibleValue,
      x: this.x,
      z: SCHOOL_BUS_STOP.z,
      // The side street runs east–west; the bus always faces west when it calls.
      heading: -Math.PI / 2,
      dwelling: this.mode === 'dwelling',
    };
  }

  reset(): void {
    this.mode = 'away';
    this.x = BUS_GARAGE_X;
    this.visibleValue = false;
    this.dwellLeft = 0;
    this.run = null;
  }

  /** Advance `gameSeconds` of game time at this clock time. */
  tick(
    gameSeconds: number,
    hour: number,
    weekday: number,
    minute = 0,
    dayOfYear?: number,
  ): void {
    if (!Number.isFinite(gameSeconds) || gameSeconds < 0) return;
    const phase = schoolPhaseAt(hour, weekday, minute, dayOfYear);
    const wanted = phase === 'arriving' ? 'morning' : phase === 'home' ? 'afternoon' : null;

    if (wanted !== this.run) {
      this.run = wanted;
      this.dwellLeft = 0;
      if (wanted === null) {
        this.mode = 'away';
        this.visibleValue = false;
        this.x = BUS_GARAGE_X;
      } else {
        // First tick of the run: the bus appears in its yard and comes in.
        this.mode = 'inbound';
        this.x = BUS_GARAGE_X;
        this.visibleValue = true;
      }
      return;
    }
    if (gameSeconds === 0) return;

    switch (this.mode) {
      case 'inbound':
        this.x -= BUS_METRES_PER_GAME_SECOND * gameSeconds;
        if (this.x <= SCHOOL_BUS_STOP.x) {
          this.x = SCHOOL_BUS_STOP.x;
          this.mode = 'dwelling';
          this.dwellLeft = SCHOOL_BUS_DWELL_MINUTES;
        }
        return;
      case 'dwelling':
        this.dwellLeft -= gameSeconds / 60;
        if (this.dwellLeft <= 0) this.mode = 'outbound';
        return;
      case 'outbound':
        this.x += BUS_METRES_PER_GAME_SECOND * gameSeconds;
        if (this.x >= BUS_GARAGE_X) {
          this.x = BUS_GARAGE_X;
          this.mode = 'away';
          this.visibleValue = false;
        }
        return;
      case 'away':
        return;
    }
  }
}
