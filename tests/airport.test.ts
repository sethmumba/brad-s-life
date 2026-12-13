// The airport (instruction.md step 10.3): a real location on the walk graph, a
// timetable whose planes are a pure function of the clock, a terminal crowd that
// swells when a flight is due, and `fly` as an occasional Saturday trip.

import { describe, expect, it } from 'vitest';
import {
  AIRPORT_DOOR,
  AIRPORT_ID,
  AIRPORT_IDLE_PEOPLE,
  AIRPORT_PASSENGERS,
  FLIGHTS,
  airportBusyHour,
  airportPlanesAt,
  flightsOn,
} from '../sim/airport.ts';
import { flightBonus, AIRPORT_TRIP_BONUS } from '../sim/outing.ts';
import { crowdCountAt, createCrowdHubs } from '../sim/crowd.ts';
import { SimClock } from '../sim/clock.ts';
import { isOpen } from '../sim/location.ts';
import { createWorld } from '../sim/world.ts';

const world = createWorld();
const airport = world.airport;

function clockAt(hour: number, weekday = 2, minute = 0): SimClock {
  return new SimClock({ startMinutes: hour * 60 + minute, startDayOfYear: weekday + 1 });
}

describe('airport site', () => {
  it('is a town location with a door snapped to the walk graph', () => {
    expect(airport.location.id).toBe(AIRPORT_ID);
    expect(airport.location.type).toBe('airport');
    expect(world.locations.get(AIRPORT_ID)).toBeDefined();
    const entrance = airport.location.entrances[0]!;
    expect(Math.hypot(entrance.x - AIRPORT_DOOR.x, entrance.z - AIRPORT_DOOR.z)).toBeLessThan(1);
    expect(world.graph.hasNode(entrance.nodeId)).toBe(true);
    // The walk from town reaches the terminal, rather than snapping far away.
    const node = world.graph.getNode(entrance.nodeId);
    expect(Math.hypot(node.x - AIRPORT_DOOR.x, node.z - AIRPORT_DOOR.z)).toBeLessThan(5);
  });

  it('draws a terminal, runway, tower, hangar and forecourt', () => {
    const boxes = airport.boxes;
    expect(boxes.length).toBeGreaterThan(30);
    // Something long and dark is the runway; the tower cab stands above the roof.
    expect(boxes.some((b) => b.w > 80 && b.d < 15 && b.colour === 0x3a3f47)).toBe(true);
    expect(boxes.some((b) => b.h >= 3 && b.colour === 0x9fc6d8)).toBe(true);
    // The building is east of the access road, so the walk has somewhere to end.
    expect(boxes.filter((b) => b.kind === 'wall').every((b) => b.x > 5)).toBe(true);
  });

  it('opens to flights and closes at night', () => {
    expect(isOpen(airport.location.openingHours, clockAt(12).state)).toBe(true);
    expect(isOpen(airport.location.openingHours, clockAt(3).state)).toBe(false);
  });

  it('registers check-in, the gate, the café and the taxi rank as smart objects', () => {
    const ids = airport.location.smartObjectIds;
    expect(ids).toContain('checkin_airport');
    expect(ids).toContain('gate_airport');
    expect(ids).toContain('cafe_airport');
    expect(ids).toContain('taxi_rank_airport');
    for (const id of ids) expect(world.registry.get(id)).toBeDefined();
  });

  it('offers fly at the check-in and the gate, and travel at the taxi rank', () => {
    expect(world.registry.get('checkin_airport')?.offers).toContain('fly');
    expect(world.registry.get('gate_airport')?.offers).toContain('fly');
    expect(world.registry.get('taxi_rank_airport')?.offers).toContain('travel');
  });
});

