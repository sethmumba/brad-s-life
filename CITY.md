# city.md — Design bible for the big city ("Brightwater")

**How to use:** the Phase 14 steps in `upgrades.md` name the sections they need. Read ONLY those sections, not the whole file. Step 14.2 copies the JSON blocks below into `sim/data/city-spec.json`; after that the spec file, not this document, is the runtime source of truth.
All coordinates are targets: generators snap a landmark to the nearest block or lot within 40 m. If a number turns out to be impossible, change it as little as possible, record it in `DECISIONS.md` and update this file.
This file overrides `world.md` for layout and scale from Phase 14 onward.

---

## 1. Units, axes, scale and pace

- 1 unit = 1 m. **x = east, z = south** (north is −z), y = up. Origin (0, 0) = centre of Central Square.
- World extent x, z ∈ [−3000, 3000] (6 × 6 km). Playable (walk and drive) area x, z ∈ [−2800, 2800]. Beyond that: backdrop only (hills, forest, far river shore).
- Speeds: walk 1.4 m/s (84 m per game minute); jog 2.8 m/s; car average 25 km/h in the city including junctions (about 420 m per game minute). Limits: local 30, collector 40, arterial 50, highway 90 km/h. Bus average 18 km/h including stops (300 m per game minute).
- Clock: 1× = 1 game minute per real second. Add 0.5× and 0.25×. A 10-minute drive takes 10 s at 1×, 20 s at 0.5×, 40 s at 0.25×. **Distances decide the game-minutes a trip takes; the clock speed decides how long that feels.**
- Standard sizes: storey 3.2 m (ground-floor shop 4.5 m); home ceiling 2.6 m; office ceiling 2.8 m; door 2.05 × 0.9 m; person 1.75 m tall, body radius 0.3 m; seat height 0.45 m; desk height 0.74 m; bed top 0.55 m; car 4.2 × 1.8 m; bus 12 × 2.55 m; parking bay 5.5 × 2.6 m (parallel 6.5 × 2.2 m).

## 2. Districts

Boxes are `[xMin, xMax, zMin, zMax]`. Boxes must not overlap (touching edges is fine).

```json
{
  "extent": { "xMin": -3000, "xMax": 3000, "zMin": -3000, "zMax": 3000 },
  "districts": [
    { "id": "downtown",        "name": "Downtown",         "box": [-600, 600, -600, 600],     "kind": "urban_core" },
    { "id": "westgate",        "name": "Westgate",         "box": [-900, -650, -600, 600],    "kind": "mixed_use" },
    { "id": "elmwood",         "name": "Elmwood",          "box": [-2600, -900, -800, 1100],  "kind": "residential" },
    { "id": "northgate",       "name": "Northgate",        "box": [-900, 600, -1500, -650],   "kind": "residential" },
    { "id": "business_park",   "name": "Business Park",    "box": [650, 1300, -900, -100],    "kind": "office" },
    { "id": "eastside",        "name": "Eastside",         "box": [650, 1300, -80, 600],      "kind": "mixed_use" },
    { "id": "riverside",       "name": "Riverside",        "box": [1400, 2500, -300, 1500],   "kind": "residential" },
    { "id": "southgate",       "name": "Southgate",        "box": [-900, 1300, 650, 1250],    "kind": "residential" },
    { "id": "retail_park",     "name": "Retail Park",      "box": [-900, 1100, 1300, 1750],   "kind": "retail" },
    { "id": "industrial",      "name": "Industrial Estate","box": [-2600, -900, 1250, 1750],  "kind": "industrial" },
    { "id": "logistics_yards", "name": "Logistics Yards",  "box": [-2600, -900, 1950, 2500],  "kind": "industrial" },
    { "id": "airport",         "name": "Brightwater Airport","box": [1000, 2700, 1950, 2800], "kind": "airport" },
    { "id": "south_meadow",    "name": "South Meadow",     "box": [1100, 2500, 1500, 1950],   "kind": "open_land" },
    { "id": "green_belt",      "name": "Green Belt",       "box": [-2600, 1500, -1700, -1500],"kind": "open_land" },
    { "id": "farmland",        "name": "Farmland",         "box": [-2600, 1500, -3000, -1700],"kind": "farmland" },
    { "id": "hills",           "name": "Brightwater Hills","box": [1500, 2700, -3000, -400],  "kind": "forest_hills" },
    { "id": "promenade",       "name": "Riverside Promenade","box": [2500, 2750, -300, 1500], "kind": "park" }
  ],
  "river": { "centreX": 2800, "width": 100, "meanderAmplitude": 60, "meanderPeriod": 900, "bridgesAtZ": [-1000, 700], "footbridgeAtZ": 1200, "highwayBridgeAtZ": 1850 }
}
```

Character of each district (for art and density): Downtown dense and tall; Westgate small shops and flats; Elmwood leafy family suburb (Alex lives here); Northgate terraced and semi-detached; Business Park glass offices and car parks; Eastside mixed mid-rise; Riverside larger homes by the water; Southgate flats, terraces and the college; Retail Park big boxes with car parks; Industrial warehouses and a factory chimney; Airport small regional airport; Farmland six farms; Hills forest and trails.

## 3. Roads

Orientation `EW` runs along x at constant z (`at`); `NS` runs along z at constant x. `from`/`to` are along the road.

