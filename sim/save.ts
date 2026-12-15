// A save game (instruction.md step 7.6): one JSON snapshot of a life — the
// clock, the character (body, needs, wallet, action in progress), the car bay,
// and the seed the life was born from. Memories are not copied here: they live
// in the `memories` table under the same `life_id`, so loading a life loads its
// memories too.
//
// Validated at every trust boundary (browser → server → store), like a memory
// row, so a corrupt or hand-edited save cannot crash the sim. No DOM, no
// Three.js: the worker, the headless fast-forward and the tests share it.

import { SPEEDS, SimClock, type Speed } from './clock.ts';
import type { CollisionWorld } from './colliders.ts';
import { NEED_KEYS, type Needs } from './needs.ts';
import type { Ledger } from './money.ts';
import { ACTION_KINDS, type ActionRequest } from './actions.ts';
import { CharacterAgent } from './agent.ts';
import type { AgentSaveState } from './agent.ts';

/** Bump when the shape changes; a save of another version is refused. */
export const SAVE_VERSION = 1;
/** Life ids are the store key, so they stay short and boring. */
export const MAX_LIFE_ID = 128;
/** Upper bound on one snapshot's bytes, checked by the HTTP handler. */
export const MAX_SAVE_BYTES = 128 * 1024;
/** A save never holds more than this many meals. */
export const MAX_FOOD_STOCK = 9999;
/** A save never carries a longer action log or queue than this. */
const MAX_HISTORY = 5000;
const MAX_QUEUE = 500;
/** The action log's absolute counters are whole numbers that do not go backwards. */
const MAX_HISTORY_COUNT = 100_000_000;

export interface SimSave {
  version: number;
  lifeId: string;
  /** Seeded new game: the same seed gives the same life. */
  seed: number;
  /** Game time at the save, in game seconds since the life began. */
  totalSeconds: number;
  /** Clock speed the life was running at. */
  speed: Speed;
  /** Parking bay the car is in (always a bay on load), or null when out. */
  carBay: string | null;
  agent: AgentSaveState;
  /** Epoch ms the save was written (orders saves; not part of the sim). */
  savedAt: number;
}

function numberField(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`save ${name} must be a number`);
  }
  return value;
}

function clampNeed(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/**
 * One of the action log's absolute counters. Absent means the save predates
 * the counters (step 13.1) and the default applies.
 */
function historyCounter(value: unknown, name: string, fallback: number): number {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new TypeError(`save ${name} must be a whole number`);
  }
  if (value > MAX_HISTORY_COUNT) throw new TypeError(`save ${name} is out of range`);
  return value;
}

function requestList(value: unknown, name: string): ActionRequest[] {
  if (!Array.isArray(value) || value.length > MAX_QUEUE) {
    throw new TypeError(`save ${name} must be a short list`);
  }
  return value.map((item) => {
    if (!item || typeof item !== 'object') throw new TypeError(`save ${name} entries are invalid`);
    const request = item as { kind?: unknown; targetId?: unknown };
    if (
      typeof request.kind !== 'string' ||
      !(ACTION_KINDS as readonly string[]).includes(request.kind)
    ) {
      throw new TypeError(`save ${name} entries need a valid kind`);
    }
    if (request.targetId !== undefined && typeof request.targetId !== 'string') {
      throw new TypeError(`save ${name} target id is invalid`);
    }
    return typeof request.targetId === 'string'
      ? { kind: request.kind as ActionRequest['kind'], targetId: request.targetId }
      : { kind: request.kind as ActionRequest['kind'] };
  });
}

/**
 * Validate a save from outside and return a clean copy. Throws `TypeError` on
 * anything malformed; callers turn that into a 400 or a store error.
 */
