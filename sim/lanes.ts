// Directional lane graph for cars (instruction.md step 5.1). Separate from the
// pedestrian graph: right-hand traffic, so every lane lies to the right of its
// own direction of travel, and each edge carries a speed limit.
//
// Junctions are modelled as explicit `turn` edges between an approach lane and
// an exit lane, so a car inside a junction has already committed. The map edges
// U-turn instead of dead-ending, which gives every node an exit and makes the
// whole network one directed cycle. Data only: no Three.js, no DOM.

export const LANE_SPEED_MAIN = 13; // metres per real second at 1x
export const LANE_SPEED_CROSS = 12;
export const LANE_SPEED_SIDE = 8;
export const LANE_SPEED_TURN = 6;
export const LANE_SPEED_UTURN = 4;

/** Lane offset from a road's centre line: half of half a road width. */
export const LANE_OFFSET = 2;

export type LaneEdgeKind = 'lane' | 'turn' | 'uturn';

/** Which road an approach belongs to, so a traffic light can take turns. */
export type JunctionAxis = 'main' | 'cross' | 'side';

export interface LaneNode {
  id: string;
  x: number;
  z: number;
}

export interface LaneEdge {
  from: string;
  to: string;
  /** Speed limit in metres per real second at 1x, like the walker's pace. */
  speed: number;
  length: number;
  kind: LaneEdgeKind;
}

export interface LaneJunction {
  id: string;
  /** Approach lane node id -> the road (axis) that approach belongs to. */
  approaches: Record<string, JunctionAxis>;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** The two axes that take turns at the light, in order. */
  order: readonly [JunctionAxis, JunctionAxis];
}

/** Stable node id from a coordinate, matching the pedestrian map's style. */
export function laneId(x: number, z: number): string {
  return `${x},${z}`;
}

export class LaneGraph {
  private readonly nodeMap = new Map<string, LaneNode>();
  private readonly outgoingEdges = new Map<string, LaneEdge[]>();
  private readonly edgeList: LaneEdge[] = [];

  /**
   * Add a directed edge. Its endpoint nodes are created from their positions,
   * so the lane tables stay terse and two tables can never disagree about a
   * node's position.
   */
  addEdge(
    from: readonly [number, number],
    to: readonly [number, number],
    speed: number,
    kind: LaneEdgeKind,
  ): LaneEdge {
    if (!Number.isFinite(speed) || speed <= 0) {
      throw new Error(`invalid lane speed: ${speed}`);
    }
    const a = this.ensureNode(from[0], from[1]);
    const b = this.ensureNode(to[0], to[1]);
    if (a.id === b.id) throw new Error(`lane edge loops on itself: ${a.id}`);
    if (this.outgoingEdges.get(a.id)!.some((e) => e.to === b.id)) {
      throw new Error(`duplicate lane edge: ${a.id} -> ${b.id}`);
    }
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const edge: LaneEdge = { from: a.id, to: b.id, speed, length, kind };
    this.outgoingEdges.get(a.id)!.push(edge);
    this.edgeList.push(edge);
    return edge;
  }

  hasNode(id: string): boolean {
    return this.nodeMap.has(id);
  }

  getNode(id: string): LaneNode {
    const node = this.nodeMap.get(id);
    if (!node) throw new Error(`unknown lane node: ${id}`);
    return node;
  }

  get nodeCount(): number {
    return this.nodeMap.size;
  }

  nodes(): LaneNode[] {
    return [...this.nodeMap.values()];
  }

  edges(): LaneEdge[] {
    return [...this.edgeList];
  }

  /** Lanes leaving this node, insertion order (the tables' order). */
  outgoing(id: string): LaneEdge[] {
    this.getNode(id);
    return [...this.outgoingEdges.get(id)!];
  }

  private ensureNode(x: number, z: number): LaneNode {
    const id = laneId(x, z);
    const existing = this.nodeMap.get(id);
    if (existing) return existing;
    const node: LaneNode = { id, x, z };
    this.nodeMap.set(id, node);
    this.outgoingEdges.set(id, []);
    return node;
  }
}

// ---------------------------------------------------------------------------
// The town's lane network, laid out from the same roads as the test map
// (sim/map.ts): main street on z = 0, cross street on x = 0, side street on
// z = -40 (x -4..80, a T-junction into the cross street). Lane offset 2 m,
// junction stop lines 6 m from the junction centre.

type Point = readonly [number, number];

