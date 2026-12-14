# upgrades.md — Bug fixes, the big city and visual upgrade, and the desktop release

**Read `CLAUDE.md` first.** Phase 14 also uses `city.md` (the design of the city): read ONLY the sections a step names.

## How to use this file

- Same protocol as `instruction.md` (`CLAUDE.md` §8): one step at a time; run the checks; update `PROGRESS.md` (append only) and run `npm run progress:archive`; commit locally on `dev`; run `node scripts/notify.mjs "<message>"`; then **STOP and wait** for the owner to say "next". Never push, never deploy.
- Order: **Part 1 — Fixes (F.1 to F.15)**, then **Phase 14 — the big city and visual upgrade**, then **Phase 15 — desktop release**.
- Start only when the owner says so. The fixes do not depend on the later phases, so the owner may run them at any point, even before `instruction.md` is finished. Phase 14 and Phase 15 require `instruction.md` to be complete through Step 13.5.
- Each step has **Do** and **Done when**. If a step feels too big, split it and tell the owner.
- **Token discipline:** do not re-read big files or whole documents. Search for what you need, read only the lines you need, and take decisions from the spec instead of inventing designs.

---

# PART 1 — FIXES

## Bug list (owner's report)

| ID | Bug | Fixed in |
|---|---|---|
| B1 | "Car ignored": cars ignore pedestrians, and Alex ignores his own car | F.3, F.6 |
| B2 | Alex and others pass through buildings and people | F.2, F.3 |
| B3 | Streetlights only appear at night | F.13 |
| B4 | Alex sleeps on the floor | F.7 |
| B5 | The shower is not realistic | F.7 |
| B6 | The office is not realistic | F.8 |
| B7 | Talking is always the same line and never longer than 5 lines | F.9 |
| B8 | Driving is broken | F.4, F.5 |
| B9 | The cat follows Alex everywhere | F.10 |
| B10 | Actions say "walking to" and show coordinates | F.11 |
| B11 | Roofs are inconsistent | F.12 |
| B12 | Debt never goes down | F.14 |
| B13 | People walk through each other | F.3 |
| B14 | Any room Alex is in has no roof | F.12 |
| B15 | Driving starts from nowhere (the car appears out of nothing) | F.4 |

Interpretations (the owner should correct these if wrong): B1 covers both readings (cars ignoring people, and Alex not using his car). B8 and the duplicate "Alex driving is broken" are one bug. B11 and B14 mean: every building must look roofed from outside, and every room must look like a room with a ceiling when Alex is in it, while the camera can still see in.

## Rules for every fix step

1. **Reproduce first.** Write a failing test or scenario for the bug (use the F.1 harness), see it fail, fix the cause, see it pass. No fix without a test, unless the bug is purely visual, in which case add a headless screenshot check or a written manual check.
2. **Smallest change.** Fix the cause, do not refactor unrelated code, do not add features outside the step.
3. **Determinism.** Seeded randomness only. Same seed gives the same result.
4. **Keep the layering:** `/sim` and `/mind` never import Three.js or the DOM.
5. **Never break existing tests.** If a test must change because the old behaviour was the bug, say so in `PROGRESS.md` and explain why.
6. **Performance:** no new per-frame allocations; check the sim tick stays under 5 ms average and draw calls do not rise by more than 5.
7. Keep `BUGS.md` current: set each bug to `open`, `fixed (step)` or `needs owner input`.

---

### Step F.1 — Scenario harness and bug-repro tests
**Do:** Create `tests/helpers/scenario.ts`: build a headless world from a seed; let a test set the start time, put Alex at a location or smart object, give him a goal, advance N game minutes, and read the state and tracks of every agent and vehicle. Add assertion helpers: `assertNoOverlap(agents, minDist)`, `assertNotInside(footprints, pos)`, `assertContinuous(track, maxSpeed)` (no teleports), `assertTextClean(strings)` (no coordinates or ids in text). Create `BUGS.md` with the table above (id, status, test name). Write one test per bug B1 to B15 that currently **fails** (mark with `it.fails` or `test.fails` so the suite stays green) and has a one-line description. Each later step flips its tests to normal passing tests and updates `BUGS.md`.
**Done when:** the harness works; `BUGS.md` lists B1-B15 with test names; all existing tests still pass; the new "known failing" tests are visible in the test output.

### Step F.2 — Solid world: buildings, walls and furniture block movement
**Do:**
1. Build colliders from sim data only: each building footprint becomes wall segments with a door gap (1.0 m wide at the sim entrance node); interior rooms use their wall and door data; furniture and smart objects become circle or box colliders sized from their data (default radius 0.5 m).
2. Bodies: a person is a circle of radius 0.3 m; a car is a box of 4.2 × 1.8 m. Movement resolves collisions by sliding along the surface and never lets a body centre enter a solid.
3. Pathfinding: at load, validate every pedestrian-graph edge against the footprints and interior walls; an edge that crosses a solid is removed (or rerouted) and logged in the dev console. Entering a building happens only through its door node; inside, movement uses the interior door nodes, so no cutting through walls between rooms.
4. If a target is unreachable, the agent picks another action and logs the reason; it never walks through the obstacle.
5. Add a debug overlay (key `C`) that draws colliders.
**Done when:** a 7-day seeded headless run shows no agent centre inside a footprint or solid (except while a door transition is in progress) and a minimum wall distance of 0.25 m; the graph validation test reports zero edges crossing a solid; a deliberately walled-off target is reported unreachable and an alternative action is chosen; the B2 buildings test passes.

### Step F.3 — People and vehicles do not pass through each other
**Do:**
1. Personal space: pedestrians keep at least 0.6 m between centres using soft separation with a spatial hash (cell 4 m). Full avoidance only for agents within 60 m of Alex or the camera focus; farther agents use cheap lateral lane offsets (±0.5 m by id) so they do not overlap.
2. Head-on and crossing: both sidestep to their right (seeded tie-break). Stationary agents (using an object, talking) are obstacles that others walk around. Nobody pushes anybody.
3. Deadlock breaking: if blocked for more than 3 game-seconds, wait up to 5 s, then repath around. After 20 s, log a warning and repath from scratch. **Never teleport.**
4. Alex is an agent like all others: others avoid him, he avoids them.
5. Vehicles: keep at least a 2 s time gap behind the car ahead; stop for pedestrians on marked crossings and for any pedestrian within 1.5 m of their path; braking uses a deceleration of 4.5 m/s² so cars never overlap people. Pedestrians wait at kerbs for cars unless a signal is green.
6. Conversation partners may stand within 0.8 m of each other (exempt from the 0.6 m rule).
**Done when:** a 300-agent headless stress run never shows two pedestrians closer than 0.45 m (conversation partners excepted); a 24 h run shows no car-pedestrian overlap and no car-car overlap; deadlocks resolve without teleports; the sim tick average stays under 5 ms; the B13 test, the B2 people test and the B1 "cars ignore people" test pass.