export function normaliseSave(input: unknown): SimSave {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('save must be an object');
  }
  const raw = input as Record<string, unknown>;
  if (raw.version !== SAVE_VERSION) throw new TypeError('save version is not supported');
  const lifeId = typeof raw.lifeId === 'string' ? raw.lifeId.trim() : '';
  if (!lifeId || lifeId.length > MAX_LIFE_ID) throw new TypeError('save needs a valid life id');
  if (!Number.isInteger(raw.seed)) throw new TypeError('save seed must be a whole number');
  const totalSeconds = numberField(raw.totalSeconds, 'totalSeconds');
  if (totalSeconds < 0) throw new TypeError('save totalSeconds must not be negative');
  if (!SPEEDS.includes(raw.speed as Speed)) throw new TypeError('save speed is not supported');

  const agentRaw = raw.agent as Record<string, unknown> | undefined;
  if (!agentRaw || typeof agentRaw !== 'object') throw new TypeError('save needs an agent');
  const bodyX = numberField(agentRaw.bodyX, 'agent.bodyX');
  const bodyZ = numberField(agentRaw.bodyZ, 'agent.bodyZ');

  const needsRaw = agentRaw.needs as Record<string, unknown> | undefined;
  if (!needsRaw || typeof needsRaw !== 'object') throw new TypeError('save needs needs');
  const needs = {} as Needs;
  for (const key of NEED_KEYS) needs[key] = clampNeed(numberField(needsRaw[key], `needs.${key}`));

  const foodStock = numberField(agentRaw.foodStock, 'foodStock');
  if (foodStock < 0 || foodStock > MAX_FOOD_STOCK) throw new TypeError('save foodStock is out of range');

  const ledgerRaw = agentRaw.ledger as Record<string, unknown> | undefined;
  if (!ledgerRaw || typeof ledgerRaw !== 'object') throw new TypeError('save needs a ledger');
  const cash = numberField(ledgerRaw.cash, 'ledger.cash');
  const debt = numberField(ledgerRaw.debt, 'ledger.debt');
  if (cash < 0 || debt < 0) throw new TypeError('save ledger must not be negative');
  const ledger: Ledger = { cash, debt };
  if (ledgerRaw.rentDay !== undefined && ledgerRaw.rentDay !== null) {
    if (!Number.isInteger(ledgerRaw.rentDay)) throw new TypeError('save ledger.rentDay is invalid');
    ledger.rentDay = ledgerRaw.rentDay as number;
  }

  const history = agentRaw.history;
  if (!Array.isArray(history) || history.length > MAX_HISTORY) {
    throw new TypeError('save history is invalid');
  }
  for (const record of history) {
    if (!record || typeof record !== 'object') throw new TypeError('save history entries are invalid');
    const entry = record as { at?: unknown; kind?: unknown };
    if (typeof entry.at !== 'string' || typeof entry.kind !== 'string') {
      throw new TypeError('save history entries are invalid');
    }
  }

  // The action log's absolute counters (step 13.1). A save from before the
  // counters existed has no base, so it starts at zero and its log is its own
  // whole life.
  const historyBase = historyCounter(agentRaw.historyBase, 'historyBase', 0);
  const historyTotal = historyCounter(
    agentRaw.historyTotal,
    'historyTotal',
    historyBase + history.length,
  );
  if (historyTotal < historyBase + history.length) {
    throw new TypeError('save historyTotal is behind the records it carries');
  }

  // The in-progress action is checked shallowly here; `ActiveAction.restore`
  // reads only the fields it validates, so a bad nested walk cannot crash the
  // sim (worst case the walk ends and the next action starts).
  const action =
    agentRaw.action === null || agentRaw.action === undefined
      ? null
      : typeof agentRaw.action === 'object' &&
          typeof (agentRaw.action as { kind?: unknown }).kind === 'string' &&
          (ACTION_KINDS as readonly string[]).includes(
            (agentRaw.action as { kind: string }).kind,
          )
        ? (agentRaw.action as AgentSaveState['action'])
        : (() => {
            throw new TypeError('save action is invalid');
          })();

  const seed = raw.seed as number;
  const agent: AgentSaveState = {
    bodyX,
    bodyZ,
    needs,
    foodStock: Math.floor(foodStock),
    ledger,
    action,
    pending: agentRaw.pending ? requestList([agentRaw.pending], 'pending')[0]! : null,
    queue: requestList(agentRaw.queue ?? [], 'queue'),
    history: history as AgentSaveState['history'],
    historyBase,
    historyTotal,
  };

  const carBay =
    raw.carBay === null || raw.carBay === undefined
      ? null
      : typeof raw.carBay === 'string' && raw.carBay.trim()
        ? raw.carBay.trim()
        : (() => {
            throw new TypeError('save carBay is invalid');
          })();

  return {
    version: SAVE_VERSION,
    lifeId,
    seed,
    totalSeconds,
    speed: raw.speed as Speed,
    carBay,
    agent,
    savedAt: numberField(raw.savedAt, 'savedAt'),
  };
}

/** Build a save from the live clock + agent (step 7.6). */
export function snapshotLife(input: {
  lifeId: string;
  seed: number;
  clock: SimClock;
  agent: CharacterAgent;
  carBay: string | null;
  savedAt: number;
}): SimSave {
  const agent = input.agent.toSave();
  return {
    version: SAVE_VERSION,
    lifeId: input.lifeId,
    seed: input.seed,
    totalSeconds: input.clock.totalSecondsElapsed,
    speed: input.clock.speed,
    carBay: input.carBay,
    agent,
    savedAt: input.savedAt,
  };
}

/**
 * Rebuild the clock and agent from a save. The caller supplies the same world
 * (smart objects, locations) and optionally a crossing gate; the car and traffic
 * are rebuilt by the worker from `carBay`.
 */
export function restoreLife(
  save: SimSave,
  gate?: (fromNodeId: string, toNodeId: string) => boolean,
  solids?: CollisionWorld,
): { clock: SimClock; agent: CharacterAgent } {
  const clock = new SimClock({ startSeconds: save.totalSeconds });
  clock.setSpeed(save.speed);
  const agent = CharacterAgent.restore(save.agent, gate, solids);
  return { clock, agent };
}
