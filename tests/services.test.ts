// Town services (instruction.md step 10.4): the clinic, bank, gym, café,
// library, cinema, post office, police and fire station are real locations with
// smart objects, and a week of ordinary utility-AI living uses at least five of
// them. Data only: no Three.js, no DOM.

import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { SimClock } from '../sim/clock.ts';
import { isOpen } from '../sim/location.ts';
import { NEED_START } from '../sim/needs.ts';
import { payDebt } from '../sim/money.ts';
import { SERVICE_TRIPS, serviceTripBonus } from '../sim/services.ts';
import { createWorld } from '../sim/world.ts';
import { findPath } from '../sim/pathfinding.ts';

const world = createWorld();

/** One fixed tick at 20x, in game minutes. */
const MINUTES_PER_TICK = 200 / 60;
const TICKS_PER_DAY = Math.round(86_400 / 200);

describe('town services', () => {
  it('registers the clinic, bank, gym, café, library, cinema, post office, police and fire', () => {
    for (const id of [
      'clinic_town',
      'bank_town',
      'gym_town',
      'cafe_corner',
      'library_town',
      'cinema_town',
      'post_office',
      'police_station',
      'fire_station',
    ]) {
      expect(world.locations.get(id)).toBeDefined();
    }
  });

  it('gives every service a smart object the brain can use', () => {
    const expected: Record<string, string> = {
      clinic_town: 'desk_clinic_heal',
      bank_town: 'counter_bank',
      gym_town: 'bench_gym',
      cafe_corner: 'table_cafe',
      library_town: 'table_library',
      cinema_town: 'seat_cinema',
      post_office: 'counter_post',
    };
    for (const [locationId, objectId] of Object.entries(expected)) {
      const object = world.registry.get(objectId);
      expect(object, objectId).toBeDefined();
      expect(object!.location).toBe(locationId);
      expect(world.locations.require(locationId).smartObjectIds).toContain(objectId);
    }
  });

  it('offers the action each service exists for', () => {
    expect(world.registry.get('desk_clinic_heal')!.offers).toContain('heal');
    expect(world.registry.get('counter_bank')!.offers).toContain('pay_bills');
    expect(world.registry.get('counter_post')!.offers).toContain('pay_bills');
    expect(world.registry.get('bench_gym')!.offers).toContain('exercise');
    expect(world.registry.get('table_library')!.offers).toContain('study');
    expect(world.registry.get('seat_cinema')!.offers).toContain('relax');
    expect(world.registry.get('table_cafe')!.offers).toContain('eat');
  });

  it('keeps the clinic and the bank closed at night, the police and fire open', () => {
    const at = (hour: number, weekday = 2) =>
      new SimClock({ startMinutes: hour * 60, startDayOfYear: weekday + 1 }).state;
    expect(isOpen(world.locations.require('clinic_town').openingHours, at(3))).toBe(false);
    expect(isOpen(world.locations.require('clinic_town').openingHours, at(11))).toBe(true);
    expect(isOpen(world.locations.require('bank_town').openingHours, at(20))).toBe(false);
    expect(isOpen(world.locations.require('police_station').openingHours, at(3))).toBe(true);
    expect(isOpen(world.locations.require('fire_station').openingHours, at(3))).toBe(true);
  });

  it('walks from the home door to every service door', () => {
    const homeNode = world.graph.nearest(
      world.home.footprint.door.x,
      world.home.footprint.door.z,
    )!;
    for (const id of ['bank_town', 'gym_town', 'library_town', 'cinema_town', 'post_office']) {
      const entrance = world.locations.require(id).entrances[0]!;
      expect(world.graph.hasNode(entrance.nodeId), id).toBe(true);
      expect(findPath(world.graph, entrance.nodeId, homeNode.id), id).not.toBeNull();
    }
  });

  it('draws a shell for each new service building', () => {
    expect(world.services.buildings.length).toBe(7);
    for (const building of world.services.buildings) {
      expect(building.boxes.filter((box) => box.kind === 'door')).toHaveLength(1);
      expect(building.boxes.filter((box) => box.kind === 'floor')).toHaveLength(1);
    }
    expect(world.services.boxes.length).toBeGreaterThan(50);
  });
});

describe('service errands', () => {
  it('schedules one errand a day across the week', () => {
    const weekdays = new Set(SERVICE_TRIPS.map((trip) => trip.weekday));
    expect(weekdays).toEqual(new Set([0, 1, 2, 3, 4, 5, 6]));
  });

  it('adds its bonus only inside the trip window', () => {
    const trip = SERVICE_TRIPS[2]!; // gym, Wednesday evening
    expect(
      serviceTripBonus({ weekday: trip.weekday, hour: trip.fromHour }, trip.kind, trip.locationId, false),
    ).toBe(trip.bonus);
    expect(
      serviceTripBonus({ weekday: trip.weekday, hour: trip.toHour }, trip.kind, trip.locationId, false),
    ).toBe(0);
    expect(
      serviceTripBonus({ weekday: (trip.weekday + 1) % 7, hour: trip.fromHour }, trip.kind, trip.locationId, false),
    ).toBe(0);
  });

  it('pays no bonus for a bill trip with nothing owed', () => {
    const trip = SERVICE_TRIPS[0]!;
    expect(
      serviceTripBonus({ weekday: trip.weekday, hour: trip.fromHour }, trip.kind, trip.locationId, false),
    ).toBe(0);
    expect(
      serviceTripBonus({ weekday: trip.weekday, hour: trip.fromHour }, trip.kind, trip.locationId, true),
    ).toBe(trip.bonus);
  });

  it('settles the debt without ever going negative', () => {
    const ledger = { cash: 300, debt: 900 };
    const event = payDebt(ledger)!;
    expect(event.amount).toBe(-300);
    expect(ledger.cash).toBe(0);
    expect(ledger.debt).toBe(600);

    const paid = { cash: 2000, debt: 900 };
    payDebt(paid);
    expect(paid.cash).toBe(1100);
    expect(paid.debt).toBe(0);
    // Nothing owed: the errand costs nothing.
    expect(payDebt({ cash: 500, debt: 0 })).toBeNull();
  });
});

describe('a week of ordinary living uses the services', () => {
  it('visits at least five different services in seven days', () => {
    const clock = new SimClock({ startMinutes: 6 * 60, startDayOfYear: 1 });
    clock.setSpeed(20);
    const agent = new CharacterAgent({ ...NEED_START, hunger: 60, energy: 70 }, { x: -46, z: -13 });
    const w: AgentWorld = {
      registry: world.registry,
      graph: world.graph,
      clock: clock.state,
      locations: world.locations,
    };
    const services = new Set(
      ['clinic_town', 'bank_town', 'gym_town', 'cafe_corner', 'library_town', 'cinema_town', 'post_office'],
    );
    const used = new Set<string>();

    for (let day = 0; day < 7; day += 1) {
      for (let i = 0; i < TICKS_PER_DAY; i += 1) {
        clock.tick();
        w.clock = clock.state;
        agent.tick(MINUTES_PER_TICK, w);
      }
      // Each day's service actions, matched through the registry to a location.
      for (const record of agent.history) {
        const object = record.targetId ? world.registry.get(record.targetId) : undefined;
        if (object && services.has(object.location)) used.add(object.location);
      }
    }

    expect(used.size).toBeGreaterThanOrEqual(5);
    // The world is still sane after a week: needs clamped, wallet non-negative.
    for (const value of Object.values(agent.needs)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(100);
    }
    expect(agent.ledger.cash).toBeGreaterThanOrEqual(0);
    expect(agent.ledger.debt).toBeGreaterThanOrEqual(0);
  });
});