### Step F.4 — Alex's car is a real object (owned, parked, entered, exited)
**Do:**
1. **Data:** every home and destination has parking spots in sim data: position, heading, size (5.5 × 2.6 m), the lane entry node, an exit path, and a `driverDoorPoint` 1.2 m beside the driver's door. Alex's car `car_alex` exists from tick 0 at the home driveway spot, has fuel, and stays where it was left.
2. **Lifecycle state machine:** PARKED → Alex arrives at `driverDoorPoint` → ENTERING (1.5 s: Alex walks to the door and is hidden or seated) → STARTING (2 s, lights on) → PULLING_OUT (arc along the spot's exit path to the lane entry node at 5 km/h or less) → DRIVING (Step F.5) → ARRIVING → PARKING (arc into the target spot at 5 km/h or less) → STOPPED (1 s) → EXITING (Alex appears at the driver's door and walks to the destination entrance).
3. **No spawning, no teleporting:** the car's position is continuous every tick (maximum speed 25 m/s). `drive_to` is valid only if Alex can walk to the car's door point; if the car is elsewhere (for example he took the bus), the validator and the utility AI reject car trips. The car never moves without Alex inside.
4. The HUD shows "Car: at home / at work / driving".
**Done when:** a 7-day run with car use shows Alex walking to the car before every drive, the car track is continuous (`assertContinuous`), the car is at the destination car park after driving, no `drive_to` is accepted when the car is elsewhere, and a screenshot at the driveway shows the car and Alex entering it; the B15 test passes.

### Step F.5 — Driving works along the road network
**Do:**
1. **Route:** A* on the lane graph from the pull-out node to the lane node nearest the destination spot, respecting one-ways and turn restrictions (no U-turns except at dead ends).
2. **Following:** cars follow lane centrelines; turns use curved paths (quadratic Bezier between the incoming and outgoing lane nodes, radius at least 6 m). Speed target = min(lane speed limit, curve limit √(2.5 · radius)); acceleration 2.5 m/s², deceleration 4.5 m/s²; stop at red lights and stop lines; yield by the junction rules; keep a 2 s gap; queue without overlapping.
3. Heading always follows the path tangent; no sideways sliding.
4. **Arrival:** slow to 10 km/h or less within 20 m of the destination lot, then Step F.4 parking.
5. **Stuck handling:** no progress for 30 game-seconds triggers a reroute; after two reroutes, park at the nearest valid spot, walk the rest, and log it.
6. **Camera:** while Alex drives, the follow camera tracks the car (9 m behind, 3.5 m up, smoothed) and returns to walking settings when he exits.
**Done when:** routes exist between home and the office spot in both directions; maximum lateral deviation from a lane centreline is 0.4 m; no two cars in a lane are closer than 4 m centre to centre; a 7-day run has zero stuck events and the commute duration matches route length divided by the car speed model within ±30 %; the B8 test passes.

### Step F.6 — Choosing how to travel (the car is not ignored)
**Do:** Add one travel-mode decision used by the utility AI and the planner validator. Inputs: path length, whether the car is at Alex's location, fuel, weather (rain adds a walking penalty), time of day, cash for the bus fare, energy. Defaults: walk if the trip is 500 m or less (up to 800 m in good weather when energy is above 50 %); otherwise drive if the car is here and has fuel; otherwise take a bus if a line serves both ends within 400 m of each; otherwise walk. The reason is written to the life log ("takes the car: 3.9 km"). If Alex takes the bus out, the car stays where it is, and the return trip is planned accordingly (bus or walk), not by teleporting the car home.
**If the current map has the office or shops within 500 m of home, do NOT move buildings** to satisfy this step: write the numbers into `PROGRESS.md` and test with a temporary far destination. The real distances arrive in Phase 14.
**Done when:** a table-driven test covers the decision cases; a 7-day run uses the car for trips over 500 m when it is available; the life log gives reasons; the B1 "Alex ignores his car" test passes.

### Step F.7 — Sleeping and showering look and work right
**Do:**
**Sleeping**
1. The bed smart object gets anchors in sim data: `lieAnchor` (the mattress centre at y = 0.55 m, heading along the bed with the head at the headboard) and `approachNode` (bedside).
2. Sequence: walk to the bedside → 1 s transition to lying (the body rotates to horizontal at the lie anchor, a blanket mesh covers it) → sleeping with a slow breathing movement (±0.01 m) → waking: 1 s transition to standing at the bedside. A nap on the sofa uses a lie anchor on the sofa.
3. Invariant test: while sleeping, the body y is at least mattress top minus 0.05 m and its footprint lies inside the mattress rectangle.
**Showering**
1. Bathroom layout: shower cubicle 0.9 × 0.9 m with frosted glass or a curtain on two sides (it hides the lower body; keep it non-explicit and the character clothed in every shower visual), a toilet with a sit anchor and a sink with a stand anchor, all as separate smart objects.
2. Sequence: walk to the bathroom door → step into the cubicle (stand anchor, facing the tap wall) → the shower runs 6-10 game minutes: water as instanced falling streaks from a head 2.0 m high (maximum 150 particles, recycled), a steam sprite that fades in; hygiene rises smoothly, mood rises slightly → step out. Toilet: sit anchor, 2-4 minutes. Sink: brushing teeth, 1-2 minutes.
3. Beds, pillows, blankets and bathroom fixtures stay simple boxes for now (Phase 14 upgrades the models).
**Done when:** the sleep invariant test and an equivalent "inside the cubicle" test pass; screenshots of the bedroom and bathroom show the correct poses; the B4 and B5 tests pass.

### Step F.8 — Office behaviour and layout
**Do:** Use the office floor plan in `city.md` §12.2 (scale proportionally if the current office is smaller; do not enlarge the building for this step).
1. **Workstation:** desk 1.6 × 0.8 m (height 0.74), chair with a `sitAnchor` (seat height 0.45 m, facing the desk), monitor and keyboard. Alex has an assigned desk; coworkers have theirs.
2. **`work` action:** walk to the chair → sit (1 s) → typing pose (small arm movement) → breaks every 60-90 game minutes (coffee, restroom, short chat) → a 15-minute stand-up meeting at 10:00 in the meeting room, with everyone present seated at the table anchors → lunch 12:30-13:15 away from the desk (deli or coffee area).
3. **Coworkers:** present only according to their schedules (arrive 08:45-09:15, leave 17:00-17:30), seated while working, never standing inside desks.
4. Colliders for desks, partitions and chairs; aisles of at least 1.0 m; the interior graph connects all rooms.
**Done when:** while working, Alex's hip is at the chair seat height inside the chair volume; a weekday test shows him at his desk at least 60 % of 09:00-17:00 and at the meeting; nobody stands inside furniture; screenshots from the follow and overview cameras show a believable office; the B6 test passes.

