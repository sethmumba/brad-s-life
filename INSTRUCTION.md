# instruction.md — Build LifeSim, one small step at a time

**Read `CLAUDE.md` and `world.md` first.** Then follow these steps in order.

## How to use this file

- Do **one step at a time**. Never combine steps or jump ahead.
- After every step, follow the protocol in `CLAUDE.md` §8: run the checks, update `PROGRESS.md`, commit, run `node scripts/notify.mjs "<message>"`, then **STOP and wait** for the owner to say "next".
- Each step has **Do** (what to build) and **Done when** (the checks that must pass).
- If a step feels too big, split it into smaller sub-steps and tell the owner.
- Keep everything matching `world.md`. Low-poly, fast, good-looking.

## Git and deployment rules (apply to every step)

- **Never deploy.** Do not run the `vercel` CLI, do not link or create a Vercel project, and do not install Vercel's GitHub app or tokens. The owner deploys through Vercel's GitHub integration, so every push to GitHub can trigger a live deployment.
- **Never run `git push`** unless the owner explicitly asks in that message. Commit locally only. The owner pushes.
- **Never merge into or commit directly on `main`.** Work on the `dev` branch (create it if it does not exist). The owner merges `dev` into `main` to publish.
- Never print, request or store deployment tokens, API keys or database tokens. If a step needs one, tell the owner what to set and where, then continue with a local fallback.

---

# PHASE 0 — Project setup

### Step 0.1 — Repo and folders
**Do:** Create the folder structure from `CLAUDE.md` §3. Add `.gitignore` (include `.env`, `node_modules`, `*.sqlite`, `dist`). Create empty `PROGRESS.md`, `DECISIONS.md`, `BACKLOG.md`. Init git.
**Done when:** folders exist, first commit made.

### Step 0.2 — Tooling
**Do:** Set up a TypeScript workspace (strict mode), Vite for `/client`, Vitest for tests, ESLint + Prettier. Add npm scripts: `dev`, `build`, `test`, `lint`, `sim:headless`.
**Done when:** `npm run build` and `npm test` pass with a trivial test.

### Step 0.3 — Environment file
**Do:** Create `.env.example` from `CLAUDE.md` §7. Add a small config loader in `/server` that reads env vars and fails with a clear message if required ones are missing.
**Done when:** loader works; `.env` is git-ignored; no secrets in the repo.

### Step 0.4 — Notification script
**Do:** Write `scripts/notify.mjs` that takes a message argument and sends an email using `nodemailer` and the `SMTP_*` and `NOTIFY_TO` env vars. If SMTP is not configured, print the message and append it to `notifications.log` instead, and exit 0. Never print credentials.
**Done when:** `node scripts/notify.mjs "test"` prints or sends the message successfully.

> From now on, every step ends by running this script and stopping.

---

# PHASE 1 — Skeleton (render + clock)

### Step 1.1 — Blank Three.js scene
**Do:** In `/client`, create a Vite page with a Three.js renderer, a scene, a perspective camera, and a render loop.
**Done when:** `npm run dev` shows a coloured sky background with no errors.

### Step 1.2 — Ground and light
**Do:** Add a flat ground plane (green), one hemisphere light, one directional sun, and soft fog matching the sky colour.
**Done when:** the ground is lit and fades into fog at a distance.

### Step 1.3 — Stats overlay
**Do:** Add an on-screen panel showing FPS, draw calls, and triangle count (from `renderer.info`).
**Done when:** values update live.

### Step 1.4 — Capsule character
**Do:** Add a capsule "person" standing on the ground with a simple colour.
**Done when:** it is visible and stays on the ground.

### Step 1.5 — Camera controls
**Do:** Implement a smooth third-person follow camera with zoom, plus a free-fly camera toggled by a key. Add a top-down view toggle.
**Done when:** all three camera modes work and switch cleanly.

### Step 1.6 — Sim clock (in `/sim`, no Three.js)
**Do:** Create `SimClock` with game time, day, weekday, season, and speed control (pause, 1×, 2×, 5×, 20×). Use a fixed timestep (5-10 ticks per second). Add tests.
**Done when:** tests pass; clock runs headless in Node.

### Step 1.7 — Sim worker and render interpolation
**Do:** Run the sim in a Web Worker. Send the character's state to the client each tick. Render at 60 fps by interpolating between the last two states.
**Done when:** the capsule moves smoothly even when the sim runs at 5 ticks/s.

### Step 1.8 — Clock HUD
**Do:** Show date, time, weekday, and speed buttons in the UI. Drive the sun angle and sky colour from game time (day/night cycle).
**Done when:** the sky changes through dawn, day, dusk, night as time passes.

---

# PHASE 2 — Movement

### Step 2.1 — Graph data model
**Do:** In `/sim`, define a `Graph` (nodes with positions, edges with cost and type) used for both pedestrian and road networks. Add tests.
**Done when:** tests for adding nodes, edges, and neighbours pass.

### Step 2.2 — A* pathfinding
**Do:** Implement A* on the graph. Test it on several small graphs, including unreachable targets.
**Done when:** tests pass, including edge cases.

### Step 2.3 — Tiny test map
**Do:** Create a small hand-made map: 3 roads, sidewalks along them, a few intersections. Render the ground, roads (dark grey) and sidewalks (light grey) as simple meshes.
**Done when:** the map is visible, with a debug toggle that draws the graph.

