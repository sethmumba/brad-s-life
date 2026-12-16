import * as THREE from 'three';
import { createCameraRig, INDOOR_CEILING } from './camera.ts';
import type { IndoorCollider } from './camera.ts';
import { createCarFleet } from './cars.ts';
import { createPlayerCar } from './player-car.ts';
import { createNpcMeshes } from './npc-meshes.ts';
import { createDogMesh } from './dog-mesh.ts';
import { createCrowdMesh } from './crowd-mesh.ts';
import { createPedestrianMesh } from './pedestrian-mesh.ts';
import { createAnimalMesh } from './animal-mesh.ts';
import { createWeatherMesh } from './weather-mesh.ts';
import { createNightMesh } from './night-mesh.ts';
import { createFarmMesh } from './farm-mesh.ts';
import { createSchoolBusMesh } from './school-bus-mesh.ts';
import { createPlaneMesh } from './plane-mesh.ts';
import { createOutdoorsMesh } from './outdoors-mesh.ts';
import { createFestivalMesh } from './festival-mesh.ts';
import { cropStage } from '../../sim/farm.ts';
import { createCharacter, CHARACTER_Y } from './character.ts';
import type { CharacterPose } from './character.ts';
import { createHumanBatch, syncHumansWithScene } from './human-mesh.ts';
import type { HumanBatch } from './human-mesh.ts';
import { lookFor } from './human-rig.ts';
import { createHint } from './hint.ts';
import { ambientMix, createAmbientAudio, nearestRoadDistance, rectDistance } from './ambient-audio.ts';
import { createBuildingMesh } from './house.ts';
import { createCutaway } from './cutaway.ts';
import type { Cutaway } from './cutaway.ts';
import type { HouseBox, RoofGroup } from '../../sim/home.ts';
import { createLaneView } from './lanes.ts';
import { createColliderView } from './colliders.ts';
import { createTrafficLights, createZebraStripes } from './traffic-lights.ts';
import { CROSSING_WIDTH } from '../../sim/map.ts';
import { createHudRoot, hudButton } from './hud-root.ts';
import { createHud } from './hud.ts';
import { createLifeLog } from './life-log.ts';
import { createDialogueBubble } from './dialogue-bubble.ts';
import { createNeedsPanel } from './needs-panel.ts';
import { createStatsOverlay } from './stats.ts';
import { createCostLogPanel } from './cost-log-panel.ts';
import { createBrainInspector } from './brain-inspector.ts';
import { ACTION_LABELS } from './action-labels.ts';
import { createInspector } from './inspector.ts';
import { createMinimap } from './minimap.ts';
import { createWorldIndex, describePerson } from './world-index.ts';
import type { WorldIndex } from './world-index.ts';
import { nearestScreen, rayFootprintEnter } from './pick.ts';
import type { ScreenCandidate } from './pick.ts';
import { NPC_DEFINITIONS } from '../../sim/npcs.ts';
import { getAppPassword, onAppPassword } from './app-password.ts';
import { createTown } from './town.ts';
import { createChunkStream } from './chunk-stream.ts';
import {
  atlasGeometry,
  atlasCellForColour,
  enableTownShadows,
  setInstanceColour,
  tintedMesh,
} from './palette.ts';
import {
  DEFAULT_QUALITY,
  nextQuality,
  parseQuality,
  QUALITY_PRESETS,
  SHADOW_RANGE,
  SUN_DIST,
} from './quality.ts';
import type { QualityLevel } from './quality.ts';
import type { ActionKind } from '../../sim/actions.ts';
import type { SimState } from '../../sim/state.ts';
import type { WeatherState } from '../../sim/weather.ts';
import { MAX_CARS } from '../../sim/traffic.ts';
import { createWorld } from '../../sim/world.ts';
import { SEASON_LOOK } from '../../sim/calendar.ts';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('#app not found');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.enabled = false;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const skyColor = 0x87b8d8;
scene.background = new THREE.Color(skyColor);
// Fog matches the sky so the ground plane has no visible far edge.
scene.fog = new THREE.Fog(skyColor, 40, 140);

// Wider than the built world (x -84..117, z -62..70) by a big margin, so the
// overview camera at full-map zoom never shows the plane's edge or a void.
// The ground is a one-instance mesh on the town's shared material, tinted per
// instance, so it costs no material of its own (step 12.3). Its UVs tile the
// grass atlas cell, and the season colour is an instance-colour write.
const GROUND_CELL = atlasCellForColour(0x5f8a4a);
// Repeat the grass cell so it tiles across the plane instead of stretching.
const groundGeometry = atlasGeometry(new THREE.PlaneGeometry(1200, 1200), GROUND_CELL, 48);
const ground = tintedMesh(groundGeometry, GROUND_CELL, SEASON_LOOK.spring.ground);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// The whole world (map + buildings) built once from headless sim data, so the
// client draws exactly what the sim reasons about.
const world = createWorld();

// Tiny test map: roads, sidewalks, crossings, plus a graph debug toggle (G).
const map = world.map;
const town = createTown(map);
scene.add(town.group);
(globalThis as { __town?: typeof town }).__town = town;

// Chunk streaming + LOD (step 12.2): buildings, trees, hills and farm fields
// register with this streamer by their 100 m square. Every frame it draws the
// near squares, swaps distant ones for a flat proxy, and unloads the rest, so
// only what the camera can read is drawn. Roads and sidewalks are one instanced
// mesh each and stay always on: they are flat and already cheap.
const chunkStream = createChunkStream();
(globalThis as { __chunks?: typeof chunkStream }).__chunks = chunkStream;

// Roads as plain rectangles for the ambient mix (step 11.5): a road is centred
// (cx, cz) with size (w, h), so the mixer's Rect is that box.
const roadRects = map.roads.map((road) => ({
  minX: road.cx - road.w / 2,
  maxX: road.cx + road.w / 2,
  minZ: road.cz - road.h / 2,
  maxZ: road.cz + road.h / 2,
}));

// The road lane graph (step 5.1), drawn as directional lines with arrows on
// every lane. Toggled with L.
const laneView = createLaneView(world.lanes.graph);
scene.add(laneView.group);
(globalThis as { __lanes?: typeof world.lanes }).__lanes = world.lanes;

// Solid world debug (step F.2): walls, furniture rings and doorways. Toggled C.
const colliderView = createColliderView(world.solids);
scene.add(colliderView.group);
(globalThis as { __colliders?: typeof world.solids }).__colliders = world.solids;

// Traffic lights (step 5.3): one instanced head per lane approach, coloured by
// the same signal function the cars obey.
const trafficLights = createTrafficLights(world.lanes.junctions);
scene.add(trafficLights.group);
(globalThis as { __signals?: typeof trafficLights }).__signals = trafficLights;

// Zebra crossings: white stripes over every crossing edge in the walk graph.
const crossings = map.graph
  .edges()
  .filter((e) => e.type === 'crossing')
  .map((e) => {
    const a = map.graph.getNode(e.from);
    const b = map.graph.getNode(e.to);
    return { ax: a.x, az: a.z, bx: b.x, bz: b.z, width: CROSSING_WIDTH };
  });
