// Shared sim state types. Headless-safe: no Three.js, no DOM.
//
// The worker computes a SimState each tick and posts it to the client. The
// client interpolates between the last two states for smooth 60 fps rendering.

import type { Season, SimClock } from './clock.ts';
import type { ActionKind } from './actions.ts';
import type { ActionRecord } from './action-log.ts';
import type { Needs } from './needs.ts';
import type { CarSnapshot } from './traffic.ts';
import type { PlayerCarView } from './car.ts';
import type { WalkerSnapshot } from './walker.ts';
import type { DogState } from './dog.ts';
import type { CrowdState } from './crowd.ts';
import type { PedestrianState } from './pedestrians.ts';
import type { AnimalState } from './animals.ts';
import type { WeatherState } from './weather.ts';
import type { SchoolBusState, SchoolPhase } from './school.ts';
import type { AirportPlaneState } from './airport.ts';
/** What the character is doing right now, for the renderer (Step 3.6). */
export interface ActionState {
  kind: ActionKind;
  /** Graph node, smart object or person the action targets. */
  targetId?: string;
}

export interface CharacterState {
  x: number;
  y: number;
  z: number;
  /** Radians about Y; atan2(dx, dz) so a +Z-facing body points along travel. */
  heading: number;
  moving: boolean;
}

/** Today's plan, as the brain inspector shows it (step 6.6/6.9). */
export interface PlanState {
  source: 'llm' | 'fallback';
  /** Why the fallback routine is in use, when it is. */
  reason?: string;
  blocks?: readonly {
    startHour: number;
    endHour: number;
    label: string;
    kind: ActionKind;
  }[];
}

/** Last night's reflection (step 7.5), for the brain inspector. */
export interface ReflectionState {
  source: 'llm' | 'fallback';
  /** Higher-level beliefs the character formed, when the LLM answered. */
  beliefs: readonly string[];
  /** Why there are no beliefs, when there are none. */
  reason?: string;
}

/** Trigger-mind counters, for the debug UI and the budget proof (step 6.7). */
export interface MindState {
  calls: number;
  cacheHits: number;
  budgetSkips: number;
  declines: number;
  perGameHour: number;
  usedThisHour: number;
  /** Calls the watchdog abandoned (step 6.8). Non-zero = fallback used. */
  fallbacks?: number;
  /** One line naming the last fallback, for the debug UI. */
  lastFallback?: string;
  /** The last trigger handled, for the brain inspector (step 6.9). */
  lastTrigger?: string;
}

/** The last LLM exchange, posted only when it changes (step 6.9). */
export interface BrainExchange {
  /** The exact prompt sent (or that would have been sent). */
  prompt: string;
  /** The raw reply; empty when the call failed before answering. */
  response: string;
  /** Why the mind woke, for the inspector's headline. */
  trigger?: string;
}

/** The last run-in with a named person (step 8.4), for the life log. */
export interface EncounterState {
  /** Monotonic per session, so a feed only appends a line once. */
  seq: number;
  npcId: string;
  name: string;
  /** HH:MM the meeting happened. */
  at: string;
  /** Where it happened, when it happened near a known place. */
  place?: string;
}

/** One conversation with a named person (step 8.5), for the bubble and the log. */
export interface DialogueState {
  /** Monotonic per session, so a feed only draws a conversation once. */
  seq: number;
  npcId: string;
  name: string;
  /** HH:MM it happened. */
  at: string;
  source: 'llm' | 'fallback';
  lines: readonly { who: 'alex' | 'them'; text: string }[];
}

/** One random life event (step 10.6), for the life log. */
export interface EventState {
  /** Monotonic per session, so a feed only appends a line once. */
  seq: number;
  /** HH:MM it happened. */
  at: string;
  text: string;
}

/** One Tier-2 person's body, for the renderer (step 8.2). */
export interface NpcState {
  id: string;
  name: string;
  x: number;
  z: number;
  heading: number;
  moving: boolean;
  /** What they are doing, so the renderer can pose them (sleeping, sitting…). */
  action?: ActionKind;
}

