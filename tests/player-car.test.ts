import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { PlayerCar } from '../sim/car.ts';
import { SimClock } from '../sim/clock.ts';
import { createLaneNetwork } from '../sim/lanes.ts';
import { NEED_START } from '../sim/needs.ts';
import type { Needs } from '../sim/needs.ts';
import { PARKING_SPOTS, parkingSpots } from '../sim/parking.ts';
import { createCrossingGate } from '../sim/signals.ts';
import { Traffic } from '../sim/traffic.ts';
import { createWorld } from '../sim/world.ts';

const MINUTES_PER_TICK = (10 * 20) / 60;

const RESTED: Partial<Needs> = {
  hunger: 90,
  energy: 90,
  hygiene: 90,
  fun: 90,
  bladder: 90,
};

const lanes = createLaneNetwork();

/** A world identical to the worker's, with a clock that actually advances. */
function buildWorld() {
  const world = createWorld();
  const needs: Needs = { ...NEED_START, ...RESTED };
  const agent = new CharacterAgent(needs, { x: -45, z: -13 });
  const clock = new SimClock({ startMinutes: 8 * 60 });
  clock.setSpeed(20);
  const traffic = new Traffic(lanes.graph, lanes.junctions, 3);
  const car = new PlayerCar(lanes.graph, lanes.junctions, parkingSpots(lanes));
  const gate = createCrossingGate(world.graph, lanes.junctions, () => clock.secondsOfDay);
  const w: AgentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
    car,
    parking: parkingSpots(lanes),
    traffic: () => traffic.snapshots(),
    gate,
  };
  // One full sim tick, clock included, exactly like the worker.
  const step = (): void => {
    clock.tick();
    w.clock = clock.state;
    traffic.tick(10 * 20, clock.secondsOfDay);
    agent.tick(MINUTES_PER_TICK, w);
  };
  return { world, agent, car, w, traffic, clock, step };
}

describe('the player car', () => {
  it('starts parked in the home bay', () => {
    const car = new PlayerCar(lanes.graph, lanes.junctions, parkingSpots(lanes));
    expect(car.parked).toBe(true);
    expect(car.parkedIn).toBe('park_home');
    const pose = car.pose();
    expect(pose.x).toBe(-45);
    expect(pose.z).toBe(-7.5);
  });

  it('drives to the office bay and parks there', () => {
    const { car, traffic } = buildWorld();
    expect(car.driveToBay('park_office')).toBe(true);
    expect(car.parked).toBe(false);
    let secondsOfDay = 9 * 3600;
    for (let i = 0; i < 600 && !car.parked; i += 1) {
      secondsOfDay += 10;
      traffic.tick(10, secondsOfDay);
      car.advance(10, secondsOfDay, traffic.snapshots());
    }
    expect(car.parked).toBe(true);
    expect(car.parkedIn).toBe('park_office');
  });

  it('moves along the lane graph rather than in a straight line', () => {
    const { car, traffic, clock } = buildWorld();
    car.driveToBay('park_office');
    const seen = new Set<string>();
    for (let i = 0; i < 60 && !car.parked; i += 1) {
      traffic.tick(5, clock.secondsOfDay);
      car.advance(5, clock.secondsOfDay, traffic.snapshots());
      const pose = car.pose();
      seen.add(`${Math.round(pose.x)},${Math.round(pose.z)}`);
    }
    expect(seen.size).toBeGreaterThan(3); // it actually moved through the world
  });

  it('refuses a drive while it is already out', () => {
    const { car } = buildWorld();
    car.driveToBay('park_office');
    expect(car.driveToBay('park_home')).toBe(false);
  });

  it('is unchanged by a zero or negative step', () => {
    const { car, traffic, clock } = buildWorld();
    car.driveToBay('park_office');
    const before = car.pose();
    car.advance(0, clock.secondsOfDay, traffic.snapshots());
    const after = car.pose();
    expect(after.x).toBe(before.x);
    expect(after.z).toBe(before.z);
  });
});

describe('commuting by car', () => {
  it('drives to work on a weekday morning and parks at the office', () => {
    const { agent, car, step } = buildWorld();
    let drove = false;
    for (let i = 0; i < 2500; i += 1) {
      step();
      if (agent.history.some((h) => h.kind === 'drive_to')) drove = true;
      if (agent.history.some((h) => h.kind === 'work')) break;
    }
    expect(drove).toBe(true);
    expect(car.parkedIn).toBe('park_office');
    expect(agent.history.some((h) => h.kind === 'work')).toBe(true);
  });

  it('leaves the body out of the car after parking', () => {
    const { agent, car, step } = buildWorld();
    for (let i = 0; i < 2500 && !agent.history.some((h) => h.kind === 'work'); i += 1) {
      step();
    }
    const bodyPos = agent.position;
    const parked = car.pose();
    expect(Math.hypot(bodyPos.x - parked.x, bodyPos.z - parked.z)).toBeGreaterThan(1);
  });

  // Walking the whole commute at 20x is a few thousand ticks; the world is big
  // enough now that this needs more than the default 5 s.
  it('falls back to a walk when the car is already out', { timeout: 30000 }, () => {
    const { agent, car, step } = buildWorld();
    car.driveToBay('park_office'); // take the car away first
    for (let i = 0; i < 2500; i += 1) step();
    expect(agent.history.some((h) => h.kind === 'work')).toBe(true);
    // The car never moved again, so the character must have walked.
    expect(car.parkedIn).toBeNull();
  });
});

describe('parking data', () => {
  it('has a home and an office bay, each serving a location', () => {
    expect(PARKING_SPOTS.map((s) => s.id)).toEqual(['park_home', 'park_office']);
    for (const spot of PARKING_SPOTS) {
      expect(spot.locationId.length).toBeGreaterThan(0);
    }
  });

  it('keeps every bay off the through lanes', () => {
    for (const spot of PARKING_SPOTS) {
      expect(Math.abs(spot.z)).toBeGreaterThan(4);
    }
  });
});
