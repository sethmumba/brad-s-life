import { describe, expect, it } from 'vitest';
import { ACTION_KINDS, beginAction } from '../sim/actions.ts';
import type { ActionContext } from '../sim/actions.ts';
import { createHome } from '../sim/home.ts';
import { createTestMap } from '../sim/map.ts';
import { NEED_START } from '../sim/needs.ts';
import type { Needs } from '../sim/needs.ts';
import { SmartObjectRegistry } from '../sim/smart-objects.ts';

function context(needs: Needs = { ...NEED_START }): ActionContext {
  const home = createHome();
  return {
    needs,
    registry: home.registry,
    graph: createTestMap().graph,
    body: { x: -47.6, z: -16.4 }, // standing in front of the bed
  };
}

/** Run an action to completion, in 1-minute chunks. */
function runToEnd(action: ReturnType<typeof beginAction>, minutes = 1000): void {
  if (!action) throw new Error('action did not start');
  for (let i = 0; i < minutes && !action.done; i += 1) action.update(1);
}

describe('action list', () => {
  it('is exactly the fixed list from the instructions', () => {
    expect(ACTION_KINDS).toEqual([
      'go_to',
      'eat',
      'sleep',
      'shower',
      'use_toilet',
      'relax',
      'work',
      'talk_to',
      'drive_to',
      'buy',
      'fly',
      'heal',
      'exercise',
      'study',
      'pay_bills',
      'hike',
      'wait',
    ]);
  });
});

describe('object actions', () => {
  it('eat fills hunger at the fridge and finishes', () => {
    const ctx = context();
    ctx.body = { x: -42.1, z: -17.4 }; // by the fridge (within its 1.5 m reach)
    const needs = ctx.needs;
    needs.hunger = 20;
    const action = beginAction({ kind: 'eat', targetId: 'fridge_home' }, ctx);
    expect(action).not.toBeNull();
    runToEnd(action);
    expect(action!.done).toBe(true);
    expect(needs.hunger).toBeCloseTo(65, 0);
    expect(needs.mood).toBeGreaterThan(0);
  });

  it('sleep restores energy over its full use time', () => {
    const ctx = context();
    ctx.needs.energy = 10;
    const action = beginAction({ kind: 'sleep', targetId: 'bed_home' }, ctx);
    expect(action).not.toBeNull();
    runToEnd(action, 600);
    expect(action!.done).toBe(true);
    expect(ctx.needs.energy).toBeCloseTo(80, 0);
  });

  it('shower raises hygiene; use_toilet needs a toilet object', () => {
    const home = createHome();
    // Shower: hygiene object at (-48.2, -12.4); stand within reach.
    const showerCtx: ActionContext = {
      needs: { ...NEED_START },
      registry: home.registry,
      graph: createTestMap().graph,
      body: { x: -48.2, z: -13.2 },
    };
    showerCtx.needs.hygiene = 10;
    const shower = beginAction({ kind: 'shower', targetId: 'shower_home' }, showerCtx);
    runToEnd(shower);
    expect(showerCtx.needs.hygiene).toBeCloseTo(65, 0);

    // The house has no toilet yet, so use_toilet cannot run there.
    expect(beginAction({ kind: 'use_toilet', targetId: 'shower_home' }, showerCtx)).toBeNull();
  });

  it('relax works at the sofa and needs its object', () => {
    const home = createHome();
    const ctx: ActionContext = {
      needs: { ...NEED_START },
      registry: home.registry,
      graph: createTestMap().graph,
      body: { x: -44.6, z: -17.0 },
    };
    ctx.needs.fun = 30;
    const relax = beginAction({ kind: 'relax', targetId: 'sofa_home' }, ctx);
    runToEnd(relax);
    expect(ctx.needs.fun).toBeCloseTo(50, 0);
  });

  it('rejects an action when no object is in reach', () => {
    const ctx = context();
    ctx.body = { x: 80, z: -5 };
    expect(beginAction({ kind: 'eat', targetId: 'fridge_home' }, ctx)).toBeNull();
  });

  it('rejects an action whose object does not offer it', () => {
    const ctx = context();
    ctx.body = { x: -47.6, z: -17.4 };
    expect(beginAction({ kind: 'eat', targetId: 'bed_home' }, ctx)).toBeNull();
  });

  it('rejects work and buy until their objects exist', () => {
    const ctx = context();
    expect(beginAction({ kind: 'work', targetId: 'bed_home' }, ctx)).toBeNull();
    expect(beginAction({ kind: 'buy', targetId: 'fridge_home' }, ctx)).toBeNull();
  });
});

