# world.md — The world of LifeSim

This document describes the world Claude Code must build. Build it in layers (see `instruction.md`), but keep this as the target. Everything here is **low-poly stylised realism**: believable proportions, warm colours, soft fog, readable silhouettes, cheap to render.

---

## 1. The premise

A single person lives a full, continuous life in a mid-sized town. The player watches (and can nudge) that life. The main character has needs, a job, family, friends, money worries, moods, memories and goals. The town around them is alive: other people have their own routines, cars drive, planes land, farmers farm, kids go to school, animals roam.

The world should feel like *a normal Tuesday that keeps going*, not a game with quests.

---

## 2. Geography: "Brightwater" town and surroundings

Total map: about 2 km × 2 km, split into **chunks of ~100 m × 100 m** for streaming. Flat-to-gently-rolling terrain, with a river on one side and hills on the other.

```
            NORTH
   ┌─────────────────────────────┐
   │  HILLS / FOREST             │
   │            FARMLAND         │
   │  (barns, fields, orchard)   │
   │                             │
 W │  RESIDENTIAL   TOWN CENTER  │ E
   │  (houses,      (shops, cafe,│
   │   park, school) clinic, bank)│
   │                  │          │
   │  INDUSTRIAL      │  RIVER   │
   │  (warehouse,     │  + BRIDGE│
   │   office park)   │          │
   │                             │
   │  HIGHWAY ───────── AIRPORT  │
   └─────────────────────────────┘
            SOUTH
```

### 2.1 Districts

**Residential (west)**
- ~40 houses and 3 small apartment blocks, in 3 sizes (small, medium, large), with variations by colour and roof.
- Tree-lined streets, front gardens, driveways, parked cars, mailboxes, streetlights.
- A neighbourhood park: grass, benches, a playground, a pond with ducks, a jogging loop.
- **Primary school + high school** on one campus: classrooms, a canteen, a playground, a sports field, a bus stop.

**Town centre (middle)**
- Main Street with sidewalks, crossings, traffic lights, benches, bins, bus stops.
- Shops: supermarket, corner shop, bakery, pharmacy, clothing store, hardware store.
- Cafe, restaurant, fast-food place, bar.
- Clinic/small hospital, bank + ATM, post office, police station, fire station, town hall.
- Library, small cinema, gym.
- A market square with stalls on Saturdays.

