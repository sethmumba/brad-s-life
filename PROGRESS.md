# PROGRESS.md — LifeSim build log

One entry per completed step from `instruction.md`. Each entry: step number,
what changed, how to run/verify it, known issues.

---

Older entries: docs/progress-archive.md (do not read unless asked)

## Step 12.4 — Shadows, fog, quality levels

**Done**

- `client/src/quality.ts` — the three presets as pure data: `QUALITY_PRESETS`
  (pixel ratio, shadows, shadow-map size, fog scale), `nextQuality`, `parseQuality`,
  `DEFAULT_QUALITY = 'Low'`, `SHADOW_RANGE = 40`, `SUN_DIST = 60`. No Three.js,
  no DOM, so the cycle and thresholds are unit-tested.
- `main.ts` — `renderer.shadowMap` configured once (`PCFSoftShadowMap`, enabled
  only when the preset asks). The sun casts into a 40 m-half-width orthographic
  frustum whose target is moved to Alex's sim position every frame, and
  `applyDayNight` now orbits the sun around that target instead of the origin,
  so the shadow pass follows him anywhere. `applyViewFog` and the weather fog
  base are both multiplied by the preset's `fogScale`.
- `palette.ts` — `enableTownShadows(root)` marks every town-material mesh as a
  shadow caster/receiver (the VAT human batch is skipped: no matching depth
  animation). Called once on the scene in `main.ts` and per interior when
  `cutaway` loads one.
- `main.ts` — `applyQuality` persists the choice to `lifesim.quality`, restores
  it on load, resizes the renderer and the shadow map, recompiles materials only
  on a shadow on/off change, and refreshes the fog. `P` and a `GFX <level>` HUD
  button (top-right) cycle it. Global debug handles `__quality`, `__qualityPreset`,
  `__setQuality`, `__cycleQuality`, `__sun`, `__sunTarget`.
- `hint.ts` — `P` listed.
- `scripts/check-quality.mjs` (step check) and `scripts/shot-shadows.mjs`.

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **82 files, 757 tests passed** (new `tests/quality.test.ts`, 6).
- `npm run build` clean (same >500 kB Three note).
- `node scripts/check-quality.mjs` → `CHECK OK`: Low is the default with no
  shadow pass at ratio 1; Medium turns the shadow pass on with a 1024 map;
  High uses a 2048 map and the widest fog (57.7 m → 89.1 m → 137.9 m at street
  level); `P` cycles High → Low and stores it; a reload restores Medium; the
  shadow target sits on Alex after he walks; Medium adds the shadow pass on top
  of the scene (51 calls at Low, 112 at Medium in the same view); no console
  errors. (Headless Chrome reports dpr 1, so the effective ratio equals the
  device ratio; the check compares against `min(dpr, preset)`.)
- Re-ran the earlier checks unchanged and passing: `check-atlas` (5 materials,
  2 textures, 55 calls), `check-chunks` (worst 61 calls, 18 chunks, far proxies,
  unload), `check-roofs-office` (32 roofs in 4 calls), `check-home-interior`
  (interior loads near, saves 6 calls far).
- `npm run profile` → `PROFILE OK`; draw calls by view: follow 53, overview 53,
  residential 59, town centre 75, farm 61, airport 69, home 52, office 50 (all
  under ~300), 5 materials, 2 textures.
- Screenshots `shots/step124-quality.png` (GFX Low at the fridge, default) and
  `shots/step124-shadows.jpg` (midday at Medium: building shadows on the road).

**Known issues:** the fps figure in the profile/screenshot is headless
software-GL throughput, not real-hardware fps, so "steady 60 fps at Low on a
mid-range laptop" still needs the owner's GPU (it is the owner's call at the
final check). Shadow casters are the town atlas meshes only: the humans, the
planes' trails and weather particles cast nothing, so a person has no ground
shadow. The shadow frustum is 80 m across and centred on Alex, so a tall
building just outside it casts nothing until he walks closer; at overview
altitude this can drop building shadows from the whole town. A shadow-map
resize on a preset change reallocates the depth map once (not per frame). The
preset choice is per browser (localStorage), not per save.

**Next:** Step 12.5 — sim and mind optimisation.

## Step 12.5 — Sim and mind optimisation

**Done**