```json
{
  "crossSections": {
    "local":     { "row": 12, "carriageway": 6.0,  "lanes": 2, "parking": "one side 2.0 m", "sidewalk": 2.0, "limitKmh": 30 },
    "downtownLocal": { "row": 16, "carriageway": 7.0, "lanes": 2, "parking": "both sides 2.0 m", "sidewalk": 2.5, "limitKmh": 30 },
    "collector": { "row": 16, "carriageway": 7.0,  "lanes": 2, "bikeLanes": "1.5 m each side", "sidewalk": 3.0, "limitKmh": 40 },
    "arterial":  { "row": 28, "carriageway": 14.0, "lanes": 4, "parking": "both sides 2.5 m", "sidewalk": 4.5, "limitKmh": 50 },
    "highway":   { "row": 27, "carriageway": 7.5,  "lanes": 4, "median": 6.0, "shoulder": 3.0, "sidewalk": 0, "limitKmh": 90 },
    "laneWidth": 3.5
  },
  "roads": [
    { "id": "main_street",         "name": "Main Street",          "class": "arterial", "orientation": "EW", "at": 0,    "from": -2800, "to": 2500 },
    { "id": "north_road",          "name": "North Road",           "class": "arterial", "orientation": "EW", "at": -625, "from": -2600, "to": 1300 },
    { "id": "south_road",          "name": "South Road",           "class": "arterial", "orientation": "EW", "at": 625,  "from": -2600, "to": 1300 },
    { "id": "retail_boulevard",    "name": "Retail Boulevard",     "class": "arterial", "orientation": "EW", "at": 1275, "from": -2600, "to": 1100 },
    { "id": "central_avenue",      "name": "Central Avenue",       "class": "arterial", "orientation": "NS", "at": 0,    "from": -1500, "to": 1850 },
    { "id": "western_boulevard",   "name": "Western Boulevard",    "class": "arterial", "orientation": "NS", "at": -750, "from": -1500, "to": 1850 },
    { "id": "eastern_boulevard",   "name": "Eastern Boulevard",    "class": "arterial", "orientation": "NS", "at": 625,  "from": -900,  "to": 1850 },
    { "id": "riverside_avenue",    "name": "Riverside Avenue",     "class": "arterial", "orientation": "NS", "at": 1350, "from": -1000, "to": 1850 },
    { "id": "airport_road",        "name": "Airport Road",         "class": "arterial", "orientation": "NS", "at": 1700, "from": 1850,  "to": 2050 },
    { "id": "highway_h1",          "name": "Highway H1",           "class": "highway",  "orientation": "EW", "at": 1850, "from": -3000, "to": 3000 },
    { "id": "north_bridge_road",   "name": "North Bridge Road",    "class": "collector","orientation": "EW", "at": -1000,"from": 1350,  "to": 2800 },
    { "id": "central_bridge_road", "name": "Central Bridge Road",  "class": "collector","orientation": "EW", "at": 700,  "from": 1350,  "to": 2800 },
    { "id": "farm_road",           "name": "Farm Road",            "class": "collector","orientation": "NS", "at": -300, "from": -3000, "to": -1500 },
    { "id": "oak_avenue",          "name": "Oak Avenue",           "class": "collector","orientation": "EW", "at": -320, "from": -2600, "to": -900 },
    { "id": "maple_lane",          "name": "Maple Lane",           "class": "collector","orientation": "EW", "at": 480,  "from": -2600, "to": -900 },
    { "id": "cedar_street",        "name": "Cedar Street",         "class": "collector","orientation": "EW", "at": 960,  "from": -2600, "to": -900 },
    { "id": "first_avenue",        "name": "1st Avenue",           "class": "collector","orientation": "NS", "at": -2300,"from": -800,  "to": 1100 },
    { "id": "third_avenue",        "name": "3rd Avenue",           "class": "collector","orientation": "NS", "at": -1600,"from": -800,  "to": 1100 },
    { "id": "fifth_avenue",        "name": "5th Avenue",           "class": "collector","orientation": "NS", "at": -1100,"from": -800,  "to": 1100 }
  ],
  "highwayInterchangesAtX": [-750, 0, 625, 1350, 1700],
  "roundabouts": [ { "x": 0, "z": 1275 }, { "x": -750, "z": 625 }, { "x": 1350, "z": 0 } ],
  "downtownGrid": { "pitch": 100, "twoWayStreets": "all lines at multiples of 100 except those listed in oneWay", "oneWay": { "EW": { "-400": "east", "-200": "west", "200": "east", "400": "west" }, "NS": { "-400": "south", "-200": "north", "200": "south", "400": "north" } }, "wideStreets": ["main_street", "central_avenue"] }
}
```

Junction control: signals at arterial × arterial and at arterial × collector inside Downtown and Business Park (with pedestrian phase); roundabouts at the three listed places; stop signs where a local street meets a collector or arterial; priority to the right between locals. Highway: no pedestrians, no at-grade crossings; arterials pass over it except at the five interchanges (simplified slip roads). Bridges: road bridges at North Bridge Road and Central Bridge Road, a footbridge at z = 1200, the highway bridge at z = 1850. Beyond the far shore the roads simply continue to the map edge (a sign on the highway reads "Next city 85 km").

Local street grids (fill between the roads above, per district rules in §5): Elmwood N-S every 160 m and E-W every 80 m; Northgate N-S every 120 m and E-W every 70 m; Southgate and Eastside N-S every 120 m and E-W every 80 m; Riverside N-S every 140 m and E-W every 90 m (streets bend to follow the river within 150 m of the promenade); Business Park every 140 × 120 m; Retail Park every 200 m; Industrial every 180 × 120 m.

## 4. Street names and addresses

