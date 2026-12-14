// The whole playable world so far, in one headless package: the tiny test map,
// the home, the office, the supermarket, the park, one merged smart-object
// registry and the location registry. The sim worker, the headless run and tests
// all build it the same way, so they reason over identical data (world.md §9).
// No Three.js, no DOM.

import type { Graph } from './graph.ts';
import type { TownMap } from './map.ts';
import { createTestMap } from './map.ts';
import { createHome } from './home.ts';
import type { Home } from './home.ts';
import { createOffice } from './office.ts';
import type { Office } from './office.ts';
import { createShop } from './shop.ts';
import type { Shop } from './shop.ts';
import { createPark } from './park.ts';
import type { Park } from './park.ts';
import { createFarm } from './farm.ts';
import type { Farm } from './farm.ts';
import { createMarket } from './market.ts';
import type { Market } from './market.ts';
import { createSchool } from './school.ts';
import { createAirport } from './airport.ts';
import { createServices } from './services.ts';
import { createOutdoors } from './outdoors.ts';
import type { Outdoors } from './outdoors.ts';
import type { Location } from './location.ts';
import type { HouseBox } from './home.ts';
import { createTownLocations } from './locations.ts';
import type { LocationRegistry } from './location.ts';
import { createDistrict } from './district.ts';
import type { District, DistrictBuilding } from './district.ts';
import { createLaneNetwork } from './lanes.ts';
import type { LaneNetwork } from './lanes.ts';
import { SmartObjectRegistry } from './smart-objects.ts';

export interface WorldData {
  map: TownMap;
  graph: Graph;
  /** Directional roads for cars (step 5.1), separate from the walk graph. */
  lanes: LaneNetwork;
  home: Home;
  office: Office;
  shop: Shop;
  park: Park;
  /** The farms north of town, their fields and their farm shop (step 10.1). */
  farm: Farm;
  /** The Saturday market square in the park (step 10.7). */
  market: Market;
  /** The school grounds behind the district shell, and its smart objects (10.2). */
  school: { location: Location; boxes: HouseBox[] };
  /** The regional airport south-east of town, its objects and its boxes (10.3). */
  airport: { location: Location; boxes: HouseBox[]; roofs: HouseBox[] };
  /** Clinic, bank, gym, library, cinema, post office, police and fire (10.4). */
  services: {
    boxes: HouseBox[];
    roofs: HouseBox[];
    buildings: DistrictBuilding[];
    /** The service locations, in the order the precinct builds them. */
    locations: Location[];
  };
  /** The hills and woods north-east of town, their trail and wildlife (10.5). */
  outdoors: Outdoors;
  /** Houses, shops, school and clinic that round out the town (step 4.7). */
  district: District;
  /** Every smart object in the world, one flat registry for the brain. */
  registry: SmartObjectRegistry;
  locations: LocationRegistry;
}

function mergeObjects(...registries: SmartObjectRegistry[]): SmartObjectRegistry {
  const merged = new SmartObjectRegistry();
  for (const registry of registries) {
    for (const object of registry.all()) merged.add(object);
  }
  return merged;
}

export function createWorld(): WorldData {
  const map = createTestMap();
  const home = createHome();
  const office = createOffice();
  const shop = createShop();
  const park = createPark();
  const farm = createFarm();
  const market = createMarket(map.graph);
  const school = createSchool(map.graph);
  const airport = createAirport(map.graph);
  const services = createServices(map.graph);
  const outdoors = createOutdoors(map.graph);
  const district = createDistrict();
  return {
    map,
    graph: map.graph,
    lanes: createLaneNetwork(),
    home,
    office,
    shop,
    park,
    farm,
    market,
    school: { location: school.location, boxes: school.boxes },
    airport: { location: airport.location, boxes: airport.boxes, roofs: airport.roofs },
    services: {
      boxes: services.boxes,
      roofs: services.roofs,
      buildings: services.buildings,
      locations: services.locations,
    },
    outdoors,
    district,
    registry: mergeObjects(
      home.registry,
      office.registry,
      shop.registry,
      park.registry,
      farm.registry,
      market.registry,
      school.registry,
      airport.registry,
      services.registry,
      outdoors.registry,
    ),
    locations: createTownLocations(
      map.graph,
      school.location,
      airport.location,
      services.locations,
      outdoors.location,
      market.location,
    ),
  };
}
