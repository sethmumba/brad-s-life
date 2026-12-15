// The main character's body + brain loop. Owns needs, runs one action at a
// time from the queue, and asks the utility AI for the next action when idle.
// No DOM, no Three.js: ticks deterministically headless and in the sim worker.
//
// Object actions need the body within reach, so when the utility AI picks a
// piece of furniture the agent first walks straight to it (beginApproach), then
// retries the same request once it arrives.

import { approachObjectAction, beginAction, walkToPointAction, ActiveAction } from './actions.ts';
import type {
  ActionContext,
  ActionRequest,
  CarHandle,
  TrafficFeed,
} from './actions.ts';
import { ActionLog } from './action-log.ts';
import type { ActionRecord } from './action-log.ts';
import type { ClockState } from './clock.ts';
import { ActionQueue } from './action-queue.ts';
import type { CollisionWorld } from './colliders.ts';
import { noteUnreachable } from './colliders.ts';
import { GROCERY_COST, GROCERY_MEALS, START_FOOD_STOCK } from './food.ts';
import type { Graph } from './graph.ts';
import { isPaidTime } from './job.ts';
import { isOpen } from './location.ts';
import {
  chargeRent,
  createLedger,
  earnSalary,
  moneyStressDelta,
  payDebt,
  payFor,
  securityFrom,
  TICKET_COST,
} from './money.ts';
import type { Ledger } from './money.ts';
import { scheduleFor } from './schedule.ts';
import type { Schedule } from './schedule.ts';
import { advanceNeeds } from './needs.ts';
import type { Needs } from './needs.ts';
import type { SmartObjectRegistry } from './smart-objects.ts';
import type { LocationRegistry } from './location.ts';
import { DriveAction, DriveUnavailable, carIsHere } from './drive.ts';
import type { ParkingSpot } from './car.ts';
import type { CrossingGate } from './walker.ts';
import { chooseAction } from './utility.ts';
import type { UtilityContext } from './utility.ts';
import type { ActionStateData } from './actions.ts';

export interface AgentWorld {
  registry: SmartObjectRegistry;
  graph: Graph;
  clock: ClockState;
  /** Optional: lets the agent route to a building's door before going inside. */
  locations?: LocationRegistry;
  /** Optional: makes the body wait at red zebra crossings (step 5.3). */
  gate?: CrossingGate;
  /** Optional solid world (step F.2): a body never walks through a wall. */
  solids?: CollisionWorld;
  /** Optional player car and its parking bays (step 5.4). */
  car?: CarHandle;
  parking?: readonly ParkingSpot[];
  /** Optional live traffic, so the player's car queues behind real cars. */
  traffic?: TrafficFeed;
  /** Today's plan when the mind has one (step 6.6); else the default routine. */
  schedule?: Schedule;
  /** The car is out of action today (step 10.6), so every trip is on foot. */
  carBroken?: boolean;
  /** Where this agent goes when nothing is urgent (defaults to Alex's house). */
  homeLocationId?: string;
  /** Called when a chosen action cannot be started at all (step 6.7 trigger). */
  onBlocked?: (request: ActionRequest) => void;
}

/** Beyond this many metres, walking to an object first heads for its building door. */
const ENTRANCE_ROUTE_DISTANCE = 20;
/** The door node must be this close to the door, or the map is too coarse to use it. */
const ENTRANCE_NODE_MAX_GAP = 15;

/** One action start, with the game time it happened at (for the life log). */
export type { ActionRecord };

/** Everything a save needs to resume a life mid-action (step 7.6). */
export interface AgentSaveState {
  bodyX: number;
  bodyZ: number;
  needs: Needs;
  foodStock: number;
  ledger: Ledger;
  /** The action in progress, when there is one. */
  action: ActionStateData | null;
  /** A request waiting behind the walk that approaches its object. */
  pending: ActionRequest | null;
  /** Requests queued by the mind, in order. */
  queue: ActionRequest[];
  /** The action log's newest records (step 13.1 keeps this bounded). */
  history: ActionRecord[];
  /**
   * Absolute index of `history[0]` in the log's whole life. A consumer that
   * tracks "how far have I read?" keeps counting from here, so a save and load
   * in the middle of a long game does not replay the records it already saw.
   */
  historyBase: number;
  /** How many action records the log has ever held. */
  historyTotal: number;
}