- `sim/traffic.ts` — the tick was 88.7% `Traffic.step` because every step
  scanned every car against every other car (O(n²), 67 times per 20× tick).
  The nearest-car-ahead pass now buckets the cars by lane edge, sorts each
  bucket by position, and reads the neighbour entry; the entry and landing
  gates stay on the live list because a car can join a lane mid-step and must
  block the next one (the bucketed version of those gates was slower and
  gridlocked the traffic check, so it was reverted). Verified byte-identical to
  the old scan: same seed, same ticks, four seeds. A/B at 78 cars:
  `traffic.tick` 10.6/10.4/11.2 ms → 7.2/8.0/8.5 ms (~25% cheaper); the
  profile's whole tick 9.68 → ~5 ms.
- Tried and rejected: capping fast-forward at 20 slices a tick. Cheap (~0.5 ms
  traffic) but it deadlocks the junction gates (`check-traffic`: 0/46 moving at
  14:00). The 3 s slice stays.
- `mind/prompt.ts` — the decision prompt no longer pastes the whole
  `RESPONSE_SCHEMA` JSON (208 of the 1500-token budget on every call); it shows
  a three-line shape, and the validator still enforces the schema. Decide prompt
  931 → **762 tokens**; a live trigger prompt averages **406**.
- `scripts/check-optimise.mjs` (new, not part of `npm test`): a 30-day headless
  run in the worker's tick order, times every part, and accounts for the mind
  the way the worker spends it. 30 days → 30 plans + 31 reflections + 136
  need-trigger calls = 197 calls; busiest game hour 3 of 6; fails if the budget
  or the prompt cap is broken.
- `tests/traffic.test.ts` — two new tests: rush density under 200 s ticks keeps
  moving with no overlaps and no red-light entries; the bucketed scan is
  deterministic. `FINDINGS.md` §6 records the numbers.

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **82 files, 759 tests passed**. `npm run build` clean (same
  >500 kB Three note).
- `node scripts/check-optimise.mjs 30` → `CHECK OK`: 0.27–0.59 game days/s
  (noisy Windows box), tick avg 3.9–8.3 ms, traffic 3.7–7.9 ms; 197 LLM calls;
  busiest hour 3 of 6; mean trigger prompt 406 tokens.
- `node scripts/check-traffic.mjs` → PASS (78 cars at rush, 46 at 14:00,
  movement within 1.5 s). `check-quality` → `CHECK OK`; `check-fallback`,
  `check-brain`, `check-cost-panel`, `check-cars`, `check-signals`,
  `check-pedestrians`, `check-animals` re-run and pass.
- `node sim/fast-forward.ts --days 2` → same seed, same 2 days: yes.

**Known issues:** the wall-clock numbers on this box swing ±40% with background
load, so `FINDINGS.md` quotes the alternating A/B instead. The traffic entry
gate is still O(cars on the target lane) per car per slice; it is small now
(most lanes hold one or two cars) and was left alone because every cheaper
version changed behaviour. Real-hardware fps still needs the owner's GPU.

**Next:** Step 13.1 — long-run stability test.

## Step 13.1 — Long-run stability test

**Done**

- `sim/action-log.ts` (new) — `ActionLog`, the bounded action log. It keeps
  only the newest **1000** records (`MAX_HISTORY`, about fifty game days) and
  carries two **absolute** counters: `count` (how many records have ever been
  added) and `oldestIndex` (the absolute index of the oldest record it still
  holds). The absolute counters are the whole trick: a bounded log breaks any
  consumer that tracks "how far have I read?" by array index, because the
  window slides. `since(seen)` hands a consumer exactly the records it has not
  seen and, if the consumer fell further behind than the window, says so
  (`from`) so it can carry on from the oldest record it has.
- `sim/agent.ts` — `agent.history` is now a getter over `agent.log` (the same
  array the log keeps, read-only). `toSave` carries `historyBase` and
  `historyTotal`; `restore` puts the counters back with the records, so a
  save and load mid-game does not replay what a consumer already saw.
- `sim/memory-events.ts` — the `MemoryWatcher` counts in absolute terms, so a
  trimmed record is never replayed and a new one is never missed. A watcher
  that falls out of the window starts again at the oldest record the log
  holds, the same rule the log's own `since()` uses.
- `sim/relationships-book.ts` — `observeHistory` takes the log's absolute
  base and uses the same rule; a `talk_to` that fell out of the window is
  gone for good, which is the right trade (a chat older than the window
  would warm a relationship long after it made sense).
- `client/src/life-log.ts` — the panel counts in absolute terms too, so a
  trimmed log does not make it reprint old lines every tick.
