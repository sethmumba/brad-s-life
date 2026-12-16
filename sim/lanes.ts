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

export type LaneEdgeKind = 'lane' | 'turn' | 'uturn' | 'driveway';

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

/**
 * A parking spur: a short two-way drive off a lane to a building's parking bay.
 * The player car uses these; rule-based traffic never turns into one.
 */
export interface ParkingBay {
  id: string;
  /** Where the car stands when parked. */
  x: number;
  z: number;
  /** Heading it faces when parked (radians, atan2(dx, dz)). */
  heading: number;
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
    // Arms sit 8 m from the centre (F.5 rule 2): a 90° turn then has a chord of
    // 8.49 m, so its circular-arc radius is 6 m, the tightest the spec allows.
    arms: [
      { approach: [-8, 2], exit: [-8, -2], axis: 'main', speed: LANE_SPEED_MAIN },
      { approach: [8, -2], exit: [8, 2], axis: 'main', speed: LANE_SPEED_MAIN },
      { approach: [-2, -8], exit: [2, -8], axis: 'cross', speed: LANE_SPEED_CROSS },
      { approach: [2, 8], exit: [-2, 8], axis: 'cross', speed: LANE_SPEED_CROSS },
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
      { approach: [-2, -48], exit: [2, -48], axis: 'cross', speed: LANE_SPEED_CROSS },
      { approach: [2, -32], exit: [-2, -32], axis: 'cross', speed: LANE_SPEED_CROSS },
      { approach: [8, -42], exit: [8, -38], axis: 'side', speed: LANE_SPEED_SIDE },
    ],
  },
];

/** Lane runs between junctions and the map edges, as [from, to, speed]. The
 * map-edge ends sit 2 m inside the drawn road so a map-edge U-turn loop (radius
 * = half the 4 m lane separation) stays on tarmac and clear of the buildings. */
const LANES: ReadonlyArray<readonly [Point, Point, number]> = [
  // Main street, eastbound on the south lane and westbound on the north lane.
  [[-78, 2], [-8, 2], LANE_SPEED_MAIN],
  [[8, 2], [78, 2], LANE_SPEED_MAIN],
  // Westbound north lane, split where the office and home driveways join it
  // (step 5.4), so a car can turn into a bay at a real node.
  [[78, -2], [15, -2], LANE_SPEED_MAIN],
  [[15, -2], [8, -2], LANE_SPEED_MAIN],
  [[-8, -2], [-45, -2], LANE_SPEED_MAIN],
  [[-45, -2], [-78, -2], LANE_SPEED_MAIN],
  // Cross street: southbound on the west lane, northbound on the east lane.
  [[-2, -58], [-2, -48], LANE_SPEED_CROSS],
  [[-2, -32], [-2, -8], LANE_SPEED_CROSS],
  [[-2, 8], [-2, 58], LANE_SPEED_CROSS],
  [[2, 58], [2, 8], LANE_SPEED_CROSS],
  [[2, -8], [2, -32], LANE_SPEED_CROSS],
  [[2, -48], [2, -58], LANE_SPEED_CROSS],
  // Side street: eastbound south lane, westbound north lane.
  [[8, -38], [78, -38], LANE_SPEED_SIDE],
  [[78, -42], [8, -42], LANE_SPEED_SIDE],
];

/** Map-edge loops: the opposite lane ends at the same edge, so nothing dead-ends. */
const UTURNS: ReadonlyArray<readonly [Point, Point]> = [
  [[-78, -2], [-78, 2]],
  [[78, 2], [78, -2]],
  [[2, -58], [-2, -58]],
  [[-2, 58], [2, 58]],
  [[78, -38], [78, -42]],
];

/**
 * Parking spurs: a short driveway off a lane to a bay. Two-way (in and out), and
 * rule-based traffic never takes one, so a parked car never blocks the street.
 * Home bay sits off the westbound north lane in front of the house; office bay
 * off the south lane by the office door. Heading is the way the car faces when
 * parked.
 */
const PARKING_SPEED = 4;

interface ParkingSpec {
  id: string;
  /** Lane node the drive leaves and rejoins. */
  from: Point;
  bay: Point;
}

const PARKING: ParkingSpec[] = [
  // In front of home (house spans x -49..-41, door at x -45, z -11), north
  // sidewalk is z -5, so the car backs into a bay at z -7.5 just off the lane.
  { id: 'park_home', from: [-45, -2], bay: [-45, -7.5] },
  // In front of the office (spans x 10..20, door at x 15, z -11).
  { id: 'park_office', from: [15, -2], bay: [15, -7.5] },
];

export interface LaneNetwork {
  graph: LaneGraph;
  junctions: LaneJunction[];
  /** Player-car parking bays (step 5.4), keyed by id. */
  parking: ParkingBay[];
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

  const parking: ParkingBay[] = [];
  for (const spec of PARKING) {
    // Both directions: in from the lane and back out, at a crawl.
    graph.addEdge(spec.from, spec.bay, PARKING_SPEED, 'driveway');
    graph.addEdge(spec.bay, spec.from, PARKING_SPEED, 'driveway');
    parking.push({
      id: spec.id,
      x: spec.bay[0],
      z: spec.bay[1],
      // Facing away from the road, so the nose points at the house.
      heading: Math.atan2(0, spec.bay[1] - spec.from[1]),
    });
  }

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

  return { graph, junctions, parking };
}
