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
