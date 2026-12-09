import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REACH,
  SmartObjectRegistry,
  distanceToObject,
} from '../sim/smart-objects.ts';
import type { SmartObject } from '../sim/smart-objects.ts';

function object(overrides: Partial<SmartObject> = {}): SmartObject {
  return {
    id: 'fridge_home',
    type: 'fridge',
    location: 'home_alex',
    position: { x: 0, z: 0 },
    offers: ['eat'],
    useTime: 15,
    effects: { hunger: 40 },
    capacity: 1,
    ...overrides,
  };
}

describe('smart objects', () => {
  it('adds, reads and lists objects', () => {
    const registry = new SmartObjectRegistry();
    registry.add(object());
    const read = registry.get('fridge_home');
    expect(read?.type).toBe('fridge');
    expect(registry.all()).toHaveLength(1);
  });

  it('rejects duplicate ids', () => {
    const registry = new SmartObjectRegistry();
    registry.add(object());
    expect(() => registry.add(object())).toThrow(/duplicate/);
  });

  it('rejects invalid objects', () => {
    const registry = new SmartObjectRegistry();
    expect(() => registry.add(object({ id: '' }))).toThrow();
    expect(() => registry.add(object({ useTime: 0 }))).toThrow();
    expect(() => registry.add(object({ capacity: 0 }))).toThrow();
    expect(() => registry.add(object({ offers: [] }))).toThrow();
    // @ts-expect-error unknown offer is rejected at runtime too
    expect(() => registry.add(object({ offers: ['sleep_walk'] }))).toThrow();
    expect(() =>
      registry.add(object({ position: { x: Number.NaN, z: 0 } })),
    ).toThrow();
    expect(() => registry.add(object({ reach: 0 }))).toThrow();
  });

  it('does not leak internal state through add', () => {
    const registry = new SmartObjectRegistry();
    const original = object();
    registry.add(original);
    (original.offers as string[]).push('fun');
    expect(registry.get('fridge_home')?.offers).toEqual(['eat']);
  });

  it('finds objects by offer in registry order', () => {
    const registry = new SmartObjectRegistry();
    registry.add(object({ id: 'fridge', offers: ['eat', 'cook'] }));
    registry.add(object({ id: 'bed', type: 'bed', offers: ['sleep'] }));
    registry.add(object({ id: 'sofa', type: 'sofa', offers: ['relax', 'social'] }));

    expect(registry.byOffer('sleep').map((o) => o.id)).toEqual(['bed']);
    expect(registry.byOffer('cook').map((o) => o.id)).toEqual(['fridge']);
    expect(registry.byOffer('fly')).toEqual([]);
  });

  it('finds the nearest object offering food', () => {
    const registry = new SmartObjectRegistry();
    registry.add(object({ id: 'fridge_home', position: { x: 0, z: 0 } }));
    registry.add(
      object({ id: 'cafe_table', position: { x: 20, z: 0 }, offers: ['eat', 'social'] }),
    );
    registry.add(object({ id: 'bed', type: 'bed', offers: ['sleep'], position: { x: 1, z: 0 } }));

    expect(registry.nearestOffering('eat', 1, 0)?.id).toBe('fridge_home');
    expect(registry.nearestOffering('eat', 19, 0)?.id).toBe('cafe_table');
  });

  it('respects each object’s reach', () => {
    const registry = new SmartObjectRegistry();
    registry.add(object({ id: 'fridge_home', position: { x: 0, z: 0 } }));
    // Standing far from everything: no food in reach.
    expect(registry.nearestOffering('eat', 10, 0)).toBeNull();
    expect(DEFAULT_REACH).toBe(1.5);
  });

  it('uses a custom reach when set', () => {
    const registry = new SmartObjectRegistry();
    registry.add(object({ id: 'fridge_home', position: { x: 0, z: 0 }, reach: 5 }));
    expect(registry.nearestOffering('eat', 4, 0)?.id).toBe('fridge_home');
    expect(registry.nearestOffering('eat', 6, 0)).toBeNull();
  });

  it('breaks distance ties deterministically by insertion order', () => {
    const registry = new SmartObjectRegistry();
    registry.add(object({ id: 'a', position: { x: -1, z: 0 } }));
    registry.add(object({ id: 'b', position: { x: 1, z: 0 } }));
    expect(registry.nearestOffering('eat', 0, 0)?.id).toBe('a');
  });

  it('measures distance to an object', () => {
    expect(distanceToObject(object({ position: { x: 3, z: 4 } }), 0, 0)).toBe(5);
  });
});
