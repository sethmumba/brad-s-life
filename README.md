# LifeSim

A 3D, AI-driven life simulation. One person — Alex Morgan, 29, an office worker in
the town of Brightwater — lives a continuous life in a full world: family, friends,
a job, a dog, shops, a farm, a school, an airport, traffic, weather and seasons.
You watch him, and you can nudge him.

The LLM decides **what** Alex does and **why**. Plain TypeScript decides **how**:
pathfinding, timing, animation and physics. If the LLM is slow, down or wrong, a
utility AI takes over and the world never freezes.

> The character is the product. This is not a quest game — it is a normal Tuesday
> that keeps going.

---

## Requirements

- **Node.js 24+** — the sim runs `.ts` files directly under Node's type stripping,
  so there is no build step for the headless parts.
- **npm 11+**
- A modern browser with WebGL (Chrome, Edge, Firefox or Safari).
- Optional, for the AI brain: an LLM API key and a password for the app.

No database server is needed locally — the app uses a local SQLite file. Turso is
only for production.

## Install

```bash
npm install
```

## Run

Two processes: the API server (which proxies the LLM and stores memories, saves
and the cost log) and the Vite dev server (which serves the app).

```bash
# Terminal 1 — the API server, on http://localhost:8787
npm run dev:api

# Terminal 2 — the app, on http://localhost:5173
npm run dev
```

Open <http://localhost:5173>.

### Production build (one process)

```bash
npm run build     # type-check + build the client into dist/
npm start         # one server on http://localhost:8787: dist/ + /api/*
```

`npm start` serves the built client and answers `/api/*` through the **same
handlers** the dev server and the Vercel functions use — there is no second copy
of the API. Set `PORT` to change the port. It reads `.env` the same way
(`node --env-file-if-exists=.env`), and needs no Vite or dev dependencies.

**The app runs without the API server.** The world, the sim and the utility-AI
brain all work offline; you just get no LLM dialogue, no server-side memories and
no server-side saves. The API server answers `503` until `.env` is filled in.

### Environment setup

Copy `.env.example` to `.env` and fill in the secrets:

```bash
cp .env.example .env    # Windows: copy .env.example .env
```

`.env` is git-ignored and is read **only by server code** — never by the browser.
No variable here may have a `VITE_` prefix; Vite would ship it to the client.

| Variable | Required | What it does |
|---|---|---|
| `LLM_BASE_URL` | for the AI brain | OpenAI-compatible API base, e.g. `https://100milionseek.top/v1` |
| `LLM_API_KEY` | for the AI brain | **Secret.** The provider key. Server only |
| `LLM_MODEL` | for the AI brain | Model name, e.g. `deepseek-v4.1-flash-free` |
| `LLM_MAX_CONCURRENT` | no (default 4) | Parallel calls to the provider. The provider allows 5 |
| `LLM_MAX_OUTPUT_TOKENS` | no (default 1500) | Cap on the reply size |
| `LLM_TIMEOUT_MS` | no (default 20000) | Per-request timeout. Keep below the serverless function limit |
| `LLM_RETRIES` | no (default 2) | Retries in the mind layer |
| `LLM_CALL_BUDGET_PER_GAME_HOUR` | no (default 6) | Hard cap on LLM calls per game hour |
| `LLM_DAILY_TOKEN_SOFT_LIMIT` | no (default 20000000) | Daily token soft limit |
| `LLM_THINKING` | no (default `off`) | `off` asks the reasoning model not to think first. `off` is measurably faster and shorter |
| `APP_ACCESS_PASSWORD` | **yes, for any API use** | **Secret.** Every `/api/*` route requires it in the `x-app-password` header |
| `TURSO_DATABASE_URL` | production only | Turso database URL. Empty locally → a SQLite file is used |
| `TURSO_AUTH_TOKEN` | production only | **Secret.** Turso auth token |
| `LIFESIM_DB_FILE` | no (default `lifesim.sqlite`) | The local SQLite file used when Turso is not configured |
| `LIFESIM_LIFE_ID` | no (default `dev-life`) | Which life the dev API server reads and writes |
| `API_PORT` | no (default 8787) | Port for the API dev server. Vite proxies `/api` here |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | no | SMTP for `scripts/notify.mjs`. Local development only |
| `NOTIFY_FROM`, `NOTIFY_TO` | no | Sender and recipient for the same script |

Verify without printing any secret:

```bash
npm run config:check
```

It prints `<set>` / `<empty>` for the key, never the key itself.

### Using the AI brain

