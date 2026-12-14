// Encounters (instruction.md step 8.4): Alex and a named person meet when both
// are standing near, neither is mid-private-or-driven action, and they have not
// just met. The watcher is pure; the worker turns a meeting into a `talk_to`, so
// the chat warms the relationship score exactly like a mind-requested chat.

import { describe, expect, it } from 'vitest';
import {
  ENCOUNTER_COOLDOWN_MINUTES,
  ENCOUNTER_RADIUS,
  EncounterWatcher,
  canGreet,
} from '../sim/encounters.ts';
import type { EncounterPerson } from '../sim/encounters.ts';
import { SimClock, GAME_SECONDS_PER_TICK } from '../sim/clock.ts';
import { CharacterAgent } from '../sim/agent.ts';
import { NEED_START } from '../sim/needs.ts';
import { createNpcs } from '../sim/npcs.ts';
import { RelationshipBook } from '../sim/relationships-book.ts';
import { createWorld } from '../sim/world.ts';

const SPEED = 20;
const GAME_MINUTES_PER_TICK = (GAME_SECONDS_PER_TICK * SPEED) / 60;

function person(overrides: Partial<EncounterPerson> = {}): EncounterPerson {
  return { id: 'npc_friend', name: 'Sam Okafor', x: 0, z: 0, free: true, ...overrides };
}

describe('canGreet', () => {
  it('lets a standing, walking, working or eating body say hello', () => {
    expect(canGreet(undefined)).toBe(true);
    expect(canGreet('go_to')).toBe(true);
    expect(canGreet('relax')).toBe(true);
    expect(canGreet('work')).toBe(true);
    expect(canGreet('eat')).toBe(true);
  });

  it('rules out sleep, shower, driving and the toilet', () => {
    expect(canGreet('sleep')).toBe(false);
    expect(canGreet('shower')).toBe(false);
    expect(canGreet('drive_to')).toBe(false);
    expect(canGreet('use_toilet')).toBe(false);
  });
});

describe('EncounterWatcher', () => {
  it('meets a free person standing within reach', () => {
    const watcher = new EncounterWatcher();
    const events = watcher.observe(
      100,
      { x: 0, z: 0, free: true },
      [person({ x: ENCOUNTER_RADIUS - 0.5, z: 0 })],
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ seq: 1, npcId: 'npc_friend', at: 100 });
  });

  it('does not meet a person out of reach, or one who cannot greet', () => {
    const watcher = new EncounterWatcher();
    expect(
      watcher.observe(0, { x: 0, z: 0, free: true }, [person({ x: ENCOUNTER_RADIUS + 1 })]),
    ).toHaveLength(0);
    expect(watcher.observe(0, { x: 0, z: 0, free: true }, [person({ free: false })])).toHaveLength(
      0,
    );
    // A sleeping or driving Alex meets nobody either.
    expect(watcher.observe(0, { x: 0, z: 0, free: false }, [person()])).toHaveLength(0);
  });

  it('meets the nearest free person first, one per tick', () => {
    const watcher = new EncounterWatcher();
    const events = watcher.observe(0, { x: 0, z: 0, free: true }, [
      person({ id: 'npc_far', name: 'Far', x: 2.5 }),
      person({ id: 'npc_near', name: 'Near', x: 1 }),
      person({ id: 'npc_busy', name: 'Busy', x: 0, free: false }),
    ]);
    expect(events).toHaveLength(1);
    expect(events[0]?.npcId).toBe('npc_near');
  });

  it('honours the cooldown, then meets again once it has passed', () => {
    const watcher = new EncounterWatcher();
    const alex = { x: 0, z: 0, free: true };
    const people = [person()];
    expect(watcher.observe(0, alex, people)).toHaveLength(1);
    expect(watcher.observe(60, alex, people)).toHaveLength(0);
    const later = ENCOUNTER_COOLDOWN_MINUTES * 60;
    expect(watcher.observe(later, alex, people)).toHaveLength(1);
  });

  it('a new life resets the cooldown but keeps sequence numbers moving', () => {
    const watcher = new EncounterWatcher();
    const alex = { x: 0, z: 0, free: true };
    const people = [person()];
    const first = watcher.observe(0, alex, people);
    watcher.reset();
    const second = watcher.observe(30, alex, people);
    expect(second).toHaveLength(1);
    expect(second[0]!.seq).toBeGreaterThan(first[0]!.seq);
  });
});

/**
 * Five game days for Alex and the three named people, with the same proximity
 * rule the worker applies. Alex's body runs on the real utility AI, so any
 * meeting here is the sim's own doing, not a scripted one.
 */
function runDaysWithMeetings(days = 5) {
  const world = createWorld();
  const clock = new SimClock({ startMinutes: 7 * 60 });
  clock.setSpeed(SPEED);
  const npcs = createNpcs(world, clock.state);
  const agent = new CharacterAgent({ ...NEED_START }, { x: -45, z: -13 });
  const agentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
  };
  const watcher = new EncounterWatcher();
  const book = new RelationshipBook();
  const meeting = new Map<string, number>();
  let seen = 0;
  const ticks = Math.round((days * 24 * 60) / GAME_MINUTES_PER_TICK);
  for (let i = 0; i < ticks; i += 1) {
    clock.tick();
    agentWorld.clock = clock.state;
    agent.tick(GAME_MINUTES_PER_TICK, agentWorld);
    for (const npc of npcs) npc.tick(GAME_MINUTES_PER_TICK, clock.state);
    seen = book.observeHistory(
      agent.history,
      seen,
      clock.totalSecondsElapsed * 1000,
      agent.log.oldestIndex,
    );

    const pos = agent.position;
    const people = npcs.map((npc) => {
      const body = npc.body();
      return {
        id: npc.definition.id,
        name: npc.definition.name,
        x: body.x,
        z: body.z,
        free: canGreet(npc.agent.current?.kind),
      };
    });
    for (const event of watcher.observe(
      clock.totalSecondsElapsed,
      { x: pos.x, z: pos.z, free: canGreet(agent.current?.kind) },
      people,
    )) {
      meeting.set(event.npcId, (meeting.get(event.npcId) ?? 0) + 1);
      agent.queue.enqueue({ kind: 'talk_to', targetId: event.npcId });
    }
  }
  return { clock, npcs, agent, book, meeting };
}

describe('a lived life with meetings', () => {
  it('meets named people where their days overlap, and a chat warms the score', () => {
    const { book, meeting } = runDaysWithMeetings();
    // The boss shares Alex's office, so they meet there on a workday.
    expect(meeting.get('npc_boss')).toBeGreaterThan(0);
    expect(book.get('npc_boss').score).toBeGreaterThan(10);
    expect(book.get('npc_boss').notes.length).toBeGreaterThan(0);
  });

  it('the same seed gives the same meetings', () => {
    const a = runDaysWithMeetings(2);
    const b = runDaysWithMeetings(2);
    expect([...a.meeting.entries()]).toEqual([...b.meeting.entries()]);
  });
});
