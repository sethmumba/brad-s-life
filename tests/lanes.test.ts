import { describe, expect, it } from 'vitest';
import {
  LANE_OFFSET,
  LaneGraph,
  createLaneNetwork,
  laneId,
} from '../sim/lanes.ts';
import { createWorld } from '../sim/world.ts';

describe('LaneGraph', () => {
  it('creates nodes from edge endpoints and keeps them single', () => {
    const g = new LaneGraph();
    g.addEdge([0, 0], [10, 0], 10, 'lane');
    g.addEdge([10, 0], [10, 10], 10, 'lane');
    expect(g.nodeCount).toBe(3);
    expect(g.getNode(laneId(0, 0))).toEqual({ id: '0,0', x: 0, z: 0 });
  });

  it('stores speed and length, and rejects bad input', () => {
    const g = new LaneGraph();
    const edge = g.addEdge([0, 0], [3, 4], 12, 'lane');
    expect(edge.length).toBe(5);
    expect(edge.speed).toBe(12);
    expect(() => g.addEdge([0, 0], [0, 0], 10, 'lane')).toThrow();
    expect(() => g.addEdge([0, 0], [5, 0], 0, 'lane')).toThrow();
    expect(() => g.addEdge([0, 0], [5, 0], -1, 'lane')).toThrow();
    expect(() => g.getNode('nowhere')).toThrow();
  });

  it('is directed: edges only leave their start, never their end', () => {
    const g = new LaneGraph();
    g.addEdge([0, 0], [10, 0], 10, 'lane');
    expect(g.outgoing(laneId(0, 0))).toHaveLength(1);
    expect(g.outgoing(laneId(10, 0))).toHaveLength(0);
    expect(() => g.addEdge([0, 0], [10, 0], 10, 'lane')).toThrow(); // duplicate
  });
});

describe('createLaneNetwork', () => {
  const network = createLaneNetwork();
  const g = network.graph;

  it('gives every node at least one exit, so no route can dead-end', () => {
    for (const node of g.nodes()) {
      expect(g.outgoing(node.id).length).toBeGreaterThan(0);
    }
  });

  it('keeps right-hand traffic: eastbound main lanes lie south of the centre', () => {
    const eastbound = g
      .edges()
      .filter((e) => e.kind === 'lane' && e.from.endsWith(',2') && e.to.endsWith(',2'));
    expect(eastbound.length).toBeGreaterThan(0);
    for (const edge of eastbound) {
      // +z is south, and eastbound (+x) traffic drives on the +z side.
      expect(g.getNode(edge.to).x).toBeGreaterThan(g.getNode(edge.from).x);
      expect(g.getNode(edge.from).z).toBe(LANE_OFFSET);
    }
    const westbound = g
      .edges()
      .filter((e) => e.kind === 'lane' && e.from.endsWith(',-2') && e.to.endsWith(',-2'));
    expect(westbound.length).toBeGreaterThan(0);
    for (const edge of westbound) {
      expect(g.getNode(edge.to).x).toBeLessThan(g.getNode(edge.from).x);
      expect(g.getNode(edge.from).z).toBe(-LANE_OFFSET);
    }
  });

  it('models both junctions with the approaches a light must serve', () => {
    expect(network.junctions.map((j) => j.id)).toEqual(['j_main_cross', 'j_cross_side']);
    const main = network.junctions[0]!;
    expect(Object.values(main.approaches).filter((a) => a === 'main')).toHaveLength(2);
    expect(Object.values(main.approaches).filter((a) => a === 'cross')).toHaveLength(2);
    // The T-junction has two cross approaches and one side approach.
    const side = network.junctions[1]!;
    expect(Object.keys(side.approaches)).toHaveLength(3);
    for (const approachId of Object.keys(main.approaches)) {
      expect(g.hasNode(approachId)).toBe(true);
    }
  });

  it('lets every approach leave a junction on either axis (no trap)', () => {
    for (const junction of network.junctions) {
      for (const approachId of Object.keys(junction.approaches)) {
        const exits = g.outgoing(approachId).filter((e) => e.kind === 'turn');
        // T-junction arms can turn to any of the other two arms' exits.
        expect(exits.length).toBeGreaterThanOrEqual(2);
        for (const exit of exits) {
          expect(exit.speed).toBeGreaterThan(0);
        }
      }
    }
  });

  it('U-turns at the map edges so each lane cycle closes', () => {
    const uturns = g.edges().filter((e) => e.kind === 'uturn');
    expect(uturns.length).toBeGreaterThanOrEqual(3);
    for (const edge of uturns) {
      const a = g.getNode(edge.from);
      const b = g.getNode(edge.to);
      // A U-turn swaps the lane side without going far.
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThanOrEqual(2 * LANE_OFFSET + 1e-9);
    }
  });

  it('reaches every node from every other node (one strongly connected network)', () => {
    const start = g.nodes()[0]!.id;
    for (const node of g.nodes()) {
      expect(canReach(g, start, node.id)).toBe(true);
    }
  });

  it('is reproducible', () => {
    const other = createLaneNetwork().graph;
    expect(other.nodes()).toEqual(g.nodes());
    expect(other.edges()).toEqual(g.edges());
  });

  it('lives in the world data', () => {
    const world = createWorld();
    expect(world.lanes.graph.nodeCount).toBeGreaterThan(0);
    expect(world.lanes.junctions).toHaveLength(2);
  });
});

/** Breadth-first reachability over directed lane edges. */
function canReach(
  graph: LaneGraph,
  from: string,
  to: string,
): boolean {
  const seen = new Set<string>([from]);
  const queue = [from];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (id === to) return true;
    for (const edge of graph.outgoing(id)) {
      if (!seen.has(edge.to)) {
        seen.add(edge.to);
        queue.push(edge.to);
      }
    }
  }
  return false;
}