1. Fill in `.env` and start `npm run dev:api`.
2. In the app, click the **🔒** button in the top-right HUD and type
   `APP_ACCESS_PASSWORD`.
3. The lock turns green and the LLM mind switches on: a day plan at the morning,
   trigger-based decisions during the day, conversations, and a nightly reflection.

The password is held **in memory for the session only** — it is never written to
`localStorage`, a cookie or disk. Without it the app falls back to the utility AI
and Alex still lives a full day.

## Test

```bash
npm test          # Vitest: 85 files, 790 tests, all headless
npm run lint      # ESLint
npm run build     # type-check (tsc --noEmit) + production build to dist/
```

The test suite never needs a browser, a network or an API key: the sim and mind
layers are headless by design (`/sim` and `/mind` never import Three.js or touch
the DOM).

## Controls

Press **H** in the app for this card, or click the **?** button.

| Key | Action |
|---|---|
| **Click** | Inspect what you point at (a person, car, animal or building). Click empty ground to walk Alex there |
| **Hover** | See a named person's name |
| **Minimap click** | Walk to that spot. The cyan dot is Alex |
| **F** | Toggle follow ↔ free-fly camera (from the map view, jump back to Alex) |
| **M** | Toggle follow ↔ map (overview) camera |
| **Home** | Reset the map view to the whole town |
| **WASD** / arrows | Fly: move. Map: pan. **Q**/**E**: down/up or rotate. **Shift**: fast |
| **Drag** | Follow/fly: orbit. Map: pan (right-drag or Alt-drag to orbit) |
| **Scroll** | Follow: zoom. Map: zoom to cursor |
| **Double-click** | Map: glide to that point |
| **G** | Toggle the pedestrian-graph debug overlay |
| **L** | Toggle the lane-graph debug overlay |
| **R** | Force roofs on/off (normally they cut away when Alex is inside) |
| **N** | Mute / unmute the ambient sound |
| **P** | Cycle graphics quality: Low → Medium → High (default **Low**) |
| **H** | Toggle the controls card |
| **F3** | Toggle the debug panel (brain inspector, cost log, mind stats) |
| **Esc** | Close the inspector card or the password dialog |

### HUD buttons

Top right: **speed** (`Pause`, `1×`, `2×`, `5×`, `20×`), **💾** save now,
**🔁** start a new seeded game, **🔒** app password, **🔇** mute, **GFX** quality,
**Map** camera mode. Top left: FPS / draw calls / triangles, the needs bars, and
the inspector card. Bottom right: the life log and dialogue bubbles. Bottom left:
the controls card. The minimap sits top right.

### Speed

1 real second = 1 game minute at 1×, so a game day takes 24 real minutes. The
sim always ticks at 6 ticks/second; the speed multiplier only changes how much
game time one tick advances, so the sim stays deterministic at every speed.

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│  BROWSER  (client/)                          Three.js, 60 fps  │
│                                                                 │
│  main.ts ── scene, camera rig, HUD, render loop (interpolation) │
│     │                                                           │
│     │  postMessage  ← SimState (every tick) ─┐                  │
│     │  postMessage  → speed / walk / save ───┤                  │
│     ▼                                       ▼                  │
│  worker.ts  ◀── Web Worker: 6 ticks/s, fixed step ──┐           │
│                                                      │           │
│  ┌───────────────────────────────────────────────────┴────────┐ │
│  │  SIM  (sim/)      no Three.js, no DOM, deterministic        │ │
│  │  clock · needs · actions · utility AI · agents · traffic    │ │
│  │  crowds · pedestrians · animals · weather · calendar        │ │
│  │  paths (A*), lanes, smart objects, locations, saves         │ │
│  └────────────────────────────────────────────────────────────┘ │
│         │  the sim calls the mind; the mind never moves the body │
│         ▼                                                       │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │  MIND  (mind/)      no Three.js, no DOM, async              │ │
│  │  planner · decision · triggers · prompt · validator         │ │
│  │  retrieval · reflection · dialogue · watchdog              │ │
│  └────────────────────────────────────────────────────────────┘ │
│         │  fetch('/api/llm')  with the x-app-password header     │
│         ▼                                                       │
│  ┌────────────────────────────────────────────────────────────┐ │
│  │  SERVER  (server/)  plain handlers, no in-memory truth      │ │
│  │  llm-adapter (the only provider-aware file) · llm-handler   │ │
│  │  memories · relationships · saves · cost-log · auth         │ │
│  │  Store interface → SQLiteStore | TursoStore                 │ │
│  └────────────────────────────────────────────────────────────┘ │
│         │                                                       │
│         ▼  api/*.ts are thin Vercel wrappers: same handlers   │
└─────────────────────────────────────────────────────────────────┘
```

### The one rule everything depends on

The LLM never runs inside the frame loop or the sim tick. Three layers run at
different speeds:

| Layer | Speed | What runs there |
|---|---|---|
| Render | 60 fps | Three.js. Interpolation only |
| Simulation | 6 ticks/s | Fixed step, deterministic, in a Web Worker |
| Mind | async | LLM: plans, decisions, dialogue, reflection |

The LLM outputs validated JSON actions into a queue; the sim executes them. If the
LLM is slow, down, or returns garbage, the **fallback utility AI** picks the
action and the world keeps moving. Every LLM reply is validated against the fixed
action list and against real world IDs before anything runs — invalid output is
rejected, never executed.

### Folder layout

| Folder | Contents |
|---|---|
| `client/` | Renderer, camera, HUD, debug panels. The only place Three.js is allowed |
| `sim/` | Clock, world graph, agents, needs, actions, traffic. **No Three.js, no DOM** |
| `mind/` | Prompts, memory retrieval, planner, validators, fallback paths. **No Three.js, no DOM** |
| `server/` | Request handlers: the LLM proxy, memories, relationships, saves, the `Store` |
| `api/` | Thin Vercel wrappers that import the handlers from `/server`. No logic |
| `assets/` | `models/` (optimised, tracked in git) and `raw/` (downloaded packs, git-ignored) |
| `tests/` | Headless sim and mind tests |
| `scripts/` | The notification script, the profiling and check scripts |

**Visuals are skins over sim data.** Building footprints, entrances, smart-object
positions and road geometry live in `/sim`; the renderer reads them. No gameplay
data lives in a model, and every visual asset is replaceable without touching
`/sim` or `/mind`.

### API routes

Every `/api/*` route requires the app password in the `x-app-password` header,
compared in constant time. Missing or wrong → `401`.

| Route | Method | What it does |
|---|---|---|
| `/api/llm` | POST | Proxy to the LLM provider. Logs the call to the cost log |
| `/api/memories` | GET / POST | Read the recent memories of a life; append a validated batch |
| `/api/relationships` | GET / POST | Read / upsert relationship scores and notes |
| `/api/saves` | GET / POST | Read / write the one save snapshot per life |
| `/api/cost-log` | GET | LLM calls per game hour, latency, tokens, failures |

`api/*.ts` are thin wrappers over the handlers in `/server`, so the local dev
server and the Vercel functions call exactly the same code. Nothing on the server
depends on in-memory state for correctness.

### Storage

Everything persistent goes through one `Store` interface with two
implementations, chosen automatically:

- **Turso (libSQL)** in production, when `TURSO_DATABASE_URL` and
  `TURSO_AUTH_TOKEN` are both set.
- **A local SQLite file** otherwise (`node:sqlite`, built into Node 24 — no
  native build, no dependency).

Both run the same five migrations: `cost_log`, `memories`, `saves`,
`relationships` and the `lifesim_migrations` ledger. Every table has a `life_id`
column, every query uses an index and a `LIMIT` (Turso bills rows scanned), and
every read is bounded.

If the store is unreachable or over its free limit, **the game keeps running**:
the browser queues unsaved records and retries with backoff, and the debug panel
shows a "store offline" flag.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server for `/client`, on :5173 |
| `npm run dev:api` | The API server (same handlers as `/api/*.ts`), on :8787 |
| `npm run build` | Type-check everything, then production build to `dist/` |
| `npm start` | One process: serve `dist/` and `/api/*` on :8787 (set `PORT` to change) |
| `npm test` | Vitest (headless sim + mind tests) |
| `npm run lint` | ESLint |
| `npm run format` | Prettier write |
| `npm run config:check` | Load `.env` and print the non-secret server config |
| `npm run db:migrate` | Apply the store migrations to Turso (when `TURSO_*` is set) or the local SQLite file |
| `npm run scan:secrets` | Fail if the built client bundle contains a secret or a secret's name |
| `npm run smoke -- <url>` | Post-deploy check against a URL: 401 on a wrong password, an LLM reply, a memory round trip, a save round trip |
| `npm run sim:headless` | Run one game day headless in Node, no browser |
| `npm run sim:fast-forward` | Run seeded days headless (`--seed 1 --days 2 --save out.json`); prints a digest and checks the save round trip |
| `npm run profile` | Sim tick, memory, render and LLM spend numbers for `FINDINGS.md` |
| `npm run check:stability -- [days]` | Long-run stability (default 90 days): no crashes, no stuck actions, bounded memory, valid saves |
| `npm run check:live-hour -- [minutes]` | One-hour live session in headless Chrome: heap, DOM, console, draw calls (needs `npm run dev` running) |
| `npm run progress:archive` | Move the oldest `PROGRESS.md` entries into `docs/progress-archive.md` |
| `node scripts/check-optimise.mjs [days]` | 30-day headless run: wall time, tick cost, LLM calls against the per-game-hour budget |

There are also ~45 one-off check scripts in `scripts/` (`check-town.mjs`,
`check-traffic.mjs`, `check-atlas.mjs`, …). Each one drives the app in headless
Chrome and prints `CHECK OK` or `PASS`. They are the step-by-step verification
tools, not a test suite: run one by name when you want to check that area.

## Performance

Measured numbers live in [`FINDINGS.md`](FINDINGS.md). The targets
(`CLAUDE.md` §5) and where they stand:

| Budget | Target | Measured |
|---|---|---|
| Draw calls | under ~300 | 50–75 in every fixed view |
| Materials | under 15 | 5, on one procedural texture atlas |
| Triangles | under ~300k | ~11k on screen |
| Sim tick | under 5 ms avg | ~1.1 ms at 1× (the shipping speed). ~3.8 ms at 20× fast-forward |
| Frame rate | 60 fps at Low | Needs the owner's GPU — the automated checks use a software rasteriser, so their fps figure is not representative |

The sim runs at 6 ticks/s and the renderer interpolates between ticks, so the
character moves smoothly regardless of the tick rate.

## Project documents

| File | What it is |
|---|---|
| [`CLAUDE.md`](CLAUDE.md) | The rules. Read this first |
| [`WORLD.md`](WORLD.md) | What we are building: the target world and Alex's life |
| [`INSTRUCTION.md`](INSTRUCTION.md) | The step list, Phase 0 to 13 |
| [`PROGRESS.md`](PROGRESS.md) | The build log. One entry per completed step |
| [`DECISIONS.md`](DECISIONS.md) | Architecture and dependency log — one line per non-obvious decision |
| [`BACKLOG.md`](BACKLOG.md) | Ideas parked outside the current step |
| [`FINDINGS.md`](FINDINGS.md) | The measured performance baseline |
| [`UPGRADES.md`](UPGRADES.md) | Bug fixes (F.1–F.15), Phase 14 (the big city and visual upgrade), Phase 15 (the desktop release). **Not started** |
| [`CITY.md`](CITY.md) | The design bible for the big city. Read only the sections a Phase 14 step names |

## Git workflow

Work happens on the **`dev`** branch. The owner merges `dev` into `main` to
publish. Never commit to `main`, never push, never deploy from a build step —
the owner does the pushing and the deploying.

```bash
git switch dev
# ... work ...
git add -A
git commit -m "step 13.2: documentation"
```

## Deploy to Vercel (the owner does this)

The repo is ready for Vercel's GitHub integration. **The owner deploys**; no
build step here pushes, deploys or touches secrets. Every push to a branch makes
a preview deployment, and merging `dev` into `main` publishes to production.

### 1. Push `dev`, merge to `main`

```bash
git switch dev
git push origin dev
# open a PR on GitHub, or merge locally:
git switch main
git merge dev
git push origin main
```

### 2. Import the repo in Vercel

1. **Add New → Project**, pick the GitHub repo.
2. **Framework Preset:** Vite.
3. **Build Command:** `npm run build`
4. **Output Directory:** `dist`
5. **Install Command:** `npm install`
6. **Node.js Version:** `24.x` (the server code uses `node:sqlite` and Node's
   TypeScript type stripping).
7. **Production Branch:** `main`.

`vite.config.ts` sets `build.outDir: '../dist'`, so the build writes to the
repo-root `dist/`, which is what the Output Directory above points at. The root
`/api/*.ts` files are picked up as serverless functions automatically; the
browser calls the same-origin `/api/*` paths, so no rewrites are needed. There
is no `vercel.json`.

### 3. Environment variables

Set these in **Project → Settings → Environment Variables**. None may start with
`VITE_` (Vite would ship those to the browser). Vercel keeps separate values for
**Production** and **Preview**: set them in both, and use a **separate Turso
database for Preview** so a test run never touches the real life.

| Variable | Production | Preview | Notes |
|---|---|---|---|
| `LLM_BASE_URL` | yes | yes | e.g. `https://100milionseek.top/v1` |
| `LLM_API_KEY` | yes | yes | **Secret.** Server only |
| `LLM_MODEL` | yes | yes | e.g. `deepseek-v4.1-flash-free` |
| `LLM_MAX_CONCURRENT` | yes | yes | default 4 (provider allows 5) |
| `LLM_MAX_OUTPUT_TOKENS` | yes | yes | default 1500 |
| `LLM_TIMEOUT_MS` | yes | yes | keep below the function timeout (see below) |
| `LLM_RETRIES` | yes | yes | default 2 |
| `LLM_CALL_BUDGET_PER_GAME_HOUR` | yes | yes | default 6 |
| `LLM_DAILY_TOKEN_SOFT_LIMIT` | yes | yes | default 20000000 |
| `TURSO_DATABASE_URL` | yes | yes | the libSQL URL; a different DB for Preview |
| `TURSO_AUTH_TOKEN` | yes | yes | **Secret.** Turso auth token |
| `APP_ACCESS_PASSWORD` | yes | yes | **Secret.** Required by every `/api/*` route |
| `LIFESIM_LIFE_ID` | no | no | defaults to `main`; leave unset |

`SMTP_*` and `NOTIFY_*` are **local development only** and are not needed on
Vercel.

**Function timeout:** Vercel Hobby truncates serverless functions at 60 s, Pro at
300 s. Keep `LLM_TIMEOUT_MS` below that (the `.env.example` default of 60000 sits
right at the Hobby limit, so set it to `20000` or lower for Hobby). The mind
layer's client timeout fires first, so the fallback AI takes over without waiting
for the function to be cut off.

### 4. Create the Turso database and run the migrations

1. Create a database at <https://turso.tech> (or with `turso db create`).
2. Create an auth token (`turso db tokens create <db>`).
3. Copy the database URL and token into your local `.env` **or** export them in
   your shell, then run the migrations against it:

```bash
# .env approach: put the Turso vars in .env, then:
npm run db:migrate

# shell approach:
export TURSO_DATABASE_URL='libsql://...'
export TURSO_AUTH_TOKEN='...'
npm run db:migrate
```

`npm run db:migrate` applies the same migrations the app runs on first request.
It prints only the target (`Turso` or `local SQLite`), never a secret. Do this
once per database (production and, if you made one, preview).

### 5. Protect previews

Turn on **Deployment Protection** (or **Password Protection**) for preview
deployments in Vercel, and keep `APP_ACCESS_PASSWORD` for production. The app is
private and single-user; every `/api/*` route already requires that password.

### 6. Run the smoke test

After the first deploy, with `APP_ACCESS_PASSWORD` set locally (and the LLM key
set on the server):

```bash
npm run smoke -- https://your-app.vercel.app
```

It checks, in order: a wrong password answers `401`; the right password gets an
LLM reply; a memory written through `/api/memories` reads back; a save posted to
`/api/saves` loads. It writes only to a throwaway `smoke-<timestamp>` life id, so
it never touches the real life. It never prints the password or the key.

The build itself runs `npm run scan:secrets` (see `npm run build`), which fails
if a secret value, a secret's variable name, or a secret-like token reaches the
client bundle.

## Known issues

- **Real-hardware fps is unverified.** Every automated check runs headless Chrome
  with a software rasteriser. "Steady 60 fps at Low on a mid-range laptop" needs
  the owner's machine.
- **The 20× fast-forward tick is over the 5 ms budget** (~3.8 ms, ~90% of it in
  the traffic integration). Live play at 1× is ~1.1 ms and well under. The fix
  needs a traffic model that does not require fixed integration slices — see
  `BACKLOG.md`.
- **The action log keeps the newest 1000 records** (~50 game days). A `talk_to`
  older than that no longer reaches the relationship book.
- **`assets/models/` is empty.** All visuals are generated geometry and a
  procedural atlas, so a fresh clone runs with the full look. The asset pipeline
  (`scripts/import-assets.mjs`) arrives with Phase 14.
- The two long checks (`check:stability`, `check:live-hour`) take minutes and are
  not part of `npm test`.

## Licence and assets

All visuals are generated in code (procedural atlas, low-poly geometry,
synthesised ambient audio), so there are no third-party assets in the repository.
`assets/raw/` is a git-ignored source folder for downloaded CC0 packs; **no code
ever loads from it**.
