// Three camera modes, all in /client. Only the requested controls; no extra
// game mechanics. The rig mutates the existing camera each frame and reuses
// module-level scratch vectors, so the frame loop allocates nothing.
import * as THREE from 'three';

export type CameraMode = 'follow' | 'fly' | 'top';

export interface CameraRig {
  readonly mode: CameraMode;
  update(dtSeconds: number): void;
  dispose(): void;
}

const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;

// Follow (third-person orbit around the character)
const FOLLOW_MIN_DIST = 3;
const FOLLOW_MAX_DIST = 35;
const FOLLOW_MIN_PITCH = 0.08; // keeps the camera above the ground plane
const FOLLOW_MAX_PITCH = 1.35; // stops just short of straight overhead
const FOLLOW_DAMP = 12;
const FOLLOW_START_DIST = 8;
const FOLLOW_START_PITCH = 0.35;
const FOLLOW_PITCH_SENS = 0.004;
const FOLLOW_YAW_SENS = 0.006;
const EYE_HEIGHT = 1.1;

// Free-fly
const FLY_SPEED = 14;
const FLY_BOOST = 3.5;
const FLY_LOOK_SENS = 0.0045;
const FLY_MAX_PITCH = Math.PI / 2 - 0.02;

// Top-down
const TOP_MIN_HEIGHT = 8;
const TOP_MAX_HEIGHT = 70;
const TOP_DAMP = 10;
const TOP_PAN_SENS = 0.0016;

const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'q', 'e']);

export function createCameraRig(
  camera: THREE.PerspectiveCamera,
  target: THREE.Object3D,
  domElement: HTMLElement,
): CameraRig {
  let mode: CameraMode = 'follow';

  // Follow: damped yaw/pitch/distance, current and target values.
  let yaw = 0;
  let pitch = FOLLOW_START_PITCH;
  let dist = FOLLOW_START_DIST;
  let yawTarget = yaw;
  let pitchTarget = pitch;
  let distTarget = dist;

  // Free-fly: position plus look direction.
  let flyYaw = 0;
  let flyPitch = 0;
  const flyPos = new THREE.Vector3();

  // Top-down: centre on the ground plus height, damped.
  let cx = 0;
  let cz = 0;
  let height = TOP_MIN_HEIGHT + 2;
  let cxTarget = cx;
  let czTarget = cz;
  let heightTarget = height;

  // Scratch vectors reused every frame.
  const eye = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const left = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const keys = new Set<string>();

  camera.up.set(0, 1, 0);

  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  function setMode(next: CameraMode): void {
    if (next === mode) return;
    if (next === 'fly') {
      camera.getWorldDirection(dir);
      flyPos.copy(camera.position);
      flyYaw = Math.atan2(dir.x, dir.z);
      flyPitch = Math.asin(clamp(dir.y, -1, 1));
      camera.up.set(0, 1, 0);
    } else if (next === 'top') {
      // Centre the map on the character, not on whatever the old camera aimed
      // at: entering the map must show the character, not empty ground.
      cx = cxTarget = target.position.x;
      cz = czTarget = target.position.z;
      height = heightTarget = clamp(camera.position.y, TOP_MIN_HEIGHT, TOP_MAX_HEIGHT);
      camera.up.set(0, 0, -1);
    } else {
      camera.up.set(0, 1, 0);
    }
    mode = next;
  }

  function onKeyDown(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    if (key === 'f') setMode(mode === 'fly' ? 'follow' : 'fly');
    else if (key === 'm') setMode(mode === 'top' ? 'follow' : 'top');
    else if (key === 'shift' || MOVE_KEYS.has(key)) keys.add(key);
  }

  function onKeyUp(event: KeyboardEvent): void {
    keys.delete(event.key.toLowerCase());
  }

  function onPointerDown(event: PointerEvent): void {
    dragging = true;
    lastX = event.clientX;
    lastY = event.clientY;
  }

  function onPointerMove(event: PointerEvent): void {
    if (!dragging) return;
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;

    if (mode === 'follow') {
      yawTarget -= dx * FOLLOW_YAW_SENS;
      pitchTarget = clamp(
        pitchTarget - dy * FOLLOW_PITCH_SENS,
        FOLLOW_MIN_PITCH,
        FOLLOW_MAX_PITCH,
      );
    } else if (mode === 'fly') {
      flyYaw -= dx * FLY_LOOK_SENS;
      flyPitch = clamp(flyPitch - dy * FLY_LOOK_SENS, -FLY_MAX_PITCH, FLY_MAX_PITCH);
    } else {
      // Pan in map space: grab the ground and drag it.
      const scale = height * TOP_PAN_SENS;
      cxTarget -= dx * scale;
      czTarget -= dy * scale;
    }
  }

  function onPointerUp(): void {
    dragging = false;
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const factor = Math.exp(event.deltaY * 0.001);
    if (mode === 'follow') {
      distTarget = clamp(distTarget * factor, FOLLOW_MIN_DIST, FOLLOW_MAX_DIST);
    } else if (mode === 'top') {
      heightTarget = clamp(heightTarget * factor, TOP_MIN_HEIGHT, TOP_MAX_HEIGHT);
    }
  }

  function update(dt: number): void {
    if (mode === 'follow') {
      const k = 1 - Math.exp(-FOLLOW_DAMP * dt);
      yaw += (yawTarget - yaw) * k;
      pitch += (pitchTarget - pitch) * k;
      dist += (distTarget - dist) * k;

      eye.copy(target.position);
      eye.y += EYE_HEIGHT;
      offset.set(
        Math.sin(yaw) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(yaw) * Math.cos(pitch),
      );
      camera.position.copy(eye).addScaledVector(offset, dist);
      camera.lookAt(eye);
    } else if (mode === 'fly') {
      const speed = FLY_SPEED * dt * (keys.has('shift') ? FLY_BOOST : 1);
      forward.set(
        Math.sin(flyYaw) * Math.cos(flyPitch),
        Math.sin(flyPitch),
        Math.cos(flyYaw) * Math.cos(flyPitch),
      );
      left.set(Math.cos(flyYaw), 0, -Math.sin(flyYaw));

      if (keys.has('w')) flyPos.addScaledVector(forward, speed);
      if (keys.has('s')) flyPos.addScaledVector(forward, -speed);
      if (keys.has('a')) flyPos.addScaledVector(left, speed);
      if (keys.has('d')) flyPos.addScaledVector(left, -speed);
      if (keys.has('e')) flyPos.y += speed;
      if (keys.has('q')) flyPos.y -= speed;
      if (flyPos.y < 0.4) flyPos.y = 0.4;

      camera.position.copy(flyPos);
      lookAt.copy(flyPos).add(forward);
      camera.lookAt(lookAt);
    } else {
      const k = 1 - Math.exp(-TOP_DAMP * dt);
      cx += (cxTarget - cx) * k;
      cz += (czTarget - cz) * k;
      height += (heightTarget - height) * k;

      camera.position.set(cx, height, cz);
      lookAt.set(cx, 0, cz);
      camera.lookAt(lookAt);
    }
  }

  domElement.style.touchAction = 'none';
  domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  domElement.addEventListener('wheel', onWheel, { passive: false });

  return {
    get mode() {
      return mode;
    },
    update,
    dispose() {
      domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      domElement.removeEventListener('wheel', onWheel);
    },
  };
}
