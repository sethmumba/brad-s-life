// Step F.4 — Alex's car is a real owned, parked, entered, exited object.
// Headless only: the scenario harness, the player car and the drive action.

import { describe, expect, it } from 'vitest';
import {
  assertContinuous,
  createScenario,
  MAX_CAR_SPEED_M_PER_GAME_SECOND,
} from './helpers/scenario.ts';
import type { Track } from './helpers/scenario.ts';
import { ALEX_CAR_ID, PlayerCar } from '../sim/car.ts';
import { carIsHere, DriveAction, DriveUnavailable } from '../sim/drive.ts';
import { createLaneNetwork } from '../sim/lanes.ts';
import { PARKING_SPOTS, parkingSpots } from '../sim/parking.ts';
import { createCrossingGate } from '../sim/signals.ts';
import { Traffic } from '../sim/traffic.ts';

describe('the car is a real object (F.4 rule 1)', () => {
  it('is car_alex, exists from tick 0 in the home bay, with fuel', () => {
    const scenario = createScenario({ startMinutes: 8 * 60 });
    const pose = scenario.car.pose();
    expect(pose.id).toBe('car_alex');
    expect(pose.phase).toBe('parked');
    expect(pose.bay).toBe('park_home');
    expect(pose.bayLabel).toBe('home');
    expect(pose.fuel).toBeGreaterThan(0);
    expect(pose.x).toBe(-45);
    expect(pose.z).toBe(-7.5);
  });

  it('gives every bay a size, a lane entry node, an exit path and a driver door point', () => {
    for (const spot of PARKING_SPOTS) {
      expect(spot.size).toEqual({ length: 5.5, width: 2.6 });
      expect(spot.laneNode.length).toBeGreaterThan(0);
      expect(spot.exitPath.length).toBeGreaterThan(0);
      const door = Math.hypot(spot.driverDoor.x - spot.x, spot.driverDoor.z - spot.z);
      expect(door).toBeCloseTo(1.2, 6);
    }
  });

  it('never moves on its own: no drive, no movement', () => {
    const scenario = createScenario({ startMinutes: 8 * 60, speed: 20 });
    const before = scenario.car.pose();
    // Stop before the 9:30 commute: nothing drove, so the car stays put.
    scenario.run(60);
    const after = scenario.car.pose();
    expect(after.x).toBe(before.x);
    expect(after.z).toBe(before.z);
  });
});

describe('the car lifecycle (F.4 rule 2)', () => {
  it('walks Alex to the driver door, enters, starts, drives, parks and gets out', () => {
    const scenario = createScenario({ startMinutes: 8 * 60, speed: 20 });
    const gate = createCrossingGate(scenario.world.graph, scenario.world.lanes.junctions, () => 8 * 3600);
    const trip = new DriveAction('office_brightwater_logistics', { x: -45, z: -13 }, {
      graph: scenario.world.graph,
      locations: scenario.world.locations,
      car: scenario.car,
      traffic: () => scenario.traffic.snapshots(),
      spots: parkingSpots(scenario.world.lanes),
      gate,
      solids: scenario.world.solids,
    });
    trip.start();
    const door = scenario.car.driverDoor()!;
    let reachedDoor = false;
    let secondsOfDay = 8 * 3600;
    for (let i = 0; i < 1200 && !trip.done; i += 1) {
      scenario.step();
      secondsOfDay += 200; // one sim tick at 20× is 10 s × 20
      trip.update(200 / 60, secondsOfDay);
      const pos = trip.position;
      if (pos && Math.hypot(pos.x - door.x, pos.z - door.z) < 0.1) reachedDoor = true;
    }
    expect(trip.done).toBe(true);
    expect(reachedDoor).toBe(true);
    expect(scenario.car.parkedIn).toBe('park_office');
  });

  it('drives to work on a weekday morning and parks at the office', () => {
    const scenario = createScenario({ startMinutes: 8 * 60, speed: 20 });
    let drove = false;
    for (let i = 0; i < 60 && scenario.car.parkedIn !== 'park_office'; i += 1) {
      scenario.run(10, (t) => {
        if (t.action === 'drive_to') drove = true;
      });
    }
    expect(drove).toBe(true);
    expect(scenario.car.parkedIn).toBe('park_office');
  });

  it('runs the named phases in order, with the pull-out and parking legs at walking pace', () => {
    const scenario = createScenario({ startMinutes: 8 * 60, speed: 20 });
    const gate = createCrossingGate(scenario.world.graph, scenario.world.lanes.junctions, () => 9 * 3600);
    const trip = new DriveAction('office_brightwater_logistics', { x: -45, z: -13 }, {
      graph: scenario.world.graph,
      locations: scenario.world.locations,
      car: scenario.car,
      traffic: () => scenario.traffic.snapshots(),
      spots: parkingSpots(scenario.world.lanes),
      gate,
      solids: scenario.world.solids,
    });
    trip.start();
    const order: string[] = [];
    let secondsOfDay = 9 * 3600;
    let fastestPullOut = 0;
    let fastestParking = 0;
    for (let i = 0; i < 1500 && !trip.done; i += 1) {
      scenario.step();
      secondsOfDay += 200;
      trip.update(200 / 60, secondsOfDay);
      const name = trip.phaseName;
      if (order[order.length - 1] !== name) order.push(name);
      const pose = scenario.car.pose();
      if (pose.leg === 'pulling_out') fastestPullOut = Math.max(fastestPullOut, pose.speed);
      if (pose.leg === 'parking') fastestParking = Math.max(fastestParking, pose.speed);
    }
    // F.4 rule 2 order: the walk, the get-in, the start, out, along, in, stop, out, walk.
    expect(order[0]).toBe('walking_to_car');
    expect(order).toContain('entering');
    expect(order).toContain('starting');
    expect(order).toContain('pulling_out');
    expect(order).toContain('driving');
    expect(order).toContain('parking');
    expect(order[order.length - 1]).toBe('walking_to_entrance');
    expect(order.indexOf('entering')).toBeLessThan(order.indexOf('starting'));
    expect(order.indexOf('starting')).toBeLessThan(order.indexOf('pulling_out'));
    // 5 km/h = 1.4 m/s in game seconds.
    expect(fastestPullOut).toBeLessThanOrEqual(1.4 + 1e-6);
    expect(fastestParking).toBeLessThanOrEqual(1.4 + 1e-6);
  });
});

