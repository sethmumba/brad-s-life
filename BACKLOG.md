# BACKLOG.md — Ideas parked outside the current step

Anything tempting that is not in the current `instruction.md` step goes here
instead of into the build (`CLAUDE.md` §10). Review before a phase boundary.

---

## Setup / infra

- Add a CI workflow (GitHub Actions) running `lint`, `test`, `build` on push.
- EditorConfig + recommended VS Code extensions for consistent formatting.
- Pre-commit hook to run `lint` + `test` before each commit.

## Later (already planned in `instruction.md`, noted so they are not rushed)

- Web Worker boundary between `/sim` and `/client` (Step 1.7).
- SQLite schema for memories, relationships, save games (Steps 7.1, 8.3).

- Prompt for plans in a cheaper, more reliable shape: the provider often returns
  empty content for a rich JSON-schema prompt. Revisit in Phase 12 with a
  provider that documents JSON mode.
- Show the current plan blocks in the HUD (today they are only in SimState for
  the brain inspector, step 6.9).
- **Traffic fast-forward cost (from Step 12.1 profile).** `Traffic.tick`
  integrates in fixed 0.05-real-second slices, so at 20× one tick takes
  ~6.5 ms and drives the whole sim tick to ~9.7 ms — over the 5 ms budget.
  Live 1× is ~1.1 ms, so this is a fast-forward cost only. Step 12.5: cap the
  slices per tick and use one coarse step for the far tail at high speeds.
- **Material count (from Step 12.1 profile).** The scene uses 36 materials,
  over the "under 15" target. Step 12.3's instancing/atlas pass must merge
  them; `FINDINGS.md` lists the per-view draw calls to keep under ~300.
  *(Done in Step 12.3: 5 materials, one atlas.)*
- Chores as smart-object actions (cleaning, laundry, dishes) for the home and
  office interiors (deferred from Step 11.2 point 5 — the step says not to add
  them yet).
- Per-room indoor camera ceilings and furniture-aware pull-in tailored per
  building (Step 11.2 uses one ceiling height and wall/high-prop slabs).
- People polish for Step 14.20: bend the arms and knees (more joints in
  `human-rig.ts`), a face (eyes/mouth) for close-ups, and per-clip animation
  events (a footstep, a hand reaching the mouth at the right frame).

## From the Step 13.1 stability pass

- **The action log's window is 1000 records (~50 game days).** Fine for now,
  but a `talk_to` that falls out of the window is lost to the relationship
  book. If relationships ever need a longer memory, raise the window or give
  the book its own `talk_to` log.
- **The traffic fast-forward cost is still ~90% of the 20× tick** (3.8 ms a
  tick at 20×, ~1.1 ms at the 1× shipping speed). Step 12.5 tried capping the
  integration slices and it deadlocked the junction gates; a traffic model
  that does not need fixed slices would be the real fix.
- **The live session was checked at 1× in headless Chrome with software GL.**
  The fps figures in `FINDINGS.md` are software-rasteriser numbers, so
  "steady 60 fps at Low on a mid-range laptop" still needs the owner's GPU.
- **`scripts/check-live-hour.mjs` and `scripts/check-stability.mjs` are not
  wired into `npm test`** (they take minutes). A CI workflow that runs them on
  a schedule would catch a regression between releases.