export interface SimState {
  tick: number;
  totalSeconds: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Monday
  season: Season;
  speed: number;
  character: CharacterState;
  /** Null when the character is idle with nothing worth doing. */
  action: ActionState | null;
  /** Current need values, for the needs panel (Step 3.7). */
  needs?: Needs;
  /** Action log so far, for the life log (Step 3.7). */
  history?: readonly ActionRecord[];
  /**
   * Absolute index of `history[0]` in the log's whole life (step 13.1). The log
   * is trimmed as the game runs, so the client counts in absolute terms.
   */
  historyBase?: number;
  /** How many action records the log has ever held. */
  historyTotal?: number;
  /** Meals in the pantry (Step 4.3). */
  foodStock?: number;
  /** Real currency and what is owed (Step 4.5). */
  cash?: number;
  debt?: number;
  /** Rule-based traffic positions (Step 5.2). */
  cars?: readonly CarSnapshot[];
  /** The player's own car, parked or driving (Step 5.4). */
  playerCar?: PlayerCarView;
  /** Today's plan and where it came from (Step 6.6). */
  plan?: PlanState;
  /** Trigger-mind counters (Step 6.7). */
  mind?: MindState;
  /** The last LLM prompt/reply, for the brain inspector (Step 6.9). */
  brain?: BrainExchange;
  /** Last night's beliefs (Step 7.5). */
  reflection?: ReflectionState;
  /** The named town people and where they stand (Step 8.2). */
  npcs?: readonly NpcState[];
  /** Meetings with named people so far this session, newest last (Step 8.4). */
  encounters?: readonly EncounterState[];
  /** The latest conversation, shown as a bubble (Step 8.5). */
  dialogue?: DialogueState;
  /** The latest random life event (10.6), for the life log. */
  event?: EventState;
  /** Biscuit the dog and what he is up to (Step 8.7). */
  dog?: DogState;
  /** Crowd numbers per local place, and the bodies drawn near Alex (9.1). */
  crowd?: CrowdState;
  /** Tier-3 pedestrians walking the streets near Alex (9.2). */
  pedestrians?: readonly PedestrianState[];
  /** Tier-4 birds, ducks, cats and deer (9.4). */
  animals?: readonly AnimalState[];
  /** Sky, fog and precipitation (9.5). */
  weather?: WeatherState;
  /** What part of the school day it is, and where the school bus is (10.2). */
  school?: { phase: SchoolPhase; bus: SchoolBusState };
  /** Aircraft on the ground at the airport right now (10.3). */
  planes?: readonly AirportPlaneState[];
}

// The character's body comes from the Walker (which walked an A* path) or the
// agent's current position. The clock supplies time and speed.
export function computeState(
  clock: SimClock,
  tick: number,
  body: WalkerSnapshot,
  action: ActionState | null = null,
  needs?: Needs,
  history?: readonly ActionRecord[],
  foodStock?: number,
  ledger?: { cash: number; debt: number },
  cars?: readonly CarSnapshot[],
  playerCar?: PlayerCarView,
  plan?: PlanState,
  mind?: MindState,
  brain?: BrainExchange,
  reflection?: ReflectionState,
  npcs?: readonly NpcState[],
  encounters?: readonly EncounterState[],
  dialogue?: DialogueState,
  dog?: DogState,
  crowd?: CrowdState,
  pedestrians?: readonly PedestrianState[],
  animals?: readonly AnimalState[],
  weather?: WeatherState,
  school?: { phase: SchoolPhase; bus: SchoolBusState },
  planes?: readonly AirportPlaneState[],
  event?: EventState,
  historyBase?: number,
  historyTotal?: number,
): SimState {
  const s = clock.state;
  return {
    tick,
    totalSeconds: clock.totalSecondsElapsed,
    hour: s.hour,
    minute: s.minute,
    second: s.second,
    weekday: s.weekday,
    season: s.season,
    speed: s.speed,
    character: {
      x: body.x,
      y: 0,
      z: body.z,
      heading: body.heading,
      moving: body.moving,
    },
    action,
    ...(needs ? { needs } : {}),
    ...(history ? { history } : {}),
    ...(historyBase === undefined ? {} : { historyBase }),
    ...(historyTotal === undefined ? {} : { historyTotal }),
    ...(foodStock === undefined ? {} : { foodStock }),
    ...(ledger ? { cash: ledger.cash, debt: ledger.debt } : {}),
    ...(cars ? { cars } : {}),
    ...(playerCar ? { playerCar } : {}),
    ...(plan ? { plan } : {}),
    ...(mind ? { mind } : {}),
    ...(brain ? { brain } : {}),
    ...(reflection ? { reflection } : {}),
    ...(npcs ? { npcs } : {}),
    ...(encounters ? { encounters } : {}),
    ...(dialogue ? { dialogue } : {}),
    ...(dog ? { dog } : {}),
    ...(crowd ? { crowd } : {}),
    ...(pedestrians ? { pedestrians } : {}),
    ...(animals ? { animals } : {}),
    ...(weather ? { weather } : {}),
    ...(school ? { school } : {}),
    ...(planes ? { planes } : {}),
    ...(event ? { event } : {}),
  };
}
