// Location data for the town (world.md §9). Data only, no Three.js, so the
// client can draw the same locations the sim reasons about. Each entrance is
// snapped to a real pedestrian graph node, so a walk can start from a door.

import type { Graph } from './graph.ts';
import { ALWAYS_OPEN, LocationRegistry } from './location.ts';
import type { Location } from './location.ts';
import { HOME_ID, createHome } from './home.ts';

export const HOME_ROLE = 'home';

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

/** Every location in the town so far, with the home snapped to the map. */
export function createTownLocations(graph: Graph): LocationRegistry {
  const locations = new LocationRegistry();
  locations.add(createHomeLocation(graph));
  return locations;
}
