// Encounters (instruction.md step 8.4): Alex and a named person run into each
// other when both are standing near, both are free (no action in progress), and
// it has been a while since they last met. Pure and headless, so the worker and
// the tests agree; the worker turns an encounter into a `talk_to` (which the
// relationship book then warms as a chat) and a life-log line.

/** Both bodies must be this close (metres) for a meeting to count. */
export const ENCOUNTER_RADIUS = 3;
/** No repeat meeting with the same person sooner than this, in game minutes. */
export const ENCOUNTER_COOLDOWN_MINUTES = 120;

const COOLDOWN_SECONDS = ENCOUNTER_COOLDOWN_MINUTES * 60;
const NONE: readonly EncounterEvent[] = [];

/**
 * Can this body look up and say hello? Alex can greet someone from his desk or
 * mid-meal; only sleeping, showering, driving and the toilet truly exclude a
 * meeting. Without this, two people who share a workplace never meet, because
 * each is always busy with their own action.
 */
export function canGreet(action: string | undefined): boolean {
  return (
    action !== 'sleep' &&
    action !== 'shower' &&
    action !== 'drive_to' &&
    action !== 'use_toilet'
  );
}

/** One named person as far as the watcher needs them. */
export interface EncounterPerson {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Awake and not mid-private-or-driven action; see `canGreet`. */
  free: boolean;
}

/** One meeting, for the life log and the worker's pipeline. */
export interface EncounterEvent {
  /** Monotonic per watcher, so a feed reader never replays one. */
  seq: number;
  npcId: string;
  name: string;
  /** Game seconds when it happened. */
  at: number;
  /** Human place name and id, filled in by the caller (rare, so one alloc). */
  placeName?: string;
  placeId?: string;
}

export class EncounterWatcher {
  private seq = 0;
  /** Game seconds of the last meeting per person. */
  private readonly lastAt = new Map<string, number>();

  /**
   * One tick's worth of observation. Returns at most one meeting (the nearest
   * free person) so a crowd cannot greet Alex in the same instant; the next
   * tick can meet someone else.
   */
  observe(
    now: number,
    alex: { x: number; z: number; free: boolean },
    people: readonly EncounterPerson[],
  ): readonly EncounterEvent[] {
    if (!alex.free) return NONE;
    let best: EncounterPerson | null = null;
    let bestDist = ENCOUNTER_RADIUS;
    for (const person of people) {
      if (!person.free) continue;
      const dist = Math.hypot(person.x - alex.x, person.z - alex.z);
      if (dist > bestDist) continue;
      // A tie keeps the earlier person, so the result is deterministic.
      if (best !== null && dist >= bestDist) continue;
      best = person;
      bestDist = dist;
    }
    if (!best) return NONE;

    const last = this.lastAt.get(best.id);
    // A rewind (fresh life without reset) must not block the first meeting.
    if (last !== undefined && now >= last && now - last < COOLDOWN_SECONDS) return NONE;

    this.lastAt.set(best.id, now);
    this.seq += 1;
    return [{ seq: this.seq, npcId: best.id, name: best.name, at: now }];
  }

  /** A new life: forget who was met, but keep `seq` monotonic for feed readers. */
  reset(): void {
    this.lastAt.clear();
  }
}