- Elmwood E-W (cycle in order, then repeat with "Close" or "Court"): Maple Lane, Oak Avenue, Cedar Street, Birch Road, Willow Way, Pine Court, Ash Lane, Beech Street, Hazel Road, Alder Drive, Poplar Street, Cypress Lane, Holly Road, Juniper Way, Linden Street. Elmwood N-S: 1st Avenue, 2nd Avenue, 3rd Avenue and so on.
- Northgate (birds): Heron Street, Wren Road, Finch Lane, Swallow Way, Kestrel Road, Thrush Lane, Lark Street, Plover Drive, Sparrow Court, Robin Road.
- Southgate (scholars): Newton Street, Curie Road, Darwin Lane, Turing Way, Hopper Road, Franklin Street, Lovelace Lane.
- Downtown: Market Street, Station Road, Bank Street, Church Street, Mill Street, Bridge Street, Park Street, King Street, Queen Street, Chapel Lane, Station Approach, Theatre Row, Guildhall Street, Exchange Place, Canal Street, High Street.
- Business Park: Innovation Drive, Enterprise Way, Commerce Road, Meridian Boulevard, Atlas Court. Retail Park: Trade Road, Shopper's Way. Industrial: Foundry Road, Depot Road, Forge Lane, Anvil Way, Kiln Street. Riverside: Quay Street, Harbour Road, Reed Lane, Willow Bank, Mooring Way. Farmland: Orchard Lane, Furrow Road, Hay Lane.
- Addresses: `<number> <street>`. Numbers start at 2 or 1 at the west or north end and rise by 2; **even numbers on the south or east side, odd on the north or west side**. Alex's home is **14 Maple Lane** (shown to the player as "home").
- Every location and room has a `displayName`. User-facing text never shows coordinates or ids.

## 5. Blocks, lots and building mix

| District | Lot size (frontage × depth) | Building mix (weights) | Height / storeys | Target building count |
|---|---|---|---|---|
| Downtown | 12-40 m frontage, no setback | office_tower 25, apartment_midrise 20, shop_row 30, hotel 3, parking_garage 5, mixed 17 | by distance r from (0,0): r<200 → 60-120 m; r<350 → 40-70 m; r<500 → 25-45 m; else 15-30 m (±20 % seeded) | ≈ 500 |
| Westgate | 10-20 × 30 | shop_row 40, apartment_lowrise 35, house_small 15, office_lowrise 10 | 2-5 storeys | ≈ 120 |
| Elmwood | 20 × 34 (2 lot rows face each E-W street) | house_small 25, house_medium 45, house_large 15, bungalow 10, duplex 5 | 1-2 storeys + roof | ≈ 3,000 (plus 1 pocket park per 12 blocks) |
| Northgate | 14 × 28 | townhouse_row 45 (5 units per row), semi_detached 30, house_small 25 | 2-3 storeys | ≈ 1,200 |
| Southgate | 16 × 30 | apartment_lowrise 40, townhouse_row 30, house_small 30, college campus | 2-6 storeys | ≈ 600 |
| Eastside | 14-30 × 30 | apartment_midrise 40, shop_row 20, office_lowrise 20, townhouse_row 20 | 3-9 storeys | ≈ 200 |
| Riverside | 28 × 40 | house_medium 40, house_large 25, apartment_lowrise 20 (waterfront), villa 15 | 1-3 storeys (apartments 4-5) | ≈ 800 |
| Business Park | 60-100 m, set back 20 m with front car park | office_lowrise 100 | 3-6 storeys (12-20 m) | ≈ 25 |
| Retail Park | 100-150 m wide, car park in front | big_box 100 | 1 storey (8 m) | ≈ 20 |
| Industrial | 60-150 m | warehouse 60, factory 15, yard 25 | 1 storey (8-12 m); factory chimney 45 m | ≈ 80 |
| Farmland | six farms (§6), fields 150-300 m with hedgerows | farmhouse, barn, silo, shed | 1-2 storeys; silo 15 m | ≈ 60 |

Rules: buildings face the street, entrance on the street side with a door node on the sidewalk; houses have a driveway on one side; corner lots get the larger type; no building closer than 3 m to a neighbour; every building has a roof type from §10; counts must be within ±15 % of target.

## 6. Landmarks

Fields: `x, z` target centre; `w, d` footprint (m); `floors`; `interior` = has a walkable interior (others use the door-fade rule); `hours` (blank = always open).