export class CharacterAgent {
  readonly needs: Needs;
  readonly queue = new ActionQueue();
  /**
   * The action log (step 13.1). It is bounded: only the newest records are
   * kept, so a long game does not grow the sim's memory or the size of the
   * state posted to the client every tick. Read it through `history`, which is
   * the same array the log keeps.
   */
  readonly log = new ActionLog();
  /** Meals left in the pantry. Zero means the character must shop to eat. */
  foodStock: number;
  /** Real currency: salary in, groceries and rent out, plus the debt. */
  readonly ledger: Ledger;
  /** Day-of-year of the last bank/post office trip (step 10.4). */
  private billsPaidDay = -1;

  private bodyX: number;
  private bodyZ: number;
  private currentAction: ActiveAction | DriveAction | null = null;
  /** A request that was blocked by distance; retried after the approach walk. */
  private pending: ActionRequest | null = null;

  constructor(
    needs: Needs,
    body: { x: number; z: number },
    foodStock = START_FOOD_STOCK,
    ledger: Ledger = createLedger(),
  ) {
    this.needs = needs;
    this.bodyX = body.x;
    this.bodyZ = body.z;
    this.foodStock = foodStock;
    this.ledger = ledger;
    // The money need is the security view of the ledger, so the brain starts
    // seeing the same number the wallet holds.
    this.needs.money = securityFrom(this.ledger);
  }

  get current(): ActiveAction | DriveAction | null {
    return this.currentAction;
  }

  /**
   * The action records still held, oldest first. The array is the log's own,
   * so it must not be mutated by callers — read it, do not write it.
   */
  get history(): readonly ActionRecord[] {
    return this.log.all();
  }

  get position(): { x: number; z: number } {
    return { x: this.bodyX, z: this.bodyZ };
  }

  /** The current action (ActiveAction or DriveAction), for the worker and saves. */
  get currentActionRef(): ActiveAction | DriveAction | null {
    return this.currentAction;
  }

  /**
   * Everything a save needs to resume this life (step 7.6). The action in
   * progress is included when it can be rebuilt exactly; a drive is dropped
   * (the car re-parks rather than resume mid-route), which is the one place a
   * save may differ from a continuous run.
   */
  toSave(): AgentSaveState {
    const action = this.currentAction;
    return {
      bodyX: this.bodyX,
      bodyZ: this.bodyZ,
      needs: { ...this.needs },
      foodStock: this.foodStock,
      ledger: { ...this.ledger },
      action: action instanceof ActiveAction ? action.toState() : null,
      pending: this.pending ? { ...this.pending } : null,
      queue: this.queue.items.map((request) => ({ ...request })),
      history: this.history.map((record) => ({ ...record })),
      historyBase: this.log.oldestIndex,
      historyTotal: this.log.count,
    };
  }

  /** Rebuild an agent from a save (step 7.6). The callers rebuild the car/traffic. */
  static restore(
    state: AgentSaveState,
    gate?: CrossingGate,
    solids?: CollisionWorld,
  ): CharacterAgent {
    const agent = new CharacterAgent(
      { ...state.needs },
      { x: state.bodyX, z: state.bodyZ },
      state.foodStock,
      { ...state.ledger },
    );
    // The log's absolute counters come back with the save, so a consumer that
    // was part-way through the log carries on from where it was. `reset` keeps
    // the newest records and adjusts the base if the save carried more than
    // the window holds.
    agent.log.reset(
      state.history.map((record) => ({ ...record })),
      state.historyBase,
      state.historyTotal,
    );
    for (const request of state.queue) agent.queue.enqueue({ ...request });
    agent.pending = state.pending ? { ...state.pending } : null;
    agent.currentAction = state.action
      ? ActiveAction.restore(state.action, agent.needs, gate, solids)
      : null;
    return agent;
  }

