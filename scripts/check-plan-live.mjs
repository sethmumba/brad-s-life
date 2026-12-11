// Retries the real plan call (the actual planDay path) until the provider gives
// a usable plan. The provider is flaky: it often returns empty content or times
// out, which is exactly what the fallback exists for.
//   node scripts/check-plan-live.mjs [attempts]
import { createWorld } from '../sim/world.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { planDay } from '../mind/planner.ts';
import { ProxyLLMClient } from '../mind/proxy-client.ts';
import { nearbyObjects, openPlaces, locationNameAt, targetWorld } from '../mind/world-view.ts';

const url = process.env.API_URL ?? 'http://localhost:8787/api/llm';
const password = process.env.APP_ACCESS_PASSWORD ?? '';
const attempts = Number(process.argv[2] ?? 4);
if (!password) {
  console.log('APP_ACCESS_PASSWORD not set: skipping.');
  process.exit(0);
}

const world = createWorld();
const VIEW = { graph: world.graph, registry: world.registry, locations: world.locations };
const clock = new SimClock({ startMinutes: 7 * 60 }).state;

function input() {
  return {
    clock,
    state: {
      weekday: 1,
      hour: 7,
      minute: 0,
      season: 'spring',
      locationName: locationNameAt(VIEW, -46, -13),
      needs: { ...NEED_START },
      cash: 200,
      debt: 900,
      foodStock: 2,
      currentAction: null,
      trigger: 'morning: plan the day',
    },
    objects: nearbyObjects(VIEW, -46, -13),
    places: openPlaces(VIEW, clock),
    world: targetWorld(VIEW),
  };
}

for (let i = 1; i <= attempts; i += 1) {
  const llm = new ProxyLLMClient({ password, url, timeoutMs: 90000 });
  const outcome = await planDay(llm, input(), { timeoutMs: 90000 });
  console.log(
    `#${i} source=${outcome.source}` +
      (outcome.reason ? ` reason=${outcome.reason}` : '') +
      ` prompt=${outcome.promptTokens} tokens ${outcome.latencyMs} ms`,
  );
  if (outcome.rawReply) console.log(`   ${outcome.rawReply.slice(0, 240)}`);
  for (const block of outcome.blocks ?? []) {
    console.log(
      `   ${block.startHour}:00-${block.endHour}:00 ${block.label} [${block.prefer.join(',')}]`,
    );
  }
  if (outcome.source === 'llm') break;
}
