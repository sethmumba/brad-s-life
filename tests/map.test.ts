import { describe, expect, it } from 'vitest';
import { createTestMap, nodeId } from '../sim/map.ts';
import { findPath } from '../sim/pathfinding.ts';

describe('createTestMap', () => {
  const map = createTestMap();

  it('builds the three roads', () => {
    expect(map.roads).toHaveLength(3);
    // Main street is wide, cross street is tall, side street is wide.
    expect(map.roads[0]!.w).toBeGreaterThan(map.roads[0]!.h);
    expect(map.roads[1]!.h).toBeGreaterThan(map.roads[1]!.w);
    expect(map.roads[2]!.w).toBeGreaterThan(map.roads[2]!.h);
  });

  it('has the two intersections', () => {
    expect(map.intersections).toEqual([
      { x: 0, z: 0 },
      { x: 0, z: -40 },
    ]);
  });

  it('creates a graph with sidewalk, crossing and farm-track edges', () => {
    const types = new Set(map.graph.edges().map((e) => e.type));
    expect(types).toEqual(new Set(['sidewalk', 'crossing', 'farm_track']));
    expect(map.graph.nodeCount).toBeGreaterThan(10);
  });

  it('joins sidewalk runs at shared corners (no floating nodes)', () => {
    // Every node has at least one neighbour; otherwise the polylines failed to
    // share their corner coordinates.
    for (const node of map.graph.nodes()) {
      expect(map.graph.neighbours(node.id).length).toBeGreaterThan(0);
    }
  });

  it('is reproducible: two builds give identical graphs', () => {
    const a = createTestMap().graph;
    const b = createTestMap().graph;
    expect(a.nodes()).toEqual(b.nodes());
    expect(a.edges()).toEqual(b.edges());
  });

  it('lets a pedestrian walk a long route across the map', () => {
    const g = map.graph;
    const from = nodeId(-80, -5);
    const to = nodeId(80, -35);
    const path = findPath(g, from, to);
    expect(path).not.toBeNull();
    // Straight-line lower bound is the Euclidean distance; cost must beat it.
    expect(path!.cost).toBeGreaterThan(160);
    expect(path!.nodes[0]!.id).toBe(from);
    expect(path!.nodes.at(-1)!.id).toBe(to);
  });

  it('crossing edges are short spans across a road (2 m gap is not used here)', () => {
    const crossings = map.graph.edges().filter((e) => e.type === 'crossing');
    expect(crossings.length).toBeGreaterThan(0);
    for (const e of crossings) {
      // A crossing spans one road width, so it is longer than a sidewalk step.
      expect(e.cost).toBeGreaterThanOrEqual(8);
    }
  });
});