  /**
   * Advance `gameMinutes` of game time: needs decay, the current action runs,
   * and a new one starts if the character is idle.
   */
  tick(gameMinutes: number, world: AgentWorld): void {
    advanceNeeds(this.needs, gameMinutes / 60);

    // Money: rent on the 1st, then broke/comfortable stress, then the security
    // need is re-derived from the wallet so the brain sees the real number.
    if (chargeRent(this.ledger, world.clock)) {
      this.needs.money = securityFrom(this.ledger);
    }
    this.needs.stress = Math.min(
      100,
      Math.max(0, this.needs.stress + moneyStressDelta(this.ledger, gameMinutes / 60)),
    );
    this.needs.money = securityFrom(this.ledger);

    if (this.currentAction) {
      const kind = this.currentAction.kind;
      // Pay for only the part of this tick actually spent working.
      const workedMinutes =
        kind === 'work'
          ? Math.min(gameMinutes, this.currentAction.remainingMinutes)
          : 0;
      if (this.currentAction instanceof DriveAction) {
        this.currentAction.update(gameMinutes, world.clock.hour * 3600 + world.clock.minute * 60 + world.clock.second);
      } else {
        this.currentAction.update(gameMinutes);
      }
      if (workedMinutes > 0 && isPaidTime(world.clock)) {
        earnSalary(this.ledger, workedMinutes);
        this.needs.money = securityFrom(this.ledger);
      }
      const pos = this.currentAction.position;
      if (pos) {
        this.bodyX = pos.x;
        this.bodyZ = pos.z;
      }
      // A solid has stopped this walk for a few ticks: drop it and say why, so
      // the brain picks something it can actually reach (step F.2 rule 4).
      if (this.currentAction instanceof ActiveAction && this.currentAction.blocked) {
        const targetId = this.currentAction.targetId;
        if (world.solids && targetId) {
          noteUnreachable(
            world.solids,
            `blocked: ${targetId} from ${this.bodyX.toFixed(1)},${this.bodyZ.toFixed(1)}`,
          );
        }
        this.currentAction = null;
        this.pending = null;
        this.startNext(world);
        return;
      }
      if (!this.currentAction.done) return;
      // A finished grocery run restocks the pantry and pays for the food. A
      // finished meal uses one meal up, so the pantry drains as the character
      // eats.
      if (this.currentAction.kind === 'buy') {
        this.foodStock += GROCERY_MEALS;
        payFor(this.ledger, 'groceries', GROCERY_COST);
        this.needs.money = securityFrom(this.ledger);
      }
      if (this.currentAction.kind === 'eat') {
        this.foodStock = Math.max(0, this.foodStock - 1);
      }
      // A completed flight is paid for at the gate, like a grocery run at the till.
      if (this.currentAction.kind === 'fly') {
        payFor(this.ledger, 'ticket', TICKET_COST);
        this.needs.money = securityFrom(this.ledger);
      }
      // Paying bills at the bank or post office settles what the debt can cover
      // (step 10.4); an empty debt leaves the visit free.
      if (this.currentAction.kind === 'pay_bills') {
        payDebt(this.ledger);
        this.needs.money = securityFrom(this.ledger);
        this.billsPaidDay = world.clock.dayOfYear;
      }
      this.currentAction = null;
    }

    this.startNext(world);
  }

  private context(world: AgentWorld): ActionContext {
    return {
      needs: this.needs,
      registry: world.registry,
      graph: world.graph,
      body: { x: this.bodyX, z: this.bodyZ },
      ...(world.gate ? { gate: world.gate } : {}),
      ...(world.solids ? { solids: world.solids } : {}),
    };
  }

