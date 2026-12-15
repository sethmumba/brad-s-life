# Progress archive

Older PROGRESS.md entries, moved by scripts/archive-progress.mjs. Append-only.

## Step 0.1 — Repo and folders

**Done:** Created the folder structure from `CLAUDE.md` §3:

```
/client   renderer, camera, UI, debug panels (Three.js here only)
/sim      clock, world graph, agents, needs, actions, traffic (no Three.js)
/mind     prompts, memory, retrieval, planner, validators, fallback AI (no Three.js)
/server   LLM proxy, persistence (SQLite), rate limiting, cost logging, notifier
/assets   models, textures
/tests    headless sim + mind tests
/scripts  notify.mjs and helper scripts
```

- Added `.gitignore` (ignores `.env`, `node_modules`, `*.sqlite`, `dist`, logs,
  coverage, editor/OS files; keeps `.env.example`).
- Created empty `PROGRESS.md`, `DECISIONS.md`, `BACKLOG.md`.
- Git repo already initialised (existing `first commit`); placed the new step on
  top of it.
- Folder placeholders are kept with `.gitkeep` so the empty dirs are tracked.

**Verify:** `git status`, `ls` — all folders exist; `.env` is ignored.

**Known issues:** none.

**Next:** Step 0.2 — TypeScript/Vite/Vitest/ESLint+Prettier tooling and npm scripts.

---

## Step 0.2 — Tooling

**Done:** Single-root npm workspace (`type: module`) with:

- `tsconfig.json` — strict, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`
  (lets Node 24 run `.ts` directly, so `/sim` stays headless), `noEmit` (Vite
  builds the client; `tsc` is type-check only). Includes `client`, `sim`,
  `mind`, `server`, `tests`.
- `vite.config.ts` — root `client/`, build out to `dist/`.
- `vitest.config.ts` — tests in `tests/**/*.test.ts`.
- `eslint.config.js` — flat config: `@eslint/js` + `typescript-eslint` +
  `eslint-config-prettier`; browser + node globals.
- `.prettierrc.json` (single quotes, 80-ish) and `.prettierignore`.
- Placeholders so every check has something to run: `client/index.html`,
  `client/src/main.ts`, `tests/smoke.test.ts`, `sim/headless.ts`.
- Dev deps: typescript, vite, vitest, eslint, @eslint/js, typescript-eslint,
  eslint-config-prettier, prettier, globals.

**Scripts:** `dev`, `build`, `test`, `lint`, `format`, `sim:headless`.

**Verify:**

- `npm test` → 1 file, 1 test passed.
- `npm run build` → `tsc --noEmit` clean, Vite built `dist/` (0.73 kB js).
- `npm run lint` → no issues.
- `npm run sim:headless` → prints `lifesim headless: no sim yet`.
- `npm run dev` → Vite serves the placeholder page.

**Known issues:** no `Three.js` dependency yet (Step 1.1). `sim:headless` is a
stub until the clock exists (Step 1.6). `scripts/notify.mjs` is still the
print-only stub; the real nodemailer version is Step 0.4. `prettier --check`
flags the pre-existing docs and that stub; Prettier is not run over them until
`format` is invoked.

**Next:** Step 0.3 — `.env.example` plus a `/server` config loader.

---

## Step 0.3 — Environment file

**Done:**

- `.env.example` — every key from `CLAUDE.md` §7, secrets blank, non-secret
  defaults filled in.
- `server/config.ts` — `loadConfig(env = process.env)` returns a typed `Config`.
  Required: `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`. Everything else has the
  documented default. Fails with `ConfigError` naming the variable (never its
  value). Validates the URL, non-negative integers, and `true`/`false` booleans;
  strips trailing slashes from the base URL. Takes the env object as a parameter
  so it stays headless and testable.
- `tests/config.test.ts` — 7 tests: defaults, overrides, missing var, blank var,
  bad URL, bad numbers, bad boolean.
- `scripts/check-config.mjs` + `npm run config:check` — prints the loaded
  non-secret settings and `<set>`/`<empty>` for the key, never the key. Uses
  `node --env-file-if-exists=.env` so it also runs without a `.env`.
- Added `@types/node` and `"node"` to `tsconfig` `types` (`process.env` typing).

**Verify:**

- `npm test` → 2 files, 8 tests passed.
- `npm run build` → `tsc --noEmit` clean, Vite build ok.
- `npm run lint` → no issues.
- `npm run config:check` → `config ok`, key shown as `<set>`.
- `git check-ignore -v .env` → ignored by `.gitignore:2`; nothing secret is
  tracked.

**Known issues:** `scripts/notify.mjs` still the print/log stub (Step 0.4).

**Next:** Step 0.4 — real `scripts/notify.mjs` with nodemailer.

---

## Step 0.4 — Notification script

**Done:**

- `scripts/notify.mjs` — takes the message from argv, loads `.env` itself via
  `process.loadEnvFile` (so no flag needed). If `SMTP_HOST` and `NOTIFY_TO` are
  both set it sends via `nodemailer`; otherwise it prints the line and appends to
  `notifications.log` and exits 0.
- If SMTP send throws, it logs the error message and falls back to the log file
  — the build protocol never breaks on email trouble. Credentials are never
  printed.
- `smtpConfigFromEnv` exported and unit-tested (4 tests) — the actual send is not
  unit-tested (no SMTP in CI).
- `tests/notify.test.ts` — config parsing: unconfigured → `null`, defaults,
  `port`/`secure`, sender fallback, and no secret leak.
- `scripts/notify.d.mts` — type declaration so strict `tsc` can type-check the
  test import of the `.mjs` file.

**Verify:**

- `node scripts/notify.mjs "test"` → sent an email (`sent: <message-id>`).
- `npm test` → 3 files, 12 tests passed.
- `npm run build` → clean. `npm run lint` → no issues.

**Known issues:** none.

**Next:** Phase 1 — Step 1.1, blank Three.js scene in `/client`.

---

## Step 1.1 — Blank Three.js scene

**Done:**

- `three@0.187` + `@types/three` installed.
- `client/src/main.ts` — WebGL renderer (pixel ratio capped at 2), `Scene` with
  `0x87b8d8` sky background, `PerspectiveCamera` (60° fov, 0.1–200), resize
  handler that updates aspect + size, and `renderer.setAnimationLoop`.
- `client/index.html` — page background switched from sky blue to `#101010`, so a
  failed canvas is visibly wrong instead of blending into a fake sky.

**Verify:**

- `npm run dev` → serves `200`; page loads Three from Vite's dep cache.
- Headless Chrome screenshot of the page is sky blue `rgb(135,184,216)`
  (`0x87b8d8`) across the frame. A temporary `?probe` magenta background shot
  returned `rgb(255,0,255)`, proving the canvas — not the page background —
  paints. Probe removed afterwards.
- `npm run build` clean (only Vite's >500 kB chunk-size note, expected with
  Three), `npm run lint` no issues, `npm test` 12 passed.

**Known issues:** the 525 kB client chunk triggers Vite's size warning; that is
just Three.js and is fine for now. No stats overlay or light yet (Steps 1.2/1.3).

**Next:** Step 1.2 — ground plane, hemisphere + directional light, matching fog.

---

## Step 1.2 — Ground and light

**Done:**

- `client/src/main.ts`:
  - 400×400 `PlaneGeometry` rotated flat, `MeshLambertMaterial` green
    (`0x5f8a4a`).
  - `THREE.Fog` with the sky colour `0x87b8d8`, near 40 / far 140, so the plane
    fades into the sky with no visible far edge.
  - `HemisphereLight` (sky `0xbfd9ee`, ground `0x46603a`, intensity 0.9) for the
    bounce, plus a warm `DirectionalLight` (2.2) at `(30, 50, 20)` for
    direction.

**Verify:**

- Headless Chrome screenshot shows sky above and green ground below.
- Pixel column sample down the centre: sky `135,184,216` → transition over
  y=62–85 → ground `81,117,57`, i.e. the fog gradient is real.
- `npm run build` clean, `npm run lint` clean, `npm test` 12 passed.

**Known issues:** no shadows on the directional light yet (deferred per §5, small
shadow frustum; not asked for this step). Ground is uniformly lit; landmarks
arrive in Phase 2.

**Next:** Step 1.3 — FPS / draw-call / triangle stats overlay.

---

## Step 1.3 — Stats overlay

**Done:**

- `client/src/stats.ts` — `createStatsOverlay(renderer)` returns a per-frame
  function. Builds a fixed top-left `<div>` (`#stats`, monospace, translucent)
  once, writes `fps`, `calls`, `tris` from `renderer.info.render`, refreshed
  every 250 ms so the DOM is touched ~4×/s, not every frame. First frame only
  sets the time baseline so fps never starts at zero.
- `client/src/main.ts` — overlay created after the renderer, called each frame
  after `renderer.render`.

**Verify:**

- Screenshot shows the panel over the scene: `fps`, `calls 1`, `tris 2` for the
  single ground plane.
- Two runs at different budgets gave `fps 33` then `fps 45`; values are live, not
  static.
- Recenter/decode checks: panel background pixel `66,94,113` = the translucent
  panel over sky.
- `npm run build`, `npm run lint`, `npm test` (12) all pass.

**Known issues:** headless software WebGL reports low fps (33–45); real GPU will
be 60. Calls/tris are numbers only — a graph is not requested yet.

**Next:** Step 1.4 — capsule character standing on the ground.

---

## Step 1.4 — Capsule character

**Done:**

- `client/src/character.ts` — `createCharacter()` returns a blue
  (`0x2f6fd0`) `CapsuleGeometry` (r 0.3, straight 1.1 → ~1.7 m tall,
  `MeshLambertMaterial`). Mesh is y-offset to `LENGTH/2 + RADIUS + 0.02` so the
  bottom sits on the ground with 2 cm clearance against z-fighting.
- `client/src/main.ts` — character created after the camera and added to the
  scene at the origin.

**Verify:**

- Screenshot: blue capsule upright at screen centre (world origin), touching the
  ground; stats show `calls 2`, `tris 146`.
- `npm run build`, `npm run lint`, `npm test` (12) all pass.

**Known issues:** no shadow under the character (shadows are Step 12.4), so it
reads slightly floaty. No name yet — `world.md` §4 names the character "Alex
Morgan"; that data file is a later step.

**Next:** Step 1.5 — third-person follow, free-fly and top-down camera modes.

---

## Step 1.6 — Sim clock (`/sim`, no Three.js)

**Done:**

- `sim/clock.ts` — `SimClock` with a fixed timestep at `TICKS_PER_SECOND = 6`
  (inside the 5–10/s band). `tick()` advances game time; `advance(realSeconds)`
  runs whole ticks and keeps the fractional remainder, so a variable frame delta
  never changes the result. Speed (`0 | 1 | 2 | 5 | 20`) scales game time per
  tick, never the tick rate, so every speed is deterministic.
- Game time: 1 real second = 60 game seconds at 1×, so one game day is 24 real
  minutes. `state` exposes year, dayOfYear (1–365), weekday (0 = Monday),
  season, hour, minute, second, paused. `formatTime()` gives zero-padded
  `HH:MM`.
- Seasons by day of year: spring ≤91, summer ≤182, autumn ≤273, winter rest.
- `sim/headless.ts` now runs one full game day at 20× with no renderer.
- `tests/clock.test.ts` — 12 tests: start state, range guards, fixed tick,
  pause, invalid speed, speed scaling with fixed tick rate, remainder carry,
  day/weekday and year rollover, season boundaries, bad input, determinism.

**Verify:**

- `npm test` → 4 files, 24 tests passed.
- `npm run lint` → no issues. `npm run build` → clean.
- `npm run sim:headless` → `lifesim clock: year 1, day 2 (Tuesday), 07:00, spring`.

**Known issues:** clock not wired into the client yet (HUD is Step 1.8, worker
Step 1.7). 1× is 1 game minute per real second; tune if it feels slow.

**Next:** Step 1.7 — sim in a Web Worker with render interpolation.

---

## Step 1.7 — Sim worker and render interpolation

**Done:**

- `sim/state.ts` — headless-safe `SimState` / `CharacterState` types plus `computeState(clock, tick)`, which deterministically derives the character's position from game time (slow circle around the origin). No Three.js, no DOM.
- `client/src/worker.ts` — Web Worker that drives `SimClock` at real-time and posts a `SimState` to the client each tick (~6 ticks/s). No DOM, no Three.js.
- `client/src/main.ts` — creates the worker (`new Worker(new URL('./worker.ts', import.meta.url))`), receives states, interpolates the character position between the last two states each frame for smooth 60 fps rendering even at 5 ticks/s.
- `tests/state.test.ts` — 4 tests: determinism, reproducibility, fixed-radius circular motion, clock time carried into state.

**Verify:**

- `npm test` → 5 files, 28 tests passed.
- `npm run lint` → no issues.
- `npm run build` → clean.
- `npm run sim:headless` → `lifesim clock: year 1, day 2 (Tuesday), 07:00, spring`.
- Vite builds the worker as a separate chunk (`dist/assets/worker-*.js`).

**Known issues:** character position is purely visual interpolation of a time-driven path (no action/AI yet — Phase 3). Clock not yet wired to the HUD (Step 1.8).

**Next:** Step 1.8 — Clock HUD.

---

## Step 1.8 — Clock HUD

**Done:**

- `sim/state.ts` — `SimState` now carries `speed`; `computeState` includes speed in posted state.
- `client/src/hud.ts` (new) — `createHud(worker)` builds a top-right panel showing `HH:MM:SS`, weekday/day-of-year date, and speed buttons (Pause / 1× / 2× / 5× / 20×). Active button is highlighted. Clicking a button posts `{ speed }` to the worker.
- `client/src/worker.ts` — listens for `{ speed }` messages and applies them via `clock.setSpeed()`.
- `client/src/main.ts` — wires the HUD to worker messages, and adds `applyDayNight(secondsOfDay)` which drives sky colour, fog colour, sun angle/intensity, and hemisphere light intensity from game time. Colours are keyed by time-of-day (midnight → dawn → day → dusk → midnight) and linearly interpolated, so the sky cycles every game day.
- `tests/state.test.ts` — updated to assert speed is carried through `SimState`.

**Verify:**

- `npm test` → 5 files, 28 tests passed.
- `npm run lint` → clean.
- `npm run build` → clean.
- `npm run sim:headless` → `lifesim clock: year 1, day 2 (Tuesday), 07:00, spring`.

**Known issues:** speed buttons affect the sim clock but there's no LLM/AI yet (Phase 6). Day/night transitions are interpolated smoothly rather than discrete lighting presets (fine for Low quality).

**Next:** Step 2.1 — Graph data model (`/sim`).

---

## Step 1.8 — Audit and fixes (Steps 1.6–1.8)

Audited 1.6–1.8 against `instruction.md` and `CLAUDE.md`. Most passed; four
real bugs found and fixed with the smallest change:

1. **Worker never ran in dev** (blocked the whole HUD). `main.ts` created the
   worker without `{ type: 'module' }`; Vite served it as a classic script, so
   `import` threw `Cannot use import statement outside a module` and no
   `SimState` ever reached the client — the HUD readout stayed blank with only
   the speed buttons visible. Fixed by `new Worker(url, { type: 'module' })`.
2. **HUD weekday off by one.** `hud.ts` re-derived the weekday from
   `dayOfYear % 7`; the clock's day 1 is Monday (index 0), so day 1 showed
   "Tue". `SimState` now carries `weekday` and `season` straight from the clock
   (`sim/state.ts`), and the HUD reads them. Date line is now
   `Mon · day 1 · spring`.
3. **Pause button never highlighted.** The worker only posted on `ticksRun > 0`,
   so at speed 0 nothing was sent; and the HUD throttles to 250 ms, which could
   also swallow the one post that follows a pause. Worker now re-posts on every
   speed change (`worker.ts`), and the HUD bypasses the throttle when speed
   changes (`hud.ts`).
4. **Allocations in the frame loop** (violates `CLAUDE.md` §5). Removed two
   `new THREE.Color` per frame (mutate `background`/`fog.color` in place),
   the per-frame `scene.children.find` for the hemisphere light (held by
   reference), and the per-frame `{x,y,z}` object in `interpolatedPosition`
   (reused scratch object).

Also: HUD now imports the shared `SPEEDS` from `sim/clock.ts` instead of
duplicating it.

**Verify:**

- `npm test` → 5 files, 29 tests passed (added a weekday/season carry test).
- `npm run lint` → clean. `npm run build` → clean (only the pre-existing
  Three chunk-size note). `npm run sim:headless` → unchanged.
- `grep -rn three sim/` → no matches (sim still Three.js-free).
- Browser (headless Chrome + CDP, `http://localhost:5173`): HUD reads
  `07:04:00 | Mon · day 1 · spring`; Pause freezes the time and highlights;
  20× advances and highlights. Captured screenshots at 00, 05, 06, 12, 18, 23
  game hours: night dark-navy and still readable, dawn/dusk orange, midday blue,
  fog tracks sky at every hour, no jump at midnight.

**Known issues:** speed buttons affect the sim clock but there's no LLM/AI yet
(Phase 6).

---

## Step 2.1 — Graph data model

**Done:**

- `sim/graph.ts` — `Graph` class shared by the pedestrian and road networks.
  Nodes are `{ id, x, z }`. Edges are **undirected**, carry a `cost` (default
  straight-line distance) and a `type` (`sidewalk | road | crossing | park_path |
  farm_track`), and are reachable from both ends. `addEdge` rejects self edges,
  duplicates, unknown nodes and non-positive/NaN costs; `addNode` rejects
  duplicate ids and NaN positions. `neighbours(id)` returns a copy of
  `{ node, edge }` pairs in insertion order, so callers can't mutate internals.
  No Three.js, no DOM.
- `tests/graph.test.ts` — 9 tests: add/read nodes, duplicate + invalid node
  rejection, edge with default distance cost and type, explicit cost, bad-edge
  rejection (self, duplicate, unknown, zero/NaN cost), neighbours from both ends
  with their edge, unknown-node neighbours, and no internal-array leak, plus
  `edgeCost` distance.

**Verify:**

- `npm test` → 6 files, 39 tests passed.
- `npm run lint` → clean. `npm run build` → clean (only the pre-existing Three
  chunk-size note).
- `grep -rn three sim/` → no matches.

**Known issues:** the graph is undirected only. One-way road lanes are Step 5.1
(a lane graph), which will add direction without changing the pedestrian use.

**Next:** Step 2.2 — A* pathfinding on the graph.

---

## Step 2.2 — A* pathfinding

**Done:**

- `sim/pathfinding.ts` — `findPath(graph, from, to)` runs A* over the shared
  `Graph` and returns `{ nodes, steps, cost }` (`steps` carries the edge used to
  reach each node, `undefined` on the start), or `null` when unreachable.
  Euclidean heuristic (admissible and consistent). Nodes are **not closed**: a
  cheaper `g` re-queues a node, so an overestimating/relaxed heuristic still
  finds the optimum. Stale queue entries are skipped by comparing `f` to
  `g + h`. Deterministic: ties break by insertion order, no `Math.random`.
  `MinHeap` (push/pop only) keeps the open set cheap. No Three.js, no DOM.
- `tests/pathfinding.test.ts` — 11 tests: trivial single node, straight chain
  (order + edge types + cost), reverse direction (undirected), shortest route
  around a square, cheaper detour beats a costly direct edge, unreachable
  target → null, disconnected component → null, unknown id throws, determinism
  across repeats, optimal cost on a 4×4 grid, and `MinHeap` ordering.

**Verify:**

- `npm test` → 7 files, 50 tests passed.
- `npm run lint` → clean. `npm run build` → clean (only the pre-existing Three
  chunk-size note).
- `grep -rn three sim/` → no matches.
- Headless spot check: `a→b→c` chain cost 20; a 100-cost direct edge loses to a
  1+1 detour (cost 2).

**Known issues:** unknown start/target ids throw (consistent with `Graph`); a
caller that has a raw coordinate must snap it to the nearest node itself — that
snapping helper arrives with click-to-move (Step 2.5).

**Next:** Step 2.3 — tiny hand-made test map with roads and sidewalks.

---

## Step 2.3 — Tiny test map

**Done:**

- `sim/map.ts` — headless map data: 3 roads (main street on z=0, cross street on
  x=0, side street on z=-40), sidewalks 5 m off each road centre line, and zebra
  crossings where sidewalks span a road. Polylines share corner coordinates, so
  the pedestrian graph joins up with no glue code. `createTestMap()` returns
  `{ roads, intersections, graph }`; `nodeId(x, z)` gives stable ids.
- `Graph.edges()` (unique edges, insertion order) and `Graph.nodes()` added so
  the renderer can draw data straight from the graph.
- `client/src/town.ts` — roads as instanced dark-grey boxes, sidewalks and
  crossings as instanced light-grey boxes (2 draw calls), plus a debug overlay
  (yellow `LineSegments` for edges, cyan `Points` for nodes) toggled by **G**.
  Three.js stays in `/client`; the map data is `/sim`.
- `client/src/main.ts` wires the town into the scene; `hint.ts` lists the G key.
- `tests/map.test.ts` — 7 tests: three roads with right orientations, two
  intersections, sidewalk+crossing edge types, every node connected (polylines
  share corners), reproducible builds, a long cross-map A* route, crossing spans.

**Verify:**

- `npm test` → 8 files, 57 tests passed.
- `npm run lint` → clean. `npm run build` → clean.
- Headless Chrome screenshots: roads dark grey, sidewalks light grey, character
  on the crossing; stats `calls 4`, `tris 398`. With the graph overlay on (G):
  `calls 6`, yellow edges + cyan nodes drawn along every sidewalk.

**Known issues:** roads are flat boxes with no lane markings or kerbs (cosmetic,
later). The map is deliberately tiny (Phase 2 test map); the real town layout is
Step 4.7. `intersections` data exists but is not rendered yet.

**Next:** Step 2.4 — walk the character along a path between two nodes.

---

## Step 2.4 — Walking

**Done:**

- `sim/walker.ts` — `Walker` walks an A* `Path` at a believable pace. Speed is
  1.4 m **per real second**, converted to game seconds and scaled by the clock
  speed, so it stays right at every speed preset (1× = human pace, 20× = 20×).
  `tick(speed)` consumes the tick's distance budget across legs, carrying the
  leftover into the next leg, so a corner is never overshot. Reports
  `{ x, z, heading, moving }`; heading is `atan2(dx, dz)` so a +Z-facing body
  points along travel. Stops exactly on the last node. No Three.js, no DOM.
- `sim/state.ts` — `computeState(clock, tick, body)` now takes the walker
  snapshot instead of the old time-driven circle. `CharacterState` gained
  `heading` and `moving`.
- `client/src/worker.ts` — builds the tiny map, finds a long A* route
  (`-80,-5` → `80,-35`) and walks it. One `walker.tick(clock.speed)` per fixed
  sim tick, so body progress tracks game time at every speed.
- `client/src/main.ts` — interpolates heading with a shortest-arc lerp (no spin
  across the ±π seam) and sets `character.rotation.y`, so the body faces travel.
  Y is pinned to the standing offset (`CHARACTER_Y`, exported from
  `character.ts`).
- `tests/walker.test.ts` — 8 tests: start pose/heading, per-tick distance,
  speed scaling, paused, corner turn + stop on the last node, stays on the
  path, determinism, single-node path.
- `tests/state.test.ts` — rewritten for the walker-supplied body (carries
  heading/moving, reproducible, clock fields).

**Verify:**

- `npm test` → 9 files, 64 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (pre-existing Three
  chunk-size note only).
- Headless Chrome + CDP, sampling `__character.position` every second: the
  capsule walks the sidewalk at ~1.4 m/s (x −79 → −39 over ~30 s), z locked at
  −5 (sidewalk centre line), `rotation.y` = 1.57 heading east. Travelled 119 m
  in 32 s. Screenshot: blue capsule standing on the light-grey sidewalk, follow
  camera tracking it.

**Known issues:** the walk route is hard-coded in the worker (click-to-move is
Step 2.5). The capsule is symmetric about Y, so heading is only visible in
motion until the walk animation (Step 2.6). No turn-in-place easing — the body
snaps to each new leg's heading.

**Next:** Step 2.5 — click to move to the nearest graph node.

---

## Step 2.5 — Click to move

**Done:**

- `sim/graph.ts` — `nearest(x, z)` and `nearestEdgeNodes(x, z)` (endpoints of the
  edge closest to a point, via a point-to-segment distance). A walking body is
  always on an edge, so those two nodes are the only ones it can rejoin.
