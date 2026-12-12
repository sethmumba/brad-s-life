// Relationships with the named town people (instruction.md step 8.3). A score
// on -100..100 plus a short note history, changed only by interactions. The sim
// owns the arithmetic; the server only persists what the sim produced, keyed by
// `life_id` so a new game starts with everyone a stranger.
//
// No DOM, no Three.js: headless, testable, and shared by the worker, the
// encounter layer (step 8.4) and the dialogue prompt (step 8.5).

export type InteractionKind = 'greet' | 'chat' | 'favour' | 'argument';

/** What each kind of interaction does to a score, and the note it leaves. */
export const INTERACTIONS: Record<InteractionKind, { delta: number; note: string }> = {
  greet: { delta: 2, note: 'said hello' },
  chat: { delta: 5, note: 'had a chat' },
  favour: { delta: 8, note: 'did them a favour' },
  argument: { delta: -10, note: 'had an argument' },
};

export const MIN_RELATIONSHIP = -100;
export const MAX_RELATIONSHIP = 100;
/** Notes are short hints for prompts, so only the newest few are kept. */
export const MAX_RELATIONSHIP_NOTES = 20;
export const MAX_RELATIONSHIP_NOTE = 120;

export interface Relationship {
  /** The NPC this score is about (`npc_mother`, …). */
  npcId: string;
  /** -100 (rival) … 100 (close). 0 is a stranger. */
  score: number;
  /** Newest last. */
  notes: readonly string[];
  /** Epoch ms of the last interaction. */
  lastAt: number;
}

export function clampRelationship(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.min(MAX_RELATIONSHIP, Math.max(MIN_RELATIONSHIP, Math.round(score)));
}

/** A fresh relationship, optionally warmer than a stranger (mother, friend…). */
export function newRelationship(npcId: string, startScore = 0): Relationship {
  return { npcId, score: clampRelationship(startScore), notes: [], lastAt: 0 };
}

/**
 * Apply one interaction and return a new relationship. Pure: the caller decides
 * when to store it, so a replay or a test is deterministic.
 */
export function applyInteraction(
  relationship: Relationship,
  kind: InteractionKind,
  at: number,
): Relationship {
  const rule = INTERACTIONS[kind];
  if (!rule) throw new TypeError(`unknown interaction: ${String(kind)}`);
  const notes = [...relationship.notes, rule.note].slice(-MAX_RELATIONSHIP_NOTES);
  return {
    npcId: relationship.npcId,
    score: clampRelationship(relationship.score + rule.delta),
    notes,
    lastAt: Math.max(relationship.lastAt, Math.trunc(at)),
  };
}

/** One word for a score, for a prompt, a label or a test. */
export function describeRelationship(score: number): string {
  const value = clampRelationship(score);
  if (value <= -40) return 'rival';
  if (value <= -10) return 'strained';
  if (value >= 60) return 'close';
  if (value >= 25) return 'friend';
  if (value >= 5) return 'friendly';
  return 'stranger';
}

/** Validate a relationship note from outside the sim (a prompt or a stored row). */
export function normaliseRelationshipNote(note: unknown): string {
  if (typeof note !== 'string') throw new TypeError('relationship note must be text');
  const text = note.trim();
  if (!text) throw new TypeError('relationship note is empty');
  if (text.length > MAX_RELATIONSHIP_NOTE) throw new TypeError('relationship note is too long');
  return text;
}
