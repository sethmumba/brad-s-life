// Known-bug repro tests (UPGRADES.md step F.1).
//
// Every test here currently FAILS against the shipped behaviour and is marked
// `it.fails`, so the suite stays green while the bug list stays visible. Each
// later fix step flips its test to a normal passing test and updates BUGS.md.
// Read BUGS.md for the bug-by-bug mapping.

import { describe, expect, it } from 'vitest';
import {
  createScenario,
  worldFootprints,
  assertNoOverlap,
  assertNotInside,
  assertContinuous,
  assertTextClean,
} from './helpers/scenario.ts';
import type { ScenarioTick } from './helpers/scenario.ts';
import { assertNoOverlap as overlapPeople } from './helpers/scenario.ts';
import { createWorld } from '../sim/world.ts';
import { createLaneNetwork } from '../sim/lanes.ts';
import { PlayerCar } from '../sim/car.ts';
import { Traffic } from '../sim/traffic.ts';
import { parkingSpots } from '../sim/parking.ts';
import { cannedDialogue } from '../mind/dialogue.ts';
import { createRng } from '../sim/rng.ts';
import { inspectText } from '../client/src/inspector.ts';
import { createWorldIndex } from '../client/src/world-index.ts';
import { createNightMesh } from '../client/src/night-mesh.ts';

/** One shared day on the live map, sampled per tick, for the world-level bugs. */
function runOneDay(): {
  wallOverlaps: string[];
  footprintOverlaps: string[];
  pedOverlaps: string[];
  minCarPed: number;
  historyText: string[];
} {
  const scenario = createScenario({ startMinutes: 6 * 60, speed: 1 });
  // The solid world's own walls: real full-height walls, carved at every door.
  // Thin awning boxes and fences are decoration, not walls a body can pass
  // through, so they are not part of this measurement (step F.2 rule 1).
  const walls = scenario.world.solids.walls.map((wall) => ({
    ...wall,
    kind: 'wall' as const,
    label: 'solid',
  }));
  const wallOverlaps: string[] = [];
  const footprintOverlaps: string[] = [];
  const pedOverlaps: string[] = [];
  let minCarPed = Infinity;
  // A body is legitimately inside a footprint while it is indoors; the bug is
  // entering or leaving without passing a door. So watch the boundary, not
  // every tick: an outside→inside (or inside→outside) step must be near the
  // building's own door.
  const footprints = worldFootprints(scenario.world);
  // Seed the set from the start position: Alex begins indoors, and that is not
  // an entry.
  const startPos = scenario.agent.position;
  let wasInside = new Set<string>();
  for (const s of footprints) {
    if (
      startPos.x > s.minX &&
      startPos.x < s.maxX &&
      startPos.z > s.minZ &&
      startPos.z < s.maxZ
    ) {
      wasInside.add(s.label);
    }
  }

  scenario.run(1440, (tick) => {
    // Door gaps are openings in the wall boxes, so a door transition never
    // needs a centre inside a wall: any overlap is a pass-through.
    wallOverlaps.push(...assertNotInside(walls, tick.hero));
    const nowInside = new Set<string>();
    for (const s of footprints) {
      const inside =
        tick.hero.x > s.minX && tick.hero.x < s.maxX && tick.hero.z > s.minZ && tick.hero.z < s.maxZ;
      if (!inside) continue;
      nowInside.add(s.label);
      if (wasInside.has(s.label)) continue;
      const door = scenario.world.solids.buildings.find((b) => b.id === s.label)?.door;
      const nearDoor = door ? Math.hypot(door.x - tick.hero.x, door.z - tick.hero.z) < 1.5 : false;
      if (!nearDoor) {
        footprintOverlaps.push(
          `(${tick.hero.x.toFixed(2)}, ${tick.hero.z.toFixed(2)}) entered ${s.label} away from its door`,
        );
      }
    }
    wasInside = nowInside;
    pedOverlaps.push(...overlapPeople(tick.pedestrians, 0.6));
    for (const person of tick.pedestrians) {
      for (const car of tick.cars) {
        minCarPed = Math.min(minCarPed, Math.hypot(person.x - car.x, person.z - car.z));
      }
    }
  });

  return {
    wallOverlaps,
    footprintOverlaps,
    pedOverlaps,
    minCarPed,
    historyText: scenario.agent.history.map((record) => record.targetId ?? ''),
  };
}

const day = runOneDay();

describe('B1: cars ignore pedestrians', () => {
  it('keeps every car at least 1.5 m from every pedestrian', () => {
    expect(day.minCarPed).toBeGreaterThanOrEqual(1.5);
  });
});

describe('B2: Alex and others pass through buildings', () => {
  it('never puts a body centre inside a wall', () => {
    expect(day.wallOverlaps).toEqual([]);
  });

  it('never puts a body centre inside a building footprint', () => {
    expect(day.footprintOverlaps).toEqual([]);
  });
});

describe('B3: streetlights only appear at night', () => {
  it.fails('keeps lamp geometry visible at noon', () => {
    const world = createWorld();
    const mesh = createNightMesh(world.map, [
      ...world.district.buildings,
      ...world.services.buildings,
    ]);
    mesh.update(12, 0);
    const visible = mesh.group.children.map((child) => child.visible);
    expect(visible).toEqual([true, true, true]);
  });
});

