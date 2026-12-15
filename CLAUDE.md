# CLAUDE.md — Rules for building "LifeSim"

You are building a 3D, AI-driven life simulation that revolves around ONE main character living a believable life in a full world (people, animals, farms, school, airport, roads, cars). Read this file at the start of every session. Then read `WORLD.md` (what we are building) and `INSTRUCTION.md` (the step list). When the owner points you to it, follow `UPGRADES.md` (bug fixes, the big city and visual upgrade, the desktop release) and read only the sections of `CITY.md` that a step names.

## 1. The one rule everything depends on

**The LLM NEVER runs inside the frame loop or the sim tick.** It is slow, costs money, and can fail. Three layers run at different speeds:

```
RENDER LAYER      60 fps        Three.js, interpolation only
SIMULATION LAYER  5-10 ticks/s  fixed step, deterministic code only (Web Worker)
MIND LAYER        async         LLM: plans, decisions, dialogue, reflection
                                returns structured actions into a queue
```

- If the LLM is slow, down, or returns garbage, the **fallback utility-AI** picks the action. The world must never freeze.
- The LLM decides **what and why**. Code handles **how** (pathfinding, animation, timing).

## 2. Hard rules (never break these)

1. `/sim` and `/mind` must **never import Three.js** or touch the DOM. They must run headless in Node.
2. **Secrets never appear in browser code, the repo, logs, or commits.** That covers the LLM API key, the Turso token and the app password. They live only in `.env` locally and in the Vercel dashboard in production, and are read only by server code. **Never give a secret a `VITE_` prefix** (Vite sends those to the browser).
3. Every LLM response is **validated** against the fixed action list and real world IDs. Invalid output is rejected and the fallback AI is used. Never execute unvalidated output.
4. The LLM never moves the body directly. It outputs JSON actions; the sim executes them.
5. Use **seeded randomness** (one seeded RNG, never bare `Math.random()` in sim code) so runs are reproducible.
6. Do not add a dependency without a one-line reason in `DECISIONS.md`.
7. Do not start the next step until the current step's "Done when" checks pass.
8. **Never load anything from `assets/raw/`.** It is a git-ignored source folder (see §12).
9. **Never deploy and never `git push`.** The owner does both (see §14).

## 3. Folder structure

```
/client     renderer, camera, UI, debug panels (Three.js allowed here only)
/sim        clock, world graph, agents, needs, actions, traffic (NO Three.js)
/mind       prompts, memory, retrieval, planner, validators, fallback AI (NO Three.js)
/server     request handlers (LLM proxy, memories, saves), Store, rate limiting, cost logging
/api        thin Vercel wrappers that import the handlers from /server (no logic here)
/assets     models/ (optimised, tracked in git) and raw/ (downloaded packs, git-ignored)
/tests      headless sim + mind tests
/scripts    notify.mjs, import-assets.mjs and helper scripts
```

## 4. Tech stack