### Step F.9 — Conversations that vary and last as long as they should
**Do:**
1. **Length:** chosen per encounter from 4 to 12 lines depending on the relationship (stranger 2-4, acquaintance 4-6, friend 6-10, family 6-12), mood and time pressure (late for work means short). Structure: greeting → one to three topics → reaction → closing. Remove any hard 5-line cap.
2. **Fallback line pool:** at least 20 lines per topic per relationship tier, with placeholders (name, place, weather, time). Topics: weather, work, food, family, money, health, plans, gossip, hobbies, and a recent memory ("Still thinking about last week?"). Keep a per-NPC buffer of the last 12 lines and never repeat a line from it; never open with the same line twice in a row.
3. **LLM mode:** one call per conversation (never one per line) returning JSON `[{speaker, text}]` with at most 12 lines of at most 140 characters, built from the personalities, relationship, mood, time, location and two memories. Validate speaker names, length and repeats; on failure use the fallback pool.
4. **Display:** one speech bubble per line (2.5-4 s depending on length), the full transcript in the life log, a summary stored as a memory. Cooldown of 90 game minutes per pair. Conversations never hold an agent longer than 3 game-minutes and urgent needs can interrupt them. NPCs may start conversations too.
**Done when:** 50 seeded conversations give at least 15 distinct opening lines, no line repeats within an NPC's last 12, lengths span 2-12 and follow the tier ranges, none exceeds 12; the tests pass with the LLM off and with the mock LLM on; the B7 test passes.

