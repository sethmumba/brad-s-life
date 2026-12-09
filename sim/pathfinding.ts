// A* pathfinding over the shared Graph. No DOM, no Three.js: runs headless.
//
// Costs are non-negative and the heuristic is Euclidean, so a node can be
// improved after it was queued. We never close nodes: a better g re-queues it.
// Ties break by insertion order, never by Math.random, so a given graph and
// query always yield the same path.

import type { Graph, GraphEdge, GraphNode } from './graph.ts';

export interface PathStep {
  node: GraphNode;
  /** The edge used to reach this node. Undefined on the first step. */
  edge?: GraphEdge;
}

export interface Path {
  nodes: GraphNode[];
  steps: PathStep[];
  cost: number;
}

interface Predecessor {
  from: string;
  edge: GraphEdge;
}

/** A* from `from` to `to`. Returns null when the target is unreachable. */
export function findPath(graph: Graph, from: string, to: string): Path | null {
  const start = graph.getNode(from);
  const goal = graph.getNode(to);

  const gScore = new Map<string, number>([[start.id, 0]]);
  const cameFrom = new Map<string, Predecessor>();

  const open = new MinHeap<{ id: string; f: number }>((a, b) => a.f - b.f);
  open.push({ id: start.id, f: heuristic(start, goal) });

  while (open.size > 0) {
    const current = open.pop();
    const g = gScore.get(current.id);
    if (g === undefined) continue;
    const node = graph.getNode(current.id);
    // A stale queue entry (a cheaper route was found after it was pushed).
    if (current.f > g + heuristic(node, goal) + 1e-9) continue;
    if (node.id === goal.id) return buildPath(graph, start, goal, cameFrom, g);

    for (const { node: next, edge } of graph.neighbours(current.id)) {
      const tentative = g + edge.cost;
      const known = gScore.get(next.id);
      if (known !== undefined && tentative >= known) continue;
      gScore.set(next.id, tentative);
      cameFrom.set(next.id, { from: current.id, edge });
      open.push({ id: next.id, f: tentative + heuristic(next, goal) });
    }
  }
  return null;
}

function heuristic(a: GraphNode, b: GraphNode): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function buildPath(
  graph: Graph,
  start: GraphNode,
  goal: GraphNode,
  cameFrom: Map<string, Predecessor>,
  cost: number,
): Path {
  const steps: PathStep[] = [];
  let cursor = goal.id;
  while (cursor !== start.id) {
    const step = cameFrom.get(cursor)!;
    steps.push({ node: graph.getNode(cursor), edge: step.edge });
    cursor = step.from;
  }
  steps.push({ node: start });
  steps.reverse();
  return { nodes: steps.map((s) => s.node), steps, cost };
}

/** Small binary min-heap: A* only needs push and pop. */
export class MinHeap<T> {
  private readonly items: T[] = [];
  private readonly less: (a: T, b: T) => number;

  constructor(less: (a: T, b: T) => number) {
    this.less = less;
  }

  get size(): number {
    return this.items.length;
  }

  push(item: T): void {
    const items = this.items;
    items.push(item);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.less(items[i]!, items[parent]!) >= 0) break;
      [items[i], items[parent]] = [items[parent]!, items[i]!];
      i = parent;
    }
  }

  pop(): T {
    const items = this.items;
    const top = items[0]!;
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        if (left < items.length && this.less(items[left]!, items[smallest]!) < 0) {
          smallest = left;
        }
        if (
          right < items.length &&
          this.less(items[right]!, items[smallest]!) < 0
        ) {
          smallest = right;
        }
        if (smallest === i) break;
        [items[i], items[smallest]] = [items[smallest]!, items[i]!];
        i = smallest;
      }
    }
    return top;
  }
}
