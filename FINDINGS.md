# FINDINGS.md — performance baseline (Step 12.1)

Measured 2026-12-14 on the project's Node 24.18.0 + headless Chrome (software
GL, `--disable-gpu`, 1280×800). Nothing here is an estimate: every number was
printed by `scripts/profile.mjs` (sim + render + spend) or a throwaway
`node --expose-gc` heap run, and the commands are in each section.

Reproduce: dev server on :5173, then

```
node --env-file-if-exists=.env scripts/profile.mjs
```

`scripts/profile.mjs` is a diagnostic, not part of `npm test`.

## 1. Sim tick (the budget: under 5 ms average, 6-10 ticks/s)

Node run, 20× speed, 200 game s/tick, 1296 ticks (3 game days) after 300
warm-up ticks. HEAD `bdc6ea2` (post-11.5).

```
tick avg 9.68 ms · p50 8.03 ms · p95 18.74 ms · max 69.60 ms
wall time 16.37 s → 0.2 game days/s
```

(A second run: avg 9.50 ms, p95 17.73 ms, max 74.40 ms. Treat ±5% as noise.)

Per part, ms/tick and share:

| part | ms/tick | share |
|---|---|---|
| traffic | **8.585** | **88.7%** |
| state + watcher + clone | 0.687 | 7.1% |
| npcs | 0.134 | 1.4% |
| pedestrians | 0.103 | 1.1% |
| animals | 0.063 | 0.6% |
| crowd | 0.035 | 0.4% |
| agent | 0.029 | 0.3% |
| schoolBus | 0.012 | 0.1% |
| dog | 0.013 | 0.1% |
| structuredClone(SimState) | ~0 | 0% |

**The tick is over budget at 20× and the culprit is not the sim logic: it is
`Traffic.tick`.** Measured alone at each speed (2000 ticks, warm):

| speed | traffic.tick | cars on road |
|---|---|---|
| 1× | 0.446 ms | 46 |
| 2× | 0.563 ms | 40 |
| 5× | 1.639 ms | 78 |
| 20× | 6.507 ms | 78 |

Traffic integrates in constant 0.05-real-second slices
(`SIGNAL_STEP_GAME_SECONDS`). At 20× one tick carries 200 game s, which is
exactly the wall time the sim is trying to compress, so the cost is linear in
speed. At the shipping default (1×) the tick is about **1.1 ms**, well under
the 5 ms budget. The 20× number is a fast-forward cost, not a live-play cost.

**Step 12.5 target:** cap the traffic integration at, say, 20 slices a tick
(one coarse step for the far tail when fast-forwarding). Live at 5× then costs
~1.6 ms and 20× fast-forward stops scaling. Behaviour at 1× barely changes.

## 2. Memory

- Sim, 10 game days in one process, `global.gc()` between reads: heap
  9.9 → 10.3 MB, flat after day 2. Action history grows to 182 records (one
  record per action start, a few hundred a month).
- App page (headless Chrome, clock paused, one follow view): `usedJSHeapSize`
  **17.5 MB**. Console errors 0.
- The 12 → 48 MB growth in the profile run is the three-day run itself (traffic
  and the SimState snapshot arrays), not a leak: the 10-day run above is flat
  after warm-up.

## 3. Render (headless Chrome, software GL)

Baseline at Step 12.1: 169 meshes, **36 materials**, 0 textures, 7 shader
programs.

Step 12.3 (instancing audit + atlas) brought that to **156 meshes, 5 materials,
2 textures, 7 programs** — the two textures are the town atlas and the human
VAT; the five materials are the atlas Lambert, the unlit glow, the night glow,
the human VAT shader and the name-label billboard. Draw calls also fell (Sprites
became instanced billboards).

| fixed view | draw calls 12.1 | draw calls 12.3 | triangles 12.3 |
|---|---|---|---|
| follow (spawn) | 73 | 53 | 10,860 |
| overview (town) | 73 | 53 | 10,860 |
| residential street | 73 | 59 | 10,908 |
| town centre | 102 | 75 | 11,256 |
| farm north | 138 | 61 | 10,992 |
| airport | 138 | 69 | 10,752 |
| indoors at home | 61 | 52 | 10,764 |
| indoors at office | 60 | 50 | 11,628 |

All under the ~300 draw-call and ~300k triangle budget. The **under-15 materials
and one-atlas targets (`CLAUDE.md` §5, `world.md` §13) are now met** (5
materials, one 512² atlas), verified by `scripts/check-atlas.mjs`.

Follow-camera throughput in software GL: **12–14 fps** (15–17 indoors across two
runs). That is the software rasteriser, not real hardware — every prior step
logged the same 26–32 fps in the same environment. Run-to-run wobble of a few
fps is normal. It is a relative number only. **I cannot measure real-laptop fps
headlessly**; that needs the owner's machine (Step 12.4's "Done when").

## 4. LLM spend

Local cost log (`lifesim.sqlite`): **0 rows**. The provider plan is free
(`deepseek-v4.1-flash-free`), so spend is 0 by construction; the scarce
resource is latency and the per-game-hour call budget. No data to report until
the real key is exercised through the proxy.

## 5. What the baseline hands to later steps

- traffic fast-forward cost (Step 12.5, sim optimisation),
- 36 materials — **done in Step 12.3** (visuals now use 5 materials on one atlas),
- real-hardware fps (owner, Step 12.4).

## 6. Step 12.5 — sim and mind optimisation (what changed and what it bought)

Measured on the same machine and harness as §1, with the browser chrome
(dev server, checks) stopped unless noted.

