# PROGRESS.md — LifeSim build log

One entry per completed step from `instruction.md`. Each entry: step number,
what changed, how to run/verify it, known issues.

---

## Step 0.1 — Repo and folders

**Done:** Created the folder structure from `CLAUDE.md` §3:

```
/client   renderer, camera, UI, debug panels (Three.js here only)
/sim      clock, world graph, agents, needs, actions, traffic (no Three.js)
/mind     prompts, memory, retrieval, planner, validators, fallback AI (no Three.js)
/server   LLM proxy, persistence (SQLite), rate limiting, cost logging, notifier
/assets   models, textures
/tests    headless sim + mind tests
/scripts  notify.mjs and helper scripts
```

- Added `.gitignore` (ignores `.env`, `node_modules`, `*.sqlite`, `dist`, logs,
  coverage, editor/OS files; keeps `.env.example`).
- Created empty `PROGRESS.md`, `DECISIONS.md`, `BACKLOG.md`.
- Git repo already initialised (existing `first commit`); placed the new step on
  top of it.
- Folder placeholders are kept with `.gitkeep` so the empty dirs are tracked.

**Verify:** `git status`, `ls` — all folders exist; `.env` is ignored.

**Known issues:** none.

**Next:** Step 0.2 — TypeScript/Vite/Vitest/ESLint+Prettier tooling and npm scripts.
