# PROGRESS.md — LifeSim build log

One entry per completed step from `instruction.md`. Each entry: step number,
what changed, how to run/verify it, known issues.

---

Older entries: docs/progress-archive.md (do not read unless asked)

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
