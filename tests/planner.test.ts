import { describe, expect, it } from 'vitest';
import { createWorld } from '../sim/world.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { WEEKDAY_SCHEDULE, scheduleBonus } from '../sim/schedule.ts';
import { MockLLM, FailingLLM, LLMError } from '../mind/llm.ts';
import type { LLMClient } from '../mind/llm.ts';
import {
  DayPlanner,
  defaultSchedule,
  planDay,
  scheduleFromPlan,
  withNight,
} from '../mind/planner.ts';
import type { PlanInput } from '../mind/planner.ts';
import { targetWorld, nearbyObjects, openPlaces } from '../mind/world-view.ts';
import type { NearbyObject } from '../mind/prompt.ts';

const world = createWorld();
const VIEW = { graph: world.graph, registry: world.registry, locations: world.locations };
const clock = new SimClock({ startMinutes: 7 * 60 }).state;
const objects = nearbyObjects(VIEW, -45, -13);

function input(overrides: Partial<PlanInput> = {}): PlanInput {
  return {
    clock,
    state: {
      weekday: 1,
      hour: 7,
      minute: 0,
      season: 'spring',
      locationName: "Alex's house",
      needs: { ...NEED_START },
      cash: 200,
      debt: 900,
      foodStock: 2,
      currentAction: null,
    },
    objects,
    places: openPlaces(VIEW, clock),
    world: targetWorld(VIEW),
    ...overrides,
  };
}

const goodPlan = JSON.stringify({
  note: 'work then dinner',
  plan: [
    { startHour: 7, endHour: 9, kind: 'shower', label: 'wake' },
    { startHour: 9, endHour: 17, kind: 'work', label: 'work' },
    { startHour: 18, endHour: 20, kind: 'eat', label: 'dinner' },
  ],
});

describe('planner turns a valid plan into a schedule', () => {
  it('puts retrieved memories into the plan prompt (step 7.4)', async () => {
    const llm = new MockLLM([goodPlan]);
    const result = await planDay(
      llm,
      input({ memories: ['Rent is due soon.', 'Slept badly last night.'] }),
    );
    expect(result.prompt).toContain('Things you remember');
    expect(result.prompt).toContain('- Rent is due soon.');
  });

  it('uses the LLM plan and adds a night block', async () => {
    const llm = new MockLLM([goodPlan]);
    const result = await planDay(llm, input());
    expect(result.source).toBe('llm');
    expect(result.schedule.blocks).toHaveLength(4); // 3 + night
    expect(result.blocks?.at(-1)?.prefer).toEqual(['sleep']);
    expect(result.promptTokens).toBeLessThan(1500);
    expect(llm.options[0]?.purpose).toBe('plan');
  });

  it('only prefers the planned kind, and weakly, so needs still win', () => {
    const schedule = scheduleFromPlan({
      ok: true,
      shape: 'plan',
      blocks: [
        { startHour: 9, endHour: 17, request: { kind: 'work' } },
      ],
      note: '',
    });
    expect(schedule.blocks[0]?.prefer).toEqual(['work']);
    // At 10:00 the plan adds its bonus to `work`; nothing else is favoured.
    expect(scheduleBonus(schedule, 'work', 10)).toBeGreaterThan(0);
    expect(scheduleBonus(schedule, 'eat', 10)).toBe(0);
  });

  it('caps an absurdly long block to 12 hours', () => {
    const schedule = scheduleFromPlan({
      ok: true,
      shape: 'plan',
      blocks: [{ startHour: 8, endHour: 40, request: { kind: 'sleep' } }],
    });
    expect(schedule.blocks[0]?.endHour).toBe(20);
  });

  it('adds no night block when the plan already covers 23:00', () => {
    const blocks = [
      { startHour: 17, endHour: 31, label: 'evening', prefer: ['relax' as const], bonus: 0.5 },
    ];
    expect(withNight(blocks)).toHaveLength(1);
  });
});

