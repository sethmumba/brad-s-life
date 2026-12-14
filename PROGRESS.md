# PROGRESS.md — LifeSim build log

One entry per completed step from `instruction.md`. Each entry: step number,
what changed, how to run/verify it, known issues.

---

Older entries: docs/progress-archive.md (do not read unless asked)

## Step 11.5 — Sound (ambient audio)

**Done**

- `client/src/ambient-audio.ts` — synthesised ambience, no files. One seeded
  noise buffer drives three looping beds through biquad filters: **traffic**
  (lowpass 210 Hz), **rain** (highpass 1400 Hz) and **birds** (bandpass 3200 Hz),
  plus a scatter of short sine chirps while the bird bed is loud. One master
  gain; every `AudioParam` is written only when its target moves by >0.01, so
  the frame loop allocates nothing.
- **Pure maths, headless-tested:** `ambientMix` (distance falloff + hour curve +
  weather), `hourCurves` (traffic peaks at rush hour, birds by day, silent at
  night), `rectDistance` / `nearestRoadDistance`. Gains: birds fade to 0 by 45 m
  from the park, traffic by 60 m from the nearest road; rain ramps with weather
  intensity and snow is a whisper.
- **Autoplay-safe:** the `AudioContext` is created on the first pointer or key
  gesture (`once`), never at load; if the browser has no `AudioContext` the
  module is silent, not an error.
- `main.ts` feeds it Alex's position each frame: park distance from
  `world.park.footprint`, road distance from `map.roads` as rectangles, hour and
  weather from `SimState`. A reused `ambientMixOut` object, so no per-frame alloc.
- **Mute toggle:** `N` key and a 🔊/🔇 HUD button in the top-right; the choice is
  saved to `localStorage` (`lifesim.muted`) and restored on load (wrapped in
  try/catch for private mode). Hint card lists `N`.
- `scripts/check-audio.mjs` — headless CDP check.

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **78 files, 729 tests passed** (new `tests/ambient.test.ts`, 8).
- `npm run build` clean (same >500 kB Three note).
- `node scripts/check-audio.mjs` (headless Chrome, dev on :5173) → PASS:
  context waits for a gesture; first click starts it; live mix finite and
  non-negative with traffic audible in town; `N` mutes (mix all zero, stored
  `1`); `N` again unmutes (stored `0`); **no console errors**.
- No WebGL frame cost: audio is off the render path. Draw calls unchanged.

**Known issues:** there are no downloaded audio assets — the ambience is
synthesised, so it reads as a stylised hum/chirp/rain bed rather than recorded
soundscapes; a CC0 pack can be dropped in later via `import-assets.mjs`
(step 14.3). Beds are not positional (no HRTF panning); distance only changes
gain, and the bird source is the park footprint, so birds sing from everywhere
the park is near, not from individual trees. The mix follows the browser tab's
frame clock, so a backgrounded tab freezes the gain at its last value until it
returns.

**Next:** Phase 11 done. Step 12.1 — profile (draw calls, triangles, sim tick
time, memory, LLM spend).

## Step 12.1 — Profile

**Done**

- `scripts/profile.mjs` (`npm run profile`) — one reproducible baseline pass, no
  app changes. Three sections:
  - **Sim:** builds the real world, agent, NPCs, traffic, pedestrians, animals,
    dog, school bus and memory watcher, runs 3 game days at 20× after a 300-tick
    warm-up, and times each part of a tick plus `computeState` + the postMessage
    clone. Reports avg/p50/p95/max, game-days/s, per-part share and heap.
  - **Render:** headless Chrome drives the app, counts materials/textures/meshes/
    programs by traversing the scene, then renders eight fixed views (follow,
    overview, residential, town centre, farm, airport, indoors home, indoors
    office) and reports `renderer.info` per view plus render throughput.
  - **Spend:** reads the local SQLite `cost_log` (or Turso via env), so the LLM
    spend section survives after real calls are made.
  Ends with `PROFILE OK` / `PROFILE INVALID` self-check.
- `FINDINGS.md` — the baseline report: tables, the per-speed traffic measurement,
  the 10-day flat-heap run, and what each number means for the next steps.

**Findings (short)**

- Live (1×) tick ≈ **1.1 ms**; at 20× it is **9.5–9.7 ms** and **88% of it is
  `Traffic.tick`** (6.5 ms at 20×, 1.6 ms at 5×, 0.45 ms at 1×). The fixed
  0.05-real-second slice means fast-forward scales linearly with speed.
- Render is inside budget everywhere: **61–138 draw calls**, **11–14.5k tris**,
  **7 shader programs**, 0 textures.
