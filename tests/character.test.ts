import { describe, expect, it } from 'vitest';
import { BOB_STRIDE_M, createCharacter } from '../client/src/character.ts';

// The character module imports Three.js, which is a client-only dependency;
// Vitest runs it in Node without a canvas, but geometry/material construction
// needs no GL context, so these tests work headless.
describe('character procedural motion', () => {
  it('bobs the body and leans while moving', () => {
    const character = createCharacter();
    const body = character.group.children[0]!;
    const restY = body.position.y;
    character.update(0.016, true, BOB_STRIDE_M / 4);
    expect(body.position.y).not.toBeCloseTo(restY, 6);
    expect(Math.abs(body.rotation.x)).toBeGreaterThan(0);
  });

  it('settles upright and to rest height when idle', () => {
    const character = createCharacter();
    const body = character.group.children[0]!;
    const restY = body.position.y;
    // Walk a while, then idle long enough for the lean to ease out.
    for (let i = 0; i < 20; i += 1) character.update(0.05, true, 0.07);
    for (let i = 0; i < 60; i += 1) character.update(0.05, false, 0);
    expect(Math.abs(body.rotation.x)).toBeLessThan(0.01);
    // Idle breathing is small: body stays near its rest height.
    expect(Math.abs(body.position.y - restY)).toBeLessThan(0.02);
  });

  it('is deterministic for the same inputs', () => {
    const a = createCharacter();
    const b = createCharacter();
    for (let i = 0; i < 10; i += 1) {
      a.update(0.016, true, 0.05);
      b.update(0.016, true, 0.05);
    }
    expect(a.group.children[0]!.position.y).toBe(b.group.children[0]!.position.y);
    expect(a.group.children[0]!.rotation.x).toBe(b.group.children[0]!.rotation.x);
  });

  it('eases into a lying pose and back to standing', () => {
    const character = createCharacter();
    const body = character.group.children[0]!;
    const standY = body.position.y;
    for (let i = 0; i < 40; i += 1) character.update(0.05, false, 0, 'lie');
    expect(body.position.y).toBeLessThan(0.5);
    expect(body.rotation.x).toBeLessThan(-1.4);
    for (let i = 0; i < 40; i += 1) character.update(0.05, false, 0, 'stand');
    expect(body.position.y).toBeCloseTo(standY, 1);
    expect(Math.abs(body.rotation.x)).toBeLessThan(0.1);
  });

  it('sits lower than it stands', () => {
    const character = createCharacter();
    const body = character.group.children[0]!;
    for (let i = 0; i < 40; i += 1) character.update(0.05, false, 0, 'sit');
    const sitY = body.position.y;
    for (let i = 0; i < 40; i += 1) character.update(0.05, false, 0, 'stand');
    expect(sitY).toBeLessThan(body.position.y);
  });

  it('skips the label headless instead of throwing', () => {
    const character = createCharacter();
    // No document in Node: setActionLabel must not throw and the sprite stays
    // hidden, so the sim tests that import this module keep working.
    expect(() => character.setActionLabel('eating')).not.toThrow();
    expect(character.group.children[1]!.visible).toBe(false);
  });
});