```json
{
  "landmarks": [
    { "id": "central_square", "name": "Central Square", "district": "downtown", "x": 0, "z": 0, "w": 100, "d": 100, "floors": 0, "kind": "plaza", "interior": false, "note": "market stalls on Saturday 08-14" },
    { "id": "town_hall", "name": "Town Hall", "district": "downtown", "x": 0, "z": -110, "w": 50, "d": 35, "floors": 4, "kind": "civic", "interior": false, "hours": "M-F 09-17", "note": "clock tower 35 m" },
    { "id": "library", "name": "Central Library", "district": "downtown", "x": 110, "z": 70, "w": 40, "d": 30, "floors": 2, "kind": "civic", "interior": true, "hours": "M-Sa 09-19" },
    { "id": "bank", "name": "Brightwater Savings", "district": "downtown", "x": -110, "z": 0, "w": 30, "d": 30, "floors": 2, "kind": "bank", "interior": true, "hours": "M-F 09-16; Sa 09-12" },
    { "id": "cafe_corner", "name": "Corner Cafe", "district": "downtown", "x": -110, "z": 110, "w": 18, "d": 14, "floors": 1, "kind": "cafe", "interior": true, "hours": "daily 07-19" },
    { "id": "bakery", "name": "Golden Crust Bakery", "district": "downtown", "x": -210, "z": 60, "w": 14, "d": 12, "floors": 1, "kind": "bakery", "interior": true, "hours": "M-Sa 06-15" },
    { "id": "pharmacy", "name": "CityCare Pharmacy", "district": "downtown", "x": 210, "z": -60, "w": 16, "d": 14, "floors": 1, "kind": "pharmacy", "interior": false, "hours": "daily 08-21" },
    { "id": "cinema", "name": "Roxy Cinema", "district": "downtown", "x": -110, "z": 210, "w": 40, "d": 30, "floors": 2, "kind": "cinema", "interior": false, "hours": "daily 12-24" },
    { "id": "post_office", "name": "Post Office", "district": "downtown", "x": 110, "z": -70, "w": 24, "d": 18, "floors": 1, "kind": "post", "interior": false, "hours": "M-F 09-17; Sa 09-12" },
    { "id": "police", "name": "Police Station", "district": "downtown", "x": 310, "z": 110, "w": 45, "d": 30, "floors": 3, "kind": "police", "interior": false },
    { "id": "fire_station", "name": "Fire Station", "district": "downtown", "x": -310, "z": -110, "w": 40, "d": 35, "floors": 2, "kind": "fire", "interior": false },
    { "id": "hospital", "name": "Brightwater General Hospital", "district": "downtown", "x": -450, "z": 450, "w": 120, "d": 80, "floors": 4, "kind": "hospital", "interior": true },
    { "id": "hotel", "name": "Grand Brightwater Hotel", "district": "downtown", "x": 200, "z": 210, "w": 50, "d": 40, "floors": 12, "kind": "hotel", "interior": false },
    { "id": "mall", "name": "Brightwater Mall", "district": "downtown", "x": 320, "z": 320, "w": 120, "d": 80, "floors": 4, "kind": "mall", "interior": false, "hours": "daily 10-21" },
    { "id": "gym", "name": "IronWorks Gym", "district": "downtown", "x": -300, "z": 300, "w": 40, "d": 30, "floors": 2, "kind": "gym", "interior": true, "hours": "daily 05-23" },
    { "id": "restaurant", "name": "The Copper Pot", "district": "downtown", "x": -210, "z": -110, "w": 20, "d": 16, "floors": 2, "kind": "restaurant", "interior": false, "hours": "daily 11-23" },
    { "id": "bar", "name": "The Anchor", "district": "downtown", "x": 210, "z": -160, "w": 18, "d": 14, "floors": 2, "kind": "bar", "interior": false, "hours": "daily 16-02" },
    { "id": "station_flats", "name": "Station Flats", "district": "downtown", "x": -60, "z": -210, "w": 30, "d": 20, "floors": 6, "kind": "apartments", "interior": false },

    { "id": "hq", "name": "Brightwater Logistics HQ", "district": "business_park", "x": 950, "z": -500, "w": 60, "d": 40, "floors": 4, "kind": "office", "interior": true, "hours": "M-F 08-18", "note": "Alex works on floor 2; layout in section 12.2" },
    { "id": "deli", "name": "Parkside Deli", "district": "business_park", "x": 1010, "z": -420, "w": 16, "d": 12, "floors": 1, "kind": "cafe", "interior": false, "hours": "M-F 07-15" },
    { "id": "office_lot", "name": "HQ Car Park", "district": "business_park", "x": 950, "z": -570, "w": 90, "d": 40, "floors": 0, "kind": "parking", "spaces": 90 },

    { "id": "home", "name": "14 Maple Lane", "district": "elmwood", "x": -2000, "z": 455, "w": 10, "d": 12, "floors": 1, "kind": "house", "interior": true, "note": "Alex's rented home; layout in section 12.1" },
    { "id": "elmwood_market", "name": "Elmwood Market", "district": "elmwood", "x": -1800, "z": 520, "w": 30, "d": 20, "floors": 1, "kind": "supermarket", "interior": true, "hours": "daily 07-21", "note": "shopkeeper lives in the flat above" },
    { "id": "elmwood_park", "name": "Elmwood Park", "district": "elmwood", "x": -1700, "z": 800, "w": 250, "d": 250, "floors": 0, "kind": "park", "note": "pond, playground, 1 km jogging loop, benches" },
    { "id": "primary_school", "name": "Elmwood Primary School", "district": "elmwood", "x": -1300, "z": -250, "w": 90, "d": 60, "floors": 2, "kind": "school", "interior": false, "hours": "M-F 08-15:30" },
    { "id": "high_school", "name": "Brightwater High School", "district": "elmwood", "x": -1180, "z": -250, "w": 100, "d": 60, "floors": 3, "kind": "school", "interior": false, "hours": "M-F 08-16" },
    { "id": "school_field", "name": "School Sports Field", "district": "elmwood", "x": -1250, "z": -150, "w": 120, "d": 70, "floors": 0, "kind": "field" },
    { "id": "church", "name": "St Anne's Church", "district": "elmwood", "x": -1500, "z": 100, "w": 30, "d": 20, "floors": 1, "kind": "church", "interior": false },
    { "id": "community_centre", "name": "Elmwood Community Centre", "district": "elmwood", "x": -2100, "z": 200, "w": 40, "d": 25, "floors": 1, "kind": "community", "interior": false },
    { "id": "teacher_house", "name": "Teacher's house", "district": "elmwood", "x": -1350, "z": -100, "w": 10, "d": 12, "floors": 2, "kind": "house", "interior": false },

    { "id": "college", "name": "Brightwater College", "district": "southgate", "x": 350, "z": 950, "w": 200, "d": 150, "floors": 3, "kind": "college", "interior": false, "hours": "M-F 08-20" },
    { "id": "college_heights", "name": "College Heights", "district": "southgate", "x": 230, "z": 780, "w": 40, "d": 25, "floors": 5, "kind": "apartments", "interior": false },
    { "id": "southgate_clinic", "name": "Southgate Clinic", "district": "southgate", "x": -200, "z": 850, "w": 30, "d": 20, "floors": 2, "kind": "clinic", "interior": false, "hours": "M-F 08-17" },

    { "id": "freshmart", "name": "FreshMart Supermarket", "district": "retail_park", "x": 200, "z": 1500, "w": 120, "d": 70, "floors": 1, "kind": "supermarket", "interior": true, "hours": "daily 07-22" },
    { "id": "freshmart_lot", "name": "FreshMart Car Park", "district": "retail_park", "x": 200, "z": 1590, "w": 180, "d": 60, "floors": 0, "kind": "parking", "spaces": 250 },
    { "id": "hardware", "name": "BuildRight Hardware", "district": "retail_park", "x": -120, "z": 1500, "w": 50, "d": 40, "floors": 1, "kind": "hardware", "interior": false, "hours": "M-Sa 07-18" },
    { "id": "clothing", "name": "Threadworks", "district": "retail_park", "x": 60, "z": 1450, "w": 40, "d": 30, "floors": 1, "kind": "clothing", "interior": false, "hours": "daily 10-20" },
    { "id": "fuel_stop", "name": "Fuel Stop", "district": "retail_park", "x": 520, "z": 1480, "w": 30, "d": 20, "floors": 1, "kind": "petrol", "interior": false },
    { "id": "garage", "name": "Walker Auto Repair", "district": "retail_park", "x": -700, "z": 1450, "w": 30, "d": 25, "floors": 1, "kind": "garage", "interior": false, "hours": "M-Sa 08-18" },

    { "id": "warehouse", "name": "Brightwater Logistics Depot", "district": "industrial", "x": -1700, "z": 1500, "w": 150, "d": 80, "floors": 1, "kind": "warehouse", "interior": false },
    { "id": "factory", "name": "Millbrook Works", "district": "industrial", "x": -1350, "z": 1480, "w": 100, "d": 70, "floors": 1, "kind": "factory", "interior": false, "note": "chimney 45 m" },
    { "id": "bus_depot", "name": "Bus Depot", "district": "industrial", "x": -2200, "z": 1450, "w": 80, "d": 50, "floors": 1, "kind": "depot", "interior": false },

    { "id": "mother_house", "name": "Mother's house", "district": "riverside", "x": 1900, "z": 700, "w": 10, "d": 12, "floors": 1, "kind": "house", "interior": true, "note": "mirror of the home template" },
    { "id": "harbour_cafe", "name": "Harbour Cafe", "district": "riverside", "x": 2460, "z": 620, "w": 18, "d": 14, "floors": 1, "kind": "cafe", "interior": false, "hours": "daily 08-18" },
    { "id": "marina", "name": "Brightwater Marina", "district": "promenade", "x": 2650, "z": 500, "w": 60, "d": 30, "floors": 0, "kind": "dock", "note": "jetties, small boats, fishing spots" },

    { "id": "farm_1", "name": "Hollow Farm", "district": "farmland", "x": -2000, "z": -2400, "w": 60, "d": 60, "floors": 2, "kind": "farm", "note": "cows" },
    { "id": "farm_2", "name": "Marsh Farm", "district": "farmland", "x": -1200, "z": -2600, "w": 60, "d": 60, "floors": 2, "kind": "farm", "note": "sheep" },
    { "id": "farm_3", "name": "Orchard Farm", "district": "farmland", "x": -300, "z": -2300, "w": 60, "d": 60, "floors": 2, "kind": "farm", "note": "orchard, vegetables; the farmer sells at the Saturday market" },
    { "id": "farm_4", "name": "Windmill Farm", "district": "farmland", "x": 600, "z": -2500, "w": 60, "d": 60, "floors": 2, "kind": "farm", "note": "wheat, windmill" },
    { "id": "farm_5", "name": "Brook Farm", "district": "farmland", "x": 1200, "z": -2100, "w": 60, "d": 60, "floors": 2, "kind": "farm", "note": "pigs, chickens" },
    { "id": "farm_6", "name": "Longfield Farm", "district": "farmland", "x": -2300, "z": -1900, "w": 60, "d": 60, "floors": 2, "kind": "farm", "note": "horses" },
    { "id": "farm_shop", "name": "Farm Shop", "district": "farmland", "x": -300, "z": -1750, "w": 20, "d": 14, "floors": 1, "kind": "shop", "interior": false, "hours": "Tu-Sa 09-17" },

    { "id": "trailhead", "name": "Hills Trailhead", "district": "hills", "x": 2000, "z": -1000, "w": 30, "d": 20, "floors": 0, "kind": "trailhead" },
    { "id": "lookout", "name": "Hilltop Lookout", "district": "hills", "x": 2300, "z": -1800, "w": 20, "d": 20, "floors": 0, "kind": "lookout" },
    { "id": "campsite", "name": "Pine Campsite", "district": "hills", "x": 2100, "z": -2300, "w": 60, "d": 60, "floors": 0, "kind": "campsite" },

    { "id": "terminal", "name": "Airport Terminal", "district": "airport", "x": 1700, "z": 2050, "w": 120, "d": 50, "floors": 2, "kind": "terminal", "interior": false },
    { "id": "tower", "name": "Control Tower", "district": "airport", "x": 1850, "z": 2120, "w": 12, "d": 12, "floors": 1, "kind": "tower", "note": "30 m tall" },
    { "id": "hangar_1", "name": "Hangar 1", "district": "airport", "x": 1400, "z": 2200, "w": 60, "d": 40, "floors": 1, "kind": "hangar" },
    { "id": "hangar_2", "name": "Hangar 2", "district": "airport", "x": 1500, "z": 2200, "w": 60, "d": 40, "floors": 1, "kind": "hangar" },
    { "id": "airport_lot", "name": "Airport Car Park", "district": "airport", "x": 1500, "z": 2000, "w": 200, "d": 60, "floors": 0, "kind": "parking", "spaces": 800 },
    { "id": "runway", "name": "Runway 09/27", "district": "airport", "x": 1850, "z": 2500, "w": 1700, "d": 45, "floors": 0, "kind": "runway", "note": "E-W, x 1000 to 2700; apron at z 2250" }
  ],
  "npcHomes": {
    "mother": "mother_house", "sister": "college_heights", "best_friend": "station_flats",
    "teacher_friend": "teacher_house", "boss": { "district": "northgate", "x": -200, "z": -1000 },
    "rival_coworker": { "district": "northgate", "x": 300, "z": -900 },
    "neighbour": { "near": "home", "offsetX": 20 }, "shopkeeper": "elmwood_market",
    "doctor": { "district": "southgate", "x": -250, "z": 900 }, "farmer": "farm_3"
  },
  "npcWork": {
    "alex": "hq", "boss": "hq", "rival_coworker": "hq", "best_friend": "cafe_corner",
    "teacher_friend": "primary_school", "sister": "college", "shopkeeper": "elmwood_market",
    "doctor": "hospital", "farmer": "farm_3", "mother": null, "neighbour": null
  }
}
```

