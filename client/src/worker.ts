// Sim worker. Runs the clock at a fixed real-time tick rate and posts a
// SimState to the client each tick. No DOM, no Three.js.
import { SimClock } from '../../sim/clock.ts';
import { computeState } from '../../sim/state.ts';

const clock = new SimClock({ startMinutes: 7 * 60 });
// One tick interval at TICKS_PER_SECOND = 6 ticks/s (~166.7 ms).

let lastTime = performance.now();
let tick = 0;

function step(): void {
  const now = performance.now();
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  const ticksRun = clock.advance(dt);
  if (ticksRun > 0) {
    tick += ticksRun;
    postMessage(computeState(clock, tick));
  }

  // Poll at ~60 Hz so we catch each sim tick promptly.
  setTimeout(step, 16);
}

setTimeout(step, 16);
