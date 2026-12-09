// Headless entry point. Runs the sim clock with no renderer, for smoke checks.
import { SimClock, WEEKDAYS } from './clock.ts';

const clock = new SimClock({ startMinutes: 7 * 60 });
const SECONDS_PER_DAY = 24 * 60 * 60;

// One game day at 20x: 24 real minutes / 20 = 72 real seconds, simulated here
// in 1/6 s steps so the run is instant and deterministic.
const ticksPerDay = SECONDS_PER_DAY / (10 * 20);
clock.setSpeed(20);
for (let i = 0; i < ticksPerDay; i += 1) clock.tick();

const s = clock.state;
console.log(
  `lifesim clock: year ${s.year}, day ${s.dayOfYear} (${WEEKDAYS[s.weekday]}), ` +
    `${clock.formatTime()}, ${s.season}`,
);
