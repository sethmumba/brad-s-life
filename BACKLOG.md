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
- Chunk streaming + LOD (Step 12.2).

- Prompt for plans in a cheaper, more reliable shape: the provider often returns
  empty content for a rich JSON-schema prompt. Revisit in Phase 12 with a
  provider that documents JSON mode.
- Show the current plan blocks in the HUD (today they are only in SimState for
  the brain inspector, step 6.9).
- Chores as smart-object actions (cleaning, laundry, dishes) for the home and
  office interiors (deferred from Step 11.2 point 5 — the step says not to add
  them yet).
- Per-room indoor camera ceilings and furniture-aware pull-in tailored per
  building (Step 11.2 uses one ceiling height and wall/high-prop slabs).
- People polish for Step 14.20: bend the arms and knees (more joints in
  `human-rig.ts`), a face (eyes/mouth) for close-ups, and per-clip animation
  events (a footstep, a hand reaching the mouth at the right frame).
