// The action schema the LLM must answer with, and the validator that guards
// every reply (instruction.md step 6.4, CLAUDE.md §2 rule 3). Nothing the model
// returns is ever executed unchecked: an invalid reply is rejected with a reason
// and the caller falls back to the utility AI.
//
// Two shapes are allowed:
//   { "action": { "kind": "...", "targetId": "..." } }        a single decision
//   { "plan": [ { "startHour": 8, "endHour": 10, "kind": "work" } ],
//     "note": "..." }                                        a day plan (step 6.6)
//
// A plan block names only a kind: the sim resolves where to go, so a plan can
// never be rejected for a bad object or a bad graph node.
//
// Whatever the shape, every kind must be in the fixed ACTION_KINDS list and every
// target id must exist in the world's registries.

import { ACTION_KINDS, offerFor } from '../sim/actions.ts';
import type { ActionKind } from '../sim/actions.ts';

export type RejectReason =
  | 'not_json'
  | 'not_object'
  | 'no_action'
  | 'unknown_kind'
  | 'target_not_string'
  | 'unknown_target'
  | 'travel_target_not_node'
  | 'object_target_wrong_offer'
  | 'bad_time'
  | 'overlap'
  | 'empty_plan'
  | 'plan_too_long'
  | 'bad_note'
  | 'car_not_here';

export interface Rejected {
  ok: false;
  reason: RejectReason;
  message: string;
}

export interface ValidDecision {
  ok: true;
  shape: 'action';
  request: { kind: ActionKind; targetId?: string };
}

export interface ValidPlanBlock {
  startHour: number;
  endHour: number;
  label?: string;
  request: { kind: ActionKind; targetId?: string };
}

export interface ValidPlan {
  ok: true;
  shape: 'plan';
  blocks: ValidPlanBlock[];
  note?: string;
}

export type ValidationResult = ValidDecision | ValidPlan | Rejected;

/** What the model may target: the world as the sim knows it. */
export interface TargetWorld {
  /** Walk-graph node ids the character may travel to. */
  graphNodes: ReadonlySet<string>;
  /** Smart object ids, with the offers each one advertises. */
  objectOffers: ReadonlyMap<string, readonly string[]>;
  /** Required when `kind === 'talk_to'`: known person ids. */
  people?: ReadonlySet<string>;
  /**
   * Optional live check for `drive_to` (step F.4 rule 3): true while the car is
   * where the character can walk to it. Omitted means "always allowed", which
   * keeps the old validator tests and non-car callers unchanged.
   */
  carAvailable?: () => boolean;
}

const MAX_PLAN_BLOCKS = 12;
const MAX_NOTE_CHARS = 240;

/**
 * The response contract, in the small JSON-Schema subset a model can follow.
 * The validator enforces it; the prompt shows a short example instead of this
 * whole object (it cost 208 tokens of a 1500-token budget on every call, step
 * 12.5). Keep the two in sync if either shape changes.
 */
export const RESPONSE_SCHEMA = {
  type: 'object',
  description: 'Exactly one of action or plan.',
  properties: {
    action: {
      type: 'object',
      properties: {
        kind: { enum: ACTION_KINDS },
        targetId: { type: 'string', description: 'a real id from the prompt' },
      },
      required: ['kind'],
    },
    plan: {
      type: 'array',
      maxItems: MAX_PLAN_BLOCKS,
      items: {
        type: 'object',
        properties: {
          startHour: { type: 'number', minimum: 0, maximum: 48 },
          endHour: { type: 'number', minimum: 0, maximum: 48 },
          kind: { enum: ACTION_KINDS },
          label: { type: 'string' },
        },
        required: ['startHour', 'endHour', 'kind'],
      },
    },
    note: { type: 'string', maxLength: MAX_NOTE_CHARS },
  },
} as const;

/** Strip ``` / ```json fences and surrounding whitespace; return the inner text. */
export function stripCodeFences(text: string): string {
  let trimmed = text.trim();
  const fence = /^```(?:json|JSON)?\s*([\s\S]*?)\s*```$/;
  const match = fence.exec(trimmed);
  if (match?.[1] !== undefined) trimmed = match[1].trim();
  // A model sometimes prefixes a sentence; take the first {...} or [...] block.
  const first = trimmed.indexOf('{');
  const firstArray = trimmed.indexOf('[');
  const start =
    first < 0 ? firstArray : firstArray < 0 ? first : Math.min(first, firstArray);
  if (start > 0) {
    const lastBrace = trimmed.lastIndexOf('}');
    const lastBracket = trimmed.lastIndexOf(']');
    const end = Math.max(lastBrace, lastBracket);
    if (end > start) trimmed = trimmed.slice(start, end + 1);
  }
  return trimmed.trim();
}