- TypeScript everywhere, strict mode on.
- Frontend: Three.js + Vite.
- Sim core: plain TypeScript in a Web Worker, also runnable headless in Node.
- Backend: API handlers are **plain request handlers** in `/server`, used by a small local dev server and, in production, by thin wrappers in the root `/api` folder that Vercel runs as serverless functions. No handler may depend on in-memory server state for correctness (serverless instances do not share memory).
- Storage: everything persistent (memories, relationships, saves, cost log) goes through a **`Store` interface**. Two implementations: a local SQLite file for development and **Turso (libSQL)** in production, chosen automatically by whether `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are set. Every table has a `life_id`. Queries use indexes and `LIMIT` (Turso bills rows scanned). If the Store is unreachable or over its free limit, the game keeps running and the browser queues unsaved records and retries.
- Tests: Vitest.
- LLM access: one `LLMClient` interface in `/mind`. Provider is configured by env vars (see §7). Assume an OpenAI-style `/v1/chat/completions` API unless the provider docs say otherwise. Do not hardcode provider details outside the one adapter file.

## 5. Visual style and performance budget

Goal: **low quality for high FPS, but still good-looking.** Stylised low-poly with strong colour, fog, and good lighting, not ugly.

- Instanced meshes for anything repeated (trees, cars, crowd, buildings, props, crops).
- Low-poly models, shared texture atlas, very few materials (target under 15).
- Under ~300 draw calls. Shadows only near the camera (single directional light, small shadow frustum).
- LOD + chunk streaming: load and render only what is near the camera. Fog hides draw distance.
- Day/night = sky colour + sun angle + light colour, not heavy real-time lighting.
- Distant agents are simulated at **location level** (no position, no animation) and only materialize near the camera.
- Add a quality setting (Low / Medium / High) from the start. Default is Low. Low must hold 60 fps on a mid-range laptop.
- Never allocate in the frame loop (reuse vectors, matrices, arrays).
- Keep an on-screen FPS / draw-call / triangle counter at all times.

## 6. Tiered AI

| Tier | Who | Intelligence |
|---|---|---|
| 1 | Main character | Full LLM brain + utility-AI fallback |
| 2 | Family, friends, coworkers (~5-15) | Utility AI; LLM only for conversations and big moments |
| 3 | Crowds, pedestrians, drivers | Rule-based, no LLM |
| 4 | Animals | Simple state machines (idle, wander, graze, flee) |

## 7. Environment variables (`.env` locally, Vercel dashboard in production, never committed)

```
LLM_BASE_URL=https://100milionseek.top/v1
LLM_API_KEY=                 # secret, server only
LLM_MODEL=deepseek-v4.1-flash-free
LLM_MAX_CONCURRENT=4         # provider allows 5 parallel requests per account
LLM_MAX_OUTPUT_TOKENS=1500
LLM_TIMEOUT_MS=20000         # must stay below the serverless function time limit
LLM_RETRIES=2
LLM_CALL_BUDGET_PER_GAME_HOUR=6
LLM_DAILY_TOKEN_SOFT_LIMIT=20000000
TURSO_DATABASE_URL=          # production only; leave empty locally to use the SQLite file
TURSO_AUTH_TOKEN=            # secret, server only
APP_ACCESS_PASSWORD=         # secret; every /api route requires it (private app)
SMTP_HOST=                   # SMTP_* and NOTIFY_* are local development only, not needed on Vercel
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
NOTIFY_FROM=
NOTIFY_TO=                   # the owner's email address
```

Ship a `.env.example` with these keys, empty secrets, and the non-secret defaults above. Never print real values.

## 7b. LLM provider facts (from the official docs)

- OpenAI-compatible: `POST {LLM_BASE_URL}/chat/completions`, `Authorization: Bearer <key>`, model `deepseek-v4.1-flash-free`.
- Supports streaming and tools. **JSON mode is not documented**, so prompt for strict JSON and validate it ourselves (strip code fences, then parse, then schema-check).
- Context 198K tokens, max output 64K, request body max 4 MB.
- **Max 5 parallel requests per account.** The app is private and single-user, so enforce `LLM_MAX_CONCURRENT` with a queue in the client mind layer, plus best-effort limits on the server. Never rely on server memory for this.
- Error handling (every case must end in the fallback AI, never a crash or freeze):
  - `429 session_limit_reached`: wait, then retry.
  - `429 daily_quota_exceeded`: use the fallback AI until `reset_at` (00:00 UTC), and stop sending calls until then.
  - `503 upstream_saturated / upstream_busy`: retry after the `Retry-After` seconds.
  - `502 upstream_error`: retry (failed requests are not counted).
  - `401`: stop and send a `BLOCKED:` notification (bad or missing key).
  - `400 context_length_exceeded`: shorten the prompt and retry once.
- Read the `x-quota-remaining` response header on every call and record it in the cost log.
- Daily allowance is 100M tokens per UTC day, so cost is not the main limit; latency and the call budget are.

## 8. The working protocol (follow exactly)

Work on **one step at a time** from `instruction.md`, or from `upgrades.md` when the owner points you to it (same protocol, step ids like `F.3` or `14.5`).

For every step:
1. State the step number and goal in one sentence.
2. Do only that step. No extra features, no jumping ahead.
3. Run the step's "Done when" checks (build, tests, run the app). Fix failures before continuing.
4. Update `PROGRESS.md` (step number, what changed, how to run it, known issues). After updating PROGRESS.md, run `npm run progress:archive`. PROGRESS.md is append-only: add new entries at the END, never rewrite or truncate it; only the archive script may move old entries, and never read docs/progress-archive.md unless the owner asks.
5. Commit locally on the `dev` branch with message `step X.Y: short description`. Do not push (see §14).
6. Run: `node scripts/notify.mjs "Step X.Y done: <2-3 sentence summary, what works, what's next>"`
   - If email is not configured, notify.mjs prints the message and writes it to `notifications.log`. That is fine. Do not stop because of it.
7. **STOP.** Print "Step X.Y complete. Say 'next' to continue." and wait for the owner. Do not begin the next step on your own.

If a step is blocked, send a notify message starting with `BLOCKED:` explaining why, then stop.

## 9. Code quality

- Small files, small functions, clear names. One responsibility per module.
- Every sim and mind module gets headless unit tests.
- Comments explain *why*, not *what*.
- Log LLM calls (tokens in/out, latency, cost estimate) to the cost log. Never log the API key, the Turso token, the app password or other secrets.
- Keep `README.md` current with how to install, run, test.

## 10. Scope control

The character is the product. Get one believable day working before adding the airport. If you feel tempted to add something not in the current step, write it into `BACKLOG.md` instead and move on.

## 11. Visuals are skins over sim data

Visuals are skins over sim data. Building footprints, entrances, smart object positions and road/lane geometry live in sim data files, not in models. Renderer code reads that data and draws it. Never put gameplay data inside a model, and never make the sim depend on how something looks. Every visual asset must be replaceable without changing /sim or /mind.

## 12. Assets: raw vs models

- `assets/raw/` holds downloaded asset packs (CC0 only). It is **git-ignored** and is a source folder only. **No code may load from it.**
- `assets/models/` holds the optimised models the game actually uses. It is **tracked in git and must never be ignored**. It is filled by `scripts/import-assets.mjs` (built in Phase 14, Step 14.15), which copies each pack's licence file alongside.
- A fresh clone with `assets/raw/` missing must still run with the full visuals.
- The owner downloads asset packs. Never fetch packs from the internet yourself. Record each pack's name, source and licence in `DECISIONS.md`.
- Keep audio files small and compressed. Never commit a file over 50 MB.

## 13. Persistence and privacy

- The app is **private and single-user**. Every `/api/*` route requires the password in `APP_ACCESS_PASSWORD` (sent in the `x-app-password` header, compared in constant time). Missing or wrong password returns 401.
- Memories, relationships and saves live in the hosted database (Turso) in production, keyed by `life_id`, with a local browser backup copy of saves.
- Never write code that would let an unauthenticated caller read or write the database or call the LLM.

## 14. Git and deployment rules

- The owner deploys through Vercel's GitHub integration, so **every push can publish live**. Therefore:
  - **Never run `git push`** unless the owner explicitly asks in that message. Commit locally only.
  - **Work on the `dev` branch.** Never commit to or merge into `main`. The owner merges `dev` into `main` to publish.
  - **Never run the `vercel` CLI**, create or link a Vercel project, or create or use deployment tokens.
  - **Never request, print or store** deployment tokens, API keys or database tokens. If a step needs one, tell the owner what to set and where, and use a local fallback.
- Keep `.env`, `.env.local`, `.vercel/` and `assets/raw/` in `.gitignore`.

## 15. Fixes, the big city and the design documents

- `upgrades.md` holds the bug-fix steps (F.1-F.15), Phase 14 (the big city, then the visual upgrade) and Phase 15 (the desktop release). Start it only when the owner says so.
- **`city.md` is the design of the city and overrides `world.md` for layout and scale from Phase 14 onward.** Do not invent a layout: implement the spec, read only the sections a step names, and record any change in `DECISIONS.md` and in `city.md`.
- **Fixes are reproduce-first:** write a failing test, fix the cause with the smallest change, see it pass. Keep `BUGS.md` current.
- Phase 14 Part A may change sim **data** (maps, roads, buildings, parking, transport) but never sim **logic**. Part B must not change the simulation at all: the seeded-run hash recorded at Step 14.12 must stay identical.
- Keep the old mini map available behind `MAP=mini` for tests.
- User-facing text never shows coordinates or raw ids; use names and addresses.