- **36 materials**, over the "under 15" target.
- Heap flat after warm-up (10.3 MB over 10 sim days); page heap 16–18 MB.
- Cost log empty; the provider preset is free, so spend is latency-bound.

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found (profile.mjs fixed
  for `no-useless-assignment`). `npm test` → **78 files, 729 tests passed**.
- `npm run build` clean (same >500 kB Three note).
- `npm run profile` (dev server on :5173) → `PROFILE OK`, two runs within ±5%.
- `node scripts/check-inspect.mjs` → all PASS, 84 calls, no console errors.

**Known issues:** traffic at 20× is over the 5 ms tick budget (backlogged for
12.5); 36 materials (12.3); real-hardware fps cannot be measured headlessly, so
the fps figure is software-GL throughput only (owner/12.4). The sim part of the
profile rebuilds a parallel tick loop rather than importing the worker (a worker
needs a DOM worker scope), so it must be kept in step with `worker.ts` if the
tick order changes; it names the same calls in the same order today.

**Next:** Step 12.2 — chunk streaming and LOD.

## Step 12.2 — Chunk streaming and LOD

**Done**

- `client/src/chunk-stream.ts` — the streamer. `chunkKey(x, z)` names the 100 m
  square a point falls in (a pure function of its sim position, so the same
  seed always streams the same squares), `chunkCentre`, `lodFor` (near / far /
  hidden by distance) and `createChunkStream`. Each chunk registers a near view
  (`THREE.Group`) and an optional far proxy; every frame one distance test per
  square picks near detail, far proxy or nothing. Ranges stretch with camera
  altitude (capped at 260 m) so the 175 m overview camera still sees the map.
  `update` reads numbers and writes `.visible` flags only: no per-frame alloc.
- `client/src/house.ts` — `createBuildingMesh(boxes, chunks?)` now buckets by
  chunk and then by colour, and gives every chunk one **flat far proxy slab**
  coloured from its wall boxes. Boxes drawn without a stream (the interiors that
  load on approach) are unchanged.
- `client/src/outdoors-mesh.ts` — hills, trunks, canopies and river bucketed by
  chunk; each forest chunk gets a one-slab far proxy tinted seasonally like the
  real canopies. River and water stay one draw call.