- `sim/walker.ts` — `walkTo(graph, x, z, targetId)` resolves a click target into
  a `Walker`. It tries **both** endpoints of the nearest edge and takes the
  cheaper `(body → node) + A* cost`, then prepends the body's current position.
  That stops a click ahead from walking backwards to a node behind it (a first
  attempt tried every node and could rejoin at a disconnected one, so
  `walkTo` wrongly "found" a route; fixed by restricting candidates to the
  body's own edge). Returns null for unknown/unreachable targets.
- `client/src/worker.ts` — accepts `{ walkTo: nodeId }` alongside `{ speed }`.
  Each route replaces the old one and starts from the body's current spot, so
  repeated clicks reroute with no snap.
- `client/src/main.ts` — pointer up with ≤5 px movement (so camera drags do not
  move the character) raycasts the ground plane, snaps to the nearest node and
  posts the node id. Debug handle `__lastClick` records hit point + node.
- `client/src/hint.ts` — added the `CLICK` line.
- `tests/graph.test.ts` — +3: nearest node, empty graph, nearest edge endpoints.
- `tests/walker.test.ts` — +4: off-node rejoin, walkTo route, unknown target,
  unreachable target, and "does not walk backwards to a node behind the body".

**Verify:**

- `npm test` → 9 files, 72 tests passed.
- `npm run lint` → clean. `npm run build` → clean (pre-existing Three chunk-size
  note only).
- Headless Chrome + CDP, top-down view, clicking the map: clicks resolve to the
  right node (`__lastClick.node`), the body walks toward each click, a second
  click to the far side reroutes it **forward** (x −69 → −62, no westward
  detour), and a repeat click mid-walk keeps it moving.
- Screenshot: capsule walking east along the sidewalk after a click.

**Known issues:** clicks only reach the pedestrian graph (the nearest sidewalk
node); clicking a road snaps to the nearest sidewalk node, which is intended for
step 2.5. No destination marker. Route is still a single walk — no queue, no
actions (`go_to` arrives in Phase 3).

**Next:** Step 2.6 — basic procedural walk animation (arm/leg swing or bob).

---

## Step 2.6 — Basic walk animation

**Done:**

- `client/src/character.ts` — `createCharacter()` now returns
  `{ group, update(dt, moving, distanceMoved) }` instead of a bare mesh. A parent
  **group** carries world position + heading (the camera rig and `main.ts` target
  it); the capsule **body child** carries the animation. While walking it bobs
  (`BOB_HEIGHT` 0.05 m, one bob per `BOB_STRIDE_M` 1.4 m of travel) and leans
  forward (`LEAN` 0.1 rad); while idle it breathes (`BREATH` 12 mm slow sine) and
  settles upright. Lean is damped (`1 - exp(-12 dt)`), so stopping eases to rest
  instead of snapping. Bob phase is driven by actual distance moved, so it matches
  the walk speed and stops dead when the body stops. Cheap: two transforms a
  frame, no skinning, no animation system.
- `client/src/main.ts` — renders `character.group` (position x/z + heading), and
  each frame passes `dt`, `currState.character.moving` and the frame's distance
  moved to `character.update`. Added `__worker` debug handle so a headless check
  can drive a walk directly (camera-follow clicks otherwise target the node the
  body stands on).
- `tests/character.test.ts` — 3 tests: bobs + leans while moving, settles upright
  near rest height when idle, deterministic for identical inputs.

**Verify:**

- `npm test` → 10 files, 75 tests passed.
- `npm run lint` → clean. `npm run build` → clean (pre-existing Three chunk-size
  note only).
- Headless Chrome + CDP, driving the worker (`postMessage { walkTo: '80,-5' }`):
  idle → body-Y range 0.008 m (breath), lean 0; walking → body-Y range 0.042 m,
  lean 0.1 rad, 21 sampled frames advancing. Idle and walk are visibly different.
- Screenshot: capsule walking east along the sidewalk, follow camera tracking.

**Known issues:** the body is still a capsule (low-poly human is Step 11.3), so
"walk" reads as a bob + lean, not swinging limbs. The bound `this` in `update` is
fine (arrow closures); no fairness issues. Nav/click UX unchanged from 2.5.

**Next:** Phase 3 — Step 3.1, the needs model.

---

## Step 3.1 — Needs model

**Done:**

- `sim/needs.ts` — the ten needs from `world.md` §4 (`hunger`, `energy`,
  `hygiene`, `social`, `fun`, `bladder`, `stress`, `mood`, `health`, `money`),
  all 0..100 with **higher = better** (hunger 100 = full, bladder 100 = no urge).
  `DECAY_PER_GAME_HOUR` holds the rates: hunger −4, energy −4, bladder −7,
  hygiene −2.5, social −3, fun −3.5, stress +0.8 ambient, money 0 (transactions
  only, so time alone never changes it).
- `advanceNeeds(needs, gameHours)` advances in place and keeps the state
  self-consistent: unmet basic needs (<25) add up to +0.5/h stress each,
  starvation (<15 hunger) and stress >75 wear health down, then `mood` is
  recomputed by `moodFrom` (55% mean of the basic needs, 25% calm, 20% health).
  Everything clamps to 0..100; bad `gameHours` throws.
- `NEED_START` — a rested morning (hunger 70, energy 80, bladder 90,
  stress 20, health 90, money 40). `money` is "financial security" on the same
  scale until the money/bills step.
- `sim/headless.ts` — runs one game day at 20× (200 game seconds per tick, so
  the sample lines are real hours) and prints the needs hourly.
- `tests/needs.test.ts` — 10 tests: per-hour decay rates, money untouched by
  time, mood derived + in range, clamping after 48 h, mood falling when the body
  is neglected, stress accelerating on urgency, health loss while starving,
  a full-day sanity run, decay table completeness, bad input.

**Verify:**

- `npm test` → 11 files, 85 tests passed.
- `npm run lint` → clean. `npm run build` → clean (pre-existing Three
  chunk-size note only).
- `npm run sim:headless` → a believable curve: hunger 70 → 0 by 01:00, energy
  80 → 0 by 03:00, bladder 90 → 0 by 20:00, stress 20 → 74, mood 77 → 24,
  health 90 → 80. Neglect hurts; nothing leaves 0..100.

**Known issues:** nothing consumes or restores needs yet — eating/sleeping
arrives with actions (Step 3.4) and the utility AI (Step 3.5). The headless run
therefore shows a pure decline, not a lived day. Needs are not yet in
`SimState` or the HUD (Step 3.7).

**Next:** Step 3.4 — action system (`go_to`, `eat`, `sleep`, …).

---

## Step 3.3 — First house

**Done:**

- `sim/home.ts` — the home as **data** (no Three.js): an 8×8 m footprint at
  x −49..−41, z −19..−11 (north of the main street, clear of roads and every
  sidewalk node), a floor, four walls (the south wall split into two pieces
  around a 1.2 m door), a door panel, and four furniture boxes: bed, fridge,
  shower, sofa. Each furniture box is also registered as a `SmartObject` at the
  same position:
  - `bed_home` → sleep/nap, 480 game min, energy +70, stress −15
  - `fridge_home` → eat/cook, 30 min, hunger +45
  - `shower_home` → hygiene, 20 min, hygiene +55, stress −5
  - `sofa_home` → relax/fun/social, 45 min, range 2 m
- `client/src/house.ts` — renders those boxes as one `InstancedMesh` per colour
  (7 draw calls for the house), so furniture geometry stays in `/sim` and
  Three.js stays in `/client`.
- `client/src/main.ts` — builds the home once, adds the mesh, keeps a `__home`
  debug handle (data + mesh) for headless checks; added `__renderer`/`__scene`
  handles so a check can render a fixed viewpoint.
- `tests/home.test.ts` — 7 tests: box inventory (1 floor, 5 wall segments, 1
  door, 4 furniture), registry contents and offers, furniture positions match
  their smart objects, all furniture inside the footprint, full-height walls and
  a clear door gap, no footprint overlap with any road or pedestrian node, and
  reproducible output.

**Verify:**

- `npm test` → 13 files, 102 tests passed.
- `npm run lint` → clean. `npm run build` → clean (pre-existing Three
  chunk-size note only).
- Headless Chrome + CDP: `__home` reports 11 boxes, 4 registered objects at the
  expected positions, door at (−45, −11), 7 instanced children. Fixed-camera
  render shows the open-roof house with bed, fridge, shower and sofa inside and
  the door gap in the south wall; render stats `calls 10`, `tris 386`.

**Known issues:** the house has no roof (deliberate, so the camera sees inside —
Step 11.1 adds real interiors/load-on-demand). No entrance link from the door to
the pedestrian graph yet, and the character can walk through walls; both belong
to the location graph (Step 4.1) and the action system's `go_to` (Step 3.4).
`capacity` is not enforced until Step 3.4.

**Next:** Step 3.4 — action system.


---

## Step 3.2 — Smart object model

**Done:**

- `sim/smart-objects.ts` — `SmartObject` (`id`, `type`, `location`, `position`,
  `offers[]`, `useTime` in game minutes, `effects` keyed by `NeedKey`,
  `capacity`, optional `reach`) exactly as `world.md` §8 needs, plus the fixed
  `OFFERS` list (sleep, nap, eat, cook, hygiene, bladder, relax, fun, work,
  study, buy, withdraw, pay_bills, exercise, rest, social, drink, travel, heal,
  learn, teach, farm, feed, feed_pet, walk_pet, fly, wait).
- `SmartObjectRegistry` — `add` (validates id, useTime, capacity, offers,
  position, reach; rejects duplicates and unknown offers), `get`, `all`,
  `byOffer(offer)`, and `nearestOffering(offer, x, z)` which only counts objects
  inside their own `reach` (default `DEFAULT_REACH` 1.5 m) and breaks ties by
  insertion order so runs stay deterministic. `add` copies `offers` so the
  caller can't mutate registry state. `distanceToObject` helper exported.
- Opening hours are deliberately **not** on the object: they come from its
  `location` (Phase 4), so `location` is stored now.
- `tests/smart-objects.test.ts` — 10 tests: add/get/all, duplicate reject, every
  validation path, no internal leak, by-offer order, nearest-offering ("food"
  picks fridge vs cafe by distance), reach respected, custom reach, deterministic
  tie-break, distance helper.

**Verify:**

- `npm test` → 12 files, 95 tests passed.
- `npm run lint` → clean. `npm run build` → clean (pre-existing Three
  chunk-size note only).
- `grep -rn three sim/` → no matches.

**Known issues:** no objects are instantiated yet — the first house registers
them (Step 3.3). `capacity` is stored but not enforced: occupancy tracking
arrives with the action system (Step 3.4).

**Next:** Step 3.3 — first house with furniture registered as smart objects.

## Step 3.4 — Action system

**Done:**

- `sim/actions.ts` — the fixed `ACTION_KINDS` list (all 11 from the step),
  `beginAction(request, ctx)` resolving a request into an `ActiveAction`, and
  `ActiveAction` with `start` / `update(gameMinutes)` / `finish`. Two shapes:
  - **travel** (`go_to`, `drive_to`) — walks the body to a graph node with the
    existing `Walker`; `drive_to` is the same route plus an energy cost until the
    car exists (Step 5.4).
  - **object** (`eat`, `sleep`, `shower`, `use_toilet`, `relax`, `work`, `buy`) —
    needs a smart object in reach offering the matching offer; use time and
    effects come from that object.
  - **timed** (`wait`, `talk_to`) — fixed duration, no object. `talk_to` requires
    a target id (person store arrives in Phase 8).
- Effects are **proportional to game time**: `update(15)` on the 30-minute fridge
  applies half its hunger gain, so a partial action never over/under-applies.
  `finish()` recomputes mood once; a travel action finishes when the walker
  arrives.
- `beginAction` returns `null` — never throws — for an unknown target, an object
  that does not offer the action, or an object out of reach, so the utility AI
  (Step 3.5) can pick something else.
- `sim/needs.ts` — added `applyNeedEffects(needs, effects)` (clamped in place);
  mood deliberately left to the caller so batched effects recompute it once.
- `sim/walker.ts` — `advanceGameSeconds(seconds)` and `remainingDistance()`, so
  an action can advance the walker by its own game minutes instead of a clock
  tick. `tick(speed)` now shares the same `advanceDistance` path (unchanged
  behaviour, all existing walker tests pass).
- `tests/actions.test.ts` — 16 tests: exact action list; eat/sleep/shower/relax
  effects and completion; rejection paths (no object in reach, wrong offer,
  unknown node); `go_to`/`drive_to` travel + energy drain; `wait` is a no-op;
  `talk_to` needs a target; proportional effects at half time; double finish;
  bad minutes; determinism; and a synthetic desk/till/toilet proving
  `work`, `buy`, `use_toilet` and all 11 kinds execute headless.

**Verify:**

- `npm test` → 14 files, 121 tests passed.
- `npm run lint` → clean. `npm run build` → clean (pre-existing Three
  chunk-size note only).
- `npm run sim:headless` → unchanged clock/needs day.
- `grep -rn three sim/` → no matches.

**Known issues:** `work`/`buy`/`use_toilet` have no objects in the world yet
(office, shop and a toilet arrive in Phase 4 / the house extension); the tests
drive them against a synthetic registry. `drive_to` does not actually drive —
it is a walk with an energy cost until the player car exists (Step 5.4).
`talk_to` has no person store until Phase 8. Actions are not yet chosen by
anything (utility AI is Step 3.5) and not rendered (Step 3.6).

**Next:** Step 3.5 — utility AI that scores actions and picks the best.

## Step 3.5 — Utility AI and action queue

**Done:**

- `sim/utility.ts` — `urgency(needValue)` is `(1 - need/100)²`, so a real need
  dwarfs a mild one. `timeBonus(kind, clock)` is a small additive preference
  (sleep at night, meals at 07/12/18, work on weekday 09:00–17:00, and a
  penalty for daytime naps and off-hours work). `scoreActions(ctx)` scores one
  candidate per drive (`use_toilet`, `eat`, `sleep`, `shower`, `relax`, `work`),
  each against the nearest object that offers it, minus
  `0.004 × distance`. `chooseAction(ctx)` returns the best request above
  `CHOICE_THRESHOLD` (0.2) or null when nothing is worth doing. Table order is
  the deterministic tie-break; no `Math.random`. Drives without an object in
  the world (work has no desk until Step 4.2) score nothing, so nothing is
  invented.
- `sim/action-queue.ts` — `ActionQueue` (FIFO `enqueue` / `shift` / `size` /
  `clear`), so a plan or an LLM decision can be handed over as a list.
- `sim/agent.ts` — `CharacterAgent` owns the needs and runs one action at a
  time: needs decay by the tick's game minutes, the current action updates,
  then, when idle, the next request comes from the queue (if any) else the
  utility AI. A blocked object action is not dropped: the agent walks to the
  object with `approachObjectAction` and retries the same request on arrival.
  `history` records `{ at, kind, targetId }` for every action start (feeds the
  life log in Step 3.7).
- `sim/actions.ts` — exported `offerFor(kind)` so the utility AI can ask the
  registry which objects serve an action, and added `approachObjectAction` (a
  `go_to` that walks to a point just inside the object's reach). It is a direct
  leg, not a graph route, because furniture has no graph node; Step 4.1 replaces
  it with real entrances.
- `sim/headless.ts` — now runs the agent, not just the needs, and prints the
  day's action history plus the end-of-day needs.
- `tests/utility.test.ts` — 11 tests: urgency curve, time-of-day bonuses,
  toilet picked when the bladder is emptiest, the nearer of two fridges, null
  when nothing is urgent, FIFO queue, and a 24-hour day that eats, sleeps,
  showers and relaxes; walks to an object before using it; recovers energy; is
  deterministic; and runs a queued action ahead of the utility choice.

**Verify:**

- `npm test` → 15 files, 132 tests passed.
- `npm run lint` → clean. `npm run build` → clean (pre-existing Three
  chunk-size note only).
- `npm run sim:headless` → a believable day from hunger 30 / energy 10:
  `07:03 go_to bed` → `07:06 sleep` → `15:10 go_to fridge` → `15:13 eat` →
  `15:46 relax sofa` → `16:33 eat` → `17:06 shower` → `17:36 relax` →
  `18:26 sleep`. End needs: energy 93, stress 1, health 85.
- `grep -rn three sim/` → no matches.

**Known issues:** the house still has no toilet, so the bladder drive has no
target and drains to 0 over a day — a toilet object is added in Phase 4 (the
action already supports it). `social` also decays with no `talk_to` target
(person store is Phase 8). The walk to furniture is a straight leg through the
wall (location graph/entrances are Step 4.1). The client worker still runs the
old hard-coded walk; wiring the agent into it and rendering the actions is
Step 3.6.

**Next:** Step 3.6 — visual actions (walk to the fridge, eat, lie down, action
text above the character).

---

## Step 3.6 — Visual actions

**Done:**

- `client/src/worker.ts` — the worker now runs the real `CharacterAgent` (needs
  + utility AI + actions) instead of the hard-coded walk. One fixed tick is
  `GAME_SECONDS_PER_TICK * speed` game seconds, so actions and needs track the
  clock at every speed. A click enqueues `{ kind: 'go_to', targetId }` on the
  agent's queue, so it never cancels what the character is doing. The body
  snapshot keeps the last heading when a walk finishes, so there is no snap.
- `sim/state.ts` — `SimState` gained `action: { kind, targetId? } | null` and
  `computeState` takes it as an optional 4th argument (defaults to null, so the
  existing tests are unchanged).
- `sim/actions.ts` — `ActiveAction.bodySnapshot` exposes the walker snapshot
  (heading + moving) for travel actions, so the renderer gets heading too.
- `client/src/character.ts` — pose system: `stand` / `sit` / `lie` / `eat`
  transforms, damped so they ease in instead of snapping. Walking bob/lean stays
  on top of the pose. Action label: **one fixed-size canvas (512×64) + one
  sprite**, repainted only when the text changes; fixed size matters because
  resizing a canvas after its texture upload leaves the GPU copy at the old size
  (that bug showed the previous action's text). Skipped headless (no `document`),
  so the unit tests still import the module in Node.
- `client/src/main.ts` — maps action kind → pose and label text. `go_to` reads
  "walking to <target>", other actions read their verb ("eating", "sleeping",
  "relaxing"…). Idle hides the label. The label repaint happens on state
  messages, not in the frame loop.
- `client/src/hint.ts` — the CLICK line now says "queue a walk".
- Tests: `tests/character.test.ts` +3 (lie/stand ease, sit lower than stand,
  label is a no-op headless); `tests/state.test.ts` +1 (action carried, null
  default). 136 tests total.

**Verify:**

- `npm test` → 15 files, 136 tests passed.
- `npm run lint` → no issues.
- `npm run build` → clean (only the pre-existing Three chunk-size note).
- `grep -rn three sim/` → no matches (only the word "three" in comments).
- Headless Chrome + CDP, one game day at 20×: actions ran
  `go_to:fridge_home → eat:fridge_home → relax:sofa_home → go_to:shower_home →
  shower → sleep:bed_home`, matching the headless sim. Sample poses: eating
  `bodyY 0.86, rotX +0.25`; sleeping `bodyY 0.33, rotX −1.56` (lying flat).
- Label: `userData.text` tracked the action (`"eating"`, `"sleeping"`), sprite
  visible, and a frozen-frame screenshot at 10:19 reads **"eating"** above the
  character beside the fridge. Idle hides it.
- Render cost with the agent + label: `calls 12`, `tris 532` (was 11/530), so
  the label costs one sprite draw call.

**Known issues:** still no toilet object, so the bladder drive has no target and
drains over a day (Phase 4). The walk to furniture is a straight leg through the
wall (location graph/entrances are Step 4.1) — the character visibly walks
through the west wall to reach the bed. Poses are coarse capsule stand-ins (real
animation is Step 11.3). Click-to-move now queues behind the current action, so
a click while the character is eating does nothing until it finishes.

**Next:** Step 3.7 — needs bars panel and life log.

---

## Step 3.7 — Needs panel and life log

**Done:**

- `sim/state.ts` — `SimState` gained optional `needs` and `history`; `computeState`
  takes them as 5th/6th arguments. Optional, so every existing call and test is
  unchanged; the worker passes `agent.needs` and `agent.history`.
- `client/src/needs-panel.ts` — one row per `NEED_KEYS` entry, each a track +
  fill bar. Rows are built once; `update` only mutates fill width and colour
  (green ≥60, amber ≥30, red below) at ~4 Hz. Stress inverts its colour scale so
  a high stress bar reads red, not green.
- `client/src/life-log.ts` — appends one line per new `ActionRecord`
  (`"08:12 — Alex is hungry and eats"`), reading straight from the history the
  sim posts, so it survives speed changes and never double-logs (it tracks how
  many records it has seen). Caps at 100 lines and auto-scrolls to the newest.
  `describeRecord` is pure and unit-tested; a clicked graph-node target
  (`80,-5`) reads "goes for a walk" instead of "goes to the 80".
- `client/src/main.ts` — both panels wired into the worker message handler.
  Panel ids `#needs` (under the stats box) and `#lifelog` (bottom right).

**Verify:**

- `npm test` → 16 files, 141 tests passed (new `tests/life-log.test.ts`: line
  text per kind, node-target fallback, needs + history carried in `SimState`,
  both still optional).
- `npm run lint` → no issues. `npm run build` → clean (pre-existing Three
  chunk-size note only).
- Headless Chrome + CDP, one game day at 20×: the panel shows ten bars with live
  widths/colours (e.g. `energy 100% green`, `hunger 0% red`, `stress 9% green`),
  and the log reads top to bottom
  `07:00 goes to the fridge → 07:03 is hungry and eats → 10:37 relaxes →
  16:17 relaxes → 17:37 goes to the shower → 17:44 takes a shower → 18:04 goes
  to the bed → 18:07 is tired and sleeps → 02:11 is tired and sleeps`.
- Screenshot: both panels over the scene, log auto-scrolled, render cost
  unchanged at `calls 12`, `tris 532`.

**Known issues:** the bars show no numeric value (colour + width only). The log
has no scrollback/interaction and is not persisted (saves are Step 7.6). Entries
repeat for the same action kind because each records a new action start, not a
summary. No toilet object yet, so `bladder` and `social` drain to 0 over a day
(same as Step 3.6).

---

---

## Step 4.1 — Location graph

**Done:**

- `sim/location.ts` — `Location` nodes from `world.md` §9: `id`, `name`, `type`,
  optional `district`, `openingHours`, `roles`, `entrances`, `smartObjectIds`,
  optional `capacity`. An `Entrance` carries `{ id, x, z, nodeId }` and is
  checked against the pedestrian graph by the data builder. No Three.js, no DOM.
- Opening hours: `OpeningHours.week` is **7 entries, Monday first**, each a
  `[open, close]` window in minutes after midnight or `null` (closed). `close`
  may exceed 24:00, so a bar open 18:00–02:00 is `[1080, 1560]`. `isOpen(hours,
  { weekday, hour, minute })` walks the week into absolute minutes and also
  checks the next week, so a Sunday-night window spilling into Monday is open.
  Close is exclusive. `dailyHours` / `weekdayHours` helpers, `ALWAYS_OPEN`, and
  `assertOpeningHours` (Monday-first week, integer minutes, close > open,
  close ≤ 2880).
- `LocationRegistry` — `add` (validates + deep-copies week/entrances/roles/
  smartObjectIds so callers can't mutate state), `get`, `require` (throws like
  `Graph.getNode`), `all`, `isOpen(id, time)`, `byRole(role)`, and
  `objectsAt(id, smartObjectRegistry)`.
- `sim/locations.ts` — town location data. `createHomeLocation(graph)` snaps the
  home's front door to the nearest pedestrian node and lists the house furniture
  as the home's smart objects; `createTownLocations(graph)` builds the registry.
- `tests/location.test.ts` (13) — open/closed inside/outside a window, a
  past-midnight bar, a Saturday-night spill into Sunday, a Sunday-night window
  wrapping to Monday, weekday-only office closed at weekends, all-null week,
  minutes-into-week, malformed-hours rejection, registry add/read/duplicate,
  entrance validation, `isOpen`/`byRole`, `objectsAt`, and no internal-state leak.
- `tests/locations.test.ts` (3) — the home's always-open hours, its entrance
  snapped to a real graph node, and its furniture listed as smart objects.

**Verify:**

- `npm test` → 18 files, 157 tests passed.
- `npm run lint` → clean. `npm run build` → clean (pre-existing Three chore
  chunk-size note only).
- No Three.js in `/sim` (`location.ts` / `locations.ts` import only sim data).

**Known issues:** only the home is a location so far; the office, shop and other
places arrive in Steps 4.2/4.3 and the utility AI/schedule does not consult
opening hours yet (Step 4.4). `capacity` is stored but not enforced.

---

## Step 4.2 — Workplace

**Done:**

- `sim/office.ts` — Brightwater Logistics office as **data**: a 10×8 m box
  building at x 10..20, z −19..−11 (north of the main street, clear of every
  road and sidewalk node), floor, five wall boxes with the south wall split
  around a door, and three smart objects: `desk_office` (offers `work`,
  `study`, 120 game min), `coffee_office` (`drink`, `rest`) and
  `meeting_office` (`social`).
- `sim/job.ts` — the paid window: `isPaidTime(clock)` (Mon–Fri, 09:00 ≤ hour <
  17:00) and `payForWork(clock, minutes)` with `PAY_PER_GAME_HOUR = 2.5` money
  (financial-security points) per game hour. Pure, headless, no clock mutation.
- `sim/agent.ts` — pays on the `work` action each tick for **only the part of
  the tick actually spent working** (`ActiveAction.remainingMinutes`), so the
  last partial tick does not over-credit. Added **door-first routing**: an
  object chosen in a building more than 20 m away is reached by walking to the
  building's door node first, then approaching the object; the door is refused
  when it snapped to a node more than 15 m away, so the tiny test map's sparse
  nodes never make a wrong-node detour beat walking straight.
- `sim/actions.ts` — `ActiveAction.remainingMinutes` (game minutes left on an
  object/timed action; 0 for travel).
- `sim/locations.ts` — the office is now a location (weekday 09:00–17:00 hours
  built from the `job.ts` constants, role `office_worker`, door snapped to the
  nearest node) alongside the home.
- `sim/world.ts` — `createWorld()` builds the map, home, office, one **merged**
  flat smart-object registry for the brain, and the location registry. Worker,
  headless run and tests all build the world the same way.
- `client/src/house.ts` — `createHomeMesh` became `createBuildingMesh(boxes)`;
  the client renders the office with the same instancing path. `main.ts` builds
  `createWorld()`, adds the office mesh, `__office` debug handle.
- `client/src/worker.ts` — uses `createWorld()` and passes `locations` to the
  agent, so door-first routing runs in the live app.
- `tests/office.test.ts` (6) — box inventory, desk/coffee/meeting offers, every
  object inside the footprint, full-height walls, a clear door gap, no overlap
  with roads/nodes, reproducible.
- `tests/job.test.ts` (3) — paid window edges (09:00 in, 17:00 out, weekends
  and evenings off), full/partial-hour pay, zero off-window and for bad
  durations.
- `tests/office-work.test.ts` (3) — a rested Monday 09:30 agent walks to the
  desk and money rises; the same desk work on a Saturday earns nothing;
  deterministic across two runs.

**Verify:**

- `npm test` → 21 files, 169 tests passed.
- `npm run lint` → clean. `npm run build` → clean (pre-existing Three
  chunk-size note only). `npm run sim:headless` → a lived day that now includes
  office hours.
- Headless Chrome + CDP (`scripts/check-office.mjs`, dev on :5174): at 20× the
  character walked into the office, sat at the desk (`work desk_office` at
  09:47) and money rose 40 → 48.9 over the work stretch. Screenshot from above
  shows the office interior with the desk, coffee machine and meeting table, the
  character at the desk and the label "working"; stats `calls 11–12`,
  `tris ~520`.

**Known issues:** the office has no roof (same as the home — Step 11.1) and no
interior entrance graph, so the walk from door to desk is a straight leg through
the wall (real indoor nodes are a later step). `work`'s `stress +5` effect and
the coffee/meeting objects exist but the utility AI does not yet score
`drink`/`rest`/`social` at the office. Money is still the 0..100 security
scale; real salary/rent numbers are Step 4.5. `scripts/check-office.mjs` and
`scripts/screenshot.mjs` are manual dev tools (not in the test suite); `shots/`
is git-ignored.
---

## Step 4.3 — Shop

**Done:**

- `sim/food.ts` — the pantry: `START_FOOD_STOCK` 2 meals, `GROCERY_MEALS` 6 per
  run, `GROCERY_COST` 12 money points, `LOW_FOOD_STOCK` 1. Plain constants so the
  shop price and the agent's stock can never disagree.
- `sim/shop.ts` — Main Street Supermarket as **data**: a 10×8 m box building
  south of the main street (x −30..−20, z 11..19, clear of every road and
  sidewalk node), floor, five walls with the north wall split around a door, and
  two smart objects that both offer `buy`: `shelf_supermarket` and
  `till_supermarket` (each costs `GROCERY_COST`).
- `sim/utility.ts` — food stock awareness: with a pantry at 0, `eat` is not
  scoreable at all and a `buy` drive appears (same hunger urgency) **only when
  the shop is open**. `UtilityContext` gained optional `foodStock` and
  `shopOpen`, so every older caller and test is unchanged.
- `sim/agent.ts` — owns `foodStock` (constructor default `START_FOOD_STOCK`).
  A finished `eat` uses one meal; a finished `buy` adds `GROCERY_MEALS` and the
  object's own effect pays the cost. The utility context asks the location
  registry whether the shop is open.
- `sim/locations.ts` — the shop is a location, every day 08:00–21:00
  (`SHOP_OPEN_MINUTE` / `SHOP_CLOSE_MINUTE`), role `shopkeeper`, door snapped to
  the nearest node. `sim/world.ts` builds it and merges its objects.
- `sim/state.ts` — `SimState.foodStock` (optional 7th argument), so the client
  can see the pantry.
- `client/src/main.ts` — renders the shop with the shared `createBuildingMesh`,
  `__shop` debug handle, plus `__setFoodStock` / `__foodStock` handles for
  headless checks. `client/src/worker.ts` accepts `{ foodStock }` and posts it.
- `tests/shop.test.ts` (6) — box inventory, both buy objects and their cost, all
  objects inside the footprint, full-height walls, a clear door gap, no road or
  node overlap, reproducible.
- `tests/shopping.test.ts` (5) — stock constants; empty pantry + open shop
  scores `buy` and no `eat`; empty pantry + closed shop scores neither; a full
  pantry eats and never shops; and a headless run where the character starts
  with an empty pantry, shops, then eats.

**Verify:**

- `npm test` → 23 files, 180 tests passed.
- `npm run lint` → no issues. `npm run build` → clean.
- `npm run sim:headless` → a lived day that walks to the office desk at 16:33
  and works, then eats at home.
- Headless Chrome + CDP (`scripts/check-shop.mjs`, dev on :5180): the shop mesh
  renders from its box data (9 boxes, 5 instanced children, shelf + till
  registered), the pantry was emptied through the debug handle, and the
  character then ran `buy till_supermarket` at 12:14 with stock 0 → 6 and ate at
  12:54. Render cost with three buildings: `calls 11–21`, `tris 520–736`.

**Known issues:** shopping is only driven by the empty pantry (no "restock while
you are near the shop" nudge), and the shop is a box building with no roof like
the others (Step 11.1). Food stock is not persisted yet (saves are Step 7.6).
Money is still the 0..100 security scale; real salary/rent numbers are Step 4.5.

**Next:** Step 4.4 — schedule support (time blocks as strong preferences).

---

## Step 4.4 — Schedule support

**Done:**

- `sim/schedule.ts` — `ScheduleBlock` (`startHour`, `endHour`, `label`,
  `prefer: ActionKind[]`, `bonus`) and `Schedule` (a list of blocks).
  `scheduleFor(clock)` returns `WEEKDAY_SCHEDULE` (Mon–Fri) or
  `WEEKEND_SCHEDULE` (Sat–Sun). `scheduleBonus(schedule, kind, hour)` sums the
  bonus of every block that covers the hour **and** favours the kind, so
  overlapping blocks add up (lunch inside work). Blocks may end past midnight
  (`23 → 31`), and the wrap is checked for both `hour` and `hour + 24`, so the
  night block covers 23:00–07:00 with no special case in the caller.
- The weekday routine: night 23:00–07:00 sleep, 07:00–09:00 shower + breakfast,
  lunch 12:00–13:00 eat, work 09:00–17:00, home 17:00–19:00 eat, evening
  17:00–23:00 relax. The weekend routine: night to 08:00, late morning, lunch,
  relaxed afternoon and evening, **no work block at all**.
- Bonuses are all **under 1**, so they are strong preferences, never hard rules:
  a need at zero (urgency 1) still beats any routine nudge. That is what lets a
  starving character eat at work and a tired one sleep early.
- `sim/utility.ts` — `UtilityContext.schedule?`; `scoreDrive` adds
  `scheduleBonus` on top of `timeBonus`. Optional, so old callers and tests are
  unchanged.
- `sim/agent.ts` — the utility context passes `scheduleFor(world.clock)`, so the
  routine runs in the worker, the headless run and the tests alike.
- `tests/schedule.test.ts` (6) — weekday vs weekend schedule, block lookup with
  the midnight wrap, bonus only for favoured kinds, overlapping blocks add,
  every bonus stays under a full need's urgency, reproducible.
- `tests/weekday-routine.test.ts` (4) — over one simulated Monday: every `work`
  start lands inside 09:00–17:00, the evening has eating or relaxing and no
  work, the character turns in at night, and the day is deterministic.

**Verify:**

- `npm test` → 25 files, 190 tests passed.
- `npm run lint` → no issues. `npm run build` → clean.
- `npm run sim:headless` → breakfast at 07:10, office work 16:40, evening at
  home, bed at 21:36 — the weekday shape now appears without any hard rule.
- Headless Chrome + CDP (`scripts/check-office.mjs`, dev on :5180): at 20× the
  office desk is reached at 10:11, money 40.1 → 48.7 during the work block.

**Known issues:** the schedule is a fixed pair of tables, not yet editable per
character (the LLM planner in Phase 6 replaces the block list). Weekend-specific
activities (park, visit) only exist from Step 4.6. Blocks do not consider
opening hours on their own; the object and shop checks still gate them.

**Next:** Step 4.5 — money and bills (salary, grocery cost, rent, low-money
stress).

---

## Step 4.5 — Money and bills

**Done:**

- `sim/money.ts` — one real currency in a `Ledger { cash, debt, rentDay }`,
  starting at `¤900` cash with `¤900` debt (a student loan, so the security
  bar does not open at 100).
  - `earnSalary(ledger, minutes)` pays `SALARY_PER_GAME_HOUR` =
    `MONTHLY_SALARY (1800) / PAID_HOURS_PER_MONTH (40)`. 40, not 160, because
    the routine actually works about two paid hours a workday; 1800 over 40 h
    is a liveable wage and matches what the day loop really earns.
  - `payFor(ledger, 'groceries' | 'rent', amount)` never leaves cash negative:
    any shortfall rolls into debt.
  - `chargeRent(ledger, clock)` charges `RENT_PER_MONTH` (600) once on the 1st
    of each fixed-28-day month (`rentDay` guard), so a tick pass never
    double-charges.
  - `securityFrom(ledger)` maps cash and debt onto the existing 0..100 `money`
    need (¤600 cash = 100, ¤90 debt = −1 point), so the brain, the utility AI
    and the needs panel keep their old scale.
  - `moneyStressDelta(ledger, hours)` adds stress while broke (up to 3/h,
    scaling with the shortfall) and eases it slightly when comfortable.
- `sim/job.ts` — now the paid window only (`isPaidTime`, 09:00–17:00
  Mon–Fri); `payForWork` returns real salary from `money.ts`, so pay and bills
  use one rate.
- `sim/agent.ts` — owns a `ledger`; sets `needs.money = securityFrom(ledger)` at
  construction, each tick, on salary and on a grocery bill; charges rent on the
  tick it is due; applies money stress; a finished `buy` pays `GROCERY_COST`
  once. Grocery cost left the shop objects' `effects`, because a cost is paid
  from the wallet, not from a need.
- `sim/state.ts` / `client/src/worker.ts` — `SimState.cash` and `SimState.debt`,
  posted from the worker (7th/8th optional args of `computeState`).
- `client/src/hud.ts` — wallet line under the date: `¤455 cash · ¤900 debt`.
- Tests:
  - `tests/money.test.ts` (9) — starting wallet, salary credit, no negative
    cash, rent once a month only, unpaid rent becomes debt, first-of-month on
    the 28-day calendar, broke vs comfortable stress, bad payment rejected,
    a month of salary covers the rent.
  - `tests/money-curve.test.ts` (4) — a real 30-day headless run: rent is
    charged when the month turns over, cash moves between a believable min and
    max, the security need stays in 0..100, and the whole month is
    deterministic.
  - `tests/job.test.ts` rewritten for the salary rate; `tests/office-work.test.ts`
    now asserts cash rises while at the desk and stays flat on a Saturday.
  - `tests/shop.test.ts` no longer expects a money effect on the shelf/till.

**Verify:**

- `npm test` → 27 files, 204 tests passed.
- `npm run lint` → no issues. `npm run build` → clean.
- 30-day headless trace: cash 300 after the day-1 rent, climbs to ~1470 by
  day 27 on salary, drops 600 on day 29 (next rent) — a sawtooth a month would
  actually look like.
- Headless Chrome + CDP (`scripts/check-money.mjs`, dev on :5180): HUD shows
  the wallet line from the first frame (`¤300 cash · ¤900 debt` after rent),
  the desk is reached at 10:07 and cash is `¤455` by 13:37, climbing steadily.

**Known issues:** salary is credited per worked minute, not as a monthly
payslip (a payslip event would be nicer but nothing needs it yet). Debt never
repays itself; there is no loan action. Grocery cost is a constant, not a
price that varies with the pantry. Money is not persisted yet (saves are Step
7.6). Rent is charged on the 1st; a game started mid-month sees the first
charge only on the next 1st.

**Next:** Step 4.6 — weekend behaviour (park walk, shopping, friend visit
placeholder, rest).

---

## Step 4.6 — Weekend behaviour

**Done:**

- `sim/park.ts` — `park_central`, a 24×18 m grass area south-east of the main
  street (x 8..32, z 6..24), with a pond slab and **two benches** registered as
  smart objects. Benches offer `relax`, `social` and `rest`, so the "friend
  visit placeholder" is the character walking to the park and sitting down: a
  40-minute relax that restores fun, social and stress. There is no person store
  until Phase 8.
- `sim/outing.ts` — the weekend scoring rules, kept small and testable:
  - `outingBonus(clock, kind, location, fun)` — +1.5 for relaxing at the park on
    Sat/Sun between 09:00 and 12:00 while fun is under 80; −1.5 for the park at
    any other time (weekday, evening, or after the outing is done), which sends
    the character **home** instead of camping on a bench.
  - `ERRAND_BONUS` (0.9) — a weekend daytime grocery run while the pantry is at
    `LOW_FOOD_STOCK` or below, so "shopping" happens at the weekend without
    needing an empty pantry first.
- `sim/utility.ts` — every object of a drive is now scored, not just the nearest
  one, so a bonus can make a far bench worth the walk; a positive routine bonus
  is capped at the drive it doubles (`min(bonus, needScore)`), so a full need
  never wins on schedule alone. `scoreDrive` is exported for tests.
- `sim/agent.ts` — when nothing scores, the character walks **home** if it is
  more than 20 m from the door (`walkToPointAction`, a direct leg to the door
  rather than a map node, because the nearest node can be a shorter walk than
  the trip), then idles there.
- `sim/schedule.ts` — `WEEKEND_SCHEDULE` morning block starts at 07:00 (was
  08:00) so the weekend day is not one long gap with no preference.
- `sim/locations.ts` — `createParkLocation` (always open, west gate snapped to
  the nearest node), registered in `createTownLocations`; `sim/world.ts` exposes
  `world.park` and merges its registry.
- `client/src/main.ts` — park rendered from its box data with the shared
  `createBuildingMesh`, debug handle `__park`, four buildings total.
- Tests:
  - `tests/park.test.ts` (5) — floor/pond/benches, offers and effects, clear of
    the road, gate snaps to a node, reproducible.
  - `tests/outing.test.ts` (5) — weekend daylight bonus only, other actions and
    places unaffected, weekday/evening penalty, stop after enough fun, outside
    hours.
  - `tests/weekend.test.ts` (6) — one simulated Saturday and Sunday at 20×: park
    visit happens, no park on Monday, no work at the weekend but work on Monday,
    action mix differs, the day is deterministic, the park location is open.

**Verify:**

- `npm test` → 30 files, 220 tests passed.
- `npm run lint` → no issues. `npm run build` → clean.
- Headless comparison (20×, same start): **Saturday** — breakfast, park
  `relax bench_park` 09:56–11:43, then `buy till_supermarket` (grocery errand),
  home, bed 18:00. **Monday** — shower, desk `work` 10:13–16:23, sofa `relax`,
  bed 20:46. Different places, different time use, no work at the weekend.
- Headless Chrome + CDP (`scripts/check-park.mjs`, dev on :5180): park renders
  from its 4 boxes with 3 instanced children and both benches registered;
  four buildings cost `calls 12`, `tris 532`, fps 48 in headless software GL.
- Re-ran the earlier browser checks after the 4.6 changes: shop check still
  buys at 13:40 and eats (stock 6), money check still pays at the desk
  (¤300 → ¤455). No 4.3/4.4/4.5 regressions.

**Known issues:** the park is a grass slab with a pond, no paths or props yet
(Step 11.2). The "friend visit" is a bench sit, not a conversation, until Phase
8 adds people. The outing is a fixed 09:00–12:00 window, not a plan the LLM can
move. `assets/raw`/models untouched.

**Next:** Step 4.7 — mini town layout (houses, shops, office, park, school,
clinic by boxes, instanced).

---

## Step 4.7 — Mini town layout

**Done:**

- `sim/district.ts` — the first pass of the town from `world.md` §2.1, as box
  data only (no Three.js, no DOM): four houses on the west residential row,
  one terrace house on the cross street, the Corner Café, Main Street Bakery,
  Brightwater Clinic and Brightwater Primary School. Each building is a
  `DistrictBuilding` (`id`, `name`, `type`, `district`, footprint with a door
  point, `boxes`), so a new building is one data entry, not new render code.
  - Every building is built by one shared layout function: floor, four walls
    with the door wall split around a 1.2 m gap, a door panel, a flat roof slab
    with a 1 m overhang, street-facing glass panels, and a sign band over the
    entrance on shops/cafés/clinic.
  - Deterministic: a fixed spec table, no randomness, so two builds are equal.
- `sim/world.ts` — `WorldData.district`, built by `createDistrict()`, exposed
  next to the home/office/shop/park. The buildings have **no** locations or
  smart objects yet (later steps), so behaviour is unchanged.
- `client/src/palette.ts` — one town palette (10 colours) and
  `materialFor(colour)`, which snaps any box colour to the nearest palette
  entry and caches one `MeshLambertMaterial` per entry. The whole town (roads,
  pavements, all buildings) now renders in **12 materials / 12 meshes**.
- `client/src/house.ts` — uses the shared palette materials, the shared unit
  box geometry, and scratch vectors (no per-box allocation at build time).
- `client/src/main.ts` — the district is drawn with the existing
  `createBuildingMesh(world.district.boxes)` (instanced per palette colour) and
  exposed as `__district` for headless checks.
- `scripts/check-town.mjs` — manual headless-browser check (not in the test
  suite) reporting building count, box count, draw calls, triangles, materials
  and a walk across the town.
- `tests/district.test.ts` (7) — building types and districts, every building
  has a floor/four walls/door/roof and a name, nothing overlaps a road, a
  pedestrian node, the home, office, shop or park, or another district
  building, every door sits on its footprint edge with a matching door panel,
  every district door reaches the home door by A*, and home ↔ work ↔ shop ↔ park
  are all walkable, plus reproducibility.

**Verify:**

- `npm test` → 31 files, 227 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (only the pre-existing
  Three chunk-size note).
- `grep -rn three sim/` → no matches (district data is headless).
- Headless Chrome + CDP (`scripts/check-town.mjs`, dev on :5180): 9 buildings,
  93 boxes, 10 instanced children, **12 materials**, `calls 19`, `tris 1,600`,
  fps 48 (headless software GL). Walking to the far east node still moves the
  character with the new buildings in the scene.
- Screenshots from above and at street level: the residential row (cream/sage
  walls, brown/slate roofs, blue windows) north of Main Street, the café,
  bakery and school facing the cross/side streets, the clinic east of the park,
  all sitting behind a sidewalk and clear of the roads.

**Known issues:** these nine buildings are scenery only — they have no
locations, entrances on the graph or smart objects (later steps). Shapes are
one-box shells with flat roofs; roof shapes, gardens, fences and signs are
Phase 14. The district boxes also cost draw calls only through the shared
palette, so a bigger town will need chunk streaming (Step 12.2) rather than
one flat list.

**Next:** Phase 5 — Step 5.1, the road lane graph.

---

## Step 5.1 — Lane graph

**Done:**

- `sim/lanes.ts` — the directional road network for cars, separate from the
  pedestrian graph (`world.md` §2.2). `LaneGraph` holds directed edges with a
  `speed` (metres per real second at 1×, matching the walker's pace), a computed
  `length` and a `kind` (`lane | turn | uturn`). Nodes are created from edge
  endpoints, so the tables cannot contradict each other; duplicate or
  self-looping edges throw. `outgoing(id)` gives a car its only legal moves.
- `createLaneNetwork()` lays the lanes over the same three roads as `map.ts`:
  right-hand traffic 2 m off the centre line (eastbound on the south lane,
  westbound on the north, and the same for the cross street), 12 through lanes,
  18 turn edges across two junctions, and 5 U-turns at the map edges so every
  node has an exit and the network is one directed cycle.
- Junctions are explicit `LaneJunction` records: a bounding box, every approach
  node mapped to its axis (`main | cross | side`) and the two axes that will
  take turns at a light (step 5.3). At a junction a car may leave on any other
  arm (straight/left/right) but not U-turn.
- `sim/world.ts` — `WorldData.lanes` next to the walk graph, built by
  `createLaneNetwork()`.
- `client/src/lanes.ts` — debug overlay: one line per directed lane, coloured by
  kind (yellow lanes, cyan turns, pink U-turns), plus one instanced white arrow
  per lane so direction reads without zooming. Toggled with **L**.
- `client/src/hint.ts` — the L key listed.
- `scripts/check-lanes.mjs` — manual headless-browser check (not in the suite).
- `tests/lanes.test.ts` (8) — node creation and validation, directedness,
  right-hand-traffic sides, both junctions and their approaches, every junction
  approach has ≥ 2 exits, edge U-turns, full directed reachability by BFS,
  reproducibility, world wiring.

**Verify:**

- `npm test` → 32 files, 238 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (pre-existing Three
  chunk-size note only).
- `grep -rn three sim/` → no matches (lane data is headless).
- Browser check (`scripts/check-lanes.mjs`, dev on :5180): 24 nodes, 35 edges
  (12 lane, 18 turn, 5 uturn), both junctions reported. Overlay hidden renders
  `calls 19 / tris 1,600`; shown `calls 23 / tris 1,880` — four draw calls for
  the whole network.
- Screenshot from above: yellow lane lines with white arrows on both sides of
  every road, cyan turn edges fanning out inside each junction.

**Known issues:** the lane graph is drawn for debugging only; no car uses it
until Step 5.2. Lanes are straight segments with no lane-change moves. The
U-turn edges are simple short hops at the map edge, not painted on the road.

**Next:** Step 5.2 — 10 instanced AI cars driving random lane routes with
car-following distance.

---

## Step 5.2 — Cars follow lanes

**Done:**

- `sim/rng.ts` — the sim's one seeded generator (Mulberry32, `createRng`,
  `pickIndex`). No `Math.random` anywhere in `/sim`.
- `sim/traffic.ts` — rule-based traffic (tier 3, no LLM): 10 cars on the lane
  graph, each with a distance along its edge, a speed and a **random next
  edge** chosen from the exits at the end (U-turns avoided while other exits
  exist). The physics step is clamped to 0.05 real seconds and `tick` slices a
  large game-time step into those, so a 20× tick stays stable.
  - Car-following: target speed falls linearly with the gap to the nearest car
    ahead on the same edge (`CAR_MIN_GAP` 3 m + `CAR_LOOKAHEAD` 22 m), plus a
    hard stop at the bumper so nothing creeps through.
  - Junction gating while the lights do not exist (step 5.3): a car holds at
    the stop line if any car is on that junction's turn edges, and only one car
    may enter per physics step, so two cars never meet mid-junction.
  - Cars spread evenly along the through lanes at construction, so no two start
    overlapping.
- `sim/state.ts` — `SimState.cars` (optional 9th argument of `computeState`).
- `client/src/worker.ts` — owns the `Traffic` instance (seed 1) and ticks it with
  the same game time as the agent.
- `client/src/cars.ts` — instanced fleet: one body box per car bucketed by colour
  and one shared cabin box, `frustumCulled = false` because a single instance
  travels the whole map.
- `client/src/main.ts` — cars are interpolated between the last two states each
  frame and redrawn from a preallocated scratch array; a car that wraps more
  than 25 m in one tick is drawn at its new spot instead of sliding across.
- `scripts/check-cars.mjs` — manual headless-browser check.
- `tests/traffic.test.ts` (10) — seeded RNG repeat/differ/range, fleet size,
  no overlapping cars over 10 minutes, every car travels, positions stay in
  bounds, no lane speed exceeded, determinism per seed, seed sensitivity, bad
  tick input.

**Verify:**

- `npm test` → 33 files, 248 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (pre-existing Three
  chunk-size note only).
- Browser check (`scripts/check-cars.mjs`, dev on :5180): 10 cars, **all 10
  moved** between samples at 5×, render `calls 25 / tris 1,840`.
- Screenshot from above: cars in both directions on the right-hand lane of each
  road and queued at the junctions, no overlaps.

**Known issues:** junctions use the temporary one-car gate instead of lights
(step 5.3). Cars have no route goal beyond "keep taking random exits", so they
loop the town rather than commuting; no parking, no player car. Cars are simple
two-box shapes until Phase 14.

**Next:** Step 5.3 — traffic lights and zebra crossings; cars stop on red.

---

## Step 5.3 — Traffic lights and zebra crossings

**What changed:**

- `sim/signals.ts` — deterministic light cycle, no state to desync: 12 s green
  per axis plus 2 s all-red, 28 s cycle. Each junction has a phase offset
  (`JUNCTION_PHASE`) so back-to-back junctions rarely show green twice. The
  cycle is a pure function of game seconds, so the worker, tests and the
  renderer all compute the same answer.
  - `signalFor(t, axis)`, `signalAtApproach(junction, approachNode, secondsOfDay)`.
  - `crossingIsOpen(junction, crossesRoadAlongX, s)` — a zebra opens only while
    the road it spans is red **and** the crossing traffic has green, so the two
    directions are never open at once (all-red is closed for pedestrians too).
  - `createCrossingGate(graph, junctions, getSeconds)` — the walker's gate; a
    crossing away from any junction is always open.
- `sim/traffic.ts` — cars obey the lights. Braking uses the physical stop
  distance `sqrt(2·a·d)` to the stop line, plus a hard hold at
  `edge.length - 0.05`, so a car cannot cross its stop line on red. The
  one-car-per-junction gate stays for turning conflicts. Two self-check
  counters, `redLightEntries` (must stay 0) and `greenLightEntries`, let a test
  prove it rather than eyeball it. `tick(gameSeconds, secondsOfDay?)` pins the
  signal phase to the sim clock; `GreenLight`/clock stays authoritative.
- `sim/clock.ts` — `secondsOfDay` getter (fractional game seconds since
  midnight), used by the worker.
- `sim/walker.ts` — optional `CrossingGate`: a walker asked to step onto a
  `crossing` edge waits when the gate says no, reports `holding`, and resumes
  on the next tick. `walkTo(...)` takes and forwards the gate.
- `sim/agent.ts`, `sim/actions.ts` — pass `AgentWorld.gate` through to every
  walk, so a pedestrian waits at a red crossing like the cars do.
- `client/src/traffic-lights.ts` — one instanced pole and one instanced,
  per-instance-coloured lamp per lane approach (14 heads), driven straight from
  `junctionSignals`, so the drawn light is the obeyed light. Colours only
  update when a light actually changes. Plus `createZebraStripes`, one instanced
  mesh of white stripes over every `crossing` edge in the walk graph.
- `client/src/main.ts` — adds both groups, updates lamp colours from the sim
  clock each frame.
- `scripts/check-signals.mjs`, `scripts/shot-signals.mjs` — manual checks.
- `tests/signals.test.ts` (14) — cycle shape, periodicity, never two greens, no
  negative crash; per-junction signals; junction lookup; crossing never open in
  both directions at once; the gate follows the clock on the real graph;
  far-away crossing always open; **no red-light entry in a 10-minute run** from
  four different seed/time offsets, and cars still stay apart.

**Verify:**

- `npm test` → 34 files, 262 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (pre-existing chunk note).
- Headless browser (`scripts/check-signals.mjs`, dev :5180): 10 cars,
  lamp states over time `RRGGRRG → GGRRGGR → RRGGRRR` (they change and both
  axes never show green together), character walked to a click target at 20×
  and reached it. Render `calls 43 / tris 3,348`; fixed-camera shot over the
  main junction shows red lamps on the stopped axis and zebra stripes at both
  junctions (`shots/signals.png`).

**Known issues:** lights are one lamp per approach (no amber), which is exactly
what the sim models. Pedestrians hold at a crossing but do not yet yield to a
car that entered on green while the light turned; the all-red window covers it
in practice. Screenshot FPS is headless software GL, not real-hardware.

**Next:** Step 5.4 — player car in the driveway and `drive_to`.

---

## Step 5.4 — Player car

**Done:**

- `sim/car.ts` — `PlayerCar`, the character's own vehicle. Same physics as the
  rule-based traffic (accel/decel, car-following gap to real cars on its own edge
  and the edge it is about to join, red lights via `signalAtApproach`, parking
  speed on the last leg) but on a **planned** route: Dijkstra over the lane graph
  from the bay the car stands in to the target bay, then `driveToBay` starts it.
  It pulls out of its driveway on the graph (never teleports onto the street),
  turns at junctions only where the plan says, and reports
  `{ x, z, heading, speed, phase, bay }` whether parked or driving.
- `sim/drive.ts` — `DriveAction`, the `drive_to` trip in three legs: walk to the
  parked car, drive the lane graph, get out and walk from the bay to the target
  location's door. Throws `DriveUnavailable` when there is no bay, the car is
  already out, or the legs cannot route; the agent then walks instead.
- `sim/lanes.ts` — `driveway` edge kind and a `ParkingBay` record per bay. The
  westbound north lane is split at the home and office driveways (`-45,-2` and
  `15,-2`) so a car turns into a bay at a real lane node. Two-way driveway edges
  at 4 m/s.
- `sim/parking.ts` — the bay table (`park_home`, `park_office`) with the location
  each serves; `parkingSpots(lanes)` keeps only bays the lane network has a
  driveway to.
- `sim/traffic.ts` — follow rule carries across a lane split (`sameDirection`),
  so splitting the north lane does not create a phantom gap and two cars never
  land on top of each other; the hard bumper stop stays same-edge. Rule-based
  cars never take a `driveway`.
- `sim/actions.ts` — `CarHandle` / `TrafficFeed` interfaces (what the agent needs
  from the car and live traffic), no DOM/Three.js.
- `sim/agent.ts` — owns the commute: a `work` or `buy` whose location has a
  parking bay and whose door is more than 20 m away becomes a `drive_to` first,
  with the original request retried after parking. Missing car/bays/graph, or a
  `DriveUnavailable`, silently falls back to the old walk, so headless tests and
  worlds without a car are unchanged.
- `sim/state.ts` / `client/src/worker.ts` — `SimState.playerCar`; the worker owns
  the `PlayerCar`, ticks it with game time and posts its pose.
- `client/src/player-car.ts` — one low-poly body + cabin pair in its own group,
  drawn apart from the traffic fleet.
- `client/src/main.ts` — the player's car is interpolated between the last two
  states like the traffic (so 6 Hz sim reads smooth), and `client/src/lanes.ts`
  gets a `driveway` overlay colour.
- `scripts/check-player-car.mjs` — manual headless-browser check (not in suite).
- `tests/player-car.test.ts` (10) — starts parked in the home bay; drives the
  lane graph (not a straight line) and parks in the office bay; refuses a second
  drive while out; a zero/negative step changes nothing; over one weekday the
  agent records `drive_to` and then `work` with the car parked at the office;
  the body leaves the car (more than 1 m from the parked pose); with the car
  taken away first the character still walks to work; the parking table has home
  and office bays with a serving location, off the through lanes.
- `tests/signals.test.ts` — the "cars stay apart" check now compares cars that
  share an edge, since two cars on perpendicular junction edges may pass close at
  a corner without touching (the lane split made the old centre-distance check
  report a false overlap).

**Verify:**

- `npm test` → 35 files, 272 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (pre-existing chunk note).
- Headless run (`node` on the real world, 20×): `07:03 go_to fridge → 07:06 eat
  → 09:00 drive_to office → 10:43 go_to desk → 10:53 work`; car ends parked in
  `park_office`, body 8 m away at the desk. Lane trace: leaves the home driveway,
  west along the north lane, U-turns at the map edge, east to `15,-2`, turns into
  the office bay at 4 m/s and stops.
- Headless browser (`scripts/check-player-car.mjs`, dev :5180): start pose
  `park_home (-45,-7.5)`; after `speed 20` the history shows
  `drive_to:office_brightwater_logistics` then `work:desk_office`, the car ends
  `parked` in `park_office (15,-7.5)`, the body is 8.05 m from it. Render
  `calls 29 / tris 3,072`, player car visible at the bay.

**Known issues:** the body rides with the car but is not visibly "in" it (no
seat pose); it pops out at the bay. The commute trigger is work + groceries to a
location with a bay; other trips walk. Parking bays are two fixed spots; no
occupancy. Cars are two boxes until Phase 14. `drive_to` still exists as a plain
walk when no car/bay is present, for headless worlds.

**Next:** Step 5.5 — bus line with timetable, stops and `take_bus`.

---

## Step 6.1 — LLM client interface

**Done:**

- `mind/llm.ts` — the mind layer's client vocabulary, headless (no Three.js, no
  DOM, no fetch of its own):
  - `LLMClient.complete(messages, options)` with `LLMRequestOptions`
    (`maxOutputTokens`, `timeoutMs`, `purpose` tag for the cost log) and
    `LLMResponse` (`text`, `model`, `tokensIn/Out`, `latencyMs`,
    `quotaRemaining`).
  - `LLMError` with a `kind` from the §7b set (`timeout`, `rate_limit`,
    `daily_quota`, `upstream`, `auth`, `context_length`, `network`,
    `invalid_response`) plus `retryAfterMs`, `resetAt` and HTTP `status`, so the
    caller can decide between retry, prompt shortening and fallback.
  - `completeWithRetry` / `RetryingLLMClient` — retries only the transient kinds
    (timeout, rate limit, upstream, network), exponential backoff
    `400 ms · 2ⁿ` capped at 8 s, and the provider's `Retry-After` wins when
    present. Daily quota, auth, context length and invalid responses return at
    once (fallback AI, never a wasted retry). Sleep is injectable, so tests run
    instantly.
  - `estimateTokens` / `estimateMessagesTokens` — the ~4 chars/token estimate
    the cost log and the prompt builder reuse.
  - `MockLLM` — canned replies in order (strings or queued errors), repeated
    last good reply, records every call/option. `FailingLLM` — always fails with
    one error, for the fallback tests.
- `tests/llm.test.ts` (11) — mock ordering/repeat/token counts/queued errors;
  the retryable-kind table; backoff and cap; Retry-After; retry-then-succeed;
  retry budget exhausted (3 calls, 2 waits); no retry for daily quota or a
  non-LLM error; `RetryingLLMClient`; token estimate.

**Verify:**

- `npm test` → 36 files, 283 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (pre-existing Three chunk
  note only).
- `grep -rn three mind/` → no matches.

**Known issues:** no real transport yet — `MockLLM` is the only client until the
server proxy lands (Step 6.2). `mind/` is new; the worker does not import it yet
(planner is Step 6.6).

**Next:** Step 6.2 — LLM proxy + app access password.

---

---

## Step 6.2 — LLM proxy and access password

**Done:**

- `server/auth.ts` — `passwordMatches` hashes both sides (SHA-256) then
  `timingSafeEqual`, so the comparison is constant time and cannot throw on a
  length mismatch.
- `server/llm-adapter.ts` — the ONE provider file: OpenAI-compatible
  `POST {base}/chat/completions`, Bearer auth, `max_tokens` clamped to
  `LLM_MAX_OUTPUT_TOKENS`, provider timeout via `AbortController`. Maps
  `401/403 → auth`, `429 session_limit_reached → rate_limit` (Retry-After kept),
  `429 daily_quota_exceeded → daily_quota` (reset at 00:00 UTC),
  `503 → upstream` (Retry-After kept), `502 → upstream`,
  `400 context_length_exceeded → context_length`, everything else `upstream`.
  Reads and returns `x-quota-remaining`.
- `server/llm-handler.ts` — the plain request handler both the dev server and
  Vercel call: 401 without the right `x-app-password`, 405, 413 >256 kB, 400 on
  a malformed message list (1–24 messages, roles system/user/assistant, ≤24 k
  chars each), best-effort per-IP (30/min) and per-day (400) caps, every call
  reported to an injectable `onCall` cost-log sink. Provider messages are
  redacted (the API key and the password are masked if echoed back).
- `server/proxy-config.ts` — builds the proxy config from env only, names any
  missing variable, never echoes a value.
- `server/dev-server.ts` + `npm run dev:api` — the local Node server running the
  same handler; `vite.config.ts` proxies `/api` to it (same origin in dev).
- `api/llm.ts` — thin Vercel wrapper (adapts `IncomingMessage` → `ProxyRequest`
  and back). No logic duplicated; the owner drops it in unchanged.
- `mind/proxy-client.ts` — `ProxyLLMClient` for the browser side: sends the app
  password in `x-app-password` (held in memory for the session only), enforces
  `LLM_MAX_CONCURRENT` with a `LimitQueue`, refuses calls while the daily quota
  is spent (remembers `resetAt`), and turns proxy error bodies into typed
  `LLMError`s. It never knows the API key.
- `.env.example` — `APP_ACCESS_PASSWORD=` added (blank).
- Tests: `tests/llm-proxy.test.ts` (14) — password timing-safe comparison
  (equal/unequal-length/wrong), 401 before any provider call, 405, 413, bad
  message bodies, a good proxy call with the Bearer header and quota header,
  every provider error mapped to its kind with no secret echoed, a timeout kind,
  per-IP + per-day caps, cost-log records without secrets, adapter non-JSON and
  empty-content failure, the mind queue's concurrency cap, the password header
  sent, and the daily-quota lock-out until reset. `tests/proxy-config.test.ts`
  (3) — missing names, ready config + defaults, broken URL.

**Verify:**

- `npm test` → 38 files, 300 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (pre-existing Three chunk
  note only).
- Live proxy (`node --env-file-if-exists=.env scripts/check-proxy.mjs`, dev API
  server on :8787, `APP_ACCESS_PASSWORD` set locally): wrong password → `401
  unauthorized`; right password → `200` with a real model reply
  (`deepseek-v4.1-flash-free`, `tokensIn 638`, `tokensOut 50`, `latencyMs 7106`,
  `quotaRemaining 157117503`) and **no** part of the API key in the reply.
- `grep -rn "LLM_API_KEY" client/` → only in comments; the client bundle never
  reads it (the only client code that touches the API is `mind/proxy-client.ts`,
  which sends the app password to `/api/llm`).

**Known issues:** a live call takes ~2–7 s on the free provider, so the planner
must stay async (it does, Step 6.6). The server's rate caps are best effort only
(serverless memory is not shared); the real budget is the mind layer's. The
Vercel wrapper is untested against an actual Vercel runtime until the owner's
first deploy (Step 13.4 smoke test covers it).

**Next:** Step 6.3 — Store interface (SQLite + Turso) and the LLM cost log.

---

## Step 6.3 — Store interface and cost log

**Done:**

- `server/store.ts` — the `Store` interface (`migrate`, `appendCostLog`,
  `recentCostLog`, `close`), `CostLogRow`, `CostLogQuery`, the shared
  `MIGRATIONS` list (one `cost_log` table, indexed on `life_id, at`), and
  `clampLimit` (default 200, hard cap 1000 — every read is bounded because Turso
  bills rows scanned).
- `server/sqlite-store.ts` — local dev store on `node:sqlite` (built into Node
  24, no dependency), WAL mode, transactional batched inserts, per-migration
  records in `lifesim_migrations`, and `StoreUnavailableError` on any failure.
- `server/turso-store.ts` — production store over Turso's HTTP v2 pipeline API:
  one request per batch with Bearer auth, `libsql://` accepted, typed
  value conversion, `migrate` running the same list, and `storeFromEnv` picking
  Turso only when **both** env vars are set, otherwise the SQLite file.
- `server/cost-log.ts` — `CostLog` batches rows (flush at 25 or after 1.5 s) and
  re-queues them when the store is down; `handleCostLogRequest` (GET
  `/api/cost-log?life=&limit=&since=`, password required) returns
  `{ rows, storeOffline }` and never 500s on a store outage.
- `server/dev-server.ts` — now also serves `/api/cost-log` and wires
  `onCall → CostLog → Store` (Turso or SQLite). `api/llm.ts` and the new
  `api/cost-log.ts` do the same for Vercel, sharing the same handlers.
- `client/src/cost-log-panel.ts` — bottom-right panel: click to enter the app
  password once per session, then "calls N · X.X/game-h", average latency,
  failures, tokens in/out, quota remaining, or "store offline (queued)".
  `summariseCostLog` is pure and unit-tested.
- `client/src/app-password.ts` — the session password, in memory only (no
  localStorage/sessionStorage).
- `.env.example` — `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `LIFESIM_DB_FILE`
  (all blank); the Turso token stays server-only.
- Tests: `tests/store.test.ts` (14) — the same migrate/append/read/isolate/since/
  limit contract run against SQLite and a reference in-memory store; `clampLimit`;
  the Turso HTTP request shape (URL, Bearer auth, batch + close) and typed row
  parsing; an HTTP error becoming `StoreUnavailableError` with no token leak;
  `storeFromEnv` selection; batching, re-queue on a failing store; the endpoint's
  401/rows/`storeOffline` behaviour; the summary maths.

**Verify:**

- `npm test` → 39 files, 314 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (pre-existing Three chunk
  note only).
- Live round trip (`scripts/check-cost-log.mjs`, dev API on :8787, SQLite file):
  a real LLM call returned `200` in ~3.5 s, and `GET /api/cost-log` then showed
  the row — `purpose check`, `ok true`, tokens 634/70, `latencyMs 3377`,
  `quotaRemaining 149250186`, `storeOffline false`.
- **Store pulled away** (Turso vars pointed at a dead host): the LLM call still
  returned `200`, and the cost-log endpoint answered `200` with
  `storeOffline: true` and no rows — the game keeps running.
- Browser (`scripts/check-cost-panel.mjs`, dev :5180): panel reads "cost log:
  click to enter app password", then after the password shows
  `calls 1 · 0.1/game-h · latency avg 3586 ms · tokens 640 in / 7 out ·
  quota 143901426`; **0** localStorage/sessionStorage keys (password not
  persisted). Screenshot: panel sits above the life log with no overlap.
- Render cost unchanged: `fps 52`, `calls 29`, `tris 3,036` (headless software
  GL); the panel is DOM only.

**Known issues:** memory and relationship tables do not exist yet (Step 7.1
adds them to the same migration list). The Turso path is covered by mocked HTTP
tests only — it needs a real Turso database to end-to-end verify, which the
owner sets up at Step 13.4 (`npm run db:migrate`). The cost-log panel shows the
last 200 rows; no per-workflow breakdown until the brain logs purposes (Step 6.6).

**Next:** Step 6.4 — action schema and validator.

---

## Step 6.4 — Action schema and validator

**Done:**

- `mind/validator.ts` — the reply contract and its guard. Handles both shapes the
  brain uses: `{action:{kind,targetId}}` and `{plan:[{startHour,endHour,kind,targetId,label}],note}`.
  - `stripCodeFences` / `parseModelJson` — unwraps ```json fences and pulls the
    first JSON block out of a chatty reply (JSON mode is undocumented, §7b).
  - `validateRequest` — kind must be in the fixed `ACTION_KINDS`; `go_to`/
    `drive_to` must name a real walk-graph node; `talk_to` a known person; object
    actions must name a real object **and** one that advertises the offer
    (`offerFor`), so "sleep at the fridge" is rejected.
  - `validateReply` — rejects `not_json`, `not_object`, `no_action` (including a
    reply with *both* shapes), `empty_plan`, `plan_too_long` (>12 blocks),
    `bad_time` (non-numeric, out of 0–48, end ≤ start), `overlap` (sorted window
    check), `bad_note`. No path throws.
  - `RESPONSE_SCHEMA` — the same contract as JSON Schema, for the 6.5 prompt.
- Tests: `tests/validator.test.ts` (25) — fence stripping and chatty replies;
  every rejection reason above driven by a table of bad inputs including
  hallucinated kinds, fake objects/nodes, the wrong object for the action, and a
  past-midnight block that must pass.

**Verify:**

- `npm test` → 40 files, 339 tests passed. `npm run lint` → no issues.
  `npx tsc --noEmit` clean. `npm run build` clean.

**Known issues:** the validator checks ids and offers, not whether the object is
reachable now or the place is open at that hour — the prompt only lists open
places (6.5), and a plan block that names a closed place is caught at execution
by the sim. Person ids are empty until NPCs arrive (Phase 8), so `talk_to` will
reject until then, as intended.

**Next:** Step 6.5 — prompt builder.

---

## Step 6.5 — Prompt builder

**Done:**

- `mind/prompt.ts` — builds the two messages the mind sends:
  - **system** — name/age/job, personality line, life goals, "you decide what
    and why", the task question (decide vs plan), the fixed action kinds, the
    target-id rule ("copy an id from the lists, never invent one"), and the
    `RESPONSE_SCHEMA` pasted as JSON.
  - **user** — time and season, place, what the character is doing, the trigger
    that woke the mind, the needs (worst 4 with numbers plus a compact tail),
    cash/debt/meals, nearby objects with their offers and distance, and the
    places open now with the node ids `go_to` must use.
  - `buildPrompt` caps the lists (12 objects, 8 places), measures with
    `estimateMessagesTokens`, and drops places then objects from the tail until
    it fits the budget (default 1500). It reports `trimmed` so the brain inspector
    can show that the prompt was cut.
  - `promptText` renders it for the console and the inspector.
- Tests: `tests/prompt.test.ts` (9) — contains the personality/state/world data;
  ≤1500 tokens with a 20-object world; caps respected; a 700-token budget still
  keeps the character and time; `trimmed` is false for a small world; the plan
  task wording; `worstNeeds` order; "none" and a missing pantry; the estimate
  matches the LLM client's own count.
- `scripts/check-prompt.mjs` prints both prompts (decide and plan) with their
  token counts.

**Verify:**

- `npm test` → 41 files, 348 tests passed. `npm run lint` → no issues.
  `npx tsc --noEmit` and `npm run build` clean.
- Printed prompt (18:40 Wednesday, office, pantry empty): **685 tokens** for
  `decide`, **702** for `plan` — under the ~1500 budget, and readable: the
  personality sentence, "needs hunger 18, social 33…", and every object with its
  offers (`fridge_home "fridge" offers eat/cook`).

**Known issues:** objects in the prompt are the whole registry (11 today) with a
placeholder distance supplied by the caller; the real "nearby only" filter needs
the sim to hand the mind a filtered list, which Step 6.6 does when it wires the
agent. `talk_to` will have no person ids to list until Phase 8.

**Next:** Step 6.6 — day planner.

---

## Step 6.6 — Day planner

**Done:**

- `mind/planner.ts` — one LLM plan per game day, turned into the schedule the
  utility AI already reads:
  - `defaultSchedule` (weekday/weekend), `scheduleFromPlan` (validated blocks →
    `ScheduleBlock`, one preferred kind, `PLAN_BONUS`, 12-hour cap per block),
    `withNight` (adds a 23:00–07:00 sleep block when the plan stops early).
  - `planDay` never throws: any failure returns the default schedule with a
    `reason`. One repair retry when the model can fix its own mistake from the
    error text (`overlap`, `bad_time`, `empty_plan`), and one retry when the
    reply was empty (reasoning model ran out of budget).
  - `DayPlanner` remembers the planned day (`dayOfYear`) so a fast clock cannot
    multiply calls.
- `mind/world-view.ts` — `targetWorld` / `nearbyObjects` / `openPlaces` /
  `locationNameAt`: the sim's data as the prompt needs it (no DOM).
- Worker wiring (`client/src/worker.ts`): `startPlan()` is called from the tick
  loop between 05:00 and 12:00 and is never awaited; the answer sets
  `world.schedule` and a `PlanState` for the HUD. The app password reaches the
  worker via `onAppPassword`, and stays in memory only.
- `sim/agent.ts` takes an optional `schedule` in `AgentWorld`; `sim/state.ts`
  carries `SimState.plan`; `sim/schedule.ts` exports `PLAN_BONUS` (0.5 — a nudge,
  never enough to beat a real need).
- Prompt changes: objects are grouped by the action they offer
  (`- work: desk_office "desk" (2 m)`), plan blocks name only a kind, and the
  prompt says not to call tools and to use only the listed kinds.
- Adapter: `LLM_THINKING=off|on` (default off) sends
  `chat_template_kwargs.enable_thinking:false`; `tool_choice:"none"`;
  `reasoning_tokens` read and logged; `finish_reason: length|tool_calls` with
  empty content becomes a named `invalid_response`. The adapter also enforces
  `LLM_MAX_CONCURRENT` with a queue.
- Store: `cost_log.reasoning_tokens` (migration 2, defaults 0 for old rows).
- Tests: `tests/planner.test.ts` (19) + updates in prompt/validator/proxy tests.
  `scripts/check-planner.mjs` runs one LLM day and one LLM-off day;
  `scripts/check-plan-live.mjs` retries the real plan until it lands;
  `scripts/diagnose-plan-reply.mjs` measures the provider's reply shape and pass
  rate (no secrets printed).

**Verify:**

- `npm test` → 42 files, 373 tests passed. `npm run lint` clean.
  `npx tsc --noEmit` clean. `npm run build` clean.
- Real plan through the proxy: `source=llm`, prompt 472 tokens, **10.3 s** —
  blocks shower 7–8, eat 8–9, work 9–17, relax 17–20, eat 20–21, sleep 21–30.
- `check-planner.mjs` with the real LLM: a full Tuesday where the plan drove the
  day (`work desk_office` 16:33–18:36, `relax sofa_home`, `sleep bed_home`), and
  with the LLM off the default routine still produced 15 actions and the same 5
  kinds.
- Provider measurement (real plan prompt, 20 runs): **thinking off, 4000 tokens
  → 9/10 non-empty answers, 8/10 validator-passing plans, median 43 s, worst
  64 s**; thinking on, 8000 tokens → 10/10 answers but 4/10 plans, and every
  failure was the block `targetId` that has since been removed.

**Known issues:** planner latency is 30–60 s (10–20 s when the provider is
warm). That may exceed a Vercel serverless function's time limit, so in production
the plan can fall back on a cold start. Revisit in Step 13.4 — a shorter plan
format, or chunked/asynchronous plan generation. Some provider calls return
empty content even with thinking off; those cost one retry and then fall back.
`npm run build` warns that a chunk is >500 kB (Three.js); it is a warning, not an
error, and belongs to the renderer budget in Phase 12.

**Next:** Step 6.7 — trigger-based decisions and the call budget.

## Step 6.7 — Trigger-based decisions

**Done:**

- `mind/triggers.ts` — what wakes the mind, plus the budget and cache:
  - `NeedTriggerDetector` fires **once each time a need crosses a threshold**
    (hunger 30/20, energy 25, bladder 20, hygiene 20, fun 20, social 15,
    stress 70/85, money 20), then stays quiet until it recovers across the line.
    The first update only records a baseline.
  - `CallBudget` — a per-game-hour bucket of
    `LLM_CALL_BUDGET_PER_GAME_HOUR` (default 6). It counts a call **before** the
    request, so a slow provider cannot exceed the cap by queueing more.
  - `DecisionCache` — bounded FIFO; a repeated situation in the same 2-game-hour
    window reuses its earlier decision for free.
  - `planBlockedTrigger` / `speechTrigger` / `needTrigger` all build a stable
    key + a readable "Why now" line.
- `mind/decision.ts` — `decideAction` asks the LLM for ONE next action, validates
  it with the step 6.4 validator, and returns a `DecisionOutcome`
  (`llm | cache | budget`) or null; never throws. `TriggerMind` glues the budget,
  the cache and the call together and keeps counters (`calls`, `cacheHits`,
  `budgetSkips`, `declines`) for the debug UI.
- `sim/agent.ts` — `AgentWorld.onBlocked`: when a chosen request cannot be
  started at all (no target, no object in reach, unknown node), the agent reports
  it. The sim stays headless; the worker turns it into a `plan_blocked` trigger.
- `client/src/worker.ts` — owns the `NeedTriggerDetector` and a `TriggerMind`.
  Each tick it feeds the detector the agent's needs and asks the mind for a
  decision on every fired trigger, **never awaiting** the call; a validated
  answer is enqueued on the agent's action queue, so it runs after the current
  action. `onBlocked` fires the plan-blocked trigger. No password or no budget
  leaves the utility AI in charge. `SimState.mind` carries the counters.
- `client/src/mind-panel.ts` — top-left panel: `calls · n/N this hour`, cache
  hits, budget skips, declines (updates only when the text changes).
- Tests:
  - `tests/triggers.test.ts` (11) — budget allow/refuse/reset and bad input,
    cache store/evict, need fires once per crossing, re-arms on recovery, stress
    rising fires, baseline/reset, stable keys.
  - `tests/decision.test.ts` (7) — a good reply becomes a decision with the
    trigger in the prompt; a hallucinated target and a failing call return null
    with a reason; the cache saves a repeat; the budget refuses once spent; a bad
    reply is not cached; **and a real 3-day agent run** proves the calls in every
    game hour never exceed `LLM_CALL_BUDGET_PER_GAME_HOUR` and that the utility
    AI still drives the whole day.
- `scripts/check-mind.mjs` — manual headless-browser check (not in the suite).

**Verify:**

- `npm test` → 44 files, 391 tests passed. `npm run lint` → no issues.
  `npx tsc --noEmit` clean. `npm run build` clean (pre-existing Three chunk
  note only).
- `grep -rn three mind/` → no matches.
- Headless browser (`scripts/check-mind.mjs`, dev :5183): the mind panel reads
  `mind: calls 0 · 0/6 this hour` (no password = no calls), `__state.mind`
  matches, and the character still lived the day (`drive_to office…` at 09:00,
  `moving true`), so the trigger mind never blocks or crashes the sim.
- 3-day budget proof: across three simulated days every game hour used at most
  6 calls (`maxPerHour ≤ LLM_CALL_BUDGET_PER_GAME_HOUR`), with the utility AI
  running the day whenever the mind was not asked.

**Known issues:** with no password the trigger mind makes no calls at all, so the
live browser check cannot exercise a real budget spend — that is covered by the
3-day unit run with `TriggerMind` directly. Speech and random events will add
their own triggers in Phase 8/10 (`speechTrigger` already exists). The panel is
DOM only and shows counters, not the last decision; Step 6.9's brain inspector
takes that over.

**Next:** Step 6.8 — fallback guarantee (watchdog + "fallback used" flag).

## Step 6.8 — Fallback guarantee

**Done:**

- `mind/watchdog.ts` — `withWatchdog(work, timeoutMs)`: resolves with the value,
  or with `{ ok: false, timedOut: true }` after the deadline, or with the error.
  A late result or rejection after the deadline is ignored (a promise cannot be
  cancelled; the answer is simply dropped). Pure: promise + timer, no DOM.
- `mind/decision.ts`:
  - `DecisionSource` gains `'fallback'`.
  - `TriggerMind` wraps every `decideAction` in a watchdog. Outer deadline is the
    client timeout (`timeoutMs`, default 20000) plus a 2 s margin, or an explicit
    `watchdogMs`. A call that never settles is abandoned: returns
    `{ request: null, source: 'fallback', reason: 'timeout' }`, increments
    `stats.fallbacks`, sets `lastFallback`, and does **not** cache anything, so
    the next hour asks again.
  - A bad reply or a failed call now also sets `lastFallback` (`mind: <reason>`)
    so the debug UI can say why the utility AI drove.
- `sim/state.ts` — `MindState` gains optional `fallbacks` and `lastFallback`.
- `client/src/worker.ts` — passes `fallbacks` / `lastFallback` into `SimState.mind`.
- `client/src/mind-panel.ts` — third line: `fallback used N (<reason>)`. N counts
  every decide the mind could not answer for: `declines + fallbacks`.
- `scripts/check-fallback.mjs` — manual headless-browser check (not in the suite):
  turns the mind on with a bogus password, forces a plan-blocked trigger with a
  walk to a non-existent node, drives the clock, and asserts the sim keeps ticking.
- Tests: `tests/watchdog.test.ts` (6) — watchdog pass/timeout/rejection/bad input;
  `TriggerMind` abandons a hanging call (fallback counted, no request, one call),
  and does not cache the abandoned call so the next hour asks again.

**Verify:**

- `npm test` → 45 files, 397 tests passed. `npm run lint` → no issues.
  `npx tsc --noEmit` → no errors. `npm run build` clean (pre-existing Three
  chunk note only). `grep -rn three mind/` → no matches.
- Headless browser (`scripts/check-fallback.mjs`, dev :5183) with the proxy
  unreachable and a bogus password: one call was attempted, it failed `network`,
  the character still advanced 48 ticks, kept moving and followed the plan
  (`drive_to office…` at 09:00), and the panel read
  `fallback used 1 (mind: network)` with `__state.mind` matching.

**Known issues:** the watchdog covers the decision path; the day planner (6.6)
already returns a fallback schedule on failure and is not wrapped (it never
blocks the tick). A hung *plan* call would hold `planning = true` until the
client's own timeout — a later step can wrap it the same way if needed. The
"fallback used" number combines declines and watchdog abandonments; the panel
shows the last reason only.

**Next:** Step 6.9 — brain inspector (drives, plan, last prompt, last response,
fallback flag).

## Step 6.9 — Brain inspector

**Done:**

- `client/src/brain-inspector.ts` — the debug-panel section from `world.md` §12.
  It shows, top to bottom:
  - **drives** — the three needs pressing hardest right now (`stress 90,
    energy 12`). Stress ranks high-is-bad like the needs bar; everything else
    ranks low-is-worse. Pure `describeDrives` / `planLines` helpers are exported
    and unit-tested without a DOM.
  - **plan** — source (`llm` or `fallback` + reason) and one line per block
    (`9-17 work`). Falls back to `plan: default routine` when the mind is off.
  - **mind counters** — the step 6.7 numbers (`calls · n/N this h · cache ·
    budget skips · declines`), merged into this one panel.
  - **last trigger** and **fallback used N (<reason>)**.
  - Two collapsible `<details>` blocks: **last prompt** and **last response**,
    scrollable, showing the exact text the mind sent and the raw reply.
- `mind/decision.ts` — `DecisionOutcome.prompt` now carries the exact prompt text
  (`promptText(buildPrompt(...))`), so the inspector can show it rather than a
  reconstruction. `rawReply` already existed.
- `mind/planner.ts` already returned `prompt` / `rawReply`; the worker now keeps
  the latest of either as the brain exchange.
- `sim/state.ts` — `BrainExchange { prompt, response, trigger? }` and
  `SimState.brain`; `computeState` takes it as the 13th optional argument.
- `client/src/worker.ts` — records the last exchange from a decide or a plan and
  re-posts. A cached decision sent no prompt, so the previous exchange stays
  (no misleading blank). `MindState.lastTrigger` is posted too.
- `client/src/main.ts` — the new panel replaces the old `plannerPanel` and the
  `mind-panel.ts` counter panel (6.7 said 6.9 would take that over). Both files
  removed; `scripts/check-fallback.mjs` now reads `#brain`.
- Tests: `tests/brain-inspector.test.ts` (4) — drive ranking with inverted stress,
  worst-need lead, plan lines with no plan, and a `decideAction` reply carrying
  the exact prompt text (`You are the mind of Alex Morgan`, `Why now: …`) and raw
  reply.
- `scripts/check-brain.mjs` — manual headless-browser check (not in the suite).

**Verify:**

- `npm test` → 47 files, 404 tests passed. `npm run lint` → no issues.
  `npx tsc --noEmit` → clean. `npm run build` → clean (pre-existing Three
  chunk-note only).
- Headless browser (`scripts/check-brain.mjs`, dev :5183) with the proxy dead and
  a bogus password: the panel read `brain / drives: money 40, fun 47, social 51 /
  plan: fallback (network) / mind: 1 calls · 1/6 this h · 0 cache · 0 budget skips
  · 1 declines / last trigger: could not go_to at no_such_node / fallback used 1
  (mind: network)`, and `__state.brain.prompt` began `--- system --- You are the
  mind of Alex Morgan, 29.` — the exact prompt that was tried.
- `scripts/check-fallback.mjs` still passes with the merged panel: 48 ticks
  advanced, `drive_to office…` at 09:00, fallback flagged.

**Known issues:** the inspector lives inside the collapsible debug panel (F3),
so the prompt/response are one click away. A failed call shows an empty
response, which is correct but not labelled; the `fallback used` line names the
reason. Retrieved memories are not shown yet (Phase 7 adds them to the prompt;
the inspector will show them for free because it prints the whole prompt).
`last prompt` shows the most recent plan or decision, whichever came last.

**Next:** Step 7.1 — memory store.

## Step 7.1 — Memory store

**Done:**

- `server/store.ts` — the memory contract:
  - `MemoryRow` (`lifeId`, `at`, `text`, `importance` 1–10, `type`, `people[]`,
    `places[]`) and `MemoryQuery` (`lifeId`, `limit`, `since`, `minImportance`).
  - `Store` gained `appendMemories(rows)` (batched) and `queryMemories(query)`
    (limited, filtered). `clampMemoryLimit` (default 200, hard cap 1000) and
    `normaliseMemoryInput`, which validates and cleans one row (non-empty text
    ≤2000 chars, whole-number importance 1–10, short `type`, string lists).
  - Migration 3 creates `memories` with two indexes: `(life_id, at)` for the
    recent slice and `(life_id, importance)` for the important one. People and
    places are comma-joined text (DECISIONS.md explains why).
- `server/sqlite-store.ts` — `appendMemories` validates the whole batch, then
  inserts in one `BEGIN`/`COMMIT` so a bad row writes nothing; `queryMemories`
  builds `WHERE` clauses on life/since/importance and always ends in `LIMIT`.
- `server/turso-store.ts` — the same two methods, batched into **one** HTTP
  pipeline request per call (attempts + the trailing close), typed values, no
  token in any error.
- `server/memories.ts` — the plain handler behind `/api/memories`:
  `GET` reads a limited slice, `POST` saves a batch. Password required
  (constant-time), 401 without it, 405 for other methods, 413 over 512 kB, 400
  for an invalid batch. The request's life id is stamped onto every row. A
  store failure answers `200 { storeOffline: true }`; the caller keeps the
  batch.
- `client/src/memory-sync.ts` — the browser pipeline: add a memory (bounded
  recent cache, newest last), queue it, flush in batches. No password locks the
  queue without retrying; a network/5xx/offline failure keeps the batch and
  retries with exponential backoff (5 s base, capped at 5 min, one flush at a
  time); a 4xx drops the bad batch rather than retrying forever; the queue is
  bounded at 500 with the oldest dropped. Stats (`queued/saved/dropped/
  failures/lastError`) for the debug UI later.
- `server/dev-server.ts` — routes `/api/memories` to the handler and gained a
  capped `readBody` helper.
- `api/memories.ts` — thin Vercel wrapper, same handler, store from env.
- `client/src/worker.ts` — owns one `MemorySync`, hands it the session password
  when the app is unlocked, and flushes once per game-hour. Nothing produces
  memories yet (Step 7.2); the flush is a no-op while the queue is empty.
- Tests:
  - `tests/store.test.ts` — the shared contract now also covers memories
    against **both** SQLite and the in-memory reference: append + newest-first
    read, importance/since/limit filters, life isolation, a bad batch rejecting
    with nothing written, and people/places round-tripping as lists.
  - `tests/memories.test.ts` — 13 tests: handler password/401, save then read,
    life id stamped over a spoofed body id, malformed batch → 400 + no write,
    store-down → `storeOffline`, method allow-list, and `MemorySync` batching,
    locked-queue-then-unlock, retry-without-loss, offline keeps the batch,
    400 drops it, bounded cache, plus a note that `/api/cost-log` still rejects
    POST.
- `scripts/check-memories.mjs` — manual check (not in the suite): with the
  store down the queue holds the memory; once it is back the memory is saved.

**Verify:**

- `npm test` → 48 files, 423 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (pre-existing Three
  chunk-size note only). `npx tsc --noEmit` clean.
- No Three.js in `server/memories.ts` or `client/src/memory-sync.ts`.
- `node scripts/check-memories.mjs` → `after outage: queued 1, saved 0, error
  "store offline"` then `after recovery: queued 0, saved 1, lifeId dev-life` —
  a failed save retried and kept the memory.

**Known issues:** no producer yet — the character does not create memories
until Step 7.2, so the live queue stays empty and the once-per-game-hour flush
does nothing. The browser cache is in-memory only (a reload loses unsaved
memories, which is what a real outage would mean anyway); persistent local
backup is Step 7.6. Step 7.6 also replaces the server-default life id with a
real per-game one.

**Next:** Step 7.2 — event to memory (turn notable sim events into memories).

## Step 7.2 — Event to memory

**Done:**

- `sim/memory-events.ts` (new, headless, no Three.js) — `MemoryWatcher` turns the
  sim's raw events into `SimMemory` drafts (the shape `client/src/memory-sync.ts`
  already queues):
  - **Actions** — only the notable kinds become memories: `work` (importance 2),
    `eat` (2), `buy` (3), with " at <place>" when the body is standing at a
    location door. `actionMemory(kind, place)` is pure and exported. Walking,
    sleeping, relaxing, driving and washing are routine and produce nothing.
  - **Rent** — one memory per charge (`importance 6`), keyed on the ledger's
    `rentDay` guard, so a tick pass never logs the same rent twice.
  - **Breakdown** — stress crossing `OVERWHELMED_STRESS` (85) logs once
    (`importance 7`); staying high is silent, recovering and crossing again
    logs again.
  - **Money worry** — cash falling below `LOW_CASH` (80), once per crossing
    (`importance 5`).
  - **Skipped meal** — hunger ≤ `HUNGRY_NO_FOOD` (15) with an empty pantry, once
    per crossing (`importance 4`).
  - Consumes the agent's grow-only `history` by index (`seenHistory`), so it
    only reads new entries; if the history shrinks (a fresh game) it resets
    instead of replaying an old log. Deterministic, no `Math.random`.
- `client/src/worker.ts` — owns one `MemoryWatcher`, fed once per sim tick
  after the agent runs; produced memories go straight into the existing
  `MemorySync` queue (step 7.1), which batches and pushes them to
  `/api/memories` once per game-hour. Timestamps are game time
  (`clock.totalSecondsElapsed * 1000`), not wall clock, so memory order matches
  the sim. The " at <place>" label reuses a new `placeAt` helper.
- `mind/world-view.ts` — `locationNameAt` now delegates to a new
  `placeAt(view, x, z)` that returns `{ id, name }` (or undefined past 25 m), so
  the memory can record the place id as well as the readable name.
- `sim/headless.ts` — runs the same watcher over the headless day and prints a
  `--- memories ---` list, so "a day of play produces a sensible memory list" is
  provable from the CLI.
- `tests/memory-events.test.ts` (7) — notable kinds only (with place text);
  entries not double-logged as the log grows; rent once per charge (not per
  tick, next month logs again); breakdown once per crossing (+ importances);
  money-low and skipped-meal once; a shrunk history (fresh game) never replays;
  and a full headless day where `Worked`/`Had a meal` counts match the action log
  and the list stays short (<40) instead of one line per tick.

**Verify:**

- `npm test` → 49 files, 430 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (pre-existing Three
  chunk-size note only). `npx tsc --noEmit` → no errors.
- `npm run sim:headless` → the day's `--- memories ---` reads
  `07:03 [6] Rent was charged: ¤600. / 07:10 [2] Had a meal. /
  16:40 [2] Worked. / 19:23 [2] Had a meal.` — a short, believable list.

**Known issues:** importance values are fixed per event type, not yet scaled by
context (surprise, relationship, repetition) — that tuning is a later polish.
The place label only appears when the body is within 25 m of a location door
(the same threshold `locationNameAt` uses), so a memory made mid-walk gets no
place. No reflection/consolidation yet (Step 7.5). The watcher lives in the
worker, so a headless test drives it directly (as `sim/headless.ts` does).

**Next:** Step 7.3 — retrieval (rank memories by recency + importance +
relevance from a bounded candidate set).

## Step 7.3 — Retrieval

**Done:**

- `mind/retrieval.ts` (new, headless, no Three.js/DOM) — ranks memories by
  recency + importance + relevance from a bounded candidate set:
  - `tokenize` (lowercase, keep apostrophes) and `scoreMemory` (`recency` =
    0.5^(age / 2-day half-life); `relevance` = fraction of keyword set found in
    the memory's text, people or places; `score` = 0.45 recency + 0.30
    importance/10 + 0.25 relevance).
  - `mergeCandidates` unions the recent and important slices, deduping by id
    (else `at` + text).
  - `rankMemories` sorts by score, then newer `at`, then higher id — fully
    deterministic — and slices to `limit` (default `TOP_MEMORIES` = 10).
  - `retrieveMemories(source, query)` does the two bounded reads in parallel:
    the most recent `RECENT_CANDIDATES` (200) and the most important
    `IMPORTANT_CANDIDATES` (100), then ranks. `MemorySource` is a structural
    two-method shape, so the worker can pass an HTTP reader later and tests pass
    SQLite.
- `server/store.ts` — `MemoryQuery.orderBy?: 'recent' | 'importance'` plus a
  shared `memoryOrderBy()` so both stores pick the ORDER BY that matches an
  index (`(life_id, at)` or `(life_id, importance)`).
- `server/sqlite-store.ts` / `server/turso-store.ts` — `queryMemories` uses
  `memoryOrderBy(query.orderBy)`; default stays newest-first.
- `server/memories.ts` — `GET /api/memories` accepts `?order=importance` and
  passes it through. No new endpoint: the same limited read serves both slices.
- Tests:
  - `tests/retrieval.test.ts` (11) — tokenizer, recency/importance/relevance
    scoring, a relevant-but-older memory beating a fresher irrelevant one, an
    important memory beating a trivial one, the top-ten default + custom limit,
    deterministic ties, candidate merge/dedupe, the exact two-slice read shape,
    an old important memory surfaced through the importance slice, and a real
    SQLite run returning the situation-relevant memory (all lives isolated).
  - `tests/store.test.ts` — the shared contract now also asserts `orderBy:
    'importance'` walks the importance index, for both SQLite and the in-memory
    reference store (its `queryMemories` honours `orderBy`).

**Verify:**

- `npm test` → 50 files, 444 tests passed.
- `npm run lint` → no issues. `npx tsc --noEmit` → no errors. `npm run build` →
  clean (pre-existing Three chunk-size note only).
- `grep -rn three mind/retrieval.ts` → no matches.

**Known issues:** nothing calls `retrieveMemories` from the live worker yet —
that is Step 7.4 (memories in prompts), which will supply the HTTP `MemorySource`
and the keywords. Keywords are whatever the caller passes; there is no automatic
keyword extraction from the current state until 7.4 decides what matters. A dead
store returns no memories (retrieval is best-effort, never blocks a prompt).

**Next:** Step 7.4 — include retrieved memories in the prompt builder.

---

## Step 7.4 — Memories in prompts

**Done:**

- `mind/prompt.ts` — `PromptInput.memories?: readonly string[]` renders a
  "Things you remember (most relevant first; the past, not the present)" block in
  the user message, between the money line and the objects list. Used by both the
  decision prompt and the plan prompt, so they cannot drift.
  - Cap `MAX_MEMORIES = 10`; identical lines are collapsed first, because step 7.2
    writes one memory per action start and repeats are common.
  - Under a tight token budget memories are dropped **first**, then places, then
    objects: a memory is re-derivable and the model can still choose a target
    without it, while objects are the most useful list for picking one.
  - The decide task gained one rule: "Let your memories inform the choice, but
    never take a target id from them" — memories are prose, not ids.
- `mind/planner.ts` / `mind/decision.ts` — `PlanInput.memories` and
  `DecisionInput.memories` flow straight into `buildPrompt`; optional, so every
  older caller and test is unchanged.
- `client/src/memory-recall.ts` (new) — `recallMemoryLines(options, query)`:
  reads the two bounded slices (`limit=200` recent, `limit=100 order=importance`)
  from `GET /api/memories`, ranks them with step 7.3's `retrieveMemories`, and
  returns the memory texts. A locked password, network failure, 401 or bad JSON
  falls back to ranking the browser's local `MemorySync` cache, so a prompt still
  carries this session's memories. Never throws.
- `client/src/worker.ts` — `recallFor(triggerLabel)` refreshes the recalled
  memories at most once per game-hour (cached), builds keywords from the current
  place name, the three worst needs and the trigger words, and passes the lines
  into both `triggerMind.decide(...)` and `planner.ensurePlan(...)`.
- Tests:
  - `tests/prompt.test.ts` +4 — memory block present and ordered, absent when
    empty, repeated lines collapsed, capped and dropped first under a tight
    budget.
  - `tests/memory-recall.test.ts` (5, new) — reads the exact two-slice shape and
    ranks, sends the `x-app-password` header, falls back to the local cache on a
    network error, uses only the cache when locked, empty result when nothing
    exists.
  - `tests/decision.test.ts` +1 and `tests/planner.test.ts` +1 — the memory block
    reaches the prompt that is actually sent.
- Dev scripts: `scripts/check-prompt.mjs` now prints the memory block;
  `scripts/check-recall.mjs` writes rows through the real HTTP handler and reads
  them back via `recallMemoryLines`; `scripts/check-recall-live.mjs` drives the
  real app (wrong password so no LLM cost) and confirms the block in the posted
  prompt.

**Verify:**

- `npm test` → 51 files, 455 tests passed.
- `npm run lint` → no issues. `npm run build` → clean (pre-existing Three
  chunk-size note only).
- `node scripts/check-recall.mjs` (dev API on :8787) → save 200, then the
  rent-relevant memory ranked first for keywords `rent, home`.
- Headless Chrome (`scripts/check-recall-live.mjs`, dev on :5183): the posted
  prompt contained
  `Things you remember (most relevant first; the past, not the present):` with
  `- Had a meal at Alex's house.`, `- Rent was charged: ¤600.`,
  `- Worked at Brightwater Logistics.` and no repeated line after the dedupe.
- `node scripts/check-prompt.mjs` → the decide prompt with 3 memories measured
  830 tokens, under the 1500 budget, `trimmed false`.

**Known issues:** keywords are place + worst needs + trigger words, not a proper
salience model; retrieval cannot yet weight people (no person store until Phase
8). The local-cache fallback only holds this session's memories, so a fresh
session with the store offline starts with no memories in the prompt until new
ones are produced. Memories are not persisted across reloads yet (saves are Step
7.6). Character choices reference memories indirectly (they are in the prompt);
proving the model *acts* on them needs the real LLM, not run here to avoid cost.

**Next:** Step 7.5 — nightly reflection (summarise the day into 1–3 beliefs).

---

## Step 7.5 — Nightly reflection

**Done:**

- `mind/reflection.ts` (new, headless, no Three.js/DOM):
  - `buildReflectionPrompt` — its own prompt (the action prompt is not reused:
    a reflection asks for no action). System block carries the profile and one
    rule — "a belief is a durable conclusion, not an event … do not invent
    facts" — and demands `{"beliefs":["..."]}`. The user block carries the day,
    the three worst needs, money and the day's memories (most recent 40).
    Over budget, the **oldest** lines are dropped first, so the freshest day
    still gets digested.
  - `parseReflection` — strict: JSON object with a `beliefs` array of 1–3
    non-empty strings ≤160 chars; duplicates (case-insensitive) collapsed;
    prose, empty lists, a fourth belief, non-strings and long items are
    rejected with a reason. Tolerance for code fences comes from the shared
    `parseModelJson`.
  - `beliefMemories` — beliefs as `type: 'reflection'`, `importance 8`
    (`REFLECTION_IMPORTANCE`, above the stress-breakdown 7), place stamped when
    one is close. Same `SimMemory` shape the 7.1 queue and the store take.
  - `reflect` — never throws; one retry only on an empty reply (the reasoning
    model burning its budget, the same case the planner handles); every other
    failure returns no beliefs plus its reason.
  - `NightlyReflector` — once-per-game-day guard, same pattern as `DayPlanner`.
- `client/src/worker.ts` — collects the day's memory lines (reset when
  `dayOfYear` changes) and calls `startReflection()` each tick from 21:00. A
  reflection spends one call from the **same** per-game-hour `CallBudget` as
  every other trigger (`tryConsume` + `stats.calls`), so the step 6.7 budget
  guarantee still holds. Beliefs go into `MemorySync` and are flushed at once
  (beliefs are the point of the night, not something to wait an hour for).
  The exchange is posted as the brain inspector's last prompt/reply, and the
  outcome is posted as `SimState.reflection`.
- `sim/state.ts` — `ReflectionState` (`source`, `beliefs`, optional `reason`)
  and `reflection?` on `SimState`, added as the last `computeState` argument so
  no older caller changes. `client/src/brain-inspector.ts` renders
  `beliefs: llm — …` in its existing line block.
- Tests:
  - `tests/reflection.test.ts` (11) — parse accept/reject matrix, fence
    tolerance, dedupe, prompt shape (beliefs only, day's lines, needs, money),
    oldest-dropped-first under a tight budget, `reflect` success,
    `FailingLLM` → fallback, wrong-shape reply → fallback, one retry on an empty
    reply, once-per-day guard, and a belief outranking a fresher routine event
    for a matching keyword.
  - `tests/reflection-three-days.test.ts` (1) — three UTD-driven simulated days
    with a scripted reflector: one reflection per night (3 LLM calls), 4
    belief memories at importance 8, and on day three the day-one rent belief
    ranks first for the keyword `rent`. This is the step's "Done when": after
    three simulated days reflections exist and change what the character is
    reminded of.

**Verify:**

- `npm test` → 53 files, 467 tests passed.
- `npm run lint` → no issues. `npx tsc --noEmit` → no errors. `npm run build` →
  clean (pre-existing Three chunk-size note only).
- `grep -rn three mind/reflection.ts` → no matches.

**Known issues:** reflection runs only with the app unlocked (it needs the
LLM), so a headless day without a password produces none. Beliefs are not
de-duplicated against older beliefs — the same conclusion can be re-formed on
later nights and will sit in the store again; consolidation belongs with the
save/load work (7.6) or a later polish. The reflection prompt uses its own
token budget (1200) rather than the decision prompt's, since it lists no
objects or places. Budget-wise a night can use up to one of six calls in that
hour; the morning plan is not affected because it takes a different hour.

**Next:** Step 7.6 — save / load / seed.

---

## Step 7.6 — Save / load / seed

**Done:** A life can be saved, reloaded and resumed identically, and a seeded
new game is a new `life_id`:

- `server/store.ts` — `SaveRow` and `saveGame`/`loadSave` on the `Store`
  interface; migration 4 adds the `saves` table (`life_id` PRIMARY KEY, `at`,
  `data`). One row per life (UPSERT), so the latest save is a keyed lookup.
- `server/sqlite-store.ts`, `server/turso-store.ts` — both implementations:
  SQLite `ON CONFLICT(life_id) DO UPDATE`; Turso the same UPSERT in one pipeline
  statement, read back through the shared `valueToJs`.
- `server/saves.ts` (new) — `handleSavesRequest`: 401 without the password,
  POST validates and stores, GET returns the life's save or `null`. Invalid data
  is a 400; a store outage is a 200 with `storeOffline: true` (the cost-log /
  memory convention) so the browser keeps its local copy.
- `api/saves.ts` (new) — thin Vercel wrapper over the handler (no logic).
- `server/dev-server.ts` — `/api/saves` route wired for local dev.
- `sim/save.ts` (new) — `SimSave` shape + `normaliseSave` (version, life id,
  seed, absolute game seconds, speed, car bay, clamp ranges, bounded queue and
  history, action kind against `ACTION_KINDS`), `snapshotLife` (build), and
  `restoreLife` (clock at the saved time + speed, agent rebuilt).
- `sim/clock.ts` — `startSeconds` option and `restore(totalSeconds, speed)`.
- `sim/walker.ts` — `WalkerState` + `toState`/`restore`, so a mid-walk save
  keeps its route, index, position, heading and crossing gate.
- `sim/actions.ts` — `ActionStateData` + `toState`/`restore`, persisting the
  walker, progress, start time and done flag.
- `sim/agent.ts` — `AgentSaveState` + `toSave`/`restore`, `currentActionRef`;
  the queue and history round-trip. (An in-flight `DriveAction` is not saved:
  the car re-parks in its bay.)
- `sim/action-queue.ts` — `items` getter for saves. `sim/car.ts` — `restoreBay`.
- `client/src/save-client.ts` (new) — `SaveClient`: writes the local
  `localStorage` backup synchronously under a per-life key, then POSTs the server
  copy (`x-app-password`); a locked password or a network/store failure leaves
  the local copy in place. `load()` reads the server copy. Never throws.
- `client/src/worker.ts` — `lifeId`/`lifeSeed`; autosave once per game-hour and a
  manual `saveNow`; the local backup loads at boot, the server copy after unlock;
  a seeded `newGame` builds a fresh `life_id`, agent, clock and car bay; the HUD
  gets save and new-game buttons. `MemorySync`, `MemoryRecall` and `SaveClient`
  now read the life id through getters, so a new game moves every read/write.
- `sim/fast-forward.ts` (new) + `npm run sim:fast-forward` — runs seeded days
  headless with the LLM off, runs the same seed twice and asserts the digests
  match, and with `--save` proves a resumed life matches a continuous run.

**Verify:**

- `node sim/fast-forward.ts --seed 1 --days 1 --save -` →
  `same first 1 day(s) on a repeat run: yes`,
  `resumed from save matches a continuous run: yes`.
- `node sim/fast-forward.ts --seed 3 --days 2 --save -` → both checks `yes`
  over two days (25 actions on day 2).
- `npm test` → 55 files, 485 tests passed (new: `tests/save.test.ts` 6,
  `tests/saves.test.ts` 10, `tests/store.test.ts` +1 UPSERT/isolation case run
  against both stores).
- `npx tsc --noEmit` → clean. `npm run lint` → clean. `npm run build` → clean
  (pre-existing Three chunk-size note only).
- Same seed gives the same first day with the LLM off; a save resumes
  identically from both the local JSON copy and a re-parsed "database" copy
  (`tests/save.test.ts`, whole-day continuation).

**Known issues:** a save never resumes mid-drive (the car re-parks); night
beliefs are still not de-duplicated (carried from 7.5). The server copy needs the
app password, so an offline boot resumes from the browser backup only until the
life is unlocked. The HUD's new-game button picks a random seed from the clock
(`Math.random`), which is browser UI, not sim code.

**Next:** Step 8.1 — NPC model.

---

## Step 8.1 — NPC model

**Done:**

- `sim/npcs.ts` (new) — the three Tier-2 people from `world.md` §5 as data:
  `NpcDefinition` (`id`, `name`, `age`, `job`, `personality`, `homeLocationId`,
  optional `workLocationId`, `schedule`). `NPC_DEFINITIONS`: **Diane Morgan**
  (mother, 61, retired, no job), **Sam Okafor** (best friend, 28, cook at the
  Corner Café 08:00–16:00) and **Grace Whitfield** (boss, 46, office manager at
  Brightwater Logistics 09:00–17:00).
- Each NPC gets its own **home location** in the existing district shells
  (`home_mother` in 8 Willow Lane, `home_friend` in 31 Cross Street,
  `home_boss` in 4 Willow Lane), with four furniture objects (bed, fridge, sofa,
  shower) plus a **toilet** — the main character still has none, so an NPC day
  does not starve the bladder drive. A `counter_cafe` work object is added for
  Sam, and Grace reuses the office `desk_office`.
- **No shared state:** every NPC owns a private `SmartObjectRegistry`, a
  `LocationRegistry` copy plus the café, and an `AgentWorld` with its own
  `schedule`. Alex's registry (and the client renderer that reads it) is
  untouched — the café counter and NPC beds never leak into it.
- `Npc` class wraps a `CharacterAgent` (the same needs + utility AI + actions
  as Alex) and a `tick(gameMinutes, clock)`, so each person lives their own day.
- `sim/agent.ts` — new optional `AgentWorld.homeLocationId` (default
  `home_alex`), so "walk home when nothing is urgent" sends each NPC to their own
  door instead of Alex's. One-line change; every existing caller/tests unchanged.
- `tests/npcs.test.ts` (7) — three distinct people with distinct homes; private
  furniture with no leak into Alex's registry (only `desk_office` offers work
  there); each starts on its own district door; a full headless day contains
  sleep and eat with needs in 0..100; the two working NPCs go to their own
  workplace and the retired mother never works; the same seed reproduces every
  NPC's history.

**Verify:**

- One game day, 07:00–00:00 at 20× (one clock tick per step):
  - **Diane**: breakfast, sofa, toilet, lunch, shower, bed 18:10.
  - **Sam**: breakfast, walks to the café, `work counter_cafe` 09:56–16:06,
    home, relax, bed 19:06.
  - **Grace**: breakfast, walks to the office, `work desk_office`
    09:30–17:43, home, relax, bed 19:56.
- `npm test` → 56 files, 492 tests passed (new `tests/npcs.test.ts`).
- `npm run lint` → clean. `npm run build` → clean (pre-existing Three
  chunk-size note only). `npm run sim:headless` → unchanged lived day.
- `grep -rn three sim/npcs.ts` → no matches; `/sim` still Three.js-free.

**Known issues:** NPCs are simulated headless only — nothing renders or ticks
them in the client yet (Step 8.2 adds coloured capsules + name labels, and the
worker wiring comes with it). `social` still drains to 0 for everyone because
people do not meet until Step 8.4 (encounters) and Step 8.5 (dialogue). NPC
furniture has no boxes in the client, so only the borrowed district shells are
visible. The mother never works, so her `money` need stays at the security of
her starting wallet. Saves do not include NPC state yet.

**Next:** Step 8.2 — NPC visuals (coloured capsules, name labels on hover).

---

## Step 8.2 — NPC visuals

**Done:**

- `sim/state.ts` — `NpcState` (`id`, `name`, `x`, `z`, `heading`, `moving`,
  optional `action`), optional 14th argument to `computeState`, so every older
  caller and test is unchanged.
- `sim/npcs.ts` — `Npc.body()` returns heading + motion from the walk action
  (or the last facing it kept) and `npcStates(npcs, out)` fills a reused array
  each tick, so the worker posts NPC bodies with no per-tick allocation. Each
  NPC remembers its heading across walks, so a finished walk does not snap the
  capsule north.
- `client/src/worker.ts` — builds the three NPCs once, ticks them on the same
  clock each sim tick, and posts `npcs` in `SimState`.
- `client/src/npc-meshes.ts` (new) — one capsule per named person in a distinct
  colour (mother rose, friend green, boss ochre; each its own Lambert material),
  a name sprite in a translucent pill drawn once at creation, and a damped
  follow (`smooth(dt)`) so a 6 Hz sim glides at 60 fps. `setHovered(id)` shows
  one label at a time; `pickables()`/`npcIdFor()` expose raycast targets.
- `client/src/main.ts` — renders the NPC group, updates it from each
  `SimState`, raycasts the capsules on `pointermove` to show the hovered name,
  and calls `smooth(dt)` every frame. Debug handle `__npcs`.
- `client/src/hint.ts` — added the HOVER line.
- `scripts/check-npcs.mjs` (new, manual) — headless Chrome CDP check.
- `tests/npcs.test.ts` +2 — every NPC body is posted in a stable order with a
  name and finite pose; `SimState.npcs` carries them out of `computeState`.

**Verify:**

- `npm test` → 56 files, 494 tests passed.
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (pre-existing
  Three chunk-size note only).
- `node scripts/check-npcs.mjs` (dev on :5173, 20×): three capsules reported at
  their own homes/roads (`Diane -65,-16`, `Sam -12,-30 go_to`,
  `Grace -19,-16 go_to`); `instances 3`, `pickables 3`, `CapsuleGeometry`;
  hover toggles exactly one label (`first true → firstAfter false, second
  true`). Render cost with NPCs: `calls 28`, `tris 3024` (three capsules + three
  label sprites).

**Known issues:** NPCs are drawn but not named unless hovered (labels are cheap
sprites, hidden by default). Names are static in the client list, not read from
sim data — a rename would need the state's `name` wired to the sprite (deliberate
for now: three people, fixed names). NPC capsules are still capsules (real people
are Step 11.3/14.20). No interaction with them yet (encounters Step 8.4). NPC
furniture is still not drawn; they appear to walk into the borrowed district
shells.