### Step 2.4 — Walking
**Do:** Make the character walk along a path between two chosen nodes at walking speed. Face the direction of travel.
**Done when:** the character walks from A to B smoothly, on the sidewalk.

### Step 2.5 — Click to move
**Do:** Click on the ground; the character walks to the nearest graph node.
**Done when:** repeated clicks reroute correctly.

### Step 2.6 — Basic walk animation
**Do:** Add a simple procedural animation (leg and arm swing, or bobbing) on the capsule person. Keep it very cheap.
**Done when:** idle and walk look different.

---

# PHASE 3 — Needs and smart objects (no LLM yet)

### Step 3.1 — Needs model
**Do:** Create the needs from `world.md` §4 (hunger, energy, hygiene, social, fun, bladder, stress, mood, health, money). They tick over game time. Add tests for decay rates.
**Done when:** headless run shows needs changing realistically over a simulated day.

### Step 3.2 — Smart object model
**Do:** Define `SmartObject` (`id`, `type`, `position`, `offers`, `use_time`, `effects`, `capacity`). Add a registry with lookup by offer and by distance.
**Done when:** tests pass for "find nearest object offering food".

### Step 3.3 — First house
**Do:** Build one house with a floor, walls, a door, a bed, a fridge, a shower, a sofa as low-poly boxes. Register them as smart objects.
**Done when:** the house renders and objects appear in the registry.

### Step 3.4 — Action system
**Do:** Create the fixed action list (`go_to`, `eat`, `sleep`, `shower`, `use_toilet`, `relax`, `work`, `talk_to`, `drive_to`, `buy`, `wait`). Each action has start, update, finish, and effects on needs.
**Done when:** the character can execute each action headless in tests.

### Step 3.5 — Utility AI
**Do:** Implement the utility AI that scores actions by need urgency, distance, and time of day, and picks the best. Add the action queue.
**Done when:** headless test: starting hungry and tired, the character eats and sleeps sensibly over 24 game hours.

### Step 3.6 — Visual actions
**Do:** In the client, show the character walking to the fridge, standing, eating (simple pose or bar), walking to the bed, lying down. Show the current action text above the character.
**Done when:** you can watch the character look after itself in the house.

### Step 3.7 — Needs panel and life log
**Do:** Add a needs bars panel and a scrolling life log ("08:12 — Alex is hungry, goes to the kitchen").
**Done when:** the log reads sensibly over a full day.

---

# PHASE 4 — Places and schedules

### Step 4.1 — Location graph
**Do:** Implement `Location` nodes with opening hours, roles, entrances, and smart object lists. Add `isOpen(time)`.
**Done when:** tests cover opening-hours edge cases (midnight, weekends).

### Step 4.2 — Workplace
**Do:** Add the office (desk, coffee machine, meeting room) and the `work` action that earns money on weekdays 09:00-17:00.
**Done when:** the character walks to work, works, and gets paid, headless and visually.

### Step 4.3 — Shop
**Do:** Add the supermarket with shelves and a till. Add food stock at home. The character buys food when stock is low and the shop is open.
**Done when:** the character runs out of food, shops, and cooks, in a headless test.

### Step 4.4 — Schedule support
**Do:** Add a `Schedule` object (time blocks) that the utility AI considers as strong preferences, not hard rules.
**Done when:** a default weekday routine (wake 07:00, work 09:00-17:00, home 18:00, sleep 23:00) appears naturally.

### Step 4.5 — Money and bills
**Do:** Add salary, grocery cost, rent due on the 1st, and consequences for low money (stress up).
**Done when:** a 30-day headless run shows a believable money curve.

### Step 4.6 — Weekend behaviour
**Do:** Add weekend routines (park walk, shopping, friend visit placeholder, rest).
**Done when:** weekends differ visibly from weekdays.

### Step 4.7 — Mini town layout
**Do:** Build the first version of the town centre and residential district from `world.md` §2 using boxes: houses, shops, office, park, school, clinic, with roads and sidewalks. Use instancing for repeated buildings.
**Done when:** the character can walk between home, work, shop, and park, at 60 fps.

---

# PHASE 5 — Vehicles (basic)

### Step 5.1 — Lane graph
**Do:** Build the road lane graph (directional lanes, intersections, speed limits) separate from the pedestrian graph.
**Done when:** debug view shows lanes with arrows.

### Step 5.2 — Cars follow lanes
**Do:** Add 10 AI cars as instanced meshes driving random routes, keeping distance from the car in front.
**Done when:** cars loop around without crashing or stopping.

### Step 5.3 — Traffic lights and crossings
**Do:** Add traffic lights on main junctions and zebra crossings. Cars stop on red; pedestrians cross on green.
**Done when:** no car runs a red light in a 10-minute run.

### Step 5.4 — Player car
**Do:** Give the character a car in the driveway. Add `drive_to`: the character walks to the car, drives along the lane graph, parks, and gets out.
**Done when:** the character commutes by car to work.

### Step 5.5 — Bus line
**Do:** Add one bus on a loop with timetable and stops. The character can use it via `take_bus`.
**Done when:** the character sometimes takes the bus when the car is unavailable.

---

