# PROGRESS.md — LifeSim build log

One entry per completed step from `instruction.md`. Each entry: step number,
what changed, how to run/verify it, known issues.

---

Older entries: docs/progress-archive.md (do not read unless asked)

## Step 11.1 — Detailed home

**Done**

- `sim/home.ts`: the home now has an `interior` list of boxes kept **separate**
  from the shell `boxes`, so the renderer can draw the shell cheaply and add the
  detail only while you are near. Added `kind: 'prop'` to `HouseBox`.
  - Two small rooms: a bedroom (north-west) and a bathroom (south-west), each a
    pair of partition walls (sage, not the shell cream) with a **door gap** in
    the east side, plus a per-room floor patch (wood bedroom, tiled bathroom)
    a few mm proud of the shell floor.
  - Props (non-interactive, no smart object behind them): living-room rug,
    coffee table, floor lamp, plant by the door; kitchen counter + shelf and a
    tall cupboard beside the fridge; bedroom rug and a wall picture; bathroom
    mirror and towel rail.
  - 19 interior boxes total; all strictly inside the footprint; deterministic.
- `client/src/main.ts`: the interior is **built lazily** on the first approach
  and then only drawn while the camera is within `HOME_INTERIOR_RANGE` (45 m) of
  the house — one distance check per frame, no allocation. Debug handles
  `__homeInterior()` (loaded / visible / boxes) and `__setHomeInteriorRange()`
  so a headless check can prove the toggle without fighting the camera rig.
- `tests/home.test.ts` (+4): interior has partitions + props, all inside the
  footprint, kept out of the shell boxes (shell still 11 boxes, no props),
  every furniture object clear of every partition (door gaps usable), and
  reproducible.

**Verify**

- `npm test` → **74 files, 690 tests passed** (+4).
- `npm run lint` → No issues found. `npm run build` → clean (same >500 kB Three
  note).
- `APP_URL=http://localhost:5201 node scripts/check-home-interior.mjs` →
  `PASS: 19 interior boxes, visible near (80 calls, 9942 tris), hidden far
  (73 calls), saves 7 calls while away`.
- `shots/home-interior.jpg` — three-quarter view at midday: bedroom partition +
  bed, bathroom partition + shower, wood bedroom floor, rug, counter and
  cupboard all read inside the open-roof house.

**Known issues:** the partitions are thin boxes, not cut door frames; the
character still walks straight through the walls to reach furniture (the same
straight-leg `approachObjectAction` as before — real indoor nodes are a later
step), so the rooms are illustrative, not routing. Interior detail is one extra
`createBuildingMesh` (a handful of instanced draw calls) that shows only near the
house; it is not LOD'd per preset yet (step 14.26). Bathroom and bedroom have no
objects of their own beyond the existing shower/bed. Other buildings (office,
shop) still have no interior — that is step 11.2 and later.

**Next:** Step 11.2 — workplace interior (office desks, meeting room, coffee
area, coworkers at desks).

---

## Step 11.2 — Workplace interior, roofs, cutaway, indoor follow camera

**Done**

- **Roofs are sim data, separate from shells.** `sim/home.ts` exports
  `roofBox(...)` and a `RoofGroup` shape; `Home`, `Office`, `Shop`, `District`,
  `DistrictBuilding`, `Services`, `Farm` and `Airport` each gained a `roofs:
  HouseBox[]` and no longer put the roof slab in their shell `boxes`. Footprints,
  entrances and smart-object positions are untouched, so roof shape/height is
  visual only. 32 roof boxes across 25 buildings (`kind: 'roof'`).
- `client/src/roofs.ts` — one instanced mesh per palette colour (8), unit box,
  `materialFor(colour)`. `setHidden(reveal, footprint, dt)` shrinks the roof
  inside that footprint to nothing and grows it back (0.25 s smoothstep, matrix
  rewritten only while a value moves — no per-frame allocation). `setRoofsOn`
  flips layer visibility, so `R` costs two flags and no matrix work.
  `shortcut:` comment records that roofs are scaled per instance and the layer
  must be rebuilt if roofs ever animate.
