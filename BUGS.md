# BUGS.md — the owner's bug list and its repro tests

Created in `UPGRADES.md` step F.1. Every bug below has a test in
`tests/bugs.test.ts` that currently **fails on purpose** (`it.fails`), so the
suite stays green while the bug stays visible. Each fix step flips its test to a
normal passing test, then updates this table.

Status values: `open` (repro test fails as expected), `fixed (step)` (test
passes normally), `needs owner input`.

| ID | Bug | Status | Test |
|---|---|---|---|
| B1 | "Car ignored": cars ignore pedestrians, and Alex ignores his own car | fixed (F.3) — cars yield to people; the car half is F.4/F.6 | `B1: cars ignore pedestrians > keeps every car at least 1.5 m from every pedestrian` |
| B2 | Alex and others pass through buildings and people | fixed (F.2 buildings, F.3 people) | `B2: Alex and others pass through buildings > never puts a body centre inside a wall`; `… > never puts a body centre inside a building footprint` |
| B3 | Streetlights only appear at night | open | `B3: streetlights only appear at night > keeps lamp geometry visible at noon` |
| B4 | Alex sleeps on the floor | open | `B4: Alex sleeps on the floor > lies on the mattress at bed height while sleeping` |
| B5 | The shower is not realistic | open | `B5: the shower is not realistic > gives the bathroom a cubicle, a toilet and a sink` |
| B6 | The office is not realistic | open | `B6: the office is not realistic > gives the workstation a chair to sit on` |
| B7 | Talking is always the same line and never longer than 5 lines | open | `B7: talking is always the same line and never longer than 5 > varies the opening line and the length by relationship` |
| B8 | Driving is broken | open | `B8: driving is broken > keeps the player car clear of traffic and turns on curves` |
| B9 | The cat follows Alex everywhere | open | `B9: the cat (and dog) follow Alex everywhere > leaves the pet at home most of the day and never at work` |
| B10 | Actions say "walking to" and show coordinates | open | `B10: actions show coordinates and machine ids > never shows a coordinate or a raw id to the player` |
| B11 | Roofs are inconsistent | open | `B11: roofs are inconsistent > gives every building a roof of its own` |
| B12 | Debt never goes down | open | `B12: debt never goes down > pays debt without emptying the wallet below a safety buffer` |
| B13 | People walk through each other | fixed (F.3) | `B13: people walk through each other > keeps pedestrians at least 0.45 m apart` |
| B14 | Any room Alex is in has no roof | open | `B14: a room Alex is in has no ceiling > gives every room a ceiling plane` |
| B15 | Driving starts from nowhere (the car appears out of nothing) | fixed (F.4) | `B15: driving starts from nowhere > refuses a car trip while the car is somewhere else` |

## What each repro measures today (step F.1 findings)

Numbers from the shipped build, so a later fix can show the change:

- **B1:** over one day on the old build the closest car-to-pedestrian centre
  distance was **0.04 m**. After F.3 it is **1.55 m** (target 1.5 m).
- **B2:** Alex's centre was inside a wall box **25 times a day** before F.2;
  F.2 fixed the buildings and F.3 the people. Now zero wall overlaps, and two
  pedestrians never come closer than **0.6 m** (floor 0.45 m).
- **B3:** the street-lamp post and head meshes are `visible = false` at 12:00
  and only become visible after dusk.
- **B4:** while `sleep` runs, the body stays at `y = 0` at the object's approach
  point, not on the mattress (top ≈ 0.65 m).
- **B5:** the bathroom has one `shower` object and nothing else — no toilet, no
  sink, no cubicle data.
- **B6:** the office registry has a desk, a coffee machine and a meeting table;
  no chair and no sit anchor.
- **B7:** 8 distinct opening lines across the relationship bands, and no
  conversation is longer than 4 lines.
- **B8:** the player car passes within **0.13 m** of traffic and turns at a
  radius the heading trace cannot even measure (heading snaps, not a curve).
- **B9:** Biscuit is more than 30 m from Alex only **42 %** of a 7-day run
  (target 70 %) and spends **930 ticks** within 15 m of the office door.
- **B10:** the car inspect card prints the raw lane ids
  (`"-45,-2 → -6,-2"`), and the action log carries graph-node targets.
- **B11:** the park, the school grounds and the market have no roof boxes.
- **B12:** debt is repaid, but the wallet is emptied to **¤0** on every payment
  (no safety buffer), and rent then pushes it back into debt.
- **B13:** pedestrians overlapped to **0.00 m** centre to centre. After F.3 the
  minimum over a 24 h run is **0.60 m** (floor 0.45 m).
- **B14:** home and office interiors have walls, floors and props — no ceiling.
- **B15:** was `drive_to` accepted while the car was parked at another
  location (falling back to a walk while the car stayed put). Fixed in F.4:
  the car is a real parked object with a driver door; `DriveAction` throws
  `DriveUnavailable` and the validator/utility AI reject the trip whenever
  `carIsHere` is false. The car only moves with Alex inside.

## Notes for the fix steps

- The harness (`tests/helpers/scenario.ts`) ticks the world exactly like the sim
  worker: clock, agent, NPCs, pedestrians, dog, traffic, animals.
- A run with `ambient: false` skips the ambient life; use it for money and graph
  tests, which cannot be changed by ambient agents.
- The school, airport and farmsteads publish no `footprint` in sim data, so the
  footprint check cannot cover them yet; that data arrives in Phase 14. The
  `park` has a footprint but no roof boxes (B11).