# PHASE 6 — LLM brain v1

### Step 6.1 — LLM client interface
**Do:** In `/mind`, define `LLMClient` (`complete(messages, options)`) with timeout, retry with backoff, and error types. Implement a **MockLLM** that returns canned JSON for tests.
**Done when:** unit tests pass using the mock.

### Step 6.2 — LLM proxy (serverless-ready) and access password
**Do:** In `/server`, write the LLM proxy as a plain request handler that works both under a local dev server and as a Vercel serverless function (`/api/llm`). Use `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`. Follow `CLAUDE.md` §7b exactly, and keep all provider-specific code in ONE adapter file:
- OpenAI-compatible `POST {LLM_BASE_URL}/chat/completions`, Bearer auth, model `deepseek-v4.1-flash-free`.
- JSON mode is not documented: prompt for strict JSON and validate it ourselves.
- This is a private, single-user app, so cap parallel calls with a queue in the client mind layer (`LLM_MAX_CONCURRENT`, provider max is 5). Serverless instances do not share memory, so nothing on the server may depend on in-memory state for correctness.
- Handle `429 session_limit_reached` (wait, retry), `429 daily_quota_exceeded` (fallback AI until `reset_at`), `503` (retry after `Retry-After`), `502` (retry).
- Keep `LLM_TIMEOUT_MS` below the serverless function time limit (check Vercel's current limits for the owner's plan and note it in `DECISIONS.md`). A timeout means fallback AI.
- Read the `x-quota-remaining` header on every response and keep it for the cost log (Step 6.3).
- **Access control:** every `/api/*` route requires the password in the env var `APP_ACCESS_PASSWORD`, sent in the `x-app-password` header and compared in constant time. The client asks for it once per session and does not store it permanently. Wrong or missing password returns 401. Add the variable (empty) to `.env.example`.
- Best-effort rate limiting per IP plus a daily call cap. Never log the API key or the password.
**Done when:** a curl request through the proxy returns a model reply only with the correct password, simulated 429/503/502 errors are handled in tests, and neither the key nor the password appears in client code or logs. If the real API behaves differently from the docs, tell the owner what you found.