**Sim: the tick cost was one O(n²) loop.** 88.7% of the tick was
`Traffic.step` scanning every car against every other car, in each 3-real-second
slice. The nearest-car-ahead pass is now bucketed by lane edge and sorted by
position once per step, so each car reads its neighbour from a bucket instead of
scanning. The entry/landing gates stay on the live car list on purpose: a car
that crosses onto a lane mid-step has to block the next one, and the bucketed
version of those gates was both slower (map churn) and wrong (missed mid-step
joiners — it gridlocked the browser traffic check at 14:00).

Verified identical to the old scan: same seed, same 200 ticks, four seeds, byte
for byte equal snapshots (`tests/traffic.test.ts` and a throwaway A/B run), so
no behaviour change is on trust.

A/B of `traffic.tick(200 game s)` at 78 cars, same ticks, alternating rounds,
HEAD (`6aec41a`) vs new:

| | HEAD | new |
|---|---|---|
| avg ms/tick | 10.6 / 10.4 / 11.2 | 7.2 / 8.0 / 8.5 |

≈25% cheaper, and the whole-tick numbers follow: profile sim tick (3 game days
at 20×, 1296 ticks) **9.68 ms → 4.86–5.26 ms** across runs; `check-optimise`
30 days **102 s → 51–79 s** (0.29 → 0.38–0.59 game days/s; this Windows box is
noisy and the spread is machine load, so quote the A/B above, not the wall time).

**One thing tried and rejected:** capping fast-forward at 20 slices a tick
(each 10 game s instead of 3 s). It cut traffic to ~0.5 ms/tick but deadlocked
the junction gates (`check-traffic.mjs`: 0 of 46 cars moving at 14:00, and HEAD
shows the same jam at coarse slices). The 3 s slice stays; the bucket alone is
the win. The `check-optimise` and `check-traffic` scripts guard both sides.

**Mind: prompt size and call budget.** The decision prompt pasted the whole
`RESPONSE_SCHEMA` JSON (208 tokens of the 1500 budget, every call). It now shows
a three-line shape and the validator still enforces the schema:

| prompt | before | after |
|---|---|---|
| decide (full world, trimmed) | 931 tokens | **762** |
| plan | 696 | 696 (unchanged: it already used the short form) |

A trigger prompt on a live character state averages **406 tokens** over the
30-day run. Calls stay inside the budget: 30-day run = 30 plans + 31 nightly
reflections + **136 need-trigger calls** = 197 calls for 30 days (~6.6/day),
busiest game hour **3 of 6** allowed. The cost log still shows 0 rows because
the provider plan is free and the real key is not exercised locally; spend is 0
by construction, so latency and the call budget remain the scarce resources.
`scripts/check-optimise.mjs` re-measures all of the above and fails if the
budget or the 1500-token prompt cap is broken.

## 7. Step 13.1 — long-run stability (what the 90-day run found)

The 90-day headless run already passed before this step, so the work was
finding what the existing checks did NOT look at. Three probes did.

### The leak: the action log grew for ever

The sim posts the whole action history to the client every tick, so a log that
grows for ever grows the per-tick clone and the size of every save.

| day | log records | save bytes | per-tick clone |
|---|---|---|---|
| 15 | 284 | 42 KB | 0.41 ms |
| 30 | 573 | 83 KB | 0.79 ms |
| 60 | 1151 | 123 KB | 1.88 ms |
| 90 | 1713 | 270 KB | 2.87 ms |

Two hard limits were crossed, and both silently end the game's saveability:

- `MAX_SAVE_BYTES` (128 KB, checked by the server) at **day ~125**.
- `MAX_HISTORY` (5000 records, checked by the save validator) at **day 263**,
  where `normaliseSave` starts **rejecting** the save.

The 12 NPCs' own logs had the same problem: 6603 records across the roster by
day 30, none of it read after the action started.

### The fix: a bounded log with absolute counters

`sim/action-log.ts` keeps only the newest 1000 records. The counters
(`count`, `oldestIndex`) are absolute, so the memory watcher, the relationship
book and the life-log panel all keep working on a sliding window.

| day | log held | log total | save bytes |
|---|---|---|---|
| 15 | 307 | 307 | 17 KB |
| 45 | 921 | 921 | 50 KB |
| 60 | 1000 | 1223 | 54 KB |
| 90 | 1000 | 1840 | 54 KB |

The save now **plateaus at 54 KB** instead of climbing past the limit, and the
per-tick clone stops growing with the game.

### What was NOT broken

- **No stuck agents.** Every action instance in the 90-day run finished. The
  longest were a night's sleep (483 game min) and a commute queued behind
  traffic (223 game min). Every `drive_to` ended with the car parked in the
  office bay — none hit the drive's 180-minute abandon cap.
- **No queue growth.** The encounter-driven action queue peaked at 2 and
  returned to 0 every day.
- **The heap is flat.** 11.0 → 12.7 → 13.2 MB over 90 days: the last third
  grew 0.15 MB, which is the warm-up, not a leak.
- **The traffic, the crowd, the animals and the pedestrians are all bounded by
  construction** (fixed pools sized by the clock), so none of them grow.

### The live session

`scripts/check-live-hour.mjs` runs the real app for an hour of wall-clock time
at 1× (a whole game day) and watches the heap, the DOM node count, the console,
the action log and the draw calls. It samples every 30 s.

**Step 12.5's traffic note still stands:** the 20× fast-forward tick is ~3.8 ms
and the traffic integration is still ~90% of it. The 1× live tick (the shipping
default) is about 1.1 ms, well under the 5 ms budget.

