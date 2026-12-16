// Curved lane geometry for the player car (UPGRADES.md F.5). A turn edge becomes
// a circular arc tangent to the lane it arrives on and the lane it leaves on, so
// a car turns on a real curve instead of snapping its heading at a node. A
// straight edge stays straight. A U-turn (a map-edge turnaround) becomes a tight
// semicircle across the two lanes.
//
// Headless and deterministic: no Three.js, no DOM. The geometry is a sampled
// polyline with cumulative arc length, so position and heading are cheap lookups
// and the car can carry its distance across an edge boundary without a jump.

import type { LaneEdge, LaneGraph } from './lanes.ts';

export interface PathPoint {
  x: number;
  z: number;
}

export interface EdgePath {
  /** Sampled points, from the start node to the end node inclusive. */
  points: PathPoint[];
  /** Distance from the start at each point, so `length === cumulative.at(-1)`. */
  cumulative: number[];
  length: number;
  /** Tightest curve radius on the edge; Infinity on a straight. */
  minRadius: number;
}

/** Stable key for an edge, matching the traffic sim's own turn lookups. */
export function edgeKey(edge: { from: string; to: string }): string {
  return `${edge.from}>${edge.to}`;
}

/**
 * Build the geometry for every lane edge once. `uTurns` holds the edges that
 * reverse direction, so routing can avoid them except where the map dead-ends.
 */
export function buildEdgePaths(graph: LaneGraph): {
  paths: Map<string, EdgePath>;
  uTurns: Set<string>;
} {
  const paths = new Map<string, EdgePath>();
  const uTurns = new Set<string>();
  // The lane feeding each node and the lane leaving it, so a turn can read the
  // directions it enters and leaves on. Lane edges win over driveways.
  const incoming = new Map<string, LaneEdge>();
  const outgoing = new Map<string, LaneEdge>();
  for (const edge of graph.edges()) {
    if (edge.kind === 'turn' || edge.kind === 'uturn') continue;
    const currentIn = incoming.get(edge.to);
    if (!currentIn || (currentIn.kind !== 'lane' && edge.kind === 'lane')) {
      incoming.set(edge.to, edge);
    }
    const currentOut = outgoing.get(edge.from);
    if (!currentOut || (currentOut.kind !== 'lane' && edge.kind === 'lane')) {
      outgoing.set(edge.from, edge);
    }
  }
  for (const edge of graph.edges()) {
    const key = edgeKey(edge);
    if (edge.kind === 'lane' || edge.kind === 'driveway') {
      paths.set(key, straightPath(graph, edge));
      continue;
    }
    if (edge.kind === 'uturn') {
      const built = uTurnPath(graph, edge, incoming);
      paths.set(key, built);
      uTurns.add(key);
      continue;
    }
    const built = turnPath(graph, edge, incoming, outgoing);
    if (!built) {
      paths.set(key, straightPath(graph, edge));
      continue;
    }
    paths.set(key, built.path);
    if (built.uTurn) uTurns.add(key);
  }
  return { paths, uTurns };
}

function straightPath(graph: LaneGraph, edge: LaneEdge): EdgePath {
  const a = graph.getNode(edge.from);
  const b = graph.getNode(edge.to);
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  return {
    points: [
      { x: a.x, z: a.z },
      { x: b.x, z: b.z },
    ],
    cumulative: [0, length],
    length,
    minRadius: Infinity,
  };
}