scene.add(createZebraStripes(crossings));

// The character's house and workplace, rendered from the same headless box data
// the sim uses to register their furniture as smart objects.
const homeMesh = createBuildingMesh(world.home.boxes, chunkStream);
scene.add(homeMesh.group);
const officeMesh = createBuildingMesh(world.office.boxes, chunkStream);
scene.add(officeMesh.group);
(globalThis as { __home?: { home: typeof world.home; mesh: typeof homeMesh } }).__home =
  { home: world.home, mesh: homeMesh };
(globalThis as { __office?: { office: typeof world.office; mesh: typeof officeMesh } }).__office =
  { office: world.office, mesh: officeMesh };

// The supermarket, rendered from the same box data the sim registers its
// shelves and till from.
const shopMesh = createBuildingMesh(world.shop.boxes, chunkStream);
scene.add(shopMesh.group);
(globalThis as { __shop?: { shop: typeof world.shop; mesh: typeof shopMesh } }).__shop =
  { shop: world.shop, mesh: shopMesh };

// The park, rendered from the same box data the sim registers its benches from.
const parkMesh = createBuildingMesh(world.park.boxes, chunkStream);
scene.add(parkMesh.group);
(globalThis as { __park?: { park: typeof world.park; mesh: typeof parkMesh } }).__park =
  { park: world.park, mesh: parkMesh };

// The Saturday market (step 10.7): stalls in the park, drawn from sim data like
// every other building. They only exist as objects while the square is open.
const marketMesh = createBuildingMesh(world.market.boxes, chunkStream);
scene.add(marketMesh.group);
(globalThis as { __market?: { market: typeof world.market; mesh: typeof marketMesh } }).__market =
  { market: world.market, mesh: marketMesh };
// Festival lights, shown on the festival evening (step 10.7).
const festivalMesh = createFestivalMesh(world.park);
scene.add(festivalMesh.group);
(globalThis as { __festival?: typeof festivalMesh }).__festival = festivalMesh;

// The rest of the town (houses, shops, school, clinic), drawn from the same box
// data as everything else so a new building is one data entry, not new render
// code. One instanced mesh per colour covers the whole district.
const districtMesh = createBuildingMesh(world.district.boxes, chunkStream);
scene.add(districtMesh.group);
(globalThis as {
  __district?: { district: typeof world.district; mesh: typeof districtMesh };
}).__district = { district: world.district, mesh: districtMesh };

// Town services (step 10.4): the clinic, bank, gym, library, cinema, post
// office, police and fire station east of town, plus the café and clinic
// furniture, from sim data like every other building.
const servicesMesh = createBuildingMesh(world.services.boxes, chunkStream);
scene.add(servicesMesh.group);
(globalThis as {
  __services?: { services: typeof world.services; mesh: typeof servicesMesh };
}).__services = { services: world.services, mesh: servicesMesh };

// Night life (step 9.6): lit windows at dusk and street lamps along the roads.
// The windows come from the district's own window boxes, so a new shop lights
// up without new render code. The services are passed too, so they light as well.
const nightMesh = createNightMesh(world.map, [...world.district.buildings, ...world.services.buildings]);
scene.add(nightMesh.group);
(globalThis as { __night?: typeof nightMesh }).__night = nightMesh;

// Farmland (step 10.1): the four farms' shells, the crop fields (one slab each,
// re-coloured by season) and the dirt track, all from sim data. The paddocks'
// livestock ride along in SimState.animals with the wildlife.
const farmMesh = createBuildingMesh(world.farm.boxes, chunkStream);
scene.add(farmMesh.group);
const farmFields = createFarmMesh(
  world.farm.fields,
  world.map,
  (field, season) => cropStage(field.crop, season),
  chunkStream,
);
scene.add(farmFields.group);
(globalThis as {
  __farm?: { farm: typeof world.farm; mesh: typeof farmMesh; fields: typeof farmFields };
}).__farm = { farm: world.farm, mesh: farmMesh, fields: farmFields };

// School grounds (step 10.2): the yard, pitch and shelter east of the shell the
// district already draws, plus the bus on its bell timetable.
const schoolMesh = createBuildingMesh(world.school.boxes, chunkStream);
scene.add(schoolMesh.group);
const schoolBusMesh = createSchoolBusMesh();
scene.add(schoolBusMesh.group);
(globalThis as {
  __school?: { school: typeof world.school; mesh: typeof schoolMesh; bus: typeof schoolBusMesh };
}).__school = { school: world.school, mesh: schoolMesh, bus: schoolBusMesh };

// The airport (step 10.3): the terminal, runway, tower and hangar from sim
// data, plus the aircraft the timetable puts on the runway.
const airportMesh = createBuildingMesh(world.airport.boxes, chunkStream);
scene.add(airportMesh.group);
const planeMesh = createPlaneMesh();
scene.add(planeMesh.group);
(globalThis as {
  __airport?: { airport: typeof world.airport; mesh: typeof airportMesh; planes: typeof planeMesh };
}).__airport = { airport: world.airport, mesh: airportMesh, planes: planeMesh };

// ---- Roofs and cutaway (step 11.2) ----
// Every building's roof is its own data list, so one instanced roof mesh can
// draw the whole skyline and hide just the building the camera or Alex is in.
// The home and office also get their detail loaded on approach, the same
// load-on-demand path step 11.1 introduced for the home.
const roofGroups: RoofGroup[] = [
  { id: world.home.id, footprint: world.home.footprint, boxes: world.home.roofs },
  { id: world.office.id, footprint: world.office.footprint, boxes: world.office.roofs },
  { id: world.shop.id, footprint: world.shop.footprint, boxes: world.shop.roofs },
  ...world.district.buildings.map((b) => ({ id: b.id, footprint: b.footprint, boxes: b.roofs })),
  ...world.services.buildings.map((b) => ({ id: b.id, footprint: b.footprint, boxes: b.roofs })),
  // Farm and airport roofs sit per box, so each is its own hide unit: a farmhouse
  // or the terminal loses its roof only when you are inside that shell.
  ...world.farm.roofs.map((box, i) => ({
    id: `roof_farm_${i}`,
    footprint: { minX: box.x - box.w / 2, maxX: box.x + box.w / 2, minZ: box.z - box.d / 2, maxZ: box.z + box.d / 2 },
    boxes: [box],
  })),
  ...world.airport.roofs.map((box, i) => ({
    id: `roof_airport_${i}`,
    footprint: { minX: box.x - box.w / 2, maxX: box.x + box.w / 2, minZ: box.z - box.d / 2, maxZ: box.z + box.d / 2 },
    boxes: [box],
  })),
];
const cutaway = createCutaway(roofGroups, [
  { id: world.home.id, footprint: world.home.footprint, boxes: world.home.interior },
  { id: world.office.id, footprint: world.office.footprint, boxes: world.office.interior },
]);
scene.add(cutaway.group);
(globalThis as { __cutaway?: Cutaway }).__cutaway = cutaway;
// R forces roofs on/off, for a quick look inside from above (step 11.2).
window.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() !== 'r') return;
  cutaway.setRoofsOn(!cutaway.roofsOn);
});
(globalThis as {
  __setRoofs?: (on: boolean) => void;
}).__setRoofs = (on: boolean) => cutaway.setRoofsOn(on);

