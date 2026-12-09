// Headless entry point. Runs the clock and the needs model with no renderer, for
// smoke checks and the "needs change over a day" proof.
import { SimClock, WEEKDAYS } from './clock.ts';
import { NEED_START, advanceNeeds } from './needs.ts';

const clock = new SimClock({ startMinutes: 7 * 60 });
const needs = { ...NEED_START };
const SECONDS_PER_DAY = 24 * 60 * 60;

// One game day at 20x, run instantly and deterministically. At 20x one tick is
// 10 game seconds * 20 = 200 game seconds.
clock.setSpeed(20);
const GAME_SECONDS_PER_TICK = 200;
const ticksPerDay = SECONDS_PER_DAY / GAME_SECONDS_PER_TICK;
const ticksPerHour = 3600 / GAME_SECONDS_PER_TICK;
const hoursPerTick = GAME_SECONDS_PER_TICK / 3600;

const sample = (label: string) =>
  console.log(
    `${label}  hunger ${needs.hunger.toFixed(0)}  energy ${needs.energy.toFixed(0)}` +
      `  bladder ${needs.bladder.toFixed(0)}  stress ${needs.stress.toFixed(0)}` +
      `  mood ${needs.mood.toFixed(0)}  health ${needs.health.toFixed(0)}`,
  );

for (let i = 0; i < ticksPerDay; i += 1) {
  if (i % ticksPerHour === 0) sample(clock.formatTime());
  clock.tick();
  advanceNeeds(needs, hoursPerTick);
}

const s = clock.state;
console.log(
  `lifesim clock: year ${s.year}, day ${s.dayOfYear} (${WEEKDAYS[s.weekday]}), ` +
    `${clock.formatTime()}, ${s.season}`,
);
sample('end ');
