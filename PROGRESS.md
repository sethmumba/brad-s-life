# PROGRESS.md — LifeSim build log

One entry per completed step from `instruction.md`. Each entry: step number,
what changed, how to run/verify it, known issues.

---

Older entries: docs/progress-archive.md (do not read unless asked)

## Step 11.3 — Better character models and animations

**Done**

- `client/src/human-rig.ts` — one low-poly human (~1.75 m, 10 boxes, 360
  vertices, hard box normals) built on a tiny joint hierarchy: pelvis/torso,
  head, two arms, two legs, two shoes. Seven clips (`idle`, `walk`, `sit`,
  `sleep`, `eat`, `talk`, `drive`) are **baked once** into a vertex-animation
  texture (VAT, 16 frames/clip, two texels per vertex = position + normal).
  Pure TypeScript with no Three.js: the bake runs and is tested headless, and
  `/sim` and `/mind` never import it. Deterministic per-id looks (skin, hair,
  shirt) via `lookFor`.
- `client/src/human-mesh.ts` — one shared `ShaderMaterial` + VAT `DataTexture`
  for **every** human, drawn as `InstancedBufferGeometry` (per-instance
  attributes: position/heading/scale, clip row + phase, previous clip + blend,
  skin/shirt/hair/dark colours). Crossfades clips on the GPU. `syncHumansWithScene`
  copies the sun, hemisphere and fog into the shader each frame, so people light
  like the town without extra real-time lights.
- Replaced every capsule **person** with this batch:
  `character.ts` (Alex, one instance, identity inside his group so the group's
  world position/heading still work), `npc-meshes.ts` (all named NPCs, one
  batch; screen-space `pickAt` replaces the capsule raycast since a VAT body
  has no instance matrix), `crowd-mesh.ts` and `pedestrian-mesh.ts` (one batch
  each, walk phase from metres travelled). Animal mesh still uses capsules —
  animals, not people.
- `sim/office.ts` — coworkers are now `people` data (position/heading) instead
  of blue box-props; main draws them from the shared batch, `sit` clip, only
  while the office interior is loaded.
- `main.ts` — poses map to clips (`sit`, `lie`, `eat`, `talk`, `drive`), and the
  human shader is synced with the scene's lights/fog each frame.

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **74 files, 699 tests passed** (character tests rewritten for the
  VAT: clip selection, phase advance with distance, deterministic bake, feet on
  ground, head ~1.77 m, sit lower, opposite limbs in walk).
- `npm run build` clean (same >500 kB Three note).
- `node scripts/check-humans.mjs` (headless Chrome, dev on :5202) → PASS: scene
  renders 71–73 calls; Alex is a VAT instance; two seated coworkers on the
  `sit` row; **no capsule people left**; **no shader errors**.
- Draw cost, same camera: outdoors **71–73 calls / ~12.5k tris** (was 32
  capsule instances spread across 4 meshes); a crowd of 24 + 14 pedestrians +
  12 NPCs + Alex all humans → **70 calls / 16.3k tris**. Programs still 7.
- Screenshots: `shots/step113-alex2.jpg` (Alex eating, standing, hand to
  mouth: head/hair/torso/arms/legs/shoes read as a person), `step113-park.jpg`,
  `step113-close.jpg` (a pedestrian on the sidewalk).
- fps **~26–32** in headless `--disable-gpu` software GL, unchanged from the
  capsule build: the humans are one draw call and the animation runs on the GPU,
  so the cost is geometry/fill, not people.

**Known issues:** one VAT frame blend at a time (a fast pose change mid-blend
restarts from the new clip); clips are hand-keyed and short. Arms are single
straight boxes (no elbow bend) and legs single straight boxes at the knee pivot
— the low-poly budget trade. `pickAt` is a screen-space proximity test, not a
true ray against the body, so hovering needs the cursor near the torso. Faces
are unsmoothed box heads (no eyes/mouth) — reads at town distance, plain in
extreme close-up. The sleeves are the arm skin tone (bare arms) to keep the
instance colour count down.