**Next:** Step 8.3 — relationships through the Store.

---

## Step 8.3 — Relationships

**Done:**

- `sim/relationships.ts` (new) — pure score arithmetic: `InteractionKind`
  (`greet` +2, `chat` +5, `favour` +8, `argument` -10), `applyInteraction`
  (pure, clamped -100..100, keeps the newest 20 notes), `describeRelationship`
  (rival/strained/stranger/friendly/friend/close), note validation.
- `sim/relationships-book.ts` (new) — `RelationshipBook` per life: starter scores
  (`npc_mother` 60, `npc_friend` 45, `npc_boss` 10), `interact`, `drainChanged`,
  `markChanged` (retry after a failed write), `changed`, `all`, `restore`,
  `reset`, and `observeHistory` — a new `talk_to` in the action log becomes a
  `chat`. History-driven so a headless day scores exactly like the live app.
- `server/store.ts` — `RelationshipRow`, `normaliseRelationshipInput` (clamps
  score, id length, note count/length), `clampRelationshipLimit`, migration 5
  (`relationships` table keyed `(life_id, npc_id)` + `(life_id, score DESC)`
  index, notes newline-joined), `fromRawRelationshipRow`, plus
  `saveRelationships` / `loadRelationships` on the `Store` interface.
- `server/sqlite-store.ts`, `server/turso-store.ts` — UPSERT on
  `(life_id, npc_id)`; reads ordered by score then id with a hard LIMIT.
