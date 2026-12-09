// Sim worker. Runs the clock at a fixed real-time tick rate, advances the
// character along a path, and posts a SimState to the client each tick.
// No DOM, no Three.js.
import { SimClock, type Speed } from '../../sim/clock.ts';
import { createTestMap, nodeId } from '../../sim/map.ts';
import { findPath } from '../../sim/pathfinding.ts';
import { computeState } from '../../sim/state.ts';
import { Walker } from '../../sim/walker.ts';

// Step 2.4 route: walk the long way across the test map, A → B.
const map = createTestMap();
const path = findPath(map.graph, nodeId(-80, -5), nodeId(80, -35));
if (!path) throw new Error('Step 2.4 route is unreachable');
const walker = new Walker(path);

const clock = new SimClock({ startMinutes: 7 * 60 });

let lastTime = performance.now();
let tick = 0;

function post(): void {
  postMessage(computeState(clock, tick, walker.snapshot));
}

function step(): void {
  const now = performance.now();
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  const ticksRun = clock.advance(dt);
  if (ticksRun > 0) {
    // Advance the body once per fixed tick so its speed matches game time.
    for (let i = 0; i < ticksRun; i += 1) walker.tick(clock.speed);
    tick += ticksRun;
    post();
  }

  // Poll at ~60 Hz so we catch each sim tick promptly.
  setTimeout(step, 16);
}

setTimeout(step, 16);

// Accept speed changes from the client. The only message the worker acts on
// is setting the sim speed; this keeps the worker headless-safe and simple.
self.addEventListener('message', (event: MessageEvent<{ speed: number }>) => {
  try {
    clock.setSpeed(event.data.speed as Speed);
    // Re-post now so a pause is reflected immediately (a paused clock runs no
    // ticks, so the step loop would otherwise never send the new speed).
    post();
  } catch {
    // Ignore invalid speed values sent by the client.
  }
});
