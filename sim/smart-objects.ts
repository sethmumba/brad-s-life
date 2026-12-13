// Smart objects: things in the world that advertise what they offer, so the
// brain can ask "I'm hungry, what nearby offers food?" instead of knowing about
// every piece of furniture (world.md §8). No DOM, no Three.js.

import type { NeedKey } from './needs.ts';

/** The fixed set of things an object can offer (world.md §8 table). */
export const OFFERS = [
  'sleep',
  'nap',
  'eat',
  'cook',
  'hygiene',
  'bladder',
  'relax',
  'fun',
  'work',
  'study',
  'buy',
  'withdraw',
  'pay_bills',
  'exercise',
  'rest',
  'social',
  'drink',
  'travel',
  'heal',
  'learn',
  'teach',
  'farm',
  'feed',
  'feed_pet',
  'walk_pet',
  'fly',
  'hike',
  'wait',
] as const;

export type Offer = (typeof OFFERS)[number];

export interface SmartObject {
  id: string;
  /** Free-form kind: 'fridge', 'bed', 'desk', 'till', … */
  type: string;
  /** Owning location id, so opening hours can come from the location later. */
  location: string;
  position: { x: number; z: number };
  offers: readonly Offer[];
  /** Minutes of game time one use takes. */
  useTime: number;
  /** Need change applied on finish (positive = better), e.g. { hunger: +40 }. */
  effects: Partial<Record<NeedKey, number>>;
  /** How many agents can use it at once. */
  capacity: number;
  /** Metres; how close an agent must be to use it. Default 1.5. */
  reach?: number;
}

export const DEFAULT_REACH = 1.5;

function assertValid(object: SmartObject): void {
  if (!object.id) throw new Error('smart object needs an id');
  if (!Number.isFinite(object.useTime) || object.useTime <= 0) {
    throw new Error(`smart object ${object.id}: bad useTime ${object.useTime}`);
  }
  if (!Number.isInteger(object.capacity) || object.capacity < 1) {
    throw new Error(`smart object ${object.id}: bad capacity ${object.capacity}`);
  }
  if (object.offers.length === 0) {
    throw new Error(`smart object ${object.id}: offers nothing`);
  }
  for (const offer of object.offers) {
    if (!OFFERS.includes(offer)) {
      throw new Error(`smart object ${object.id}: unknown offer ${offer}`);
    }
  }
  if (!Number.isFinite(object.position.x) || !Number.isFinite(object.position.z)) {
    throw new Error(`smart object ${object.id}: bad position`);
  }
  if (object.reach !== undefined && !(object.reach > 0)) {
    throw new Error(`smart object ${object.id}: bad reach ${object.reach}`);
  }
}

/** Distance between an object and a point on the ground plane. */
export function distanceToObject(
  object: SmartObject,
  x: number,
  z: number,
): number {
  return Math.hypot(object.position.x - x, object.position.z - z);
}

export class SmartObjectRegistry {
  private readonly objects = new Map<string, SmartObject>();

  add(object: SmartObject): void {
    assertValid(object);
    if (this.objects.has(object.id)) {
      throw new Error(`duplicate smart object id: ${object.id}`);
    }
    this.objects.set(object.id, { ...object, offers: [...object.offers] });
  }

  get(id: string): SmartObject | undefined {
    return this.objects.get(id);
  }

  all(): SmartObject[] {
    return [...this.objects.values()];
  }

  /** Every object that offers the given thing, registry order. */
  byOffer(offer: Offer): SmartObject[] {
    return this.all().filter((o) => o.offers.includes(offer));
  }

  /**
   * Closest object offering `offer` within its own reach of (x, z), or null.
   * Ties go to the earlier-added object so runs stay deterministic.
   */
  nearestOffering(offer: Offer, x: number, z: number): SmartObject | null {
    let best: SmartObject | null = null;
    let bestDist = Infinity;
    for (const object of this.objects.values()) {
      if (!object.offers.includes(offer)) continue;
      const d = distanceToObject(object, x, z);
      const reach = object.reach ?? DEFAULT_REACH;
      if (d <= reach && d < bestDist) {
        bestDist = d;
        best = object;
      }
    }
    return best;
  }
}