### Step 6.3 — Store interface and cost log
**Do:** Create a `Store` interface in `/server` for everything that must persist (cost log, memories, relationships, saves). Give it two implementations behind the same interface: a **local SQLite file** for development, and **Turso (libSQL)** for production. Choose automatically: if `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are set use Turso, otherwise use the local file. Rules:
- Every table has a `life_id` column, so a new life never mixes with an old one.
- Add a small migration system that runs the same migrations on both.
- Queries must use indexes and `LIMIT` (Turso counts rows scanned, so a full table scan is expensive). Batch writes.
- No feature may depend on in-memory server state.
- If the Store is unreachable or over its free limit, the game keeps running: the browser keeps a queue of unsaved records, retries later, and the debug UI shows a "store offline" flag.
- Run the same store tests against both implementations. The Turso run uses a throwaway test database and is skipped when the env vars are missing.
- Add `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` (empty) to `.env.example`. They are server-only and must never use a `VITE_` prefix.

Then log every LLM call (timestamp, tokens in/out, latency, estimated cost, quota remaining, success/fail) through the Store. Add an endpoint and a small UI panel.
**Done when:** the panel shows calls per game-hour and average latency, store tests pass locally, and pulling the Store away does not freeze or crash the game.

### Step 6.4 — Action schema and validator
**Do:** Define the JSON schema for LLM actions using the fixed action list. Write a validator that checks action names, target IDs exist, times are sane, and plans don't overlap. Test with many bad inputs.
**Done when:** invalid or hallucinated outputs are always rejected, with reasons.

### Step 6.5 — Prompt builder
**Do:** Build the prompt: personality + life goals block, current state (time, location, needs, money), nearby smart objects and open places, and the allowed action list. Keep it short.
**Done when:** a printed prompt is under ~1500 tokens and readable.

### Step 6.6 — Day planner
**Do:** Once per game-morning, ask the LLM for a day plan (time blocks with actions and target IDs). Run it asynchronously in the mind layer. Validate. If it fails or times out, use the default schedule.
**Done when:** with the real LLM, the character follows an LLM-written plan; with the LLM off, it still lives normally.

### Step 6.7 — Trigger-based decisions
**Do:** Call the LLM only on triggers (need crosses a threshold, unexpected event, plan blocked, someone speaks). Enforce `LLM_CALL_BUDGET_PER_GAME_HOUR` and a cache for repeated situations.
**Done when:** the budget is never exceeded in a 3-day run.

### Step 6.8 — Fallback guarantee
**Do:** Add a watchdog: if an LLM request takes too long or errors, use the utility AI immediately. Show a "fallback used" flag in the debug UI.
**Done when:** disconnecting the network does not freeze or break anything.

### Step 6.9 — Brain inspector
**Do:** Add the panel from `world.md` §12: drives, plan, last prompt, last response, fallback flag.
**Done when:** you can see exactly why the character did something.

---

# PHASE 7 — Memory and reflection

### Step 7.1 — Memory store
**Do:** Create the memory table through the `Store` (text, timestamp, importance 1-10, type, related people/places, `life_id`) with indexes on (`life_id`, timestamp) and (`life_id`, importance). Add batched save and limited query functions with tests. The browser collects new memories and sends them in batches (about once per game-hour), keeps a local cache of recent memories, and queues and retries failed saves.
**Done when:** tests pass for insert and query on the local store, and a failed save is retried without losing memories.

### Step 7.2 — Event to memory
**Do:** Turn notable sim events (arguments, bills, meals with friends, breakdowns) into memories with importance scores.
**Done when:** a day of play produces a sensible memory list.

### Step 7.3 — Retrieval
**Do:** Retrieve the top ~10 memories ranked by recency + importance + relevance (keyword matching; the provider has no documented embeddings endpoint). Scan only a limited candidate set (for example the most recent 200 plus the 100 most important, using the indexes), never the whole table, and score them in code. Add tests.
**Done when:** relevant memories are returned for sample situations.

### Step 7.4 — Memories in prompts
**Do:** Include retrieved memories in the prompt builder.
**Done when:** the inspector shows memories in the prompt, and the character's choices reference them.

### Step 7.5 — Nightly reflection
**Do:** Each night, ask the LLM to summarise the day into 1-3 higher-level beliefs (e.g. "I'm falling behind on rent"). Save as high-importance memories. Fall back to no reflection if the LLM fails.
**Done when:** after 3 simulated days, reflections appear and influence behaviour.

### Step 7.6 — Save / load / seed
**Do:** Add save/load of sim state and memories, stored in the `Store` (keyed by `life_id`, so saves live in the hosted database in production and survive clearing the browser), with a local browser backup copy. Add seeded new games (a new game creates a new `life_id`) and a headless fast-forward command.
**Done when:** the same seed gives the same first day (with the LLM off), and a saved game resumes identically from the local store and from a copy loaded back from the database.

---

# PHASE 8 — Other people

### Step 8.1 — NPC model
**Do:** Create Tier-2 NPCs with data (name, job, home, schedule, personality), simple needs, and the utility AI. Start with 3: mother, best friend, boss.
**Done when:** each NPC lives their own day headless.

### Step 8.2 — NPC visuals
**Do:** Render NPCs with differently coloured capsule people and name labels on hover.
**Done when:** you can watch NPCs go about their day.

### Step 8.3 — Relationships
**Do:** Add relationship scores and notes through the `Store` (with `life_id`), updated by interactions.
**Done when:** relationship values change after interactions in tests.

### Step 8.4 — Encounters
**Do:** When the character and an NPC are near each other and free, trigger an encounter.
**Done when:** encounters happen naturally (at work, in the cafe, at home).

### Step 8.5 — LLM dialogue
**Do:** Use the LLM for short conversations (2-6 lines) with the NPC's personality and relationship in the prompt; store as memories; show them in a dialogue bubble and the life log. Fall back to canned lines.
**Done when:** conversations are varied and consistent with relationships.

### Step 8.6 — More NPCs
**Do:** Grow to ~12 NPCs from `world.md` §5.
**Done when:** the town has a recognisable social circle, still at 60 fps.

### Step 8.7 — Dog
**Do:** Add Biscuit the dog (follow, wander, needs feeding and walking).
**Done when:** the walk-the-dog routine works.

---

# PHASE 9 — Crowds, animals, world life

### Step 9.1 — Location-level simulation
**Do:** Simulate far-away agents as "N people at location X" and materialize them near the camera.
**Done when:** walking toward a shop shows people appearing; they vanish when you leave.

### Step 9.2 — Pedestrian crowds
**Do:** Add Tier-3 pedestrians (instanced, simple walk) on the pedestrian graph with roles and schedules.
**Done when:** the streets look alive at 60 fps.

### Step 9.3 — Traffic scale-up
**Do:** Grow cars to 40-80 with density tied to time of day (rush hour).
**Done when:** the morning commute is visibly busier than 14:00.

### Step 9.4 — Animals
**Do:** Add Tier-4 animals (birds, ducks, cats, deer) as state machines and instanced meshes.
**Done when:** animals wander, graze, and flee.

### Step 9.5 — Weather
**Do:** Add rain, fog, snow with sky, fog density, and particle changes, and effects on behaviour.
**Done when:** weather changes the look and the crowd.

### Step 9.6 — Night life and details
**Do:** Add streetlights, window lights at dusk, closed shops at night, bars open late.
**Done when:** the town looks different at 22:00.

---

# PHASE 10 — Full world

### Step 10.1 — Farmland
**Do:** Add farms, fields with seasonal stages, barns, tractors, and farm animals with feeding schedules.
**Done when:** the north looks like working farms; a farmer sells at the market.

### Step 10.2 — School
**Do:** Add the school campus, students, teachers, bell schedule, and school bus.
**Done when:** the school fills and empties on weekdays.

### Step 10.3 — Airport
**Do:** Add the airport, terminal, planes on a timetable, passengers, staff, and taxis. Add `fly` as an occasional character activity.
**Done when:** planes land and depart on schedule; the character can visit the terminal.

### Step 10.4 — Town services
**Do:** Add clinic (healing), bank, gym, cafe, library, cinema, post office, police and fire stations with smart objects.
**Done when:** the character uses at least 5 different services in a week.

### Step 10.5 — Hills, forest, river
**Do:** Add the hills, trees (instanced), hiking trail, river, bridge, and wild animals.
**Done when:** the character can go hiking at the weekend.

### Step 10.6 — Events and surprises
**Do:** Add seeded random events (car breakdown, surprise bill, sick day, visitors, power cut) that trigger LLM decisions.
**Done when:** events happen occasionally and the character reacts sensibly.

### Step 10.7 — Seasons and calendar events
**Do:** Add seasons (colours, crops, snow), the Saturday market, school holidays, a winter festival.
**Done when:** a full year runs headless without errors.

---

# PHASE 11 — Interiors and polish

### Step 11.1 — Detailed home
**Do:** Make the character's home properly lived-in (rooms, furniture, posters, plants) with load-on-demand interiors.
**Done when:** the home feels personal and costs nothing when you're far away.

### Step 11.2 — Workplace interior
**Do:** Detail the office (desks, meeting room, coffee area) and coworkers sitting at desks.
**Done when:** a work scene looks believable.

### Step 11.3 — Better character models and animations
**Do:** Replace capsules with low-poly humans (tinted variations). Add idle, walk, sit, sleep, eat, talk, drive animations. Use instancing and vertex-animation textures for crowds.
**Done when:** people look human at low cost.

### Step 11.4 — Click-to-inspect and UI polish
**Do:** Click any person, car, animal, building to see info. Add a minimap and a clean HUD.
**Done when:** the UI feels finished.

### Step 11.5 — Sound (optional)
**Do:** Add small looped ambient audio (birds, traffic, rain) with volume by distance.
**Done when:** the world has atmosphere; a mute toggle exists.

---

# PHASE 12 — Performance pass

### Step 12.1 — Profile
**Do:** Profile draw calls, triangles, sim tick time, memory, and LLM spend. Write findings in `PROGRESS.md`.
**Done when:** a baseline report exists.

### Step 12.2 — Chunk streaming and LOD
**Do:** Implement chunks of ~100 m with load/unload by distance, and LOD for buildings, trees, and people.
**Done when:** draw calls stay under ~300 anywhere on the map.

### Step 12.3 — Instancing audit
**Do:** Make sure every repeated object is instanced; merge static geometry; reduce materials to under 15 and use a texture atlas.
**Done when:** the numbers are met.

### Step 12.4 — Shadows, fog, quality levels
**Do:** Shadows only near the camera; implement Low / Medium / High presets.
**Done when:** Low runs at a steady 60 fps on a mid-range laptop.

### Step 12.5 — Sim and mind optimisation
**Do:** Reduce sim cost for far-away agents; tune the LLM call budget, prompt size, and caching.
**Done when:** a 30-day headless run is fast and cheap.

---

# PHASE 13 — Release

### Step 13.1 — Long-run stability test
**Do:** Run a 90-day headless sim and a 1-hour live session. Fix crashes, leaks, and stuck agents.
**Done when:** no crashes, no memory growth, no stuck character.

### Step 13.2 — Documentation
**Do:** Finish `README.md` (install, env setup, run, test, controls, architecture diagram) and tidy `DECISIONS.md` and `BACKLOG.md`.
**Done when:** a new person can run the project from the README alone.

### Step 13.3 — Build and package
**Do:** Create a production build and a simple start script for the server + client. The API handlers must be the same code locally and on Vercel (no separate copies).
**Done when:** `npm run build && npm start` runs the whole app.

### Step 13.4 — Prepare for Vercel (owner deploys via GitHub)
**Do:** Make the repo ready for the owner to import into Vercel from GitHub, with automatic deploys on every push. **You do not deploy, do not use the Vercel CLI, do not push, and do not handle secrets** (see "Git and deployment rules"). Your job:
- **API routes:** Vercel looks for serverless functions in a root `/api` folder. Add thin wrappers there (for example `api/llm.ts`, `api/memories.ts`, `api/saves.ts`) that import the real handlers from `/server`. No logic is duplicated: the local dev server and the Vercel functions must call the same handlers.
- **Build settings:** the Vite root is `client/`, so work out the exact **Build Command** and **Output Directory** the owner must enter in Vercel (and set `build.outDir` in `vite.config.ts` to match). Add a `vercel.json` only if something cannot be set in the dashboard.
- **Environment variables:** list every variable the owner must set in the Vercel dashboard: `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, `LLM_MAX_CONCURRENT`, `LLM_MAX_OUTPUT_TOKENS`, `LLM_TIMEOUT_MS`, `LLM_RETRIES`, `LLM_CALL_BUDGET_PER_GAME_HOUR`, `LLM_DAILY_TOKEN_SOFT_LIMIT`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `APP_ACCESS_PASSWORD`. None may start with `VITE_`. `SMTP_*` and `NOTIFY_*` are local-only and not needed on Vercel. Explain that Vercel keeps separate values for Production and Preview, and recommend a **separate Turso database for Preview** so test runs never touch the real life.
- **Turso:** write a setup guide (create the database and an auth token, then run the migrations) and a script, `npm run db:migrate`, that the owner runs against Turso with their own environment variables.
- **Git hygiene:** make sure `.env`, `.env.local`, `.vercel/` and `assets/raw/` are in `.gitignore`, and that `assets/models/` is tracked.
- **Branches:** document the workflow in `README.md`: work happens on `dev`; Vercel makes a preview deployment for each pushed branch; merging `dev` into `main` publishes to production; recommend turning on Vercel's Deployment Protection (or Password Protection) for previews, and keeping the in-app password for production.
- **Bundle scan:** add `npm run scan:secrets` that searches the built client bundle (`dist/` or the configured output folder) for the LLM key, the Turso token and the app password (by their known prefixes and variable names) and fails if any is found. Run it as part of the build script.
- **Assets:** confirm the production build loads models only from `assets/models/` and never from `assets/raw/`.
- **Smoke test:** add `npm run smoke -- <url>` that the owner can run against a deployed URL: wrong password gives 401, right password gives an LLM reply, a memory written through the API can be read back from Turso, and a save can be loaded.
**Done when:** the local build passes, `npm run scan:secrets` passes, the README has step-by-step instructions for connecting the GitHub repo to Vercel (import the repo, framework preset, build command, output directory, environment variables, production branch `main`), and the smoke script exists. Then send a notify message telling the owner exactly what to do (push `dev`, merge to `main`, import the repo in Vercel, set the variables, run the migrations, run the smoke test) and **STOP**. The owner does the deployment.