/** Parse JSON out of a model reply, tolerating fences; null when unparseable. */
export function parseModelJson(text: string): unknown {
  const candidate = stripCodeFences(text);
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The fixed-kind check both shapes use. */
function validateKind(raw: unknown): { ok: true; kind: ActionKind } | Rejected {
  if (typeof raw !== 'string' || !(ACTION_KINDS as readonly string[]).includes(raw)) {
    return {
      ok: false,
      reason: 'unknown_kind',
      message: `unknown action kind ${JSON.stringify(raw)}`,
    };
  }
  return { ok: true, kind: raw as ActionKind };
}

/** Check one request against the fixed kinds and the world's real ids. */
function validateRequest(
  raw: unknown,
  world: TargetWorld,
): { ok: true; request: { kind: ActionKind; targetId?: string } } | Rejected {
  if (!isRecord(raw))
    return { ok: false, reason: 'not_object', message: 'action is not an object' };
  const kindResult = validateKind(raw.kind);
  if (!kindResult.ok) return kindResult;
  const typedKind = kindResult.kind;
  const needsTarget = typedKind !== 'wait';
  const targetId = raw.targetId;

  if (targetId === undefined || targetId === null) {
    if (needsTarget) {
      return {
        ok: false,
        reason: 'target_not_string',
        message: `${typedKind} needs a targetId`,
      };
    }
    return { ok: true, request: { kind: typedKind } };
  }
  if (typeof targetId !== 'string') {
    return {
      ok: false,
      reason: 'target_not_string',
      message: 'targetId is not a string',
    };
  }

  if (typedKind === 'go_to' || typedKind === 'drive_to') {
    if (!world.graphNodes.has(targetId)) {
      return {
        ok: false,
        reason: 'travel_target_not_node',
        message: `no graph node ${targetId}`,
      };
    }
    // The car is only a car while it is where the character can use it
    // (step F.4 rule 3): a `drive_to` with the car left elsewhere is refused.
    if (typedKind === 'drive_to' && world.carAvailable && !world.carAvailable()) {
      return {
        ok: false,
        reason: 'car_not_here',
        message: 'the car is not here',
      };
    }
    return { ok: true, request: { kind: typedKind, targetId } };
  }
  if (typedKind === 'talk_to') {
    if (!world.people || !world.people.has(targetId)) {
      return { ok: false, reason: 'unknown_target', message: `no person ${targetId}` };
    }
    return { ok: true, request: { kind: typedKind, targetId } };
  }

  // Object actions: the id must exist and the object must advertise the offer.
  const offers = world.objectOffers.get(targetId);
  if (!offers) {
    return { ok: false, reason: 'unknown_target', message: `no object ${targetId}` };
  }
  if (!offerFor(typedKind)) {
    return {
      ok: false,
      reason: 'object_target_wrong_offer',
      message: `no object serves ${typedKind}`,
    };
  }
  const offer = offerFor(typedKind) as string;
  if (!offers.includes(offer)) {
    return {
      ok: false,
      reason: 'object_target_wrong_offer',
      message: `${targetId} does not offer ${offer}`,
    };
  }
  return { ok: true, request: { kind: typedKind, targetId } };
}

function validHour(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 48;
}

/** Start/end blocks must not overlap; a block may end after midnight (≤ 48). */
function blocksOverlap(blocks: ValidPlanBlock[]): boolean {
  const sorted = [...blocks].sort((a, b) => a.startHour - b.startHour);
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (cur.startHour < prev.endHour) return true;
  }
  return false;
}

/**
 * Validate one model reply. Never throws: every rejection carries a reason the
 * caller can log and use to decide between fallback and a prompt retry.
 */
export function validateReply(text: string, world: TargetWorld): ValidationResult {
  const json = parseModelJson(text);
  if (json === null)
    return { ok: false, reason: 'not_json', message: 'reply is not JSON' };
  if (!isRecord(json))
    return { ok: false, reason: 'not_object', message: 'reply is not an object' };

  const hasAction = 'action' in json;
  const hasPlan = 'plan' in json;
  if (!hasAction && !hasPlan) {
    return {
      ok: false,
      reason: 'no_action',
      message: 'reply has neither action nor plan',
    };
  }
  if (hasAction && hasPlan) {
    return { ok: false, reason: 'no_action', message: 'reply has both action and plan' };
  }

  if (hasAction) {
    const result = validateRequest(json.action, world);
    return result.ok ? { ok: true, shape: 'action', request: result.request } : result;
  }

  const plan = json.plan;
  if (!Array.isArray(plan) || plan.length === 0) {
    return { ok: false, reason: 'empty_plan', message: 'plan is empty or not an array' };
  }
  if (plan.length > MAX_PLAN_BLOCKS) {
    return {
      ok: false,
      reason: 'plan_too_long',
      message: `plan has ${plan.length} blocks, max ${MAX_PLAN_BLOCKS}`,
    };
  }
  let note: string | undefined;
  if (json.note !== undefined) {
    if (typeof json.note !== 'string') {
      return { ok: false, reason: 'bad_note', message: 'note is not a string' };
    }
    note = json.note.slice(0, MAX_NOTE_CHARS);
  }

  const blocks: ValidPlanBlock[] = [];
  for (const [index, raw] of plan.entries()) {
    if (!isRecord(raw)) {
      return {
        ok: false,
        reason: 'not_object',
        message: `plan[${index}] is not an object`,
      };
    }
    const startHour = raw.startHour;
    const endHour = raw.endHour;
    if (!validHour(startHour) || !validHour(endHour) || endHour <= startHour) {
      return {
        ok: false,
        reason: 'bad_time',
        message: `plan[${index}] has a bad time window`,
      };
    }
    // A block is only a kind: the sim chooses the object, so the planner cannot
    // name a coffee machine for "work" (step 6.6 measured exactly that).
    const kindResult = validateKind(raw.kind);
    if (!kindResult.ok) return kindResult;
    const label = typeof raw.label === 'string' ? raw.label.slice(0, 40) : undefined;
    blocks.push({
      startHour,
      endHour,
      ...(label === undefined ? {} : { label }),
      request: { kind: kindResult.kind },
    });
  }
  if (blocksOverlap(blocks)) {
    return { ok: false, reason: 'overlap', message: 'two plan blocks overlap' };
  }
  return { ok: true, shape: 'plan', blocks, ...(note === undefined ? {} : { note }) };
}

/** True when the reply validated to an actionable request. */
export function isUsable(result: ValidationResult): result is ValidDecision | ValidPlan {
  return result.ok;
}