// Coworkers sitting in the office (step 11.3): positions from sim data, drawn
// from the shared human batch so the desks are not empty. Shown only while the
// office interior is loaded, so they cost nothing across town.
const officeHumans: HumanBatch = createHumanBatch(world.office.people.length);
officeHumans.mesh.name = 'office-people';
scene.add(officeHumans.mesh);
world.office.people.forEach((person, i) => {
  officeHumans.setLook(i, lookFor(`office_${i}`));
  officeHumans.setInstance(i, person.x, person.z, person.heading, 1);
  // A desk-bound coworker breathes on a slow clock; nothing moves but the VAT
  // phase, which costs nothing.
  officeHumans.setAnim(i, 'sit', ((i * 0.37) % 1) * 0.2);
});
officeHumans.setCount(world.office.people.length);
officeHumans.upload();
(globalThis as { __officePeople?: HumanBatch }).__officePeople = officeHumans;
/** Walls and tall furniture of one building, as indoor camera colliders. */
function collidersFor(
  boxes: readonly HouseBox[],
  interior: readonly HouseBox[],
): IndoorCollider[] {
  // Shell walls block at any thickness; of the interior detail only tall props
  // (a partition, a cupboard) block. A desk or a rug never pulls the camera in.
  const out: IndoorCollider[] = [];
  for (const b of [...boxes, ...interior]) {
    if (b.kind !== 'wall' && b.h < 1.3) continue;
    out.push({
      minX: b.x - b.w / 2,
      maxX: b.x + b.w / 2,
      minZ: b.z - b.d / 2,
      maxZ: b.z + b.d / 2,
    });
  }
  return out;
}
// Colliders for the two buildings with interiors; other shells load no interior,
// so the camera only needs their footprint bounds to stay inside.
const indoorColliders = new Map<string, IndoorCollider[]>([
  [world.home.id, collidersFor(world.home.boxes, world.home.interior)],
  [world.office.id, collidersFor(world.office.boxes, world.office.interior)],
]);
const indoorBuildings = [
  { id: world.home.id, footprint: world.home.footprint },
  { id: world.office.id, footprint: world.office.footprint },
  ...world.district.buildings.map((b) => ({ id: b.id, footprint: b.footprint })),
  ...world.services.buildings.map((b) => ({ id: b.id, footprint: b.footprint })),
];
// Reused by the frame loop, so the indoor test allocates nothing per frame.
const indoorBoundsScratch = {
  minX: 0,
  maxX: 0,
  minZ: 0,
  maxZ: 0,
  ceiling: INDOOR_CEILING,
  colliders: undefined as readonly IndoorCollider[] | undefined,
};

// The hills and woods north-east of town (step 10.5): cones for the slopes, the
// instanced forest, the river and its footbridge, from sim data like the rest.
const outdoorsMesh = createOutdoorsMesh(world.outdoors, chunkStream);
scene.add(outdoorsMesh.group);
const outdoorsSigns = createBuildingMesh(world.outdoors.boxes, chunkStream);
scene.add(outdoorsSigns.group);
(globalThis as {
  __outdoors?: { outdoors: typeof world.outdoors; mesh: typeof outdoorsMesh };
}).__outdoors = { outdoors: world.outdoors, mesh: outdoorsMesh };

// The HemisphereLight is created once and held by reference, so the frame loop
// never searches the scene or allocates to find it.
const hemi = new THREE.HemisphereLight(0xbfd9ee, 0x46603a, 0.9);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff2d0, 2.2);
sun.position.set(30, 50, 20);
// Shadows only near the camera (step 12.4): a small orthographic frustum
// follows Alex, so the map stays cheap no matter where the sun is. The
// preset picks the map size and whether the pass runs at all.
sun.castShadow = true;
sun.shadow.camera.left = -SHADOW_RANGE;
sun.shadow.camera.right = SHADOW_RANGE;
sun.shadow.camera.top = SHADOW_RANGE;
sun.shadow.camera.bottom = -SHADOW_RANGE;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = SUN_DIST * 3;
scene.add(sun);
// The shadow focus: moving this target and the sun together keeps the frustum
// over Alex while the sun angle (set in applyDayNight) still reads.
const sunTarget = new THREE.Object3D();
scene.add(sunTarget);
sun.target = sunTarget;
// Debug handles for the headless check (same pattern as __cam).
(globalThis as { __sun?: THREE.DirectionalLight }).__sun = sun;
(globalThis as { __sunTarget?: THREE.Object3D }).__sunTarget = sunTarget;

const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  0.1,
  // Far enough for the overview camera at full-map zoom (260 m back) to see the
  // far edge of the ground plane without clipping it away.
  1200,
);

const character = createCharacter();
scene.add(character.group);

// Rule-based traffic (step 5.2): instanced cars, positioned from the sim state
// each tick. The fleet holds the last two snapshots and interpolates per frame,
// so cars glide at 60 fps even though the sim ticks at 6 Hz.
const fleet = createCarFleet(MAX_CARS);
scene.add(fleet.group);

// The player's own car (step 5.4), drawn apart from the traffic so it reads as
// the character's vehicle.
const playerCar = createPlayerCar();
scene.add(playerCar.group);
(globalThis as { __playerCar?: typeof playerCar }).__playerCar = playerCar;

// The named people (step 8.2): coloured capsules with a name label on hover.
const npcMeshes = createNpcMeshes();
scene.add(npcMeshes.group);
(globalThis as { __npcs?: typeof npcMeshes }).__npcs = npcMeshes;
// Biscuit the dog (step 8.7): a two-box low-poly animal, smoothed like the NPCs.
const dogMesh = createDogMesh();
scene.add(dogMesh.group);
(globalThis as { __dog?: typeof dogMesh }).__dog = dogMesh;
// Location-level crowd (step 9.1): one instanced mesh for every materialised
// person, drawn only while Alex is near their place.
const crowdMesh = createCrowdMesh();
scene.add(crowdMesh.group);
(globalThis as { __crowd?: typeof crowdMesh }).__crowd = crowdMesh;
// Tier-3 pedestrians (step 9.2): one instanced mesh of people walking the
// streets near Alex.
const pedestrianMesh = createPedestrianMesh();
scene.add(pedestrianMesh.group);
(globalThis as { __pedestrians?: typeof pedestrianMesh }).__pedestrians = pedestrianMesh;
// Tier-4 animals (step 9.4): one instanced mesh per species, four draw calls.
const animalMesh = createAnimalMesh();
scene.add(animalMesh.group);
(globalThis as { __animals?: typeof animalMesh }).__animals = animalMesh;
// Weather (step 9.5): rain or snow falling around the camera, drawn from the
// sim's weather state like everything else.
const weatherMesh = createWeatherMesh();
scene.add(weatherMesh.group);
// Debug handle so the headless check can read the camera; harmless in prod.
(globalThis as { __cam?: THREE.PerspectiveCamera }).__cam = camera;
// Same reason, for rendering a one-off frame from a fixed viewpoint.
(globalThis as { __renderer?: THREE.WebGLRenderer }).__renderer = renderer;
(globalThis as { __scene?: THREE.Scene }).__scene = scene;
// Same reason: lets the headless check read the walking character's transform.
(globalThis as { __character?: THREE.Group }).__character = character.group;

