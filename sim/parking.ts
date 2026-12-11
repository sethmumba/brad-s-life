// Parking bays as data (instruction.md step 5.4): which lane spur serves which
// location, where the car stands and which way it faces. Kept separate from the
// lane geometry so the bay positions can move without touching the network.
// No Three.js, no DOM.

import type { ParkingSpot } from './car.ts';
import type { LaneNetwork } from './lanes.ts';
import { HOME_ID } from './home.ts';
import { OFFICE_ID } from './office.ts';

/** The town's parking bays, in a fixed order (home first: that is where the car lives). */
export const PARKING_SPOTS: readonly ParkingSpot[] = [
  {
    id: 'park_home',
    locationId: HOME_ID,
    x: -45,
    // Off the north lane (z -2), nose pointing at the house (north).
    heading: Math.PI,
    z: -7.5,
  },
  {
    id: 'park_office',
    locationId: OFFICE_ID,
    x: 15,
    heading: Math.PI,
    z: -7.5,
  },
];

/** Every bay the lane network actually has a driveway to, in table order. */
export function parkingSpots(lanes: LaneNetwork): ParkingSpot[] {
  return PARKING_SPOTS.filter((spot) => lanes.parking.some((bay) => bay.id === spot.id));
}