### Step F.10 — Pets stay in their lane
**Do:** (Assumption: the "cat" is a neighbourhood cat or Alex's own; apply the rules to every pet.)
1. **Roles:** owned pets (Biscuit the dog, and the cat if Alex owns one) and neighbourhood cats.
2. **Dog:** stays at home (inside or in the garden) whenever Alex is away; follows Alex only during `walk_dog` (lead length 2.5 m, speed matched) and inside the house; never rides in the car, never goes to work or shops.
3. **Cats:** a home position and a territory radius of 40 m. States: idle, wander (inside the territory), sit, sleep, approach (only if Alex is stationary outdoors within 8 m, 10 % chance, stays at most 20 s, then a 10 game-minute cooldown), flee from cars and fast movers. Cats never enter buildings other than their home and never follow beyond the territory.
4. Pets use the F.3 spacing (0.3 m) and never block doors or paths.
**Done when:** over 7 days the pet is more than 30 m from Alex at least 70 % of the time excluding `walk_dog`; no pet is ever at the office, in the car or in other buildings; no cat follows Alex for more than 20 s; the B9 test passes.

### Step F.11 — Human-readable action text (no coordinates, no ids)
**Do:**
1. Add `describeAction(action, world)` and `placeName(id)` (text only, in `/sim`): "walking to the kitchen", "heading to work", "driving to FreshMart (9 min)", "making breakfast", "chatting with Mia". Use names of rooms, smart objects ("the fridge"), locations ("the supermarket") and relative words ("home", "work"). If a target has no name, use "somewhere nearby" or the nearest named landmark ("near Elmwood Park"). **Never show coordinates or raw ids.**
2. Use it for the label above the character, the life log, the HUD's current action and dialogue references. The LLM prompt keeps ids in its machine part; human lines use names. The brain inspector may show ids in a collapsed debug section.
3. Locations and rooms get `displayName`s (and, after Phase 14, street addresses).
**Done when:** a 7-day run collects every user-facing string and none matches a coordinate pattern (`\(?-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?\)?`), a raw id (`node_`, `n\d+`), the words `undefined` or `null`, or a snake_case id; 30 sample lines are pasted into `PROGRESS.md`; the B10 test passes.

### Step F.12 — Roofs and ceilings: one consistent rule everywhere
**Do:**
1. Every building has (a) an exterior roof mesh as its own node and (b) a single-sided ceiling plane per room, facing downward, so it is invisible from above (back-face culled) and visible from inside.
2. **Roof fade rule:** only the **focus building** fades its exterior roof. Focus = the building that contains Alex when the camera is within 40 m of it, or the building the camera is inside. Every other building always shows its roof. Use a per-building opacity uniform with a 0.3 s fade and hysteresis (restore 1 s after Alex leaves the footprint); no flicker (at most 2 state changes per entry or exit).
3. When the camera is inside a room, keep it below the ceiling (camera y at most 2.3 m), fade only the walls that block the view by the same rule, show the ceiling, and give each room a ceiling light (emissive, no per-light shadows).
4. `R` cycles roofs: auto → all on → all off, and the HUD shows the state.
5. Apply the system to the home, the office, shops with interiors and the mother's house. Buildings without an interior simply keep their roof.
**Done when:** a registry test shows every building has a roof node and every room a ceiling; headless screenshots of six buildings in three states (outside, inside, overview) look consistent; the B11 and B14 tests pass; fps is unchanged within ±2.

### Step F.13 — Night-only things exist all day
**Do:** Streetlights, window lights, signs and car headlights are always present as geometry. Only their emissive intensity and light-pool decal opacity change with time (a 25 game-minute ramp around sunset and sunrise). No instance is created or removed by the time of day.
**Done when:** instance counts and draw calls are identical (±2) at 12:00 and 00:00; the emissive value is 0 at noon and 1 at midnight; a noon screenshot shows the poles; the B3 test passes.

### Step F.14 — Debt goes down
**Do:**
1. Inspect the current numbers (salary, rent, bills, groceries, debt and its interest). If a normal month's income cannot cover expenses plus a minimum debt payment, adjust the **constants** in the sim data file (not the logic) so a normal month leaves a surplus of about 8-12 % of income, and record it in `DECISIONS.md`.
2. **Debt policy (data-driven):** monthly minimum payment = max(2 % of the balance, a fixed floor); a weekly extra payment of 50 % of the cash above a safety buffer (two weeks of expenses); never pay if cash would fall below the buffer; interest 1 % per month (configurable), always smaller than the payments in a normal month.
3. Payment is an action (`pay_debt` at the bank or an ATM, or online) done on payday weekends or when planned; it appears in the life log ("paid ¤150 toward debt, ¤750 left") and as a memory.
4. HUD: cash, debt, a trend arrow (down, flat, up) and the last payment.
5. Events can add debt (a surprise bill), but over 90 days the debt trends down.
**Done when:** a 90-day seeded run shows debt at day 90 below day 1, cash never negative, the minimum payment made each month, extra payments only above the buffer, and surprise bills handled; the money curve is printed in `PROGRESS.md`; the B12 test passes.

### Step F.15 — Verification and fix report
**Do:** Run the bug checklist: for each of B1-B15 write the test name, the result and the evidence (a test, a number or a screenshot) into `BUGS.md`. Run the full suite, lint and build. Run 7-day and 30-day seeded headless runs and report the output hash, run time, and any stuck, teleport or overlap warnings. Take screenshots at 1920×1080 into `docs/fix-report/` (add that folder to `.gitignore`): bedroom, bathroom, office, driveway with Alex entering the car, driving on a road, roofs in three states, noon streetlights. Tag the commit `fixes-complete`. Send a notify message with a bug-by-bug status.
**Done when:** every B-test passes or is explained in `BUGS.md` as `needs owner input`, and the owner receives the report. **STOP.**

---

# PHASE 14 — The big city and the visual upgrade

**Goal:** replace the small prototype town with a real-scale city (6 × 6 km) where trips take realistic time, then make it look real. The full design is in `city.md`; this phase implements it.
- **Part A (Steps 14.1-14.12) changes the world DATA:** the map, roads, buildings, parking, transport, population. The look stays boxes.
- **Part B (Steps 14.13-14.40) adds the art:** models, textures, lighting, details. The simulation does not change.

## Rules for the whole phase (read before every Phase 14 step)

1. **Do not invent the design.** Implement `city.md`. Read only the sections a step names. If a number there is impossible, change it as little as possible, record it in `DECISIONS.md` and update `city.md`.
2. **Part A may change sim DATA** (maps, locations, graphs, parking, spawn points, schedules' places) but **not sim LOGIC** (needs, utility AI, planner, memory, validators). A logic edit needed only to read the new data must be tiny and listed in `PROGRESS.md`. If anything bigger seems necessary, send a `BLOCKED:` notification and stop.
3. **Part B must not change the simulation at all.** The sim tests pass unchanged and the seeded-run hash recorded at Step 14.12 stays identical (Step 14.39).
4. **Visuals are skins over sim data** (`CLAUDE.md` §11). Footprints, entrances, anchors, parking spots and road geometry live in sim data files; models are replaceable.
5. **Procedural and seeded.** The generators in `sim/city/` are deterministic (same seed, same city). Hand-placing is allowed only for landmarks by id.
6. **Keep the old mini map available** behind `MAP=mini` until Step 14.12 passes, and keep it working for tests afterwards.
7. **Performance budget on the big map:** chunks of 100 m, LOD and streaming per `city.md` §13: at most 300 draw calls, 400k triangles and 15 materials anywhere, 60 fps on Low.
8. **Assets (Part B):** the owner downloads packs; you never fetch them. CC0 only. `assets/raw/` is a source folder that is never loaded; the import script copies what the game uses into `assets/models/` (tracked in git). Always keep a box fallback. A fresh clone without `assets/raw/` must still run with full visuals.
9. Pack names and layouts change: adapt and record what you found in `DECISIONS.md`.
10. Check after every step that adds anything visible: tests, lint, build, draw calls, triangles, fps (at the five spots in `city.md` §13 once Step 14.11 exists).

## Part A — City data

### Step 14.1 — Scale, pace and baseline
**Do:** Read `city.md` §1. (a) Record the current baseline on the old map in `PROGRESS.md` (draw calls, triangles, fps, the seeded 7-day output hash) and tag `pre-city`. (b) Add game speeds **0.5×** and **0.25×** to the clock and HUD (1× stays 1 game minute per real second) and make the default speed configurable. (c) Add the `MAP` flag (`mini` | `city`, default `mini` until Step 14.12). (d) Put the constants from §1 (speeds, sizes) in `sim/data/scale.json` and make existing code read them where it uses the same numbers, without changing behaviour on the mini map.
**Done when:** the new speeds work, the baseline is recorded, the tag exists, and all tests pass.

### Step 14.2 — City spec data and validators
**Do:** Read `city.md` §2, §3, §6, §7 and §9. Copy the JSON blocks into `sim/data/city-spec.json` with TypeScript types. Add validators: districts do not overlap (touching edges allowed), every landmark lies inside its district, all coordinates are inside the extent, ids are unique, every road id referenced by a bus line exists, every NPC home and workplace id exists. `city.md` is never parsed at runtime.
**Done when:** the spec loads, and the validator tests pass.

### Step 14.3 — Road network generator
**Do:** Read `city.md` §3 and §5. In `sim/city/roads.ts`, generate from the spec: the named roads with their cross-sections, the Downtown grid (pitch 100 m, the one-way pattern listed), the district local grids (the pitches in §3), intersections with the control type listed (signals, stop signs, priority to the right), the three roundabouts, the highway with its five interchanges (simplified slip roads), and the river bridges. Output the directional lane graph (lane centrelines, turn connections, speed limits) and the road centreline graph. Tests: the lane graph is strongly connected (except highway ends), every landmark entrance is within 40 m of a road, no road crosses the river except at bridges, generation is deterministic (same seed, same hash) and takes under 3 s. Print node and edge counts.
**Done when:** the tests pass and the `L` overlay shows the whole lane graph in overview.

### Step 14.4 — Pedestrian network generator
**Do:** Read `city.md` §3, §6 and §11 (crossings, parks). Generate sidewalks on both sides of every non-highway road; crossings at all Downtown intersections, every 100-150 m mid-block on arterials near landmarks, at all signalised junctions (with pedestrian phases) and at school entrances; park paths (Elmwood Park 1 km loop, Central Gardens, the 2.2 km Riverside promenade); school campus paths; the footbridge. Edge types: sidewalk, crossing, path, plaza; crossing edges carry a cost penalty. Tests: every residential lot door connects to the nearest bus stop; no edge crosses a building footprint (the F.2 validator); crossing positions match road intersections; a 4 km A* route takes under 20 ms.
**Done when:** the tests pass.

### Step 14.5 — Lots and buildings generator
**Do:** Read `city.md` §4, §5 and §10 (archetype names and sizes only). Subdivide blocks into lots per the district table; reserve landmark lots first; choose archetypes by weight and seed; generate footprints (rectangles, optional L-shapes), orientation facing the street, the entrance on the street side with a door node on the sidewalk, heights and roof type, and an address (street name and number, even numbers on the south or east side). Output building records: id, archetype, district, footprint polygon, entrance, floors, roof type, address, `interior: false` by default. Tests: no overlapping footprints, every entrance connects to the pedestrian graph and lies within 12 m of a sidewalk, building counts within ±15 % of the targets, deterministic, under 5 s.
**Done when:** the tests pass and the overview shows footprints coloured by archetype.

### Step 14.6 — Landmarks and interiors on the new map
**Do:** Read `city.md` §6 and §12. Place every landmark with its exact id, name and footprint; assign the Tier-2 NPC homes and workplaces from `npcHomes` and `npcWork`; set opening hours. Move the existing interiors onto the new map: Alex's home (§12.1), the HQ office floor (§12.2) and the shop templates (§12.3). Interior coordinates stay local to the building, so transform them to the new lot. Buildings with `interior: false` use the **door-fade rule**: Alex walks to the door, fades out, his status is "inside <name>", and he fades back in at the door. Rewrite the displayed names to the new `displayName`s (supports Step F.11).
**Done when:** every landmark exists and is reachable on foot and by car (path tests); Alex's home and the office interiors load in the right places; door-fade works for a non-interior building.

### Step 14.7 — Parking and car ownership
**Do:** Read `city.md` §1, §6 and §9. Generate parking: a driveway spot (1-2) per house; a lot or garage spot per apartment unit; Downtown street parking (parallel, one side of local streets, 60 % occupied at start by seed); lots at shops, offices and the airport with the counts in the spec (FreshMart 250, HQ 90, airport 800); school drop-off zones. Each spot has position, heading, size, entrance lane node and exit path (the F.4 data). Parked cars are static data until used. Alex's car is on his driveway; NPC cars at their homes.
**Done when:** every spot is reachable from the lane graph within 40 m, no spot overlaps a footprint or lane, spot counts match the spec, and the `P` overlay shows the spots.

### Step 14.8 — Public transport
**Do:** Read `city.md` §7. Implement the four bus lines and the school bus as lane-graph routes with stops (every ~300 m, shelter at each), timetables (peak and off-peak headways, service hours), buses as vehicles using the F.5 driving rules, and boarding and alighting (Alex waits at the stop, boards when the door opens, rides hidden, alights). Fares come from cash.
**Done when:** every residential block is within 600 m of a stop; Alex reaches the office by bus from home within the §8 window; buses never overlap; timetables hold over 3 simulated days; Alex takes the bus when the car is unavailable.

### Step 14.9 — Travel-time verification
**Do:** Read `city.md` §8. Write an automated test table: for each origin, destination and mode in §8, run the real route and assert that the duration (game minutes) lies inside the stated window. Print the table in `PROGRESS.md`. If a row fails, fix the DATA (stop spacing, speeds, a route), not the logic.
**Done when:** all rows pass.

### Step 14.10 — Population and ambient life at city scale
**Do:** Read `city.md` §9. Create the abstract population (households, jobs, daily schedules by archetype) as counts per location, and materialise individual people and cars only within 250 m of the camera focus or Alex (caps: 300 pedestrians and 160 moving cars). Materialise and dematerialise without popping: spawn at doors, bus stops and parking spots out of view or with a fade, never inside the view within 30 m. Apply the hour multipliers for traffic and pedestrians, the Saturday market and the Sunday factor.
**Done when:** a 24 h run keeps the sim tick average under 5 ms and stays under the caps; no agent spawns inside a footprint or on top of a car; flow counts match the multipliers within ±20 %; rush hour is visibly busier than 14:00 in overview.

### Step 14.11 — Chunk streaming for the big map
**Do:** Read `city.md` §13. Use the 100 m chunk system: load and unload by distance from the generator output; each chunk indexes its buildings, roads and props; LOD thresholds and fog distances per §13; world bounds; limit the overview camera to the extent; make the overview show districts in different colours. Still boxes at this stage. Measure draw calls, triangles and fps at the five spots in §13.
**Done when:** the budgets hold at all five spots and loading or unloading a chunk never causes a frame longer than 40 ms.

### Step 14.12 — Switch to the city map, rewire, new baseline
**Do:** Make `MAP=city` the default. Run a 7-day headless sim and fix **data-level** problems (unreachable targets, schedules with unrealistic travel, shops closed during planned trips, bus and car conflicts) by adjusting data and schedule constants. Any logic change must be listed in `PROGRESS.md` and approved by the owner (send `BLOCKED:` if it is needed). Re-run the F.15 checks that still apply. Record the new baseline (draw calls, triangles, fps, the 7-day output hash, the travel table) and tag `city-data-complete`.
**Done when:** 7-day and 30-day headless runs complete with no stuck agents or teleports; the baseline is recorded; all tests pass on both maps.

## Part B — Visual upgrade

### Asset checklist for the owner (download before Step 14.13)

Download the **glTF / GLB** version of each pack and unzip it into `assets/raw/<pack-name>/`. Check that each pack's page says **CC0**. Keep each pack's licence file.

1. Houses and low buildings: Kenney "City Kit (Suburban)".
2. Shops, offices and towers: Kenney "City Kit (Commercial)". If it lacks tall towers, Step 14.23 builds them procedurally.
3. Roads (optional): Kenney "City Kit (Roads)".
4. Vehicles: Kenney "Car Kit".
5. Trees and plants: Kenney "Nature Kit".
6. People (the choice is made in Step 14.33): Kenney "Animated Characters Protagonists", Quaternius "Universal Base Characters" and Quaternius "Universal Animation Library [Standard]" (the `Unreal-Godot` GLB files). Put each in its own folder.

Farm, airport and interior furniture pieces are optional extras. Anything not covered is built in code.

### Step 14.13 — Asset preflight
**Do:** Check that `assets/raw/` exists and contains the packs listed above. If anything essential is missing (items 1, 2 and 4, 5), send a `BLOCKED:` notification listing it and **STOP**. Otherwise: confirm `assets/raw/` is in `.gitignore` and `assets/models/` is not (`git check-ignore -v`); tag `pre-visual-upgrade`; record each pack's name, source URL and licence in `DECISIONS.md` (open each licence file and confirm it says CC0); record a baseline of draw calls, triangles and fps at the five spots.
**Done when:** the licences are logged, the tag exists and the baseline is recorded.

### Step 14.14 — Data contract audit
**Do:** List every piece of sim data the visuals depend on: building footprints and entrances, interior rooms and doors, smart-object anchors (lie, sit, stand), parking spots, road and lane geometry, the pedestrian graph, pole and light positions (generated in 14.26 and 14.27). Write them in `sim/data/CONTRACT.md`. Add a test that fails if a building has no footprint or entrance, a smart object no position, or an anchor-bearing object no anchor.
**Done when:** the contract file exists and the test passes.

### Step 14.15 — Asset import, loader and fallback
**Do:** Build `scripts/import-assets.mjs` (npm script `assets:import`). It reads `assets/raw/`, picks only the models in `assets/import-manifest.json` (asset id to source file), strips unused parts, and copies the result into `assets/models/` with each pack's licence file. The manifest and `assets/models/` are tracked in git. Then in `/client` build a GLB loader that loads **only from `assets/models/`**, an asset registry (id, file, scale, pivot, collision size), an instancing helper and a box fallback for any missing asset. Build a test scene that shows every imported asset on a grid.
**Done when:** the test scene shows all assets; deleting one falls back to a box without errors; with `assets/raw/` temporarily renamed the app still starts and shows every imported model.

### Step 14.16 — Palette, atlas and style guide
**Do:** Read `city.md` §10. Implement the palettes per district and the world colours. Merge textures into one atlas (at most 2048 px) and unify materials (under 15). Write a short `STYLE.md`: palette, polygon budgets per object type (house under 1,500 triangles, car under 2,500, tree under 800, person under 4,000 LOD0), naming.
**Done when:** the test scene shows packs from different sources looking consistent with fewer than 15 materials.

### Step 14.17 — Road surfaces and markings
**Do:** Read `city.md` §3 and §10. Render roads from the lane graph and cross-sections: asphalt with slight tile variation and wear patches, kerbs, dashed centre lines, solid edge lines, stop lines, bike lanes on collectors, parking bays, one-way arrows Downtown. Use merged geometry and decals per chunk, not many small meshes.
**Done when:** roads look real from the follow camera and from overview, and the lane overlay lines up with the markings.

### Step 14.18 — Junctions, crossings, roundabouts, interchanges and bridges
**Do:** Proper junction shapes (rounded corners with kerb radii), zebra crossings where the pedestrian graph crosses roads, manhole covers and drain grates, the three roundabouts (with a central island), the five highway interchanges (simplified slip roads and overpasses), the two road bridges, the footbridge and the highway bridge over the river.
**Done when:** every junction looks right and pedestrians cross exactly on the drawn crossings.

### Step 14.19 — Sidewalks, ground and plazas
**Do:** Paved sidewalks with a tile pattern, kerb ramps at crossings, grass verges, driveways, plazas (Central Square paving and market area), gravel and dirt for farm tracks, ground colour variation by district.
**Done when:** the ground no longer looks like one flat green plane and walking paths match the visuals.

### Step 14.20 — Houses: import and align
**Do:** Read `city.md` §5 and §10. Replace the box houses with models from the suburban pack. Each model fits its sim footprint (scale or choose a closest variant; never move the entrance) and its door sits on the sim entrance. Add a test or overlay that checks door alignment for every house.
**Done when:** all houses are real models, doors line up with the sim entrances, and Alex still walks in and out correctly.

### Step 14.21 — House variety, gardens and fences
**Do:** 5-6 styles with colour variants (per the district palette), roof variants, garages, porches, chimneys, chosen by seed; front gardens, lawns, driveways, fences and hedges on 60 % of lots; mailboxes at every house.
**Done when:** Elmwood, Northgate and Riverside each look varied but coherent, still instanced and within budget.

### Step 14.22 — Townhouses, apartments and terraces
**Do:** Terraced rows, semi-detached pairs, low-rise and mid-rise apartment blocks with balconies, entrances, rooftop plant rooms and stair towers.
**Done when:** apartment blocks look like homes for many people and their entrances match sim data.

### Step 14.23 — Downtown: shopfronts, mid-rise and the skyline
**Do:** Read `city.md` §5, §10 and §11 (signs). Shopfronts with glass, awnings and signs (a shared sign atlas, generic names, no real brands), mid-rise buildings, and towers with a skyline falling off by distance from Central Square (heights in the §5 table). If the commercial kit lacks towers, build them from stacked boxes with a window texture and a roof plant room. Every landmark in Downtown gets its recognisable features (town hall clock tower, hotel signage, mall entrance canopy, hospital cross).
**Done when:** Downtown reads as a real city centre from street level and from overview, and every business is identifiable at a glance.

### Step 14.24 — Office park, retail park and industrial estate
**Do:** Glass low-rise offices with front car parks, the HQ building with its sign; big-box stores with coloured bands, trolley bays and lot markings; warehouses with loading docks, the factory with its 45 m chimney, the bus depot, the garage and the fuel stop with canopy.
**Done when:** each district is recognisable at a glance and entrances match sim data.

### Step 14.25 — Civic, education and landmark buildings
**Do:** School campuses (buildings, fence, field markings, drop-off zone), church, community centre, library, police, fire station with doors, college campus, clinic, hospital campus, cinema marquee, post office, farm buildings (barns, silos, farmhouses, fences), airport terminal, control tower, hangars, runway markings, taxiway lights, windsock and planes on the apron. Use packs where available, otherwise build in code.
**Done when:** every landmark in `city.md` §6 is recognisable and still reachable.

### Step 14.26 — Utility poles and power lines
**Do:** Read `city.md` §11. Generate poles by the rules (every 40 m on one side of residential and industrial streets, not Downtown core, not the highway), with crossarms and a transformer every 4th pole; store the positions in a data file. Draw lines between poles as sagging curves (span/40 sag, clearance over roads at least 6 m), thicker mains and thinner secondaries, service drops to each house, with distance fade. Merge line geometry per chunk group (1-2 draw calls).
**Done when:** the city has believable overhead wiring, poles never block doors, crossings, driveways or lanes, and the budget holds.

### Step 14.27 — Streetlights
**Do:** Read `city.md` §11. Place streetlights at the spacings and heights listed, in styles per road class; the geometry always exists (Step F.13); only the emissive lamp and a light-pool decal change with the time of day. No dynamic lights per lamp.
**Done when:** the city looks lit at night with no increase in real-time lights, and poles are visible all day.

### Step 14.28 — Traffic infrastructure
**Do:** Traffic light poles and signal heads showing the real signal state from the sim, road signs per `city.md` §11 (speed limit, stop, one way, pedestrian crossing, school zone, highway and airport signs, street name plates), bus stops and shelters, bollards, crash barriers on the highway, and the "Next city 85 km" sign.
**Done when:** signals match the sim state and every road class looks fully equipped.

### Step 14.29 — Street furniture and props
**Do:** Read `city.md` §11. Benches, bins, hydrants, bike racks, planters, dumpsters, newspaper stands, fences, parked-car clutter, placed by the rules (instanced).
**Done when:** streets feel lived-in and props never block paths or doors.

### Step 14.30 — Vegetation and parks
**Do:** Read `city.md` §11. Instanced trees (the species mix), hedges, shrubs, flower beds and lawns with a cheap wind sway and seasonal tints; build Elmwood Park (pond with ducks, playground, 1 km loop, pavilion), Central Gardens (fountain, paths) and the Riverside promenade (railings, benches, jetties, fishing spots).
**Done when:** the city feels green, seasons are visible, and the budget holds.

### Step 14.31 — Vehicles
**Do:** Replace box cars with the car pack's models: hatchback, sedan, SUV, van, pickup, taxi, bus, tractor, police, ambulance and fire truck. Keep the size and wheelbase matching the lane and parking data. Spinning wheels, headlights and tail lights at night, brake lights, colour variants, a varied parked-car population.
**Done when:** traffic looks real, stays instanced, and cars still fit lanes and parking spots.

### Step 14.32 — Interiors that look real
**Do:** Read `city.md` §12. Upgrade the home (§12.1) and the office floor (§12.2) with furniture from the packs or procedural pieces: beds, sofa, kitchen, bathroom fixtures with the frosted shower cubicle, desks, chairs, monitors, partitions, glass walls, coffee area; ceilings and ceiling lights (the F.12 system), window frames, door frames, skirting, posters, plants, clutter. Same anchors and colliders; only the models change. Shops with interiors get shelves and counters.
**Done when:** a day in Alex's home and office looks believable from the indoor follow camera, with no clipping, and the interior data is unchanged.

### Step 14.33 — People
**Do:** **Choose the people pack first.** Inspect the candidates in `assets/raw/` (read only) and report a short table: licence (CC0 file present), triangles per character, whether models and animations share one skeleton, the animation clip names (idle, walk, run, sit, sleep, eat, talk, work, cook, drive: native or procedural), variation (body types, hairstyles, tint options), instancing feasibility, style fit. Pick **one** pack, never two styles in one scene. Prefer more native coverage of Alex's daily actions and fewer rig problems; prefer the lighter pack when close; if the result is close or retargeting looks risky, stop and ask the owner. Record the decision in `DECISIONS.md`. Then replace the capsules: copy only the files used into `assets/models/people/` with a re-runnable script; map clips to sim actions and use procedural bone poses for missing actions (sit, sleep, eat, work); tinted variations; instancing and LOD for crowds; keep the capsule as the fallback.
**Done when:** Alex and the crowd look human, animations match their actions, and the budget holds at the five spots.

### Step 14.34 — Farms, airport, hills and river
**Do:** Fields with crop stages and hedgerows, farm tracks, animals in pens, the airport (apron, runway markings, planes on the timetable), gentle terrain, hills and forest in the NE, the river with a simple animated water look, shoreline, jetties. **Keep the ground perfectly flat wherever the sim walks or drives**; hills only outside walkable areas unless a shared height function already exists in sim data. Do not change pathfinding.
**Done when:** the north looks like working farms, the south-east like a small airport, the landscape has shape, and every agent moves exactly as before.

### Step 14.35 — Lighting and sky
**Do:** Sun colour, ambient light and fog by time of day with proper sunrise and sunset; fog colour matches the sky; soft low-poly clouds; stars at night; window glow at night (switch an emissive atlas region, no lights) following the window-light rules in `city.md` §11; baked ambient occlusion in vertex colours.
**Done when:** dawn, noon, dusk and night each look distinct and attractive.

### Step 14.36 — Weather visuals
**Do:** Rain, snow and fog: wet roads (darker and shinier plus puddle decals), rain streaks, snow cover on roofs and ground, fog layers, umbrellas on people if cheap.
**Done when:** each weather type is clearly different and still holds the frame rate.

### Step 14.37 — District colour pass and small details
**Do:** Apply the per-district accents from `city.md` §10. Small roof and facade details by seed: chimney smoke, satellite dishes, air-conditioning units, solar panels, antennas, flags, washing lines, window boxes, litter and grass-tuft decals. Instanced or decal-based.
**Done when:** each district has its own character and close-ups reward looking.

### Step 14.38 — Visual performance pass and quality presets
**Do:** LOD for buildings, trees and people per `city.md` §13; merge static geometry per chunk; Low, Medium and High presets controlling detail (Low: simplified models, fewer small props, no wind sway, shadows only near the camera). Log draw calls, triangles and fps per preset at the five spots in `PROGRESS.md`.
**Done when:** Low holds 60 fps on a mid-range laptop and stays under 300 draw calls at all five spots.

### Step 14.39 — Regression and wiring proof
**Do:** Prove Part B did not change the simulation: all sim and mind tests pass unchanged; the seeded 7-day headless hash is **identical to the Step 14.12 baseline**; an automated check shows Alex can reach every landmark door without clipping; the app starts and looks complete with `assets/raw/` temporarily renamed; `git ls-files assets/models` lists the models used; the travel-time table still passes.
**Done when:** all of the above hold.

### Step 14.40 — Tour, docs and final report
**Do:** Add a camera tour that flies through the districts. Update `README.md` (asset list, licences, quality settings, how to regenerate the city), `DECISIONS.md` and `PROGRESS.md`. Tag `visual-upgrade-complete`. Send a final notify message with the performance numbers per preset, known issues and ideas, and state that **Phase 15 (desktop release) has NOT been started**.
**Done when:** the owner receives the message. **STOP.**


---

# PHASE 15 — Desktop release (downloadable Windows game, players bring their own AI key)

**Goal:** a downloadable Windows app (Electron) with a main menu, save slots, Continue, autosave, and a settings screen where each player chooses an AI provider and pastes their own key, or plays fully offline. The web/Vercel version keeps working unchanged.

**Start only when the owner says so.** Phase 13 must be complete. Phase 14 is not required (the desktop app can ship with the Phase 13 visuals and gain Phase 14 later, because it is only a different shell around the same client).

## Rules for the whole phase (read before every Phase 15 step)

1. **Never ship a key.** No developer API key, token or password may appear in the installer, the packaged app files, source maps, config files, logs or crash output. Players supply their own key. Step 15.7 scans the packaged output for this.
2. **The key never reaches the game window.** All LLM calls run in the Electron **main process**. The renderer (the game page) talks to it over IPC through a preload script with `contextIsolation: true`, `nodeIntegration: false` and `sandbox: true`. The renderer may learn "a key is set: yes/no" but can never read the key.
3. **Same handlers everywhere.** The request handlers in `/server` run unchanged in the Electron main process, on the web dev server and on Vercel. Do not copy or fork logic. Only the configuration source and the Store location differ by mode.
4. **Config precedence in desktop mode:** player settings (secure store) first, then built-in provider presets. `.env` is a developer override only and must not be read by the packaged app.
5. **The game must work fully offline.** With no key and no network, the utility AI runs the whole life. The LLM only makes it richer. A missing key is never an error screen.
6. **Do not change `/sim` or `/mind` logic.** New work lives in `/server` (config, secrets, saves), `/client` (menus and settings UI) and a new `/desktop` folder.
7. **The web and Vercel versions must keep working.** Run the existing web tests and the secrets scan after each step.
8. **Never publish, sign, upload or create releases.** Do not push, do not use `gh`, do not create GitHub releases, do not touch code-signing certificates or store credentials. The owner distributes.
9. Record every new dependency (for example `electron`, `electron-builder`) with a one-line reason in `DECISIONS.md`. Check current docs before relying on any Electron API or flag. Do not guess flags or settings from memory, and note in `DECISIONS.md` what you verified.
10. Windows is the first target. Mac and Linux go in `BACKLOG.md`.

---

### Step 15.1 — Config layering and provider presets
**Do:** Add `config/providers.json` with presets: **100milionseek**, **Groq** (only if an adapter profile for it already exists), **Custom OpenAI-compatible**, **Local model** (Ollama or LM Studio, base URL on localhost) and **Offline**. Each preset holds: id, label, base URL, default model, limits (requests and tokens per minute, concurrency, daily token soft limit), and quirks (thinking setting, token-limit parameter name, JSON mode support, error and quota-header mapping). A preset without a dedicated adapter profile uses the generic OpenAI-compatible profile with conservative limits. Build a settings loader with this precedence: player settings, then env (developer override, web and dev only), then preset defaults. Add tests.
**Done when:** the loader returns the right effective config for each mode (web with env, desktop with player settings, offline) and tests cover precedence.

### Step 15.2 — Secret storage
**Do:** Add a `SecretStore` interface in `/server`: `get`, `set`, `delete`, `has`. Implementations: **web mode** uses server env only (no player keys); **desktop mode** encrypts the key with the operating system's credential protection (check Electron's `safeStorage` documentation for the current API and availability); if encryption is unavailable, keep the key in memory for the session only and tell the player, never store it as plain text. The key is never logged, never returned over IPC, and never included in saves. Add a "forget my key" operation. Use mocks in tests.
**Done when:** tests show the key round-trips through the encrypted store, is never present in logs, errors or serialised settings, and deletion removes it.

### Step 15.3 — Settings screen and first-run wizard
**Do:** In `/client`, build a settings screen and a first-run wizard: choose a provider preset, paste an API key (masked field, never echoed back), press **Test connection**, and see a clear result (works, key rejected, rate limited, unreachable, model not found), then start. Include **Play offline** as an equal option. An **Advanced** section edits base URL, model, requests/tokens per minute, thinking mode and the call budget. Show a plain note about what is sent to the provider (prompts built from the game state) and a link to the provider's key page as plain text. In web/Vercel mode, hide key fields and show only non-secret options.
**Done when:** a new player can reach a running game in under a minute with or without a key; Test connection reports each failure type correctly against mocked responses; the key never appears in the DOM after saving.

### Step 15.4 — Offline and degraded modes
**Do:** Make the AI mode explicit: **Offline** (utility AI only) and **AI on**. Show the current mode and the last error in the HUD. Let the player switch mid-game from settings. Handle a missing key, a rejected key, rate limits and network loss by dropping to Offline for that call and carrying on. Never block the menu or the game on the network.
**Done when:** a 7-day headless run with no key and no network completes normally; switching modes mid-run does not break the sim; a rejected key shows one clear message, not repeated errors.

### Step 15.5 — Main menu, save slots and Continue
**Do:** Build a main menu: **Continue**, **New Life**, **Load**, **Settings**, **Credits**, **Quit** (Quit only in the desktop app). Save slots show name, in-game date, play time and last-saved time. Autosave once per game-day and on quit or window close. Add a **save format version** and migrations, so a save from an older build still loads. A save from a newer build is refused with a clear message and left untouched. A corrupt save is moved aside to a backup, not deleted. Add export and import of a save file, and delete with confirmation. Saves live in the `Store` (`life_id`), never contain keys. Credits screen lists the asset packs and their licences from the generated licence file.
**Done when:** you can start a life, play, quit, and Continue exactly where you left off; a v1 test save migrates to the current version; corrupt and future-version saves are handled without crashing; tests cover migration and slot operations.

### Step 15.6 — Electron shell
**Do:** Create `/desktop` with the main process, a preload script and the window. The main process hosts the same `/server` handlers (no copies), keeps the local SQLite file in the user's app-data folder, and exposes only the IPC channels the game needs (typed, with validated inputs). If the local SQLite library is a native module, rebuild it for Electron and document the command. Rules for the window: single-instance lock, external links open in the default browser, no navigation to remote pages, a strict Content Security Policy, remembered window size and position, fullscreen toggle. Add `npm run desktop:dev` (runs the client dev server inside Electron) and `npm run desktop:start` (runs the built client).
**Done when:** the game runs inside the Electron window with the same behaviour as the web version, saves persist across restarts, and the LLM call path goes renderer to main process to provider.

### Step 15.7 — Security check
**Do:** Verify and document: `contextIsolation` on, `nodeIntegration` off, `sandbox` on, IPC inputs validated, no `remote` module, no `eval`, CSP enforced. Add `npm run scan:secrets:desktop` that unpacks or inspects the packaged app output and fails if it finds any key-like string, any `.env` file, any developer token, or any source map containing secrets. Add a test that the renderer's global scope exposes no key, and that logs and error reports redact secrets.
**Done when:** the scan passes on a fresh build, the renderer test passes, and a deliberately planted fake key in a test build is detected by the scan.

### Step 15.8 — Graphics settings and performance
**Do:** Persist the quality preset (Low, Medium, High), a frame-rate cap, vsync, and window or fullscreen in player settings. Investigate how Electron chooses a GPU on laptops with two GPUs and what the supported way to prefer the dedicated one is (check Electron's current docs and report what you found; do not guess flags). Measure fps and draw calls in the desktop window and in the browser on the same scene and camera, and record both in `PROGRESS.md`.
**Done when:** settings persist across restarts and a short report compares desktop and browser performance honestly.

### Step 15.9 — Packaging
**Do:** Configure `electron-builder` for Windows: an installer (NSIS) and a portable zip. Include `assets/models/` and the built client; exclude `assets/raw/`, tests, `.env`, scripts and source maps. Generate `THIRD_PARTY_LICENSES.txt` from the asset packs' licence files and dependency licences. Version comes from `package.json`. Add `npm run desktop:build`. Report the installer size. Do not sign the build, and document the Windows SmartScreen warning for unsigned apps.
**Done when:** `npm run desktop:build` produces an installer and a portable zip; the packaged app launches with `--smoke` (a flag that opens the main menu, checks the Store and exits with code 0); `npm run scan:secrets:desktop` passes on the output.

### Step 15.10 — Clean-install test plan
**Do:** Write `TESTING_DESKTOP.md` with a checklist the owner follows on a clean Windows user account or virtual machine: install, first-run wizard, play offline, add a key and press Test connection, AI on, save and quit, Continue, export and import a save, change quality settings, uninstall (and whether saves remain), reinstall. Run everything that can be automated yourself, and say plainly what only the owner can verify.
**Done when:** the checklist exists and every automatable item has been run and reported.

### Step 15.11 — Distribution documents
**Do:** Add to `README.md` and a new `DISTRIBUTION.md`: system requirements, how players get a free key (name the providers by site, no affiliate links), a privacy statement (what is sent to the provider, that the key stays on the player's machine, that no telemetry is collected), the credits and licence list, version and changelog format, known issues, file names, and SHA-256 checksums for the installer and zip. Add a checklist for publishing on itch.io or GitHub Releases for the owner. **Do not upload or publish anything.**
**Done when:** the documents exist and the checksums are generated by a script, `npm run desktop:checksums`.

### Step 15.12 — Final report
**Do:** Send a notify message summarising what exists, installer size, performance comparison, known issues, and ideas (Mac and Linux builds, code signing, auto-update, a hosted proxy). Tag the commit `desktop-release-candidate`.
**Done when:** the owner receives the message. **STOP.** The owner tests and distributes.