// Everything a click can name, built once from the sim data the town is drawn
// from (step 11.4). A card never invents state: it reads what the index and the
// worker's SimState already hold.
const worldIndex = createWorldIndex(world);
(globalThis as {
  __worldIndex?: WorldIndex;
}).__worldIndex = worldIndex;

const rig = createCameraRig(camera, character.group, renderer.domElement);
// Debug handles for the headless check (same pattern as __cam): read whether
// the camera was told it is indoors, and drive the rig directly.
(globalThis as {
  __indoor?: () => boolean;
  __rig?: typeof rig;
}).__rig = rig;
(globalThis as { __indoor?: () => boolean }).__indoor = () => indoorNow;

// ---- Action pose + label ----
// Visuals are skins over sim data: the sim posts the action kind and target id,
// the client only decides how to draw it. Cheap stand-in poses for Step 3.6.
// The verb table is shared with the click-to-inspect card (step 11.4).
const ACTION_POSES: Partial<Record<ActionKind, CharacterPose>> = {
  sleep: 'lie',
  relax: 'sit',
  eat: 'eat',
  work: 'sit',
  talk_to: 'talk',
  drive_to: 'drive',
};
// Target ids read "bed_home", "fridge_home": the first token names the thing.
function targetName(targetId: string | undefined): string {
  return targetId ? (targetId.split('_')[0] ?? '') : '';
}

let labelFor = '';
let poseNow: CharacterPose = 'stand';

function applyAction(state: SimState): void {
  const action = state.action;
  const name = targetName(action?.targetId);
  const verb = action ? ACTION_LABELS[action.kind] : '';
  // "Alex · walking to bed", "Alex · eating" — the pill names who and what.
  const text =
    action && name && action.kind === 'go_to'
      ? `Alex · ${verb} to ${name}`
      : action
        ? `Alex · ${verb}`
        : '';
  poseNow = (action && ACTION_POSES[action.kind]) || 'stand';
  // The label repaints only when the text changes.
  if (text !== labelFor) {
    labelFor = text;
    character.setActionLabel(text);
  }
}
// ---------------------------

// ---- Click to inspect / click to move (steps 2.5, 11.4) ----
// A click (pointer down + up with little movement, so camera drags do not move
// the character) first asks what the cursor is on: a named person, Alex, a car,
// the dog, an animal, or a building block. Anything else raycasts the ground
// plane, snaps to the nearest graph node and asks the worker to walk there.
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitPoint = new THREE.Vector3();
const projected = new THREE.Vector3();
// How close, in screen heights, the cursor must be to a body to pick it.
const BODY_PICK_RADIUS = 0.05;
// Reused so a click allocates nothing.
const candidates: ScreenCandidate[] = [];

let downX = 0;
let downY = 0;

renderer.domElement.addEventListener('pointerdown', (event) => {
  downX = event.clientX;
  downY = event.clientY;
});

/** Project a world point to canvas pixels; false when behind the camera. */
function toScreen(x: number, y: number, z: number): ScreenCandidate | null {
  const depth = Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z);
  projected.set(x, y, z).project(camera);
  // A point behind the camera projects to an outside NDC, so both axes must be
  // inside the frustum, not just z.
  if (projected.z < -1 || projected.z > 1) return null;
  if (projected.x < -1 || projected.x > 1 || projected.y < -1 || projected.y > 1) return null;
  return {
    id: '',
    px: ((projected.x + 1) / 2) * window.innerWidth,
    py: ((1 - projected.y) / 2) * window.innerHeight,
    depth,
  };
}

/**
 * Nearest building block the click ray enters before it meets the ground. `t`
 * is metres along the ray, the same unit as `groundDistance`, so a wall in
 * front of the pavement wins and one behind it does not.
 */
function buildingAtRay(groundDistance: number, insideId: string | null): string | null {
  const origin = raycaster.ray.origin;
  const dir = raycaster.ray.direction;
  let bestId: string | null = null;
  let bestDistance = Infinity;
  for (const building of worldIndex.buildings) {
    // The building Alex is standing in is drawn cutaway; a click on its floor is
    // meant for the floor, so it never intercepts.
    if (building.id === insideId) continue;
    const t = rayFootprintEnter(
      origin.x,
      origin.y,
      origin.z,
      dir.x,
      dir.y,
      dir.z,
      building.rect,
      building.height,
    );
    if (t === null || t >= groundDistance || t >= bestDistance) continue;
    bestDistance = t;
    bestId = building.id;
  }
  return bestId;
}

function inspectClick(clientX: number, clientY: number): boolean {
  const state = currState;
  if (!state) return false;
  const radius = window.innerHeight * BODY_PICK_RADIUS;
  candidates.length = 0;

  // Alex first: he is the one body that never hides in the crowd.
  const alex = toScreen(state.character.x, CHARACTER_Y * 0.55, state.character.z);
  if (alex) {
    alex.id = 'alex';
    candidates.push(alex);
  }
  for (const npc of state.npcs ?? []) {
    // A body the distance LOD dropped is not on screen, so it cannot be clicked
    // through a building it happens to stand behind (step 12.2).
    if (!npcMeshes.isDrawn(npc.id)) continue;
    const p = toScreen(npc.x, CHARACTER_Y * 0.55, npc.z);
    if (p) {
      p.id = `npc:${npc.id}`;
      candidates.push(p);
    }
  }
  for (const car of state.cars ?? []) {
    const p = toScreen(car.x, 0.8, car.z);
    if (p) {
      p.id = `car:${car.id}`;
      candidates.push(p);
    }
  }
  if (state.playerCar) {
    const p = toScreen(state.playerCar.x, 0.9, state.playerCar.z);
    if (p) {
      p.id = 'playerCar';
      candidates.push(p);
    }
  }
  for (const animal of state.animals ?? []) {
    const p = toScreen(animal.x, animal.y + 0.4, animal.z);
    if (p) {
      p.id = `animal:${animal.id}`;
      candidates.push(p);
    }
  }
  if (state.dog) {
    const p = toScreen(state.dog.x, 0.5, state.dog.z);
    if (p) {
      p.id = 'dog';
      candidates.push(p);
    }
  }

  const hit = nearestScreen(candidates, clientX, clientY, radius);
  if (hit) {
    showInspect(hit.id);
    return true;
  }

  // No body under the cursor: a wall or roof might be. Compare the building
  // against the ground hit, so clicking the pavement in front of a shop still
  // walks there instead of opening the shop's card.
  ndc.x = (clientX / window.innerWidth) * 2 - 1;
  ndc.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  if (!raycaster.ray.intersectPlane(groundPlane, hitPoint)) return false;
  const groundDistance = raycaster.ray.origin.distanceTo(hitPoint);
  const inside = worldIndex.buildingAt(state.character.x, state.character.z);
  const buildingId = buildingAtRay(groundDistance, inside?.id ?? null);
  if (buildingId) {
    showInspect(`building:${buildingId}`);
    return true;
  }
  return false;
}

