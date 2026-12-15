# PROGRESS.md — LifeSim build log

One entry per completed step from `instruction.md`. Each entry: step number,
what changed, how to run/verify it, known issues.

---

Older entries: docs/progress-archive.md (do not read unless asked)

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

## Step F.3 — People and vehicles do not pass through each other

**Goal:** bodies keep personal space, never overlap, walk around each other and
Alex, and cars yield to pedestrians instead of driving through them.

**What changed**

- New `sim/spacing.ts` (headless, no Three.js/DOM): `resolveSpacing` runs a soft
  right-hand sidestep pass (a walker steps right when someone is ahead of it, so
  head-on meetings pass instead of grinding) and then hard passes that split any
  remaining overlap along the line of centres, inside a 4 m spatial hash.
  Fixed bodies (Alex standing, someone using an object, a parked car) never
  move, so a walker goes around them. `escapeCars` frees a point pinched between
  two cars with the nearest small clear sideways move (the two straight pushes
  would cancel). Constants: `PERSON_SPACE` 0.6 m, `PERSON_SPACE_FLOOR` 0.45 m,
  `CONVERSATION_SPACE` 0.8 m, `CAR_SPACE_RADIUS` 1.25 m (so a 0.3 m person keeps
  ~1.55 m from a car centre).
- `sim/walker.ts`: `heading` and `nextSegment` getters; `nudge(dx, dz)` moves the
  body sideways through `slideMove`, so avoiding a person never pushes a body
  into a wall and never touches the route.
- `sim/pedestrians.ts`: `PedestrianCrowd` now takes the crossing gate; `tick`
  accepts a `FocusBody` (Alex) and the live cars. A walker waits at a kerb while
  a car is on its zebra; a blocked walker waits 5 s, then repaths (a second
  repath is logged as a warning); after cars move, `separate(focus, cars)`
  resolves everyone in one pass — people apart, Alex walked around, every body
  clear of a car's ring — so a car can never jam two people back together.
- `sim/traffic.ts`: `CAR_DECEL` is now **4.5 m/s²** (was 10, so cars stop short of
  people and other cars). `tick` takes the pedestrian positions; a car brakes to
  a stop short of any body in its lane within a 14 m lookahead, and never rolls
  past the 1.5 m ring.
- `tests/helpers/scenario.ts`, `client/src/worker.ts`: wire Alex and the cars
  into `PedestrianCrowd`, then call `separate` after the traffic tick.
- New `tests/f3-spacing.test.ts` (13 tests): the spacing algorithm (300 bodies
  in a small square, fixed bodies, no teleport), the car escape, a crowd stress
  run at the cap, determinism, a six-hour run with traffic (cars ≥1.5 m from
  people, people ≥0.45 m apart, people clear of Alex), track continuity, a car
  stopping for a body in its lane, and the 4.5 m/s² deceleration contract.
- `tests/bugs.test.ts`: B1 and B13 flipped from `it.fails` to normal tests. B2's
  people half is covered by B13.

**How to run**

- `npx vitest run tests/f3-spacing.test.ts` — 13 passed.
- `npx vitest run tests/bugs.test.ts` — 5 passed, 12 expected fail.
- `npm test` — 834 passed, 12 expected fail.
- `npm run lint`, `npm run build` — clean.

**Measured (24 h seeded headless run, speed 1, 8 640 ticks)**

- Closest car-to-pedestrian centre distance: **1.55 m** (target 1.5 m).
- Closest two pedestrians: **0.60 m** (floor 0.45 m).
- Sim tick: p50 **0.57 ms**, p99 **1.90 ms**, average **0.73 ms** (budget 5 ms).
- Draw calls: unchanged. F.3 adds no rendering; the `C` collider overlay from
  F.2 is unchanged.

**Known issues / notes**

- The conversation-partner exemption (0.8 m) is in `spacing.ts`
  (`CONVERSATION_SPACE`) but not yet wired: pedestrians do not talk to each
  other yet, and Alex's `talk_to` partners are named NPCs whose bodies are not
  in the crowd pool. When NPC bodies join the crowd, pass their ids as exempt.
- The far-field lane offset (±0.5 m by id) from rule 1 is not needed yet: the
  pool despawns at 75 m, so every simulated body is close enough for the full
  pass. Phase 14's city-scale population (Step 14.10) will want it.
- `sim/traffic.ts`'s deceleration change from 10 to 4.5 m/s² affects queue
  feel; the existing traffic tests still pass and a car never overshoots.

**Next:** F.4 — Alex's car as a real owned, parked, entered, exited object.

## Step F.4 — Alex's car is a real owned, parked, entered, exited object

**Goal:** the car is a real object with a home bay, it is walked to and entered,
it is never invented at the destination, and the HUD says where it is.

**What changed**

