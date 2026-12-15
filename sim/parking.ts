// Parking bays as data (instruction.md step 5.4, extended in UPGRADES.md F.4):
// which lane spur serves which location, where the car stands, which way it
// faces, how big the bay is, the lane node it joins, its exit path and the spot
// beside the driver's door where Alex stands to get in. Kept separate from the
// lane geometry so the bay positions can move without touching the network.
// No Three.js, no DOM.

import type { ParkingSpot } from './car.ts';
import type { LaneNetwork } from './lanes.ts';
import { HOME_ID } from './home.ts';
import { OFFICE_ID } from './office.ts';

/** Bay footprint from the spec: 5.5 m long, 2.6 m wide. */
const BAY_SIZE = { length: 5.5, width: 2.6 } as const;
/** How far beside the driver's door Alex stands to get in (step F.4). */
const DOOR_OFFSET = 1.2;

/**
 * A bay whose car faces north (heading π): forward is -z, so the driver's door
 * (left-hand drive, right-hand traffic) is on the +x side. The exit path is the
 * bay, a point out on the drive and the lane node, so the pull-out is an arc
 * rather than a straight jump onto the lane.
 */
function bay(
  id: string,
  locationId: string,
  label: string,
  x: number,
  z: number,
  lane: { x: number; z: number },
): ParkingSpot {
  const heading = Math.atan2(0, z - lane.z); // nose points away from the lane
  return {
    id,
    locationId,
    label,
    x,
    z,
    heading,
    size: { ...BAY_SIZE },
    laneNode: `${lane.x},${lane.z}`,
    exitPath: [
      { x, z },
      { x: x + (lane.x - x) * 0.5, z: z + (lane.z - z) * 0.7 },
      { x: lane.x, z: lane.z },
    ],
    driverDoor: { x: x + DOOR_OFFSET, z },
  };
}

/** The town's parking bays, in a fixed order (home first: that is where the car lives). */
export const PARKING_SPOTS: readonly ParkingSpot[] = [
  // In front of home (house spans x -49..-41, door at x -45, z -11).
  bay('park_home', HOME_ID, 'home', -45, -7.5, { x: -45, z: -2 }),
  // In front of the office (spans x 10..20, door at x 15, z -11).
  bay('park_office', OFFICE_ID, 'work', 15, -7.5, { x: 15, z: -2 }),
];

/** Every bay the lane network actually has a driveway to, in table order. */
export function parkingSpots(lanes: LaneNetwork): ParkingSpot[] {
  return PARKING_SPOTS.filter((spot) => lanes.parking.some((bay) => bay.id === spot.id));
}