/** Map a "kind:id" string from the pick list to the inspector's target. */
function showInspect(id: string): void {
  const [kind, ...rest] = id.split(':');
  const value = rest.join(':');
  switch (kind) {
    case 'alex':
      inspector.show({ kind: 'alex' });
      break;
    case 'npc':
      inspector.show({ kind: 'npc', id: value });
      break;
    case 'car':
      inspector.show({ kind: 'car', id: Number(value) });
      break;
    case 'playerCar':
      inspector.show({ kind: 'playerCar' });
      break;
    case 'animal':
      inspector.show({ kind: 'animal', id: Number(value) });
      break;
    case 'dog':
      inspector.show({ kind: 'dog' });
      break;
    case 'building':
      inspector.show({ kind: 'building', id: value });
      break;
  }
  if (currState) inspector.update(currState);
}

renderer.domElement.addEventListener('pointerup', (event) => {
  if (Math.hypot(event.clientX - downX, event.clientY - downY) > 5) return;
  if (inspectClick(event.clientX, event.clientY)) return;
  ndc.x = (event.clientX / window.innerWidth) * 2 - 1;
  ndc.y = -(event.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(ndc, camera);
  if (!raycaster.ray.intersectPlane(groundPlane, hitPoint)) return;
  const node = map.graph.nearest(hitPoint.x, hitPoint.z);
  if (!node) return;
  (globalThis as { __lastClick?: unknown }).__lastClick = {
    hit: { x: hitPoint.x, z: hitPoint.z },
    node: node.id,
  };
  worker.postMessage({ walkTo: node.id });
});
// ----------------------

// ---- Day/night cycle ----
// Drives sky colour, fog colour, sun angle/intensity, and hemisphere light from
// game time. Colours are keyed to time-of-day and linearly interpolated, so the
// sky cycles through night → dawn → day → dusk → night every game day.

const DAY_SECONDS = 24 * 60 * 60;

// Key colours at specific times of day (fraction of day 0-1).
const SKY_KEYS: [number, number][] = [
  [0, 0x0b0a2a], // midnight
  [0.25, 0xffa070], // dawn (~6am)
  [0.375, 0x87b8d8], // morning (~9am)
  [0.625, 0x87b8d8], // late afternoon (~3pm)
  [0.75, 0xff8c40], // dusk (~6pm)
  [1, 0x0b0a2a], // midnight
];

function lerpColour(a: number, b: number, t: number): number {
  const ra = (a >> 16) & 0xff;
  const ga = (a >> 8) & 0xff;
  const ba = a & 0xff;
  const rb = (b >> 16) & 0xff;
  const gb = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ra + (rb - ra) * t);
  const g = Math.round(ga + (gb - ga) * t);
  const blue = Math.round(ba + (bb - ba) * t);
  return (r << 16) | (g << 8) | blue;
}

function colourForFraction(fraction: number): number {
  for (let i = 0; i < SKY_KEYS.length - 1; i += 1) {
    const [loTime, loColour] = SKY_KEYS[i]!;
    const [hiTime, hiColour] = SKY_KEYS[i + 1]!;
    if (fraction >= loTime && fraction <= hiTime) {
      const t = (fraction - loTime) / (hiTime - loTime);
      return lerpColour(loColour, hiColour, t);
    }
  }
  // fraction always falls within [0, 1] above; this is only a type guard.
  return lerpColour(0x0b0a2a, 0x0b0a2a, fraction);
}

// What each weather does to the look (step 9.5): a greyed sky, tighter fog and
// a dimmer sun. `tint` is how far toward `sky` the time-of-day colour moves.
const WEATHER_MOOD: Record<
  WeatherState['kind'],
  { sky: number; tint: number; near: number; far: number; sun: number }
> = {
  clear: { sky: 0x87b8d8, tint: 0, near: 40, far: 140, sun: 1 },
  rain: { sky: 0x5a6470, tint: 0.7, near: 22, far: 85, sun: 0.45 },
  fog: { sky: 0x9aa3a8, tint: 0.85, near: 8, far: 45, sun: 0.3 },
  snow: { sky: 0xc6ced6, tint: 0.7, near: 20, far: 75, sun: 0.55 },
};

// Fog planes set by the last applyDayNight; applyViewFog stretches them with
// the camera altitude and puts them back when the camera comes down.
let fogBaseNear = 40;
let fogBaseFar = 140;

function applyViewFog(): void {
  if (!(scene.fog instanceof THREE.Fog)) return;
  // Fog opens out with altitude: at street level it is exactly the weather's
  // fog, and in the overview camera it starts beyond the ground under the
  // camera and ends past the map's far edge, so the town reads instead of
  // greying over. Weather still sets the starting point, so a foggy day stays
  // hazy from above.
  const altitude = camera.position.y;
  scene.fog.near = (fogBaseNear + altitude * 0.75) * qualityPreset().fogScale;
  scene.fog.far = (fogBaseFar + altitude * 2) * qualityPreset().fogScale;
}

function applyDayNight(secondsOfDay: number, weather?: WeatherState): void {
  const fraction = secondsOfDay / DAY_SECONDS;
  const sky = colourForFraction(fraction);
  // Weather tints the sky toward its own grey and closes in the fog (step 9.5).
  const mood = WEATHER_MOOD[weather?.kind ?? 'clear'];
  const strength = weather ? weather.intensity * mood.tint : 0;
  const tinted = strength > 0 ? lerpColour(sky, mood.sky, strength) : sky;
  (scene.background as THREE.Color).setHex(tinted);
  scene.fog?.color.setHex(tinted);
  if (scene.fog instanceof THREE.Fog) {
    // Weather sets the base fog. The overview camera raises the far plane with
    // its altitude (see applyViewFog), so the whole map is visible from above.
    // The preset scales it so Low hides the draw edge a little earlier.
    const fogScale = qualityPreset().fogScale;
    scene.fog.near = mood.near * fogScale;
    scene.fog.far = mood.far * fogScale;
    fogBaseNear = mood.near * fogScale;
    fogBaseFar = mood.far * fogScale;
  }

  // Sun elevation: 0 at 6am/6pm, +1 at noon, -1 at midnight.
  const elevation = Math.sin(((secondsOfDay / 3600 - 6) / 12) * Math.PI);
  const yaw = elevation > 0 ? 0.5 * Math.PI : 1.5 * Math.PI;
  const dist = SUN_DIST;
  // The sun orbits its shadow focus, not the world origin, so the near shadow
  // frustum always sits over Alex wherever he walks (step 12.4).
  sun.position.set(
    sunTarget.position.x + Math.cos(elevation) * Math.sin(yaw) * dist,
    sunTarget.position.y + Math.sin(elevation) * dist,
    sunTarget.position.z + Math.cos(elevation) * Math.cos(yaw) * dist,
  );
  sun.lookAt(sunTarget.position);

  // Brighter in day, dim at night. Never fully off so things stay readable.
  // Cloud cuts the sun: the heavier the weather, the flatter the light.
  const cloud = 1 - (1 - mood.sun) * (weather?.intensity ?? 0);
  const intensity = Math.max(0.25, elevation) * cloud;
  sun.intensity = 2.2 * intensity;
  hemi.intensity = 0.9 * (0.4 + 0.6 * intensity);
}
// -----------------------------------------