interface Arm {
  /** Where traffic waits at the junction. */
  approach: Point;
  /** Where traffic leaves the junction on that road. */
  exit: Point;
  axis: JunctionAxis;
  speed: number;
}

interface JunctionSpec {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  arms: Arm[];
  order: readonly [JunctionAxis, JunctionAxis];
}

const J_BOX = 4;

const JUNCTIONS: JunctionSpec[] = [
  {
    id: 'j_main_cross',
    minX: -J_BOX,
    maxX: J_BOX,
    minZ: -J_BOX,
    maxZ: J_BOX,
    order: ['main', 'cross'],
    arms: [
      { approach: [-6, 2], exit: [-6, -2], axis: 'main', speed: LANE_SPEED_MAIN },
      { approach: [6, -2], exit: [6, 2], axis: 'main', speed: LANE_SPEED_MAIN },
      { approach: [-2, -6], exit: [2, -6], axis: 'cross', speed: LANE_SPEED_CROSS },
      { approach: [2, 6], exit: [-2, 6], axis: 'cross', speed: LANE_SPEED_CROSS },
    ],
  },
  {
    id: 'j_cross_side',
    minX: -J_BOX,
    maxX: J_BOX,
    minZ: -44,
    maxZ: -36,
    order: ['cross', 'side'],
    arms: [
      { approach: [-2, -46], exit: [2, -46], axis: 'cross', speed: LANE_SPEED_CROSS },
      { approach: [2, -34], exit: [-2, -34], axis: 'cross', speed: LANE_SPEED_CROSS },
      { approach: [6, -42], exit: [6, -38], axis: 'side', speed: LANE_SPEED_SIDE },
    ],
  },
];

/** Lane runs between junctions and the map edges, as [from, to, speed]. */
const LANES: ReadonlyArray<readonly [Point, Point, number]> = [
  // Main street, eastbound on the south lane and westbound on the north lane.
  [[-80, 2], [-6, 2], LANE_SPEED_MAIN],
  [[6, 2], [80, 2], LANE_SPEED_MAIN],
  [[80, -2], [6, -2], LANE_SPEED_MAIN],
  [[-6, -2], [-80, -2], LANE_SPEED_MAIN],
  // Cross street: southbound on the west lane, northbound on the east lane.
  [[-2, -60], [-2, -46], LANE_SPEED_CROSS],
  [[-2, -34], [-2, -6], LANE_SPEED_CROSS],
  [[-2, 6], [-2, 60], LANE_SPEED_CROSS],
  [[2, 60], [2, 6], LANE_SPEED_CROSS],
  [[2, -6], [2, -34], LANE_SPEED_CROSS],
  [[2, -46], [2, -60], LANE_SPEED_CROSS],
  // Side street: eastbound south lane, westbound north lane.
  [[6, -38], [80, -38], LANE_SPEED_SIDE],
  [[80, -42], [6, -42], LANE_SPEED_SIDE],
];

/** Map-edge loops: the opposite lane ends at the same edge, so nothing dead-ends. */
const UTURNS: ReadonlyArray<readonly [Point, Point]> = [
  [[-80, -2], [-80, 2]],
  [[80, 2], [80, -2]],
  [[2, -60], [-2, -60]],
  [[-2, 60], [2, 60]],
  [[80, -38], [80, -42]],
];

export interface LaneNetwork {
  graph: LaneGraph;
  junctions: LaneJunction[];
}

export function createLaneNetwork(): LaneNetwork {
  const graph = new LaneGraph();

  for (const spec of JUNCTIONS) {
    // Every approach may leave on any other arm's lane: straight, left or right.
    for (const arm of spec.arms) {
      for (const other of spec.arms) {
        if (other === arm) continue; // no U-turn inside a junction
        graph.addEdge(arm.approach, other.exit, LANE_SPEED_TURN, 'turn');
      }
    }
  }
  for (const [from, to, speed] of LANES) graph.addEdge(from, to, speed, 'lane');
  for (const [from, to] of UTURNS) graph.addEdge(from, to, LANE_SPEED_UTURN, 'uturn');

  const junctions = JUNCTIONS.map((spec) => ({
    id: spec.id,
    approaches: Object.fromEntries(
      spec.arms.map((arm) => [laneId(arm.approach[0], arm.approach[1]), arm.axis]),
    ),
    minX: spec.minX,
    maxX: spec.maxX,
    minZ: spec.minZ,
    maxZ: spec.maxZ,
    order: spec.order,
  }));

  return { graph, junctions };
}
