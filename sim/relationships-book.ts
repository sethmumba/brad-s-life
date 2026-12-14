// The life's relationships with named people, as the sim keeps them in memory
// (instruction.md step 8.3). Pure arithmetic lives in `relationships.ts`; this
// class just holds one workbook per life and reports what still needs saving.
// No DOM, no Three.js.

import type { ActionRecord } from './action-log.ts';
import {
  applyInteraction,
  describeRelationship,
  newRelationship,
} from './relationships.ts';
import type { InteractionKind, Relationship } from './relationships.ts';

/** Who a life starts out knowing, and how warmly. Unknown ids stay strangers. */
export const STARTING_RELATIONSHIPS: Readonly<Record<string, number>> = {
  npc_mother: 60,
  npc_friend: 45,
  npc_boss: 10,
  // Step 8.6: the rest of the social circle.
  npc_sister: 55,
  npc_rival: -20,
  npc_neighbour: 5,
  npc_walker: 0,
  npc_shopkeeper: 5,
  npc_doctor: 0,
  npc_farmer: 0,
  npc_teacher: 0,
  npc_mailman: 0,
};

export class RelationshipBook {
  private readonly byNpc = new Map<string, Relationship>();
  /** Ids whose score changed since the last `drainChanged()`. */
  private readonly dirty = new Set<string>();

  constructor(startScores: Readonly<Record<string, number>> = STARTING_RELATIONSHIPS) {
    for (const [npcId, score] of Object.entries(startScores)) {
      this.byNpc.set(npcId, newRelationship(npcId, score));
    }
  }

  /** The relationship with one person; a stranger is created on first ask. */
  get(npcId: string): Relationship {
    let relationship = this.byNpc.get(npcId);
    if (!relationship) {
      relationship = newRelationship(npcId);
      this.byNpc.set(npcId, relationship);
    }
    return relationship;
  }

  /** One line for a prompt or a label: "close", "strained", … */
  describe(npcId: string): string {
    return describeRelationship(this.get(npcId).score);
  }

  /** Apply one interaction. Returns the new relationship. */
  interact(npcId: string, kind: InteractionKind, at: number): Relationship {
    const next = applyInteraction(this.get(npcId), kind, at);
    this.byNpc.set(npcId, next);
    this.dirty.add(npcId);
    return next;
  }

  /**
   * Turn the action log's new entries into interactions (step 8.3): a finished
   * `talk_to` warms that person. Returns the new "seen" index, so the caller
   * never replays an entry. Kept here, not in the worker, so a headless day
   * changes scores exactly like the live app.
   *
   * The log is trimmed as it grows (step 13.1), so `from` is an ABSOLUTE index
   * into the log's whole life and `base` is the absolute index of the oldest
   * record still held. A `talk_to` that fell out of the window is gone for
   * good, which is the right trade: a chat older than the window would warm
   * a relationship long after it made sense.
   */
  observeHistory(
    history: readonly ActionRecord[],
    from: number,
    at: number,
    base = 0,
  ): number {
    // The log was replaced or rewound: start again from its oldest record.
    if (from > base + history.length) from = base;
    // A consumer that fell further behind than the window (it should never
    // happen — it runs every tick) starts again at the oldest record the log
    // still holds: the records it missed are gone for good, and a chat older
    // than the window would warm a relationship long after it made sense.
    const start = Math.min(history.length, Math.max(from, base) - base);
    for (let i = start; i < history.length; i += 1) {
      const record = history[i]!;
      if (record.kind === 'talk_to' && record.targetId) this.interact(record.targetId, 'chat', at);
    }
    return base + history.length;
  }

  /** Ids changed since the last drain, then forget them (for the next save). */
  drainChanged(): string[] {
    const ids = [...this.dirty];
    this.dirty.clear();
    return ids;
  }

  /** Put ids back in the dirty set when a write failed, to retry them. */
  markChanged(npcIds: readonly string[]): void {
    for (const id of npcIds) this.dirty.add(id);
  }

  /** Relationships that changed since the last drain, ready to send. */
  changed(): Relationship[] {
    return this.drainChanged().map((id) => this.get(id));
  }

  /** Everything known, strongest first (stable by id on a tie). */
  all(): Relationship[] {
    return [...this.byNpc.values()].sort(
      (a, b) => b.score - a.score || (a.npcId < b.npcId ? -1 : a.npcId > b.npcId ? 1 : 0),
    );
  }

  /** Replace the book from stored rows (a reload); marks nothing as changed. */
  restore(rows: readonly Relationship[]): void {
    this.byNpc.clear();
    this.dirty.clear();
    for (const row of rows) {
      this.byNpc.set(row.npcId, {
        npcId: row.npcId,
        score: row.score,
        notes: [...row.notes],
        lastAt: row.lastAt,
      });
    }
  }

  /** Forget everything and start over from the starter scores (a new game). */
  reset(startScores: Readonly<Record<string, number>> = STARTING_RELATIONSHIPS): void {
    this.byNpc.clear();
    this.dirty.clear();
    for (const [npcId, score] of Object.entries(startScores)) {
      this.byNpc.set(npcId, newRelationship(npcId, score));
      this.dirty.add(npcId);
    }
  }
}