// ---- Sim worker + render interpolation ----
// The sim runs in a Web Worker at 6 ticks/s. The client renders at 60 fps by
// interpolating between the last two SimStates the worker posted.
const TICK_INTERVAL_MS = 1000 / 6;
// `type: 'module'` so Vite serves the worker with its imports in dev; without
// it the worker is a classic script and dies on its own `import` statements.
const worker = new Worker(new URL('./worker.ts', import.meta.url), {
  type: 'module',
});
// Debug handle, same pattern as __cam: lets the headless check drive the sim.
(globalThis as { __worker?: Worker }).__worker = worker;
// A step check can also aim a walk at a point, without faking a pointer event.
(globalThis as { __graphNearest?: (x: number, z: number) => unknown }).__graphNearest = (
  x: number,
  z: number,
) => map.graph.nearest(x, z);
// Same reason: a step check can empty the pantry and read it back.
(globalThis as { __setFoodStock?: (meals: number) => void }).__setFoodStock = (
  meals: number,
) => worker.postMessage({ foodStock: meals });
(globalThis as { __foodStock?: () => number | undefined }).__foodStock = () =>
  currState?.foodStock;
const hudRoot = createHudRoot();
const hud = createHud(worker, hudRoot['top-right']);
const needsPanel = createNeedsPanel(hudRoot['top-left']);
const lifeLog = createLifeLog(hudRoot['bottom-right']);
// Conversation bubble (step 8.5) sits above the life log, bottom-right.
const dialogueBubble = createDialogueBubble(hudRoot['bottom-right']);
const stats = createStatsOverlay(renderer, hudRoot['top-left']);
const brainInspector = createBrainInspector(stats.debug);
createHint(hudRoot['bottom-left']);

// Ambient sound (step 11.5): synthesised beds, started on the first click or key
// so the browser's autoplay rule is satisfied. The mute preference persists.
const ambient = createAmbientAudio();
const ambientMixOut = ambientMix({ birdDistance: 0, roadDistance: 0, hour: 12, muted: false });
(function restoreMute() {
  try {
    if (localStorage.getItem('lifesim.muted') === '1') ambient.setMuted(true);
  } catch {
    // Private mode: sound stays on for the session.
  }
})();
const muteButton = hudButton(ambient.muted ? '🔇' : '🔊');
muteButton.title = 'Mute ambient sound (N)';
hudRoot['top-right'].appendChild(muteButton);
function toggleMute(): void {
  ambient.setMuted(!ambient.muted);
  muteButton.textContent = ambient.muted ? '🔇' : '🔊';
  try {
    localStorage.setItem('lifesim.muted', ambient.muted ? '1' : '0');
  } catch {
    // Private mode: the preference just does not survive a reload.
  }
}
muteButton.addEventListener('click', toggleMute);
window.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() !== 'n') return;
  toggleMute();
});
window.addEventListener('pointerdown', () => ambient.start(), { once: true });
window.addEventListener('keydown', () => ambient.start(), { once: true });
(globalThis as { __ambient?: typeof ambient }).__ambient = ambient;
// The reused mix object, so a headless check can read the live gains.
(globalThis as { __ambientMix?: typeof ambientMixOut }).__ambientMix = ambientMixOut;

// ---- Quality presets (step 12.4) ----
// Low / Medium / High change the three settings that actually cost frame time:
// render resolution, the shadow pass and the fog draw distance. The choice is
// stored and restored; Low is the default because it must hold 60 fps on a
// mid-range laptop. Shadows are a small frustum that follows Alex, so the pass
// never scales with the size of the map.
let quality: QualityLevel = DEFAULT_QUALITY;
function qualityPreset() {
  return QUALITY_PRESETS[quality];
}

// Every lit town mesh casts and receives within that small frustum. The human
// batch uses the VAT shader and is skipped: its depth pass would lose the
// animation, so a static silhouette shadow would look wrong.
enableTownShadows(scene);

const qualityButton = hudButton(`GFX ${quality}`);
qualityButton.title = 'Graphics quality: Low / Medium / High (P)';
hudRoot['top-right'].appendChild(qualityButton);

function applyQuality(level: QualityLevel): void {
  quality = level;
  const preset = QUALITY_PRESETS[level];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, preset.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  sun.castShadow = preset.shadows;
  if (preset.shadows && sun.shadow.mapSize.x !== preset.shadowMapSize) {
    sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    // A resized map must be reallocated, or the old resolution stays in use.
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  if (renderer.shadowMap.enabled !== preset.shadows) {
    renderer.shadowMap.enabled = preset.shadows;
    // Shadow sampling is compiled into the material, so a toggle needs a
    // recompile. This runs only on a preset change, never per frame.
    scene.traverse((object) => {
      const material = (object as THREE.Mesh).material;
      if (material && !Array.isArray(material)) material.needsUpdate = true;
    });
  }
  qualityButton.textContent = `GFX ${level}`;
  applyViewFog();
  try {
    localStorage.setItem('lifesim.quality', level);
  } catch {
    // Private mode: the choice just does not survive a reload.
  }
}

function cycleQuality(): void {
  applyQuality(nextQuality(quality));
}
qualityButton.addEventListener('click', cycleQuality);
window.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() !== 'p') return;
  cycleQuality();
});
try {
  // Restore only after the scene exists: applyQuality touches the sun and fog.
  applyQuality(parseQuality(localStorage.getItem('lifesim.quality')));
} catch {
  applyQuality(DEFAULT_QUALITY);
}
(globalThis as {
  __quality?: () => QualityLevel;
  __qualityPreset?: () => (typeof QUALITY_PRESETS)[QualityLevel];
  __setQuality?: (level: QualityLevel) => void;
  __cycleQuality?: () => void;
}).__quality = () => quality;
(globalThis as {
  __qualityPreset?: () => (typeof QUALITY_PRESETS)[QualityLevel];
}).__qualityPreset = () => QUALITY_PRESETS[quality];
(globalThis as {
  __setQuality?: (level: QualityLevel) => void;
}).__setQuality = (level) => applyQuality(level);
(globalThis as { __cycleQuality?: () => void }).__cycleQuality = cycleQuality;

