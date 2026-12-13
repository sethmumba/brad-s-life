// Brightwater Primary School (instruction.md step 10.2). The campus fills and
// empties on weekdays: the bell timetable decides who is in the yard, the crowd
// moves with it, and the school bus calls before lessons and after the last
// bell. All headless — no browser, no Three.js.

import { describe, expect, it } from 'vitest';
import type { ClockState } from '../sim/clock.ts';
import { createCrowdHubs, crowdStates } from '../sim/crowd.ts';
import type { CrowdState } from '../sim/crowd.ts';
import {
  SCHOOL_BELL,
  SCHOOL_BUS_DWELL_MINUTES,
  SCHOOL_BUS_STOP,
  SCHOOL_ID,
  SCHOOL_YARD,
  SchoolBus,
  isOutdoorPhase,
  schoolPhaseAt,
} from '../sim/school.ts';
import { createWorld } from '../sim/world.ts';
import { isOpen } from '../sim/location.ts';

const world = createWorld();
const hubs = createCrowdHubs(world);

function clockAt(hour: number, weekday = 1, minute = 0): ClockState {
  return {
    speed: 1,
    paused: false,
    year: 1,
    dayOfYear: weekday + 1,
    weekday,
    season: 'autumn',
    hour,
    minute,
    second: 0,
  };
}

function empty(): CrowdState {
  return { counts: [], people: [] };
}

describe('school site (step 10.2)', () => {
  it('has grounds east of the shell, a yard and a bus stop', () => {
    expect(world.school.boxes.length).toBeGreaterThan(6);
    expect(world.school.boxes.some((b) => b.kind === 'floor')).toBe(true);
    expect(world.locations.get(SCHOOL_ID)?.type).toBe('school');
    // The yard and the stop are real places on the map.
    expect(SCHOOL_YARD.x).toBeGreaterThan(62);
    expect(SCHOOL_BUS_STOP.z).toBe(-42);
  });

  it('registers a bench and a bus stop the character could use', () => {
    expect(world.registry.get('bench_school')?.offers).toContain('rest');
    const stop = world.registry.get('bus_stop_school');
    expect(stop?.offers).toContain('wait');
    expect(stop?.position.x).toBe(SCHOOL_BUS_STOP.x);
  });

  it('is open on weekdays only, during the school day', () => {
    const school = world.locations.require(SCHOOL_ID);
    expect(isOpen(school.openingHours, { weekday: 1, hour: 9, minute: 0 })).toBe(true);
    expect(isOpen(school.openingHours, { weekday: 1, hour: 7, minute: 0 })).toBe(false);
    expect(isOpen(school.openingHours, { weekday: 5, hour: 10, minute: 0 })).toBe(false);
  });
});

describe('the bell schedule', () => {
  it('runs the school day in the right order', () => {
    const at = (hour: number) => schoolPhaseAt(hour, 1);
    expect(at(7)).toBe('closed');
    expect(at(8.4)).toBe('arriving');
    expect(at(9)).toBe('lessons');
    expect(at(SCHOOL_BELL.breakHour + 0.1)).toBe('break');
    expect(at(SCHOOL_BELL.lunchHour + 0.1)).toBe('lunch');
    expect(at(14)).toBe('afternoon');
    expect(at(15.1)).toBe('home');
    expect(at(16)).toBe('closed');
  });

  it('is closed all weekend', () => {
    for (const hour of [9, 11, 14]) {
      expect(schoolPhaseAt(hour, 5)).toBe('closed');
      expect(schoolPhaseAt(hour, 6)).toBe('closed');
    }
  });

  it('sends the children outdoors only at break and lunch', () => {
    expect(isOutdoorPhase('break')).toBe(true);
    expect(isOutdoorPhase('lunch')).toBe(true);
    expect(isOutdoorPhase('lessons')).toBe(false);
    expect(isOutdoorPhase('afternoon')).toBe(false);
  });
});

describe('the school fills and empties', () => {
  const schoolHub = hubs.find((h) => h.id === SCHOOL_ID)!;

  it('packs the yard at break and empties it after home time', () => {
    expect(schoolHub).toBeDefined();
    const breakTime = crowdStates(
      [schoolHub],
      clockAt(10, 1, 30), // 10:30, the break bell
      { x: SCHOOL_YARD.x, z: SCHOOL_YARD.z },
      empty(),
    );
    expect(breakTime.counts[0]?.count).toBeGreaterThan(15);

    const evening = crowdStates([schoolHub], clockAt(17), { x: SCHOOL_YARD.x, z: SCHOOL_YARD.z }, empty());
    expect(evening.counts).toEqual([]);
    expect(evening.people).toEqual([]);
  });

  it('moves the bodies into the yard at break, to the door during lessons', () => {
    const atBreak = crowdStates(
      [schoolHub],
      clockAt(10, 1, 35),
      { x: SCHOOL_YARD.x, z: SCHOOL_YARD.z },
      empty(),
    );
    expect(atBreak.people.length).toBeGreaterThan(0);
    for (const person of atBreak.people) {
      // The crowd scatters within the hub's radius of the yard centre.
      const d = Math.hypot(person.x - SCHOOL_YARD.x, person.z - SCHOOL_YARD.z);
      expect(d).toBeLessThanOrEqual(schoolHub.radius + 1e-9);
    }

    const lessons = crowdStates(
      [schoolHub],
      clockAt(10),
      { x: SCHOOL_YARD.x, z: SCHOOL_YARD.z },
      empty(),
    );
    // In lessons they are at the door, so the yard anchor has nobody near it.
    for (const person of lessons.people) {
      const d = Math.hypot(person.x - SCHOOL_YARD.x, person.z - SCHOOL_YARD.z);
      expect(d).toBeGreaterThan(1);
    }
  });
});

describe('the school bus', () => {
  /** Run the bus for a stretch of game hours, in small game-second steps. */
  function run(bus: SchoolBus, from: number, to: number, weekday = 1): void {
    const stepHours = 0.01;
    for (let t = from; t < to; t += stepHours) {
      const hour = Math.floor(t);
      const minute = Math.round((t - hour) * 60);
      bus.tick(stepHours * 3600, hour, weekday, minute);
    }
  }

  it('is away outside the school run', () => {
    const bus = new SchoolBus();
    run(bus, 9, 10);
    expect(bus.state.visible).toBe(false);
  });

  it('calls at the stop in the morning, then leaves', () => {
    const bus = new SchoolBus();
    // Arriving 08:15-08:30: the bus runs in from the east and stands at the stop.
    run(bus, 8.25, 8.32);
    expect(bus.state.visible).toBe(true);
    expect(bus.state.dwelling).toBe(true);
    expect(bus.state.x).toBeCloseTo(SCHOOL_BUS_STOP.x, 6);
    // It dwells for the school children, then drives off and is out of sight.
    expect(SCHOOL_BUS_DWELL_MINUTES).toBeGreaterThan(0);
    run(bus, 8.32, 8.5);
    expect(bus.state.visible).toBe(false);
  });

  it('returns after the last bell', () => {
    const bus = new SchoolBus();
    // 15:03–15:12: home time, the bus comes back for the children.
    run(bus, 15.05, 15.2);
    expect(bus.state.visible).toBe(true);
    // Never during the weekend.
    const weekendBus = new SchoolBus();
    run(weekendBus, 8.25, 8.4, 5);
    expect(weekendBus.state.visible).toBe(false);
  });

  it('resets to the yard for a new game', () => {
    const bus = new SchoolBus();
    run(bus, 8.25, 8.32);
    bus.reset();
    expect(bus.state.visible).toBe(false);
  });
});