### Step 13.5 — Core build report
**Do:** Send a notify message summarising what exists, known issues, and ideas for next versions. State clearly that the core build is complete and that **Phase 14 (visual upgrade) has NOT been started**. Tag the commit `core-complete`.
**Done when:** the owner receives the message. **STOP.** Do not begin Phase 14 until the owner says so AND has put the asset packs in `assets/raw/` (see Phase 14 preflight).


---

# PHASE 14 — Visual upgrade (realistic town, done AFTER everything works)

**Goal:** turn the box-built prototype into a believable town: real-looking houses, roads with markings and crossings, utility poles and power lines, streetlights, street furniture, trees, proper vehicles and people. All of it without changing how the simulation works.

## Rules for the whole phase (read before every Phase 14 step)

1. **Visuals are skins over sim data** (`CLAUDE.md`, "Visuals are skins over sim data"). Building footprints, entrances, smart object positions and road/lane geometry live in sim data files. The renderer reads that data and draws it. Never put gameplay data inside a model. Every visual asset must be replaceable without changing `/sim` or `/mind`.
2. **Do not edit `/sim` or `/mind` logic in this phase.** If a visual needs a new data field (for example a pole position), add it to a data file, tell the owner, and keep behaviour identical. If a change to `/sim` or `/mind` seems unavoidable, stop and send a `BLOCKED:` notification.
3. **The sim tests must pass unchanged after every step.** Run `npm test` each time. Never edit a sim test to make it pass.
4. **Assets are downloaded by the owner, never by you.** Do not fetch packs from the internet. Use only what is in `assets/raw/`. Only CC0 or public-domain assets are allowed.
5. **Always keep a fallback.** If a model is missing or fails to load, draw the old box skin. The app must never crash because an asset is absent.
6. **Performance budget still applies:** under ~300 draw calls, under ~15 materials, one shared texture atlas, instancing for everything repeated, 60 fps on the Low preset. Check after every step that adds visuals and write the numbers in `PROGRESS.md`.
7. **Realism comes from cheap tricks:** good silhouettes (roof overhangs, window recesses, trims), baked ambient occlusion in vertex colours, a consistent palette, subtle colour variation per instance, and small details (poles, wires, markings, signs). Not from heavy geometry.
8. **Variation must be deterministic** (seeded), so the same seed gives the same town.
9. Pack names and layouts change over time: if a pack differs from what a step expects, adapt and record what you found in `DECISIONS.md`.
10. **`assets/raw/` is the source only. The game must never load from it.** `assets/raw/` is git-ignored, so a fresh clone does not have it. Step 14.3 builds an import script (`scripts/import-assets.mjs`) that selects, optimises and copies only the models the game needs into `assets/models/` (tracked in git), together with each pack's licence file. `assets/models/` must never be ignored. A fresh clone with `assets/raw/` missing must still run with the full visuals. Never reference a path under `assets/raw/` from client, sim, mind or server code.