describe('B4: Alex sleeps on the floor', () => {
  it.fails('lies on the mattress at bed height while sleeping', () => {
    const scenario = createScenario({ startMinutes: 22 * 60, speed: 20 });
    scenario.placeAtObject('bed_home');
    scenario.give({ kind: 'sleep', targetId: 'bed_home' });
    let slept = false;
    let pose = { x: 0, y: 0, z: 0 };
    scenario.run(30, (tick) => {
      if (tick.action !== 'sleep') return;
      slept = true;
      const state = scenario.state();
      pose = { x: state.character.x, y: state.character.y, z: state.character.z };
    });
    expect(slept).toBe(true);
    const bed = scenario.world.registry.get('bed_home')!;
    expect(pose.y).toBeGreaterThanOrEqual(0.5);
    expect(Math.abs(pose.x - bed.position.x)).toBeLessThan(0.9);
    expect(Math.abs(pose.z - bed.position.z)).toBeLessThan(1.1);
  });
});

describe('B5: the shower is not realistic', () => {
  it.fails('gives the bathroom a cubicle, a toilet and a sink', () => {
    const world = createWorld();
    const types = world.home.registry.all().map((object) => object.type);
    expect(types).toContain('toilet');
    expect(types).toContain('sink');
    expect(types.filter((type) => type === 'shower').length).toBeGreaterThan(0);
  });
});

describe('B6: the office is not realistic', () => {
  it.fails('gives the workstation a chair to sit on', () => {
    const world = createWorld();
    const types = world.office.registry.all().map((object) => object.type);
    expect(types).toContain('chair');
  });
});

describe('B7: talking is always the same line and never longer than 5', () => {
  it.fails('varies the opening line and the length by relationship', () => {
    const openings = new Set<string>();
    let longest = 0;
    for (const score of [-60, -20, 0, 30, 70]) {
      const rng = createRng(1000 + score);
      for (let i = 0; i < 30; i += 1) {
        const lines = cannedDialogue(
          { id: 'npc_boss', name: 'Grace Whitfield', personality: 'brisk', relationshipScore: score },
          rng,
        );
        openings.add(lines[0]!.text);
        longest = Math.max(longest, lines.length);
      }
    }
    expect(openings.size).toBeGreaterThanOrEqual(15);
    expect(longest).toBeGreaterThanOrEqual(6);
  });
});

describe('B8: driving is broken', () => {
  it('keeps the player car clear of traffic and turns on curves', () => {
    const lanes = createLaneNetwork();
    const traffic = new Traffic(lanes.graph, lanes.junctions, 3);
    const car = new PlayerCar(lanes.graph, lanes.junctions, parkingSpots(lanes));
    car.driveToBay('park_office');
    let minGap = Infinity;
    let previousHeading: number | null = null;
    let biggestJump = 0;
    let secondsOfDay = 9 * 3600;
    for (let i = 0; i < 4000 && !car.parked; i += 1) {
      secondsOfDay += 1;
      traffic.tick(1, secondsOfDay, [], car.pose().lane ?? null);
      car.advance(1, secondsOfDay, traffic.snapshots());
      const pose = car.pose();
      if (pose.phase !== 'driving') continue;
      for (const other of traffic.snapshots()) {
        minGap = Math.min(minGap, Math.hypot(other.x - pose.x, other.z - pose.z));
      }
      // The old bug snapped the heading 90° at a node while driving. A car on
      // a curve turns a few degrees a tick; a snap is a jump near π/2. A car
      // parked in a bay, or just pulling out of one, faces the bay heading at
      // speed 0, so only jumps while actually moving count.
      if (previousHeading !== null && pose.speed > 0.5) {
        let turn = pose.heading - previousHeading;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        biggestJump = Math.max(biggestJump, Math.abs(turn));
      }
      previousHeading = pose.heading;
    }
    expect(minGap).toBeGreaterThanOrEqual(2);
    expect(biggestJump).toBeLessThan(0.3);
  });
});

describe('B9: the cat (and dog) follow Alex everywhere', () => {
  it.fails('leaves the pet at home most of the day and never at work', () => {
    const scenario = createScenario({ startMinutes: 6 * 60, speed: 20 });
    const office = scenario.world.office.footprint.door;
    let samples = 0;
    let far = 0;
    let atOffice = 0;
    scenario.run(7 * 24 * 60, (tick: ScenarioTick) => {
      samples += 1;
      const distance = Math.hypot(tick.dog.x - tick.hero.x, tick.dog.z - tick.hero.z);
      if (distance > 30) far += 1;
      if (Math.hypot(tick.dog.x - office.x, tick.dog.z - office.z) < 12) atOffice += 1;
    });
    expect(far / samples).toBeGreaterThanOrEqual(0.7);
    expect(atOffice).toBe(0);
  });
});

