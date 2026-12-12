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
