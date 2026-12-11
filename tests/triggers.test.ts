import { describe, expect, it } from 'vitest';
import { NEED_START } from '../sim/needs.ts';
import type { Needs } from '../sim/needs.ts';
import {
  CallBudget,
  DecisionCache,
  NeedTriggerDetector,
  DEFAULT_TRIGGER_SPECS,
  needTrigger,
  planBlockedTrigger,
  speechTrigger,
} from '../mind/triggers.ts';

describe('CallBudget', () => {
  it('allows the per-hour allowance then refuses', () => {
    const budget = new CallBudget({ perGameHour: 3 });
    const at = 9 * 3600 + 60;
    expect(budget.tryConsume(at)).toBe(true);
    expect(budget.tryConsume(at)).toBe(true);
    expect(budget.tryConsume(at)).toBe(true);
    expect(budget.tryConsume(at)).toBe(false);
    expect(budget.usedThisHour).toBe(3);
  });

  it('resets on the next game hour', () => {
    const budget = new CallBudget({ perGameHour: 2 });
    expect(budget.tryConsume(3600)).toBe(true);
    expect(budget.tryConsume(3600)).toBe(true);
    expect(budget.tryConsume(3600)).toBe(false);
    expect(budget.tryConsume(2 * 3600)).toBe(true);
    expect(budget.hour).toBe(2);
  });

  it('rejects a non-positive allowance', () => {
    expect(() => new CallBudget({ perGameHour: 0 })).toThrow();
    expect(() => new CallBudget({ perGameHour: 1.5 })).toThrow();
  });
});

describe('DecisionCache', () => {
  it('returns a stored decision and evicts the oldest past its cap', () => {
    const cache = new DecisionCache(2);
    cache.set('a', { kind: 'wait' });
    cache.set('b', { kind: 'eat', targetId: 'fridge_home' });
    expect(cache.get('a')).toEqual({ kind: 'wait' });
    cache.set('c', { kind: 'sleep' });
    expect(cache.size).toBe(2);
    expect(cache.get('a')).toBeUndefined(); // oldest evicted
    expect(cache.get('c')).toEqual({ kind: 'sleep' });
  });
});

describe('NeedTriggerDetector', () => {
  function needs(patch: Partial<Needs>): Needs {
    return { ...NEED_START, ...patch };
  }

  it('does not fire on the first update (baseline only)', () => {
    const detector = new NeedTriggerDetector();
    expect(detector.update(needs({ hunger: 10 }))).toEqual([]);
  });

  it('fires once when a need crosses a threshold, then stays quiet', () => {
    const detector = new NeedTriggerDetector();
    detector.update(needs({ hunger: 40 }));
    const fired = detector.update(needs({ hunger: 30 }));
    expect(fired.map((t) => t.key)).toEqual(['need:hunger:30']);
    // Still below the threshold but no new crossing: nothing.
    expect(detector.update(needs({ hunger: 25 }))).toEqual([]);
    // Crossing the lower line fires again.
    expect(detector.update(needs({ hunger: 19 })).map((t) => t.key)).toEqual([
      'need:hunger:20',
    ]);
  });

  it('fires on recovery only after recovering past the line', () => {
    const detector = new NeedTriggerDetector();
    detector.update(needs({ hunger: 40 }));
    detector.update(needs({ hunger: 25 }));
    detector.update(needs({ hunger: 45 }));
    // Now falling again across 30 fires once more.
    expect(detector.update(needs({ hunger: 29 }))).toHaveLength(1);
  });

  it('fires on a stress rising above its line', () => {
    const detector = new NeedTriggerDetector();
    detector.update(needs({ stress: 60 }));
    const fired = detector.update(needs({ stress: 72 }));
    expect(fired.map((t) => t.key)).toEqual(['need:stress:70']);
  });

  it('reset forgets the baseline', () => {
    const detector = new NeedTriggerDetector();
    detector.update(needs({ hunger: 60 }));
    detector.reset();
    expect(detector.update(needs({ hunger: 10 }))).toEqual([]);
  });

  it('every trigger key is stable and labelled', () => {
    expect(needTrigger('hunger', 30).key).toBe('need:hunger:30');
    expect(planBlockedTrigger({ kind: 'eat', targetId: 'fridge_home' }).key).toBe(
      'blocked:eat:fridge_home',
    );
    expect(speechTrigger('mum').kind).toBe('speech');
    for (const spec of DEFAULT_TRIGGER_SPECS) expect(spec.threshold).toBeGreaterThan(0);
  });
});
