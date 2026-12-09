import * as THREE from 'three';
import { createCameraRig } from './camera.ts';
import { createCharacter } from './character.ts';
import { createHint } from './hint.ts';
import { createStatsOverlay } from './stats.ts';
import type { SimState } from '../../sim/state.ts';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('#app not found');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const skyColor = 0x87b8d8;
scene.background = new THREE.Color(skyColor);
// Fog matches the sky so the ground plane has no visible far edge.
scene.fog = new THREE.Fog(skyColor, 40, 140);

const groundGeometry = new THREE.PlaneGeometry(400, 400);
const groundMaterial = new THREE.MeshLambertMaterial({ color: 0x5f8a4a });
const ground = new THREE.Mesh(groundGeometry, groundMaterial);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// Hemisphere light gives the sky/ground bounce; the sun adds direction.
scene.add(new THREE.HemisphereLight(0xbfd9ee, 0x46603a, 0.9));
const sun = new THREE.DirectionalLight(0xfff2d0, 2.2);
sun.position.set(30, 50, 20);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  0.1,
  200,
);

const character = createCharacter();
scene.add(character);
// Debug handle so the headless check can read the camera; harmless in prod.
(globalThis as { __cam?: THREE.PerspectiveCamera }).__cam = camera;

const rig = createCameraRig(camera, character, renderer.domElement);

// ---- Sim worker + render interpolation ----
// The sim runs in a Web Worker at 6 ticks/s. The client renders at 60 fps by
// interpolating between the last two SimStates the worker posted.
const TICK_INTERVAL_MS = 1000 / 6;
const worker = new Worker(new URL('./worker.ts', import.meta.url));

let prevState: SimState | null = null;
let currState: SimState | null = null;
let stateReceivedAt = -1;

function applyState(state: SimState): void {
  prevState = currState ?? state;
  currState = state;
  stateReceivedAt = performance.now();
}

worker.addEventListener('message', (event: MessageEvent<SimState>) => {
  applyState(event.data);
});

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function interpolatedPosition(): { x: number; y: number; z: number } {
  if (!prevState || !currState) return { x: 0, y: 0, z: 0 };
  const now = performance.now();
  const alpha = Math.min(Math.max((now - stateReceivedAt) / TICK_INTERVAL_MS, 0), 1);
  return {
    x: lerp(prevState.character.x, currState.character.x, alpha),
    y: lerp(prevState.character.y, currState.character.y, alpha),
    z: lerp(prevState.character.z, currState.character.z, alpha),
  };
}
// -------------------------------------------

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const stats = createStatsOverlay(renderer);
createHint();

let lastMs = -1;

renderer.setAnimationLoop((nowMs) => {
  // Clamp dt so a backgrounded tab cannot teleport the camera on return.
  const dt = lastMs < 0 ? 0 : Math.min((nowMs - lastMs) / 1000, 0.1);
  lastMs = nowMs;

  const pos = interpolatedPosition();
  character.position.set(pos.x, pos.y, pos.z);

  rig.update(dt);
  stats.setMode(rig.mode);
  renderer.render(scene, camera);
  stats.update(nowMs);
});
