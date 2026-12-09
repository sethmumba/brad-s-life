import { describe, expect, it } from 'vitest';
import { Graph } from '../sim/graph.ts';
import { MinHeap, findPath } from '../sim/pathfinding.ts';

/** Straight line a-b-c, plus a longer shortcut d-b. */
function chain(): Graph {
  const g = new Graph();
  g.addNode('a', { x: 0, z: 0 });
  g.addNode('b', { x: 10, z: 0 });
  g.addNode('c', { x: 20, z: 0 });
  g.addEdge('a', 'b', 'sidewalk');
  g.addEdge('b', 'c', 'sidewalk');
  return g;
}

/** Square with equal sides; two distinct shortest routes from a to c. */
function square(): Graph {
  const g = new Graph();
  g.addNode('a', { x: 0, z: 0 });
  g.addNode('b', { x: 10, z: 0 });
  g.addNode('c', { x: 10, z: 10 });
  g.addNode('d', { x: 0, z: 10 });
  g.addEdge('a', 'b', 'sidewalk');
  g.addEdge('b', 'c', 'sidewalk');
  g.addEdge('a', 'd', 'road');
  g.addEdge('d', 'c', 'road');
  return g;
}

describe('findPath', () => {
  it('finds a trivial single-node path', () => {
    const path = findPath(chain(), 'a', 'a');
    expect(path?.nodes.map((n) => n.id)).toEqual(['a']);
    expect(path?.cost).toBe(0);
  });

  it('walks a straight chain in order', () => {
    const path = findPath(chain(), 'a', 'c');
    expect(path?.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(path?.cost).toBe(20);
    expect(path?.steps.map((s) => s.edge?.type)).toEqual([
      undefined,
      'sidewalk',
      'sidewalk',
    ]);
  });

  it('is undirected: works backwards too', () => {
    const path = findPath(chain(), 'c', 'a');
    expect(path?.nodes.map((n) => n.id)).toEqual(['c', 'b', 'a']);
    expect(path?.cost).toBe(20);
  });

  it('picks a shortest route around a square', () => {
    const path = findPath(square(), 'a', 'c');
    expect(path?.cost).toBe(20);
    expect(path?.nodes.length).toBe(3);
    expect(path?.nodes[0]!.id).toBe('a');
    expect(path?.nodes[2]!.id).toBe('c');
  });

  it('prefers a cheaper detour over a costly direct edge', () => {
    const g = new Graph();
    g.addNode('a', { x: 0, z: 0 });
    g.addNode('b', { x: 10, z: 0 });
    g.addNode('m', { x: 0, z: 10 });
    g.addEdge('a', 'b', 'road', 100); // direct but expensive
    g.addEdge('a', 'm', 'road', 1);
    g.addEdge('m', 'b', 'road', 1);
    const path = findPath(g, 'a', 'b');
    expect(path?.nodes.map((n) => n.id)).toEqual(['a', 'm', 'b']);
    expect(path?.cost).toBe(2);
  });

  it('returns null for an unreachable target', () => {
    const g = chain();
    g.addNode('island', { x: 100, z: 100 });
    expect(findPath(g, 'a', 'island')).toBeNull();
  });

  it('returns null on a disconnected component', () => {
    const g = new Graph();
    g.addNode('a', { x: 0, z: 0 });
    g.addNode('x', { x: 5, z: 5 });
    g.addNode('y', { x: 6, z: 5 });
    g.addEdge('x', 'y', 'road');
    expect(findPath(g, 'a', 'y')).toBeNull();
  });

  it('throws on an unknown node id', () => {
    expect(() => findPath(chain(), 'a', 'zzz')).toThrow(/unknown node/);
    expect(() => findPath(chain(), 'zzz', 'a')).toThrow(/unknown node/);
  });

  it('is deterministic across repeated runs', () => {
    const first = findPath(square(), 'a', 'c');
    for (let i = 0; i < 5; i++) {
      expect(findPath(square(), 'a', 'c')).toEqual(first);
    }
  });

  it('finds the optimal cost on a grid', () => {
    // 4x4 grid, unit spacing: Manhattan distance is the cost.
    const g = new Graph();
    const size = 4;
    for (let x = 0; x < size; x++) {
      for (let z = 0; z < size; z++) {
        g.addNode(`${x},${z}`, { x, z });
      }
    }
    for (let x = 0; x < size; x++) {
      for (let z = 0; z < size; z++) {
        if (x + 1 < size) g.addEdge(`${x},${z}`, `${x + 1},${z}`, 'sidewalk');
        if (z + 1 < size) g.addEdge(`${x},${z}`, `${x},${z + 1}`, 'sidewalk');
      }
    }
    const path = findPath(g, '0,0', '3,3');
    expect(path?.cost).toBe(6);
    expect(path?.nodes.length).toBe(7);
  });
});

describe('MinHeap', () => {
  it('pops in ascending order', () => {
    const heap = new MinHeap<number>((a, b) => a - b);
    for (const v of [5, 1, 4, 2, 3, 0]) heap.push(v);
    const out: number[] = [];
    while (heap.size > 0) out.push(heap.pop());
    expect(out).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
