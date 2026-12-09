import { describe, expect, it } from 'vitest';
import { Graph, edgeCost } from '../sim/graph.ts';

function square(): Graph {
  const g = new Graph();
  g.addNode('a', { x: 0, z: 0 });
  g.addNode('b', { x: 10, z: 0 });
  g.addNode('c', { x: 10, z: 10 });
  g.addNode('d', { x: 0, z: 10 });
  g.addEdge('a', 'b', 'sidewalk');
  g.addEdge('b', 'c', 'sidewalk');
  g.addEdge('c', 'd', 'road');
  g.addEdge('d', 'a', 'road');
  return g;
}

describe('Graph', () => {
  it('adds nodes and reads them back', () => {
    const g = new Graph();
    const node = g.addNode('a', { x: 1, z: 2 });
    expect(node).toEqual({ id: 'a', x: 1, z: 2 });
    expect(g.nodeCount).toBe(1);
    expect(g.hasNode('a')).toBe(true);
    expect(g.getNode('a')).toEqual({ id: 'a', x: 1, z: 2 });
  });

  it('rejects duplicate and invalid nodes', () => {
    const g = new Graph();
    g.addNode('a', { x: 0, z: 0 });
    expect(() => g.addNode('a', { x: 1, z: 1 })).toThrow(/duplicate node/);
    expect(() => g.addNode('b', { x: Number.NaN, z: 0 })).toThrow(
      /invalid position/,
    );
  });

  it('adds an undirected edge with distance cost and type', () => {
    const g = square();
    const edge = g.findEdge('a', 'b');
    expect(edge).toEqual({ from: 'a', to: 'b', cost: 10, type: 'sidewalk' });
    // Reachable from both ends.
    expect(g.findEdge('b', 'a')).toEqual(edge);
  });

  it('uses an explicit cost when given', () => {
    const g = new Graph();
    g.addNode('a', { x: 0, z: 0 });
    g.addNode('b', { x: 10, z: 0 });
    const edge = g.addEdge('a', 'b', 'road', 42);
    expect(edge.cost).toBe(42);
  });

  it('rejects bad edges', () => {
    const g = square();
    expect(() => g.addEdge('a', 'a', 'road')).toThrow(/self edge/);
    expect(() => g.addEdge('a', 'b', 'road')).toThrow(/duplicate edge/);
    expect(() => g.addEdge('a', 'e', 'road', 1)).toThrow(/unknown node/);
    expect(() => g.addEdge('a', 'e', 'road')).toThrow(/unknown node/);
  });

  it('rejects an invalid edge cost', () => {
    const g = new Graph();
    g.addNode('a', { x: 0, z: 0 });
    g.addNode('b', { x: 10, z: 0 });
    expect(() => g.addEdge('a', 'b', 'road', 0)).toThrow(/invalid edge cost/);
    expect(() => g.addEdge('a', 'b', 'road', Number.NaN)).toThrow(
      /invalid edge cost/,
    );
    expect(g.neighbours('a')).toHaveLength(0);
  });

  it('returns neighbours on both ends', () => {
    const g = square();
    const fromA = g.neighbours('a').map((n) => n.node.id).sort();
    expect(fromA).toEqual(['b', 'd']);
    const fromC = g.neighbours('c').map((n) => n.node.id).sort();
    expect(fromC).toEqual(['b', 'd']);
    // The neighbour carries the edge that reaches it.
    const viaB = g.neighbours('a').find((n) => n.node.id === 'b');
    expect(viaB?.edge.type).toBe('sidewalk');
  });

  it('throws on neighbours of an unknown node', () => {
    expect(() => square().neighbours('zzz')).toThrow(/unknown node/);
  });

  it('never exposes internal arrays for mutation', () => {
    const g = square();
    g.neighbours('a').push({ node: g.getNode('c'), edge: g.findEdge('d', 'c')! });
    expect(g.neighbours('a')).toHaveLength(2);
  });

  it('finds the nearest node to a raw coordinate', () => {
    const g = square();
    expect(g.nearest(9, 1)?.id).toBe('b');
    expect(g.nearest(-1, 1)?.id).toBe('a');
    // Exact tie resolves to the first inserted node, deterministically.
    expect(g.nearest(5, 5)).not.toBeNull();
  });

  it('returns null for the nearest node of an empty graph', () => {
    expect(new Graph().nearest(0, 0)).toBeNull();
  });

  it('returns the endpoints of the nearest edge', () => {
    const g = square();
    // (9, 1) is closest to the a–b edge (z = 0).
    const edge = g.nearestEdgeNodes(9, 1);
    expect(edge?.map((n) => n.id).sort()).toEqual(['a', 'b']);
    expect(new Graph().nearestEdgeNodes(0, 0)).toBeNull();
  });
});

describe('edgeCost', () => {
  it('is the straight-line distance', () => {
    expect(edgeCost({ x: 0, z: 0 }, { x: 3, z: 4 })).toBe(5);
  });
});
