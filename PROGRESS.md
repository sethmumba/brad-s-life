# PROGRESS.md — LifeSim build log

One entry per completed step from `instruction.md`. Each entry: step number,
what changed, how to run/verify it, known issues.

---

Older entries: docs/progress-archive.md (do not read unless asked)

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