- `client/src/cutaway.ts` — owns the roof layer, one `PointLight(0xffd9a8, …)`
  per interior (intensity 0 ↔ 1.1, never toggling `.visible`, so no material
  recompile), and lazy interiors: built on first approach, drawn only within
  45 m of the camera. `update(character, camera, dt)` picks the building from
  the character point, else the camera point, and hides that roof.
- `client/src/camera.ts` — indoor follow mode. Eased `indoorT` blends distance
  (min(dist, 3.6)), pitch (min 0.62 rad) and clamps the look-at into the
  footprint ±0.35 m and under `INDOOR_CEILING − 0.45` (2.05 m). An AABB slab
  test (`slabEnter`, 6 divisions, no allocation) pulls the camera in along the
  eye→camera line when a wall or tall prop blocks it, standing off 0.25 m.
- `client/src/main.ts` — `R` key (`cutaway.setRoofsOn(!roofsOn)`); indoor test
  is a plain loop over `indoorBuildings` with a reused bounds object, so the
  frame loop allocates nothing; `collidersFor` treats every wall plus interior
  boxes ≥1.3 m tall as blockers.
- `sim/office.ts` — `createOfficeInterior`: carpet, two coworker desks with
  seated coworkers, a 3-laptop collaboration bench, a glass meeting room with
  a 1 m doorway gap and four chairs, plant and cabinet. 26 boxes, deterministic,
  all inside the footprint.
- `client/src/hint.ts` — `R  force roofs on / off`.
- `BACKLOG.md` — chores as smart-object actions, and per-room ceilings /
  furniture-aware pull-in.
- Tests (+5, 695 total): roof kept out of every shell, one roof per building
  covering its footprint, `district.roofs.length === buildings.length`, office
  interior > 10 boxes inside the footprint with a prop and a floor, shop roof
  separate.

**Verify**

- `npx tsc --noEmit` → clean. `npm run lint` → No issues found.
  `npx vitest run` → **74 files, 695 tests passed**. `npm run build` → clean
  (same >500 kB Three note).
- `APP_URL=http://localhost:5201 node scripts/check-roofs-office.mjs` →
  `PASS: 32 roof instances in 8 calls; standing in the home hides 1 roof(s)
  (home interior loaded true), in the office hides 1 (office interior loaded
  true); outdoors hides 0, restored to 0; R leaves 0 roof calls visible`.
- `APP_URL=http://localhost:5201 node scripts/check-home-interior.mjs` →
  `PASS: 19 interior boxes, visible near (73 calls, 9570 tris), hidden far
  (66 calls), saves 7 calls while away`.
- Indoor camera swept over a 7×7 grid of standing spots in both the home and
  the office: 0/49 samples outside the walls, 0/49 above the ceiling, camera
  y a constant 2.05 m; stepping back outside returns it to the outdoor follow.
- Roof fade sampled per frame: scale 9.4 → 0 over 7 frames on entry and back
  the same on exit.
- Draw calls and triangles, same camera offset, cutaway pinned:
  outdoors **113 calls / 11,568 tris**, indoors-home **71 / 9,162**,
  indoors-office **79 / 9,332**. All far under the ~300 budget.
- fps: **21.8** in headless `--disable-gpu` Chrome. That is software GL and
  fill-rate bound (step 9.4 note at ~41 fps on the same rig when this was last
  measured); roofs on vs off measured 21.7 vs 21.6, so the roof layer is not
  the cost. **No honest desktop-GPU number was taken this step** — treat the
  60 fps claim as unverified until step 12.1 profiles on real hardware.
- `shots/step112-office.jpg` — open-roof office from above: desk cluster with
  seated coworkers, meeting room, props.

**Known issues:** walls are not hidden, only the roof — the indoor camera is
clamped inside the footprint and pulls in front of walls instead, which meets
"never look through the back of a wall" without extra transparent meshes. The
seated coworkers and desks are plain prop boxes (Step 11.3 gives real people).
One ceiling height (2.5 m) for every building. Farm and airport roofs are
per-box hide units, not per building. Interior detail is not LOD'd per preset
(step 12.2). The character still walks straight through walls (same straight-leg
approach as before).

**Next:** Step 11.3 — better character models and animations.

---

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