function turnPath(
  graph: LaneGraph,
  edge: LaneEdge,
  incoming: Map<string, LaneEdge>,
  outgoing: Map<string, LaneEdge>,
): { path: EdgePath; uTurn: boolean } | null {
  const p0 = graph.getNode(edge.from);
  const p2 = graph.getNode(edge.to);
  const inEdge = incoming.get(edge.from);
  const outEdge = outgoing.get(edge.to);
  if (!inEdge || !outEdge) return null;
  const inFrom = graph.getNode(inEdge.from);
  const outTo = graph.getNode(outEdge.to);
  const din = normalize(p0.x - inFrom.x, p0.z - inFrom.z);
  const dout = normalize(outTo.x - p2.x, outTo.z - p2.z);
  if (!din || !dout) return null;
  const dot = din.x * dout.x + din.z * dout.z;
  if (dot < -0.9) return { path: uTurnPath(graph, edge, incoming), uTurn: true };

  // A circular arc tangent at both ends exists when the perpendiculars through
  // the endpoints meet at one centre equidistant from both. That is the usual
  // right-angle junction, and it gives the widest, smoothest turn.
  const arc = circularArc(p0, p2, din, dout);
  if (arc) return { path: arc, uTurn: false };

  // Otherwise a quadratic Bezier whose control point is the corner where the
  // incoming and outgoing rays meet. Tangent at both ends, radius a little
  // tighter than a true arc but continuous.
  const w = { x: p2.x - p0.x, z: p2.z - p0.z };
  const det = din.x * dout.z - dout.x * din.z;
  if (Math.abs(det) < 1e-6) return null;
  const s = (w.x * dout.z - dout.x * w.z) / det;
  if (s <= 0) return null;
  const c = { x: p0.x + s * din.x, z: p0.z + s * din.z };
  return { path: bezierPath(p0, c, p2), uTurn: false };
}

/**
 * A 180° turn at a map edge. There is no room for a wide loop off the end of
 * the road (the town's buildings sit right there), so the turn is a tight
 * three-point-style arc inside the lane width: the sampled path is a small
 * semicircle of radius half the lane separation, which keeps every metre of it
 * on the road. `incoming` tells which side the car came from, so the arc bulges
 * back toward the network instead of off the map edge.
 */
function uTurnPath(
  graph: LaneGraph,
  edge: LaneEdge,
  incoming: Map<string, LaneEdge>,
): EdgePath {
  const p0 = graph.getNode(edge.from);
  const p2 = graph.getNode(edge.to);
  const cx = (p0.x + p2.x) / 2;
  const cz = (p0.z + p2.z) / 2;
  const radius = Math.hypot(p2.x - p0.x, p2.z - p0.z) / 2;
  if (radius < 1e-6) return straightPath(graph, edge);
  // A semicircle across the two lane centres: p0 and p2 are its diameter ends,
  // so both endpoints and the whole arc lie within the road width. Sweep the
  // way whose tangent at p0 matches the incoming lane, so the heading is
  // continuous across the edge (a wrong sweep leaves at 180°, a visible snap).
  const inEdge = incoming.get(edge.from);
  const from = inEdge ? graph.getNode(inEdge.from) : p0;
  const din = normalize(p0.x - from.x, p0.z - from.z) ?? { x: 0, z: 0 };
  const a0 = Math.atan2(p0.z - cz, p0.x - cx);
  const a2 = Math.atan2(p2.z - cz, p2.x - cx);
  // Increasing-angle tangent at a0 is (-sin a0, cos a0); decreasing is its
  // negative. Pick the one that points along the car's travel.
  const ccwTangent = { x: -Math.sin(a0), z: Math.cos(a0) };
  const forward = ccwTangent.x * din.x + ccwTangent.z * din.z >= 0;
  const sweep = (forward ? 1 : -1) * Math.PI;
  const points: PathPoint[] = [];
  const N = 8;
  for (let i = 0; i <= N; i += 1) {
    const angle = a0 + (sweep * i) / N;
    points.push({ x: cx + Math.cos(angle) * radius, z: cz + Math.sin(angle) * radius });
  }
  const cum = cumulativeOf(points);
  return { points, cumulative: cum, length: cum[cum.length - 1]!, minRadius: radius };
}

