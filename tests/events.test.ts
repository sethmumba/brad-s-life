// Random life events (instruction.md step 10.6): a seeded calendar decides one
// surprise for some days, the event changes needs and money, and the character
// reacts — the mind is woken, or the utility AI carries on. A breakdown keeps
// the car in the drive, so the day is lived on foot.

import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { PlayerCar } from '../sim/car.ts';
import { SimClock } from '../sim/clock.ts';
import {
  EVENT_KINDS,
  SURPRISE_BILL_COST,
  applyEvent,
  carBrokenAt,
  eventAt,
} from '../sim/events.ts';
import { createLaneNetwork } from '../sim/lanes.ts';
import { createLedger, securityFrom } from '../sim/money.ts';
import { NEED_START } from '../sim/needs.ts';
import { parkingSpots } from '../sim/parking.ts';
import { createCrossingGate } from '../sim/signals.ts';
import { Traffic } from '../sim/traffic.ts';
import { createWorld } from '../sim/world.ts';
import { eventTrigger } from '../mind/triggers.ts';
import { describeEvent } from '../client/src/life-log.ts';

const world = createWorld();
const SEED = 0x1234;

/** The first day (from `from`) whose event is the kind asked for. */
function dayOfKind(kind: string, from = 1): number {
  for (let day = from; day < from + 4000; day += 1) {
    const event = eventAt({ dayOfYear: day, hour: 23 }, SEED);
    if (event?.kind === kind) return day;
  }
  throw new Error(`no ${kind} day in the first 4000 days`);
}

describe('the seeded event calendar', () => {
  it('picks the same event for the same day and seed', () => {
    const a = eventAt({ dayOfYear: 12, hour: 23 }, SEED);
    const b = eventAt({ dayOfYear: 12, hour: 23 }, SEED);
    expect(a).toEqual(b);
    // Another seed puts the surprises on other days.
    const other = [12, 13, 14, 15, 16].map((day) =>
      eventAt({ dayOfYear: day, hour: 23 }, SEED + 1),
    );
    expect(other).not.toEqual(
      [12, 13, 14, 15, 16].map((day) => eventAt({ dayOfYear: day, hour: 23 }, SEED)),
    );
  });

  it('stays quiet until the event hour, then holds for the rest of the day', () => {
    const day = dayOfKind('visitor');
    const due = eventAt({ dayOfYear: day, hour: 23 }, SEED)!;
    expect(eventAt({ dayOfYear: day, hour: Math.max(0, due.hour - 1) }, SEED)).toBeNull();
    expect(eventAt({ dayOfYear: day, hour: due.hour }, SEED)).toEqual(due);
    expect(eventAt({ dayOfYear: day, hour: 23 }, SEED)).toEqual(due);
  });

  it('brings something on about a third of days, and one thing only', () => {
    let busy = 0;
    for (let day = 1; day <= 365; day += 1) {
      const event = eventAt({ dayOfYear: day, hour: 23 }, SEED);
      if (event) {
        busy += 1;
        expect(EVENT_KINDS).toContain(event.kind);
        expect(event.text.length).toBeGreaterThan(5);
      }
    }
    // Seeded, so this is an exact count, not a statistical guess.
    expect(busy).toBeGreaterThan(100);
    expect(busy).toBeLessThan(160);
  });

  it('uses every kind over a year', () => {
    const seen = new Set<string>();
    for (let day = 1; day <= 365; day += 1) {
      const event = eventAt({ dayOfYear: day, hour: 23 }, SEED);
      if (event) seen.add(event.kind);
    }
    expect(seen.size).toBe(EVENT_KINDS.length);
  });
});

describe('what an event does', () => {
  it('charges a surprise bill to the ledger', () => {
    const needs = { ...NEED_START };
    const ledger = createLedger();
    const before = ledger.cash;
    const text = applyEvent(
      { kind: 'surprise_bill', dayOfYear: 3, hour: 9, text: '' },
      needs,
      ledger,
    );
    expect(text).toContain('bill');
    expect(ledger.cash).toBe(before - SURPRISE_BILL_COST);
    expect(needs.stress).toBeGreaterThan(NEED_START.stress);
    expect(needs.money).toBe(securityFrom(ledger));
  });

  it('a sick day takes health and energy, and costs no money', () => {
    const needs = { ...NEED_START };
    const ledger = createLedger();
    const cash = ledger.cash;
    applyEvent({ kind: 'sick_day', dayOfYear: 4, hour: 7, text: '' }, needs, ledger);
    expect(needs.health).toBeLessThan(NEED_START.health);
    expect(needs.energy).toBeLessThan(NEED_START.energy);
    expect(ledger.cash).toBe(cash);
  });

  it('is readable as a life-log line', () => {
    expect(describeEvent({ seq: 1, at: '08:00', text: 'The power went out' })).toBe(
      'The power went out',
    );
    expect(eventTrigger('The car would not start')).toMatchObject({
      kind: 'event',
      label: 'The car would not start',
    });
  });
});

describe('a breakdown day', () => {
  const day = dayOfKind('car_breakdown');

  it('keeps the car broken for the rest of the day only', () => {
    expect(carBrokenAt({ dayOfYear: day, hour: 6 }, SEED)).toBe(false);
    expect(carBrokenAt({ dayOfYear: day, hour: 23 }, SEED)).toBe(true);
    expect(carBrokenAt({ dayOfYear: day + 1, hour: 12 }, SEED)).toBe(false);
  });

  it('makes the character walk to work instead of driving', () => {
    const clock = new SimClock({ startMinutes: 7 * 60 });
    clock.setSpeed(20);
    const lanes = createLaneNetwork();
    const traffic = new Traffic(lanes.graph, lanes.junctions, 3);
    const car = new PlayerCar(lanes.graph, lanes.junctions, parkingSpots(lanes));
    const agent = new CharacterAgent({ ...NEED_START }, { x: -45, z: -13 });
    const w: AgentWorld = {
      registry: world.registry,
      graph: world.graph,
      clock: clock.state,
      locations: world.locations,
      car,
      parking: parkingSpots(lanes),
      traffic: () => traffic.snapshots(),
      gate: createCrossingGate(world.graph, lanes.junctions, () => clock.secondsOfDay),
      carBroken: true,
    };
    for (let i = 0; i < 900 && !agent.history.some((h) => h.kind === 'work'); i += 1) {
      clock.tick();
      w.clock = clock.state;
      traffic.tick(200, clock.secondsOfDay);
      agent.tick(200 / 60, w);
    }
    expect(agent.history.some((h) => h.kind === 'drive_to')).toBe(false);
    expect(agent.history.some((h) => h.kind === 'work')).toBe(true);
    expect(car.parkedIn).toBe('park_home');
  });
});