- `sim/car.ts` — `ALEX_CAR_ID = 'car_alex'`, `CAR_FUEL_FULL = 100`,
  `PARKING_SPEED = 1.4` (5 km/h). `PlayerCar` now carries `id`, `fuel`,
  `driverDoor()` (the standing spot beside the driver's door when parked) and
  `pose()` (id, bay, bayLabel, fuel, and `lane {from,to,t}` while driving, so the
  traffic sim can queue behind it). `driveToBay` refuses an empty tank.
- `sim/parking.ts` — every bay now carries `size {length: 5.5, width: 2.6}`,
  `laneNode`, `exitPath` and `driverDoor` (1.2 m beside the driver's door).
  Bays: `park_home` (home, −45, −7.5) and `park_office` (work, 15, −7.5).
- `sim/drive.ts` — the `drive_to` trip is a lifecycle: `to_car` → `entering`
  (1.5 s) → `starting` (2 s) → `drive` → `stopped` (1 s) → `exiting` (1 s) →
  `to_target`. Alex walks to the car's `driverDoor` point, the body rides with
  the car while it drives, then he walks from the car's door to the
  destination entrance. `carIsHere` (car parked and either Alex within 15 m of
  its door or the nearest location entrance being the bay's place) gates the
  trip; the constructor throws `DriveUnavailable` when the car is elsewhere.
- `sim/agent.ts` — `commuteLocation` also requires `carIsHere`, so the utility
  AI never plans a car trip while the car is left at work.
- `mind/validator.ts` / `mind/world-view.ts` — optional `carAvailable` check:
  a `drive_to` reply is rejected with `car_not_here` when the car is elsewhere.
  `client/src/worker.ts` wires it to the live car and Alex's body.
- `client/src/hud.ts` — `Car: at home` / `Car: at work` / `Car: driving`.
- `client/src/main.ts` — the interpolated car state carries id, bay label, fuel.
- `sim/traffic.ts` — three pre-existing jam fixes, needed because the player car
  has to reach its bay through rush hour:
  1. the junction landing check now scales to short turn/Uturn edges instead of
     demanding 7 m on a 4 m connector;
  2. `laneEntryFree` no longer scales entry room to half the edge (a 4 m U-turn
     admitted a second car, then the hard-stop gap pinned both for ever);
  3. traffic treats Alex's car as a vehicle: `tick(..., playerLane)` queues cars
     behind it on its lane and refuses to enter a lane it occupies, instead of
     driving through it and pinning it.

**How to run**

- `npx vitest run tests/f4-car.test.ts` — 9 passed.
- `npx vitest run tests/bugs.test.ts` — 17 passed (B15 flipped from expected
  fail to a normal test).
- `npm test` — 844 passed, 11 expected fail.
- `npm run lint`, `npm run build` — clean (`scan:secrets` OK).
- Screenshot: `docs/f4/driveway-entering.png` (dev server, 20× then 1×, paused
  when the 09:00 drive starts: car in the home driveway, "Alex · driving" over
  it, HUD `Car: driving`).

**Measured**

- A seeded weekday run drives 09:00 → parks at `park_office` (about 10:50 at
  1× with rush-hour traffic; the trip cap is 180 game minutes).
- Direct-drive probe at densities 10/40/46/54/60/66/70/78: the car reaches
  `park_office` every time (49/65/99/89/112/116/127/181 game minutes).
- Car track continuous at every tick (`assertContinuous`, 25 m/s cap).

**Known issues / notes**

- The car has fuel and a tank that can empty, but no refuelling yet; a run long
  enough to burn 100 units would refuse drives and walk instead.
- Traffic still has no lane-change or overtake: a stopped player car makes the
  queue behind it wait. That is intended for F.4 (the queue is the correct
  behaviour) and is a candidate for F.5.
- The traffic fixes above change traffic behaviour at every density. Existing
  traffic, signal and spacing tests pass unchanged; the F.1 B-tests are
  unaffected.

**Next:** F.5 — driving itself (route following, traffic rules, feel).

### Step F.4 addendum — named lifecycle phases and the 5 km/h legs

**What changed**

- `sim/car.ts` — `PlayerCarView.leg` (`pulling_out` / `driving` / `parking`) and
  `PlayerCar` records its planned route length, so the first leg out of the bay
  and the last leg into the bay are identifiable. Both legs are capped at
  `PARKING_SPEED` (1.4 m/s = 5 km/h), so the car leaves and enters a bay at
  walking pace instead of at lane speed.
- `sim/parking.ts` — `exitPath` is now a real path (bay, a point out on the
  drive, then the lane node), not just the lane node, so the pull-out is an arc.
- `sim/drive.ts` — `DriveAction.phaseName` exposes the F.4 lifecycle by name
  (`walking_to_car`, `entering`, `starting`, `pulling_out`, `driving`,
  `parking`, `stopped`, `exiting`, `walking_to_entrance`).
- `sim/actions.ts` — `CarHandle.pose()` carries the optional `leg`.

**Verified**

- `npx vitest run tests/f4-car.test.ts` — 10 passed, including a phase-order
  test that asserts the walk, get-in, start, pull-out, drive, park, stop, exit
  and final walk happen in that order and that no pull-out or parking tick
  exceeds 1.4 m/s.
- `npm test` — 845 passed, 11 expected fail. `npm run lint`, `npm run build`
  clean.
- 7-day seeded run: one drive (Mon 09:00), Alex 9.7 m from the car when the
  drive starts (so he walks to it), car track continuous, car ends in
  `park_office`.

**Known issues / notes**

- In the 7-day run Alex drives to work once and then leaves the car there: the
  return trip and later commutes are on foot because the car is not where he
  is. That is correct for F.4 (no inventing the car) and is what F.6's travel
  mode decision fixes.
