## Step 10.6 — Events and surprises

**Goal:** seeded random events (car breakdown, surprise bill, sick day, visitors,
power cut) that trigger a mind decision, so life has surprises the character
responds to.

**Done**

- `sim/events.ts` (new): the event calendar. `eventAt(clock, seed)` is a pure
  function of the game day and one seed (the life seed), with a 34 % chance of
  any event per day, one event an hour from a fixed `SPECS` table. Each kind has
  a window (`fromHour`/`toHour`), one-shot need effects, an optional cash bill
  and a readable line. `carBrokenAt(clock, seed)` keeps the car in the drive for
  the rest of a breakdown day. `applyEvent` changes the needs, charges the bill
  to the ledger and re-derives the security need.
- `sim/agent.ts`: `AgentWorld.carBroken` — a broken car never commutes and never
  starts a `drive_to` (it falls back to the normal walk), so the day is lived on
  foot.
- `mind/triggers.ts`: `eventTrigger(text)` — the `event` trigger kind that was
  declared in step 6.7 now has a producer.
- `client/src/worker.ts`: `checkEvent()` once per tick, guarded by the
  day-of-year, applies the day's event, writes a memory, sets `lastEvent`, and
  wakes `TriggerMind` with the event trigger so the LLM decides what to do. The
  car flag is refreshed each tick and reset on new game / load.
- `sim/state.ts`: `EventState` and `SimState.event`, so the renderer can show it.
- `client/src/life-log.ts`: `describeEvent` and a log line
  (`08:00 Alex: The car would not start`).
- `tests/events.test.ts` (new, 9 tests): same seed + day gives the same event,
  quiet until the event hour then held all day, a fixed 100–160 event days a
  year, every kind used, bill charged with security updated, sick day costs health but
  no money, breakdown keeps the car only that day, and a breakdown day works
  without ever driving.
- `scripts/check-events.mjs` (new): seeds life 12 (a day-1 08:00 breakdown),
  waits for the event in `window.__state.event`, checks the life-log line, and
  photographs it to `shots/events-106.jpg`.

**Verify**

- `npx tsc --noEmit` → clean.
- `npx vitest run` → **71 files, 672 tests passed** (+9).
- `npm run lint` → No issues found. `npm run build` → clean (same >500 kB note).
- `APP_URL=http://localhost:5201 node scripts/check-events.mjs` →
  `PASS: seeded event "The car would not start" fired at 08:00 and reached the
log`; screenshot `shots/events-106.jpg` shows the line in the life log.

**Known issues:** the event calendar is keyed on the life seed, so the same seed
gives the same surprises every run (that is the point, but it means a replay
repeats them). A visitor is a social bump and a log line, with no visitor body
on screen. The power cut and the sick day only move needs; nothing switches a
light off or makes the character stay in bed deterministically. The car stays in
the drive after a breakdown until midnight, not until it is repaired.

**Next:** Step 10.7.
