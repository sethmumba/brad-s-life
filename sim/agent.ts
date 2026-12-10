// The main character's body + brain loop. Owns needs, runs one action at a
// time from the queue, and asks the utility AI for the next action when idle.
// No DOM, no Three.js: ticks deterministically headless and in the sim worker.
//
// Object actions need the body within reach, so when the utility AI picks a
// piece of furniture the agent first walks straight to it (beginApproach), then
// retries the same request once it arrives.

import { approachObjectAction, beginAction } from './actions.ts';
import type { ActionContext, ActiveAction, ActionKind, ActionRequest } from './actions.ts';
import type { ClockState } from './clock.ts';
import { ActionQueue } from './action-queue.ts';
import type { Graph } from './graph.ts';
import { advanceNeeds } from './needs.ts';
import type { Needs } from './needs.ts';
import type { SmartObjectRegistry } from './smart-objects.ts';
import { chooseAction } from './utility.ts';
import type { UtilityContext } from './utility.ts';

export interface AgentWorld {
  registry: SmartObjectRegistry;
  graph: Graph;
  clock: ClockState;
}

/** One action start, with the game time it happened at (for the life log). */
export interface ActionRecord {
  at: string; // HH:MM
  kind: ActionKind;
  targetId?: string;
}

export class CharacterAgent {
  readonly needs: Needs;
  readonly queue = new ActionQueue();
  readonly history: ActionRecord[] = [];

  private bodyX: number;
  private bodyZ: number;
  private currentAction: ActiveAction | null = null;
  /** A request that was blocked by distance; retried after the approach walk. */
  private pending: ActionRequest | null = null;

  constructor(needs: Needs, body: { x: number; z: number }) {
    this.needs = needs;
    this.bodyX = body.x;
    this.bodyZ = body.z;
  }

  get current(): ActiveAction | null {
    return this.currentAction;
  }

  get position(): { x: number; z: number } {
    return { x: this.bodyX, z: this.bodyZ };
  }

  /**
   * Advance `gameMinutes` of game time: needs decay, the current action runs,
   * and a new one starts if the character is idle.
   */
  tick(gameMinutes: number, world: AgentWorld): void {
    advanceNeeds(this.needs, gameMinutes / 60);

    if (this.currentAction) {
      this.currentAction.update(gameMinutes);
      const pos = this.currentAction.position;
      if (pos) {
        this.bodyX = pos.x;
        this.bodyZ = pos.z;
      }
      if (!this.currentAction.done) return;
      this.currentAction = null;
    }

    this.startNext(world);
  }

  private context(world: AgentWorld): ActionContext {
    return {
      needs: this.needs,
      registry: world.registry,
      graph: world.graph,
      body: { x: this.bodyX, z: this.bodyZ },
    };
  }

  private utilityContext(world: AgentWorld): UtilityContext {
    return {
      needs: this.needs,
      clock: world.clock,
      body: { x: this.bodyX, z: this.bodyZ },
      registry: world.registry,
    };
  }

  private startNext(world: AgentWorld): void {
    const request =
      this.pending ?? this.queue.shift() ?? chooseAction(this.utilityContext(world));
    if (!request) {
      this.pending = null;
      return; // nothing worth doing yet
    }

    const action = beginAction(request, this.context(world));
    if (action) {
      this.pending = null;
      this.begin(action, world);
      return;
    }

    const approach = request.targetId
      ? approachObjectAction(request.targetId, this.context(world))
      : null;
    if (approach) {
      this.pending = request; // retry once we stand at the object
      this.begin(approach, world);
      return;
    }
    this.pending = null; // cannot run it at all; drop it
  }

  private begin(action: ActiveAction, world: AgentWorld): void {
    action.start();
    this.currentAction = action;
    const { hour, minute } = world.clock;
    this.history.push({
      at: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      kind: action.kind,
      ...(action.targetId === undefined ? {} : { targetId: action.targetId }),
    });
  }
}
