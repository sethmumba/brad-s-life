# CLAUDE.md — Rules for building "LifeSim"

You are building a 3D, AI-driven life simulation that revolves around ONE main character living a believable life in a full world (people, animals, farms, school, airport, roads, cars). Read this file at the start of every session. Then read `world.md` (what we are building) and `instruction.md` (the step list).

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
2. The **API key never appears in browser code**, the repo, logs, or commits. It lives only in `.env` (git-ignored) and is read only by `/server`.
3. Every LLM response is **validated** against the fixed action list and real world IDs. Invalid output is rejected and the fallback AI is used. Never execute unvalidated output.
4. The LLM never moves the body directly. It outputs JSON actions; the sim executes them.
5. Use **seeded randomness** (one seeded RNG, never bare `Math.random()` in sim code) so runs are reproducible.
6. Do not add a dependency without a one-line reason in `DECISIONS.md`.
7. Do not start the next step until the current step's "Done when" checks pass.

## 3. Folder structure

```
/client     renderer, camera, UI, debug panels (Three.js allowed here only)
/sim        clock, world graph, agents, needs, actions, traffic (NO Three.js)
/mind       prompts, memory, retrieval, planner, validators, fallback AI (NO Three.js)
/server     LLM proxy, persistence (SQLite), rate limiting, cost logging, notifier
/assets     models, textures
/tests      headless sim + mind tests
/scripts    notify.mjs and helper scripts
```

## 4. Tech stack

- TypeScript everywhere, strict mode on.
- Frontend: Three.js + Vite.
- Sim core: plain TypeScript in a Web Worker, also runnable headless in Node.
- Backend: small Node server (Express or Fastify) proxying LLM calls.
- Storage: SQLite (better-sqlite3) for memories, relationships, save games.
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

## 7. Environment variables (`.env`, never committed)

```
LLM_BASE_URL=https://100milionseek.top/v1
LLM_API_KEY=                 # secret, server only
LLM_MODEL=deepseek-v4.1-flash-free
LLM_MAX_CONCURRENT=4         # provider allows 5 parallel requests per account
LLM_MAX_OUTPUT_TOKENS=1500
LLM_TIMEOUT_MS=20000
LLM_RETRIES=2
LLM_CALL_BUDGET_PER_GAME_HOUR=6
LLM_DAILY_TOKEN_SOFT_LIMIT=20000000
SMTP_HOST=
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
- **Max 5 parallel requests per account.** Queue extra calls in the server and respect `LLM_MAX_CONCURRENT`.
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

Work on **one step at a time** from `instruction.md`.

For every step:
1. State the step number and goal in one sentence.
2. Do only that step. No extra features, no jumping ahead.
3. Run the step's "Done when" checks (build, tests, run the app). Fix failures before continuing.
4. Update `PROGRESS.md` (step number, what changed, how to run it, known issues).
5. Commit with message `step X.Y: short description`.
6. Run: `node scripts/notify.mjs "Step X.Y done: <2-3 sentence summary, what works, what's next>"`
   - If email is not configured, notify.mjs prints the message and writes it to `notifications.log`. That is fine. Do not stop because of it.
7. **STOP.** Print "Step X.Y complete. Say 'next' to continue." and wait for the owner. Do not begin the next step on your own.

If a step is blocked, send a notify message starting with `BLOCKED:` explaining why, then stop.

## 9. Code quality

- Small files, small functions, clear names. One responsibility per module.
- Every sim and mind module gets headless unit tests.
- Comments explain *why*, not *what*.
- Log LLM calls (tokens in/out, latency, cost estimate) to the cost log. Never log the API key or full secrets.
- Keep `README.md` current with how to install, run, test.

## 10. Scope control

The character is the product. Get one believable day working before adding the airport. If you feel tempted to add something not in the current step, write it into `BACKLOG.md` instead and move on.

##
Visuals are skins over sim data. Building footprints, entrances, smart object positions and road/lane geometry live in sim data files, not in models. Renderer code reads that data and draws it. Never put gameplay data inside a model, and never make the sim depend on how something looks. Every visual asset must be replaceable without changing /sim or /mind.