# DECISIONS.md — Architecture and dependency log

One line per non-obvious decision. Every added dependency gets a one-line reason
(rule 6, `CLAUDE.md` §2).

---

## Step 0.1

- **Folder layout follows `CLAUDE.md` §3 exactly** (`client`, `sim`, `mind`,
  `server`, `assets`, `tests`, `scripts`) so later steps have a fixed home.
- **Empty dirs tracked with `.gitkeep`** because git does not track empty
  directories.
- **`.gitignore` ignores all `.env*` except `.env.example`** to keep secrets out
  of the repo (rule 2). `*.sqlite` ignored so local save/memory DBs never commit.
- **Git history:** an existing `first commit` already existed; step work is
  committed on top of it rather than re-initialising the repo.

## Step 0.2
- **TypeScript** — required by `CLAUDE.md` §4.
- **Vite** — client dev server and bundler, required by §4.
- **Vitest** — test runner, required by §4; shares Vite's transform pipeline so
  `/sim` and `/mind` tests need no extra config.
- **ESLint + `typescript-eslint`** — linting for TS, required by §4.
- **`@eslint/js` + `eslint-config-prettier` + `globals`** — needed to make the
  ESLint 9+ flat config work and to stop ESLint and Prettier fighting.
- **Prettier** — formatting, required by §4.
- **One root `package.json`, no npm workspaces** — the folders are layers, not
  separately published packages; one install and one `node_modules` is simpler
  and keeps `import` paths plain.
- **`tsc --noEmit` + Vite build** — Vite strips types without checking them, so
  a separate type-check pass is what makes "strict mode" real.
- **`erasableSyntaxOnly` + `allowImportingTsExtensions`** — Node 24 runs `.ts`
  files directly, so `/sim` can be executed headless (`sim:headless`) with no
  build step or `tsx` dependency.
- **`vite.config.ts` sets `root: 'client'`** — keeps `index.html` and the
  client entry inside `/client` while npm scripts stay at the repo root.

## Step 0.3

- **`@types/node`** — `server/config.ts` reads `process.env`; TypeScript strict
  mode needs Node's ambient types.
- **Env passed as a parameter, not read directly** — `loadConfig(env)` can be
  unit-tested with a plain object and never imports anything Node-only.
- **Defaults live in the loader, not in callers** — one place matches
  `CLAUDE.md` §7.
- **`--env-file-if-exists=.env`** (Node 24 native) — no `dotenv` dependency; a
  missing `.env` still runs so CI and fresh clones work.
- **Error messages name the variable, never the value** — a bad key must never
  reach logs, keeping rule 2.

## Step 0.4

- **`nodemailer`** — required by `instruction.md` Step 0.4 for the notifier.
- **`@types/nodemailer`** — TypeScript types for the above.
- **`process.loadEnvFile` instead of `dotenv`** — Node 24 native, no dependency.
- **SMTP failure falls back to `notifications.log`** — the protocol step 6 of
  `CLAUDE.md` §8 must never be the thing that stops the build.
- **`scripts/notify.d.mts`** — strict `tsc` cannot infer types from a `.mjs`
  module; a small declaration keeps the test import type-safe without `any`.

## Step 1.1

- **`three` + `@types/three`** — the renderer, required by `CLAUDE.md` §4.
- **`renderer.setAnimationLoop`** — the one loop that also works later for WebXR
  and avoids a hand-rolled `requestAnimationFrame` chain.
- **Pixel ratio capped at 2** — keeps 60 fps on high-DPI laptops (§5 budget).
- **Page background `#101010`** — a dark fallback makes a broken canvas obvious;
  the real sky is drawn by the scene.
- **Verified with headless Chrome screenshots** — no browser automation
  dependency; a one-off `?probe` colour proved the canvas draws.

## Step 1.2

- **`MeshLambertMaterial` for the ground** — cheapest material that still takes
  light; the whole style is flat-shaded low-poly (§5).
- **Fog shares the sky colour object value** — one constant, so the horizon can
  never mismatch; later day/night will drive both from game time.