- `server/relationships.ts` (new) — `GET`/`POST /api/relationships`; password
  required, life id stamped server-side, batch validated before any write,
  store outage answers `storeOffline` (200) so the game keeps its in-memory
  scores. `api/relationships.ts` (new) is the thin Vercel wrapper; the dev
  server routes it.
- `client/src/relationship-sync.ts` (new) — `RelationshipClient.push`/`load`.
- `client/src/worker.ts` — owns the `RelationshipBook`, applies new `talk_to`
  entries from the action log each tick, pushes changes on the hourly flush
  (failed push re-marks them dirty), restores stored scores once the password
  arrives, `reset()` on a new game. `TARGET_WORLD.people` now lists the three
  NPC ids, so `talk_to` passes validation.
- `mind/world-view.ts` — `targetWorld(view, people)` takes the known ids
  instead of always an empty set.
- `tests/relationships.test.ts` (new, 23 tests) — arithmetic, notes cap,
  clamping, descriptions, book dirty tracking/restore/reset, history→interaction,
  endpoint auth/validation/store-offline, row validation, browser client.
- `tests/store.test.ts` +2 (schema contract for both implementations, atomic
  reject) and the three test fakes gained the two new `Store` methods.

**Verify:**

- `npm test` → 57 files, 521 tests passed.
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (pre-existing
  Three chunk-size note only).
