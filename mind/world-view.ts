// Turns live sim state into the inputs the mind's prompts need (step 6.5/6.6).
// Kept separate so the planner never touches the renderer and the same view of
// the world is used by tests. No Three.js, no DOM.

import { isOpen } from '../sim/location.ts';
import type { LocationRegistry } from '../sim/location.ts';
import type { SmartObjectRegistry } from '../sim/smart-objects.ts';
import type { Graph } from '../sim/graph.ts';
import type { ClockState } from '../sim/clock.ts';
import type { NearbyObject, OpenPlace } from './prompt.ts';
import type { TargetWorld } from './validator.ts';

export interface WorldView {
  graph: Graph;
  registry: SmartObjectRegistry;
  locations: LocationRegistry;
}

/** The fixed ids the validator will accept for this world. */
export function targetWorld(
  view: WorldView,
  people: Iterable<string> = [],
  carAvailable?: () => boolean,
): TargetWorld {
  return {
    graphNodes: new Set(view.graph.nodes().map((node) => node.id)),
    objectOffers: new Map(
      view.registry.all().map((object) => [object.id, [...object.offers]]),
    ),
    // Named people the sim knows (step 8.3), so `talk_to` can target them.
    people: new Set(people),
    ...(carAvailable ? { carAvailable } : {}),
  };
}

/** Objects within walking range, nearest first, with their real distance. */
export function nearbyObjects(
  view: WorldView,
  x: number,
  z: number,
  maxDistance = 60,
): NearbyObject[] {
  return view.registry
    .all()
    .map((object) => ({
      id: object.id,
      name: object.type,
      offers: object.offers,
      distance: Math.hypot(object.position.x - x, object.position.z - z),
    }))
    .filter((object) => (object.distance ?? 0) <= maxDistance)
    .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
}

/** Places whose opening hours cover this time, with the nodes go_to needs. */
export function openPlaces(view: WorldView, clock: ClockState): OpenPlace[] {
  return view.locations
    .all()
    .filter((location) => isOpen(location.openingHours, clock))
    .map((location) => ({
      id: location.id,
      name: location.name,
      type: location.type,
      nodeIds: location.entrances.map((entrance) => entrance.nodeId),
    }));
}

/** The nearest place's name, or "out in town" when no door is close. */
export function locationNameAt(view: WorldView, x: number, z: number): string {
  return placeAt(view, x, z)?.name ?? 'out in town';
}

/** The nearest place (id + name) whose door is close, else undefined. */
export function placeAt(
  view: WorldView,
  x: number,
  z: number,
): { id: string; name: string } | undefined {
  let best: { id: string; name: string; distance: number } | null = null;
  for (const location of view.locations.all()) {
    for (const entrance of location.entrances) {
      const distance = Math.hypot(entrance.x - x, entrance.z - z);
      if (!best || distance < best.distance) {
        best = { id: location.id, name: location.name, distance };
      }
    }
  }
  return best && best.distance <= 25 ? { id: best.id, name: best.name } : undefined;
}