**Industrial / office (south-west)**
- Office park (the main character's workplace is here, see §5), warehouse, small factory, petrol station, garage/mechanic.

**Farmland (north)**
- 4 farms with barns, silos, farmhouses, tractors, fences.
- Crop fields (wheat, corn, vegetables) that visibly change with the seasons: bare, sprouting, growing, harvest.
- Livestock areas: cows, sheep, chickens, pigs, horses.
- An orchard and a small farm shop on the main road that sells to townspeople.

**Hills and forest (north-east)**
- Pine and oak woods, a hiking trail, a lookout point, a campsite, wild animals (deer, rabbits, foxes, birds).

**River and bridge (east)**
- A river with a road bridge and a footbridge, a small dock, fishing spots, ducks and fish.

**Airport (south-east)**
- Small regional airport: one runway, a terminal (check-in, security, gate, cafe, shop), control tower, hangar, parking lot, a taxi/bus stop.
- A few planes (instanced, simple): arrive and depart on a timetable (a few per day). Passengers, staff and taxis use the terminal.
- Planes are visible and audible from the town at low volume, which gives the world a sense of scale.

### 2.2 Roads and paths
- **Highway** (2 lanes each way) along the south, connecting to the airport and the edge of the map.
- **Main roads** (1 lane each way) linking districts, with junctions and traffic lights in the centre.
- **Residential streets** (shared lanes, low speed limit).
- **Farm tracks** (dirt, tractors and pickups).
- **Sidewalks** along town and residential roads, **zebra crossings** at junctions.
- A **lane graph** for cars (waypoints, speed limits, right-of-way rules, traffic lights) and a **pedestrian graph** (sidewalks, crossings, park paths) for people. Both are data, not geometry.
- **Public transport:** a bus line looping through the residential area, town centre, school, and airport, with a timetable.

---

## 3. Time, weather, seasons

- **World clock:** 1 real second = configurable game minutes (default 1 real second = 1 game minute; speeds 1×, 2×, 5×, 20×, pause). A full day takes about 24 real minutes at default speed.
- **Calendar:** weekdays and weekends, months, 4 seasons (a short year of 28 days per season is fine).
- **Day/night:** sunrise, midday, golden hour, dusk, night. Streetlights and house windows turn on at dusk. Shops close, bars open late.
- **Weather:** clear, cloudy, rain, fog, snow in winter. Weather changes visuals (sky colour, fog density, rain particles, wet-look colour shift) and behaviour (umbrellas, fewer pedestrians, slower traffic, farmers wait).
- **Seasonal events:** harvest, school holidays, a winter festival, the farmers' market. These change schedules.

---

## 4. The main character (Tier 1)

Create the character as data in `/sim/data/character.json` so it can be swapped.

**Default character: "Alex Morgan", 29**
- **Job:** office worker at *Brightwater Logistics* (office park), Mon-Fri 09:00-17:00. Wants a promotion.
- **Home:** a small rented 2-bedroom house in the residential district. Rent is due on the 1st of each month.
- **Money:** modest salary, limited savings, a small debt. Money is a real stress source.
- **Family:** mother (lives across town), younger sister (student at the high school campus area / university-age, lives in the apartment block), a dog named "Biscuit".
- **Friends:** 2 close friends (one works at the cafe, one is a teacher at the school), 1 rival coworker, 1 friendly boss.
- **Personality (injected into every prompt):** conscientious, a bit anxious, kind, procrastinates on chores, loves cooking and walking in the park.
- **Life goals:** get promoted, pay off the debt, stay close to family, maybe meet someone.
- **Vehicle:** an old hatchback, sometimes unreliable (can break down, needs fuel and a mechanic).

**Needs and state (computed in code, never imagined by the LLM):**
hunger, energy, hygiene, social, fun, bladder, money, stress, mood, health.
Each ticks over time, modified by actions and events. Mood is derived from needs plus recent memories.

**Daily life the character should be able to do:**
wake up, shower, brush teeth, dress, cook, eat, drink, walk the dog, commute (walk, drive, or bus), work at a desk, attend meetings, take lunch, shop for groceries, pay bills, exercise at the gym or park, meet friends, call mother, visit the doctor, clean the house, watch TV, read, relax, sleep. At weekends: farmer's market, hiking, cinema, restaurant, visiting family, an airport trip occasionally.

**Surprises that can happen** (rare, seeded, trigger LLM decisions and memories): car breakdown, missed bus, argument at work, a surprise bill, a sick day, a friend invites them out, a new neighbour, an unexpected visitor, a power cut, a promotion opportunity.

---

## 5. Other people

### Tier 2 (named, ~12 people, persistent relationships)
Mother, sister, two close friends, rival coworker, boss, a neighbour, a shopkeeper, the dog-walker neighbour, a doctor, a farmer who sells at the market, a teacher. Each has:
- name, age, job, home, workplace, daily schedule
- personality line, relationship score and notes with the main character
- utility-AI needs (simplified)
- LLM used **only** for conversations with the main character and big moments

### Tier 3 (crowds, no LLM)
- ~150-300 pedestrians and ~40-80 drivers active near the camera, much less elsewhere.
- Roles: commuters, shoppers, students, tourists, joggers, workers, passengers, delivery drivers, farm workers, bus drivers, police.
- Rule-based routines on schedules (e.g. students at school 08:30-15:00).
- Far from the camera they exist only as numbers per location ("42 people in the supermarket").

### Appearance
Low-poly humans, ~10 body/clothing/hair variations through colour tinting on shared meshes. Simple skeletal or vertex animations: idle, walk, run, sit, sleep, eat, work-at-desk, talk, drive (seated). Crowds use instancing with vertex-animation textures; distant people are billboards or single-colour capsules.

---

## 6. Animals (Tier 4)

State machines only: **idle, wander, graze, sleep, flee, follow (dog)**.

- **Pets:** the main character's dog (follows, needs walking and feeding), neighbourhood cats.
- **Farm animals:** cows, sheep, pigs, chickens, horses. Graze in fields, return to barns at night, farmer feeds them on a schedule.
- **Wild animals:** deer, rabbits, foxes in the woods; birds (instanced flocks); ducks and fish at the pond and river.
- Animals flee from fast cars and from the camera when too close. Distant herds are simulated as a single group.

---

## 7. Vehicles

- **Cars:** 4-5 low-poly models (hatchback, sedan, SUV, van, pickup), colour-tinted, instanced. They follow the lane graph, obey traffic lights, slow down for pedestrians at crossings, park in driveways and lots.
- **Bus:** follows a timetable, stops at stops, people board and exit.
- **Tractors and farm trucks:** slow, use farm tracks and main roads.
- **Emergency vehicles:** ambulance, police, fire truck (rare, triggered by events), others pull aside.
- **Planes:** taxi, take off, land on the runway at scheduled times.
- **Parking:** houses, shops, the office and the airport have parking spots. The character's car persists where it was left.
- **Fuel and wear:** the character's car uses fuel and sometimes breaks. Other cars are not simulated that deeply.

---

## 8. Smart objects (the key to a small action space)

Every interactive object advertises what it offers. The brain only asks: *"I'm hungry, what nearby offers food?"*

| Object | Offers | Notes |
|---|---|---|
| Bed | sleep, nap | energy, time cost |
| Fridge / cooker | eat, cook | food stock must be bought |
| Shower / toilet / sink | hygiene, bladder | |
| Sofa / TV / bookshelf | relax, fun | |
| Desk (home or office) | work, study | pays money at the office |
| Shop shelf / till | buy | money cost, opening hours |
| ATM / bank desk | withdraw, pay bills | |
| Gym equipment | exercise | |
| Bench / park | rest, social | |
| Cafe table | eat, drink, social | |
| Bus stop / car / parking spot | travel | |
| Clinic desk | heal | |
| School classroom (for students/teachers) | learn, teach | |
| Farm field / barn / feed trough | farm work, feed | |
| Airport check-in / gate | fly, wait | |
| Dog bowl / lead | feed pet, walk pet | |

Each object has: `id`, `type`, `location`, `position`, `offers[]`, `capacity`, `use_time`, `effects` (need changes), `opening_hours` (via its location).

---

## 9. Locations as a graph

Every place is a **node** with: `id`, `name`, `type`, `district`, `opening_hours`, `roles` (who works there), `smart_objects[]`, `entrances` (linked to road/pedestrian graph), `capacity`.

Examples: `home_alex`, `office_brightwater_logistics`, `supermarket_main`, `cafe_corner`, `school_primary`, `clinic_town`, `farm_north_1`, `airport_terminal`, `park_central`.

Opening hours are real constraints: shops close at night, the school is closed at weekends, the office is closed on Sundays. The brain must plan around them.

---

## 10. Interiors

Keep interiors **simple but present**: houses and key buildings have 1-3 rooms with a floor, walls, a door, a few smart objects as low-poly furniture. Only load an interior when the camera or the main character is inside or very near. When far, the building is a plain box with a lit window at night if someone is home. Aim for the character's home and workplace to feel properly lived-in (posters, plants, a table, clutter), and everywhere else to be minimal.

---

## 11. Camera and controls

- **Follow camera:** third-person behind the main character, smooth, with zoom.
- **Free camera:** fly around the town.
- **Top-down / map view:** see everything, click a person or building to inspect.
- **Time controls:** pause, 1×, 2×, 5×, 20×.
- **Click-to-inspect:** click any person, car, animal or building to see its info.

---

## 12. UI and debug tools

- **HUD:** time, date, weather, speed, FPS, draw calls, current action of the main character, mood icons, a small needs bars panel.
- **Life log:** a scrolling text feed of what the character does and thinks ("08:12 — Alex is hungry and decides to make toast").
- **Brain inspector:** current drives, active plan, retrieved memories, last LLM prompt and response, fallback-used flag.
- **Cost/latency log:** tokens per game-day, calls per game-hour, error rate.
- **Debug overlays:** show road graph, pedestrian graph, chunk borders, agent paths.
- **Save/load and seed:** start a new life with a seed, save, load, fast-forward a day headless.

---

## 13. Art direction (low quality, still good-looking)

- **Palette:** warm, slightly desaturated, one accent colour per district so the player always knows where they are.
- **Models:** simple shapes, flat or gently gradient-shaded, no tiny details; recognisable silhouettes.
- **Textures:** one shared atlas, small (e.g. 1024 × 1024), no per-object textures.
- **Lighting:** one hemisphere light + one directional sun, baked-looking ambient, soft fog matched to sky colour. Shadows only near the camera.
- **Skies:** gradient with a few low-poly clouds; stars at night.
- **Details that sell the realism cheaply:** window lights at night, wet roads in the rain (colour shift), chimney smoke sprites, breath puffs in winter, birds in the sky, falling leaves in autumn, lane markings, zebra crossings, streetlamps.
- **Audio (optional later):** ambient town hum, birds, traffic, rain, footsteps, plane flyovers, soft music in cafes. All can be tiny looped files.

---

## 14. Performance targets

- 60 fps on a mid-range laptop at the Low setting.
- Under ~300 draw calls, under ~300k triangles on screen.
- Under 15 materials, one texture atlas.
- Sim tick (5-10 Hz) under 5 ms on average.
- Only the chunks near the camera are loaded and rendered.
- Agents far away are simulated by location only.
- LLM call budget: at most `LLM_CALL_BUDGET_PER_GAME_HOUR` calls per game-hour, trigger-based, with caching.

---

## 15. What "done" looks like

A viewer can open the app, watch Alex wake up, shower, make breakfast, walk the dog, drive or take the bus to work, sit at a desk, have lunch, argue or chat with coworkers, shop on the way home, cook, call their mother, go to bed, and reflect overnight, while the town around them lives: students at school, cars at lights, planes landing, cows grazing, a farmer's market on Saturday, rain on Wednesday. The next day, Alex remembers yesterday and acts differently because of it.