## Asset checklist for the owner (download before Step 14.1)

Download the **glTF / GLB** version of each pack and unzip it into `assets/raw/`. Check that each pack's page says **CC0**.

1. Houses and low buildings: Kenney "City Kit (Suburban)".
2. Shops and offices: Kenney "City Kit (Commercial)".
3. Roads (optional, roads can be built in code): Kenney "City Kit (Roads)".
4. Vehicles: Kenney "Car Kit".
5. Trees and plants: Kenney "Nature Kit".
6. People (optional): Kenney "Animated Characters Protagonists" (CC0, stylised cartoon look, small number of characters, check it has glTF/GLB and idle/walk animations). If it is missing or unsuitable, Step 14.20 builds simple low-poly people in code instead. Skip characters that look like costumes (for example the cyborg).

Farm buildings, animals and airport pieces are optional extras and can be added later. Anything not covered by a pack is built in code.

---

### Step 14.1 — Preflight
**Do:** Check that `assets/raw/` exists and contains the packs. If it is empty or a pack is missing, send a `BLOCKED:` notification listing what is missing and **STOP**. Otherwise: confirm `assets/raw/` is in `.gitignore` and that `assets/models/` is NOT ignored (check with `git check-ignore -v`); create a git tag `pre-visual-upgrade`; record each pack's name, source URL and licence in `DECISIONS.md`; record a baseline (draw calls, triangles, fps, a seeded 7-day headless sim output hash) in `PROGRESS.md`.
**Done when:** the baseline is recorded, the tag exists, and licences are logged.

