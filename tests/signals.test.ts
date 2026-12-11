import { describe, expect, it } from 'vitest';
import { createLaneNetwork } from '../sim/lanes.ts';
import {
  ALL_RED_SECONDS,
  CYCLE_SECONDS,
  GREEN_SECONDS,
  createCrossingGate,
  crossingIsOpen,
  junctionNear,
  junctionSignals,
  signalAtApproach,
  signalFor,
  townSignals,
} from '../sim/signals.ts';
import { Traffic } from '../sim/traffic.ts';
import { createTestMap, nodeId } from '../sim/map.ts';

const network = createLaneNetwork();

describe('signalFor', () => {
  it('gives the first axis green for its slice, then the second', () => {
    expect(signalFor(0, 0)).toBe('green');
    expect(signalFor(GREEN_SECONDS - 1, 0)).toBe('green');
    expect(signalFor(GREEN_SECONDS, 0)).toBe('red');
    expect(signalFor(GREEN_SECONDS + ALL_RED_SECONDS, 1)).toBe('green');
    expect(signalFor(2 * GREEN_SECONDS + ALL_RED_SECONDS - 1, 1)).toBe('green');
    expect(signalFor(0, 1)).toBe('red');
  });

  it('is periodic', () => {
    for (let t = 0; t < CYCLE_SECONDS; t += 0.5) {
      expect(signalFor(t, 0)).toBe(signalFor(t + CYCLE_SECONDS, 0));
      expect(signalFor(t, 1)).toBe(signalFor(t + 5 * CYCLE_SECONDS, 1));
    }
  });

  it('never shows both axes green at once', () => {
    for (let t = 0; t < CYCLE_SECONDS; t += 0.25) {
      expect(signalFor(t, 0) === 'green' && signalFor(t, 1) === 'green').toBe(false);
    }
  });

  it('wraps negative time without throwing', () => {
    expect(['green', 'red']).toContain(signalFor(-3, 0));
  });
});

describe('junctions', () => {
  it('reports a signal for every approach, and the axes take turns', () => {
    const signals = junctionSignals(network.junctions[0]!, {
      hour: 9,
      minute: 0,
      second: 0,
    });
    expect(Object.keys(signals)).toHaveLength(4);
    // Only one axis is green: both approaches on that axis.
    expect(Object.values(signals).filter((s) => s === 'green')).toHaveLength(2);
  });

  it('returns a signal map for the whole town', () => {
    const map = townSignals(network.junctions, { hour: 12, minute: 30, second: 0 });
    expect(Object.keys(map)).toEqual(network.junctions.map((j) => j.id));
  });

  it('finds the junction near a crossing and none far away', () => {
    expect(junctionNear(network.junctions, 0, 0)?.id).toBe('j_main_cross');
    expect(junctionNear(network.junctions, 0, -40)?.id).toBe('j_cross_side');
    expect(junctionNear(network.junctions, 60, 20)).toBeNull();
  });
});

describe('pedestrian crossing gate', () => {
  const map = createTestMap();

  it('opens a crossing only while the road it spans is stopped', () => {
    const main = network.junctions[0]!;
    for (let s = 0; s < CYCLE_SECONDS; s += 1) {
      if (crossingIsOpen(main, false, s)) {
        expect(signalAtApproach(main, '6,-2', s)).toBe('red');
      }
      if (crossingIsOpen(main, true, s)) {
        expect(signalAtApproach(main, '2,6', s)).toBe('red');
      }
    }
  });

  it('never opens both crossing directions at once', () => {
    const main = network.junctions[0]!;
    for (let s = 0; s < CYCLE_SECONDS; s += 0.5) {
      expect(crossingIsOpen(main, false, s) && crossingIsOpen(main, true, s)).toBe(
        false,
      );
    }
  });

  it('gates a walk on the real graph and follows the clock', () => {
    let seconds = 0;
    const gate = createCrossingGate(map.graph, network.junctions, () => seconds);
    const results = new Set<boolean>();
    for (let s = 0; s < CYCLE_SECONDS; s += 1) {
      seconds = s;
      results.add(gate(nodeId(-5, -5), nodeId(-5, 5)));
      results.add(gate(nodeId(-5, -5), nodeId(5, -5)));
    }
    // Over a full cycle each crossing opened and closed at least once.
    expect(results.has(true)).toBe(true);
    expect(results.has(false)).toBe(true);
  });

  it('leaves a crossing far from any junction open', () => {
    const gate = createCrossingGate(map.graph, network.junctions, () => 0);
    // Both endpoints far north, on the cross-street sidewalk.
    expect(gate(nodeId(-5, 5), nodeId(-5, 60))).toBe(true);
  });
});

describe('cars obey the lights', () => {
  it('never enters a junction on red in a ten-minute run', () => {
    const traffic = new Traffic(network.graph, network.junctions, 5);
    traffic.tick(10 * 60);
    expect(traffic.redLightEntries).toBe(0);
    // And it did cross some junctions on green, so the check is live.
    expect(traffic.greenLightEntries).toBeGreaterThan(0);
  });

  it('holds every approach across a full cycle without red runs', () => {
    for (const start of [1, 8, 15, 22]) {
      const traffic = new Traffic(network.graph, network.junctions, start);
      traffic.tick(10 * 60);
      expect(traffic.redLightEntries).toBe(0);
      expect(traffic.greenLightEntries).toBeGreaterThan(0);
    }
  });

  it('still keeps cars apart with signals in place', () => {
    const traffic = new Traffic(network.graph, network.junctions, 9);
    let worst = Infinity;
    for (let i = 0; i < 60; i += 1) {
      traffic.tick(10);
      const cars = traffic.snapshots();
      for (let a = 0; a < cars.length; a += 1) {
        for (let b = a + 1; b < cars.length; b += 1) {
          // Two cars on perpendicular junction edges can pass close at a corner
          // without touching; only cars sharing an edge can overlap.
          const ca = cars[a]!;
          const cb = cars[b]!;
          if (ca.from !== cb.from || ca.to !== cb.to) continue;
          worst = Math.min(worst, Math.abs(ca.t - cb.t));
        }
      }
    }
    expect(worst).toBeGreaterThan(4);
  });
});