describe('B10: actions show coordinates and machine ids', () => {
  it.fails('never shows a coordinate or a raw id to the player', () => {
    const world = createWorld();
    const index = createWorldIndex(world);
    const scenario = createScenario({ startMinutes: 8 * 60, speed: 1 });
    const car = scenario.traffic.snapshots()[0]!;
    const card = inspectText({ kind: 'car', id: car.id }, scenario.state(), index, () => undefined);
    expect(card).not.toBeNull();
    const strings = [...(card?.lines ?? []), ...day.historyText];
    expect(assertTextClean(strings)).toEqual([]);
  });
});

describe('B11: roofs are inconsistent', () => {
  it.fails('gives every building a roof of its own', () => {
    const world = createWorld();
    const missing: string[] = [];
    const check = (id: string, roofs: readonly { kind: string }[]) => {
      if (!roofs.some((box) => box.kind === 'roof')) missing.push(id);
    };
    check(world.home.id, world.home.roofs);
    check(world.office.id, world.office.roofs);
    check(world.shop.id, world.shop.roofs);
    for (const building of world.district.buildings) check(building.id, building.roofs);
    for (const building of world.services.buildings) check(building.id, building.roofs);
    check('park', world.park.boxes);
    check('school', world.school.boxes);
    check('market', world.market.boxes);
    expect(missing).toEqual([]);
  });
});

describe('B12: debt never goes down', () => {
  it.fails('pays debt without emptying the wallet below a safety buffer', () => {
    const scenario = createScenario({ startMinutes: 6 * 60, speed: 20, ambient: false });
    let previousDebt = scenario.agent.ledger.debt;
    let previousCash = scenario.agent.ledger.cash;
    const drained: string[] = [];
    for (let i = 0; i < 90 * 432; i += 1) {
      const tick = scenario.step();
      if (tick.debt < previousDebt - 1e-6) {
        // A payment happened. F.14 defines the real buffer; for now a payment
        // must leave at least a tenth of a month's rent in the wallet.
        if (tick.cash < 60) {
          drained.push(`day ${tick.clock.dayOfYear} ${tick.clock.hour}: cash ${tick.cash.toFixed(0)}`);
        }
      }
      previousDebt = tick.debt;
      previousCash = tick.cash;
    }
    expect(previousCash).toBeGreaterThanOrEqual(0);
    expect(drained).toEqual([]);
  });
});

describe('B13: people walk through each other', () => {
  it('keeps pedestrians at least 0.45 m apart', () => {
    const violations = day.pedOverlaps.filter((line) => {
      const match = line.match(/are (\d+\.\d+) m apart/);
      return match ? Number(match[1]) < 0.45 : true;
    });
    expect(violations).toEqual([]);
  });
});

describe('B14: a room Alex is in has no ceiling', () => {
  it.fails('gives every room a ceiling plane', () => {
    const world = createWorld();
    const kinds = [...world.home.interior, ...world.office.interior].map((box) => box.kind);
    expect(kinds).toContain('ceiling');
  });
});

describe('B15: driving starts from nowhere', () => {
  it('refuses a car trip while the car is somewhere else', () => {
    const scenario = createScenario({ startMinutes: 8 * 60, speed: 20 });
    // Let Alex drive to work (the real morning drive, through traffic), then
    // go home on foot, leaving the car at work. The drive takes a while in the
    // rush hour, so run until the car is actually parked at the office.
    let parkedAtOffice = false;
    for (let i = 0; i < 40 && !parkedAtOffice; i += 1) {
      scenario.run(10, (tick) => {
        if (tick.car.phase === 'parked' && tick.car.bay === 'park_office') parkedAtOffice = true;
      });
    }
    expect(parkedAtOffice).toBe(true);
    scenario.placeAt(scenario.world.home.footprint.door);
    const carBefore = scenario.car.pose();
    const historyBefore = scenario.agent.history.length;
    scenario.give({ kind: 'drive_to', targetId: 'home_alex' });
    scenario.run(120);
    const newRecords = scenario.agent.history.slice(historyBefore);
    const drove = newRecords.some((record) => record.kind === 'drive_to');
    const carAfter = scenario.car.pose();
    // The car was left at the office: a trip from home may not invent it, and
    // no drive_to may start at all while the car is elsewhere.
    expect(drove).toBe(false);
    expect(Math.hypot(carAfter.x - carBefore.x, carAfter.z - carBefore.z)).toBeLessThan(0.001);
  });
});

// Keep the imports honest: the harness helpers not used by a test are still
// exercised here, so a broken helper fails fast instead of silently rotting.
describe('the scenario harness itself', () => {
  it('records a continuous hero track and names every agent', () => {
    const scenario = createScenario({ startMinutes: 7 * 60, speed: 20 });
    scenario.run(60);
    const tracks = scenario.tracks();
    expect(tracks.hero.points.length).toBeGreaterThan(0);
    expect(tracks.npcs.length).toBe(scenario.npcs.length);
    expect(assertContinuous(tracks.hero, 3)).toEqual([]);
    expect(assertNoOverlap([{ id: 'a', x: 0, z: 0 }, { id: 'b', x: 0.1, z: 0 }], 0.5)).toHaveLength(1);
  });
});
