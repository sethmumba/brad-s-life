// Distance LOD for named people (instruction.md step 12.2).
//
// The sim already culls crowds and pedestrians by Alex's distance (steps 9.1,
// 9.2), so those batches never hold a body across the map. Named NPCs are
// different: their simulation runs everywhere, so all of them are drawn even
// when the camera is in the overview. This module drops the ones the camera is
// too far from, with hysteresis so a body at the boundary never flickers.
//
// `planPeople` is pure and headless-tested; the NPC batch calls it per update.
// No Three.js in the maths, so the rule is tested outside a GL context.
//
// `planPeople` is pure and headless-tested; the batches call it per update.
// No Three.js in the maths, so the rule is tested outside a GL context.

export const PEOPLE_FAR_M = 110;
/** Hysteresis band, metres: switch only once clearly past a threshold. */
export const PEOPLE_HYSTERESIS_M = 4;

export type PersonDraw = 'detail' | 'none';

/**
 * Which bodies each batch should draw. `wasDrawn` is the previous decision for
 * the same body, so the threshold gets a hysteresis band: a body already drawn
 * stays drawn until it is clearly past `farM`, and one already dropped comes
 * back only once it is clearly inside `farM`.
 */
export function planPeople(
  distances: readonly number[],
  wasDrawn: readonly boolean[],
  farM = PEOPLE_FAR_M,
): PersonDraw[] {
  const out: PersonDraw[] = new Array(distances.length);
  for (let i = 0; i < distances.length; i += 1) {
    const distance = distances[i]!;
    const was = wasDrawn[i] ?? false;
    const drawn = was ? distance <= farM + PEOPLE_HYSTERESIS_M : distance <= farM - PEOPLE_HYSTERESIS_M;
    out[i] = drawn ? 'detail' : 'none';
  }
  return out;
}
