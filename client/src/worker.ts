// Sim worker. Runs the clock at a fixed real-time tick rate, walks the
// character to a clicked point, and posts a SimState to the client each tick.
// No DOM, no Three.js.
import { SimClock, type Speed } from '../../sim/clock.ts';
import { createTestMap } from '../../sim/map.ts';
import { computeState } from '../../sim/state.ts';
import { walkTo } from '../../sim/walker.ts';
import type { Walker, WalkerSnapshot } from '../../sim/walker.ts';

const map = createTestMap();
const clock = new SimClock({ startMinutes: 7 * 60 });

// Start standing on the west end of the north sidewalk.
const START: WalkerSnapshot = { x: -80, z: -5, heading: 0, moving: false };
let body: WalkerSnapshot = START;
let walker: Walker | null = null;

let lastTime = performance.now();
let tick = 0;

function post(): void {
  postMessage(computeState(clock, tick, body));
}

function step(): void {
  const now = performance.now();
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  const ticksRun = clock.advance(dt);
  if (ticksRun > 0) {
    // Advance the body once per fixed tick so its speed matches game time.
    for (let i = 0; i < ticksRun; i += 1) walker?.tick(clock.speed);
    if (walker) body = walker.snapshot;
    tick += ticksRun;
    post();
  }

  // Poll at ~60 Hz so we catch each sim tick promptly.
  setTimeout(step, 16);
}

// Route to a clicked target node. Replaces any current route, starting from
// where the body stands now, so repeated clicks reroute without a snap.
function walkToNode(targetId: string): void {
  walker = walkTo(map.graph, body.x, body.z, targetId) ?? walker;
  post();
}

post();
setTimeout(step, 16);

// The client sends one of two messages: a speed change, or a walk target
// (the node id nearest the clicked ground point). Anything else is ignored.
type ClientMessage = { speed: number } | { walkTo: string };

self.addEventListener('message', (event: MessageEvent<ClientMessage>) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if ('walkTo' in data) {
    if (typeof data.walkTo === 'string') walkToNode(data.walkTo);
    return;
  }
  if ('speed' in data) {
    try {
      clock.setSpeed(data.speed as Speed);
      // Re-post now so a pause is reflected immediately (a paused clock runs no
      // ticks, so the step loop would otherwise never send the new speed).
      post();
    } catch {
      // Ignore invalid speed values sent by the client.
    }
  }
});