## 7. Public transport

```json
{
  "busLines": [
    { "id": "line_1", "name": "1  Elmwood - Downtown - Business Park", "via": ["maple_lane", "western_boulevard", "main_street", "eastern_boulevard", "north_road"], "terminals": [[-2000, 400], [950, -440]], "keyStops": ["Elmwood Market", "Hospital", "Central Square", "Town Hall", "Business Park"], "headwayMin": { "peak": 10, "offPeak": 20 }, "service": "05:30-23:30" },
    { "id": "line_2", "name": "2  Riverside - Downtown - College", "via": ["central_bridge_road", "riverside_avenue", "main_street", "central_avenue", "south_road"], "terminals": [[1900, 700], [350, 950]], "keyStops": ["Riverside", "Central Square", "Mall", "College"], "headwayMin": { "peak": 12, "offPeak": 24 }, "service": "05:45-23:15" },
    { "id": "line_3", "name": "3  Airport Express", "via": ["central_avenue", "highway_h1", "airport_road"], "terminals": [[0, 100], [1700, 2050]], "keyStops": ["Central Square", "Airport Terminal"], "headwayMin": { "peak": 30, "offPeak": 30 }, "service": "05:00-23:00" },
    { "id": "line_4", "name": "4  Retail - Industrial - Elmwood loop", "via": ["retail_boulevard", "western_boulevard", "maple_lane"], "terminals": [[200, 1540], [-2000, 1000]], "keyStops": ["FreshMart", "Industrial Estate", "Elmwood Park"], "headwayMin": { "peak": 15, "offPeak": 30 }, "service": "06:00-22:30" },
    { "id": "school_bus", "name": "School bus", "via": ["maple_lane", "third_avenue"], "terminals": [[-2000, 400], [-1250, -200]], "service": "M-F 07:30-08:15, 15:15-16:00" }
  ],
  "stopRules": { "spacing": 300, "shelterAtAllStops": true, "maxWalkToStop": 600, "bus": { "lengthM": 12, "widthM": 2.55, "dwellSeconds": 20, "fare": 2 } }
}
```

