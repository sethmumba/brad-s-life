// The weekend hike (instruction.md step 10.5): hills, a forest, a trail that
// joins the walk graph, a river crossed by a footbridge, and wild animals in
// the woods. The character should spend a Sunday afternoon on the trail.

import { describe, expect, it } from 'vitest';
import { CharacterAgent } from '../sim/agent.ts';
import type { AgentWorld } from '../sim/agent.ts';
import { animalCountBySpecies, Animals } from '../sim/animals.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { HIKE_BONUS, HIKE_FUN_ENOUGH, hikeBonus } from '../sim/outing.ts';
import { HILLS_ID } from '../sim/outdoors.ts';
import { findPath } from '../sim/pathfinding.ts';
import { createWorld } from '../sim/world.ts';

const world = createWorld();
const outdoors = world.outdoors;

const MINUTES_PER_TICK = (10 * 20) / 60;

interface DayResult {
  history: readonly { at: string; kind: string; targetId?: string }[];
  hikes: string[];
}

/** One game day from 09:00 at 20×, starting at home, recording every action. */
function runDay(startDayOfYear: number): DayResult {
  const clock = new SimClock({ startMinutes: 9 * 60, startDayOfYear });
  clock.setSpeed(20);
  const agent = new CharacterAgent({ ...NEED_START }, { x: -46, z: -13 });
  const w: AgentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
  };
  // 09:00–23:00 at 20×: 14 h × 60 s = 252 ticks.
  for (let i = 0; i < 252; i += 1) {
    clock.tick();
    w.clock = clock.state;
    agent.tick(MINUTES_PER_TICK, w);
  }
  const hikes = agent.history
    .filter((h) => h.kind === 'hike')
    .map((h) => h.targetId ?? '');
  return { history: agent.history, hikes };
}

describe('the hills and woods', () => {
  it('has hills, a seeded forest and a river crossed by a bridge', () => {
    expect(outdoors.hills.length).toBeGreaterThan(3);
    expect(outdoors.trees.length).toBeGreaterThan(40);
    expect(outdoors.river.length).toBeGreaterThan(0);
    expect(outdoors.bridges.length).toBeGreaterThan(0);
    // Every hill stands north of the side street, out among the woods.
    for (const hill of outdoors.hills) {
      expect(hill.z).toBeLessThan(-55);
      expect(hill.height).toBeGreaterThan(0);
    }
    // The bridge sits over the water, not beside it.
    const river = outdoors.river[0]!;
    const bridge = outdoors.bridges[0]!;
    expect(Math.abs(bridge.cx - river.cx)).toBeLessThan(river.w);
    expect(bridge.cz).toBeGreaterThan(river.cz - river.h / 2);
    expect(bridge.cz).toBeLessThan(river.cz + river.h / 2);
  });

  it('plants the same forest on every build', () => {
    expect(createWorld().outdoors.trees).toEqual(outdoors.trees);
  });

  it('keeps trees off the trail and the hills’ crowns bare', () => {
    for (const tree of outdoors.trees) {
      expect(Math.abs(tree.x)).toBeLessThan(92);
      expect(tree.z).toBeLessThan(-50);
      for (const hill of outdoors.hills) {
        expect(Math.hypot(tree.x - hill.x, tree.z - hill.z)).toBeGreaterThanOrEqual(
          hill.radius,
        );
      }
    }
  });

  it('registers the trailhead as a hike stop on the walk graph', () => {
    const location = world.locations.get(HILLS_ID);
    expect(location).toBeDefined();
    expect(location!.type).toBe('trail');
    const entrance = location!.entrances[0]!;
    expect(world.graph.hasNode(entrance.nodeId)).toBe(true);
    expect(world.registry.get('trailhead_hills')?.offers).toContain('hike');
    expect(world.registry.get('lookout_hills')?.offers).toContain('hike');
  });

  it('walks from town to the lookout along the trail', () => {
    const path = findPath(world.graph, '5,-60', '78,-60');
    expect(path).not.toBeNull();
    // A real excursion: the trail is nearly a hundred metres of walking.
    expect(path!.cost).toBeGreaterThan(70);
  });

  it('has deer, rabbits and foxes in the woods', () => {
    const counts = animalCountBySpecies();
    expect(counts.deer).toBeGreaterThan(0);
    expect(counts.rabbit).toBeGreaterThan(0);
    expect(counts.fox).toBeGreaterThan(0);
    // The woods animals live where the trail is, not in the old east field.
    const animals = new Animals(3);
    const deer = animals.snapshot([]).filter((a) => a.species === 'deer');
    expect(deer.every((a) => a.z < -55)).toBe(true);
  });
});

describe('hiking is a Sunday outing', () => {
  it('adds its bonus only on a Sunday, in daylight, while there is fun to be had', () => {
    expect(hikeBonus({ weekday: 6, hour: 13 }, 'hike', 40)).toBe(HIKE_BONUS);
    expect(hikeBonus({ weekday: 5, hour: 13 }, 'hike', 40)).toBe(0); // Saturday
    expect(hikeBonus({ weekday: 2, hour: 13 }, 'hike', 40)).toBe(0); // weekday
    expect(hikeBonus({ weekday: 6, hour: 20 }, 'hike', 40)).toBe(0); // evening
    expect(hikeBonus({ weekday: 6, hour: 13 }, 'eat', 40)).toBe(0); // other action
    expect(hikeBonus({ weekday: 6, hour: 13 }, 'hike', HIKE_FUN_ENOUGH)).toBe(0);
  });

  it('the character goes hiking on a Sunday', () => {
    // Day 1 is Monday, so day 7 is Sunday.
    const sunday = runDay(7);
    expect(sunday.hikes.length).toBeGreaterThan(0);
    expect(
      sunday.hikes.some((id) => id === 'trailhead_hills' || id === 'lookout_hills'),
    ).toBe(true);
  });

  it('does not hike on a weekday', () => {
    const monday = runDay(1);
    expect(monday.hikes).toHaveLength(0);
  });

  it('the Sunday run is deterministic', () => {
    expect(runDay(7)).toEqual(runDay(7));
  });
});