- `npm run sim:headless` → unchanged lived day; Alex's run unaffected by the
  new layer.

**Known issues:** scores change only from `talk_to` (the LLM rarely picks it
until dialogue lands in 8.5); no encounter yet (8.4), so most days leave the
starter scores alone. Notes are not yet fed into prompts. A relationship write
rides the hourly memory flush, so a score can be up to one game-hour behind in
the store.

**Next:** Step 8.4 — encounters.




---

## Step 8.4 — Encounters

**Goal:** when Alex and a named person are near each other and both free, they
meet, and the meeting becomes a chat the relationship book records.

**Done:**

- `sim/encounters.ts` (new) — `EncounterWatcher` (pure, headless): a person
  within `ENCOUNTER_RADIUS` (3 m) whose body can greet, the nearest such person
  on a tick, and a `ENCOUNTER_COOLDOWN_MINUTES` (120) cooldown per person, so
  two neighbours sharing a desk do not re-greet each tick. `canGreet(action)`
  defines "free": everything except `sleep`, `shower`, `drive_to`, `use_toilet`.
  That is deliberately looser than "no action", because counting only
  standing-still bodies meant two people who share a workplace (Alex and Grace
  at the office) never met — each is always busy with their own action.
  `reset()` clears cooldowns for a new life; `seq` stays monotonic.
