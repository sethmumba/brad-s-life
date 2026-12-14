import { describe, expect, it } from 'vitest';
import { BOB_STRIDE_M, createCharacter } from '../client/src/character.ts';
import type { Character } from '../client/src/character.ts';
import { createHumanMesh, poseAt, HUMAN_CLIPS } from '../client/src/human-rig.ts';

// The character module imports Three.js, which is a client-only dependency;
// Vitest runs it in Node without a canvas, but the batch and its attributes
// need no GL context, so these tests work headless.

/** The character's one VAT instance's clip row, read back for the checks. */
function animOf(character: Character): { row: number; phase: number } {
  // The group holds the human mesh, whose geometry holds the aAnim attribute.
  const mesh = character.group.children[0] as unknown as {
    geometry: { attributes: { aAnim: { array: Float32Array } } };
  };
  const array = mesh.geometry.attributes.aAnim.array;
  return { row: array[0]!, phase: array[1]! };
}

function poseRow(clip: 'idle' | 'walk' | 'sit' | 'sleep' | 'eat' | 'talk' | 'drive'): number {
  return HUMAN_CLIPS.indexOf(clip) * 16;
}

describe('character animation', () => {
  it('walks while moving and idles when still', () => {
    const character = createCharacter();
    character.update(0.016, true, BOB_STRIDE_M / 4);
    expect(animOf(character).row).toBe(poseRow('walk'));
    for (let i = 0; i < 40; i += 1) character.update(0.05, false, 0);
    expect(animOf(character).row).toBe(poseRow('idle'));
  });

  it('advances the walk phase with distance travelled', () => {
    const character = createCharacter();
    character.update(0.016, true, 0);
    const start = animOf(character).phase;
    character.update(0.016, true, BOB_STRIDE_M / 2);
    expect(animOf(character).phase).not.toBeCloseTo(start, 3);
  });

  it('maps each pose onto its clip', () => {
    const character = createCharacter();
    const cases: [Parameters<Character['update']>[3], string][] = [
      ['lie', 'sleep'],
      ['sit', 'sit'],
      ['eat', 'eat'],
      ['talk', 'talk'],
      ['drive', 'drive'],
    ];
    for (const [pose, clip] of cases) {
      for (let i = 0; i < 40; i += 1) character.update(0.05, false, 0, pose);
      expect(animOf(character).row).toBe(poseRow(clip as never));
    }
  });

  it('is deterministic for the same inputs', () => {
    const a = createCharacter();
    const b = createCharacter();
    for (let i = 0; i < 10; i += 1) {
      a.update(0.016, true, 0.05);
      b.update(0.016, true, 0.05);
    }
    expect(animOf(a)).toEqual(animOf(b));
  });

  it('skips the label headless instead of throwing', () => {
    const character = createCharacter();
    // No document in Node: setActionLabel must not throw and the sprite stays
    // hidden, so the sim tests that import this module keep working.
    expect(() => character.setActionLabel('eating')).not.toThrow();
    expect(character.group.children[1]!.visible).toBe(false);
  });
});

describe('human VAT bake', () => {
  const mesh = createHumanMesh();

  it('builds one pose row per clip and frame', () => {
    expect(mesh.vatHeight).toBe(HUMAN_CLIPS.length * 16);
    expect(mesh.vat.length).toBe(mesh.vatWidth * mesh.vatHeight * 4);
  });

  it('stands at the feet and reaches about human height', () => {
    const rest = poseAt('idle', 0);
    // Every idle frame sits on the ground with the head near 1.77 m.
    expect(rest.drop).toBeCloseTo(0, 6);
    let maxY = 0;
    let minY = Infinity;
    for (let v = 0; v < mesh.vertexCount; v += 1) {
      // First frame of idle: row 0, two texels per vertex.
      const y = mesh.vat[v * 8 + 1]!;
      maxY = Math.max(maxY, y);
      minY = Math.min(minY, y);
    }
    expect(minY).toBeGreaterThanOrEqual(-0.02);
    expect(maxY).toBeGreaterThan(1.6);
    expect(maxY).toBeLessThan(1.9);
  });

  it('lowers the body when sitting and lying', () => {
    const stand = poseAt('idle', 0);
    const sit = poseAt('sit', 0);
    const sleep = poseAt('sleep', 0);
    expect(sit.drop).toBeLessThan(stand.drop - 0.3);
    expect(sleep.lean).toBeLessThan(-1.2);
  });

  it('walks with opposite limbs leading', () => {
    const p = poseAt('walk', 0);
    expect(Math.sign(p.legLX)).toBe(-Math.sign(p.legRX));
    expect(Math.sign(p.armLX)).toBe(-Math.sign(p.armRX));
    expect(Math.abs(p.legLX)).toBeGreaterThan(0.4);
  });

  it('bakes a different body position per clip frame', () => {
    const stride = mesh.vatWidth * 4; // one row's floats
    const walkRow = HUMAN_CLIPS.indexOf('walk') * 16;
    // The pelvis sits still through the swing; a shoe travels with the leg.
    const legOffset = (mesh.vertexCount - 1) * 8;
    const legStart = mesh.vat.subarray(
      walkRow * stride + legOffset,
      walkRow * stride + legOffset + 8,
    );
    const legMid = mesh.vat.subarray(
      (walkRow + 8) * stride + legOffset,
      (walkRow + 8) * stride + legOffset + 8,
    );
    expect(Array.from(legStart)).not.toEqual(Array.from(legMid));
  });
});
