// The whole playable world so far, in one headless package: the tiny test map,
// the home, the office, one merged smart-object registry and the location
// registry. The sim worker, the headless run and tests all build it the same
// way, so they reason over identical data (world.md §9). No Three.js, no DOM.

import type { Graph } from './graph.ts';
import type { TownMap } from './map.ts';
import { createTestMap } from './map.ts';
import { createHome } from './home.ts';
import type { Home } from './home.ts';
import { createOffice } from './office.ts';
import type { Office } from './office.ts';
import { createTownLocations } from './locations.ts';
import type { LocationRegistry } from './location.ts';
import { SmartObjectRegistry } from './smart-objects.ts';

export interface WorldData {
  map: TownMap;
  graph: Graph;
  home: Home;
  office: Office;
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
  return {
    map,
    graph: map.graph,
    home,
    office,
    registry: mergeObjects(home.registry, office.registry),
    locations: createTownLocations(map.graph),
  };
}