## 8. Travel-time windows (game minutes)

Origin = home (−2000, 455) unless stated. Tests in Step 14.9 assert these. Car times include 1-2 min for pulling out and parking.

| Trip | Distance | Walk | Car | Bus (incl. 5-10 min wait) |
|---|---|---|---|---|
| Home → Elmwood Market | ≈ 250 m | 2-4 | n/a | n/a |
| Home → Elmwood Park | ≈ 400 m | 4-7 | n/a | n/a |
| Home → Schools campus | ≈ 800 m | 9-14 | 3-5 | school bus 5-8 |
| Home → Central Square | ≈ 2.5 km | 28-40 | 6-10 | 12-20 |
| Home → Office (HQ) | ≈ 3.9 km | 44-58 | 8-12 | 16-26 |
| Home → FreshMart | ≈ 3.3 km | 38-50 | 8-12 | 18-30 (line 4) |
| Home → Mother's house | ≈ 4.2 km | 48-62 | 10-14 | 22-35 (line 2) |
| Home → Airport terminal | ≈ 5.3 km | 62-80 | 12-17 | 30-45 (line 3 via Central Square) |
| Office → Corner Cafe | ≈ 1.2 km | 12-18 | 3-5 | n/a |
| Downtown block to block (100 m) | 100 m | 1.2-2 | n/a | n/a |

## 9. Population, traffic and density

- Abstract population ≈ 9,000 people: 1-5 per household, jobs at workplaces, daily schedules by archetype (commuter, student, retiree, shift worker, shopper, tourist). They exist as counts per location; only people within the **materialise radius of 250 m** around the camera focus or Alex become individual agents.
- Caps: 300 individual pedestrians and 160 moving cars at once; extra demand stays as counts. Never spawn inside the camera view within 30 m; spawn at doors, bus stops and parking spots, or fade in.
- Hour multipliers (traffic and pedestrians): 00-05 → 0.1; 05-07 → 0.4; 07-09 → 1.0; 09-16 → 0.55; 16-19 → 1.0; 19-23 → 0.4; 23-24 → 0.15. Saturday market 08-14: Central Square pedestrian ×2. Sunday: traffic ×0.6.
- Parked cars: 1.2 per household shown at driveways and on street, Downtown street parking 60 % occupied. Parked cars are static instances until used.
- Pedestrian roles: commuters, shoppers, students (08:15 and 15:15 around schools), joggers (Elmwood Park, promenade), dog walkers, tourists (Downtown, airport), workers, farm workers (farmland only), passengers (airport).

