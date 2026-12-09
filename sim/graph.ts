// Shared graph for pedestrian and road networks. No DOM, no Three.js: plain data
// in Node so the sim stays headless. Pathfinding (A*) arrives in Step 2.2.

export interface NodePosition {
  x: number;
  z: number;
}

/** Kind of link, so one graph type serves sidewalks, roads and paths. */
export type EdgeType =
  | 'sidewalk'
  | 'road'
  | 'crossing'
  | 'park_path'
  | 'farm_track';

export interface GraphNode {
  id: string;
  x: number;
  z: number;
}

export interface GraphEdge {
  from: string;
  to: string;
  cost: number;
  type: EdgeType;
}

/** A neighbour plus the edge that reaches it. */
export interface Neighbour {
  node: GraphNode;
  edge: GraphEdge;
}

export function edgeCost(a: NodePosition, b: NodePosition): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export class Graph {
  private readonly nodeMap = new Map<string, GraphNode>();
  // Undirected adjacency, kept in insertion order so iteration is stable.
  private readonly adjacency = new Map<string, Neighbour[]>();

  addNode(id: string, position: NodePosition): GraphNode {
    if (this.nodeMap.has(id)) throw new Error(`duplicate node: ${id}`);
    if (!Number.isFinite(position.x) || !Number.isFinite(position.z)) {
      throw new Error(`invalid position for node: ${id}`);
    }
    const node: GraphNode = { id, x: position.x, z: position.z };
    this.nodeMap.set(id, node);
    this.adjacency.set(id, []);
    return node;
  }

  hasNode(id: string): boolean {
    return this.nodeMap.has(id);
  }

  getNode(id: string): GraphNode {
    const node = this.nodeMap.get(id);
    if (!node) throw new Error(`unknown node: ${id}`);
    return node;
  }

  get nodeCount(): number {
    return this.nodeMap.size;
  }

  /** All nodes in insertion order. */
  nodes(): GraphNode[] {
    return [...this.nodeMap.values()];
  }

  /**
   * Add an undirected edge. Cost defaults to the straight-line distance, so
   * hand-built maps need no numbers; pass cost to model detours or speed.
   */
  addEdge(
    from: string,
    to: string,
    type: EdgeType,
    cost?: number,
  ): GraphEdge {
    const a = this.getNode(from);
    const b = this.getNode(to);
    if (from === to) throw new Error(`self edge: ${from}`);
    if (this.findEdge(from, to)) throw new Error(`duplicate edge: ${from}-${to}`);
    const resolved = cost ?? edgeCost(a, b);
    if (!Number.isFinite(resolved) || resolved <= 0) {
      throw new Error(`invalid edge cost: ${from}-${to}`);
    }
    const edge: GraphEdge = { from, to, cost: resolved, type };
    this.adjacency.get(from)!.push({ node: b, edge });
    this.adjacency.get(to)!.push({ node: a, edge });
    return edge;
  }

  findEdge(from: string, to: string): GraphEdge | undefined {
    return this.adjacency
      .get(from)
      ?.find((n) => n.node.id === to)?.edge;
  }

  neighbours(id: string): Neighbour[] {
    this.getNode(id); // throws on unknown id
    return [...this.adjacency.get(id)!];
  }

  /** Unique edges in insertion order, each counted once from its first end. */
  edges(): GraphEdge[] {
    const seen = new Set<string>();
    const out: GraphEdge[] = [];
    for (const list of this.adjacency.values()) {
      for (const { edge } of list) {
        const key = edge.from < edge.to
          ? `${edge.from}|${edge.to}`
          : `${edge.to}|${edge.from}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(edge);
      }
    }
    return out;
  }
}
