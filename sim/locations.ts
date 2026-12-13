// Location data for the town (world.md §9). Data only, no Three.js, so the
// client can draw the same locations the sim reasons about. Each entrance is
// snapped to a real pedestrian graph node, so a walk can start from a door.

import type { Graph } from './graph.ts';
import { ALWAYS_OPEN, LocationRegistry, dailyHours, weekdayHours } from './location.ts';
import type { Location } from './location.ts';
import { HOME_ID, createHome } from './home.ts';
import { OFFICE_ID, createOffice } from './office.ts';
import { SHOP_ID, createShop } from './shop.ts';
import { PARK_ID, createPark } from './park.ts';
import { createFarmShopLocation } from './farm.ts';
import { createMarket } from './market.ts';
import { createSchool } from './school.ts';
import { createAirport } from './airport.ts';
import { createOutdoors } from './outdoors.ts';
import { WORK_END_HOUR, WORK_START_HOUR } from './job.ts';

/**
 * The home location: always open (it is the character's own house), one front
 * entrance on the door, the furniture registered as its smart objects.
 */
export function createHomeLocation(graph: Graph): Location {
  const home = createHome();
  const { door } = home.footprint;
  const node = graph.nearest(door.x, door.z);
  return {
    id: HOME_ID,
    name: "Alex's house",
    type: 'house',
    openingHours: ALWAYS_OPEN,
    roles: [],
    entrances: [
      { id: 'front_door', x: door.x, z: door.z, nodeId: node ? node.id : '' },
    ],
    smartObjectIds: home.registry.all().map((object) => object.id),
  };
}

/**
 * Brightwater Logistics office: open for work Monday–Friday, closed at weekends.
 * The hours mirror the paid window in `job.ts`, so "open" and "paid" agree.
 */
export function createOfficeLocation(graph: Graph): Location {
  const office = createOffice();
  const { door } = office.footprint;
  const node = graph.nearest(door.x, door.z);
  return {
    id: OFFICE_ID,
    name: 'Brightwater Logistics',
    type: 'office',
    district: 'industrial',
    openingHours: weekdayHours([WORK_START_HOUR * 60, WORK_END_HOUR * 60]),
    roles: ['office_worker'],
    entrances: [
      { id: 'front_door', x: door.x, z: door.z, nodeId: node ? node.id : '' },
    ],
    smartObjectIds: office.registry.all().map((object) => object.id),
  };
}

/** Grocery opening hours, shared with the shop's "is it open" check. */
export const SHOP_OPEN_MINUTE = 8 * 60;
export const SHOP_CLOSE_MINUTE = 21 * 60;

/** The supermarket: open every day 08:00–21:00, shelves and a till inside. */
export function createShopLocation(graph: Graph): Location {
  const shop = createShop();
  const { door } = shop.footprint;
  const node = graph.nearest(door.x, door.z);
  return {
    id: SHOP_ID,
    name: 'Main Street Supermarket',
    type: 'shop',
    district: 'centre',
    openingHours: dailyHours([SHOP_OPEN_MINUTE, SHOP_CLOSE_MINUTE]),
    roles: ['shopkeeper'],
    entrances: [
      { id: 'front_door', x: door.x, z: door.z, nodeId: node ? node.id : '' },
    ],
    smartObjectIds: shop.registry.all().map((object) => object.id),
  };
}

/** The neighbourhood park, open all day every day. Benches inside offer rest. */
export function createParkLocation(graph: Graph): Location {
  const park = createPark();
  const { door } = park.footprint;
  const node = graph.nearest(door.x, door.z);
  return {
    id: PARK_ID,
    name: 'Central Park',
    type: 'park',
    district: 'residential',
    openingHours: ALWAYS_OPEN,
    roles: [],
    entrances: [
      { id: 'west_gate', x: door.x, z: door.z, nodeId: node ? node.id : '' },
    ],
    smartObjectIds: park.registry.all().map((object) => object.id),
  };
}

/** Every location in the town so far, with entrances snapped to the map. The
 *  school, airport and services are built by the caller (their grounds are part
 *  of the world), so they are passed in rather than built twice. */
export function createTownLocations(
  graph: Graph,
  school?: Location,
  airport?: Location,
  services: readonly Location[] = [],
  outdoors?: Location,
  market?: Location,
): LocationRegistry {
  const locations = new LocationRegistry();
  locations.add(createHomeLocation(graph));
  locations.add(createOfficeLocation(graph));
  locations.add(createShopLocation(graph));
  locations.add(createParkLocation(graph));
  locations.add(createFarmShopLocation(graph));
  locations.add(school ?? createSchool(graph).location);
  locations.add(airport ?? createAirport(graph).location);
  // Town services (step 10.4): clinic, bank, gym, library, cinema, post office,
  // police and fire. Without them the café and clinic would have no location.
  for (const location of services) locations.add(location);
  // The hills trail (step 10.5): the weekend hike's destination.
  locations.add(outdoors ?? createOutdoors(graph).location);
  // The Saturday market (step 10.7), built by the world so its stalls are
  // registered in the one merged registry the brain reads.
  locations.add(market ?? createMarket(graph).location);
  return locations;
}
