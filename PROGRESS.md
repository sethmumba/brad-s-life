# PROGRESS.md — LifeSim build log

One entry per completed step from `instruction.md`. Each entry: step number,
what changed, how to run/verify it, known issues.

---

Older entries: docs/progress-archive.md (do not read unless asked)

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