### Step 14.2 — Data contract audit
**Do:** List every piece of sim data the visuals depend on: building footprints, entrance positions, smart object positions, road and lane geometry, pedestrian graph, parking spots. Write them down in `sim/data/CONTRACT.md`. Add a test (in `/tests`) that fails if any building has no footprint or entrance, or any smart object has no position. No visual changes.
**Done when:** the contract file exists and the new test passes.

### Step 14.3 — Asset import, loader and fallback
**Do:** First build `scripts/import-assets.mjs` (add an npm script `assets:import`). It reads `assets/raw/`, picks only the models listed in an import manifest (`assets/import-manifest.json`, which maps asset ids to source files), strips unused parts, and copies the result into `assets/models/` along with each pack's licence file. The manifest and `assets/models/` are tracked in git. Then, in `/client`, build a GLB loader that loads **only from `assets/models/`**, and an asset registry (asset id → file, scale, pivot, collision size). Add an instancing helper. If an asset is missing, return the old box skin. Make a test scene that shows each loaded asset on a grid.
**Done when:** the test scene shows the assets; deleting one asset makes it fall back to a box without errors; and with `assets/raw/` temporarily renamed, the app still starts and shows every imported model.

### Step 14.4 — Palette, atlas, and style guide
**Do:** Define one palette for the whole town and one accent colour per district. Merge textures into a single atlas (≤ 2048 px) and unify materials. Write a short `STYLE.md` (palette, polygon budgets per object type, naming).
**Done when:** the test scene shows packs from different sources looking consistent, with fewer than 15 materials.

### Step 14.5 — Road surface and markings
**Do:** Render roads with an asphalt look (slight colour variation and wear patches), curbs, dashed centre lines, solid edge lines, stop lines, and different widths for highway, main road and residential street. Generate everything from the lane graph data. Use merged geometry and decals, not many small meshes.
**Done when:** roads look like real roads from the follow camera and from above, and the lane graph overlay still lines up with the markings.

### Step 14.6 — Intersections and crossings
**Do:** Build proper junction shapes (rounded corners, curb radii), zebra crossings placed where the pedestrian graph crosses roads, manhole covers and drain grates, and roundabout or T-junction variants if the layout has them.
**Done when:** every junction looks correct and pedestrians cross exactly on the drawn crossings.

### Step 14.7 — Sidewalks and ground
**Do:** Add paved sidewalks with a tile pattern, curb ramps at crossings, grass verges, driveways, gravel and dirt for farm tracks, and subtle ground colour variation by district.
**Done when:** the ground no longer looks like one flat green plane and walking paths match the visuals.

### Step 14.8 — Houses: import and align
**Do:** Replace the box houses with models from the suburban pack. Each model must fit its sim footprint, and its door must sit on the sim entrance position. Add a test or debug overlay that checks door alignment for every house.
**Done when:** all houses are real models, doors line up with the sim entrances, and the character still walks in and out correctly.

### Step 14.9 — Houses: variety, gardens, fences
**Do:** Use 5-6 house styles with colour variants, roof variants, garages, porches and chimneys, chosen deterministically by seed. Add front gardens, lawns, driveways, fences and hedges.
**Done when:** the residential district looks varied but coherent, still instanced and within budget.

### Step 14.10 — Apartments and terraces
**Do:** Add apartment blocks and terraced rows with balconies, entrances and rooftop details.
**Done when:** apartment blocks look like homes for several people and entrances match sim data.

### Step 14.11 — Shops and offices
**Do:** Add shopfronts with glass, awnings and signs (use a small sign atlas or canvas-generated text textures, shared across instances). Give the supermarket, cafe, bakery, pharmacy, bank and others distinct fronts. Make the office park look like an office park.
**Done when:** you can tell each business apart at a glance and entrances match sim data.

### Step 14.12 — Civic buildings
**Do:** Build or import the school, clinic, town hall, police and fire stations, library, cinema and post office with recognisable features (flag poles, red doors, clock tower, signs).
**Done when:** every service building is recognisable and the character can still reach them.

### Step 14.13 — Utility poles
**Do:** Place utility poles along streets by rule (about every 30-40 m, one side of the road, at corners and junctions), with crossarms, insulators and transformers where appropriate. Build the pole from a few merged shapes and instance it. Store pole positions in a data file so they are deterministic.
**Done when:** poles line the streets without blocking doors, crossings, driveways or lanes.

### Step 14.14 — Power lines
**Do:** Draw power lines between poles as sagging curves (catenary) using merged line geometry (target: 1-2 draw calls for the whole town). Add thicker main lines, thinner secondary lines, and service drops from poles to houses and shops. Lines that cross roads must stay high enough for tall vehicles. Add a visible fade with distance.
**Done when:** the town has believable overhead wiring and the draw-call budget is still met.

