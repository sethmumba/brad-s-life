import * as THREE from 'three';
import { createCameraRig } from './camera.ts';
import { createCharacter } from './character.ts';
import { createHint } from './hint.ts';
import { createStatsOverlay } from './stats.ts';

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

  rig.update(dt);
  stats.setMode(rig.mode);
  renderer.render(scene, camera);
  stats.update(nowMs);
});
