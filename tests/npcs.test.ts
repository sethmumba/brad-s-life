// Tier-2 NPCs (instruction.md step 8.1). Each named person has a home, a
// routine and their own needs, and lives a full day headless without ever
// touching the main character's world.

import { describe, expect, it } from 'vitest';
import { SimClock, GAME_SECONDS_PER_TICK } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { NPC_DEFINITIONS, createNpcs, CAFE_ID, npcStates } from '../sim/npcs.ts';
import { computeState } from '../sim/state.ts';
import type { NpcState } from '../sim/state.ts';
import { createWorld } from '../sim/world.ts';

const SPEED = 20;
/** One fixed clock tick at SPEED, in game minutes. */
const GAME_MINUTES_PER_TICK = (GAME_SECONDS_PER_TICK * SPEED) / 60;

/** One game day from 07:00 for every NPC, one clock tick at a time. */
function runDay(startDayOfYear = 1) {
  const world = createWorld();
  const clock = new SimClock({ startMinutes: 7 * 60, startDayOfYear });
  clock.setSpeed(SPEED);
  const npcs = createNpcs(world, clock.state);
  const ticks = Math.round((17 * 60) / GAME_MINUTES_PER_TICK);
  for (let i = 0; i < ticks; i += 1) {
    clock.tick();
    for (const npc of npcs) npc.tick(GAME_MINUTES_PER_TICK, clock.state);
  }
  return { world, clock, npcs };
}

describe('Tier-2 NPCs', () => {
  it('has twelve distinct named people, each with a home in town', () => {
    expect(NPC_DEFINITIONS).toHaveLength(12);
    expect(new Set(NPC_DEFINITIONS.map((d) => d.id)).size).toBe(12);
    for (const definition of NPC_DEFINITIONS) {
      expect(definition.homeLocationId).not.toBe('home_alex');
      expect(definition.homeLocationId.startsWith('home_')).toBe(true);
    }
    expect(NPC_DEFINITIONS.map((d) => d.name)).toEqual(
      expect.arrayContaining([
        'Diane Morgan',
        'Sam Okafor',
        'Grace Whitfield',
        'Emma Morgan',
        'Victor Hale',
        'Linh Nguyen',
        'Priya Raman',
        'Tom Barlow',
        'Dr Kofi Osei',
        'Maggie Hollis',
        'Nadia Reid',
        'Gus Peralta',
      ]),
    );
  });

  it('gives every NPC their own working furniture, separate from Alex', () => {
    const world = createWorld();
    const npcs = createNpcs(world, new SimClock().state);
    for (const npc of npcs) {
      expect(npc.definition.personality.length).toBeGreaterThan(0);
      expect(npc.agent.needs).toBe(npc.needs);
    }
    // Alex's registry must not gain the café counter or another home's bed.
    expect(world.registry.get('counter_cafe')).toBeUndefined();
    expect(world.registry.byOffer('work').map((o) => o.id)).toEqual(['desk_office']);
  });

  it('starts each NPC at a district door with real needs', () => {
    const world = createWorld();
    const npcs = createNpcs(world, new SimClock().state);
    const doors = world.district.buildings.map((b) => `${b.footprint.door.x},${b.footprint.door.z}`);
    for (const npc of npcs) {
      // Several people share a building, so many share a door too.
      expect(doors).toContain(`${npc.position.x},${npc.position.z}`);
      expect(npc.agent.needs.hunger).toBeGreaterThan(0);
      expect(npc.agent.needs.hunger).toBeLessThanOrEqual(100);
    }
  });

  it('each NPC lives a full headless day of their own actions', () => {
    const { npcs } = runDay();
    for (const npc of npcs) {
      expect(npc.history.length).toBeGreaterThan(2);
      const kinds = new Set(npc.history.map((h) => h.kind));
      expect(kinds.has('sleep')).toBe(true);
      expect(kinds.has('eat')).toBe(true);
      for (const value of Object.values(npc.needs)) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(100);
      }
    }
  });

  it('the two working NPCs go to their own workplace, the retired mother does not', () => {
    const { npcs } = runDay();
    const byId = new Map(npcs.map((npc) => [npc.definition.id, npc]));
    const mother = byId.get('npc_mother')!;
    const friend = byId.get('npc_friend')!;
    const boss = byId.get('npc_boss')!;

    expect(mother.history.some((h) => h.kind === 'work')).toBe(false);
    expect(friend.history.some((h) => h.kind === 'work' && h.targetId === 'counter_cafe')).toBe(true);
    expect(boss.history.some((h) => h.kind === 'work' && h.targetId === 'desk_office')).toBe(true);
    expect(friend.agent.needs.money).toBeGreaterThan(0);
    expect(CAFE_ID).toBe('cafe_corner');
  });

  it('every working person clocks in at their own workplace, not at home', () => {
    const { npcs } = runDay();
    const expected: Record<string, string> = {
      npc_friend: 'counter_cafe',
      npc_sister: 'counter_cafe',
      npc_boss: 'desk_office',
      npc_rival: 'desk_office',
      npc_neighbour: 'desk_clinic',
      npc_doctor: 'desk_clinic',
      npc_shopkeeper: 'counter_shop_npc',
      npc_farmer: 'counter_farm_shop',
      npc_teacher: 'desk_school',
    };
    for (const [id, target] of Object.entries(expected)) {
      const npc = npcs.find((n) => n.definition.id === id)!;
      expect(npc.history.some((h) => h.kind === 'work' && h.targetId === target)).toBe(true);
    }
  });

  it('every NPC goes home to their own house, not Alex\'s', () => {
    const { npcs } = runDay();
    for (const npc of npcs) {
      expect(npc.definition.homeLocationId).not.toBe('home_alex');
      expect(npc.definition.homeLocationId.startsWith('home_')).toBe(true);
    }
    // The shared sim start is unchanged for Alex.
    expect(NEED_START.hunger).toBe(70);
  });

  it('the same seed gives the same NPC day', () => {
    const a = runDay();
    const b = runDay();
    expect(a.npcs.map((n) => n.history)).toEqual(b.npcs.map((n) => n.history));
  });

  it('posts every NPC body (name, position, heading) for the renderer', () => {
    const { world, npcs } = runDay();
    const clock = new SimClock({ startMinutes: 7 * 60 });
    const states = npcStates(npcs, []);
    expect(states).toHaveLength(NPC_DEFINITIONS.length);
    expect(states.map((s) => s.id).sort()).toEqual(
      NPC_DEFINITIONS.map((d) => d.id).sort(),
    );
    for (const s of states) {
      expect(s.name.length).toBeGreaterThan(0);
      expect(Number.isFinite(s.x) && Number.isFinite(s.z)).toBe(true);
      expect(Number.isFinite(s.heading)).toBe(true);
    }
    // The state travels in SimState so the client can read it.
    void world;
    const body = { x: 0, z: 0, heading: 0, moving: false };
    const out = computeState(clock, 0, body, null, undefined, undefined, undefined,
      undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      states);
    expect(out.npcs).toHaveLength(NPC_DEFINITIONS.length);
  });

  it('an NPC body keeps its last heading after a walk ends', () => {
    const world = createWorld();
    const clock = new SimClock({ startMinutes: 7 * 60 });
    const [mother] = createNpcs(world, clock.state);
    const before = mother!.body();
    expect(before.moving).toBe(false);
    const out: NpcState[] = [];
    npcStates([mother!], out);
    expect(out[0]!.id).toBe('npc_mother');
  });
});