### Step 14.15 — Streetlights
**Do:** Add streetlights along roads at regular spacing, in two or three styles (residential, main road, highway). At night the lamp glows (emissive only) with a cheap light-pool decal on the ground. Do not use real dynamic lights per lamp.
**Done when:** the town looks lit at night, with no real-time light count increase.

### Step 14.16 — Traffic infrastructure
**Do:** Add traffic light poles and signal heads that show the actual signal state from the sim, road signs (stop, speed limit, pedestrian crossing, one way), bus stops and shelters, bollards, and crash barriers on the highway.
**Done when:** signals visibly match the sim state and the road looks fully equipped.

### Step 14.17 — Street furniture
**Do:** Add benches, bins, mailboxes, fire hydrants, bike racks, planters, fences, dumpsters, newspaper stands and similar props, placed by rule near buildings, bus stops and park paths. All instanced.
**Done when:** streets feel lived-in and props never block paths or doors.

### Step 14.18 — Vegetation
**Do:** Add instanced trees in several species and sizes, hedges, shrubs, flower beds and lawn variation, with a cheap vertex sway for wind and seasonal colour tints (spring, summer, autumn, winter). Detail the park (paths, pond edge, playground).
**Done when:** the town feels green and seasonal changes are visible, within budget.

### Step 14.19 — Vehicles
**Do:** Replace box cars with models from the car pack: hatchback, sedan, SUV, van, pickup, taxi, bus, tractor and emergency vehicles. Keep their size and wheelbase matching the sim's lane and parking data. Add spinning wheels, headlights and tail lights at night, brake lights, colour variants and slight body-colour variation per instance.
**Done when:** traffic looks like real cars, still instanced, and cars still fit lanes and parking spots.

### Step 14.20 — People
**Do:** Replace capsule people with models from the character pack, with idle, walk, sit, sleep, eat, talk and drive animations mapped to sim actions. Use tinted variations (skin, hair, clothes) and instancing for crowds. If Step 11.3 already did part of this, upgrade rather than redo.
**Done when:** the main character and crowds look human and animations match their sim actions, at 60 fps.

### Step 14.21 — Farm and airport detail
**Do:** Add barns, silos, farmhouses, fences, tractors and crop textures for the farms. Add the terminal, control tower, hangar, runway markings, taxiway lights, windsock, planes and airport vehicles. Use packs if available, otherwise build in code.
**Done when:** the north looks like working farms and the south-east looks like a small airport.

### Step 14.22 — Terrain and water
**Do:** Add gentle terrain, hills and a river with a simple animated water look, shoreline, a bridge and a footbridge. Keep the ground **perfectly flat wherever the sim walks or drives**; hills only outside walkable areas, unless a shared height function already exists in sim data. Do not change the pathfinding.
**Done when:** the landscape has shape, and the character, cars and animals still move exactly as before.

### Step 14.23 — Lighting and sky
**Do:** Tune sun colour, ambient light and fog by time of day, with proper sunrise and sunset colours. Add window glow at night (switch an emissive atlas region, do not add lights), lit interiors seen through windows, soft low-poly clouds, and stars at night. Use baked ambient occlusion in vertex colours.
**Done when:** dawn, noon, dusk and night each look distinct and attractive.

### Step 14.24 — Weather visuals
**Do:** Upgrade rain, snow and fog visuals: wet roads (darker, shinier colour shift plus puddle decals), rain streaks, snow cover tint on roofs and ground, fog layers, and umbrellas on people if cheap.
**Done when:** each weather type is clearly different and still holds the frame rate.

### Step 14.25 — District colour pass and small details
**Do:** Apply the per-district accent colours. Add small roof and facade details by seed: chimney smoke, satellite dishes, air-conditioning units, solar panels, antennas, flags, clothes lines, window boxes, shop signs, litter and grass-tuft decals. All instanced or decal-based.
**Done when:** each district has its own character and close-up views reward looking.

### Step 14.26 — Visual performance pass and quality presets
**Do:** Add LOD for buildings, trees and people. Merge static geometry. Re-check chunk streaming. Make the quality presets control visual detail: **Low** (simplified models, fewer small props, no wind sway, shadows only near the camera), **Medium**, **High** (all details). Log draw calls, triangles and fps per preset in `PROGRESS.md`.
**Done when:** Low holds 60 fps on a mid-range laptop and stays under ~300 draw calls anywhere on the map.

### Step 14.27 — Regression and wiring proof
**Do:** Prove the upgrade did not change the simulation: run `npm test` (all sim and mind tests must pass unchanged), run the same seeded 7-day headless sim recorded in Step 14.1 and confirm the output hash is **identical**, and run an automated check that the character can reach every location door without clipping. Also confirm the app starts and looks complete with `assets/raw/` temporarily renamed, and that `git ls-files assets/models` lists the models the game uses. Fix any visual cause of a difference.
**Done when:** tests pass, the hash matches the baseline, every entrance is reachable, and the game runs without `assets/raw/`.

### Step 14.28 — Screenshot tour, docs, and final report
**Do:** Add a camera tour mode that flies through the districts. Update `README.md` (asset list, licences, quality settings), `DECISIONS.md` and `PROGRESS.md`. Tag the commit `visual-upgrade-complete`. Send a final notify message summarising the finished project, performance numbers per preset, known issues and ideas for next versions.
**Done when:** the owner receives the final message. **STOP.**