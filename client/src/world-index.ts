// World index for click-to-inspect (instruction.md step 11.4): every building,
// every named place id → closest footprint, and the list of named people with a
// role line. Built once from the same headless sim data the renderer draws, so a
// click can name what it hit without any new gameplay data. No Three.js.
import type { NpcDefinition } from '../../sim/npcs.ts';
import type { ActionKind } from '../../sim/actions.ts';
import type { WorldData } from '../../sim/world.ts';
import type { FootprintRect } from './pick.ts';

/** A building the cursor can click: a shell, a services site, a farm or the airport. */
export interface BuildingInfo {
  /** Same id as the sim location when there is one, so the card can name it. */
  id: string;
  name: string;
  kind: string;
  rect: FootprintRect;
  /** Ground to roof, for the ray test. */
  height: number;
  /** The sim location this shell belongs to, when it has one. */
  locationId?: string;
  /** Farm fields draw a crop, worth saying which. */
  detail?: string;
}

export interface WorldIndex {
  buildings: BuildingInfo[];
  /** Nearest building whose footprint contains the point, else null. */
  buildingAt(x: number, z: number): BuildingInfo | null;
  /** Location name for a model id or smart object id ("bed_home" → its place). */
  placeNameFor(id: string): string | undefined;
}

const DEFAULT_HEIGHT = 3.2;

/**
 * Footprint of a building from its shell boxes: the x/z span of every wall and
 * floor, and the top of the tallest solid piece (the roof is excluded, so a
 * cutaway-hidden roof does not change the click target).
 */
function fromBoxes(boxes: readonly HouseBoxLike[]): { rect: FootprintRect; height: number } | null {
  if (boxes.length === 0) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let top = 0;
  for (const box of boxes) {
    minX = Math.min(minX, box.x - box.w / 2);
    maxX = Math.max(maxX, box.x + box.w / 2);
    minZ = Math.min(minZ, box.z - box.d / 2);
    maxZ = Math.max(maxZ, box.z + box.d / 2);
    if (box.kind !== 'floor' && box.kind !== 'roof') top = Math.max(top, box.y + box.h / 2);
  }
  return { rect: { minX, maxX, minZ, maxZ }, height: Math.max(DEFAULT_HEIGHT, top) };
}

interface HouseBoxLike {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  y: number;
  kind: string;
}

/** Every painted thing the card can describe, in one flat list. */
export function createWorldIndex(world: WorldData): WorldIndex {
  const buildings: BuildingInfo[] = [];
  const add = (info: BuildingInfo): void => {
    buildings.push(info);
  };

  add({ id: world.home.id, name: "Alex's house", kind: 'home', rect: world.home.footprint, height: DEFAULT_HEIGHT });
  add({
    id: world.office.id,
    name: 'Brightwater Logistics',
    kind: 'office',
    rect: world.office.footprint,
    height: DEFAULT_HEIGHT,
  });
  add({
    id: world.shop.id,
    name: 'Main Street Supermarket',
    kind: 'shop',
    rect: world.shop.footprint,
    height: DEFAULT_HEIGHT,
  });

  for (const building of [...world.district.buildings, ...world.services.buildings]) {
    const place = world.locations.get(building.id);
    add({
      id: building.id,
      name: place?.name ?? building.name,
      kind: building.type,
      rect: building.footprint,
      height: DEFAULT_HEIGHT,
      ...(place ? { locationId: place.id } : {}),
    });
  }

  // Open ground (the park, the market square) is deliberately not listed: it
  // has no walls to aim at, and a block there would swallow every click meant
  // as a walk. Buildings only, so a click either names a building or walks.

  // Farms: one card per farmstead. The farmstead bounds are the field plus the
  // yard, which is what the eye reads as "the farm" from the road.
  for (const field of world.farm.fields) {
    add({
      id: field.id,
      name: field.name.replace(/ field$/, ''),
      kind: 'farm',
      rect: {
        minX: field.minX - 1,
        maxX: field.maxX + 1,
        minZ: field.minZ - 1,
        maxZ: field.maxZ + 1,
      },
      height: 6,
      detail: `${field.crop} field`,
    });
  }

  // The airport terminal shell.
  const airportShell = world.airport.boxes.filter((b) => b.kind === 'wall');
  const terminal = fromBoxes(airportShell);
  if (terminal) {
    add({
      id: world.airport.location.id,
      name: world.airport.location.name,
      kind: 'airport',
      rect: terminal.rect,
      height: terminal.height,
      locationId: world.airport.location.id,
    });
  }

  // The school shell sits inside the campus rect already in the district list.

  // Location id and name pairs, for naming smart objects and model targets.
  const placeByLocation = new Map<string, string>();
  for (const location of world.locations.all()) {
    placeByLocation.set(location.id, location.name);
    for (const objectId of location.smartObjectIds) {
      placeByLocation.set(objectId, location.name);
    }
  }
  for (const object of world.registry.all()) {
    if (!placeByLocation.has(object.id)) {
      const name = placeByLocation.get(object.location);
      if (name) placeByLocation.set(object.id, name);
    }
  }

  function buildingAt(x: number, z: number): BuildingInfo | null {
    let best: BuildingInfo | null = null;
    let bestArea = Infinity;
    for (const building of buildings) {
      const r = building.rect;
      if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
      // The smallest footprint wins, so a shop inside a district rect is named
      // rather than the district.
      const area = (r.maxX - r.minX) * (r.maxZ - r.minZ);
      if (area < bestArea) {
        bestArea = area;
        best = building;
      }
    }
    return best;
  }

  function placeNameFor(id: string): string | undefined {
    return placeByLocation.get(id);
  }

  return { buildings, buildingAt, placeNameFor };
}

/** One line for the inspector: who a named person is. */
export function describePerson(person: NpcDefinition, action?: ActionKind): string {
  const what = action ? ` · ${action}` : '';
  return `${person.job}${what}`;
}