- `sim/state.ts` — `EncounterState` (`seq`, `npcId`, `name`, `at` as HH:MM,
  optional `place`) and an optional `encounters` list on `SimState` / the last
  `computeState` argument.
- `client/src/worker.ts` — owns an `EncounterWatcher`, builds the per-tick
  `EncounterPerson` list from `npc.body()`/`agent.current`, calls
  `canGreet` for Alex, queues the meeting as `talk_to` (so the existing
  `RelationshipBook.observeHistory` warms the score on the next pass with no new
  path), logs it with `placeAt(...)` and keeps the newest 20 in
  `recentEncounters` for `SimState`. `newGame()` resets the watcher and clears
  the list.
- `client/src/life-log.ts` — `describeEncounter` ("bumps into Grace Whitfield at
  the Brightwater Logistics"); the panel now merges action lines and encounter
  lines, each seen once by `seq`, newest last.
- `tests/encounters.test.ts` (new, 9 tests) — `canGreet` per kind, proximity,
  nearest-wins, one-per-tick, cooldown, reset/seq, and a 5-day lived run that
  proves Alex meets the boss at the office naturally and the score rises, plus
  seed determinism.
- `tests/life-log.test.ts` +2 — encounter line wording.

**Verify:**

- `npm test` → 58 files, 531 tests passed.
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (pre-existing
  Three chunk-size note only).
- `npm run sim:headless` → unchanged lived day (encounters live in the worker).

**Known issues:** the lived 5-day run meets only the boss: Diane's and Sam's
homes are far from Alex's and their days barely overlap his, so mother/friend
meetings need the LLM's `talk_to` (8.5 dialogue) or a deliberate visit to count.
A meeting is a queued `talk_to`, so if Alex's queue is backed up the chat runs
late, still inside the same day. Cooldown is in-memory only (not in saves):
reloading lets Alex greet everyone once more.

**Next:** Step 8.5 — LLM dialogue.

---

## Step 8.5 — LLM dialogue

**Goal:** a meeting with a named person becomes a short conversation written
from that person's personality and Alex's real relationship, shown in a bubble
and the life log, and remembered.

**Done:**

- `mind/dialogue.ts` (new) — `buildDialoguePrompt` (personality, age/job,
  relationship band + score + newest note, place, up to 3 recalled memories),
  `parseDialogue` (2–6 lines, `who` must be `alex`/`them`, ≤160 chars a line,
  fences tolerated, one whole-reply reject on a bad line), `cannedDialogue` (four
  bands: rival, strained, close, friend, stranger — seeded so a replay says the
  same thing), `runDialogue` (one non-JSON retry, then canned lines; never
  throws), `dialogueRng`.
- `client/src/worker.ts` — every encounter now calls `speakWith`: the LLM only
  when the password is set and the per-game-hour budget allows (one call each,
  `purpose: 'dialogue'`); canned lines otherwise. The outcome becomes a
  `DialogueState` in `SimState`, a `conversation` memory at importance 3 through
  `MemorySync`, and a brain-inspector exchange. The bubble clears after 12 s by
  a seq-guarded timer; a new game clears it.
- `sim/state.ts` — `DialogueState` (`seq`, `npcId`, `name`, `at`, `source`,
  `lines`) and optional `dialogue` on `SimState` / the last `computeState` arg.
- `client/src/dialogue-bubble.ts` (new) — bottom-right bubble above the life log:
  header with time, person and "(canned)" when the LLM did not answer, one row
  per line with the speaker coloured (Alex gold, them green), capped at 420
  characters. `describeDialogue` renders the life-log line.
- `client/src/life-log.ts` — the conversation joins the same feed as an extra
  line, seen once by `seq`.
- `client/src/main.ts` — creates the bubble, updates it on each SimState.
- `tests/dialogue.test.ts` (new, 13 tests) — prompt content and size, parse
  accept/reject per reason, line and count caps, LLM path, failure path, one
  retry on non-JSON, canned banding, seed determinism, text join.
- `tests/life-log.test.ts` +1 — the conversation line.

**Verify:**

- `npm test` → 59 files, 545 tests passed.
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (pre-existing
  Three chunk-size note only).
- `npm run sim:headless` → unchanged lived day.

**Known issues:** dialogue fires at the moment of the encounter, not when the
queued `talk_to` actually runs, so the bubble can precede the "talking" action by
a few minutes if Alex's queue is busy. Only one conversation is in flight at a
time; a second meeting during a slow call gets canned lines (the `talking`
guard). The LLM prompt has no explicit "keep it consistent with past
conversations" instruction beyond the recalled memories (max 3).

**Next:** Step 8.6 — more NPCs.

---

## Step 8.6 — More NPCs

**Goal:** grow the named cast to the ~12 people in `world.md` §5, keeping the
social circle recognisable and the frame cheap.

**Done:**

- `sim/npcs.ts` — `NPC_DEFINITIONS` is now 12 people: Diane Morgan (mother),
  Sam Okafor (friend, café), Grace Whitfield (boss, office), Emma Morgan
  (sister, café), Victor Hale (rival, office), Linh Nguyen (nurse, clinic),
  Priya Raman (dog-walker, no fixed job), Tom Barlow (shopkeeper,
  supermarket), Dr Kofi Osei (doctor, clinic), Maggie Hollis (farmer, park
  market stall), Nadia Reid (teacher, school), Gus Peralta (retired postman,
  no fixed job). Each has age, job, personality line and a routine from one of
  two shared schedules (`workSchedule(start, end)` or `HOME_SCHEDULE`).
- Homes: 11 locations. Six flats share `apartment_block` (new building in
  `sim/district.ts`, Riverside Apartments, −75..−55 × 11..23), Linh and Gus
  share the Nguyens' house, and the rest reuse the existing district houses.
- Workplaces: `CLINIC_ID` and `SCHOOL_ID` added as NPC-only locations, each one
  `work` object just inside its door (`desk_clinic`, `desk_school`). Sam and
  Emma share the café counter; Tom works a `counter_shop_npc` behind the shop
  till (the real till offers `buy`, not `work`); Maggie works `stall_park` in
  the park; the two office staff use Alex's `desk_office` — capacity 1, so
  they take turns, which is fine at this level of detail.
- `sim/relationships-book.ts` — starter scores for all 12 (sister 55, rival
  −20, neighbours/shopkeeper 5, the rest 0).
- `client/src/npc-meshes.ts` — capsules no longer come from a hard-coded list:
  they are made on first sighting from `SimState.npcs`, with a stable colour
  per id from six shared clothing materials. 12 capsules, 12 pickables.
- `tests/npcs.test.ts` — 12 distinct ids and names; shared doors allowed;
  every working person clocks in at their own object; `npcStates` length
  follows `NPC_DEFINITIONS`.
- `tests/district.test.ts` — 10 buildings, `apartment` added to the type set.

**Verify:**

- `npm test` → 59 files, 546 tests passed.
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (only the
  pre-existing Three chunk-size note).
- `npm run sim:headless` → unchanged lived day for Alex.
- `node scripts/check-npcs.mjs` → 12 bodies with real names and positions, 12
  capsules, 26–29 draw calls, ~3.3k triangles, hover labels work. The
  `--disable-gpu` headless Chrome reports 41 fps, so treat live fps as
  unmeasured here; the NPC batch adds 12 capsules and no new material beyond
  six shared cloth colours.

**Known issues:** with the 3 m encounter radius (unchanged from 8.4) Alex
naturally meets only Grace, Tom and Victor; the others live across town and
their days barely overlap. Widening to 10 m met six people in a week, but that
changes 8.4's tuning, so it is left for the crowd/materialisation step.
Two office workers share one capacity-1 desk, so one of them waits. No
interiors for the clinic or school — one work object just inside the door.

**Next:** Step 8.7 — Biscuit the dog.

---

## Step 8.7 — Biscuit the dog

**Goal:** a Tier-4 animal with its own small state machine: follows Alex on
walks, eats from a bowl, wanders the garden, and takes himself out when he has
been cooped up.

**Done:**

- `sim/dog.ts` — `Dog` class, no LLM, no pathfinding, no Three.js. Moods:
  `rest | wander | follow | seek | eat | walk`. Fullness decays 4/h, walk urge
  rises 6/h and falls 22/h while walking. Eats below 25 until 85, goes to the
  park above 70. Follow target is a point a pace behind Alex (`DOG_FOLLOW_GAP`
  = 2.2 m), never on top of him. Position clamped to the map. One seeded RNG
  for garden wandering.
- A meal comes out of Alex's own pantry via `DogContext.takeMeal()`: the bowl
  is filled once per meal, and an empty larder leaves Biscuit hungry — the
  shopping errand stays the player's problem. `EAT_RATE = 600`/h so a meal
  takes a few minutes rather than all afternoon.
- `dogBowlPosition(door)` puts the bowl in the front garden beside the door.
- `sim/state.ts` — `SimState.dog?: DogState` (id, name, x, z, heading, moving,
  mood), filled by `computeState`'s new last argument.
- `client/src/worker.ts` — creates the dog with `createRng(0xd09)` in the
  garden, ticks it every sim step after Alex and the NPCs, passes the snapshot
  in `post()`, and `newGame` restores him via `dog.restore(...)`.
- `client/src/dog-mesh.ts` — body, head and legs from a shared unit box; two
  materials, three meshes, no new textures. Position and heading smoothed at
  60 fps; a small vertical bob reads as a trot.
- `tests/dog.test.ts` — 10 tests: body snapshot, trotting behind a walking
  Alex while the urge drops, eating exactly one pantry meal, staying hungry
  with an empty larder, park outing, garden wandering, map clamp, seeded
  determinism, `restore`, bad-tick rejection.

**Verify:**

- `npm test` → 60 files, 556 tests passed.
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean.
- `npm run sim:headless` → unchanged lived day for Alex.
- No `three` import in `sim/` or `mind/`.

**Known issues:** Biscuit has no pathfinding, so he walks in straight lines and
can clip a hedge corner. He has no collision with Alex. No dog animation beyond
the bob (no legs moving).

**Next:** Step 9.1 — location-level crowd simulation.

---

## Step 9.1 — Location-level simulation

**Goal:** far-away people exist only as "N people at place X"; bodies
materialise when Alex comes near and vanish when he leaves.

**Done:**

- `sim/crowd.ts` — no per-person state at all. Each hub (shop, café, bakery,
  school, clinic, park, office) holds a count from its opening hours: a school
  is 30 at 10:00 and empty at 17:00, the shop peaks at noon, the park at 16:00,
  and the count is zero outside opening hours. Counts are constant inside the
  hour and sway ±25% per day from a seeded hash, so nobody pops in and out
  under Alex's eyes.
- A body's spot is a hash of (place id, index): deterministic, no memory, no
  pathfinding. `MAX_CROWD_VISIBLE = 64` caps the drawn bodies.
- Distances: counts within 60 m (`CROWD_NEAR_METRES`), bodies within 45 m
  (`CROWD_MATERIALISE_METRES`), so people emerge from the fog.
- `sim/state.ts` — `SimState.crowd?: CrowdState` (`counts[]` with locationId /
  name / count, `people[]` with locationId, x, z, heading, colour). The worker
  reuses one scratch object, so the per-tick path allocates nothing.
- `client/src/worker.ts` — builds the hubs once, fills the crowd from Alex's
  position in `post()` (before the first tick too).
- `client/src/crowd-mesh.ts` — one `InstancedMesh` of capsules, six shared
  instance colours, `mesh.count` set each state so walking away hides everyone.
  One draw call for the whole crowd; no new materials.
- `client/src/hud.ts` — a muted line names the local counts: "5 at Corner Café
  · 2 at Central Park".
- `scripts/check-crowd.mjs` + `__graphNearest` debug handle — a headless walk
  to the park and away again.
- `tests/crowd.test.ts` — 14 tests: hub set, hours, weekend school, hour
  stability, day sway, materialise/despawn radii, counts-outlive bodies,
  caps, colour range, determinism, scratch reuse, closed place dropped.

**Verify:**

- `npm test` → 61 files, 570 tests passed.
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean.
- `npm run sim:headless` → unchanged lived day for Alex.
- `node scripts/check-crowd.mjs` → PASS: at the park Alex saw 36 bodies drawn;
  walking back west left 0 park bodies (the 5 remaining belong to the shops
  near him). Draw calls 32, ~3.2k triangles in the home view.
- `node scripts/screenshot.mjs` → HUD shows "5 at Corner Café · 2 at Central
  Park" with Alex at home.

**Known issues:** no collision with crowd bodies — Alex walks through people.
School children stand outside the school door rather than in a yard (there are
no interiors). Bodies do not move; a crowd is static while you look at it.

**Next:** Step 9.2.

---

## Step 9.2 — Pedestrian crowds

**Goal:** unnamed Tier-3 people walking the pedestrian graph near Alex, with
roles and a schedule, at 60 fps.

**Done:**

- `sim/pedestrians.ts` — `PedestrianCrowd`, no LLM, no Three.js, no per-person
  memory. Each pedestrian is a real `Walker` on the pedestrian graph, so they
  follow sidewalks and cross at the crossings instead of cutting across grass.
  Spawn ring 25–60 m from Alex, despawn beyond 75 m, `MAX_PEDESTRIANS_VISIBLE`
  24, at most one spawn per tick so a crowd fades in rather than popping.
  On arrival they pick another node 12–80 m away and keep walking.
- Roles: `commuter | shopper | schoolchild | stroller`, each with its own stride
  multiplier (child 1.2, commuter 1.1, shopper 0.95, pram 0.75). The mix and the
  headcount come from the clock — 20 at rush hour (07:00–09:30, 16:00–18:30),
  10 through the working day, 12 weekend midday, 3 after 22:00 — so morning and
  evening commute are visibly busier than 14:00.
- One seeded RNG per crowd, so a run replays identically; `clear()` on a new
  game.
- `sim/state.ts` — `SimState.pedestrians?: readonly PedestrianState[]` (id, role,
  x, z, heading, moving, colour slot), last `computeState` argument. Optional, so
  every existing caller and test is unchanged.
- `client/src/worker.ts` — owns one `PedestrianCrowd` on the same graph, ticks it
  each fixed step with the tick's game seconds and Alex's position, posts the
  snapshot through a reused scratch array, clears it on `newGame`.
- `client/src/pedestrian-mesh.ts` — one `InstancedMesh` of capsules with the
  shared crowd palette: one draw call for every pedestrian. Positions retarget at
  6 Hz and each body eases toward its target every frame (same damped follow as
  the NPC capsules), so 60 fps reads smooth. Children are scaled to 0.72 so a
  schoolchild is visibly smaller at no geometry cost.
- `client/src/main.ts` — adds the mesh, updates it per SimState, smooths it per
  frame, debug handle `__pedestrians`.
- `scripts/check-pedestrians.mjs` — headless walk-through check (manually run).
- `tests/pedestrians.test.ts` (12) — density by hour, cap, role weights (no
  strollers at commute, families at the weekend, nobody shopping at 03:00),
  spawns near but never on Alex, **every body sits exactly on a graph edge**
  (point-to-segment distance < 1 mm), movement over time, despawn at distance,
  colour slot range, seed determinism, `clear`, and scratch-array reuse.

**Verify:**

- `npm test` → 62 files, 582 tests passed.
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (pre-existing
  Three chunk-size note only).
- `npm run sim:headless` → unchanged lived day for Alex (pedestrians live in the
  worker, like the crowd).
- `APP_URL=http://localhost:5199 node scripts/check-pedestrians.mjs` → PASS:
  11 pedestrians drawn at 07:08 (8 commuters, 2 shoppers, 1 schoolchild), all
  instances drawn (`drawn === peds`), bodies moving between reads, render
  `calls 33`, `tris 4164`.

**Known issues:** no collision — Alex and the named NPCs walk through them. They
walk in straight lines along an edge and turn instantly at nodes (no
turn-in-place easing). They do not react to Alex, weather or the time of day
beyond the spawn mix. A paused clock freezes them (the tick passes 0 game
seconds), which is wanted but means a paused world has people standing mid-stride.

**Next:** Step 9.3 — traffic scale-up.

---

## Step 9.3 — Traffic scale-up

**Goal (instruction.md):** Grow cars to 40-80 with density tied to time of day
(rush hour). Done when the morning commute is visibly busier than 14:00.

**Done:**

- `sim/traffic.ts` now builds one pool of `MAX_CARS = 80` cars in the
  constructor and drives only the first `active` of them. `setDensity(count)`
  shrinks the fleet immediately and sets a target to grow toward; `grow()` adds
  one car per physics slice at a random clear point on a lane, so a growing fleet
  never pops into view on top of a driving car. Pool spawn slots are spread by
  per-lane capacity (lane length over car + gap) so 80 cars never share a metre
  at start.
- `trafficTargetCount(clock)` in `sim/traffic.ts`: 78 at weekday rush hour
  (07:00-09:30, 16:00-18:30), 46 at a weekday mid-afternoon (09:30-15:30), 40 at
  night, 44-50 at the weekend. Always inside 40-80.
- Fixed the junction deadlock that density exposed. The old "one car per
  junction" rule stranded queues: a car entered a turn edge, could not clear it,
  and held the box forever (cars still 2300-4690 s; gridlock at 60+ cars). The
  junction box is now gated by a per-turn **path conflict test**
  (`turnPathsConflict`: segment cross or shared exit), plus a committed exit lane
  (`Car.after`) and an entry-room check, so a green light discharges a whole
  queue and only turns that actually cross each other wait. A car already on a
  turn edge is never re-gated. Two cars that cross in one step now hold at the
  stop line instead of landing on top of each other.
- `client/src/worker.ts` calls `traffic.setDensity(trafficTargetCount(clock.state))`
  each tick. `client/src/main.ts` renders a fleet of `MAX_CARS` (was
  `CAR_COUNT` = 10). `CAR_COUNT` stays 10 as the constructor default, so old
  tests and headless callers are unchanged.
- `tests/traffic.test.ts`: 5 new tests — rush > afternoon, 40..80 all day and
  thinner at night, growth to 78 with no same-lane overlap, immediate shrink, and
  a 78-car 3-game-hour run where every car still travels > 60 m and
  `redLightEntries === 0`.
- `scripts/check-traffic.mjs`: headless browser check that runs the clock to
  08:05 and 14:00 and compares fleet size, movement and draw calls.

**Verify:**

- `npm test` → 62 files, 587 tests passed (582 before, +5).
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (pre-existing
  Three chunk-size note only).
- `npm run sim:headless` → unchanged lived day for Alex.
- `APP_URL=http://localhost:5201 node scripts/check-traffic.mjs` → PASS:
  rush `78` cars at 08:06 (47 moving) vs `46` at 14:00 (22 moving), render
  `calls 35`, `tris 10860`, cars moving between reads.

**Known issues:** cars that join a growing fleet appear at a random lane point,
which can be on screen; it is rare and only at low camera height. The grid is one
small test map, so 78 cars is heavy traffic, not a city; a bigger map would want
the density table retuned. No per-lane turn indicators; a car does not signal.

**Next:** Step 9.4 — animals.

---

## Step 9.4 — Animals

**Goal (instruction.md):** Add Tier-4 animals (birds, ducks, cats, deer) as state
machines and instanced meshes. Done when animals wander, graze, and flee.

**Done:**

- `sim/animals.ts` (new): `Animals`, a seeded Tier-4 state machine for 23 animals
  — 12 birds over the park, 4 ducks on the pond, 3 cats in the gardens north of
  the west row, 4 deer in the field east of the school. States: `idle`, `wander`,
  `graze`, `sleep`, `flee`. Each species has its own habitat disc, pace and flee
  speed, so deer bolt and birds stay in the air (y comes from the habitat).
  No LLM, no pathfinding, no Three.js, no DOM.
- Behaviour: daytime picks graze/wander/idle by per-species weights; night puts
  everything but cats to sleep. A person inside a species' spook radius, or a car
  faster than a walking pace inside 13 m, sets `flee`: the animal bolts directly
  away 16 m, keeps running while the threat stays close, and only settles once
  the threat is gone and it has arrived. Activity timers pick a fresh quiet
  activity, so nothing is yanked mid-behaviour.
- `sim/state.ts`: `SimState.animals` + a trailing `animals` argument on
  `computeState` (same pattern as pedestrians), so old callers are unchanged.
- `client/src/worker.ts`: `Animals` ticked after traffic each tick, so a flee
  reacts to this tick's car positions; snapshot reuses `animalScratch`.
  `animals.clear()` on a new game.
- `client/src/animal-mesh.ts` (new): one `InstancedMesh` per species (four draw
  calls total), bodies eased at 60 fps with a y height so a standing animal sits
  on the ground and birds fly. Sleeper bug caught and fixed here: `slots` was
  empty until the first state arrived, so the first `smooth` frame threw.
- `client/src/main.ts`: mesh created, updated from `event.data.animals`, and
  `__animals` exposed for the headless check.
- `tests/animals.test.ts` (new, 8 tests): species head count, seed determinism,
  wandering and grazing over a day inside the map, night sleeping, fleeing a
  person then settling, fleeing a fast car but ignoring a crawling one, snapshot
  array reuse, bad tick input.
- `scripts/check-animals.mjs` (new): headless Chrome check for drawn count,
  movement, recorded activities and an observed flee.

**Verify:**

- `npm test` → 63 files, 595 tests passed (587 before, +8).
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (pre-existing
  Three chunk-size note only).
- `npm run sim:headless` → unchanged lived day for Alex.
- `APP_URL=http://localhost:5201 node scripts/check-animals.mjs` → PASS: 23
  animals drawn (12 birds, 4 ducks, 3 cats, 4 deer), all moved, activities
  `flee/graze/wander/idle` seen, 34 draw calls, 8398 tris, flee observed.

**Known issues:** animals do not avoid buildings or the pond edge — a wander
target can sit in grass inside a footprint, though habitats are placed clear of
buildings. Deer and cats walk through park furniture. Fleeing is a straight bolt
with no obstacle check, so a panicking deer can cross a road. Birds bob by a
sine of their x only, so a flock reads a little synchronised.

**Next:** Step 9.5 — weather.

## Step 9.5 — Weather

**Goal:** rain, fog and snow change the sky, the fog density, the particles and
the behaviour of the crowd.

**Done:**

- `sim/weather.ts` (new): `WeatherState { kind, intensity }`, `weatherAt(clock,
  seed)` and `weatherCrowdFactor(weather)`. The forecast is stateless — a pure
  function of a 3-game-hour block index, the season and one seed — so nothing
  extra needs saving and a resumed day replays the same sky. Season weights:
  clear most of the time, more rain in spring/autumn, snow only in winter.
- `sim/pedestrians.ts`: `pedestrianTargetCount(clock, weather?)` scales the
  hourly target by the weather factor; the pool sheds extras immediately when
  the target drops, so rain thins the street in a tick, not after a walk-out.
- `sim/crowd.ts`: `crowdCountAt(hub, clock, weather?)` and `crowdStates(..., weather?)`
  multiply the place count by the same factor, so the park and the shop queue
  empty in bad weather. Both new arguments are optional, so old callers and
  tests are unchanged.
- `sim/state.ts`: `SimState.weather` plus a trailing `weather` argument on
  `computeState`.
- `client/src/worker.ts`: `weather()` per tick (`weatherOverride` for checks),
  fed to pedestrians, the crowd and the state. New client message `{ weather }`
  pins clear/rain/fog/snow or `'auto'`.
- `client/src/weather-mesh.ts` (new): one `Points` mesh, 1200 seeded particles,
  a box that follows the camera, rain or snow style swapped once per change,
  draw range scaled by intensity. Hidden for clear/fog.
- `client/src/main.ts`: `WEATHER_MOOD` table tints the day/night sky toward a
  weather grey, closes the fog (40–140 m clear vs 8–45 m in fog) and dims the
  sun by intensity, so the light matches the sky.
- `tests/weather.test.ts` (new, 6 tests): deterministic forecast, stable within
  a block, seed changes it, snow only in winter, intensity in range, crowd and
  place counts thin in rain/snow, walking pool shrinks at once.
- `scripts/check-weather.mjs` (new): headless Chrome check that forces clear →
  snow → rain and compares sky hex, fog far, particle visibility, pedestrian
  count, place counts and screenshots.

**Verify:**

- `npm test` → 64 files, 601 tests passed (595 before, +6).
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (pre-existing
  Three chunk-size note only).
- `npm run sim:headless` → unchanged lived day for Alex.
- `APP_URL=http://localhost:5201 node scripts/check-weather.mjs` → PASS: sky
  `d2a997` → `cabebb` (snow), fog 140 m → 75 m, particles on, pedestrians 20 → 9,
  place counts 7 → 3, 38 draw calls, screenshots differ.

**Known issues:** weather is per 3-game-hour block, so it never changes within a
block and can change abruptly at the boundary (no gradual transition). Rain does
not wet the ground, snow does not accumulate, fog draws no volumetric layer.
Wind is a fixed sideways drift. Weather does not affect traffic speed or the
agent's own plans — only the crowd. Crowd bodies and walking pedestrians thin,
but NPCs, the dog and animals keep their routines.

**Next:** Step 9.6 — night life and details.

## Step 9.6 — Night life and details

**Goal:** streetlights, window lights at dusk, closed shops at night, a bar open
late — the town must look different at 22:00.

**Done:**

- `sim/night.ts` (new): `nightLevel(clock)` — a 0..1 ramp (dusk 19→21, full dark
  until 05, dawn 05→07) so lights fade rather than switch. `windowLit(buildingId,
  type, index, clock)` — deterministic per window; houses light ~55–90 % of
  windows by night, shops/clinic/school are dark when closed, the café stays lit
  as the late bar. `streetLights(map)` — lamps every 20 m along both sidewalks
  of every road, derived from `TownMap`, so a new road gets lights for free.
- `sim/crowd.ts`: the café became the town's bar — a 22:00 bell in `baseCount`
  for `cafe`, so it holds a crowd until about midnight.
- `client/src/night-mesh.ts` (new): two instanced meshes (window glow + lamp
  posts) and one lamp head mesh, all at most 3 draw calls. `update(hour,
  minute)` only rebuilds when the game minute changes, so the per-frame cost is a
  comparison. `litWindows` exposed for the check.
- `client/src/main.ts`: night mesh built from `world.district.buildings` (windows
  read from the district's own `WINDOW_COLOUR` boxes) and updated in the frame
  loop from the sim clock.
- `tests/night.test.ts` (new, 6 tests): the darkness ramp and its endpoints,
  day-dark/night-lit windows, a closed shop dark at 22:00 and lit at 19:30, the
  café lit at midnight, determinism, lamps off the driving lanes.
- `tests/crowd.test.ts`: one new test — café has a crowd at 22:00 and none at
  03:00.
- `scripts/check-night.mjs` (new): headless Chrome check that warps the clock to
  noon then 22:00 and compares sky, lit windows, café crowd and screenshots.

**Verify:**

- `npm test` → 65 files, 608 tests passed (601 before, +7).
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (pre-existing
  Three chunk-size note only).
- `npm run sim:headless` → unchanged lived day for Alex.
- `APP_URL=http://localhost:5201 node scripts/check-night.mjs` → PASS: sky
  `7698b1` (noon) → `593431` (22:04), lit windows 0 → 12, café crowd 7 at 22:04,
  37 draw calls, 7356 tris, screenshots differ.

**Known issues:** window glow is a flat additive box, not a real light, so it
does not spill onto the ground. Lamps have a lit head but cast no light pool.
Lights do not respond to weather (a foggy night is just dark). Only the district
buildings' windows glow; the home, office and shop draw glass with no night
variant. Closed shops still allow the crowd count to be non-zero only via other
places; the shop's own hub already goes to zero at night, unchanged.

**Next:** Phase 10 — full world, starting at step 10.1 (farmland).

## Step 10.1 — Farmland

**Goal:** the north of the map looks like working farms — fields that change
with the season, barns, tractors, livestock on a feeding schedule — and a farmer
sells at the market.

**Done:**

- `sim/farm.ts` (new, data only): four farmsteads across the north (`z −71..−47`,
  `x −84..−16`) — Hollis (wheat, cows), Meadowbrook (vegetables, sheep),
  Orchard (orchard, pigs), Sunrise (corn, chickens). Each has a grass slab, a
  farmhouse, a barn, a silo, a parked tractor, fences and a trough; a paddock
  per species holds its barn, trough and grazing disc. `cropStage(crop, season)`
  maps each crop to `bare / sprouting / growing / harvest` so the fields change
  look across the year. `FARM_SHOP` is a new location (`farm_shop`) with a
  produce stand and till that both offer `buy`. `FARM_PADDOCKS`,
  `FARM_SHOP_DOOR`, `FARM_SHOP_ID` exported for the rest of the game.
- `sim/map.ts`: `TownMap.tracks` — the dirt farm track from the town crossing at
  `(−5,−45)` west along `z −45` with north spurs to each farm gate and the shop.
  Track edges join the walk graph, so existing pathfinding reaches the farms.
- `sim/animals.ts`: four farm species (`cow, sheep, pig, chicken`) added to the
  animal state machine. They graze by day in their paddock, walk to the trough
  and `feed` at 07:00 and 16:00 for a 45-minute window, and head into the barn
  to sleep at night. `keepInPaddock` folds them back inside their disc, except
  when heading for the barn or trough.
- `sim/world.ts`: `world.farm` carries the farm boxes, fields, paddocks and the
  shop; its smart objects merge into the main registry. `sim/locations.ts` adds
  the farm-shop location. `sim/npcs.ts`: Maggie Hollis the farmer now works at
  the farm shop (`counter_farm_shop`) instead of the old park stall.
- `client/src/farm-mesh.ts` (new): draws each crop field as a slab re-coloured by
  season and the dirt track from `map.tracks`; ~2 draw calls for the lot.
  `client/src/main.ts` draws `world.farm.boxes` with the shared building mesh and
  re-colours the fields when the season changes. `client/src/animal-mesh.ts`
  gains the four farm species (colours, caps, sizes). `client/src/palette.ts`
  gains three crop-stage colours (still under 15 materials).
- `tests/farm.test.ts` (new, 6 tests): four farms with fields and paddocks, crop
  stages per season, a walkable path to the farm shop, the farmer's workplace
  and the produce stand, and livestock feeding at 07:00 then sleeping at night.
- `tests/animals.test.ts`, `tests/map.test.ts`, `tests/npcs.test.ts`: updated for
  14 livestock (37 animals total), the `farm_track` edge type and Maggie's new
  counter.
- `scripts/check-farm.mjs` (new): headless Chrome check that reads the farm data
  and the live animal counts, cycles the fields through all four seasons and
  screenshots the north.

**Verify:**

- `npm test` → 66 files, 614 tests passed (608 before, +6).
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (pre-existing
  Three chunk-size note only).
- `npm run sim:fast-forward` → Alex's day unchanged; a repeat run is identical.
- `APP_URL=http://localhost:5201 node scripts/check-farm.mjs` → PASS: 4 farms,
  4 fields, 14 livestock in SimState (2 cows, 4 sheep, 2 pigs, 6 chickens),
  winter fields all bare, autumn differs, 63 draw calls, 7212 tris.
- Screenshot (`shots/`, not committed): spring fields read as green crop and
  bare soil; paddocks show cows and sheep at the troughs; dirt track runs along
  the farm frontage.

**Known issues:** crops are flat coloured slabs — no stalks, rows or harvest
props. Tractor is static, not driven. Livestock walk in straight lines and fold
into their paddock disc rather than following fence lines. Feeding is a timed
pose at the trough, not a shown action. The farm shop sells through the same
`buy` action as the supermarket (no separate egg/veg stock). No farm work job for
Alex yet — the farmer grows and sells, he does not help.

## Step 10.2 — school

**What changed**

- `sim/school.ts` (new): the school day as data. `SCHOOL_BELL` (arrive 08:15,
  lessons 08:30, break 10:30 for 30 min, lunch 12:00 for 45 min, afternoon
  13:00, home 15:00, buses gone 15:15), `schoolPhaseAt(hour, weekday, minute)`
  returning `closed|arriving|lessons|break|lunch|afternoon|home`,
  `isOutdoorPhase()` (break and lunch only), and `createSchoolGrounds()` — a
  paved yard, a green pitch with centre line and two goals, a bench, a bin and a
  bus shelter, all `HouseBox` data drawn by the renderer.
- `createSchool(graph)` registers the `school_primary` location (weekday 08:00
  16:00) with `bench_school` (relax/social/rest) and `bus_stop_school`
  (wait/travel). The building shell itself already exists in `sim/district.ts`.
- `SchoolBus` in `sim/school.ts`: a deterministic timetable mover, not a lane
  drive. `away -> inbound -> dwelling (5 game min) -> outbound -> away` between
  a garage east of town and the stop at (66, -42), 7 m/s. Weekends never run.
- `sim/crowd.ts`: `CrowdHub` gained an optional `anchor(clock)`. The school hub
  anchors to the yard during break and lunch and to the door otherwise, so the
  crowd physically moves out with the bell instead of just changing count.
- `sim/npcs.ts`: `NPC_WORKPLACES` slimmed to the clinic (which has no location
  of its own); the school desk now lives only in Nadia's registry and the school
  location comes from `school.ts`, fixing the duplicate `school_primary` id.
- `sim/state.ts`: `SimState.school = { phase, bus }`.
- `client/src/worker.ts`: ticks the bus with game seconds and posts the phase.
- `client/src/school-bus-mesh.ts` (new): one yellow bus group (body, two window
  bands, four instanced wheels), smoothed toward the sim position each frame.
- `client/src/main.ts`: draws `world.school.boxes`, adds the bus, feeds it from
  each new state.
- `tests/school.test.ts` (new, 12 tests): bell order, weekends closed, outdoor
  phases only, yard packs at break and empties after home time, bodies move to
  the yard at break, bus calls both runs and never at the weekend, reset.
- `scripts/check-school.mjs` (new): drives the weekday at 20x and samples the
  live phase, bus and crowd; screenshots the campus at break.

**Verify:**

- `npm test` → 67 files, 626 tests passed (+12).
- `npx tsc --noEmit`, `npm run lint`, `npm run build` → clean (pre-existing
  Three chunk-size note only).
- `APP_URL=http://localhost:5201 node scripts/check-school.mjs` → PASS: every
  phase seen in order (closed>arriving>lessons>break>lunch>afternoon>home), the
  bus visible on both the morning and the home-time run, 61 draw calls.
- HUD during the run showed 20 people at Brightwater Primary School in the
  afternoon and 0 once it closed.
- Screenshot (`shots/school-102.jpg`, not committed): the paved yard, pitch,
  goals, bench and bus shelter beside the existing school shell.

**Known issues:** students and teachers are the existing Tier-3 `schoolchild`
pedestrians and the crowd hub, not new Tier-2 NPCs — nobody has a timetable of
their own, and the teacher does not walk the class through the day. The yard is
a paved slab with a flat pitch; no climbing frame, markings or planted edges.
The bus only ever drives the one straight run east; it does not join the lane
graph or pick up the children from their homes. Break and lunch are the only
times the children appear outdoors, so the yard is empty between bells.

## Step 10.3 — airport

**What changed**

- `sim/airport.ts` (new): Brightwater Regional Airport, south-east of town.
  - **Site data**: `createAirport(graph)` returns the terminal location plus
    ~90 `HouseBox`es — terminal building with a west door, a 88×12 runway with
    dashes and threshold bars, apron, control tower with a glazed cab, hangar,
    car park with bays, taxi rank and two parked taxis.
  - **Timetable**: `FLIGHTS` (07:30/08:05, 12:15/12:55, 17:40/18:20 daily, plus
    10:00/10:40 Sundays). `flightsOn(weekday)` filters it.
  - **Planes are pure**: `airportPlanesAt(hour, minute, weekday)` returns the
    aircraft on the ground with `phase: landing|parked|takeoff` and an x along
    the runway. No saved state, no RNG: a replayed day shows the same arrivals.
    The landing/take-off rolls are 3 game minutes each.
  - **Crowd input**: `airportBusyHour(hour, weekday)` is true for the hour
    before an arrival until the departure hour, so passengers gather for a
    flight and the terminal is quiet between them.
- `sim/map.ts`: the cross-street pavement is split at z = 49 and a new
  `sidewalk` run goes east to the terminal door at (40, 49), so the airport is
  reachable on foot from town with no teleport.
- `sim/world.ts` / `sim/locations.ts`: `WorldData.airport`, the airport registry
  merged into the flat one, `createTownLocations(graph, school, airport)`.
- `sim/crowd.ts`: new `'airport'` crowd place, a hub at the terminal door with
  radius 6, `AIRPORT_PASSENGERS = 14` while a flight is due and
  `AIRPORT_IDLE_PEOPLE = 3` otherwise, closed 22:00–06:00. `baseCount` now
  takes the weekday number so the Sunday-only flight is counted correctly.
- **`fly` is now a real action** (`sim/actions.ts`): added to `ACTION_KINDS`
  after `buy` (12 kinds), mapped to the `fly` offer. Objects: `checkin_airport`
  and `gate_airport` (both offer `fly`), `cafe_airport` (eat/drink/social) and
  `taxi_rank_airport` (wait/travel).
- `sim/outing.ts`: `flightBonus(clock, kind, fun)` — the "occasional trip" rule:
  Saturday only, 10:00–16:00 only, and not once fun is already ≥ 70.
- `sim/utility.ts`: `fly` joins the scored drives on the `fun` need, plus the
  flight bonus in `scoreDrive`.
- `sim/money.ts` / `sim/agent.ts`: a finished flight pays `TICKET_COST` (¤120)
  as a `ticket` ledger event.
- `sim/state.ts`: `SimState.planes` (last `computeState` argument).
- `client/src/plane-mesh.ts` (new): a pool of two aircraft groups (fuselage,
  nose, wing, tail, stripe), snapped on first sight then smoothed each frame.
- `client/src/worker.ts` / `main.ts`: posts `airportPlanesAt(...)` each tick,
  draws `world.airport.boxes` and feeds the planes.
- `client/src/life-log.ts`, `sim/memory-events.ts`: `fly` reads "takes a
  flight" and leaves a "Flew out of town" memory (importance 4).
- `tests/airport.test.ts` (new, 15 tests): location and door snapped to the
  walk graph, boxes present, opening hours, smart objects and offers, flight
  days, no plane when nothing is due, land→park→take-off order along the
  runway, busy/quiet terminal hours, crowd sizes, and the Saturday-only trip.
- `scripts/check-airport.mjs` (new): fast-forwards at 20x to just before the
  07:30 arrival, drops to 1x and reads the plane once a game minute (landing →
  parked), shoots the airfield at midday, then does the same for the 18:20
  take-off; finally walks Alex to the terminal door and measures the gap.
- Existing tests updated: `ACTION_KINDS` now includes `fly`; two tests that used
  `fly` as a *fake* kind now use `teleport`; the crowd hub list includes the
  airport; `player-car.test.ts`'s walking fallback needed a 30 s timeout (it was
  already over the 5 s default before this step).

**Verify:**

- `npx tsc --noEmit` → clean.
- `npx vitest run` → **68 files, 641 tests passed** (+15).
- `npm run lint` → No issues found.
- `npm run build` → clean (pre-existing Three chunk-size note only).
- `npm run sim:fast-forward` → `day 1: actions 16 [...] cash 615 debt 900`,
  `seed 1: same first 1 day(s) on a repeat run: yes`.
- `APP_URL=http://localhost:5201 node scripts/check-airport.mjs` → PASS twice:
  `morning: landing>parked` (landing@30 → landing@43 → parked@50) and
  `evening: parked>takeoff` (takeoff@50 → @73 → @95), then
  `PASS: Alex reached the terminal, 0.3 m from the door`.
- HUD at 12:22 showed "11 at Brightwater Regional Airport" while the midday
  flight was at the stand, with the other places unchanged.
- Screenshot (`shots/airport-103.jpg`, not committed): terminal, runway with
  markings, tower and a parked aircraft in full daylight.

**Known issues:** the aircraft is a single low-poly shape that pops into
existence at the western threshold and vanishes past the eastern one — no
approach path, no sound, no gear or flaps. There is no lane or taxiway drive:
`airportPlanesAt` slides the plane along one straight runway axis, so two
aircraft on the ground at once would overlap. Passengers and staff are the
airport crowd hub and the existing Tier-3 pedestrians, not new Tier-2 NPCs, so
nobody checks a bag or walks to a stand. A `fly` trip is a 60-game-minute wait at
the gate and a ticket charge; Alex leaves town without arriving anywhere else,
and there is no return flight.

**Next:** Step 10.4 — town services.

## Camera (not a step) — overview mode

- Replaced the top-down view with an overview camera (M, or the Map button):
  orbit around a ground point, scroll zooms toward the cursor with damping,
  left-drag pans, right/Alt-drag orbits and tilts (clamped 0.3–1.45 rad), Q/E
  rotate, WASD/arrows pan at a speed scaled by altitude, Home resets to the
  full map, F glides to Alex without leaving the map, double-click glides in.
  Mode changes ease over 0.8 s; the follow orbit and the map pose are both
  remembered. Fog, camera far plane and the ground plane now scale so the whole
  map is readable from above. All in `client/src/camera.ts` + `main.ts`.
- Verified headless: 105 calls / 37 fps at full map, 48 calls / 32 fps at
  street level, zoom-to-cursor drift 0.00 m, round trip back to follow behind
  Alex.

## Step 10.4 — town services

**What changed**

- `sim/services.ts` (new): the town services, as sim data only.
  - **Nine services**: clinic (healing), bank, gym, café, library, cinema, post
    office, police and fire station. Each is a `Location` with opening hours,
    door and smart objects; the seven new ones also get a shell (`HouseBox`es:
    floor, walls with a door gap, roof, sign band, two street-facing windows)
    and a `DistrictBuilding` entry so night windows light them.
  - **Where**: a spur east from the end of the main street (80,5 → 80,10 →
    x 85..112 at z 10). Bank 81–89, police 90–98, fire 99–107 and library
    108–116 north of the spur; post office 81–89, gym 90–98 and cinema 99–116
    south of it. The café and clinic reuse their existing district shells.
  - **Objects**: `counter_bank` and `counter_post` (`pay_bills`), `desk_police`
    and `desk_fire` (`wait`, `social`), `table_library` (`study`), `bench_gym`
    (`exercise`), `seat_cinema` (`relax`), `table_cafe` (`eat`, `drink`,
    `social`) and `desk_clinic_heal` (`heal`).
  - **The week**: `SERVICE_TRIPS` gives one errand a day — bank Monday, clinic
    Tuesday, gym Wednesday, library Thursday, post office Friday, cinema
    Saturday, café Sunday — each with its own hour window. `serviceTripBonus`
    adds a score bonus only inside that window, so a week of ordinary living
    uses six different services by construction, not by luck.
- `sim/actions.ts`: `heal`, `exercise`, `study` and `pay_bills` join
  `ACTION_KINDS` (now 16) and each maps to the offer of the same name.
- `sim/utility.ts`: drives for `heal` (health), `exercise` (health), `study`
  (fun); `pay_bills` is scheduled instead of need-driven, because a debt cannot
  be repaid every ten minutes and a money drive made an endless loop. New
  `UtilityContext.billsDue`.
- `sim/agent.ts`: `billsPaidDay` tracks the day's bill trip; finishing one calls
  `payDebt`, which pays down as much debt as the cash covers, never negative.
- `sim/money.ts`: `payDebt()` and the `bills` ledger kind.
- `sim/map.ts`: the services spur, with a vertex at each door so the walk snaps
  to a door and not a far corner.
- `sim/world.ts`, `sim/locations.ts`: the services registry, boxes, buildings
  and locations are merged in; `createTownLocations` takes the services list.
- `sim/npcs.ts`: no longer builds its own private `clinic_town` location (the
  public one exists now, and adding both was a duplicate id); only the NPC-only
  `desk_clinic` object is still added, and the unused `cafeLocation` helper is
  gone.
- `client/src/main.ts`: the service shells are drawn as a building mesh and
  passed to `createNightMesh` so their windows light after dark. `life-log.ts`
  and `memory-events.ts` describe the four new action kinds.
- `tests/services.test.ts` (new, 11 tests): locations, objects, offers, hours,
  walkability from the home door to every service door, one shell per building,
  the weekly errand table, the window gating, `payDebt`, and a 7-day headless
  run asserting **6 distinct services used** (the step asks for 5).

**Verify**

- `npx tsc --noEmit` → clean.
- `npx vitest run` → **69 files, 652 tests passed** (+11).
- `APP_URL=http://localhost:5201 node scripts/check-services.mjs` →
  `PASS: Alex walked to every service door` (2.0–6.7 m from each of the nine),
  16 service meshes in the scene; screenshot `shots/services-104.jpg`
  (not committed) shows the seven new shells and their windows.
- `npm run lint` → No issues found.
- `npm run build` → clean (pre-existing Three chunk-size note only).
- `npm run sim:fast-forward` → `day 1: actions 17 [...] cash 0 debt 285`,
  `seed 1: same first 1 day(s) on a repeat run: yes`.
- Week trace (headless, Monday 06:00 start): Monday bank 19:10, Tuesday clinic
  18:00, Wednesday gym 20:16, Thursday library 20:40, Saturday cinema 20:06,
  Sunday café 10:23. Friday is the only day with no service errand (the
  character stayed home), which is why the count is 6 rather than 7.

**Known issues:** the errand windows are time-of-day and weekday only, so the
week's shape is fixed; a Friday post-office trip is not guaranteed. `heal` and
`exercise` never run outside their own windows because health is full most of
the time, so the doctor is a routine visit, not a response to illness. The
police and fire stations have a desk to wait at and nothing else — no call-outs,
no staffed hours, no Tier-2 staff. Paying bills at the bank and at the post
office does the same thing.

**Next:** Step 10.6.

---

## Step 10.5 — Hills, trail, river, bridge and wild animals

**Goal (instruction.md):** add the hills, trees (instanced), hiking trail, river,
bridge and wild animals. **Done when:** the character can go hiking at the
weekend.

**Changed**

- `sim/outdoors.ts` (new): five low-poly hills north-east of town, a seeded
  forest of 41 trees on a jittered grid (keeping off the trail, the water, the
  trailhead and the hill crowns), the river and its footbridge, the signpost and
  lookout bench boxes, and the `hills_trail` location whose entrance is snapped
  to the trail's first graph node. Two smart objects offer the new `hike` offer
  (`trailhead_hills`, `lookout_hills`).
- `sim/map.ts`: a 9-point `park_path` polyline from the top of the cross street
  (5, -60) through the woods to the lookout node (78, -60). That type already
  existed in `EdgeType` but had no users.
- `sim/actions.ts`, `sim/smart-objects.ts`: new `hike` action kind and `hike`
  offer.
- `sim/outing.ts`, `sim/utility.ts`: `hikeBonus` (Sunday 11:00–17:00, fun < 75,
  +2.2) wired into `scoreDrive`; a `hike` row in `DRIVES` driven by fun.
- `sim/animals.ts`: two new species (5 rabbits, 2 foxes) and the deer habitat
  moved from the east field into the woods, with speed, flee, spook and
  activity tables for each.
- `sim/world.ts`, `sim/locations.ts`: the outdoors data is built once and merged.
- `client/src/outdoors-mesh.ts` (new): cones for the hills, two InstancedMeshes
  for the whole forest (trunks + canopies), a water slab; the signpost and
  bridge deck ride in the existing building mesh.
- `client/src/town.ts`: `park_path` edges are drawn as a 2 m dirt trail from the
  same graph data the walker follows.
- `client/src/animal-mesh.ts`, `main.ts`, `life-log.ts`, `sim/memory-events.ts`:
  the new species' bodies, the `hike` label, log line and memory.
- `sim/signals.ts` (bug fix): `crossingIsOpen` assumed the walk axis opposite a
  road was main-or-side, so the `j_cross_side` crossing (cross street × side
  street) could never open. Every walk from town up the cross street deadlocked
  there. The walk axis now comes from the junction's own axis order.
- `tests/hike.test.ts` (new, 9 tests) plus updates to `map`, `animals` and
  `actions` tests for the new edge type, species counts and action kind.

**Verify**

- `npx tsc --noEmit` → clean.
- `npx vitest run` → **70 files, 663 tests passed** (+11).
- `npm run lint` → No issues found. `npm run build` → clean.
- `APP_URL=http://localhost:5201 node scripts/check-hike.mjs` →
  `PASS: trail walked, 41 trees, 5 hills, 11 woods animals`; Alex walked from
  home to the lookout and ended 4.4 m from the bench. Screenshot
  `shots/hills-105.jpg` shows the hills, forest, river and footbridge.
- Headless Sunday trace: `09:03` leaves home, `15:43` reaches the trailhead,
  `15:50 hike trailhead_hills`, `17:23` starts back. A Monday run has no hike.

**Known issues:** the hills are visual cones with no walkable slope, so the trail
is drawn flat on the ground exactly as the pedestrian graph expects (Phase 14's
14's terrain pass can lift it without touching the sim). Trees have no
collision — nobody routes through the woods, only along the trail. The lookout
reuses a bench rather than a viewpoint prop. Animals still ignore the river's
edge, so a fleeing duck-less rabbit can cross the water.

**Next:** Step 10.6.

---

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


---

## Step 10.7 — Seasons and calendar events

**Goal (instruction.md):** add seasons (colours, crops, snow), the Saturday
market, school holidays and a winter festival. **Done when:** a full year runs
headless without errors.

**Changed**

- `sim/calendar.ts` (new): the year as pure functions of the game day —
  `SCHOOL_HOLIDAYS` (a spring half-term, four summer weeks, the last week of the
  year), `isSchoolHoliday`, `MARKET_HOURS` (Sat 08:00–14:00), `isMarketOpen`,
  `FESTIVAL_DAY` (357) + `FESTIVAL_HOUR` (17:00) + `festivalAt`, and
  `SEASON_LOOK` (ground and forest-canopy colour per season, all existing
  palette entries).
- `sim/market.ts` (new): the Saturday market square in the park's north strip.
  Two `buy` stalls (`stall_greengrocer`, `stall_bakery`) with trestle and canopy
  boxes, and a `market_square` location open **Saturday only** (08:00–14:00).
- `sim/school.ts`: `schoolPhaseAt` and `SchoolBus.tick` take an optional
  `dayOfYear`; a holiday closes the school like a weekend. Optional, so every
  old caller and test is unchanged.
- `sim/crowd.ts`: school crowd and its break-time yard anchor read `dayOfYear`,
  so holidays empty the school. The worker now passes it.
- `sim/utility.ts`: `UtilityContext.locationOpen` — when given, an object in a
  closed place is never scored, so a Saturday stall is not walked to on a
  Tuesday. The agent supplies it from the location registry (unknown places
  count as open). `marketErrand` (Sat, market open, pantry ≤ 4) adds the market
  trip to the `buy` scoring window; `marketBonus`/`festivalBonus` in
  `sim/outing.ts` make the stall and the festival evening worth the walk.
- `sim/world.ts`, `sim/locations.ts`: the market is built once and merged, its
  location added to the town registry.
- `client/src/outdoors-mesh.ts`: `setSeason` re-tints a private copy of the
  canopy material (never the shared palette entry).
- `client/src/festival-mesh.ts` (new): one instanced, unlit bulb string across
  the park, visible only on the festival evening — one draw call, no real light.
- `client/src/main.ts`: the ground plane follows `SEASON_LOOK`; the season change
  also re-tints the woods; the festival mesh updates from day-of-year + hour.
  The market boxes render through the shared building mesh (`__market` handle).
- `client/src/worker.ts`: a debug `{ clockSeconds }` jump so a check can show a
  Saturday or the festival on demand; the school phase/bus now get `dayOfYear`.
- `tests/calendar.test.ts` (new), `tests/market.test.ts` (new, 4),
  `tests/long-year.test.ts` (new, 4 — runs all 365 days twice, proves
  reproducibility, market visits, the festival and the holidays).
- `scripts/check-calendar.mjs` (new): live-app check + screenshots.

**Verify**

- `npx tsc --noEmit` → clean. `npm run lint` → No issues found.
- `npm run build` → clean (same >500 kB Three note).
- `npx vitest run` → **74 files, 686 tests passed** (+14).
- `npm run sim:headless` → a lived day, unchanged shape.
- `APP_URL=http://localhost:5201 node scripts/check-calendar.mjs` →
  `PASS: market 2 stalls drawn on Saturday, festival lit on day 357, winter
ground tint`. Screenshots `shots/calendar-market-107.jpg` (stalls in the park on
  a Saturday) and `shots/calendar-festival-107.jpg` (lit park at dusk, day 357).
- `node sim/fast-forward.ts --days 365` → same 365-day digest on a repeat run in
  under 5 s. Regression browser checks still pass (`check-hike`, `check-school`).

**Known issues:** the market is two stalls in the park rather than a dedicated
square; the festival is lights only (no crowd behaviour change, no gift giving).
Winter's ground tint is applied by the season, but snow cover still comes from
the weather (step 9.5 / 14.24), so a dry winter day is grey-green, not white.
The festival day is fixed (day 357); it is not keyed to the seed, so every life
has it on the same day. Schools close for holidays but the NPC teacher still
walks to the desk (Nadia's own schedule is not holiday-aware).

**Next:** Phase 10 complete. Phase 11 (interiors and polish) is next when the
owner says so.

---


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

## Step 13.3 — Build and package

**Goal:** `npm run build && npm start` runs the whole app.

**Changed**

- `server/api-router.ts` (new) — every `/api/*` path in one place: memories,
  relationships, saves, cost-log and the LLM proxy. The dev server and the
  production server both call `handleApiRequest`; the thin Vercel wrappers in
  `/api/*.ts` still call the same handlers. There is no second copy of the API.
- `server/dev-server.ts` — now a thin wrapper around the router (same port
  :8787, same behaviour). The duplicated routing/body-reading code is gone.
- `server/start.ts` (new) — the production server. Serves `dist/` and `/api/*`
  on `PORT` (default 8787), reads `.env` with `--env-file-if-exists`, picks the
  store from env exactly like the dev server. No Vite, no dev dependencies.
- `server/static.ts` (new) — static files from `dist/`, `index.html` fallback
  for unknown paths, long cache on hashed `assets/`, path-traversal guard.
- `package.json` — `"start": "node --env-file-if-exists=.env server/start.ts"`.
- `tests/start-server.test.ts` (new) — wires router + static handler exactly as
  `start.ts` does: index and hashed asset served, SPA fallback, `/api` without
  the password is 401, unknown `/api` path is 404, traversal cannot read a file
  outside `dist/`.
- `README.md` — new "Production build (one process)" block and the `npm start`
  row; test count updated (85 files / 790 tests).

**Run it**

```bash
npm run build
npm start          # http://localhost:8787 — app + API
PORT=3000 npm start
```

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **85 files, 790 tests passed** (was 84/786).
- `npm run build` clean (same >500 kB Three note).
- `npm start` on port 8799: `/` → 200 HTML, hashed asset → 200 with immutable
  cache, `/api/memories` without the password → 401 `unauthorized`,
  `/api/cost-log` without the password → 401, traversal URL → index.html (200),
  never `package.json`. Server stopped afterwards.

**Known issues:** the Vercel serverless functions (Step 13.4) still use the
`/api/*.ts` wrappers, not `start.ts` — serverless has no long-running process.
That is by design; the shared code is the handlers and the router.

**Next:** Step 13.4 — prepare for Vercel.


## Step 13.4 — Prepare for Vercel

**Goal:** the owner can import the repo in Vercel from GitHub and deploy without
code changes, and nothing secret can reach the browser.

**Changed**

- `server/vercel.ts` (new) — the one adapter every `/api/*` wrapper uses:
  platform `Request` → the plain request shape the handlers already take,
  handler result → `Response`, plus the per-instance store (built once, migrated
  lazily). A store that cannot open becomes an **offline store** that throws
  `StoreUnavailableError`, so a missing database degrades to `storeOffline`
  instead of crashing the function.
- `api/llm.ts`, `api/memories.ts`, `api/relationships.ts`, `api/saves.ts`,
  `api/cost-log.ts` — rewritten as thin wrappers over that adapter (the ~150
  lines of duplicated header/body/store code in the five files are gone). They
  still call the exact same handlers the local dev and production servers do.
- `scripts/db-migrate.mjs` (new) — `npm run db:migrate`: runs the app's own
  `storeFromEnv` + `MIGRATIONS`, so it migrates Turso when `TURSO_*` is set in
  the shell or `.env`, else the local SQLite file. Prints the target only.
- `scripts/scan-secrets.mjs` (new) — `npm run scan:secrets`: scans `dist/` (or a
  given folder) for the real value of any secret set on the machine, for any
  secret's variable name (`LLM_API_KEY`, `TURSO_AUTH_TOKEN`,
  `APP_ACCESS_PASSWORD`, `SMTP_PASS`, and their `VITE_` forms), and for
  secret-like token prefixes (`sk-…`, JWT-shaped). Fails the build on a hit and
  never prints a value. **`npm run build` now runs it** after `vite build`.
- `scripts/smoke.mjs` (new) — `npm run smoke -- <url>`: wrong password → 401,
  right password → an LLM reply, a memory written and read back, a save written
  and loaded. Uses a throwaway `smoke-<timestamp>` life id, needs
  `APP_ACCESS_PASSWORD`, prints neither the password nor the key.
- `package.json` — `db:migrate`, `scan:secrets`, `smoke` scripts; `build` runs
  the secret scan.
- `tsconfig.json` — `api/` is now type-checked by the build (it was not before).
- `.gitignore` — `.vercel/` added (`.env*`, `assets/raw` were already ignored;
  `assets/models/` is not ignored).
- `tests/vercel-api.test.ts` (new, 7 tests) — the adapter's request/response
  mapping, the first-forwarded-address helper, the offline-store fallback, and
  the real `/api/memories` and `/api/saves` wrappers answering against a temp
  SQLite store exactly like the local server.
- `README.md` — new **Deploy to Vercel** section: push/merge steps, the exact
  dashboard settings (Framework preset Vite, Build `npm run build`, Output
  Directory `dist`, Node 24.x, Production Branch `main`), the full env-var table
  with Production vs Preview and the separate-Preview-Turso recommendation, the
  function-timeout note, the Turso + `db:migrate` setup, preview protection, and
  the smoke test. Three new rows in the Scripts table.
- `DECISIONS.md` — Step 13.4 entry.

**No `vercel.json`:** not needed. The Vite root and `build.outDir` are already
set, and the root `/api/*.ts` files are detected as functions automatically.

**Run it (owner)**

```bash
git switch dev && git push origin dev      # push dev, open a PR / merge to main
# in Vercel: Add New → Project → import the repo
#   Framework Preset: Vite | Build: npm run build | Output: dist | Node 24.x
#   Production Branch: main | set the env vars (see README), Turso DB + npm run db:migrate
npm run smoke -- https://your-app.vercel.app
```

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **86 files, 797 tests passed** (was 85/790; +7 in
  `tests/vercel-api.test.ts`).
- `npm run build` clean (same >500 kB Three note) and ends with
  `scan:secrets: OK — no secret or secret name in dist/`.
- `npm run scan:secrets` was checked both ways on a scratch folder: a planted
  `sk-…` value **fails** the scan (exit 1, names the file, not the value); a
  clean file passes (exit 0).
- `db:migrate` ran twice against a temp SQLite file: both said
  `migrations applied on local SQLite`, exit 0 (idempotent).
- End-to-end against the **production server** (`server/start.ts` on :8798 with
  `.env`): `npm run smoke -- http://localhost:8798` → all four checks pass
  (401 on a wrong password, a real LLM reply, memory round trip, save round
  trip). Server stopped afterwards. This ran the real provider once.
- No `assets/raw` reference anywhere in `client/`, `sim/`, `server/`; the build
  loads nothing from it.

**Known issues:** the smoke test needs the real LLM to answer, so a provider
outage fails check 2 even when the deployment is fine. `LLM_TIMEOUT_MS` in
`.env.example` is `60000`, which sits exactly at the Vercel Hobby 60 s function
limit — the README tells the owner to lower it for Hobby. The deployed smoke run
is the owner's step; it was verified here against the same handlers via the
production server, but not against a real Vercel URL.

**Next:** Step 13.5 — core build report.

## Step 13.5 — Core build report

**Goal:** the owner receives a summary of what exists, the known issues and the
ideas for next versions; the commit is tagged `core-complete`.

**Changed**

- No code changed. This step is the report and the tag only.
- `scripts/notify.mjs` sent two messages: the short step summary and the full
  core build report (what exists, known issues, ideas for next versions, and the
  statement that `upgrades.md` — F.1-F.15, Phase 14, Phase 15 — has NOT been
  started). SMTP was configured, so both were emailed.

**Report contents (verified against the repo, not remembered)**

- Core build complete: Phases 0-13, Steps 0.1-13.5.
- What exists: deterministic headless sim (`sim/`), Three.js client
  (`client/src/`), LLM mind with utility-AI fallback (`mind/`), server with the
  LLM proxy and the SQLite/Turso `Store` (`server/`), thin Vercel wrappers
  (`api/`).
- Known issues: real-hardware fps unverified; 20x fast-forward tick ~3.8 ms
  (over the 5 ms budget, traffic integration); action log window 1000 records
  (~50 game days); `assets/models/` empty (procedural visuals; asset pipeline is
  a Phase 14 item); the two long checks are not in `npm test`; the deployed
  smoke run is the owner's step.
- Ideas for next versions: CI workflow, pre-commit hook, plan in the HUD,
  character profile to `sim/data/character.json`, chores as smart-object
  actions, people polish, a traffic model without fixed slices, plus whatever
  `upgrades.md` specifies.

**Verify**

- `npx tsc --noEmit` clean. `npm run lint` → No issues found.
  `npm test` → **86 files, 797 tests passed**.
- `npm run build` clean (same >500 kB Three note) and ends with
  `scan:secrets: OK — no secret or secret name in dist/`.
- `node scripts/notify.mjs` → `sent:` for both messages.
- Tag `core-complete` on this commit.

**Known issues:** none new. The list above is the state of the build.

**Next:** none in `instruction.md`. The follow-up work — bug fixes F.1-F.15,
Phase 14 (the big city and visual upgrade) and Phase 15 (the desktop release) —
lives in `upgrades.md` and is not started. Do not open `upgrades.md` until the
owner says so.


## Fix — single-statement migrations for Turso

**Goal:** `npm run db:migrate` against Turso failed with "Turso: SQL string
contains more than one statement" because the migration runner sent each
migration's multi-statement SQL through Hrana `execute`, which accepts one
statement only. The local node:sqlite driver accepts the same string, so no test
caught it.

**Changed**

- `server/store.ts` — `MIGRATIONS` is now an array of arrays of single
  statements (no semicolon splitter needed), and `MIGRATION_TABLE` is exported
  so both stores share the ledger DDL.
- `server/turso-store.ts` — the private `pipeline` now sends raw Hrana
  requests; `execute` sends one statement per request (reads, upserts);
  `transaction` wraps batched writes and migrations in Hrana `batch` steps:
  BEGIN, the statements, COMMIT gated on every step succeeding, ROLLBACK gated
  on any error. The ledger INSERT rides in the same batch, so a failed
  migration leaves neither schema nor ledger behind. Verified against the
  Hrana 3 spec: "Issuing multiple statements separated by a semicolon is not
  supported" for `execute`; `batch` is the documented atomic path.
- `server/sqlite-store.ts` — runs the same per-statement arrays inside one
  BEGIN/COMMIT per migration; ledger DDL imported from `store.ts`.
- `scripts/db-migrate.mjs` — new `--dry-run` flag prints the target (URL host
  only, never the token; or the SQLite file) and the statement count per
  migration, and touches nothing.
- `tests/turso-migrate.test.ts` (new) — a fake Turso HTTP server fails the test
  if any `execute`/batch step SQL contains a second statement; also asserts the
  BEGIN/COMMIT/ROLLBACK shape, the ledger write per migration, the
  already-applied skip, and the failure path. The SQLite contract tests are
  unchanged and still pass.

**Store scan:** the only PRAGMAs are in the SQLite constructor (Turso has none
and needs none). Every other Turso statement was already a single statement;
batched inserts/upserts now go through one transaction. No local-file-only
behaviour left in the Turso path.

**Verify**

- `npm test` → **87 files, 801 tests passed**. `npm run lint` → No issues found.
- `npx tsc --noEmit` clean. `npm run build` clean (same >500 kB Three note),
  ends with `scan:secrets: OK`.
- `node scripts/db-migrate.mjs --dry-run` → local SQLite target, 5 migrations,
  2/1/3/1/2 statements; with fake Turso env vars it prints only the host.
- The real Turso migration was NOT run here (no credentials, and they must not
  be requested): the owner runs `npm run db:migrate`.

**Known issues:** none new.

**Next:** none — this was a bug fix, not a numbered step.

## Step F.1 — Scenario harness and bug-repro tests (UPGRADES.md)

**What changed**

- New `tests/helpers/scenario.ts`: a headless scenario builder that ticks the
  world exactly like the sim worker — clock, `CharacterAgent`, NPCs,
  pedestrians, dog, traffic, animals — with `startMinutes`, `startDayOfYear`,
  `speed`, seeded ambient life, body placement, a queued goal and a weather pin.
  It records a track per agent and returns a per-tick snapshot. `ambient: false`
  skips pedestrians/dog/traffic/animals for money and graph tests.
- Assertion helpers: `assertNoOverlap`, `assertNotInside` (against world
  footprints and wall boxes), `assertContinuous` (speed limit + no teleport),
  `assertTextClean` (no coordinates, node ids, snake_case ids, undefined/null).
- New `tests/bugs.test.ts`: one repro test per bug B1–B15, each marked
  `it.fails`, plus one harness self-test. All 16 repro tests currently fail as
  expected; the self-test passes.
- New `BUGS.md`: the bug table with status and test name, plus the measured
  evidence each repro found on the shipped build.

**How to run**

- `npx vitest run tests/bugs.test.ts` — 1 passed, 16 expected fail.
- `npm test` — the whole suite stays green.

**Measured on the shipped build (evidence for later steps)**

- B1 closest car–pedestrian centre: 0.04 m. B13 pedestrian–pedestrian: 0.00 m.
- B2 Alex's centre inside a wall 25 times in one day.
- B8 player car passes 0.13 m from traffic; heading snaps instead of curving.
- B9 dog >30 m from Alex 42 % of a 7-day run (target 70 %), 930 ticks near the
  office door.
- B12 every debt payment empties cash to ¤0.
- B3 lamp meshes hidden at noon. B7 8 distinct openers, max 4 lines.
- B11 park, school and market have no roofs. B14 no ceilings in home/office.

**Known issues / notes**

- The school, airport and farmsteads publish no `footprint` in sim data, so the
  footprint check cannot cover them until Phase 14 data. Recorded in `BUGS.md`.
- The 7-day B9 run is the slowest test (~11 s); B12 runs 90 days with ambient
  off (~2 s).

**Next:** F.2 — solid world (colliders, wall/door pathfinding, `C` overlay).

---