// Click-to-inspect card (step 11.4): a named person, a car, an animal, Alex or a
// building. It reads the same SimState the rest of the HUD reads, so an open
// card tracks what the clicked thing is doing.
const npcById = new Map(NPC_DEFINITIONS.map((npc) => [npc.id, npc]));
const inspector = createInspector(
  hudRoot['top-left'],
  worldIndex,
  (id) => {
    const npc = npcById.get(id);
    return npc ? { name: npc.name, job: describePerson(npc) } : undefined;
  },
);
(globalThis as { __inspector?: typeof inspector }).__inspector = inspector;

// Minimap (step 11.4): roads, buildings and doors once, then Alex and the named
// people as moving dots. A click on the map walks Alex to the nearest node.
const minimap = createMinimap(
  hudRoot['top-right'],
  world,
  worldIndex,
  (x, z) => {
    const node = map.graph.nearest(x, z);
    if (!node) return;
    worker.postMessage({ walkTo: node.id });
  },
);
(globalThis as { __minimap?: typeof minimap }).__minimap = minimap;

// Camera-mode button: one toggle, map overview on / back to Alex off.
const cameraButton = hudButton('Map');
cameraButton.title = 'Overview camera (M)';
cameraButton.addEventListener('click', () =>
  rig.setMode(rig.mode === 'overview' ? 'follow' : 'overview'),
);
hudRoot['top-right'].appendChild(cameraButton);

// Cost log (step 6.3) lives inside the debug panel; it reads /api/cost-log once
// the app password is entered via the top-right lock button.
const costLogPanel = createCostLogPanel(stats.debug);
(globalThis as { __costLog?: typeof costLogPanel }).__costLog = costLogPanel;

// The sim worker holds the mind (step 6.6). When the app password is entered
// (once per session), hand it over so the planner can call the proxy. The
// password is never stored; it only lives in memory in this tab.
onAppPassword((password) => worker.postMessage({ password }));
(globalThis as { __appPassword?: string }).__appPassword = getAppPassword();

let prevState: SimState | null = null;
let currState: SimState | null = null;
let stateReceivedAt = -1;

function applyState(state: SimState): void {
  prevState = currState ?? state;
  currState = state;
  stateReceivedAt = performance.now();
  // Debug handle (same pattern as __cam) so a headless check can read the sim.
  (globalThis as { __state?: SimState }).__state = state;
}

worker.addEventListener('message', (event: MessageEvent<SimState>) => {
  applyState(event.data);
  applyAction(event.data);
  hud.update(event.data);
  needsPanel.update(event.data);
  lifeLog.update(event.data);
  dialogueBubble.update(event.data);
  brainInspector.update(event.data);
  inspector.update(event.data);
  minimap.update(event.data);
  if (event.data.npcs) npcMeshes.update(event.data.npcs, camera.position.x, camera.position.z);
  if (event.data.dog) dogMesh.update(event.data.dog);
  crowdMesh.update(event.data.crowd?.people ?? []);
  pedestrianMesh.update(event.data.pedestrians ?? []);
  animalMesh.update(event.data.animals ?? []);
  if (event.data.school) schoolBusMesh.update(event.data.school.bus);
  planeMesh.update(event.data.planes ?? []);
});

