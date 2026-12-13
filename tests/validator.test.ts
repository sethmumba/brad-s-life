import { describe, expect, it } from 'vitest';
import { createWorld } from '../sim/world.ts';
import {
  isUsable,
  parseModelJson,
  stripCodeFences,
  validateReply,
} from '../mind/validator.ts';
import type { TargetWorld } from '../mind/validator.ts';

const world = createWorld();

/** The real world, shaped as the validator sees it. */
const target: TargetWorld = {
  graphNodes: new Set(world.graph.nodes().map((node) => node.id)),
  objectOffers: new Map(world.registry.all().map((object) => [object.id, [...object.offers]])),
  people: new Set(['mother', 'boss']),
};

const reject = (text: string) => {
  const result = validateReply(text, target);
  return result.ok ? null : result;
};

describe('fence stripping and parsing', () => {
  it('unwraps ``` and ```json fences', () => {
    expect(stripCodeFences('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(stripCodeFences('```\n{"a":1}\n```')).toBe('{"a":1}');
    expect(stripCodeFences('  {"a":1}  ')).toBe('{"a":1}');
  });

  it('takes the JSON out of a chatty reply', () => {
    expect(stripCodeFences('Sure! Here you go: {"a":1} hope that helps')).toBe('{"a":1}');
    expect(stripCodeFences('plan: [{"a":1}] done')).toBe('[{"a":1}]');
  });

  it('returns null for text with no JSON', () => {
    expect(parseModelJson('I refuse')).toBeNull();
    expect(parseModelJson('{broken')).toBeNull();
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

describe('single action replies', () => {
  it('accepts a real object action with the right offer', () => {
    const result = validateReply('{"action":{"kind":"eat","targetId":"fridge_home"}}', target);
    expect(result).toMatchObject({ ok: true, shape: 'action' });
    if (result.ok && result.shape === 'action') {
      expect(result.request).toEqual({ kind: 'eat', targetId: 'fridge_home' });
    }
  });

  it('accepts a fenced reply and a travel action to a real node', () => {
    const node = world.graph.nearest(-45, -5)!.id;
    const result = validateReply(`\`\`\`json\n{"action":{"kind":"go_to","targetId":"${node}"}}\n\`\`\``, target);
    expect(result.ok).toBe(true);
  });

  it('accepts wait without a target and rejects wait that names a missing person', () => {
    expect(validateReply('{"action":{"kind":"wait"}}', target).ok).toBe(true);
    expect(reject('{"action":{"kind":"talk_to"}}')?.reason).toBe('target_not_string');
    expect(reject('{"action":{"kind":"talk_to","targetId":"stranger"}}')?.reason).toBe(
      'unknown_target',
    );
    expect(validateReply('{"action":{"kind":"talk_to","targetId":"mother"}}', target).ok).toBe(
      true,
    );
  });

  for (const [label, text, reason] of [
    ['not JSON at all', 'I cannot help with that', 'not_json'],
    ['a bare array', '[1,2,3]', 'not_object'],
    ['nothing useful', '{"mood":"happy"}', 'no_action'],
    [
      'both shapes at once',
      '{"action":{"kind":"wait"},"plan":[{"startHour":8,"endHour":9,"kind":"wait"}]}',
      'no_action',
    ],
    ['a hallucinated kind', '{"action":{"kind":"fly_to_moon","targetId":"x"}}', 'unknown_kind'],
    ['a non-string kind', '{"action":{"kind":7,"targetId":"x"}}', 'unknown_kind'],
    ['a missing target', '{"action":{"kind":"eat"}}', 'target_not_string'],
    ['a numeric target', '{"action":{"kind":"eat","targetId":42}}', 'target_not_string'],
    ['a fake object', '{"action":{"kind":"eat","targetId":"fridge_moon"}}', 'unknown_target'],
    ['a fake node', '{"action":{"kind":"go_to","targetId":"nowhere"}}', 'travel_target_not_node'],
    ['a fake place for drive_to', '{"action":{"kind":"drive_to","targetId":"office_x"}}', 'travel_target_not_node'],
    [
      'the wrong object for the action',
      '{"action":{"kind":"sleep","targetId":"fridge_home"}}',
      'object_target_wrong_offer',
    ],
    [
      'a kind no object serves',
      '{"action":{"kind":"use_toilet","targetId":"sofa_home"}}',
      'object_target_wrong_offer',
    ],
  ] as const) {
    it(`rejects ${label} with ${reason}`, () => {
      const result = reject(text);
      expect(result?.ok).toBe(false);
      expect(result?.reason).toBe(reason);
      expect(typeof result?.message).toBe('string');
    });
  }
});

describe('day plan replies', () => {
  const plan = (blocks: unknown, extra = '') =>
    `{"plan":${JSON.stringify(blocks)}${extra}}`;

  it('accepts a plan of real actions and carries the note', () => {
    const result = validateReply(
      plan(
        [
          { startHour: 7, startHour_: undefined, endHour: 9, kind: 'eat', label: 'breakfast' },
          { startHour: 9, endHour: 17, kind: 'work' },
          { startHour: 17, endHour: 23, kind: 'relax' },
        ],
        ',"note":"a normal Tuesday"',
      ),
      target,
    );
    expect(result).toMatchObject({ ok: true, shape: 'plan' });
    if (result.ok && result.shape === 'plan') {
      expect(result.blocks).toHaveLength(3);
      expect(result.blocks[0]?.label).toBe('breakfast');
      expect(result.note).toBe('a normal Tuesday');
    }
  });

  it('rejects an empty plan, a long plan and overlapping blocks', () => {
    expect(reject(plan([]))?.reason).toBe('empty_plan');
    expect(reject('{"plan":"tomorrow"}')?.reason).toBe('empty_plan');
    const long = Array.from({ length: 13 }, (_, i) => ({
      startHour: i,
      endHour: i + 1,
      kind: 'wait',
    }));
    expect(reject(plan(long))?.reason).toBe('plan_too_long');
    const overlapping = [
      { startHour: 9, endHour: 12, kind: 'wait' },
      { startHour: 11, endHour: 13, kind: 'wait' },
    ];
    expect(reject(plan(overlapping))?.reason).toBe('overlap');
  });

  it('rejects a block with a bad time window', () => {
    for (const bad of [
      { startHour: 12, endHour: 9, kind: 'wait' },
      { startHour: -1, endHour: 9, kind: 'wait' },
      { startHour: 8, endHour: 60, kind: 'wait' },
      { startHour: '8', endHour: 9, kind: 'wait' },
      { startHour: 8 },
    ]) {
      expect(reject(plan([bad]))?.reason).toBe('bad_time');
    }
  });

  it('rejects a garbage note and a plan with one unknown kind', () => {
    expect(reject(plan([{ startHour: 8, endHour: 9, kind: 'wait' }], ',"note":7'))?.reason).toBe(
      'bad_note',
    );
    const good = { startHour: 8, endHour: 9, kind: 'wait' };
    const bad = { startHour: 10, endHour: 11, kind: 'teleport' };
    expect(reject(plan([good, bad]))?.reason).toBe('unknown_kind');
  });

  it('ignores a targetId in a block: the sim picks the place', () => {
    const result = validateReply(
      plan([{ startHour: 9, endHour: 17, kind: 'work', targetId: 'coffee_office' }]),
      target,
    );
    expect(result.ok).toBe(true);
    if (result.ok && result.shape === 'plan') {
      expect(result.blocks[0]?.request).toEqual({ kind: 'work' });
    }
  });

  it('allows a block to run past midnight (23 → 31)', () => {
    const result = validateReply(plan([{ startHour: 23, endHour: 31, kind: 'sleep' }]), target);
    expect(result.ok).toBe(true);
  });

  it('is usable only for a valid, actionable reply', () => {
    expect(isUsable(validateReply('{"action":{"kind":"wait"}}', target))).toBe(true);
    expect(isUsable(validateReply('garbage', target))).toBe(false);
  });
});
