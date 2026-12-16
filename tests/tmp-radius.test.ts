import { it } from 'vitest';
import { createScenario } from './helpers/scenario.ts';

it('scenario drive final', () => {
  const scenario = createScenario({ startMinutes: 8 * 60, speed: 20 });
  let rounds = 0;
  for (let i = 0; i < 400; i += 1) {
    rounds = i;
    scenario.run(10);
    const p = scenario.car.pose();
    if (i % 20 === 0) console.log(`round ${i} ${p.phase} bay=${p.bay} ${p.lane?.from}>${p.lane?.to} t=${p.lane?.t?.toFixed(1)} spd=${p.speed.toFixed(1)}`);
    if (p.phase === 'parked' && p.bay === 'park_office') {
      console.log(`PARKED at round ${i}`);
      break;
    }
  }
  const p = scenario.car.pose();
  console.log('final', rounds, p.phase, p.bay);
});
