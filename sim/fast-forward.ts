// Headless fast-forward (instruction.md step 7.6): run a seeded life in Node,
// with the LLM off (so it is fully deterministic), and prove the same seed
// gives the same first day. Optionally save the run and resume it, so the
// save/load round trip is checked without the browser.
//
// Usage:
//   node sim/fast-forward.ts [--seed 1] [--days 1] [--save out.json]
// Prints a one-line digest per day (actions + wallet + needs) that two runs
// with the same seed must match exactly.

import { CharacterAgent } from './agent.ts';
import type { AgentWorld } from './agent.ts';
import { SimClock, GAME_SECONDS_PER_TICK } from './clock.ts';
import { MemoryWatcher } from './memory-events.ts';
import { NEED_START } from './needs.ts';
import { createRng } from './rng.ts';
import { createWorld } from './world.ts';
import { normaliseSave, snapshotLife, restoreLife } from './save.ts';

/** 20× speed, 200 game seconds a tick: one game day is 432 ticks. */
const SPEED = 20;
const GAME_SECONDS_PER_STEP = GAME_SECONDS_PER_TICK * SPEED;
const SECONDS_PER_DAY = 24 * 60 * 60;

interface RunResult {
  lines: string[];
  agent: CharacterAgent;
  clock: SimClock;
}

function parseArgs(argv: readonly string[]): { seed: number; days: number; save: string | null } {
  let seed = 1;
  let days = 1;
  let save: string | null = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--seed' && next !== undefined) seed = Number(next);
    if (arg === '--days' && next !== undefined) days = Number(next);
    if (arg === '--save' && next !== undefined) save = next;
  }
  if (!Number.isInteger(seed)) throw new Error('seed must be a whole number');
  if (!Number.isInteger(days) || days < 1) throw new Error('days must be a positive whole number');
  return { seed, days, save };
}

/** A fresh seeded life: the clock starts at 06:00 (jittered by the seed) and
 * the agent by the front door. The seed is the only source of variation, so a
 * repeated run with the same seed must replay the day exactly. */
function startLife(seed: number): { clock: SimClock; agent: CharacterAgent } {
  const jitterMinutes = Math.floor(createRng(seed)() * 30);
  const clock = new SimClock({ startMinutes: 6 * 60 + jitterMinutes });
  clock.setSpeed(SPEED as 20);
  const agent = new CharacterAgent({ ...NEED_START, hunger: 60, energy: 70 }, { x: -46, z: -13 });
  return { clock, agent };
}

/** One seeded day: clock + utility-AI agent + memory watcher, no LLM. */
function runDays(seed: number, days: number, resume?: ReturnType<typeof restoreLife>): RunResult {
  const world = createWorld();
  const built = resume ?? { ...startLife(seed) };
  const { clock, agent } = built;
  const watcher = new MemoryWatcher();
  const w: AgentWorld = {
    registry: world.registry,
    graph: world.graph,
    clock: clock.state,
    locations: world.locations,
  };
  const lines: string[] = [];
  const start = clock.state.dayOfYear;
  for (let d = 0; d < days; d += 1) {
    // The action log is trimmed as it grows (step 13.1), so the day's actions
    // are counted with the log's absolute counter, not its length.
    const before = agent.log.count;
    for (let t = 0; t < SECONDS_PER_DAY / GAME_SECONDS_PER_STEP; t += 1) {
      clock.tick();
      w.clock = clock.state;
      agent.tick(GAME_SECONDS_PER_STEP / 60, w);
      watcher.observe({
        now: clock.totalSecondsElapsed * 1000,
        clock: clock.state,
        needs: agent.needs,
        cash: agent.ledger.cash,
        foodStock: agent.foodStock,
        history: agent.history,
        historyBase: agent.log.oldestIndex,
        historyTotal: agent.log.count,
        ...(agent.ledger.rentDay === undefined ? {} : { rentDay: agent.ledger.rentDay }),
      });
    }
    // Only the actions of THIS day, so a resumed life's first day is comparable
    // to the matching day of a continuous run.
    const dayActions = agent.log.since(before).records;
    const kinds = dayActions.map((r) => `${r.at}:${r.kind}`).join(',');
    lines.push(
      `day ${start + d}: actions ${dayActions.length} [${kinds}] ` +
        `cash ${agent.ledger.cash.toFixed(0)} debt ${agent.ledger.debt.toFixed(0)} ` +
        `hunger ${agent.needs.hunger.toFixed(0)} energy ${agent.needs.energy.toFixed(0)}`,
    );
  }
  return { lines, agent, clock };
}

/** Everything the "same seed, same first day" proof compares. */
export function digest(result: RunResult): string {
  return result.lines.join('\n');
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('sim/fast-forward.ts');
if (isMain) {
  const { seed, days, save } = parseArgs(process.argv.slice(2));
  // Run the same seed twice: the digest must be identical (the step's proof).
  const a = runDays(seed, days);
  const b = runDays(seed, days);
  for (const line of a.lines) console.log(line);
  const same = digest(a) === digest(b);
  console.log(`seed ${seed}: same first ${days} day(s) on a repeat run: ${same ? 'yes' : 'NO'}`);
  if (!same) process.exitCode = 1;

  if (save) {
    const saved = snapshotLife({
      lifeId: `life-${seed}`,
      seed,
      clock: a.clock,
      agent: a.agent,
      carBay: 'park_home',
      savedAt: Date.now(),
    });
    const json = JSON.stringify(saved);
    // Round trip through the same validator the server and worker use.
    const restored = restoreLife(normaliseSave(JSON.parse(json)));
    const resumed = runDays(seed, 1, restored);
    // A continuous run of one more day, compared at the matching day boundary.
    const continued = runDays(seed, days + 1);
    const lastResumed = resumed.lines[0];
    const lastContinued = continued.lines[days];
    console.log(`resumed from save matches a continuous run: ${lastResumed === lastContinued ? 'yes' : 'NO'}`);
    if (lastResumed !== lastContinued) process.exitCode = 1;
    if (save !== '-') {
      const { writeFileSync } = await import('node:fs');
      writeFileSync(save, json);
      console.log(`save written: ${save}`);
    }
  }
}
