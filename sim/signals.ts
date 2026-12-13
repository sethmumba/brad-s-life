// Traffic signals (instruction.md step 5.3). Deterministic: each junction's two
// axes take turns on a fixed cycle driven by the game clock, so the same game
// time always shows the same signal — no state to desync between worker, tests
// and any future render.
//
// A car on an approach is "on red" when its axis's light is not green AND it is
// within the stop line. Cars already past the stop line (on a turn edge, or
// within the junction box) keep going, so a red never traps a car inside.
// No DOM, no Three.js.

import type { ClockState } from './clock.ts';
import type { Graph } from './graph.ts';
import type { JunctionAxis, LaneJunction } from './lanes.ts';
import type { CrossingGate } from './walker.ts';

/** Seconds of green for each axis, then all-red clearance, on a loop. */
export const GREEN_SECONDS = 12;
export const ALL_RED_SECONDS = 2;
/** Cycle length for a two-axis junction. */
export const CYCLE_SECONDS = 2 * (GREEN_SECONDS + ALL_RED_SECONDS);

/** The light an axis shows right now. */
export type Signal = 'green' | 'red';

/**
 * Green for `axis` during its slice of the cycle; red otherwise, including the
 * all-red clearance between axes. `secondsIntoCycle` is the game time modulo
 * the cycle length.
 */
export function signalFor(
  secondsIntoCycle: number,
  axisIndex: 0 | 1,
): Signal {
  const slice = negativeMod(secondsIntoCycle, CYCLE_SECONDS);
  const start = axisIndex * (GREEN_SECONDS + ALL_RED_SECONDS);
  return slice >= start && slice < start + GREEN_SECONDS ? 'green' : 'red';
}

/** The game-time offset into each junction's cycle. Junctions differ by a
 * phase so a driver rarely meets green lights at both in a row (looks alive). */
const JUNCTION_PHASE: Record<string, number> = {
  j_main_cross: 0,
  j_cross_side: 7,
};

/** Which axis index an approach belongs to at this junction. */
function axisIndexOf(junction: LaneJunction, axis: JunctionAxis): 0 | 1 {
  return junction.order[0] === axis ? 0 : 1;
}

/** Signal each approach at a junction shows at this game time. */
export function junctionSignals(
  junction: LaneJunction,
  clock: Pick<ClockState, 'hour' | 'minute' | 'second'>,
): Record<string, Signal> {
  return junctionSignalsAt(
    junction,
    clock.hour * 3600 + clock.minute * 60 + clock.second,
  );
}

/** Same thing from a plain seconds-of-day value (the traffic sim's clock). */
export function junctionSignalsAt(
  junction: LaneJunction,
  secondsOfDay: number,
): Record<string, Signal> {
  const offset = secondsOfDay + (JUNCTION_PHASE[junction.id] ?? 0);
  const signals: Record<string, Signal> = {};
  for (const [approachId, axis] of Object.entries(junction.approaches)) {
    signals[approachId] = signalFor(offset, axisIndexOf(junction, axis));
  }
  return signals;
}

/** The state a whole town's lights show at this game time. */
export function townSignals(
  junctions: readonly LaneJunction[],
  clock: Pick<ClockState, 'hour' | 'minute' | 'second'>,
): Record<string, Record<string, Signal>> {
  const result: Record<string, Record<string, Signal>> = {};
  for (const junction of junctions) {
    result[junction.id] = junctionSignals(junction, clock);
  }
  return result;
}

/** The signal an approach lane shows, from a seconds-of-day value. */
export function signalAtApproach(
  junction: LaneJunction,
  approachNodeId: string,
  secondsOfDay: number,
): Signal {
  const axis = junction.approaches[approachNodeId];
  if (axis === undefined) return 'green'; // not a gated approach
  return signalFor(
    secondsOfDay + (JUNCTION_PHASE[junction.id] ?? 0),
    axisIndexOf(junction, axis),
  );
}

/** A zebra crossing may be walked only while the road it spans is stopped and
 * the crossing traffic (the other axis) has the green. */
export function crossingIsOpen(
  junction: LaneJunction,
  crossesRoadAlongX: boolean,
  secondsOfDay: number,
): boolean {
  const roadAxis = roadAxisCrossed(junction, crossesRoadAlongX);
  if (!roadAxis) return true;
  // The walk follows the road perpendicular to the one it spans: that road has
  // the green while the crossed one waits. `j_cross_side` has no main-street
  // arm, so the walk axis is chosen from the junction's own order rather than
  // assumed to be main-or-side (that assumption deadlocked its crossing).
  const walkAxis = junction.order.find((axis) => axis !== roadAxis);
  if (!walkAxis) return true;
  return (
    signalAtAxis(junction, roadAxis, secondsOfDay) === 'red' &&
    signalAtAxis(junction, walkAxis, secondsOfDay) === 'green'
  );
}

/**
 * Which approach axis a crossing spans. Walking east–west (a crossing longer
 * along x) crosses a road that runs north–south (the cross street); walking
 * north–south crosses a road that runs east–west (the main or side street).
 * Null when the junction has no matching axis (an unmapped crossing).
 */
function roadAxisCrossed(
  junction: LaneJunction,
  crossesRoadAlongX: boolean,
): JunctionAxis | null {
  const axes = new Set(Object.values(junction.approaches));
  if (crossesRoadAlongX) return axes.has('cross') ? 'cross' : null;
  const alongX: JunctionAxis = axes.has('main') ? 'main' : 'side';
  return axes.has(alongX) ? alongX : null;
}

function signalAtAxis(
  junction: LaneJunction,
  axis: JunctionAxis,
  secondsOfDay: number,
): Signal {
  return signalFor(
    secondsOfDay + (JUNCTION_PHASE[junction.id] ?? 0),
    axisIndexOf(junction, axis),
  );
}

/** Nearest junction to a point, if the point is close enough to belong to it. */
export function junctionNear(
  junctions: readonly LaneJunction[],
  x: number,
  z: number,
  maxDistance = 10,
): LaneJunction | null {
  let best: LaneJunction | null = null;
  let bestDistance = maxDistance;
  for (const junction of junctions) {
    const cx = (junction.minX + junction.maxX) / 2;
    const cz = (junction.minZ + junction.maxZ) / 2;
    const d = Math.hypot(cx - x, cz - z);
    if (d <= bestDistance) {
      bestDistance = d;
      best = junction;
    }
  }
  return best;
}

/**
 * A gate for the walker: a zebra crossing only lets people across while the
 * road it spans has a red. `getSeconds` is read every time, so the gate tracks
 * the clock as it advances. A crossing outside any junction is always open.
 */
export function createCrossingGate(
  graph: Graph,
  junctions: readonly LaneJunction[],
  getSeconds: () => number,
): CrossingGate {
  return (fromId, toId) => {
    const a = graph.getNode(fromId);
    const b = graph.getNode(toId);
    const junction = junctionNear(junctions, (a.x + b.x) / 2, (a.z + b.z) / 2);
    if (!junction) return true;
    // A crossing that runs mostly along z walks north–south across the main
    // street; one that runs mostly along x walks east–west across the cross
    // street.
    const crossesMainStreet = Math.abs(b.z - a.z) >= Math.abs(b.x - a.x);
    return crossingIsOpen(junction, !crossesMainStreet, getSeconds());
  };
}

function negativeMod(value: number, mod: number): number {
  const r = value % mod;
  return r < 0 ? r + mod : r;
}