  private utilityContext(world: AgentWorld): UtilityContext {
    const shop = world.locations?.get('supermarket_main');
    const locations = world.locations;
    const unreachable = new Set(
      (world.solids?.notes ?? [])
        .filter((note) => note.startsWith('blocked: '))
        .map((note) => note.slice('blocked: '.length).split(' from ')[0] ?? ''),
    );
    return {
      needs: this.needs,
      clock: world.clock,
      body: { x: this.bodyX, z: this.bodyZ },
      registry: world.registry,
      foodStock: this.foodStock,
      // A closed shop cannot be shopped at, so the drive only exists when open.
      shopOpen: shop ? isOpen(shop.openingHours, world.clock) : false,
      // Today's routine is a preference the utility AI folds into its scores.
      schedule: world.schedule ?? scheduleFor(world.clock),
      // The bank errand only exists while there is debt to settle (step 10.4).
      billsDue: this.ledger.debt > 0 && this.billsPaidDay !== world.clock.dayOfYear,
      // A closed place cannot be used (step 10.7): the Saturday market only
      // exists on Saturday mornings. Unknown locations count as open.
      ...(locations
        ? {
            locationOpen: (id: string) => {
              const location = locations.get(id);
              return location ? isOpen(location.openingHours, world.clock) : true;
            },
          }
        : {}),
      // A target a wall has already stopped the body from reaching is not worth
      // picking again this session (step F.2 rule 4).
      ...(unreachable.size > 0 ? { unreachable: (id: string) => unreachable.has(id) } : {}),
    };
  }

  private startNext(world: AgentWorld): void {
    const request =
      this.pending ?? this.queue.shift() ?? chooseAction(this.utilityContext(world));
    if (!request) {
      this.pending = null;
      this.headHome(world);
      return; // nothing worth doing yet
    }

    // A trip to another part of town is a good moment to take the car, so the
    // character commutes by car to work and back (step 5.4).
    const commute = this.commuteLocation(request, world);
    if (commute) {
      const drive = this.beginRequest({ kind: 'drive_to', targetId: commute }, world);
      if (drive instanceof DriveAction) {
        this.pending = request; // run the original request once we park
        this.begin(drive, world);
        return;
      }
    }

    const action = this.beginRequest(request, world);
    if (action) {
      this.pending = null;
      this.begin(action, world);
      return;
    }

    // Too far from the object: walk to its building's door first (only for
    // buildings far enough away that the detour is worth it), else approach the
    // object directly. Either way the request is retried on arrival.
    if (!request.targetId) {
      this.pending = null;
      world.onBlocked?.(request);
      return; // cannot run it at all; tell the mind, then drop it
    }
    const doorNode = this.entranceNodeFor(request.targetId, world);
    if (doorNode) {
      const walk = beginAction(
        { kind: 'go_to', targetId: doorNode },
        this.context(world),
      );
      if (walk) {
        this.pending = request;
        this.begin(walk, world);
        return;
      }
    }
    const approach = approachObjectAction(request.targetId, this.context(world));
    if (approach) {
      this.pending = request; // retry once we stand at the object
      this.begin(approach, world);
      return;
    }
    this.pending = null; // cannot run it at all; drop it
    world.onBlocked?.(request);
  }

  /**
   * The location the character should drive to before running `request`, or null
   * when walking is fine. Only trips that leave the block (work, groceries) use
   * the car, and only while it is parked and the trip is long enough to be worth
   * the detour.
   */
  private commuteLocation(request: ActionRequest, world: AgentWorld): string | null {
    if (world.carBroken) return null; // a breakdown means walking today (10.6)
    if (!world.car?.parked || !world.locations || !world.parking) return null;
    // The car must be where Alex is (step F.4 rule 3): a car left at work is
    // not a car he can take from home.
    if (!carIsHere(world.car, world.parking, { x: this.bodyX, z: this.bodyZ }, world.locations)) {
      return null;
    }
    if (request.kind !== 'work' && request.kind !== 'buy') return null;
    if (!request.targetId) return null;
    const object = world.registry.get(request.targetId);
    const locationId = object?.location;
    if (!locationId) return null;
    if (!world.parking.some((spot) => spot.locationId === locationId)) return null;
    const entrance = world.locations.get(locationId)?.entrances[0];
    if (!entrance) return null;
    const distance = Math.hypot(entrance.x - this.bodyX, entrance.z - this.bodyZ);
    return distance > ENTRANCE_ROUTE_DISTANCE ? locationId : null;
  }