describe('the car is continuous and never invented (F.4 rule 3)', () => {
  it('keeps the car track continuous (no teleport) during a drive', () => {
    const lanes = createLaneNetwork();
    const traffic = new Traffic(lanes.graph, lanes.junctions, 1);
    traffic.setDensity(40);
    const car = new PlayerCar(lanes.graph, lanes.junctions, parkingSpots(lanes));
    expect(car.driveToBay('park_office')).toBe(true);
    const track: Track = { id: ALEX_CAR_ID, points: [] };
    let t = 0;
    let secondsOfDay = 9 * 3600;
    for (let i = 0; i < 900 && !car.parked; i += 1) {
      traffic.tick(10, secondsOfDay, [], car.pose().lane ?? null);
      car.advance(10, secondsOfDay, traffic.snapshots());
      const pose = car.pose();
      t += 10;
      track.points.push({ t, x: pose.x, z: pose.z });
      secondsOfDay += 10;
    }
    expect(car.parkedIn).toBe('park_office');
    expect(assertContinuous(track, MAX_CAR_SPEED_M_PER_GAME_SECOND)).toEqual([]);
  });

  it('refuses a drive when the car is left at work (B15)', () => {
    const scenario = createScenario({ startMinutes: 8 * 60, speed: 20 });
    // Let the morning commute finish (rush-hour drive tops out near 10:50).
    for (let i = 0; i < 40 && scenario.car.parkedIn !== 'park_office'; i += 1) scenario.run(10);
    expect(scenario.car.parkedIn).toBe('park_office');
    const spots = parkingSpots(scenario.world.lanes);
    expect(
      carIsHere(scenario.car, spots, scenario.world.home.footprint.door, scenario.world.locations),
    ).toBe(false);
    const gate = createCrossingGate(scenario.world.graph, scenario.world.lanes.junctions, () => 8 * 3600);
    const deps = {
      graph: scenario.world.graph,
      locations: scenario.world.locations,
      car: scenario.car,
      traffic: () => scenario.traffic.snapshots(),
      spots,
      gate,
      solids: scenario.world.solids,
    };
    expect(() => new DriveAction('home_alex', { x: -45, z: -13 }, deps)).toThrow(DriveUnavailable);
  });

  it('walks Alex to the car before driving', () => {
    const scenario = createScenario({ startMinutes: 8 * 60, speed: 20 });
    let prevAction: string | null = null;
    let drives = 0;
    let walkedToCar = 0;
    let doorFarAtStart = 0;
    for (let i = 0; i < 30 && scenario.car.parkedIn !== 'park_office'; i += 1) {
      scenario.run(10, (t) => {
        if (t.action === 'drive_to' && prevAction !== 'drive_to') {
          drives += 1;
          // The car is still parked and Alex is not sitting on it: he has to
          // walk to the driver door first.
          const d = Math.hypot(t.hero.x - t.car.x, t.hero.z - t.car.z);
          if (d > 2) doorFarAtStart += 1;
          if (d < 15) walkedToCar += 1;
        }
        prevAction = t.action;
      });
    }
    expect(drives).toBeGreaterThan(0);
    expect(walkedToCar).toBe(drives);
    expect(doorFarAtStart).toBe(drives);
  });
});

describe('the HUD car line (F.4 rule 4)', () => {
  it('has a readable bay label for every bay', () => {
    for (const spot of PARKING_SPOTS) {
      expect(spot.label.length).toBeGreaterThan(0);
      expect(spot.label).not.toMatch(/[_0-9]/);
    }
  });
});