## 10. Building catalogue, roofs and palettes

Archetypes (footprint m, storeys, roof):
`house_small` 8×10, 1 (+attic), gable · `house_medium` 10×12, 2, gable or hip · `house_large` 12×14, 2 + garage, hip · `bungalow` 12×9, 1, low hip · `duplex` 14×10, 2, gable · `semi_detached` 2 × (6×10), 2, gable · `townhouse_row` 5 × (5.5×12), 3, flat or shed · `villa` 14×16, 2, hip with dormers · `apartment_lowrise` 30×18, 4-5, flat with parapet · `apartment_midrise` 30×25, 6-12, flat with plant room · `shop_row` 6-10 m frontage × 18, 2-3, flat with awning · `office_lowrise` 40×25, 3-6, flat, glass · `office_tower` 30×30, 12-30, flat, glass and concrete · `hotel` 50×40, 12 · `parking_garage` 40×30, 4, open sides · `big_box` 100-150×60-70, 1, flat · `warehouse` 60-150×40-80, 1, low-pitch · `factory` 100×70, 1, saw-tooth plus 45 m chimney · `barn` 30×15, 2, gambrel · `silo` Ø 6, 15 m · `farmhouse` 12×10, 2, gable.

Palettes (hex). Walls, roofs, accent doors/trim, per district:

| District | Walls | Roofs | Accents |
|---|---|---|---|
| Elmwood | #E8DCC8 cream, #C9B79C tan, #B5C4B1 sage, #D9A5A0 dusty rose, #A9BCD0 pale blue, #B0603F brick | #8C4A3A terracotta, #5E5A57 slate, #6B4F3A brown | doors #2F5D62 teal, #9B2D30 red, #2B2B2B black, #D8B04A mustard |
| Northgate | #B0603F brick, #8F4F36 dark brick, #D8D0C0 stone | #4A4A4C slate, #6B3B2E | doors #1F3F66 navy, #5E7F4D green |
| Southgate / Eastside | #CFCFCB concrete, #E3DAC7 render, #A55B3C brick | flat #6A6D70 | trim #F2B134 amber, #3F6F8F blue |
| Downtown | glass #6F8FA8 and #3F5F7A, concrete #B8B8B2, stone #D8D2C4, dark #2E3A46 | flat #5A5E62 | signage amber #F2B134, red #C0392B, white #F4F4F2 |
| Business Park | #D5D8DA light grey, glass #7FA6B8 | flat #8A8F93 | #2B7A78 teal |
| Retail Park | #E6E2D8, #C93A2B red band, #2C5AA0 blue band | flat #7C8084 | big coloured signage |
| Industrial | corrugated #9AA3A8, rust #8B5A3C, brick #8F4F36 | #7C8084 | safety yellow #E0B000 |
| Riverside | #F4F1EA white, wood #A9835E, #2F4B6E navy | #4A5A6A slate blue, #7A4B3A | doors #2F4B6E |
| Farmland | barn red #8E2F25, white #EFEFEA, hay #D8B65A | #6B5B4A, #3A3A3A | none |

World colours: asphalt #3A3D40 (±4 % per tile), lane marks white #F2F2F2 and yellow #E6B800, sidewalk #B9B5AA, kerb #9C9A92, grass #5B8C3E (±8 % per patch), park grass #6FA04A, farm soil #6B4F3A, wheat #D8B65A, river #3E7CA6, sky and fog from Step 14.35.

## 11. Infrastructure, props and vegetation rules

- **Streetlights:** local streets every 35 m alternating sides; collectors every 32 m one side; arterials and downtown every 30 m both sides; highway every 50 m on the median. Heights: 5 m local, 8 m collector and arterial, 12 m highway. Parks and promenade: low bollard lights every 20 m.
- **Utility poles and lines:** poles every 40 m on one side of residential and industrial streets (not Downtown core, where lines are buried; not highway). Pole 9 m, crossarm 2 m, transformer every 4th pole. Lines sag 1/40 of the span; clearance over roads ≥ 6 m; service drop from the nearest pole to each house.
- **Trees:** Elmwood and Northgate every 12 m on the sidewalk verge (alternating species); Downtown avenues every 10 m (small trees in planters); parks dense. Species mix: oak 30, maple 30, birch 20, pine 10, plane 10. Heights 6-14 m. Autumn tint in season.
- **Street furniture:** benches every 60 m Downtown and at park paths; bins every 50 m Downtown, every 120 m elsewhere; bus shelter at every bus stop; hydrants every 100 m; mailboxes at every house; bike racks at shops, college and library; planters Downtown; fences and hedges on residential lot boundaries (60 % of lots); dumpsters behind shops and industrial.
- **Crossings:** zebra markings at all Downtown intersections, mid-block every 100-150 m on arterials near landmarks, at all signalised junctions and at school entrances (with signs).
- **Road signs:** speed limit at each road-class change, stop at stop-controlled junctions, one-way arrows Downtown, pedestrian crossing signs, school zone near schools, airport and highway signs, street name plates at every junction.
- **Parks:** Elmwood Park (pond with ducks, playground, 1 km path loop, benches, tree clusters, a pavilion); Central Gardens at (0, 350) 200×200 (lawns, fountain, paths); Riverside promenade 2.2 km (wide paved path, benches every 40 m, lamps, railings, fishing spots, jetties).
- **Signs and brands:** shop fronts use the names in §6 plus generic names from a sign atlas (Bakery, Books, Shoes, Florist, Barber, Phone Repair, Noodle Bar, Pizza, Hardware, Optician, Toy Shop, Vet). No real-world brands or logos.
- **Window lights at night:** 30 % of lit windows in houses 18:00-23:00 (by seed, random per house), offices lit 07:00-19:00, Downtown towers 50 % lit all night.