// ---- NPC hover labels (step 8.2) ----
// A pointer move projects each NPC's upper body to the screen; the nearest one
// under the cursor shows its name. The bodies are drawn by a VAT shader with no
// instance matrix, so a screen-space test replaces the old capsule raycast.
const npcHover = { id: null as string | null };
renderer.domElement.addEventListener('pointermove', (event) => {
  ndc.x = (event.clientX / window.innerWidth) * 2 - 1;
  ndc.y = -(event.clientY / window.innerHeight) * 2 + 1;
  const id = npcMeshes.pickAt(ndc.x, ndc.y, camera);
  if (id === npcHover.id) return;
  npcHover.id = id;
  npcMeshes.setHovered(id);
});
// --------------------------------------

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Shortest-arc interpolation for the heading, so crossing the -PI/PI seam does
// not spin the character the long way round.
function lerpAngle(a: number, b: number, t: number): number {
  let d = ((b - a + Math.PI) % (2 * Math.PI)) - Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

// Reused every frame so the render loop allocates nothing.
const renderPos = { x: 0, y: 0, z: 0, heading: 0 };
// Previous rendered position, to measure how far the body travelled this frame.
let lastX = 0;
let lastZ = 0;
let hasLast = false;

// Car interpolation scratch, one entry per car, allocated once.
const renderCars = Array.from({ length: MAX_CARS }, () => ({
  id: 0,
  x: 0,
  z: 0,
  heading: 0,
  speed: 0,
  from: '',
  to: '',
  t: 0,
}));
const carCount = { value: 0 };

/**
 * Cars interpolated between the last two states. Cars are created in a fixed
 * order, so index i is the same car in both states. A car that wraps more than
 * a few metres in one tick (a long headless step) is drawn at its newer spot
 * rather than sliding across the map.
 */
function interpolatedCars(): { cars: typeof renderCars; count: number } {
  const curr = currState?.cars;
  if (!curr) return { cars: renderCars, count: 0 };
  const prev = prevState?.cars;
  const now = performance.now();
  const alpha = Math.min(Math.max((now - stateReceivedAt) / TICK_INTERVAL_MS, 0), 1);
  const count = Math.min(curr.length, renderCars.length);
  for (let i = 0; i < count; i += 1) {
    const to = curr[i]!;
    const from = prev && prev[i] ? prev[i]! : to;
    const out = renderCars[i]!;
    out.id = to.id;
    if (Math.hypot(to.x - from.x, to.z - from.z) > 25) {
      out.x = to.x;
      out.z = to.z;
      out.heading = to.heading;
    } else {
      out.x = lerp(from.x, to.x, alpha);
      out.z = lerp(from.z, to.z, alpha);
      out.heading = lerpAngle(from.heading, to.heading, alpha);
    }
    out.speed = to.speed;
    out.from = to.from;
    out.to = to.to;
    out.t = to.t;
  }
  carCount.value = count;
  return { cars: renderCars, count };
}

function interpolatedPosition(): { x: number; y: number; z: number; heading: number } {  if (!prevState || !currState) return renderPos;
  const now = performance.now();
  const alpha = Math.min(Math.max((now - stateReceivedAt) / TICK_INTERVAL_MS, 0), 1);
  renderPos.x = lerp(prevState.character.x, currState.character.x, alpha);
  renderPos.y = lerp(prevState.character.y, currState.character.y, alpha);
  renderPos.z = lerp(prevState.character.z, currState.character.z, alpha);
  renderPos.heading = lerpAngle(
    prevState.character.heading,
    currState.character.heading,
    alpha,
  );
  return renderPos;
}

// The player's car glides on the same interpolation as the body, so a 6 Hz sim
// still reads as smooth motion. One scratch object, reused every frame.
const renderCar = { x: 0, z: 0, heading: 0, speed: 0, phase: 'parked', bay: null } as {
  x: number;
  z: number;
  heading: number;
  speed: number;
  phase: 'parked' | 'driving';
  bay: string | null;
  id: string;
  bayLabel: string | null;
  fuel: number;
};

function interpolatedPlayerCar(): typeof renderCar | undefined {
  const to = currState?.playerCar;
  if (!to) return undefined;
  const from = prevState?.playerCar ?? to;
  const now = performance.now();
  const alpha = Math.min(Math.max((now - stateReceivedAt) / TICK_INTERVAL_MS, 0), 1);
  if (Math.hypot(to.x - from.x, to.z - from.z) > 25) {
    renderCar.x = to.x;
    renderCar.z = to.z;
    renderCar.heading = to.heading;
  } else {
    renderCar.x = lerp(from.x, to.x, alpha);
    renderCar.z = lerp(from.z, to.z, alpha);
    renderCar.heading = lerpAngle(from.heading, to.heading, alpha);
  }
  renderCar.speed = to.speed;
  renderCar.phase = to.phase;
  renderCar.bay = to.bay;
  renderCar.id = to.id;
  renderCar.bayLabel = to.bayLabel;
  renderCar.fuel = to.fuel;
  return renderCar;
}
// -------------------------------------------

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let gameHoursLogged = -1;
/** Season the crop fields were last coloured for. */
let fieldSeason: SimState['season'] | null = null;

let lastMs = -1;
let indoorNow = false;

renderer.setAnimationLoop((nowMs) => {
  // Clamp dt so a backgrounded tab cannot teleport the camera on return.
  const dt = lastMs < 0 ? 0 : Math.min((nowMs - lastMs) / 1000, 0.1);
  lastMs = nowMs;

  const pos = interpolatedPosition();
  // The group carries world position + heading; the body child inside
  // `character` handles bob/lean, so idle and walking read differently.
  character.group.position.set(pos.x, 0, pos.z);
  character.group.rotation.y = pos.heading;

  // Distance travelled this frame drives the walk bob phase.
  const moved = hasLast ? Math.hypot(pos.x - lastX, pos.z - lastZ) : 0;
  lastX = pos.x;
  lastZ = pos.z;
  hasLast = true;
  character.update(dt, currState?.character.moving ?? false, moved, poseNow);

  if (currState) {
    const daySeconds = currState.totalSeconds % DAY_SECONDS;
    applyDayNight(daySeconds, currState.weather);
    // The cost panel's "calls per game-hour" needs elapsed game hours.
    const gameHours = Math.floor(currState.totalSeconds / 3600);
    if (gameHours !== gameHoursLogged) {
      gameHoursLogged = gameHours;
      costLogPanel.setGameHours(Math.max(1, gameHours));
    }
    // Lights switch on the sim clock, not the render frame, so they agree with
    // what the traffic sim was obeying.
    trafficLights.update({
      hour: Math.floor(daySeconds / 3600),
      minute: Math.floor((daySeconds % 3600) / 60),
      second: Math.floor(daySeconds % 60),
    });
    // Windows light at dusk and shops go dark when they close (step 9.6).
    nightMesh.update(Math.floor(daySeconds / 3600), Math.floor((daySeconds % 3600) / 60));
    // Crop fields and the ground/forest follow the season (steps 10.1, 10.7):
    // recolour only on change, never per frame.
    if (currState.season !== fieldSeason) {
      fieldSeason = currState.season;
      farmFields.setSeason(currState.season);
      outdoorsMesh.setSeason(currState.season);
      setInstanceColour(ground, 0, SEASON_LOOK[currState.season].ground);
    }
    // Festival lights only on their evening (step 10.7). Day-of-year is the
    // same derivation the HUD uses, so the two never disagree.
    const dayOfYear = (Math.floor(currState.totalSeconds / 86400) % 365) + 1;
    festivalMesh.update(dayOfYear, currState.hour);
  }

  // Cars: interpolated from the sim snapshots, drawn as instanced boxes.
  const cars = interpolatedCars();
  fleet.update(cars.cars, cars.count);
  const carState = interpolatedPlayerCar();
  playerCar.update(carState);
  // F.5 rule 6: while Alex is in the car, the follow camera tracks the car and
  // returns to the walking settings when he gets out.
  const driving = carState?.phase === 'driving' && carState.speed > 0.1;
  rig.setFollowTarget(driving ? playerCar.group : character.group);
  rig.setDriving(driving);
  npcMeshes.smooth(dt);
  dogMesh.smooth(dt);
  pedestrianMesh.smooth(dt);
  animalMesh.smooth(dt);
  schoolBusMesh.smooth(dt);
  planeMesh.smooth(dt);
  weatherMesh.update(dt, camera, currState?.weather);
  // Ambient beds follow where Alex stands: birds by the park, hum by the roads,
  // rain while it rains. One distance per source per frame, no allocation.
  if (currState) {
    ambient.update(
      ambientMix(
        {
          birdDistance: rectDistance(pos.x, pos.z, world.park.footprint),
          roadDistance: nearestRoadDistance(pos.x, pos.z, roadRects),
          hour: currState.hour,
          weather: currState.weather,
          muted: ambient.muted,
        },
        ambientMixOut,
      ),
      dt,
    );
  }

  rig.update(dt);
  // The shadow frustum follows Alex, so only the ground under him is shaded
  // (step 12.4). Written before applyDayNight next frame aims the sun at it.
  sunTarget.position.set(pos.x, 0, pos.z);
  // Name pills are planes, so they turn to the camera each frame (step 12.3).
  npcMeshes.faceCamera(camera);
  applyViewFog();  // Chunk streaming + LOD (step 12.2): one distance test per 100 m square picks
  // near detail, far proxy or nothing, so draw calls fall wherever the camera
  // stands. Called before the render so this frame draws the new sets.
  chunkStream.update(camera.position.x, camera.position.z, camera.position.y);
  // Roofs, interiors and the indoor camera (step 11.2): one point test on the
  // character and camera decides which roof hides and which room is loaded.
  cutaway.update(pos.x, pos.z, camera.position, dt);
  // Plain loop, reused bounds object: the indoor test allocates nothing.
  let inside: (typeof indoorBuildings)[number] | undefined;
  for (let i = 0; i < indoorBuildings.length; i += 1) {
    const f = indoorBuildings[i]!;
    if (
      pos.x > f.footprint.minX &&
      pos.x < f.footprint.maxX &&
      pos.z > f.footprint.minZ &&
      pos.z < f.footprint.maxZ
    ) {
      inside = f;
      break;
    }
  }
  if (inside) {
    indoorBoundsScratch.minX = inside.footprint.minX;
    indoorBoundsScratch.maxX = inside.footprint.maxX;
    indoorBoundsScratch.minZ = inside.footprint.minZ;
    indoorBoundsScratch.maxZ = inside.footprint.maxZ;
    indoorBoundsScratch.colliders = indoorColliders.get(inside.id);
  }  rig.setIndoor(inside !== undefined, inside ? indoorBoundsScratch : null);
  indoorNow = inside !== undefined;
  // Fade the action label when the camera is far (one cheap distance check).
  character.setLabelDistance(camera.position.distanceTo(character.group.position));
  stats.setMode(rig.mode);
  // Keep the humans lit and fogged like the rest of the scene (step 11.3).
  syncHumansWithScene(scene, sun, hemi);
  renderer.render(scene, camera);
  stats.update(nowMs);
});