- `sim/state.ts`, `client/src/worker.ts` — `SimState` carries `historyBase`
  and `historyTotal` so the client can count in absolute terms.
- `sim/save.ts` — the counters are validated (whole numbers, not behind the
  records they carry). A save from before the counters existed still loads:
  absent means zero, and its records are its whole life.
- `scripts/check-stability.mjs` (new) — the 90-day headless run: no crashes,
  no stuck actions, bounded memory, valid saves, all in the worker's tick
  order. `npm run check:stability -- [days]`.
- `scripts/check-live-hour.mjs` (new) — the one-hour live session in headless
  Chrome at 1×: heap, DOM node count, console errors, action log, draw calls.
  `npm run check:live-hour -- [minutes]`.
- `tests/action-log.test.ts` (new, 10 tests) and `tests/stability.test.ts`
  (new, 6 tests): the log's window, its absolute counters, and a 60-day run
  that must stay bounded, keep its save valid and never leave the character
  stuck. Plus new cases in `tests/memory-events.test.ts`,
  `tests/relationships.test.ts` and `tests/save.test.ts` for the trimmed-log
  behaviour.

**The bug this step found.** The 90-day headless run already passed before
this step, so the work was finding what the existing checks did *not* look at.
The action log grew for ever (19 records a day) and, because the sim posts the
whole history to the client every tick, it grew three things at once:

| | day 15 | day 90 | limit |
|---|---|---|---|
| log records | 284 | 1713 | 5000 (day 263) |
| save bytes | 42 KB | 270 KB | 128 KB (day ~125) |
| per-tick clone | 0.41 ms | 2.87 ms | — |

Past those limits a long game **silently stopped being saveable**: the server
rejects a save over 128 KB and `normaliseSave` rejects one over 5000 history
records. The 12 NPCs' own logs had the same problem (6603 records by day 30).

After the fix the numbers plateau: the log holds 1000, the save sits at
**54 KB**, and the per-tick clone stops growing with the game.

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **84 files, 786 tests passed** (new `tests/action-log.test.ts`
  10 and `tests/stability.test.ts` 6).
- `npm run build` clean (same >500 kB Three note).
- `node --expose-gc scripts/check-stability.mjs 90` → **CHECK OK**: 38880 ticks
  with **no crashes**; **no stuck actions** (the longest were a night's sleep
  at 483 game min and a commute queued behind traffic at 223); the character
  took 1857 actions; the heap goes 11.0 → 12.7 → 13.2 MB and grows only
  **0.13 MB** in the last third; the log peaked at 1000; every day's save was
  valid and peaked at **54.4 KB** of the 128 KB limit; cash ended at ¤2881.
  (The tick avg reads 3.7 ms on an idle box and 28 ms with the live-session
  Chrome running beside it — machine load, not a regression.)
- `node scripts/check-live-hour.mjs 60` → **CHECK OK**: an hour of real time at
  1× — **1866 game minutes**, a whole game day — with **no console errors**;
  8673 ticks; the JS heap oscillated between 19.4 and 22.8 MB with **no trend**
  (the last third moved −1.20 MB); the DOM held at **123 nodes** (peak 133,
  ceiling 140 — the dialogue bubble adds and removes its lines, so the bound is
  a ceiling, not a flat line); the action log stayed bounded; **50 draw calls**
  of the ~300 budget.
- Re-ran the earlier checks unchanged and passing: `check-quality` (CHECK OK),
  `check-atlas` (CHECK OK, 55 calls), `check-chunks` (CHECK OK), `check-npcs`
  (12 bodies, 51 calls), `check-traffic` (PASS: rush 78 cars vs 14:00 46
  cars), plus `npm test` and `npm run build`.
- `node sim/fast-forward.ts --days 90` → the same seed gives the same 90 days:
  yes (and the debt is paid down to ¤0 by then).
- An old-format save (written before the counters existed) still loads and
  resumes unchanged.

**Known issues:** the log's window is 1000 records (~50 game days), so a
`talk_to` older than that is lost to the relationship book — fine now, noted
in `BACKLOG.md`. The traffic fast-forward cost is still ~90% of the 20× tick
(3.8 ms a tick at 20×, ~1.1 ms at the 1× shipping speed); step 12.5's attempt
to cap the integration slices deadlocked the junction gates, so the real fix is
a traffic model that does not need fixed slices. The live session was checked
in headless Chrome with software GL, so the fps figures in `FINDINGS.md` are
software-rasteriser numbers: "steady 60 fps at Low on a mid-range laptop"
still needs the owner's GPU. The two new checks take minutes and are not part
of `npm test`.