## 12. Interiors

Interiors are loaded only when Alex or the camera is within 40 m. Buildings with `interior: false` use the door-fade rule. All dimensions in metres; local coordinates have their origin at the building's north-west corner (x east, z south); positions are furniture centres; the generator may nudge by up to 0.3 m to avoid overlaps. Walls 0.2 m thick, ceiling heights per §1.

### 12.1 Alex's home (10 × 12, single storey, front door on the south wall)
Rooms `(x0, z0, x1, z1)`: bedroom1 (0,0,4,5) · bathroom (4,0,6.4,3) · hall (4,3,6.4,5) · bedroom2 (6.4,0,10,5) · living (0,5,5.5,12) · kitchen+dining (5.5,5,10,12).
Doors `(x, z, width)`: front (2.75, 12, 1.0) · bedroom1–living (2.0, 5, 0.9) · bathroom–hall (5.2, 3, 0.8) · bedroom2–hall (6.4, 4, 0.9) · hall opens to living and kitchen (4.0–6.4, 5, archway 2.4) · living–kitchen opening (5.5, 9, 2.0).
Furniture: **bed** (2.0, 2.2) 1.6×2.0, top 0.55, head to the north wall, lie anchor on the mattress centre, bedside approach at (3.3, 2.2); wardrobe (0.4, 4.2) 0.6×1.2; bedside table (3.2, 0.5). **Bathroom:** shower cubicle (5.9, 0.5) 0.9×0.9 with frosted glass on two sides, stand anchor inside; toilet (4.45, 0.5) 0.4×0.7 with sit anchor; sink (4.45, 2.0) 0.5×0.4. **Living:** sofa (2.2, 10.4) 2.0×0.9 with sit anchors; TV unit (2.2, 5.6) 1.4×0.4; bookshelf (0.3, 8.0) 0.3×1.2; rug 2.5×1.8 at (2.2, 8.2). **Kitchen:** fridge (9.6, 5.5) 0.7×0.7; cooker (8.4, 5.4) 0.6×0.6; counter run along the north wall x 6-9.2; sink counter (6.4, 5.4); dining table (7.5, 9.5) 1.2×0.8 with two chairs (sit anchors). **Bedroom2:** single bed (8.2, 2.2) 1.4×2.0; desk (9.5, 4.4) 1.2×0.6 with chair. Windows: bedroom1 north, bedroom2 north, living south, kitchen east. Ceiling light in every room (emissive), front-door mat, coat hooks inside the front door.
Mother's house mirrors this plan left to right.

### 12.2 Office floor — Brightwater Logistics HQ, floor 2 (40 × 25, ceiling 2.8)
- **Open plan** (0,0,28,25): 20 desks 1.6×0.8 (height 0.74) at x ∈ {4, 8, 16, 20}, z ∈ {4, 8, 12, 16, 20}; each chair 0.9 m south of its desk, facing north; monitor and keyboard on each desk; low partitions 1.2 m high between columns; aisles ≥ 1.4 m. **Alex's desk (8, 12).** Coworker desks fill the others by schedule.
- **Meeting room A** (28,0,36,6) glass walls on the south side, door at (31, 6): table 4.0×1.4 at (32, 3) with 8 chairs (sit anchors), wall screen.
- **Boss office** (28,19,40,25) glass walls, door at (30, 19): desk (34, 22), two visitor chairs, plant.
- **Coffee area** (28,10,36,16): coffee machine, fridge, sink, table 1.2×1.2 with 4 chairs, bin.
- **Restrooms** (36,6,40,12) split into two 4×3 rooms with doors facing the corridor; **lift and stairs core** (36,12,40,19); **printer corner** (24,0,28,3).
- Windows along the north and south walls; corridor 1.8 m wide along the east side. Floor 1 (lobby) has a reception desk (8, 20), seating, the entrance on the south wall at (20, 25) and the lift. Stairs and lift transitions use a short fade.

### 12.3 Other interiors (templates, scale to the footprint)
`elmwood_market` and `freshmart`: entrance, 4-8 shelf aisles 1.2 m wide, fridge wall, 2-6 tills (freshmart) · `cafe_corner` and `bakery`: counter, 4-8 tables, kitchen door · `bank`: counter with 3 windows, ATM, waiting chairs · `gym`: 10 machines, free-weights area, reception · `library`: shelves, 6 tables, desk · `hospital`: reception, waiting room, 4 consulting rooms (heal action at a consulting desk) · classrooms are not needed (school uses door-fade).

## 13. Chunks, LOD and performance on the big map

- Chunk size 100 × 100 m. Load radius: LOD0 (full models) within 120 m; LOD1 (simplified models, no small props) to 350 m; LOD2 (one merged massing mesh per chunk per material) to 1,200 m; beyond that only skyline silhouettes (tall buildings) and fog.
- Fog: street level far = 350 m; overview far = 1,500 m; sky and fog colours match.
- Budgets at every view: ≤ 300 draw calls, ≤ 400k triangles, ≤ 15 materials, 60 fps on Low. Check at five spots: Downtown street level, Elmwood street level, Business Park, overview from 800 m high, airport apron.
- Instancing: one instanced mesh per model per chunk; props merged per chunk; power lines 1-2 draw calls per loaded chunk group; tall buildings have simple mesh LODs.
- Chunk load or unload must never cause a frame longer than 40 ms (spread across frames).
- Interiors load only within 40 m of Alex or the camera and unload at 60 m.