function normalizeAngle(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function circularArc(
  p0: PathPoint,
  p2: PathPoint,
  din: PathPoint,
  dout: PathPoint,
): EdgePath | null {
  // Perpendiculars to the two tangents: (dz, -dx).
  const n0 = { x: din.z, z: -din.x };
  const n2 = { x: dout.z, z: -dout.x };
  // p0 + a*n0 = p2 + b*n2  ->  a*n0 - b*n2 = p2 - p0.
  const wx = p2.x - p0.x;
  const wz = p2.z - p0.z;
  const det = n0.x * -n2.z - -n2.x * n0.z;
  if (Math.abs(det) < 1e-9) return null;
  const a = (wx * -n2.z - -n2.x * wz) / det;
  const b = (n0.x * wz - wx * n0.z) / det;
  const r0 = Math.abs(a);
  const r2 = Math.abs(b);
  if (r0 < 0.5 || r2 < 0.5) return null;
  // Only a true circle when both tangent distances agree.
  if (Math.abs(r0 - r2) > r0 * 0.02) return null;
  const cx = p0.x + a * n0.x;
  const cz = p0.z + a * n0.z;
  const radius = r0;
  const a0 = Math.atan2(p0.z - cz, p0.x - cx);
  const a2 = Math.atan2(p2.z - cz, p2.x - cx);
  const sweep = normalizeAngle(a2 - a0);
  const N = 12;
  const points: PathPoint[] = [];
  for (let i = 0; i <= N; i += 1) {
    const angle = a0 + (sweep * i) / N;
    points.push({ x: cx + Math.cos(angle) * radius, z: cz + Math.sin(angle) * radius });
  }
  const cum = cumulativeOf(points);
  return { points, cumulative: cum, length: cum[cum.length - 1]!, minRadius: radius };
}

function bezierPath(p0: PathPoint, c: PathPoint, p2: PathPoint): EdgePath {
  const N = 12;
  const points: PathPoint[] = [];
  for (let i = 0; i <= N; i += 1) {
    const t = i / N;
    const mt = 1 - t;
    points.push({
      x: mt * mt * p0.x + 2 * mt * t * c.x + t * t * p2.x,
      z: mt * mt * p0.z + 2 * mt * t * c.z + t * t * p2.z,
    });
  }
  let minRadius = Infinity;
  for (let i = 1; i < N; i += 1) {
    const r = circumRadius(points[i - 1]!, points[i]!, points[i + 1]!);
    if (r < minRadius) minRadius = r;
  }
  const cum = cumulativeOf(points);
  return { points, cumulative: cum, length: cum[cum.length - 1]!, minRadius };
}

function cumulativeOf(points: PathPoint[]): number[] {
  const cumulative = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumulative.push(
      cumulative[i - 1]! +
        Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z),
    );
  }
  return cumulative;
}

/** Radius of the circle through three points; Infinity when they are collinear. */
function circumRadius(a: PathPoint, b: PathPoint, c: PathPoint): number {
  const area2 = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
  if (area2 < 1e-9) return Infinity;
  const ab = Math.hypot(b.x - a.x, b.z - a.z);
  const bc = Math.hypot(c.x - b.x, c.z - b.z);
  const ca = Math.hypot(a.x - c.x, a.z - c.z);
  return (ab * bc * ca) / (2 * area2);
}

/** Point at `dist` metres along the path, clamped to its ends. */
export function pathAt(path: EdgePath, dist: number): PathPoint {
  const d = dist < 0 ? 0 : dist > path.length ? path.length : dist;
  const { points, cumulative } = path;
  let i = 1;
  while (i < points.length - 1 && cumulative[i]! < d) i += 1;
  const a = points[i - 1]!;
  const b = points[i]!;
  const segLen = cumulative[i]! - cumulative[i - 1]!;
  const t = segLen > 0 ? (d - cumulative[i - 1]!) / segLen : 0;
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

/**
 * Tangent heading at `dist`, from a short chord centred on it, so a sampled
 * curve turns smoothly instead of stepping at every sample.
 */
export function pathHeading(path: EdgePath, dist: number): number {
  const step = 0.4;
  const a = pathAt(path, dist - step);
  const b = pathAt(path, dist + step);
  if (Math.abs(b.x - a.x) < 1e-9 && Math.abs(b.z - a.z) < 1e-9) {
    const first = path.points[0]!;
    const last = path.points[path.points.length - 1]!;
    return Math.atan2(last.x - first.x, last.z - first.z);
  }
  return Math.atan2(b.x - a.x, b.z - a.z);
}

function normalize(x: number, z: number): PathPoint | null {
  const len = Math.hypot(x, z);
  return len < 1e-9 ? null : { x: x / len, z: z / len };
}