- `client/src/farm-mesh.ts` — crop fields held inside per-chunk groups and
  streamed (a field's one slab already is its far view; no proxy).
- `client/src/people-lod.ts` — `planPeople` (pure, tested): which named bodies
  the camera can still read, with a 4 m hysteresis band so a body at the
  boundary never flickers.
- `client/src/npc-meshes.ts` — `update(npcs, cameraX, cameraZ)` packs only the
  drawn bodies into the human batch; a slot's skin/shirt look is re-set from the
  body that now owns it; a body re-entering the band snaps to its sim spot
  instead of gliding across the map; `isDrawn(id)` is read by the click picker,
  so an LOD-dropped person cannot be clicked through a building.
- `main.ts` — one `createChunkStream()` passed to all ten building meshes, the
  forest and the fields; `chunkStream.update(camera x, z, y)` each frame before
  the render; NPC update now gets the camera position.
- `scripts/check-chunks.mjs` (step check) and `scripts/shot-chunks.mjs` (shot).
  `scripts/profile.mjs` drives the streamer per fixed view, so its numbers are
  not stale after the frame loop is stopped.

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **80 files, 745 tests passed** (new `tests/chunk-stream.test.ts`
  11 and `tests/people-lod.test.ts` 6).
- `npm run build` clean (same >500 kB Three note).
- `node scripts/check-chunks.mjs` (dev on :5173) → `CHECK OK`: 18 chunks
  registered; the overview still draws (near 6 / far 10 / hidden 2); a camera
  900 m up unloads all 18; from 250 m out far proxies are used; **no draw-call
  view over 79**; no console errors.
- Draw calls by fixed view (profile): follow 66, overview 66, residential 73,
  town centre 86, farm 77, airport 83, indoors home 59, office 60 — all under
  the ~300 budget, and lower at the edges of the map (farm 77→44, hills 37,
  airport 28–29 in the check's own views) because distant chunks unload.
- Screenshot `shots/step122-chunks.jpg`: overview from the rig, far-proxy slabs
  where the detail is too far to read.
- Sim unchanged: `git status` shows no file under `/sim` or `/mind` touched.
  The profile's sim tick reads ~20 ms at 20× **on this machine under load**; a
  `git stash` run of clean HEAD reads the same, so it is load, not this step.

**Known issues:** the far proxy is a single flat slab per chunk, so from just
past the near band a farmyard reads as one coloured box until the fog or the
distance hides it; a real LOD chain (simplified geometry per level) is a later
polish, not a step requirement. Streaming is by camera distance only, not by
frustum, so a chunk behind the camera is drawn if it is near. The tree tally
`outdoorsMesh.treeCount` still counts every tree; only the drawn ones are
uploaded. NPC label sprites are not LOD-culled (they are already invisible
unless hovered).

**Next:** Step 12.3 — instancing audit (merge static geometry, materials under
15, texture atlas).

## Step 12.3 — Instancing audit

**Done**

- `client/src/palette.ts` — the town's one atlas material. A 512² canvas is
  drawn once at load from a seeded RNG into a **4x4 grid of grey patterns**
  (plain, panel, brick, shingle, planks, glass, grass, water, metal, rubber,
  foliage, pavement, asphalt, soil, fabric, blank). Every mesh's geometry has
  its UVs remapped into one cell by `atlasGeometry(base, cell, repeat)`, cached
  in a `WeakMap` per (geometry, cell, repeat), and the sim colour is written
  per instance (`setInstanceColour` → `setColorAt`). Instance colour multiplies
  the grey pattern, so the tint alone picks the palette colour.
  `atlasCellForColour` maps a sim colour → nearest `TOWN_PALETTE` entry → cell.
  `tintedMesh` is a one-instance instanced mesh for singular props (dog, plane
  parts, bus, player car, ground) so they join the same material.
- **Every repeated mesh migrated to it:** buildings and far proxies
  (`house.ts`), roofs (`roofs.ts`), roads/sidewalks/paths and the graph overlay
  (`town.ts`), hills/forest/river (`outdoors-mesh.ts`), farm fields and track
  (`farm-mesh.ts`), traffic fleet (`cars.ts`), planes (`plane-mesh.ts`), school
  bus (`school-bus-mesh.ts`), player car (`player-car.ts`), dog (`dog-mesh.ts`),
  animals (`animal-mesh.ts`), zebra stripes + traffic-light poles and lamps
  (`traffic-lights.ts`), lit windows + street lamps (`night-mesh.ts`), festival
  bulbs (`festival-mesh.ts`), lane debug view (`lanes.ts`), and the ground plane
  (`main.ts`). Season tints (crops, canopy, ground) are now instance-colour
  writes, not material swaps.
- `client/src/name-labels.ts` — **every NPC name pill shares one 512x1024 name
  atlas and ONE billboard material** instead of a `SpriteMaterial` per person.
  Labels are planes UV-mapped to their own row; `npcMeshes.faceCamera(camera)`
  turns the visible ones to the camera each frame (called from the loop).
- Static geometry is shared: the atlas copy per (geometry, cell) means the
  hundreds of building/roof chunks reuse ~16 small geometries. The debug line
  overlays now share one vertex-coloured line material.
- `scripts/check-atlas.mjs` (step check). Farm/calendar/NPC/signals checks
  updated to read instance colours / named meshes where they used to read a
  material colour or a sprite.

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **81 files, 751 tests passed** (new `tests/atlas.test.ts`, 6).
- `npm run build` clean (same >500 kB Three note).
- `node scripts/check-atlas.mjs` → `CHECK OK`: **5 materials, 2 textures** (the
  town atlas + the human VAT), 139/156 meshes instanced, 55 draw calls, no
  console errors. Under-15 materials and one-atlas targets met.
- `npm run profile` → materials **36 → 5**, textures **0 → 2**, meshes
  **169 → 156**; draw calls by view: follow 53, overview 53, residential 59,
  town centre 75, farm 61, airport 69, home 52, office 50 (all under ~300).
- Re-ran the visual checks unchanged and passing: `check-chunks` (worst 61
  calls, no console errors), `check-roofs-office` (32 roofs in 4 calls, hide /
  restore / R), `check-humans`, `check-animals`, `check-cars`, `check-npcs`
  (hover labels true/false/true), `check-farm` (winter bare, autumn differs),
  `check-calendar` (market + festival + winter ground), `check-signals` (lamps
  change over time), `check-school`, `check-airport`, `check-inspect`,
  `check-home-interior`, `check-office`.
- Screenshots `shots/step122-chunks.jpg` (overview, atlas patterns readable on
  roofs and ground) and `shots/step123-home.jpg` (street close-up, textured
  walls/roofs/cars).
- Sim untouched: no file under `/sim` or `/mind` changed.

**Known issues:** the atlas is grey-on-grey, so the pattern is a hint under the
tint, not a photoreal surface; a texture per-material (atlas offset/scale
uniforms or a shared `mapTransform`) would let the same cell serve more looks.
The hero's action-label sprite still uses its own `SpriteMaterial` (one
instance; not a repeated object). The name atlas has 16 rows (one per NPC
roster slot); a bigger roster would need a second page or a wider atlas. The
`check-night` café-crowd assertion fails on clean HEAD too (café crowd is 0 in
this sim schedule), so it is a pre-existing check assumption, not this step.

**Next:** Step 12.4 — shadows, fog and Low / Medium / High quality presets.
