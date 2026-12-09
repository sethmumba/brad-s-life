// Sim worker. Runs the clock at a fixed real-time tick rate and posts a
// SimState to the client each tick. No DOM, no Three.js.
import { SimClock, type Speed } from '../../sim/clock.ts';
import { computeState } from '../../sim/state.ts';

const clock = new SimClock({ startMinutes: 7 * 60 });

let lastTime = performance.now();
let tick = 0;

function post(): void {
  postMessage(computeState(clock, tick));
}

function step(): void {
  const now = performance.now();
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  const ticksRun = clock.advance(dt);
  if (ticksRun > 0) {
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