**Next:** Step 11.4 — click-to-inspect and UI polish.
 (Done.)

(2026-12-14) Tooling: scripts/archive-progress.mjs + `npm run progress:archive` split PROGRESS.md 3915 -> 207 lines, moving 72 entries to docs/progress-archive.md (append-only, verified, backed up).

## Step 11.4 — Click-to-inspect and UI polish

**Done**

- `client/src/pick.ts` — pure, headless picking maths: `nearestScreen`
  (closest body to the cursor, ties broken by camera depth), `rayFootprintEnter`
  (slab test against a building footprint extruded to its roof height, returns
  metres along the ray), and `worldToMini` / `miniToWorld` / `miniScale` for the
  minimap projection.
- `client/src/world-index.ts` — one flat index of every clickable building
  (home, office, shop, the 9 district shells, the 7 services, 4 farms, the
  airport terminal) built from the same sim data the town draws, plus a
  smart-object/location id → place name map. No new gameplay data.
- `client/src/inspector.ts` — the card: clicking Alex, a named person, a car,
  Alex's car, an animal, Biscuit or a building opens a small panel that names it
  and shows what it is doing right now, re-read from SimState each tick. `×` or
  `Esc` closes it; a target that despawns closes the card itself. `inspectText`
  is pure and unit-tested.
- `client/src/minimap.ts` — 180 px canvas: roads, building rectangles and door
  pins painted once into an offscreen canvas, then blitted so a frame only moves
  dots. Alex is a cyan dot with a ring that pulses while time runs and goes solid
  when paused; named people are white dots; a faint ring shows the crowd's
  materialise radius. Clicking the map walks Alex to the nearest path node.
- `client/src/action-labels.ts` — the verb table lifted out of `main.ts`, now
  shared by the label above Alex and the inspector card.
- `main.ts` — a click first tries to inspect (bodies by screen proximity, then a
  building by ray, compared against the ground hit so a wall in front wins and
  one behind the pavement does not); only an empty-ground click still queues a
  walk (step 2.5 unchanged). The building Alex is standing in never intercepts,
  so his floor stays clickable in the cutaway. Minimap and card live in the HUD
  corners; the hint card lists the new controls.

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **77 files, 721 tests passed** (new `tests/inspect.test.ts` 13,
  `tests/minimap.test.ts` 2).
- `npm run build` clean (same >500 kB Three note).
- `node scripts/check-inspect.mjs` (headless Chrome, dev on :5173) → PASS:
  minimap canvas exists and is painted; card starts hidden; index lists 25
  buildings; clicking Alex opens "Alex Morgan · walking"; clicking a named
  person opens their card by name and job ("Diane Morgan", "Sam Okafor"); a
  roof click in overview opens the school's card ("Brightwater Primary School ·
  school"); a ground click still queues a walk (`null → "-80,5"`); `Esc` closes
  the card; **no console errors**.
- Draw cost: minimap and card are DOM/canvas, so the WebGL frame is unchanged —
  follow view **67–84 calls / 11.5–18.6k tris**, overview **134 calls / 13.5k
  tris**. Headless software-GL fps 21–37, as before; the 180 px canvas repaints
  at 6 Hz, not per frame.
- Screenshot: `shots/step114-inspect.jpg` (overview, school card open, minimap
  with Alex's dot and the crowd ring).

**Known issues:** the inspector picks bodies by screen proximity to a single
torso point, not a true ray, so a very thin animal needs the cursor close; two
bodies overlapping at the same pixel resolve by depth, which can differ from
what the silhouette shows. Buildings are clickable only from their block test,
so a roof overhang past the footprint is not clickable. The minimap is
north-up and fixed-scale (no rotation, no zoom) and does not draw cars, animals
or pedestrians — only named people. The map's building rects come from
footprints, so two buildings that share a footprint (a shell plus a shed) draw
as one box.

**Next:** Step 11.5 — sound (optional).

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