describe('planner always falls back, never throws', () => {
  for (const [label, reply] of [
    ['garbage', 'I cannot help'],
    ['an action, not a plan', '{"action":{"kind":"wait"}}'],
    ['overlapping blocks', JSON.stringify({ plan: [
      { startHour: 9, endHour: 12, kind: 'wait' },
      { startHour: 11, endHour: 13, kind: 'wait' },
    ] })],
    ['a fake kind', JSON.stringify({ plan: [
      { startHour: 9, endHour: 10, kind: 'teleport' },
    ] })],
  ] as const) {
    it(`falls back on ${label}`, async () => {
      const result = await planDay(new MockLLM([reply]), input());
      expect(result.source).toBe('fallback');
      expect(result.schedule).toBe(defaultSchedule(clock));
      expect(result.reason).toBeTruthy();
      expect(result.rawReply).toBe(reply);
    });
  }

  it('falls back when the call fails, with the error kind as the reason', async () => {
    const result = await planDay(new FailingLLM(new LLMError('timeout', 'took too long')), input());
    expect(result.source).toBe('fallback');
    expect(result.reason).toBe('timeout');
  });

  it('repairs an overlapping plan with exactly one retry, then succeeds', async () => {
    const wrong = JSON.stringify({
      plan: [
        { startHour: 9, endHour: 13, kind: 'work' },
        { startHour: 12, endHour: 14, kind: 'eat' },
      ],
    });
    const right = JSON.stringify({
      plan: [
        { startHour: 9, endHour: 12, kind: 'work' },
        { startHour: 12, endHour: 14, kind: 'eat' },
      ],
    });
    const llm = new MockLLM([wrong, right]);
    const result = await planDay(llm, input());
    expect(result.source).toBe('llm');
    expect(llm.callsMade).toBe(2);
    expect(llm.calls[1]?.at(-1)?.content).toContain('two plan blocks overlap');
  });

  it('falls back after the repair retry also fails', async () => {
    const wrong = JSON.stringify({
      plan: [
        { startHour: 9, endHour: 13, kind: 'work' },
        { startHour: 12, endHour: 14, kind: 'eat' },
      ],
    });
    const llm = new MockLLM([wrong, wrong, wrong]);
    const result = await planDay(llm, input());
    expect(result.source).toBe('fallback');
    expect(result.reason).toBe('overlap');
    expect(llm.callsMade).toBe(2); // one repair retry only
  });

  it('does not retry an unparseable reply', async () => {
    const llm = new MockLLM(['nonsense', goodPlan]);
    const result = await planDay(llm, input());
    expect(result.reason).toBe('not_json');
    expect(llm.callsMade).toBe(1);
  });

  it('still returns the default routine when the network throws', async () => {
    const llm: LLMClient = {
      async complete() {
        throw new TypeError('fetch failed');
      },
    };
    const result = await planDay(llm, input());
    expect(result.source).toBe('fallback');
    expect(result.schedule).toBe(WEEKDAY_SCHEDULE);
  });

  it('falls back when the LLM is off entirely (constructor stays honest)', async () => {
    const llm: LLMClient = {
      async complete() {
        throw new LLMError('network', 'offline');
      },
    };
    expect((await planDay(llm, input())).reason).toBe('network');
  });
});

describe('DayPlanner calls at most once per game day', () => {
  it('plans once and reuses the outcome', async () => {
    const llm = new MockLLM([goodPlan]);
    const planner = new DayPlanner(llm);
    const first = await planner.ensurePlan(input());
    const second = await planner.ensurePlan(input());
    expect(first).toBe(second);
    expect(llm.callsMade).toBe(1);
    expect(planner.needsPlan({ dayOfYear: 1 })).toBe(false);
  });

  it('plans again on a new day', async () => {
    const llm = new MockLLM([goodPlan]);
    const planner = new DayPlanner(llm);
    await planner.ensurePlan(input());
    await planner.ensurePlan(input({ clock: { ...clock, dayOfYear: 2 } }));
    expect(llm.callsMade).toBe(2);
  });

  it('reset forces a fresh plan', async () => {
    const llm = new MockLLM([goodPlan]);
    const planner = new DayPlanner(llm);
    await planner.ensurePlan(input());
    planner.reset();
    await planner.ensurePlan(input());
    expect(llm.callsMade).toBe(2);
  });
});

describe('world view helpers', () => {
  it('lists objects nearest first and filters by range', () => {
    const list: NearbyObject[] = nearbyObjects(VIEW, -45, -13, 15);
    expect(list.length).toBeGreaterThan(0);
    const distances = list.map((object) => object.distance ?? 0);
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);
  });

  it('lists only places that are open', () => {
    const closed = { ...clock, weekday: 6, hour: 3 }; // Sunday 03:00
    const openAtNight = openPlaces(VIEW, closed).map((place) => place.id);
    expect(openAtNight).not.toContain('supermarket_main');
    const daytime = { ...clock, weekday: 1, hour: 10 }; // Monday 10:00, shop open
    expect(openPlaces(VIEW, daytime).map((place) => place.id)).toContain('supermarket_main');
  });
});
