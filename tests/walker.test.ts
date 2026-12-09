import { describe, expect, it } from 'vitest';
import { GAME_SECONDS_PER_TICK } from '../sim/clock.ts';
import { Graph } from '../sim/graph.ts';
import { findPath } from '../sim/pathfinding.ts';
import type { Path } from '../sim/pathfinding.ts';
import { Walker, WALK_SPEED_M_PER_REAL_SECOND } from '../sim/walker.ts';

// Distance covered in one tick at 1x, from the walker's own constants.
const PER_TICK = (WALK_SPEED_M_PER_REAL_SECOND * GAME_SECONDS_PER_TICK) / 60;

// a --- b
//       |
//       c
function lPath(): Path {
  const graph = new Graph();
  graph.addNode('a', { x: 0, z: 0 });
  graph.addNode('b', { x: 10, z: 0 });
  graph.addNode('c', { x: 10, z: 10 });
  graph.addEdge('a', 'b', 'sidewalk');
  graph.addEdge('b', 'c', 'sidewalk');
  const path = findPath(graph, 'a', 'c');
  if (!path) throw new Error('test path missing');
  return path;
}

describe('Walker', () => {
  it('starts at the first node facing the first leg', () => {
    const walker = new Walker(lPath());
    expect(walker.snapshot.x).toBe(0);
    expect(walker.snapshot.z).toBe(0);
    expect(walker.moving).toBe(true);
    expect(walker.snapshot.heading).toBeCloseTo(Math.PI / 2);
  });

  it('moves at walking speed per tick', () => {
    const walker = new Walker(lPath());
    walker.tick(1);
    expect(walker.snapshot.x).toBeCloseTo(PER_TICK, 9);
    expect(walker.snapshot.z).toBe(0);
    walker.tick(1);
    expect(walker.snapshot.x).toBeCloseTo(PER_TICK * 2, 9);
  });

  it('scales distance with the clock speed', () => {
    const walker = new Walker(lPath());
    walker.tick(2);
    expect(walker.snapshot.x).toBeCloseTo(PER_TICK * 2, 9);
  });

  it('does not move while paused', () => {
    const walker = new Walker(lPath());
    walker.tick(0);
    expect(walker.snapshot.x).toBe(0);
    expect(walker.moving).toBe(true);
  });

  it('turns the corner and stops at the last node', () => {
    const walker = new Walker(lPath());
    for (let i = 0; i < 1000 && walker.moving; i += 1) walker.tick(1);
    expect(walker.moving).toBe(false);
    expect(walker.snapshot.x).toBeCloseTo(10);
    expect(walker.snapshot.z).toBeCloseTo(10);
    // Final leg heads +Z, so heading is 0.
    expect(walker.snapshot.heading).toBeCloseTo(0);
  });

  it('passes through the middle node without drifting off the path', () => {
    const walker = new Walker(lPath());
    for (let i = 0; i < 1000 && walker.moving; i += 1) {
      walker.tick(1);
      // Either on the first leg (z = 0) or the second leg (x = 10).
      expect(walker.snapshot.x === 10 || walker.snapshot.z === 0).toBe(true);
    }
  });

  it('is deterministic: two walkers follow identical steps', () => {
    const a = new Walker(lPath());
    const b = new Walker(lPath());
    for (let i = 0; i < 30; i += 1) {
      a.tick(1);
      b.tick(1);
      expect(a.snapshot).toEqual(b.snapshot);
    }
  });

  it('stays put on a single-node path', () => {
    const graph = new Graph();
    graph.addNode('a', { x: 3, z: 4 });
    const walker = new Walker(findPath(graph, 'a', 'a')!);
    walker.tick(1);
    expect(walker.moving).toBe(false);
    expect(walker.snapshot).toMatchObject({ x: 3, z: 4 });
  });
});
