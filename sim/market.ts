// The Saturday market (instruction.md step 10.7, world.md §2: "a market square
// with stalls on Saturdays"). It sits in the park's north strip, so the square
// is where the crowd already gathers at the weekend. Data only: the client
// draws the stalls, the sim registers them as `buy` objects, and the location's
// opening hours make them a Saturday-morning place. No Three.js, no DOM.

import type { Graph } from './graph.ts';
import type { HouseBox } from './home.ts';
import { isMarketOpen, MARKET_HOURS } from './calendar.ts';
import type { Location } from './location.ts';
import { SmartObjectRegistry } from './smart-objects.ts';

export const MARKET_ID = 'market_square';

const FLOOR_T = 0.1;

interface Stall {
  id: string;
  type: string;
  name: string;
  x: number;
  z: number;
  colour: number;
}

/** Stalls along the park's north edge, facing the benches and the pond. */
const STALLS: readonly Stall[] = [
  {
    id: 'stall_greengrocer',
    type: 'market_stall',
    name: 'greengrocer',
    x: 11,
    z: 8.6,
    colour: 0x8d5b46,
  },
  {
    id: 'stall_bakery',
    type: 'market_stall',
    name: 'baker',
    x: 16,
    z: 8.6,
    colour: 0x5f6b72,
  },
];

export interface Market {
  id: string;
  boxes: HouseBox[];
  registry: SmartObjectRegistry;
  location: Location;
}

/** Saturday-only hours for the square: the market open and close times. */
function marketHours(): Location['openingHours'] {
  const week: (readonly [number, number] | null)[] = [];
  for (let d = 0; d < 7; d += 1) {
    week.push(d === 5 ? [MARKET_HOURS.open * 60, MARKET_HOURS.close * 60] : null);
  }
  return { week };
}

export function createMarket(graph: Graph): Market {
  const boxes: HouseBox[] = [];
  const registry = new SmartObjectRegistry();

  for (const stall of STALLS) {
    // A trestle table with a canopy over it: two boxes, one sellable stall.
    boxes.push({
      kind: 'furniture',
      x: stall.x,
      z: stall.z,
      w: 2.4,
      d: 1,
      h: 1,
      y: FLOOR_T + 0.5,
      colour: stall.colour,
      objectId: stall.id,
    });
    boxes.push({
      kind: 'furniture',
      x: stall.x,
      z: stall.z,
      w: 2.8,
      d: 1.2,
      h: 0.18,
      y: FLOOR_T + 2.2,
      colour: 0xe6dcc4,
    });
    registry.add({
      id: stall.id,
      type: stall.type,
      location: MARKET_ID,
      position: { x: stall.x, z: stall.z },
      offers: ['buy'],
      useTime: 10,
      effects: {},
      capacity: 2,
      reach: 2,
    });
  }

  // The park's gate is the square's door, so a Saturday walk to market is an
  // ordinary route already used by the park.
  const door = { x: 14, z: 6 };
  const node = graph.nearest(door.x, door.z);
  return {
    id: MARKET_ID,
    boxes,
    registry,
    location: {
      id: MARKET_ID,
      name: 'Brightwater Market',
      type: 'market',
      district: 'residential',
      openingHours: marketHours(),
      roles: [],
      entrances: [{ id: 'park_gate', x: door.x, z: door.z, nodeId: node ? node.id : '' }],
      smartObjectIds: registry.all().map((object) => object.id),
    },
  };
}

export { isMarketOpen };