**Next:** Step 13.2 — documentation.

## Step 13.2 — Documentation

**Done**

- `README.md` — rewritten from the code, not from the step list. It now covers:
  what the project is, requirements, install, the two-process run (`dev:api` +
  `dev`), the `.env` setup with **every** variable the code actually reads, the
  test and lint commands, the full control list and the HUD buttons, the
  architecture diagram (render / simulation / mind / server / api), the folder
  layout, the five API routes, the storage model, every npm script, the
  performance budget against `FINDINGS.md`, the project-document map, the git
  workflow and the known issues.
  - The old README still said "Phase 0 (project setup)" and "the sim, mind and
    server layers are empty" — every line of it was stale.
  - The env table includes the four variables `CLAUDE.md` §7 does not list:
    `LIFESIM_DB_FILE`, `LIFESIM_LIFE_ID`, `API_PORT` and `LLM_THINKING`. A new
    person setting the app up hits all four.
  - The controls table was read out of the source (`hint.ts`, `camera.ts`,
    `main.ts`, `inspector.ts`, `app-password.ts`, `town.ts`, `lanes.ts`,
    `stats.ts`), not remembered. Every binding was verified to exist in code.
  - The architecture diagram is ASCII, so it survives a plain-text reader.
- `DECISIONS.md` — three control characters had eaten the letter after them in
  the Step 8.3 entry (`\r` in "relationships", `\t` in "talk_to", `\f` in
  "fetch"); all three are repaired and the file is now plain UTF-8 with no
  control characters. The eight-line blank run before Step 5.1 is collapsed to
  one. Two missing entries were added: **Step 11.2** (the cutaway, the roof
  hide, the interior lighting and the indoor camera — a substantial step with
  no record at all) and **Step 13.2** (this step).
- `BACKLOG.md` — tidied. The "Later (already planned in `instruction.md`)"
  section listed two items that were completed months ago (the Web Worker
  boundary from Step 1.7 and the SQLite schema from Steps 7.1/8.3) and one that
  said "Revisit in Phase 12" about a prompt shape that Step 6.6 had already
  reworked. Those are gone; the still-open items moved up into "Deferred from
  earlier steps". The two Step 12.5 entries were merged into one (they
  described the same traffic cost), and the resolved material-count entry was
  dropped.
- `README.md` was **UTF-16LE**, which made every tool in the repo read it as a
  binary file. It is now UTF-8, like every other document. `DECISIONS.md` and
  `BACKLOG.md` were already UTF-8.

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **84 files, 786 tests passed** (unchanged — this step touches no
  code). `npm run build` clean (same >500 kB Three note).
- `npm run sim:headless` → one game day headless: woke, ate, worked, paid bills,
  "Money is running low" — the world lives without a browser or an API server.
- `node sim/fast-forward.ts --days 1` → same seed, same day on a repeat run:
  yes.
- Encoding check on all three documents: UTF-8, no BOM, **no control
  characters** (README 18,283 bytes, DECISIONS 52,793, BACKLOG 3,113).
- Every README claim about the code was spot-checked against the source: the
  key bindings (`G` in `town.ts`, `L` in `lanes.ts`, `R`/`N`/`P` in `main.ts`,
  `F`/`M`/`Home` in `camera.ts`, `F3` in `stats.ts`, `H` in `hint.ts`,
  `Escape` in `inspector.ts` and `app-password.ts`), the tick rate
  (`SimClock.advance` runs 6 whole ticks/s and the 16 ms worker poll only
  feeds it real elapsed time), the API port (`API_PORT ?? 8787`), the store
  choice (`storeFromEnv` → Turso when both vars are set, else SQLite), the five
  migrations, and the env vars (read out of `server/`, `scripts/` and `api/`).

**Known issues:** the README's fps row still cannot be filled in with a real
number — every automated check runs headless Chrome with a software rasteriser,
so "steady 60 fps at Low on a mid-range laptop" needs the owner's GPU. The
README says so in the performance table rather than quoting the software-GL
figure. `assets/models/` is still empty (all visuals are generated), so the
asset pipeline remains a Phase 14 item; the README notes that a fresh clone
runs with the full look.

**Next:** Step 13.3 — build and package.
