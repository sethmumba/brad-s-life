import { it } from 'vitest';
import { PlayerCar } from '../sim/car.ts';
import { createLaneNetwork } from '../sim/lanes.ts';
import { parkingSpots } from '../sim/parking.ts';
import { Traffic } from '../sim/traffic.ts';

it('clash density 40 trace', () => {
  const lanes = createLaneNetwork();
  const traffic = new Traffic(lanes.graph, lanes.junctions, 3);
  traffic.setDensity(40);
  const car = new PlayerCar(lanes.graph, lanes.junctions, parkingSpots(lanes));
  car.driveToBay('park_office');
  let minGap = Infinity;
  let worst = '';
  let secondsOfDay = 9 * 3600;
  let sec = 0;
  while (!car.parked && sec < 4 * 3600) {
    secondsOfDay += 1;
    traffic.tick(1, secondsOfDay, [], car.pose().lane ?? null);
    car.advance(1, secondsOfDay, traffic.snapshots());
    const pose = car.pose();
    sec += 1;
    if (pose.phase !== 'driving') continue;
    for (const other of traffic.snapshots()) {
      const d = Math.hypot(other.x - pose.x, other.z - pose.z);
      if (d < minGap) {
        minGap = d;
        worst = `sec=${sec} player ${pose.x.toFixed(2)},${pose.z.toFixed(2)} ${pose.lane?.from}>${pose.lane?.to} t=${pose.lane?.t.toFixed(1)} spd=${pose.speed.toFixed(1)} | #${other.id} ${other.x.toFixed(2)},${other.z.toFixed(2)} ${other.from}>${other.to} t=${other.t.toFixed(1)}`;
      }
    }
  }
  console.log('minGap', minGap.toFixed(3), worst, 'parked', car.parkedIn);
});
