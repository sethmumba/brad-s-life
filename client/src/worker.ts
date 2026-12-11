// Sim worker. Runs the clock at a fixed real-time tick rate and drives the
// character agent (needs + utility AI + actions), posting a SimState to the
// client each tick. No DOM, no Three.js.
import { CharacterAgent } from '../../sim/agent.ts';
import type { AgentWorld } from '../../sim/agent.ts';
import { SimClock, GAME_SECONDS_PER_TICK, type Speed } from '../../sim/clock.ts';
import { NEED_START } from '../../sim/needs.ts';
import { createCrossingGate } from '../../sim/signals.ts';
import { PlayerCar } from '../../sim/car.ts';
import { parkingSpots } from '../../sim/parking.ts';
import { computeState } from '../../sim/state.ts';
import type { ActionState } from '../../sim/state.ts';
import { Traffic } from '../../sim/traffic.ts';
import type { WalkerSnapshot } from '../../sim/walker.ts';
import { createWorld } from '../../sim/world.ts';

const world0 = createWorld();
const clock = new SimClock({ startMinutes: 7 * 60 });
// Start just inside the front door, facing north into the room.
let body: WalkerSnapshot = { x: -45, z: -13, heading: Math.PI, moving: false };
const agent = new CharacterAgent({ ...NEED_START }, { x: body.x, z: body.z });
// Rule-based traffic on the lane graph (step 5.2), same seeded route every run.
const traffic = new Traffic(world0.lanes.graph, world0.lanes.junctions, 1);
// The pedestrian crossing gate reads the same clock the signals use, so a walk
// across a zebra waits for its light (step 5.3).
const gate = createCrossingGate(world0.graph, world0.lanes.junctions, () => traffic.clockSeconds);

// The character's own car (step 5.4): drives the lane graph to a bay and parks.
const car = new PlayerCar(world0.lanes.graph, world0.lanes.junctions, parkingSpots(world0.lanes));

// Scratch objects so a tick allocates nothing in the hot path.
const world: AgentWorld = {
  registry: world0.registry,
  graph: world0.graph,
  clock: clock.state,
  locations: world0.locations,
  gate,
  car,
  parking: parkingSpots(world0.lanes),
  traffic: () => traffic.snapshots(),
};
let actionState: ActionState | null = null;

let lastTime = performance.now();
let tick = 0;

function post(): void {
  postMessage(
    computeState(
      clock,
      tick,
      body,
      actionState,
      agent.needs,
      agent.history,
      agent.foodStock,
      agent.ledger,
      traffic.snapshots(),
      car.pose(),
    ),
  );
}

function step(): void {
  const now = performance.now();
  const dt = (now - lastTime) / 1000;
  lastTime = now;

  const ticksRun = clock.advance(dt);
  if (ticksRun > 0) {
    // One fixed tick is GAME_SECONDS_PER_TICK * speed game seconds.
    const gameMinutes = (GAME_SECONDS_PER_TICK * clock.speed) / 60;
    world.clock = clock.state;
    for (let i = 0; i < ticksRun; i += 1) {
      agent.tick(gameMinutes, world);
      // Traffic keeps its own seeded random route; it is pure visual flavour.
      // Its signals follow the sim clock, so what the client draws is what the
      // cars obeyed.
      traffic.tick(GAME_SECONDS_PER_TICK * clock.speed, clock.secondsOfDay);
    }
    const walking = agent.current?.bodySnapshot;
    if (walking) {
      body = walking;
    } else {
      // Standing still: keep the last heading so the body does not snap to face
      // north when a walk finishes.
      const pos = agent.position;
      body = { x: pos.x, z: pos.z, heading: body.heading, moving: false };
    }
    const current = agent.current;
    actionState = current
      ? {
          kind: current.kind,
          ...(current.targetId === undefined ? {} : { targetId: current.targetId }),
        }
      : null;
    tick += ticksRun;
    post();
  }

  // Poll at ~60 Hz so we catch each sim tick promptly.
  setTimeout(step, 16);
}

post();
setTimeout(step, 16);

// The client sends one of three messages: a speed change, a walk target (the
// node id nearest the clicked ground point), or a food-stock override for a
// step check. Anything else is ignored.
type ClientMessage =
  | { speed: number }
  | { walkTo: string }
  | { foodStock: number };

self.addEventListener('message', (event: MessageEvent<ClientMessage>) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if ('foodStock' in data) {
    if (typeof data.foodStock === 'number') {
      agent.foodStock = data.foodStock;
      post();
    }
    return;
  }
  if ('walkTo' in data) {
    // A click becomes a queued `go_to`; the agent runs it after its current
    // action, so a click never cancels what the character is doing.
    if (typeof data.walkTo === 'string') agent.queue.enqueue({ kind: 'go_to', targetId: data.walkTo });
    return;
  }
  if ('speed' in data) {
    try {
      clock.setSpeed(data.speed as Speed);
      // Re-post now so a pause is reflected immediately (a paused clock runs no
      // ticks, so the step loop would otherwise never send the new speed).
      post();
    } catch {
      // Ignore invalid speed values sent by the client.
    }
  }
});
