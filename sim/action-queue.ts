// FIFO queue of actions the character has been told to do. The utility AI
// enqueues a request; the agent (sim/agent.ts) starts the next one when the
// current action finishes. No DOM, no Three.js.

import type { ActionRequest } from './actions.ts';

export class ActionQueue {
  private readonly list: ActionRequest[] = [];

  /** The queued requests, oldest first (step 7.6 saves the queued mind calls). */
  get items(): readonly ActionRequest[] {
    return this.list;
  }

  enqueue(request: ActionRequest): void {
    this.list.push(request);
  }

  get size(): number {
    return this.list.length;
  }

  /** Remove and return the next request, or undefined when empty. */
  shift(): ActionRequest | undefined {
    return this.list.shift();
  }

  clear(): void {
    this.list.length = 0;
  }
}
