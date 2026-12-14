// Click-to-inspect: the card's text and the picking maths (instruction.md step
// 11.4). Pure and headless, so both are tested in Node without a browser.
import { describe, expect, it } from 'vitest';
import { inspectText } from '../client/src/inspector.ts';
import type { InspectTarget } from '../client/src/inspector.ts';
import {
  miniScale,
  miniToWorld,
  nearestScreen,
  rayFootprintEnter,
  worldToMini,
} from '../client/src/pick.ts';
import type { ScreenCandidate, WorldBounds } from '../client/src/pick.ts';
import type { SimState } from '../sim/state.ts';
import type { WorldIndex } from '../client/src/world-index.ts';

const index: WorldIndex = {
  buildings: [
    {
      id: 'home_alex',
      name: "Alex's house",
      kind: 'home',
      rect: { minX: -49, maxX: -41, minZ: -19, maxZ: -11 },
      height: 3.2,
    },
  ],
  buildingAt: () => null,
  placeNameFor: () => undefined,
};

/** A minimal state: only the fields the card reads. */
function state(overrides: Partial<SimState> = {}): SimState {
  return {
    tick: 0,
    totalSeconds: 0,
    hour: 9,
    minute: 0,
    second: 0,
    weekday: 0,
    season: 'spring',
    speed: 1,
    character: { x: 0, y: 0, z: 0, heading: 0, moving: false },
    action: null,
    ...overrides,
  } as SimState;
}

describe('click-to-inspect text', () => {
  it('names Alex and what he is doing', () => {
    const text = inspectText({ kind: 'alex' }, state({ action: { kind: 'eat' } }), index, () => undefined);
    expect(text?.heading).toBe('Alex Morgan');
    expect(text?.lines[0]).toBe('Alex · eating');
  });

  it('names a named person with their job', () => {
    const target: InspectTarget = { kind: 'npc', id: 'npc_boss' };
    const text = inspectText(
      target,
      state({ npcs: [{ id: 'npc_boss', name: 'Grace Whitfield', x: 1, z: 2, heading: 0, moving: true }] }),
      index,
      () => ({ name: 'Grace Whitfield', job: 'office manager' }),
    );
    expect(text?.heading).toBe('Grace Whitfield');
    expect(text?.lines).toContain('office manager');
    expect(text?.lines).toContain('WALKING');
  });

  it('reports a person who is gone as null, so the card closes', () => {
    expect(inspectText({ kind: 'npc', id: 'npc_boss' }, state(), index, () => undefined)).toBeNull();
  });

  it('describes a clicked building from the world index', () => {
    const text = inspectText({ kind: 'building', id: 'home_alex' }, state(), index, () => undefined);
    expect(text?.heading).toBe("Alex's house");
    expect(text?.lines).toContain('home');
  });

  it('describes a car with its speed and lane', () => {
    const text = inspectText(
      { kind: 'car', id: 4 },
      state({ cars: [{ id: 4, x: 0, z: 0, heading: 0, speed: 7.25, from: 'a', to: 'b', t: 0.5 }] }),
      index,
      () => undefined,
    );
    expect(text?.lines[0]).toBe('7.3 m/s');
    expect(text?.lines[1]).toBe('a → b');
  });
});

describe('screen picking', () => {
  const candidates: ScreenCandidate[] = [
    { id: 'far', px: 100, py: 100, depth: 40 },
    { id: 'near', px: 104, py: 100, depth: 5 },
    { id: 'away', px: 400, py: 400, depth: 2 },
  ];

  it('takes the nearest body in pixels', () => {
    expect(nearestScreen(candidates, 101, 100, 20)?.id).toBe('far');
  });

  it('breaks a pixel tie by depth, so the front body wins', () => {
    // Cursor at 102 is 2 px from both; the shallower one is the front body.
    expect(nearestScreen(candidates, 102, 100, 20)?.id).toBe('near');
  });

  it('ignores everything outside the radius', () => {
    expect(nearestScreen(candidates, 300, 300, 20)).toBeNull();
  });
});

describe('building ray test', () => {
  const rect = { minX: -1, maxX: 1, minZ: -1, maxZ: 1 };

  it('hits a block the ray passes through', () => {
    const t = rayFootprintEnter(0, 10, 0, 0, -1, 0, rect, 5);
    expect(t).not.toBeNull();
    // Straight down from y=10 onto a 5 m block: entry at 5 m along the ray.
    expect(t).toBeCloseTo(5, 5);
  });

  it('misses a block to the side', () => {
    expect(rayFootprintEnter(5, 10, 0, 0, -1, 0, rect, 5)).toBeNull();
  });

  it('misses when the ray passes above the block', () => {
    // Horizontal at y = 10, over a 2 m block: never enters.
    expect(rayFootprintEnter(-10, 10, 0, 1, 0, 0, rect, 2)).toBeNull();
  });
});

describe('minimap projection', () => {
  const bounds: WorldBounds = { minX: 0, maxX: 100, minZ: 0, maxZ: 100 };

  it('round-trips a world point through the map', () => {
    const p = worldToMini(30, 70, bounds, 100, 100);
    const back = miniToWorld(p.px, p.py, bounds, 100, 100);
    expect(back.x).toBeCloseTo(30, 5);
    expect(back.z).toBeCloseTo(70, 5);
  });

  it('letterboxes a wide map into a square canvas', () => {
    const scale = miniScale({ minX: 0, maxX: 200, minZ: 0, maxZ: 100 }, 100, 100);
    expect(scale).toBeCloseTo(0.5, 5);
  });
});