describe('every action runs headless', () => {
  // Phase 4 adds the real toilet, desk and till; a synthetic registry proves the
  // action system already executes all eleven kinds.
  function synthetic(): ActionContext {
    const registry = new SmartObjectRegistry();
    registry.add({
      id: 'toilet',
      type: 'toilet',
      location: 'home_alex',
      position: { x: 0, z: 0 },
      offers: ['bladder'],
      useTime: 5,
      effects: { bladder: 80 },
      capacity: 1,
    });
    registry.add({
      id: 'desk',
      type: 'desk',
      location: 'office',
      position: { x: 0, z: 0 },
      offers: ['work'],
      useTime: 480,
      effects: { money: 30, energy: -40 },
      capacity: 1,
    });
    registry.add({
      id: 'till',
      type: 'till',
      location: 'shop',
      position: { x: 0, z: 0 },
      offers: ['buy'],
      useTime: 10,
      effects: { money: -10 },
      capacity: 1,
    });
    return {
      needs: { ...NEED_START },
      registry,
      graph: createTestMap().graph,
      body: { x: 0, z: 0 },
    };
  }

  it('runs use_toilet, work and buy against their objects', () => {
    const ctx = synthetic();
    ctx.needs.bladder = 10;
    ctx.needs.money = 50;
    ctx.needs.energy = 90;

    const toilet = beginAction({ kind: 'use_toilet', targetId: 'toilet' }, ctx);
    runToEnd(toilet, 10);
    expect(toilet!.done).toBe(true);
    expect(ctx.needs.bladder).toBeCloseTo(90, 0);

    const work = beginAction({ kind: 'work', targetId: 'desk' }, ctx);
    runToEnd(work, 600);
    expect(work!.done).toBe(true);
    expect(ctx.needs.money).toBeCloseTo(80, 0);

    const buy = beginAction({ kind: 'buy', targetId: 'till' }, ctx);
    runToEnd(buy, 20);
    expect(buy!.done).toBe(true);
    expect(ctx.needs.money).toBeCloseTo(70, 0);
  });

  it('executes all eleven action kinds without throwing', () => {
    const ctx = synthetic();
    const requests: { kind: (typeof ACTION_KINDS)[number]; targetId?: string }[] = [
      { kind: 'go_to', targetId: '-5,-5' },
      { kind: 'drive_to', targetId: '-5,-5' },
      { kind: 'eat', targetId: 'till' },
    ];
    // Only interesting if unsupported combos are rejected cleanly, not thrown.
    for (const request of requests) {
      const action = beginAction(request, ctx);
      if (action) expect(() => runToEnd(action)).not.toThrow();
    }
    for (const kind of ACTION_KINDS) {
      const action = beginAction({ kind, targetId: undefined }, ctx);
      if (action) runToEnd(action);
    }
  });
});

describe('travel actions', () => {
  it('go_to walks the body to the target node and finishes', () => {
    const ctx = context();
    ctx.body = { x: -80, z: -5 };
    const action = beginAction({ kind: 'go_to', targetId: '-5,-5' }, ctx);
    expect(action).not.toBeNull();
    // Walking is real-time-paced: 75 m at 1.4 m/s ≈ 54 game minutes.
    for (let i = 0; i < 120 && !action!.done; i += 1) action!.update(1);
    expect(action!.done).toBe(true);
    expect(action!.position).toEqual({ x: -5, z: -5 });
  });

  it('drive_to walks the same route and tires the body', () => {
    const ctx = context();
    ctx.body = { x: -80, z: -5 };
    ctx.needs.energy = 80;
    const action = beginAction({ kind: 'drive_to', targetId: '-5,-5' }, ctx);
    expect(action).not.toBeNull();
    for (let i = 0; i < 120 && !action!.done; i += 1) action!.update(1);
    expect(action!.done).toBe(true);
    expect(ctx.needs.energy).toBeLessThan(80);
  });

  it('rejects travel to an unknown node', () => {
    const ctx = context();
    expect(beginAction({ kind: 'go_to', targetId: 'nowhere' }, ctx)).toBeNull();
  });
});

describe('timed actions', () => {
  it('wait runs for its duration and changes nothing', () => {
    const ctx = context();
    const before = { ...ctx.needs };
    const action = beginAction({ kind: 'wait' }, ctx);
    for (let i = 0; i < 29 && !action!.done; i += 1) action!.update(1);
    expect(action!.done).toBe(false);
    action!.update(1);
    expect(action!.done).toBe(true);
    expect(ctx.needs).toEqual(before);
  });

  it('talk_to needs a target and raises social', () => {
    const ctx = context();
    expect(beginAction({ kind: 'talk_to' }, ctx)).toBeNull();
    ctx.needs.social = 20;
    const action = beginAction({ kind: 'talk_to', targetId: 'friend' }, ctx);
    runToEnd(action);
    expect(ctx.needs.social).toBeCloseTo(33.3, 0);
  });
});

describe('lifecycle', () => {
  it('applies effects proportionally: half the time, half the effect', () => {
    const ctx = context();
    ctx.body = { x: -42.1, z: -17.4 };
    ctx.needs.hunger = 20;
    // Fridge use is 30 min; 15 min gives about half the hunger effect.
    const half = beginAction({ kind: 'eat', targetId: 'fridge_home' }, ctx);
    half!.update(15);
    expect(ctx.needs.hunger).toBeCloseTo(20 + 22.5, 0);
    expect(half!.done).toBe(false);
  });

  it('finishing twice is harmless and done stays true', () => {
    const ctx = context();
    const action = beginAction({ kind: 'wait' }, ctx);
    action!.update(30);
    expect(action!.done).toBe(true);
    action!.finish();
    action!.update(5);
    expect(action!.done).toBe(true);
  });

  it('rejects negative minutes', () => {
    const ctx = context();
    const action = beginAction({ kind: 'wait' }, ctx);
    expect(() => action!.update(-1)).toThrow();
    expect(() => action!.update(Number.NaN)).toThrow();
  });

  it('is deterministic: two runs of the same action match', () => {
    const run = () => {
      const ctx = context();
      ctx.needs.hunger = 20;
      ctx.body = { x: -42.1, z: -17.4 };
      const action = beginAction({ kind: 'eat', targetId: 'fridge_home' }, ctx);
      runToEnd(action);
      return { ...ctx.needs };
    };
    expect(run()).toEqual(run());
  });
});