- **Hemisphere + one directional light** — matches §5 ("single directional
  light"); no shadow map yet, that is Step 12.4.

## Step 1.3

- **Hand-rolled overlay, no `stats.js`** — three numbers need a dozen lines;
  a dependency would need a reason line and adds weight for nothing.
- **DOM updated every 250 ms** — touching the DOM every frame is a real cost at
  60 fps and makes the numbers unreadable.
- **Reads `renderer.info.render`** — the renderer's own counters, so it always
  matches what was actually drawn.

## Step 1.4

- **`CapsuleGeometry` placeholder** — §5 goal is cheap; the real low-poly human
  is Step 11.3, and a capsule keeps the tris at 146.
- **2 cm ground clearance** — coplanar bottom face on the ground plane
  z-fights; a hair of clearance is cheaper than polygon offset.
- **`MeshLambertMaterial`** — same cheap lit material as the ground.

## Step 3.1

- **All ten needs are 0..100 with higher = better**, including hunger and
  bladder, so "low is bad" is one rule everywhere and utility AI can compare
  them without per-need sign flips.
- **`stress` and `mood` stay in the same ten-need object** as `world.md` §4 lists
  them, but mood is derived each tick and health only falls — so no caller can
  put them out of sync with the basic needs.
- **`money` is a need (financial security), not a currency wallet** — Step 4.5
  adds the real salary/rent numbers; keeping it in the needs object now means
  the utility AI can score "worry about money" like any other drive.
- **Rates are per game hour, advanced by a `gameHours` parameter** — the clock
  owns time; needs stay pure and testable, no clock import in `sim/needs.ts`.

## Step 3.3

- **Home layout is data in `sim/home.ts`, rendering is `client/src/house.ts`** —
  the same boxes feed the smart-object registry and the instanced mesh, so the
  visible furniture can never drift from what the AI can use.
- **Open roof** — interiors are Step 11.1; until then the follow/top camera can
  see inside with no load/unload logic, which is cheaper and debuggable.
- **One `InstancedMesh` per colour** — the house is 7 draw calls and adds no new
  material per box (keeps the under-15-material budget achievable).

## Step 4.2

- **Pay window in `sim/job.ts`, not the location** — the paid window
  (Mon–Fri 09:00–17:00) and `PAY_PER_GAME_HOUR` live beside the pay maths so
  Step 4.5's bills can reuse the same constants; the office location's opening
  hours are built from those constants, so "open" and "paid" can never diverge.
- **`work` scores off the money need, no new drive** — the utility AI already
  had a `work` drive on `money`; Step 4.2 only gave it a desk object to target.
- **Office is data in `sim/office.ts`, rendered by the shared box builder** —
  `client/src/house.ts` became `createBuildingMesh(boxes)` so home and office
  share one instancing path; furniture boxes stay in `/sim`.
- **One flat smart-object registry in `sim/world.ts`** — the home and office
  each own a registry; `createWorld()` merges them into one for the brain, so
  offer lookup spans the whole world while locations keep per-building object
  lists.
- **Door-first routing for far objects** — when the chosen object is in a
  building more than 20 m away, the agent walks to that building's door node
  first, then approaches the object; the door is refused when it snapped to a
  node more than 15 m away (possible on the tiny test map) so a wrong-node
  detour never beats walking straight.

## Step 4.3

- **Food stock is a plain number on the agent, not a smart object** — eating
  needs no new action kind and no new object; the pantry count is the only state
  and the shop's `buy` effects already charge the money need.
- **Shopping is driven by an empty pantry, not a separate "restock" drive** —
  with food at 0 `eat` is impossible, so the same hunger urgency turns into the
  shop trip; no extra tuning and no shopping when the house is stocked.
- **`shopOpen` is computed in the agent from the shop location's own opening
  hours** — one source of truth, so changing the shop's hours changes both the
  `isOpen` check and the AI's willingness to shop.
- **Shop boxes use the same `createBuildingMesh` builder as home and office** —
  no new renderer code, and the visible shelves are literally the registered
  smart objects.

## Step 4.4

- **Schedule is a list of additive blocks, not one "current block"** — a lunch
  block can sit inside the work block, so the routine can say "work, but eat at
  noon" without splitting the work block into pieces.
- **Every bonus is under 1 (a full need's urgency)** — this is the rule that
  keeps the schedule a strong preference rather than a hard rule, so a real
  need always wins. It is asserted in the tests so a later tuning pass cannot
  quietly break it.
- **Schedule lives in `sim/schedule.ts`, separate from `utility.ts`** — the
  Phase 6 LLM planner will produce the same `Schedule` shape, so the scoring
  code does not change when plans arrive.
- **The night block's sleep bonus matches `timeBonus`'s existing night bonus**
  — time-of-day stays in one place for the plain night rule, and the schedule
  only makes it routine-shaped.

## Step 4.5

- **One real currency (`Ledger`), with the 0..100 `money` need derived from it**
  — the brain, the utility AI and the HUD already speak the need's scale, and
  deriving it keeps the wallet the single source of truth instead of two
  money numbers that drift apart.
- **Salary is per paid game hour, not a monthly payslip** — the agent already
  pays by the worked minute and a payslip would need a bank-day calendar;
  `SALARY_PER_GAME_HOUR` keeps one rate for work and bills.
- **`PAID_HOURS_PER_MONTH` is 40, not 160** — measured against the actual day
  loop (the character works about two paid hours a day), so 1800/month is a
  wage the routine really earns instead of one it never touches.
- **Unpaid rent becomes debt, cash never goes negative** — a negative wallet
  would break `securityFrom`'s clamping and read as a bug in the HUD.
- **Grocery cost moved out of the shop objects' `effects` into the agent** —
  a price is paid from the wallet, not applied to a need; keeping it in both
  places would charge twice.
- **Broke stress scales with the shortfall** — a wallet of ¤0 hurts more than
  one at ¤70, so the consequence has a slope instead of a cliff.

## Step 4.6

- **The park is data like every other building** — boxes plus a smart-object
  registry, rendered by the same `createBuildingMesh`, so replacing it with a
  model later touches nothing in `/sim`.
- **The "friend visit" is a bench that offers `social`** — there is no person
  store until Phase 8; a bench sit already restores social and stress, and the
  action list gains nothing that must be thrown away when people arrive.
- **Every object is scored, not just the nearest** — a park bench 60 m away can
  only win if its bonus is compared against the sofa's, and scoring the nearest
  object alone made the outing impossible.
- **A positive routine bonus is capped at the drive it doubles** — an uncapped
  schedule bonus let a full character eat a second breakfast and shower for an
  hour; capping keeps the routine a nudge.
- **The outing reverses after it is done, rather than switching off** — a zero
  bonus left the character idling on a bench until bedtime; a −1.5 penalty gives
  the sofa the win and the character walks home.
- **Walking home uses the door, not the nearest node** — home's nearest graph
  node is on the street and the direct door leg is the shorter, more honest
  walk.

## Step 5.1

- **Lanes are a second directed graph, not a flag on the walk graph** — cars
  need direction and a speed limit; pedestrians need neither. Sharing one graph
  would let a car path find a sidewalk.
- **Junctions are explicit `turn` edges plus a junction record** — a car inside
  a junction has committed, which is exactly what a light needs to gate next.
- **The map edges U-turn instead of dead-ending** — every node keeps an exit, so
  the network is one strongly connected cycle and a random route can never get
  stuck at the map border.

## Step 5.2

- **One seeded RNG module (`sim/rng.ts`) instead of `Math.random`** — CLAUDE.md
  §2.5, and it lets a test compare two full traffic runs for equality.
- **Traffic physics steps at most 0.05 real seconds** — a 20× headless tick
  advances 3.3 real seconds of traffic at once; one giant integration step let
  cars jump through queues. Slicing keeps follow distance correct and cheap
  (10 cars × a few slices).
- **Junction gating is one car per step until the lights exist** — without it
  two cars met in the middle of a junction on the very first sample. Step 5.3
  replaces the gate with real signals, but the one-car resource rule stays.
- **`frustumCulled = false` on the fleet** — each instanced mesh has a fixed
  bounding sphere from its base geometry; a car driving across the map would be
  culled by a stale bound, so the fleet opts out (10-25 instances, negligible).

## Step 5.3

- **Lights are a pure function of game time, not stored state** — `signalFor(seconds, axis)`
  has no mutable phase, so worker, tests and renderer cannot drift, a test can
  ask for any moment directly, and a save/reload reproduces the same lights.
- **Signals are driven by the sim clock, not a frame counter** — the worker
  passes `clock.secondsOfDay` into `Traffic.tick`, so the lamps the client draws
  are the exact phase the cars obeyed. A frame-driven light would visibly
  disagree with the cars at high speed.
- **Cars brake with the physical stop distance `sqrt(2·a·d)`** — a naive
  "brake if within 0.6 m" check let a 13 m/s car sail through a red at 20×.
  Following the physics means a car arrives at the stop line at zero speed from
  any approach speed.
- **A zebra opens only while its road is red AND the crossing flow is green** —
  "road is red" alone made both directions open during the all-red clearance;
  requiring the other axis green keeps pedestrians off the junction box in the
  gap, exactly when a late car might still be clearing.
- **One lamp per approach, no amber** — the sim only models go vs stop; adding
  amber would be a state the cars do not obey, i.e. a lie in the visuals.

## Step 6.2

- **All provider-specific code lives in `server/llm-adapter.ts`** — URL, model,
  headers, error codes, `x-quota-remaining` and JSON parsing. A provider swap
  rewrites one file; the handler and the mind layer only see typed `LLMError`s.
- **The handler does not retry** — retry/backoff belongs to the mind layer
  (step 6.1), which must also switch to the fallback AI. Retrying inside the
  serverless function would multiply latency and burn the concurrency budget.
- **The server never reads in-memory state for correctness** — the per-IP and
  per-day counters are best effort only (serverless instances do not share
  memory); the real budget is `LLM_CALL_BUDGET_PER_GAME_HOUR` in the mind layer.
- **Provider error messages are redacted, not just headers** — a provider can
  echo the key it was sent in its error body (seen in tests), so the handler
  masks the API key and the app password in every message it returns.
- **Mind-layer client only knows `/api/llm`** — `ProxyLLMClient` keeps the app
  password in memory for the session and enforces `LLM_MAX_CONCURRENT` with a
  queue; it remembers the daily-quota reset and stops calling until then.
- **Vercel function timeout (for the owner):** Hobby truncates serverless
  functions at 60 s (2024+), Pro 300 s. `LLM_TIMEOUT_MS=20000` is safely below
  both; the mind layer's client timeout defaults to 18 s so it fires first and
  the fallback AI takes over while the server request is still pending.
- **Dev wiring:** `npm run dev:api` runs `server/dev-server.ts` (the same
  handler), and Vite proxies `/api` to it, so the browser stays same-origin and
  no CORS is needed. `APP_ACCESS_PASSWORD` must be set in `.env` for it.

## Step 6.3

- **`node:sqlite` instead of `better-sqlite3`** — Node 24 ships a synchronous
  SQLite driver, so the local store adds no dependency and no native build.
  (CLAUDE.md §6: fewer dependencies, each with a reason; this adds none.)
- **Turso over raw HTTP (`/v2/pipeline`) instead of `@libsql/client`** — the
  store needs a handful of statements, all batched into one request. Raw fetch
  avoids a new dependency, works on Node and Vercel alike, and lets tests drive
  the exact JSON. The token is only ever in the Authorization header.
- **One migration list, recorded per database** (`lifesim_migrations`) — both
  implementations run the same `MIGRATIONS` array and only ever append, so a
  schema change cannot diverge between dev and production.
- **Every read takes a LIMIT** (`clampLimit`, hard cap 1000, default 200) — Turso
  bills rows scanned; an unbounded query would be the most expensive bug in the
  app. This is why the Store API takes `limit` rather than a raw SQL escape.

## Step 6.8

- **The watchdog is an outer race, not a second timeout** — `ProxyLLMClient`
  already aborts on its own timeout; the watchdog exists for a call that settles
  for no reason at all (a stuck queue, a fetch that neither resolves nor aborts).
  It sits above the client and only abandons the wait, so there is one place that
  guarantees "the trigger loop always gets an answer or stops waiting".
- **A promise cannot be cancelled, so a late answer is dropped** — the watchdog
  resolves the caller as `timedOut` and ignores the late result/rejection. Nothing
  is cached from a late call, so a slow provider cannot poison a later hour.
- **The outer deadline derives from the client timeout plus 2 s** — the client
  should always fire first; the watchdog only catches the case where it does not.
- **`fallback used` counts declines + watchdog abandonments** — to the player the
  two are the same event: the brain did not answer, the utility AI drove. The
  panel shows the last reason, the counters stay separate for the log.
- **Budget is still spent before the call** — an abandoned call costs budget,
  because the provider was asked; the guard is against unbounded spend, not
  against a wasted call.
- **The cost log queues and retries** — a store outage must never block an LLM
  reply (CLAUDE.md §4). Rows wait in memory, flush on a 1.5 s timer or at 25
  rows, and go back to the queue if the write fails. The panel shows
  "store offline (queued)".
- **The app password is asked once per session and held in memory only** — no
  localStorage/sessionStorage (verified by the browser check: 0 keys), matching
  CLAUDE.md §13's "does not store it permanently".

## Step 6.4

- **Validation by hand, not a schema library** — the rules are ~150 lines and
  need world lookups (does this node exist? does this object offer `sleep`?), which
  no generic validator can do. A dependency would still need the same checks.
  `RESPONSE_SCHEMA` is exported for the prompt, not for validation.
- **Two reply shapes, one validator** (`action` now, `plan` for 6.6) so the day
  planner cannot invent a second, looser path. Both hit the same `validateRequest`.
- **Every rejection has a machine reason plus a human message** — the planner logs
  the reason (for the brain inspector) and the 6.7 cache can distinguish "model
  was confused" (`not_json`) from "model was creative" (`unknown_target`).
- **Plans may run past midnight** (hours up to 48, e.g. 23 → 31) because sleep
  does; overlap is checked on the normalised window.

## Step 6.5

- **The prompt is assembled from typed inputs, not string templates scattered in
  the mind** — `buildPrompt` takes `PromptInput` and returns `LLMMessage[]` plus
  its estimated size. Step 6.6/6.7 call it with different tasks and get the same
  contract, so the prompt cannot drift per call site.
- **The token cap is enforced in code, not by trusting the model** — lists are
  capped (12 objects, 8 places) and then popped from the tail until
  `estimateMessagesTokens` fits the budget. A full world currently measures
  ~690–700 tokens, so trimming is a guard, not a normal path.
- **The schema is pasted, not described** — `RESPONSE_SCHEMA` goes into the prompt
  verbatim (JSON mode is undocumented), and the same object is what 6.4's
  validator enforces, so the prompt and the guard cannot disagree.
- **Character data lives in `DEFAULT_PROFILE` and is passed in** — every field can
  be replaced per call. Moving it to `sim/data/character.json` (world.md §4) is
  Phase 10 work; the type is already the shape that file will have.

## Step 6.6

- **The plan is a `Schedule`, not a new execution path** — the LLM's blocks become
  the same `ScheduleBlock[]` the utility AI already scores (one preferred kind,
  bonus 0.5, same weight as the routine nudge). So a plan can change *what the
  character prefers* but can never override a real need, and no new sim code
  runs LLM output.
- **Planning is fire-and-forget in the worker** — `startPlan()` is called from the
  tick loop but never awaited; the answer swaps in when it arrives. A slow or dead
  provider costs nothing but the fallback routine that was already running.
- **One plan call per game day** (`DayPlanner.needsPlan`) so a fast clock cannot
  multiply calls; the day key is `dayOfYear`.
- **The plan prompt asks for whole hours and names only a kind per block** — a
  plan block is `{startHour, endHour, kind}`. An earlier version also required a
  `targetId`, and the model repeatedly named the wrong object (a coffee machine
  for "work") or a place id where a graph node was needed. The sim already knows
  how to find the object for a kind, so the field was removed: two whole classes
  of rejection became impossible instead of being repaired by prompt wording.
- **`LLM_THINKING=off` is the default** — the provider's model is a reasoning
  model: it writes `reasoning_content` first, so the answer is empty whenever the
  budget runs out while it is still thinking (`content: null`,
  `finish_reason: "length"`). With `chat_template_kwargs.enable_thinking:false`
  it still reasons (measured: 4–20K reasoning chars) but finishes and answers
  far more often. Measured on the real plan prompt: thinking off, `max_tokens`
  4000 → 8/10 validator-passing plans, median 43 s, worst 64 s; thinking on,
  `max_tokens` 8000 → 4/10, and every failure was the block `targetId` removed
  above. `LLM_THINKING=on` stays available for a provider that behaves better.
- **Server output cap comes from `.env`, not the mind layer** — the cap that
  broke plans (`LLM_MAX_OUTPUT_TOKENS=1500`) was ours, not the provider's
  (limit 64K). The adapter now sends no cap of its own: it uses
  `LLM_MAX_OUTPUT_TOKENS` (8000) and `LLM_TIMEOUT_MS` (60000). The planner no
  longer passes `maxOutputTokens`.
- **Empty content is a handled failure, never the answer** — `reasoning_content`
  is never parsed. `finish_reason: "length"` and `"tool_calls"` become an
  `invalid_response` error with a specific message, the planner retries once,
  then the default schedule runs.
- **`tool_choice: "none"` is sent** — the provider answered with
  `finish_reason: "tool_calls"` and empty content even though no tools were in
  the request. The body now says `tool_choice: "none"` and the prompt says not to
  call tools.
- **The adapter owns a provider concurrency queue** — `LLM_MAX_CONCURRENT` is
  enforced a second time server-side (`LimitQueue`, module scope per instance).
  The browser mind layer queues too, but serverless instances share no memory, so
  this is best effort, and the provider's hard limit is 5.
- **Reasoning tokens are logged** — `usage.completion_tokens_details
  .reasoning_tokens` goes into the cost log (`reasoning_tokens`, migration 2), so
  a call that spent 6K tokens thinking and 100 answering is visible.
- **A night block is appended when the plan stops before 23:00** — otherwise the
  character could idle until dawn; the block is a preference, not a rule.

## Step 6.7

- **Trigger detection lives in `/mind` and is pure** — `NeedTriggerDetector`
  fires once per threshold crossing (not every tick below it), so a need that
  sits low does not keep waking the mind. Recovering past the line re-arms it.
  The first update only records a baseline, so starting hungry costs nothing.
- **The call budget is a per-game-hour bucket, not a rolling window** — each
  game hour gets `LLM_CALL_BUDGET_PER_GAME_HOUR` fresh calls. A rolling window
  would punish the roster of triggers that fires at a day boundary; a bucket
  keeps the hard cap simple to prove (the 3-day test asserts the max per hour).
- **Budget default is duplicated in `mind/triggers.ts`** — the worker is browser
  code and cannot read server env vars; the server's own budget is only a runaway
  guard. The two defaults must be kept equal (both 6).
- **The decision cache keys on trigger + a 2-game-hour bucket** — the same
  blocked action or crossed need in the same stretch of the day reuses its
  earlier decision and costs nothing. A rejected/failed reply is never cached, so
  it can retry.
- **Decision budget is spent before the call, not after** — a slow call still
  counts, so a hanging provider cannot exceed the cap by piling up requests.
- **The agent reports blocked requests via `AgentWorld.onBlocked`** — the sim
  stays headless; the worker turns that into a `plan_blocked` trigger. A request
  with no way to run at all is the "plan blocked" case the step names.
- **Every trigger path ends in the utility AI when the mind cannot help** — budget
  skip, failure, invalid reply, or no password all return null, and the agent's
  own `chooseAction` keeps the character living.

## Step 7.1

- **People/places are comma-joined text columns, not a join table** — both are
  short labels used as retrieval hints (step 7.3), never queried by element.
  One row per memory keeps the batch write cheap on Turso, where rows scanned
  cost money. If a later step needs to query by person, add a table then.
- **Two indexes, exactly the two reads the step names** — `(life_id, at)` for
  the recent slice and `(life_id, importance)` for the important slice. Every
  memory query carries `LIMIT` (default 200, hard cap 1000), so 7.3 can scan a
  bounded candidate set.
- **The batch is validated before any row is written** — `normaliseMemoryInput`
  runs on the whole batch in the store and again in the HTTP handler. A bad row
  rejects the batch with 400 and writes nothing, so a half-saved batch cannot
  desync the browser queue from the table.
- **The server stamps its own life id onto every posted row** — a client body
  cannot choose which life it writes into. Step 7.6 turns the default into a
  real per-game `life_id`.
- **A failed save is a 200 with `storeOffline: true`, not a 5xx** — that is the
  existing cost-log convention (6.3): the game keeps running, the browser keeps
  the batch, and a 5xx would be retried forever by proxies. A 400 (invalid data)
  is the one case where the browser drops the batch instead of retrying.
- **Retry uses exponential backoff capped at 5 minutes, one flush at a time** —
  no retry storm while the store is down, and the queue is bounded (500) with
  the oldest dropped, so a long outage cannot eat the tab's memory.
- **`MemorySync` sends no `lifeId` for now** — the server's configured default
  (`LIFESIM_LIFE_ID`, `main` in production) is the single life until 7.6 adds
  seeded new games. That keeps the client free of a fictional id.
- **Nothing produces memories yet** — the worker flushes the queue once per
  game-hour, which is a no-op while empty. Step 7.2 adds the producers.

## Step 7.3

- **Relevance is keyword matching in code, not embeddings** — the provider has
  no documented embeddings endpoint (CLAUDE.md §7b). `tokenize` lowercases and
  splits on non-word characters; a memory's text, people and places form its
  haystack, and relevance is the fraction of current keywords it contains.
  Keywords are supplied by the caller (place, people, need, trigger); an empty
  keyword list scores every memory 0 there, so recency + importance decide.
- **Two bounded reads instead of one table scan** — `retrieveMemories` asks the
  store for the 200 most recent (`orderBy: 'recent'`) and the 100 most important
  (`orderBy: 'importance'`), which are the exact two indexes migration 3 built.
  The union is ranked in code. Turso bills rows scanned, so the candidate set is
  fixed no matter how long the life runs.
- **`orderBy` is a store query option, not a new method** — `MemoryQuery` gained
  `orderBy?: 'recent' | 'importance'` and a shared `memoryOrderBy()` picks the
  ORDER BY, so SQLite and Turso stay identical and the HTTP route can pass
  `?order=importance` without a second endpoint.
- **Weighting: 0.45 recency, 0.30 importance, 0.25 relevance** — recency uses a
  2-day half-life, so last week's routine meals fade while a fresh meal still
  counts. Ties break on newer `at`, then higher id, so ranking is deterministic.
- **Retrieval lives in `/mind` with a structural `MemorySource`** — the module
  depends on a two-method shape, not on the `Store` class, so the worker can
  later hand it an HTTP reader and the tests hand it SQLite, with no Three.js or
  DOM imported.

## Step 7.4

- **Memories are prompt lines, not a new input type** — `PromptInput.memories` is
  `string[]`, and both the decide and plan prompts render the same block. The
  ranked objects from 7.3 carry scores the model does not need; only the text
  goes in, so the prompt stays short and the sim/mind contract stays small.
- **Memories are trimmed before anything else under budget pressure** — a memory
  is re-derivable and the model can still pick a target without it, whereas the
  objects list is what it copies ids from. Order of sacrifice: memories, places,
  objects.
- **Duplicate memory lines are collapsed in the builder, not the producers** —
  step 7.2 emits one memory per action start, so "Had a meal at home." repeats.
  Deduping at the prompt boundary fixes every producer at once without changing
  memory records (importance/recency still work on the full set).
- **The prompt tells the model not to take target ids from memories** — memories
  are prose; a plausible-looking id in a sentence must never become a `targetId`.
  The validator already rejects invented ids, but the rule cuts the rejection
  rate rather than relying on the guard.
- **Recall falls back to the local cache, and the read is cached for a game
  hour** — the server read is two LIMIT queries through the existing endpoint; a
  locked/offline server still yields a useful block from `MemorySync.recent()`.
  One refresh per game-hour keeps the read cost flat and matches how fast the
  situation actually changes.

## Step 7.6

- **One `saves` row per `life_id`, UPSERTed** — a save is a current snapshot, not
  a log, so `ON CONFLICT(life_id) DO UPDATE` keeps exactly one row per life and
  the read is a single keyed lookup (Turso bills rows scanned). Memories need no
  copy: they already live in `memories` keyed by the same `life_id`, so restoring
  a life restores its memories.
- **The save nests the character under `agent`** — an in-progress walk must
  resume mid-route, so `Walker.toState`/`restore` and
  `ActiveAction.toState`/`restore` persist the route, progress and start time,
  not just the body position.
- **`localStorage` backup under a per-life key, server copy behind the password**
  — the local copy loads at boot (resume on reload without unlocking); the server
  copy is what survives clearing the browser. A new game is a new `life_id` with
  a new storage key, so memories and saves start empty.
- **The worker retasks the browser for the life id** — `MemorySync`,
  `MemoryRecall` and `SaveClient` now take `getLifeId()`/`getStorageKey()` instead
  of a fixed id, so a mid-session new game moves every read and write to the new
  life without rebuilding the objects.
- **A saved `DriveAction` is not resumed** — a drive has live car/lane state that
  does not round-trip cheaply; the save re-parks the car in its bay instead. A
  resumed life therefore never appears mid-drive.
- **No new dependency** — the Node fast-forward uses the sim's own seeded RNG and
  `node:fs`, nothing added.


## Step 8.3

- **Relationships live in their own table** (`relationships`, keyed
  (life_id, npc_id)) rather than in the save JSON: an interaction is a small
  UPSERT, and a save never has to be rewritten just because a score moved.
- **Notes are newline-joined, not comma-joined** (unlike a memory's people list):
  a note is a sentence and may contain commas, so a comma separator would split
  it. joinRelationshipNotes/splitLines are the two halves.
- **Interaction scores come from the action log**, not the mind's request: a
  `talk_to` only counts once the sim actually started it, so a rejected or
  never-run LLM decision can never change a score. This also makes a headless
  day score exactly like the live app.
- **No new dependency** - the client, handler and both stores reuse the existing
  Store/fetch shape.

## Step 10.3
- **Planes are a pure function of the clock** (`airportPlanesAt`) rather than a
  state machine with a saved cursor: a flight is 3 game minutes long, a day is
  replayed from the same seed, and a saved life should never resume mid-roll
  with a plane half-way down a runway it can no longer remember. This is the
  same choice as the weather (step 9.5) and it costs nothing.
- **`fly` added to `ACTION_KINDS`** (now 12) rather than reusing `wait` behind a
  gate object: the brief asks for `fly` as an *activity*, the offer list already
  had the word, and a distinct kind means the LLM, the life log, the memory
  watcher and the ticket cost all name the trip correctly.
- **No new dependency.** The aircraft is three boxes and two cylinders from
  Three.js; the airport check reuses the existing CDP pattern.

## Step 10.7
- **The calendar is pure functions of the game day**, like the weather (9.5) and
  the seeded events (10.6): no saved state, and a resumed life replays the same
  year. `sim/calendar.ts` holds the holidays, the market window, the festival day
  and the seasonal look so the sim and the renderer read one source.
- **`schoolPhaseAt` / `SchoolBus.tick` take `dayOfYear` as an optional last
  argument** rather than a new clock-shaped object: every existing caller and
  test keeps working, and the worker (the only place a real calendar exists)
  passes it. Omitted means "weekend rule only".
- **A closed place is gated in the utility AI, not in the action.** A new
  optional `UtilityContext.locationOpen` filters objects before scoring, so the
  Saturday stall is never chosen on a Tuesday without a new action path. Unknown
  locations count as open, so a registry entry without a location still works.
- **The market lives in the park's north strip and reuses the park gate** as its
  door, so the Saturday walk is an ordinary route already in the graph. A
  dedicated market square building would be more geometry for no sim benefit.
- **The festival is lights, not a mechanic.** One instanced MeshBasicMaterial
  string in the park on day 357 after 17:00 costs a single draw call and zero
  real-time lights (CLAUDE.md §5). Crowd and NPC behaviour are unchanged; the
  brief asks for a festival, not a scripted scene.
- **Seasonal ground/woods colours reuse palette entries.** Re-tinting a private
  copy of the canopy material keeps the shared palette cache intact; the ground
  plane's single material is recoloured in place, so the frame loop allocates
  nothing.
- **No new dependency.** The check reuses the existing CDP pattern; the calendar
  and market are plain TypeScript.

## Step 11.2
- **The cutaway is one point-in-footprint test, not a visibility graph.** A
  building is "entered" when the character *or* the camera is inside the
  footprint the sim already publishes (`client/src/cutaway.ts`). One test drives
  the roof hide and the interior load, so the two can never disagree: the roof
  disappears exactly when the interior appears.
- **The roof is hidden by instance, not by making the building transparent.**
  The roof mesh is an `InstancedMesh`; the cutaway sets the instance matrix of
  the building Alex is under to a scale of zero. Sorting every transparent
  building each frame would cost far more than moving one matrix, and it would
  put the walls in the transparent pass with everything else.
- **Interiors are data in `/sim`, drawn by the existing box builder.** The
  interior's furniture is `HouseBox[]` from the sim, so the same
  `createBuildingMesh` path draws a house interior and an office interior. The
  renderer never invents furniture the sim does not know about.
- **One warm point light per loaded interior, never per object.** An interior is
  lit by a single light at its centre, switched off when it unloads. Real-time
  lights are the expensive part of the forward renderer (CLAUDE.md §5).
- **The indoor camera pulls in with a cheap segment test, not a mesh raycast.**
  The camera casts against the building's wall and furniture *colliders* (a short
  list of rectangles from the sim), so the test is a handful of segment/box
  intersections per frame rather than a scene traversal. The result is damped
  with an exponential blend so the camera does not jitter when it slides past a
  doorway edge.
- **Indoor and outdoor camera settings are blended, not switched.** One `indoorT`
  value eases between 0 (outdoor) and 1 (indoor), driving the distance, the
  pitch and the ceiling clamp together. Crossing a doorway therefore has no
  jump, which a hard switch would produce on every threshold crossing.
- **No new dependency.** The cutaway, the roof mesh and the camera colliders are
  plain Three.js plus sim data.

## Step 11.3
- **Vertex-animation textures (VAT), not a skinning shader or a model pack.**
  The step asks for low-poly humans animated cheaply for crowds, with instancing.
  A baked VAT keeps a whole crowd on the GPU: one static vertex buffer, one
  float texture of poses, one instanced draw per batch, no CPU skinning and no
  per-neg skeletal animation. It also sidesteps the Phase 14 asset dependency —
  `assets/raw/` may be empty, and `world.md` says visuals must survive that.
  Chosen over Three's `SkinnedMesh` (per-person bone matrices, one draw each) and
  over `InstancedMesh` + `onBeforeCompile` surgery on the standard material.
- **One shared `ShaderMaterial` for every human, with its own cheap lighting.**
  Instancing a lit material needs per-instance attributes the built-in chunks do
  not expose; a small hand-written Lambert-plus-hemisphere shader with the sun,
  hemisphere and fog uniforms copied from the scene each frame is simpler than
  patching the standard material, and keeps all people to one program. The
  shader calls `linearToOutputTexel` so people match the town's colour encoding.
- **Cuboid skeleton, not elbows and knees.** Ten boxes and eight joint pivots give
  the silhouettes the brief actually needs (walk swing, sit, lie, eat, talk,
  drive) at 360 vertices and ~1.1k triangles for the whole crowd. Bending limbs
  would need more joints and frames for detail nobody sees at town distance.
- **The character is one instance of the same batch**, not a separate model, so
  Alex and the crowd share the shader and cannot drift apart visually. Identity
  instance inside the group keeps the existing world-position/heading contract.
- **Screen-space hover instead of a raycast for NPCs.** A VAT body has no
  instance matrix for `Raycaster` to hit, so `pickAt` projects each upper body and
  takes the nearest under the cursor. Cheap, and enough for a name label.
- **Office coworkers are position data, not sim agents.** `sim/office.ts` exposes
  `people` (x/z/heading); they are decorative, deterministic and cost nothing
  when the interior unloads. Making them real Tier-2 NPCs is a different step.
- **No new dependency.** Everything is the existing Three.js build; the check is
  the existing CDP pattern.
- **Click-to-inspect is screen-space for bodies, ray-vs-block for buildings
  (step 11.4).** The VAT humans have no instance matrix for `Raycaster`, so
  bodies are picked by projecting one torso point and taking the nearest within
  a screen radius (the same rule as the NPC name hover). Buildings have real
  footprints in sim data, so a slab test against each footprint extruded to
  roof height is exact and cheap — and it is compared against the ground hit, so
  a wall in front of the pavement wins and one behind it does not. No new
  dependency.

**Step 11.5 — ambient sound is synthesised, not sampled.**
- **No audio pack exists in `assets/raw/`** (it holds the Kenney model kits only),
  so there is nothing to import in Step 14.3. Every sound (birds, traffic hum,
  rain) is built with the browser's Web Audio `OscillatorNode`/noise + biquad
  filters at runtime: zero downloaded files, zero licence, nothing over 50 MB
  (CLAUDE.md §12). If a CC0 ambience pack is ever added, `scripts/import-assets.mjs`
  can copy it and `ambient-audio.ts` swaps one source for another.
- **The gain maths lives in `/client/src/ambient-audio.ts` as pure functions**
  (`ambientMix`, `hourCurves`, `rectDistance`) so it is unit-tested headless;
  the AudioContext is only created on the first user gesture, per the browser
  autoplay policy, and the module degrades to silence if there is no
  `AudioContext`. No new dependency.
- **Beds, not positional sources.** Three looping filtered-noise beds with
  distance- and hour-shaped gains, rather than many 3D panners: one master gain,
  one lowpass/highpass/bandpass. A scatter of chirp oscillators adds bird texture.

**Step 12.1 — profiling is a script, not a runner.**
- **`scripts/profile.mjs` rebuilds the worker's tick loop** instead of importing
  `worker.ts`, because a Web Worker entry reads `self`/`postMessage` and cannot
  run in Node. The script names the same sim calls in the same order; if the
  worker's tick order changes, keep the script in step (noted in PROGRESS).
- **Render cost is measured in headless Chrome with software GL.** It is the only
  GPU available to an automated check here, so the fps line is throughput, not
  real hardware; real-hardware fps is left to the owner (Step 12.4).
- **No new dependency.** `node:sqlite` (already used by the store), a CDP
  websocket from the built-in `WebSocket`, and `performance.now` cover every
  number.

**Step 12.2 — 100 m chunks with a flat far proxy and distance LOD.**
- **Chunk size comes from `world.md` §2 (~100 m squares)**, and chunk membership
  is a pure function of a box's own sim position (`chunkKey`), so nothing about
  the sim changes and the same seed always streams the same squares. The chunker
  (`client/src/chunk-stream.ts`) is client-side only; `/sim` and `/mind` stay
  untouched.
- **Far detail is one flat slab per chunk**, not a lower-poly copy of the real
  buildings: a single instanced box coloured from that chunk's wall boxes. It is
  the cheapest possible stand-in, the fog hides the switch, and it keeps the
  "fallback" rule simple (if a proxy is wrong, delete it and the chunk falls back
  to its real detail inside the far band).
- **Roads and sidewalks are not chunked.** They are one instanced mesh each for
  the whole map, flat, and already cheap; chunking them would add groups and
  frustum tests for no draw-call saving.
- **Streaming ranges stretch with camera altitude (capped at 260 m).** Without
  it the 175 m overview camera would be past the unload distance and the whole
  map would disappear; the cap stops a free-fly camera from stretching to
  infinity.
- **Named people get distance LOD; crowds and pedestrians do not.** The sim
  already materialises those near Alex (steps 9.1, 9.2), so only named NPCs are
  drawn across the whole map. Their bodies are dropped from the human batch by
  camera distance with a 4 m hysteresis band. Bodies are packed into batch slots
  when they come back, so a slot's skin/shirt look is re-set from the body that
  now owns it, and the inspector will not pick an NPC the LOD dropped.
- **No new dependency.** Plain TypeScript + the existing Three.js instancing.

**Step 12.3 — one atlas, per-instance tints, five materials.**
- **One data texture replaces 36 materials.** Every repeated mesh (buildings,
  roofs, roads, cars, planes, the bus, the dog, animals, farm fields, hills,
  trees, and every NPC's name pill) now draws with the town's one
  `MeshLambertMaterial` whose `map` is a 4x4 grey-pattern atlas, and the sim
  colour is written per instance with `setColorAt`. Instance colour multiplies
  the grey pattern, so the tint alone chooses the palette colour
  (`client/src/palette.ts`). This is what gets the scene under the "under 15
  materials, one atlas" target without a material per colour.
- **The atlas is procedural (canvas), not a downloaded texture.** The patterns
  are drawn once at load from a seeded RNG, so there is no new asset, no
  licence, and no dependency. The seed is fixed, so every run draws the same
  atlas. The atlas is skipped headless: unit tests import client modules in
  Node, where there is no `document`, and the material still works without the
  map.
- **Cell membership is a pure function of the palette entry, not the box.** A
  sim colour snaps to the nearest `TOWN_PALETTE` entry, and each palette entry
  has one cell, so a cream wall always uses the panel cell and a tile roof the
  shingle cell. Add a look = one palette entry (or a new cell) + a tint, never a
  new material.
- **The five materials are:** the atlas Lambert (lit town), the unlit glow
  (traffic lamps, festival bulbs, debug arrows), the night glow (additive
  windows and lamp heads, one shared opacity), the human VAT `ShaderMaterial`,
  and the name-label billboard (one texture atlas for every person's name). The
  hero's own action-label sprite still owns a `SpriteMaterial`; it is one
  material and not a repeated object, so it stays.
- **Geometry, not just material, is shared.** `atlasGeometry` caches a UV-
  remapped copy per (geometry, cell, repeat) in a `WeakMap`, so the hundreds of
  building/roof chunks reuse sixteen small geometries rather than one per chunk.
  The remap clamps UVs half a texel inside the cell so a bilinear tap never
  bleeds a neighbouring pattern onto a wall.
- **The far proxies became tinted single instances** (`tintedMesh`) instead of
  their own instanced meshes with a cached material, so a proxy shares the same
  material and cell system as everything else.
- **The debug overlays share one vertex-coloured line material.** The lane view
  and the walk-graph view each used one `LineBasicMaterial` per kind; both now
  write per-vertex colour and draw with one shared material.
- **No new dependency.** Plain TypeScript + the existing Three.js instancing and
  `CanvasTexture`.

**Step 12.4 — shadows near the camera, Low / Medium / High presets.**
- **Shadows are one orthographic frustum of 40 m half-width that follows Alex.**
  `sun.target` rides on his sim position each frame and the sun orbits that
  focus, so the shadow pass always covers the ground he stands on and costs the
  same anywhere on the map. The map never grows with the world size.
- **Three presets, pure data** (`client/src/quality.ts`): Low = no shadow pass,
  pixel ratio 1, fog x0.8; Medium = 1k shadow map, ratio 1.5, fog x1; High = 2k
  map, ratio 2, fog x1.25. Low is the default (`CLAUDE.md` §5). The chosen
  level persists in `localStorage` (`lifesim.quality`) and cycles on `P` and the
  `GFX` HUD button.
- **The preset also scales the fog**, because draw distance is the cheapest
  lever on fill and geometry: Low hides the draw edge a little earlier rather
  than paying for pixels it cannot afford.
- **The human VAT batch is skipped as a shadow caster.** Its custom shader has
  no matching depth material, so a static silhouette would either lose the
  animation or look wrong. Town meshes on the shared atlas material cast and
  receive (`enableTownShadows`); interiors built later join the sweep when they
  load. A preset change is the only time materials recompile — never per frame.
- **No new dependency.** Three.js's built-in shadow map and `setPixelRatio`.

**Step 13.1 — the action log is bounded, and its counters are absolute.**
- **The leak was the action log, and it was three leaks in one.** The log grew
  for ever (19 records a day), and because the sim posts the whole history to
  the client every tick, it grew the per-tick `postMessage` clone (0.4 ms at
  day 15 → 2.9 ms at day 90), the size of every save (42 KB at day 40 → 270 KB
  at day 263), and — past the limits — the save's validity itself: the server
  rejects a save over 128 KB (crossed around day 125) and over 5000 history
  records (crossed at day 263). A long game quietly stopped being saveable.
- **The log keeps only the newest 1000 records** (`sim/action-log.ts`,
  `MAX_HISTORY`). 1000 records is about fifty days of context, far more than
  any consumer needs to catch up on, and it holds a save at about 54 KB.
- **The counters are ABSOLUTE, and that is the whole trick.** A bounded log
  breaks any consumer that tracks "how far have I read?" by array index: the
  window slides, so index 0 is a different record every tick. So the log also
  carries `count` (how many records have ever been added) and `oldestIndex`
  (the absolute index of the oldest record it still holds). The memory watcher,
  the relationship book and the life-log panel all count in absolute terms
  now, so a trimmed record is never replayed and a new one is never missed.
- **A consumer that falls further behind than the window starts again at the
  oldest record it has** — the trimmed records are gone for good. All three
  consumers use the same rule (the log's own `since()`), so they agree on what
  "new" means. For the relationship book that is the right trade: a chat older
  than the window would warm a relationship long after it made sense. The
  memory watcher and the life-log panel cannot fall behind in practice (both
  run every tick).
- **The absolute counters ride along in the save** (`historyBase`,
  `historyTotal`), so a save and load in the middle of a long game does not
  replay what the consumer already saw. A save from before the counters
  existed still loads: absent means zero, and its records are its whole life.
- **The window is not a ring buffer.** `push` drops the oldest record with
  `shift()` and appends, which reallocates the array's backing store now and
  then. At ~19 records a day that is once every three game days, which is
  nothing next to the per-tick work — and a ring buffer would have made
  "the newest N records" much harder to read for every consumer.
- **No new dependency.** Plain TypeScript arrays and integer counters.

**Step 13.2 — documentation is written from the code, not from memory.**
- **Every fact in the README is traceable to a file.** The controls, the env
  vars, the API routes and the script list were read out of the source, not
  remembered from the step list. A README that drifts from the code is worse
  than no README, so the sections that can go stale (env vars, routes, scripts)
  are written as tables that a reader can check against one directory each.
- **The env table lists every variable the code actually reads**, including the
  ones `CLAUDE.md` §7 does not mention (`LIFESIM_DB_FILE`, `LIFESIM_LIFE_ID`,
  `API_PORT`, `LLM_THINKING`), because a new person setting up the app will
  hit them. The secrets are marked as such and their values are never printed.
- **Three control characters had eaten letters in this file** (`\r` in
  "relationships", `\t` in "talk_to", `\f` in "fetch") — a word processor wrote
  them as escapes. They are repaired here, and the file is now plain UTF-8 with
  no control characters, so it reads correctly everywhere.
- **`README.md` was UTF-16LE**, which made it read as a binary file to every
  tool in the repo. It is now UTF-8, like every other document.
- **The stale `BACKLOG.md` entries were removed rather than kept with a note.**
  "Web Worker boundary (Step 1.7)" and "SQLite schema (Steps 7.1, 8.3)" were
  both done months ago; a backlog that lists finished work is noise that hides
  the real backlog. The entries that are still open moved up, and the ones
  resolved inline (the material count) were dropped.
- **No new dependency.** The README is Markdown; no docs site, no generator.


**Step 13.3 — one API router, served by two processes.**
- **The `/api/*` routing moved out of `server/dev-server.ts` into
  `server/api-router.ts`.** The dev server and the new production server both
  call `handleApiRequest`, so the local build and a deployed build run the same
  routing code, and neither is a copy of the other. The Vercel wrappers in
  `/api/*.ts` already call the same handlers; this step adds no third path.
- **`npm start` is a plain Node server (`server/start.ts`), not `vite preview`.**
  Vite preview does not run the API, so it could never satisfy "the whole app".
  A small static handler (`server/static.ts`) serves `dist/` and falls back to
  `index.html`; hashed assets are cached forever, `index.html` is not.
- **Static files are resolved under `dist/` and checked against path
  traversal.** A `../` in the URL is refused (403) or falls back to
  `index.html`, never a file outside the build folder.
- **No new dependency.** `node:http`, `node:fs` and `node:path` cover it.

**Step 13.4 — one Vercel adapter, dashboard settings, and a secret scan in the build.**
- **All five `/api/*` wrappers now share `server/vercel.ts`.** Before this step
  each wrapper carried its own copy of the header-normalising, body-reading and
  store-migration code (about 30 lines repeated five times). The shared adapter
  converts the platform `Request` into the plain shape the handlers already take
  and converts the result back, so the only per-route code left is the one call
  to the real handler. Same code locally and on Vercel; no second copy of the
  API.
- **The store is built once per function instance and migrated lazily.** Vercel
  reuses a warm instance, so re-opening the store per request would be waste;
  the old wrappers already did this, the adapter keeps it. If the store cannot
  open, an offline store answers every call with `StoreUnavailableError`, so the
  handlers return `storeOffline` instead of the function crashing — the same
  degraded path the browser already retries.
- **No `vercel.json`.** The Vite root (`client/`) and `build.outDir`
  (`../dist`) are already set, and Vercel detects the root `/api/*.ts` files as
  functions with no rewrites (the browser calls same-origin `/api/*`). Every
  remaining setting is a dashboard field the owner can see; a config file would
  duplicate them invisibly.
- **`scan:secrets` runs inside `npm run build`.** A secret reaches the browser
  only if it is built into the bundle, so the scan runs on the exact output the
  deploy ships. It checks three things: a secret's real value (when set on the
  build machine), a secret's variable name (a `VITE_` prefix is how Vite would
  ship one), and secret-like token prefixes (`sk-…`, JWT-shaped). It never prints
  a value. A clean build is the proof that no secret is in the client.
- **`db:migrate` uses the app's own `storeFromEnv`.** The same choice (Turso when
  both vars are set, else SQLite) and the same `MIGRATIONS` array run from the
  owner's shell, so the production tables are created by the same code that
  would create them on first request — no separate SQL to drift.
- **`smoke` writes only to a throwaway life id** (`smoke-<timestamp>`) and reads
  it back, so a post-deploy check never touches the real life. It refuses to run
  without `APP_ACCESS_PASSWORD` and never prints the password or the key.
- **`tsconfig` now includes `api/`.** The wrappers were never type-checked as
  part of `npm run build` before; adding the folder makes a broken wrapper fail
  the build instead of the deploy.
- **`.vercel/` is git-ignored.** The Vercel CLI writes it; the repo must not
  carry it, and the owner does not use the CLI here anyway.
- **No new dependency.** `Request`/`Response` are built into Node 24 and Vercel's
  runtime; the scan is `node:fs`, the smoke test is `fetch`.
