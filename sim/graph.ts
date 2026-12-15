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

/** Shortest distance from (px, pz) to the segment a–b on the ground plane. */
function distanceToSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - ax, pz - az);
  let t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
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

  /** Nearest node to a raw coordinate, or null on an empty graph. */
  nearest(x: number, z: number): GraphNode | null {
    let best: GraphNode | null = null;
    let bestDist = Infinity;
    for (const node of this.nodeMap.values()) {
      const d = Math.hypot(node.x - x, node.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = node;
      }
    }
    return best;
  }

  /**
   * Endpoints of the edge closest to a raw coordinate. A walking body is always
   * on an edge, so these are the only nodes it can rejoin without leaving the
   * network. Null when the graph has no edges.
   */
  nearestEdgeNodes(x: number, z: number): [GraphNode, GraphNode] | null {
    let best: [GraphNode, GraphNode] | null = null;
    let bestDist = Infinity;
    for (const edge of this.edges()) {
      const a = this.getNode(edge.from);
      const b = this.getNode(edge.to);
      const d = distanceToSegment(x, z, a.x, a.z, b.x, b.z);
      if (d < bestDist) {
        bestDist = d;
        best = [a, b];
      }
    }
    return best;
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

  /**
   * Drop an undirected edge (step F.2: a walk edge that crosses a solid). Both
   * directions go, and the nodes stay, so the map keeps its corners.
   */
  removeEdge(from: string, to: string): boolean {
    const a = this.adjacency.get(from);
    const b = this.adjacency.get(to);
    if (!a || !b) return false;
    const ai = a.findIndex((n) => n.node.id === to);
    const bi = b.findIndex((n) => n.node.id === from);
    if (ai === -1 || bi === -1) return false;
    a.splice(ai, 1);
    b.splice(bi, 1);
    return true;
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