  /**
   * The pedestrian-graph node of the door of the building an object sits in,
   * when the body is far enough away that routing through the door pays off.
   */
  private entranceNodeFor(targetId: string, world: AgentWorld): string | null {
    const object = world.registry.get(targetId);
    const locations = world.locations;
    if (!object || !locations) return null;
    const location = locations.get(object.location);
    const entrance = location?.entrances[0];
    if (!entrance || !world.graph.hasNode(entrance.nodeId)) return null;
    // Already standing on the door node: the approach leg is the next step, or
    // routing here again would start a zero-length walk and loop.
    const node = world.graph.getNode(entrance.nodeId);
    if (Math.hypot(node.x - this.bodyX, node.z - this.bodyZ) < 0.5) return null;
    // A sparse test map can snap a door to a node far away; a detour through it
    // would be worse than walking straight at the object.
    const doorToNode = Math.hypot(node.x - entrance.x, node.z - entrance.z);
    if (doorToNode > ENTRANCE_NODE_MAX_GAP) return null;
    const farEnough =
      Math.hypot(entrance.x - this.bodyX, entrance.z - this.bodyZ) >
        ENTRANCE_ROUTE_DISTANCE;
    return farEnough ? entrance.nodeId : null;
  }

  /**
   * Nothing worth doing where the character stands. A character sitting on a
   * park bench with every need met should not idle there until bedtime, so walk
   * home first (Step 4.6); at home, idling is fine.
   */
  private headHome(world: AgentWorld): void {
    const homeId = world.homeLocationId ?? 'home_alex';
    const entrance = world.locations?.get(homeId)?.entrances[0];
    if (!entrance) return;
    const atHome =
      Math.hypot(entrance.x - this.bodyX, entrance.z - this.bodyZ) <=
      ENTRANCE_ROUTE_DISTANCE;
    if (atHome) return;
    // Walk at the door itself, not a map node: home is close to the street, so
    // the nearest node's walk can be shorter than the trip to the door.
    const walk =
      walkToPointAction(entrance.nodeId, entrance.x, entrance.z, this.context(world));
    if (walk) this.begin(walk, world);
  }

  private begin(action: ActiveAction | DriveAction, world: AgentWorld): void {
    action.start();
    this.currentAction = action;
    const { hour, minute } = world.clock;
    this.log.push({
      at: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
      kind: action.kind,
      ...(action.targetId === undefined ? {} : { targetId: action.targetId }),
    });
  }

  /**
   * Start a request, turning a `drive_to` into a DriveAction when the car and
   * bays exist, and falling back to the ordinary walk otherwise (no car yet, the
   * car is out, or the target has no bay).
   */
  private beginRequest(
    request: ActionRequest,
    world: AgentWorld,
  ): ActiveAction | DriveAction | null {
    if (request.kind === 'drive_to' && request.targetId) {
      const car = world.car;
      const parking = world.parking;
      const locations = world.locations;
      const traffic = world.traffic;
      // A broken car still gets the character there, on foot (step 10.6).
      if (car && parking && locations && traffic && !world.carBroken) {
        try {
          return new DriveAction(request.targetId, { x: this.bodyX, z: this.bodyZ }, {
            graph: world.graph,
            locations,
            car,
            traffic,
            spots: parking,
            ...(world.gate ? { gate: world.gate } : {}),
            ...(world.solids ? { solids: world.solids } : {}),
          });
        } catch (error) {
          if (!(error instanceof DriveUnavailable)) throw error;
          // No bay or car busy: a walk still gets where it was going.
        }
      }
    }
    return beginAction(request, this.context(world));
  }
}
