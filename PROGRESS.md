# PROGRESS.md — LifeSim build log

One entry per completed step from `instruction.md`. Each entry: step number,
what changed, how to run/verify it, known issues.

---

Older entries: docs/progress-archive.md (do not read unless asked)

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

## Step F.2 — Solid world: buildings, walls and furniture block movement

**Goal:** build colliders from sim data only and make movement, pathfinding and
the brain obey them, so no body centre ever ends a tick inside a wall.

**What changed**

- New `sim/colliders.ts` (headless, no Three.js/DOM): walls from the `wall` boxes
  of every shell plus interior partitions, carved at each `door` slab to a 1.0 m
  gap; furniture and smart objects as 0.5 m circles; doorways found from
  interior partition gaps (0.6–1.4 m); building footprints with their door, used
  for routing only (a footprint is not solid — a body indoors is the point of a
  house). Also `isBlocked`, `slideMove` (substep + axis-separated sliding),
  `lineClear`, `approachPoint` (rotates the standing spot to a clear side),
  `gridPath` (bounded 0.25 m A* for the last indoor leg), `waypointsFor`,
  `findCrossingEdges` and a bounded `notes` log. `PERSON_RADIUS` 0.3 m,
  `CAR_BODY` 4.2 × 1.8 m.
- `sim/walker.ts`: walks take an optional `CollisionWorld`; every step is split
  into ≤0.35 m substeps and resolved by `slideMove`, so a solid is never
  tunnelled. Node arrival uses a 1e-6 tolerance (float drift in the substep loop
  had jammed every walk). `walkTo` leaves a building by its own door before
  joining the graph, and `walkDirect` builds a leg-by-leg route through the
  doors (local grid fallback per leg). A body stuck 3 ticks sets `blocked`.
  Waiting at a red crossing is not counted as blocked.
- `sim/actions.ts`, `sim/agent.ts`, `sim/drive.ts`, `sim/save.ts`,
  `sim/pedestrians.ts`, `sim/npcs.ts`, `client/src/worker.ts`: pass `solids`
  through. The agent drops a `blocked` walk, logs `blocked: <target> from x,z`,
  and `sim/utility.ts` never scores that target again, so it picks a reachable
  action instead.
- `sim/world.ts`: builds the collision world from every building's boxes plus
  the registry positions; validates every pedestrian edge at load and removes
  any that crosses a solid. The farm shell and the farm shop's footprint are now
  included (the shop published only a door, so a body inside it could not route
  out).
- New `client/src/colliders.ts`: `C` toggles a debug overlay drawing wall
  outlines, furniture rings and doorway markers. Added to `main.ts` and the `H`
  help list.
- New `tests/solids.test.ts` (15 tests): collider construction, door carving,
  determinism, sliding, a full day with zero wall overlaps and ≥0.25 m
  clearance, partition routing, graph validation (zero crossings, and a wall put
  across the map is reported), and a boxed-in target that is dropped with a
  reason and replaced by another action.
- `tests/bugs.test.ts`: B2 flipped from `it.fails` to a normal test. The repro
  was tightened to measure the real bug: walls are now the solid world's own
  walls (full-height, carved at doors — thin 0.6 m awning boxes and fences were
  never passable obstacles), and footprints are checked at the boundary
  (entering away from the door) instead of counting every indoor tick.

**How to run**

- `npx vitest run tests/solids.test.ts` — 15 passed.
- `npx vitest run tests/bugs.test.ts` — 3 passed, 14 expected fail.
- `npm test` — 819 passed, 14 expected fail.
- `npm run lint`, `npm run build` — clean.

**Measured (7-day seeded headless run, speed 1, 60 480 ticks)**

- Body centres inside a wall: **0**. Inside a furniture collider: **0**.
- Minimum wall clearance: **0.300 m** (target 0.25 m). Minimum furniture
  clearance 0.350 m.
- Graph validation: **0** edges crossing a solid.
- One `blocked:` note in the whole week (`shower_home` at 15:06 on day 7 — the
  approach walk was dropped and `bed_home` was picked instead, which is rule 4
  working, not a defect).
- Sim tick: p50 **0.010 ms**, p99 **0.030 ms** (budget 5 ms average).
- Draw calls: +3 in the overlay only, and the overlay is hidden by default, so
  the normal frame is unchanged (budget +5).

**Known issues / notes**

- The school, airport and farm shop publish a door but no footprint in their own
  data; `sim/world.ts` supplies their bounds from the modules' own shell
  constants. Phase 14 data should publish footprints and this shim can go.
- Indoor routing is door → doorway → a bounded grid search for the last leg.
  It is deterministic and cheap, but it is not a full indoor navigation graph;
  Phase 14 interiors will want one.
- B2's "people pass through each other" half is F.3, not this step.

**Next:** F.3 — people and vehicles do not pass through each other.
