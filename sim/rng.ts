// Seeded randomness for the sim (CLAUDE.md §2.5): one deterministic generator,
// never bare Math.random, so the same seed gives the same run.
//
// Mulberry32: 32-bit state, uniform doubles in [0, 1), tiny and fast. Each
// caller keeps its own instance so one agent's draws never disturb another's.

export type Rng = () => number;

export function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [0, n), for choosing one of n options. */
export function pickIndex(rng: Rng, n: number): number {
  if (!Number.isInteger(n) || n <= 0) throw new Error(`bad pick size: ${n}`);
  return Math.min(n - 1, Math.floor(rng() * n));
}
