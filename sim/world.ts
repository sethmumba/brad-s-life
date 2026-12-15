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
import { createFarm, FARM_SHOP_DOOR, FARM_SHOP_FOOTPRINT, FARM_SHOP_ID } from './farm.ts';
import type { Farm } from './farm.ts';
import { createMarket } from './market.ts';
import type { Market } from './market.ts';
import { createSchool } from './school.ts';
import { AIRPORT_TERMINAL, createAirport } from './airport.ts';
import { SCHOOL_CAMPUS } from './school.ts';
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
import { createCollisionWorld, findCrossingEdges } from './colliders.ts';
import type { BuildingFootprint, CollisionWorld } from './colliders.ts';
import { SmartObjectRegistry } from './smart-objects.ts';

export interface WorldData {
  map: TownMap;
  graph: Graph;
  /** Solid walls, furniture and doorways, built from the data below (F.2). */
  solids: CollisionWorld;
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

/** Footprints of every building the world publishes (step F.2 door routing). */
function footprintsOf(
  home: Home,
  office: Office,
  shop: Shop,
  park: Park,
  farm: Farm,
  market: Market,
  school: { location: Location; boxes: HouseBox[] },
  airport: { location: Location; boxes: HouseBox[]; roofs: HouseBox[] },
  services: { buildings: DistrictBuilding[] },
  district: District,
): BuildingFootprint[] {
  const list: BuildingFootprint[] = [
    { id: home.id, ...home.footprint },
    { id: office.id, ...office.footprint },
    { id: shop.id, ...shop.footprint },
    { id: park.id, ...park.footprint },
  ];
  for (const building of district.buildings) {
    list.push({ id: building.id, ...building.footprint });
  }
  for (const building of services.buildings) {
    list.push({ id: building.id, ...building.footprint });
  }
  // The school and airport publish a location door, not a footprint; their
  // shells' bounds are the ones their own modules use, so import them rather
  // than repeat the numbers.
  const schoolDoor = school.location.entrances[0];
  if (schoolDoor) {
    list.push({
      id: school.location.id,
      ...SCHOOL_CAMPUS,
      door: { x: schoolDoor.x, z: schoolDoor.z },
    });
  }
  const airportDoor = airport.location.entrances[0];
  if (airportDoor) {
    list.push({
      id: airport.location.id,
      ...AIRPORT_TERMINAL,
      door: { x: airportDoor.x, z: airportDoor.z },
    });
  }
  // The farm shop, like the school and airport, publishes only a door; a body
  // standing inside it must still route out through that door.
  void market;
  list.push({ id: FARM_SHOP_ID, ...FARM_SHOP_FOOTPRINT, door: FARM_SHOP_DOOR });
  return list;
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
  const registry = mergeObjects(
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
  );
  const everyBuildingBoxes = [
    home.boxes,
    office.boxes,
    shop.boxes,
    park.boxes,
    district.boxes,
    services.boxes,
    school.boxes,
    airport.boxes,
    market.boxes,
    farm.boxes,
  ];
  const solids = createCollisionWorld({
    wallBoxes: everyBuildingBoxes.flat(),
    // Farm and airport shells are four solid walls plus a door slab; the rest
    // split their walls around the door, so their slabs cut nothing.
    doorBoxes: [
      ...everyBuildingBoxes.flat().filter((box) => box.kind === 'door'),
      ...farm.boxes.filter((box) => box.kind === 'door'),
    ],
    furniture: registry.all().map((object) => object.position),
    interiors: [
      { id: home.id, boxes: home.interior },
      { id: office.id, boxes: office.interior },
    ],
    footprints: footprintsOf(
      home, office, shop, park, farm, market, school,
      { location: airport.location, boxes: airport.boxes, roofs: airport.roofs },
      services, district,
    ),
  });
  // A walk edge that crossed a wall would walk a body through it: drop it,
  // note it, and let the report show the map is wrong (F.2 rule 3).
  for (const edge of findCrossingEdges(map.graph, solids)) {
    const [from, to] = edge.split(' → ');
    if (from && to) map.graph.removeEdge(from, to);
  }
  return {
    map,
    graph: map.graph,
    solids,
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
    registry,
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
