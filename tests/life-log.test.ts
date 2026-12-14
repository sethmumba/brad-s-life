import { describe, expect, it } from 'vitest';
import { describeEncounter, describeRecord } from '../client/src/life-log.ts';
import { describeDialogue } from '../client/src/dialogue-bubble.ts';
import { computeState } from '../sim/state.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import type { ActionRecord } from '../sim/agent.ts';

describe('life log lines', () => {
  it('reads as a sentence per action kind', () => {
    expect(describeRecord({ at: '08:12', kind: 'eat' })).toBe('is hungry and eats');
    expect(describeRecord({ at: '09:00', kind: 'sleep' })).toBe('is tired and sleeps');
    expect(describeRecord({ at: '07:03', kind: 'go_to', targetId: 'bed_home' })).toBe(
      'goes to the bed',
    );
  });

  it('drops a graph-node target and never produces "goes to the "', () => {
    expect(describeRecord({ at: '07:03', kind: 'go_to', targetId: '80,-5' })).toBe(
      'goes for a walk',
    );
    expect(describeRecord({ at: '07:03', kind: 'go_to' })).toBe('goes for a walk');
  });

  it('names a target for a drive too', () => {
    expect(describeRecord({ at: '07:03', kind: 'drive_to', targetId: 'car_home' })).toBe(
      'drives to the car',
    );
  });

  it('reads a meeting with a named person, with and without a place', () => {
    expect(
      describeEncounter({ seq: 1, npcId: 'npc_boss', name: 'Grace Whitfield', at: '09:46' }),
    ).toBe('bumps into Grace Whitfield');
    expect(
      describeEncounter({
        seq: 2,
        npcId: 'npc_boss',
        name: 'Grace Whitfield',
        at: '09:46',
        place: 'Brightwater Logistics',
      }),
    ).toBe('bumps into Grace Whitfield at the Brightwater Logistics');
  });

  it('reads a conversation with its first line', () => {
    expect(
      describeDialogue({
        seq: 1,
        npcId: 'npc_friend',
        name: 'Sam Okafor',
        at: '13:05',
        source: 'llm',
        lines: [
          { who: 'alex', text: 'Sam! You off the lunch rush yet?' },
          { who: 'them', text: 'Barely.' },
        ],
      }),
    ).toBe('talks with Sam Okafor · Alex: “Sam! You off the lunch rush yet?”');
  });
});

describe('SimState carries needs and history', () => {
  const body = { x: 0, z: 0, heading: 0, moving: false };

  it('defaults both to undefined so old callers are unchanged', () => {
    const state = computeState(new SimClock({ startMinutes: 0 }), 0, body);
    expect(state.needs).toBeUndefined();
    expect(state.history).toBeUndefined();
  });

  it('passes the needs and history through', () => {
    const history: ActionRecord[] = [{ at: '08:12', kind: 'eat', targetId: 'fridge_home' }];
    const state = computeState(
      new SimClock({ startMinutes: 0 }),
      1,
      body,
      null,
      { ...NEED_START },
      history,
    );
    expect(state.needs?.hunger).toBe(NEED_START.hunger);
    expect(state.history).toEqual(history);
  });

  it('carries the action log counters, so a trimmed log can be read', () => {
    const history: ActionRecord[] = [{ at: '08:12', kind: 'eat', targetId: 'fridge_home' }];
    const state = computeState(
      new SimClock({ startMinutes: 0 }),
      1,
      body,
      null,
      { ...NEED_START },
      history,
      undefined, // foodStock
      undefined, // ledger
      undefined, // cars
      undefined, // playerCar
      undefined, // plan
      undefined, // mind
      undefined, // brain
      undefined, // reflection
      undefined, // npcs
      undefined, // encounters
      undefined, // dialogue
      undefined, // dog
      undefined, // crowd
      undefined, // pedestrians
      undefined, // animals
      undefined, // weather
      undefined, // school
      undefined, // planes
      undefined, // event
      120, // historyBase
      121, // historyTotal
    );
    expect(state.historyBase).toBe(120);
    expect(state.historyTotal).toBe(121);
  });
});
