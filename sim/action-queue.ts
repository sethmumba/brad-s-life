// FIFO queue of actions the character has been told to do. The utility AI
// enqueues a request; the agent (sim/agent.ts) starts the next one when the
// current action finishes. No DOM, no Three.js.

import type { ActionRequest } from './actions.ts';

export class ActionQueue {
  private readonly items: ActionRequest[] = [];

  enqueue(request: ActionRequest): void {
    this.items.push(request);
  }

  get size(): number {
    return this.items.length;
  }

  /** Remove and return the next request, or undefined when empty. */
  shift(): ActionRequest | undefined {
    return this.items.shift();
  }

  clear(): void {
    this.items.length = 0;
  }
}
