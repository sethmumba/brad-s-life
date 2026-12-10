// Needs model. No DOM, no Three.js: ticks deterministically headless and in the
// sim worker.
//
// Every need is 0..100 and higher is better, including hunger (100 = full) and
// bladder (100 = no urge). Money shares the scale as "financial security" and
// only moves on transactions, so time alone never changes it. Mood and health
// are derived from the other needs each tick, so they react to a whole day.

export const NEED_KEYS = [
  'hunger',
  'energy',
  'hygiene',
  'social',
  'fun',
  'bladder',
  'stress',
  'mood',
  'health',
  'money',
] as const;

export type NeedKey = (typeof NEED_KEYS)[number];
export type Needs = Record<NeedKey, number>;

/** Basic needs whose emptiness adds stress on top of the ambient rate. */
const BASIC_NEED_KEYS: readonly NeedKey[] = [
  'hunger',
  'energy',
  'hygiene',
  'social',
  'fun',
  'bladder',
];

/** Change per game hour. Negative drains with time. */
export const DECAY_PER_GAME_HOUR: Record<NeedKey, number> = {
  hunger: -4, // 100 → 0 in ~25 h, so three meals a day keeps it healthy
  energy: -4, // ~16 awake hours from full
  hygiene: -2.5,
  social: -3,
  fun: -3.5,
  bladder: -7, // needs a toilet every ~13 h from full
  stress: 0.8, // ambient pressure; unmet basic needs add more
  mood: 0, // derived
  health: 0, // derived
  money: 0, // transactions only
};

/** Sensible starting values for a rested morning. */
export const NEED_START: Needs = {
  hunger: 70,
  energy: 80,
  hygiene: 75,
  social: 60,
  fun: 55,
  bladder: 90,
  stress: 20,
  mood: 0, // set by the first tick
  health: 90,
  money: 40,
};

// Keep the starting state self-consistent: mood is always derived.
NEED_START.mood = moodFrom(NEED_START);

function clamp(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/** Mood from the current needs: basic needs dominate, stress drags it down. */
export function moodFrom(needs: Needs): number {
  let sum = 0;
  for (const key of BASIC_NEED_KEYS) sum += needs[key];
  const basic = sum / BASIC_NEED_KEYS.length;
  return clamp(basic * 0.55 + (100 - needs.stress) * 0.25 + needs.health * 0.2);
}

/**
 * Apply a need-change table in place (action effects). Positive = better.
 * Values clamp to 0..100; mood is left to the caller so a partial action can
 * batch several effects before recomputing it.
 */
export function applyNeedEffects(
  needs: Needs,
  effects: Partial<Record<NeedKey, number>>,
): Needs {
  for (const key of NEED_KEYS) {
    const value = effects[key];
    if (value !== undefined) needs[key] = clamp(needs[key] + value);
  }
  return needs;
}

/**
 * Advance every need by `gameHours` of game time, in place. Mood and health are
 * recomputed from the result, so one call always leaves a self-consistent state.
 */
export function advanceNeeds(needs: Needs, gameHours: number): Needs {
  if (!Number.isFinite(gameHours) || gameHours < 0) {
    throw new Error(`invalid gameHours: ${gameHours}`);
  }
  for (const key of NEED_KEYS) {
    needs[key] = clamp(needs[key] + DECAY_PER_GAME_HOUR[key] * gameHours);
  }

  let urgent = 0;
  for (const key of BASIC_NEED_KEYS) {
    if (needs[key] < 25) urgent += 1;
  }
  needs.stress = clamp(needs.stress + urgent * 0.5 * gameHours);

  // Starving or badly stressed wears the body down.
  if (needs.hunger < 15) needs.health = clamp(needs.health - 1 * gameHours);
  if (needs.stress > 75) needs.health = clamp(needs.health - 0.5 * gameHours);

  needs.mood = moodFrom(needs);
  return needs;
}
