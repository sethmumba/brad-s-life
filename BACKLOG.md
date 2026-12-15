# BACKLOG.md — Ideas parked outside the current step

Anything tempting that is not in the current step goes here instead of into the
build (`CLAUDE.md` §10). Review before a phase boundary.

Items already covered by `upgrades.md` (the fix list, Phase 14 and Phase 15) are
not repeated here — that file is the plan for them.

---

## Setup / infra

- Add a CI workflow (GitHub Actions) running `lint`, `test`, `build` on push.
- EditorConfig + recommended VS Code extensions for consistent formatting.
- Pre-commit hook to run `lint` + `test` before each commit.

## Deferred from earlier steps

- **Show the current plan blocks in the HUD.** The plan is in `SimState` and in
  the brain inspector (step 6.9), but there is no plan readout in the main HUD.
- **Move the character profile to `sim/data/character.json`** (`world.md` §4
  asks for it). It currently lives as `DEFAULT_PROFILE` in `mind/prompt.ts`.
  The type is already the shape that file will have, so this is a data move.
- **Chores as smart-object actions** (cleaning, laundry, dishes) for the home and
  office interiors (deferred from Step 11.2 point 5 — that step says not to add
  them yet).
- **Per-room indoor camera ceilings and furniture-aware pull-in tailored per
  building** (Step 11.2 uses one ceiling height and wall/high-prop slabs).
- **People polish for Step 14.20:** bend the arms and knees (more joints in
  `human-rig.ts`), a face (eyes/mouth) for close-ups, and per-clip animation
  events (a footstep, a hand reaching the mouth at the right frame).
- **Prompt for plans in a cheaper, more reliable shape.** The provider often
  returns empty content for a rich JSON-schema prompt. Step 6.6 worked around it
  by shrinking the plan block to `{startHour, endHour, kind}` and by asking the
  reasoning model not to think first (`LLM_THINKING=off`). Worth revisiting with
  a provider that documents JSON mode.

## From the Step 12.5 optimisation pass

- **The traffic fast-forward cost is ~90% of the 20× tick** (3.8 ms a tick at
  20×, ~1.1 ms at the 1× shipping speed). `Traffic.tick` integrates in fixed
  0.05-real-second slices, so the cost is linear in the speed multiplier.
  Step 12.5 tried capping the integration slices and it deadlocked the junction
  gates, so the real fix is a traffic model that does not need fixed slices.
  `FINDINGS.md` §6 has the A/B numbers.

## From the Step 13.1 stability pass

- **The action log's window is 1000 records (~50 game days).** Fine for now,
  but a `talk_to` that falls out of the window is lost to the relationship
  book. If relationships ever need a longer memory, raise the window or give
  the book its own `talk_to` log.
- **The live session was checked at 1× in headless Chrome with software GL.**
  The fps figures in `FINDINGS.md` are software-rasteriser numbers, so
  "steady 60 fps at Low on a mid-range laptop" still needs the owner's GPU.
- **`scripts/check-live-hour.mjs` and `scripts/check-stability.mjs` are not
  wired into `npm test`** (they take minutes). A CI workflow that runs them on
  a schedule would catch a regression between releases.