describe('flight timetable', () => {
  it('runs every flight on its scheduled days', () => {
    for (const flight of FLIGHTS) {
      const day = flight.days === 'sunday' ? 6 : 3;
      expect(flightsOn(day).some((f) => f.id === flight.id)).toBe(true);
      expect(flight.departMinute).toBeGreaterThan(flight.arriveMinute);
    }
  });

  it('keeps the Sunday service out of the week and off the weekday tables', () => {
    const sundayOnly = FLIGHTS.filter((f) => f.days === 'sunday');
    expect(sundayOnly.length).toBeGreaterThan(0);
    for (const flight of sundayOnly) {
      for (let weekday = 0; weekday < 6; weekday += 1) {
        expect(flightsOn(weekday).some((f) => f.id === flight.id)).toBe(false);
      }
    }
  });

  it('has no plane on the ground when nothing is due', () => {
    expect(airportPlanesAt(3, 0, 2)).toEqual([]);
    expect(airportPlanesAt(23, 0, 2)).toEqual([]);
  });

  it('lands a plane, parks it, and sends it off again', () => {
    const flight = FLIGHTS[0]!;
    const landHour = Math.floor(flight.arriveMinute / 60);
    const landMinute = flight.arriveMinute % 60;

    const landing = airportPlanesAt(landHour, landMinute, 2);
    expect(landing).toHaveLength(1);
    expect(landing[0]!.phase).toBe('landing');

    const mid = Math.floor((flight.arriveMinute + flight.departMinute) / 2);
    const parked = airportPlanesAt(Math.floor(mid / 60), mid % 60, 2);
    expect(parked[0]?.phase).toBe('parked');

    const offAt = flight.departMinute + 1;
    const off = airportPlanesAt(Math.floor(offAt / 60), offAt % 60, 2);
    expect(off[0]?.phase).toBe('takeoff');

    // Each phase is in timetable order along the runway: west, stand, east.
    expect(landing[0]!.x).toBeLessThan(parked[0]!.x);
    expect(off[0]!.x).toBeGreaterThan(parked[0]!.x);
  });

  it('fills the terminal when a flight is due and thins it between them', () => {
    expect(airportBusyHour(7, 2)).toBe(true); // 08:05 departure is inside 07
    expect(airportBusyHour(3, 2)).toBe(false);
    expect(airportBusyHour(13, 2)).toBe(false); // between the 12:55 and 17:40 flights
  });
});

describe('airport crowd', () => {
  const hub = createCrowdHubs(world).find((h) => h.id === AIRPORT_ID)!;

  it('packs the terminal while a flight is due', () => {
    expect(crowdCountAt(hub, clockAt(7, 2).state)).toBeGreaterThan(AIRPORT_IDLE_PEOPLE + 2);
  });

  it('nearly empties the terminal on a quiet afternoon', () => {
    const quiet = crowdCountAt(hub, clockAt(14, 2).state);
    expect(quiet).toBeLessThanOrEqual(AIRPORT_PASSENGERS);
    expect(crowdCountAt(hub, clockAt(3, 2).state)).toBe(0);
  });
});

describe('flying is an occasional trip', () => {
  it('adds its bonus only on a Saturday morning', () => {
    expect(flightBonus({ weekday: 5, hour: 11 }, 'fly', 40)).toBe(AIRPORT_TRIP_BONUS);
    expect(flightBonus({ weekday: 2, hour: 11 }, 'fly', 40)).toBe(0); // weekday
    expect(flightBonus({ weekday: 5, hour: 20 }, 'fly', 40)).toBe(0); // evening
    expect(flightBonus({ weekday: 5, hour: 11 }, 'eat', 40)).toBe(0); // other action
  });

  it('does not fire once the character has had enough fun', () => {
    expect(flightBonus({ weekday: 5, hour: 11 }, 'fly', 90)).toBe(0);
  });

  it('is a real action the sim can start when standing at the gate', () => {
    const gate = world.registry.get('gate_airport')!;
    expect(gate.offers).toContain('fly');
    expect(gate.useTime).toBeGreaterThan(0);
  });
});
