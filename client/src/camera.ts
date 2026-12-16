// Three camera modes, all in /client. Only the requested controls; no extra
// game mechanics. The rig mutates the existing camera each frame and reuses
// module-level scratch vectors, so the frame loop allocates nothing.
import * as THREE from 'three';

export type CameraMode = 'follow' | 'fly' | 'overview';

export interface CameraRig {
  readonly mode: CameraMode;
  setMode(next: CameraMode): void;
  update(dtSeconds: number): void;
  /**
   * Follow a different object (UPGRADES.md F.5 rule 6: while Alex drives, the
   * camera tracks the car). Passing the character's group restores the normal
   * follow.
   */
  setFollowTarget(next: THREE.Object3D): void;
  /**
   * Driving follow: a closer, lower orbit behind the car (F.5 rule 6), instead
   * of the walking settings. `false` returns to walking.
   */
  setDriving(driving: boolean): void;
  /**
   * Indoor follow (step 11.2): while inside a building the follow camera pulls
   * in, steepens and stays under the ceiling; walls pull it toward Alex.
   */
  setIndoor(indoor: boolean, bounds?: IndoorBounds | null): void;
  dispose(): void;
}

/** Ceiling height and wall slab count for the indoor follow camera. */
export interface IndoorBounds {
  /** Inside the footprint: the camera never leaves these bounds. */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Eye height the camera must stay below (a little under the ceiling). */
  ceiling: number;
  /** Wall and tall-furniture AABBs to pull the camera in front of. */
  colliders?: readonly IndoorCollider[];
}

/** A wall or furniture footprint the indoor camera must not see through. */
export interface IndoorCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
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

// Indoor follow (step 11.2): shorter, steeper, and below the ceiling. The camera
// is damped between the outdoor and indoor settings so a doorway crossing
// transitions instead of jumping.
const INDOOR_DIST = 3.6;
const INDOOR_PITCH = 0.62;
const INDOOR_BLEND_DAMP = 4;
const INDOOR_CEILING_MARGIN = 0.45;

// Driving follow (F.5 rule 6): behind the car and a little up, close enough to
// read the road. The blend is fast so entering the car does not lag.
const DRIVING_DIST = 9;
const DRIVING_PITCH = 0.36;
const DRIVING_BLEND_DAMP = 6;

/** A building's floor-to-ceiling height for the indoor camera clamp. */
export const INDOOR_CEILING = 2.5;

// Free-fly
const FLY_SPEED = 14;
const FLY_BOOST = 3.5;
const FLY_LOOK_SENS = 0.0045;
const FLY_MAX_PITCH = Math.PI / 2 - 0.02;

// Overview (map) camera: an orbit around a point on the ground, so the altitude
// is dist * sin(pitch) and the camera can never dip under the ground.
const OVERVIEW_MIN_DIST = 5;
const OVERVIEW_MAX_DIST = 260;
const OVERVIEW_HOME_DIST = 175;
const OVERVIEW_HOME_PITCH = 0.95; // steep enough to read the whole town
const OVERVIEW_MIN_PITCH = 0.3;
const OVERVIEW_MAX_PITCH = 1.45; // short of straight down, so it cannot flip
const OVERVIEW_DAMP = 12;
const OVERVIEW_ORBIT_SENS = 0.005;
const OVERVIEW_ROTATE_SPEED = 1.6; // rad/s on Q/E
const OVERVIEW_PAN_SPEED = 1.4; // metres/s per metre of altitude
const OVERVIEW_GLIDE_SECONDS = 0.6;
const MODE_BLEND_SECONDS = 0.8;
// Centre of the built world (the town, farms and airport together), in sim
// metres. Home puts the map's middle under the camera, not the origin.
const HOME_X = 17;
const HOME_Z = 4;

const MOVE_KEYS = new Set(['w', 'a', 's', 'd', 'q', 'e']);
// Arrow keys are the same four panning keys as WASD.
const ARROW_KEYS: Record<string, string> = {
  arrowup: 'w',
  arrowdown: 's',
  arrowleft: 'a',
  arrowright: 'd',
};

const smoothstep = (t: number): number => t * t * (3 - 2 * t);

/**
 * Slab test: at what fraction t in [0,1] does the ray from `eye` with direction
 * `d` first enter the vertical AABB `c` (unbounded in y)? Null when it misses.
 * Cheap: six divisions, no allocation. Used to pull the indoor camera in front
 * of a wall or tall furniture between it and Alex.
 */
function slabEnter(
  ex: number,
  ey: number,
  ez: number,
  dx: number,
  dy: number,
  dz: number,
  c: IndoorCollider,
): number | null {
  // Only count colliders standing tall enough to block (all walls are; the
  // caller passes only walls and tall furniture).
  let tEnter = 0;
  let tExit = 1;
  // x slab.
  if (Math.abs(dx) < 1e-6) {
    if (ex < c.minX || ex > c.maxX) return null;
  } else {
    let t1 = (c.minX - ex) / dx;
    let t2 = (c.maxX - ex) / dx;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tEnter = Math.max(tEnter, t1);
    tExit = Math.min(tExit, t2);
  }
  // z slab.
  if (Math.abs(dz) < 1e-6) {
    if (ez < c.minZ || ez > c.maxZ) return null;
  } else {
    let t1 = (c.minZ - ez) / dz;
    let t2 = (c.maxZ - ez) / dz;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tEnter = Math.max(tEnter, t1);
    tExit = Math.min(tExit, t2);
  }
  if (tEnter > tExit || tEnter < 0 || tEnter >= 1) return null;
  void ey;
  void dy;
  return tEnter;
}

export function createCameraRig(
  camera: THREE.PerspectiveCamera,
  target: THREE.Object3D,
  domElement: HTMLElement,
): CameraRig {
  let mode: CameraMode = 'follow';
  // The object the follow camera looks at. Alex on foot, the car while driving.
  let followTarget: THREE.Object3D = target;
  // 0 = walking follow, 1 = driving follow; eased so the switch does not snap.
  let drivingT = 0;
  let drivingTarget = 0;

  // Follow: damped yaw/pitch/distance, current and target values. They survive a
  // trip through another mode, so returning to follow restores the old orbit.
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

  // Indoor follow (step 11.2): 0 outdoors, 1 fully indoors. Eased so a doorway
  // crossing blends the distance/pitch instead of snapping. The bounds are the
  // building's footprint plus its ceiling, and the camera is clamped inside.
  let indoorT = 0;
  let indoorTarget = 0;
  let indoorBounds: IndoorBounds | null = null;

  // Overview: ground focus, orbit distance, yaw and elevation. Kept while the
  // rig is in another mode, so going back to the map resumes where it was left.
  let cx = HOME_X;
  let cz = HOME_Z;
  let ovDist = OVERVIEW_HOME_DIST;
  let ovYaw = 0;
  let ovPitch = OVERVIEW_HOME_PITCH;
  let cxTarget = cx;
  let czTarget = cz;
  let ovDistTarget = ovDist;
  let ovYawTarget = ovYaw;
  let ovPitchTarget = ovPitch;
  let glideT = 1;
  const glideFrom = { cx: 0, cz: 0, dist: 0 };

  // Mode-switch blend: the pose the camera left behind and how far through the
  // blend it is. Every switch eases instead of snapping.
  let blendT = 1;
  const blendPos = new THREE.Vector3();
  const blendQuat = new THREE.Quaternion();

  // Scratch, reused every frame.
  const eye = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const left = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const posePos = new THREE.Vector3();
  const poseQuat = new THREE.Quaternion();
  const qScratch = new THREE.Quaternion();
  const mScratch = new THREE.Matrix4();
  const groundHit = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const keys = new Set<string>();

  camera.up.set(0, 1, 0);

  let dragging = false;
  let orbiting = false;
  let lastX = 0;
  let lastY = 0;

  /** Build a look-at pose for `pos` aiming at `focusPoint`, into the scratch pair. */
  function poseAt(pos: THREE.Vector3, focusPoint: THREE.Vector3): void {
    posePos.copy(pos);
    mScratch.lookAt(pos, focusPoint, camera.up);
    poseQuat.setFromRotationMatrix(mScratch);
  }

  /** Ease the live camera from the pose it left behind into `poseAt`'s result. */
  function applyPose(dt: number): void {
    if (blendT >= 1) {
      camera.position.copy(posePos);
      camera.quaternion.copy(poseQuat);
      return;
    }
    blendT = Math.min(1, blendT + dt / MODE_BLEND_SECONDS);
    const e = smoothstep(blendT);
    camera.position.lerpVectors(blendPos, posePos, e);
    qScratch.copy(blendQuat).slerp(poseQuat, e);
    camera.quaternion.copy(qScratch);
  }

  /** Ground point under a screen position; returns false when the ray misses. */
  function groundUnder(clientX: number, clientY: number): boolean {
    ndc.x = (clientX / window.innerWidth) * 2 - 1;
    ndc.y = -(clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray.intersectPlane(groundPlane, groundHit) !== null;
  }

  /** Start a 0.6 s glide of the overview camera to a new focus and distance. */
  function glideTo(x: number, z: number, distance: number): void {
    cxTarget = x;
    czTarget = z;
    ovDistTarget = clamp(distance, OVERVIEW_MIN_DIST, OVERVIEW_MAX_DIST);
    glideFrom.cx = cx;
    glideFrom.cz = cz;
    glideFrom.dist = ovDist;
    glideT = 0;
  }

  function resetOverview(): void {
    ovYawTarget = 0;
    ovPitchTarget = OVERVIEW_HOME_PITCH;
    glideTo(HOME_X, HOME_Z, OVERVIEW_HOME_DIST);
  }

  function setMode(next: CameraMode): void {
    if (next === mode) return;
    // Leave from wherever the camera actually is, so the blend has no jump.
    blendPos.copy(camera.position);
    blendQuat.copy(camera.quaternion);
    blendT = 0;

    if (next === 'fly') {
      camera.getWorldDirection(dir);
      flyPos.copy(camera.position);
      flyYaw = Math.atan2(dir.x, dir.z);
      flyPitch = Math.asin(clamp(dir.y, -1, 1));
    } else if (next === 'overview') {
      // Keep the remembered map pose; only the first visit needs a home shot.
      if (glideT > 1) {
        cx = cxTarget;
        cz = czTarget;
        ovDist = ovDistTarget;
      }
    }
    camera.up.set(0, 1, 0);
    mode = next;
  }

  function keyOf(event: KeyboardEvent): string {
    const key = event.key.toLowerCase();
    return ARROW_KEYS[key] ?? key;
  }

  function onKeyDown(event: KeyboardEvent): void {
    const key = event.key.toLowerCase();
    if (key === 'f') {
      if (mode === 'overview') glideTo(target.position.x, target.position.z, ovDistTarget);
      else setMode(mode === 'fly' ? 'follow' : 'fly');
    } else if (key === 'm') setMode(mode === 'overview' ? 'follow' : 'overview');
    else if (key === 'home' && mode === 'overview') resetOverview();
    else if (MOVE_KEYS.has(keyOf(event)) || key === 'shift') keys.add(keyOf(event));
  }

  function onKeyUp(event: KeyboardEvent): void {
    keys.delete(keyOf(event));
  }

  function onPointerDown(event: PointerEvent): void {
    dragging = true;
    // Right button or Alt+left orbits in the overview camera.
    orbiting = event.button === 2 || event.altKey;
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
    } else if (orbiting) {
      ovYawTarget -= dx * OVERVIEW_ORBIT_SENS;
      ovPitchTarget = clamp(
        ovPitchTarget - dy * OVERVIEW_ORBIT_SENS,
        OVERVIEW_MIN_PITCH,
        OVERVIEW_MAX_PITCH,
      );
    } else {
      // Pan: the ground follows the cursor, in the camera's own ground basis.
      // Ground metres per pixel scales with the orbit distance, so the drag
      // feels the same at every zoom.
      const perPixel = (2 * ovDistTarget * Math.tan((camera.fov * Math.PI) / 360)) /
        Math.max(1, window.innerHeight);
      const rx = Math.cos(ovYaw);
      const rz = -Math.sin(ovYaw);
      const fx = -Math.sin(ovYaw);
      const fz = -Math.cos(ovYaw);
      cxTarget -= (dx * rx + dy * fx) * perPixel;
      czTarget -= (dx * rz + dy * fz) * perPixel;
    }
  }

  function onPointerUp(): void {
    dragging = false;
    orbiting = false;
  }

  function onDoubleClick(event: MouseEvent): void {
    if (mode !== 'overview' || !groundUnder(event.clientX, event.clientY)) return;
    // Zoom in on the spot; a double-click near Alex centres on him instead.
    const nearAlex =
      Math.hypot(groundHit.x - target.position.x, groundHit.z - target.position.z) < 4;
    glideTo(
      nearAlex ? target.position.x : groundHit.x,
      nearAlex ? target.position.z : groundHit.z,
      Math.min(ovDistTarget, 34),
    );
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const factor = Math.exp(event.deltaY * 0.0012);
    if (mode === 'follow') {
      distTarget = clamp(distTarget * factor, FOLLOW_MIN_DIST, FOLLOW_MAX_DIST);
    } else if (mode === 'overview') {
      const before = ovDistTarget;
      ovDistTarget = clamp(ovDistTarget * factor, OVERVIEW_MIN_DIST, OVERVIEW_MAX_DIST);
      // Zoom toward the cursor: keep the ground point under the pointer under
      // the pointer by sliding the focus by (1 - k) of the way toward it, which
      // is exact for a scaled view and close enough at every pitch.
      if (before !== ovDistTarget && groundUnder(event.clientX, event.clientY)) {
        const k = ovDistTarget / before;
        cxTarget += (groundHit.x - cxTarget) * (1 - k);
        czTarget += (groundHit.z - czTarget) * (1 - k);
      }
    }
  }

  function updateOverview(dt: number): void {
    const k = 1 - Math.exp(-OVERVIEW_DAMP * dt);
    if (glideT < 1) {
      glideT = Math.min(1, glideT + dt / OVERVIEW_GLIDE_SECONDS);
      const e = smoothstep(glideT);
      cx = glideFrom.cx + (cxTarget - glideFrom.cx) * e;
      cz = glideFrom.cz + (czTarget - glideFrom.cz) * e;
      ovDist = glideFrom.dist + (ovDistTarget - glideFrom.dist) * e;
    } else {
      // Keys pan at a speed that scales with altitude, so it feels the same
      // zoomed out over the town as it does at street level.
      const altitude = ovDist * Math.sin(ovPitch);
      const pan = OVERVIEW_PAN_SPEED * altitude * dt;
      const fx = -Math.sin(ovYaw);
      const fz = -Math.cos(ovYaw);
      const rx = Math.cos(ovYaw);
      const rz = -Math.sin(ovYaw);
      if (keys.has('w')) {
        cxTarget += fx * pan;
        czTarget += fz * pan;
      }
      if (keys.has('s')) {
        cxTarget -= fx * pan;
        czTarget -= fz * pan;
      }
      if (keys.has('d')) {
        cxTarget += rx * pan;
        czTarget += rz * pan;
      }
      if (keys.has('a')) {
        cxTarget -= rx * pan;
        czTarget -= rz * pan;
      }
      cx += (cxTarget - cx) * k;
      cz += (czTarget - cz) * k;
      ovDist += (ovDistTarget - ovDist) * k;
    }
    if (keys.has('q')) ovYawTarget += OVERVIEW_ROTATE_SPEED * dt;
    if (keys.has('e')) ovYawTarget -= OVERVIEW_ROTATE_SPEED * dt;
    ovYaw += (ovYawTarget - ovYaw) * k;
    ovPitch += (ovPitchTarget - ovPitch) * k;

    const cosPitch = Math.cos(ovPitch);
    offset.set(Math.sin(ovYaw) * cosPitch, Math.sin(ovPitch), Math.cos(ovYaw) * cosPitch);
    focus.set(cx, 0, cz);
    lookAt.copy(focus).addScaledVector(offset, ovDist);
    poseAt(lookAt, focus);
    applyPose(dt);
  }

  function update(dt: number): void {
    if (mode === 'follow') {
      const k = 1 - Math.exp(-FOLLOW_DAMP * dt);
      yaw += (yawTarget - yaw) * k;
      pitch += (pitchTarget - pitch) * k;
      dist += (distTarget - dist) * k;

      // Blend the indoor follow in/out: pull closer, look down more, so the
      // whole room stays in frame when Alex is at the fridge or the desk.
      indoorT += (indoorTarget - indoorT) * (1 - Math.exp(-INDOOR_BLEND_DAMP * dt));
      // Driving follow (F.5 rule 6): track the car behind and a little up.
      drivingT += (drivingTarget - drivingT) * (1 - Math.exp(-DRIVING_BLEND_DAMP * dt));
      const drivingDist = dist + (DRIVING_DIST - dist) * drivingT;
      const drivingPitch = pitch + (DRIVING_PITCH - pitch) * drivingT;
      const indoorDist =
        drivingDist + (Math.min(drivingDist, INDOOR_DIST) - drivingDist) * indoorT;
      const indoorPitchNow =
        drivingPitch + (Math.max(drivingPitch, INDOOR_PITCH) - drivingPitch) * indoorT;

      eye.copy(followTarget.position);
      eye.y += EYE_HEIGHT;
      offset.set(
        Math.sin(yaw) * Math.cos(indoorPitchNow),
        Math.sin(indoorPitchNow),
        Math.cos(yaw) * Math.cos(indoorPitchNow),
      );
      lookAt.copy(eye).addScaledVector(offset, indoorDist);
      // Inside a building the camera stays in the room: clamp it to the
      // footprint (with a small margin) and under the ceiling. Analytic, so a
      // low-poly room needs no wall colliders in the frame loop.
      if (indoorBounds && indoorT > 0.001) {
        const m = 0.35;
        const loX = indoorBounds.minX + m;
        const hiX = indoorBounds.maxX - m;
        const loZ = indoorBounds.minZ + m;
        const hiZ = indoorBounds.maxZ - m;
        lookAt.x = Math.min(Math.max(lookAt.x, loX), hiX);
        lookAt.z = Math.min(Math.max(lookAt.z, loZ), hiZ);
        // Ceiling as a hard limit; the walls are already clamped above.
        lookAt.y = Math.min(lookAt.y, indoorBounds.ceiling - INDOOR_CEILING_MARGIN);
        // Pull in along the eye→camera line if a wall slab or a tall piece of
        // furniture sits between them. Cheap AABB ray test per collider, then
        // move the camera to the hit point less a small stand-off. The blend
        // above already smooths it, so it does not jitter.
        const colliders = indoorBounds.colliders;
        if (colliders) {
          const dx = lookAt.x - eye.x;
          const dy = lookAt.y - eye.y;
          const dz = lookAt.z - eye.z;
          let bestT = 1;
          for (const c of colliders) {
            const t = slabEnter(eye.x, eye.y, eye.z, dx, dy, dz, c);
            if (t !== null && t < bestT) bestT = t;
          }
          if (bestT < 1) {
            // Stand off 0.25 m so the near plane never clips the wall.
            const stop = Math.max(0, bestT - 0.25 / Math.max(0.001, Math.hypot(dx, dy, dz)));
            lookAt.x = eye.x + dx * stop;
            lookAt.y = eye.y + dy * stop;
            lookAt.z = eye.z + dz * stop;
          }
        }
      }
      poseAt(lookAt, eye);
      applyPose(dt);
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

      lookAt.copy(flyPos).add(forward);
      poseAt(flyPos, lookAt);
      applyPose(dt);
    } else {
      updateOverview(dt);
    }
  }

  domElement.style.touchAction = 'none';
  domElement.addEventListener('pointerdown', onPointerDown);
  domElement.addEventListener('dblclick', onDoubleClick);
  domElement.addEventListener('contextmenu', preventDefault);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  domElement.addEventListener('wheel', onWheel, { passive: false });

  function preventDefault(event: Event): void {
    event.preventDefault();
  }

  return {
    get mode() {
      return mode;
    },
    setMode,
    update,
    setFollowTarget(next: THREE.Object3D) {
      followTarget = next;
    },
    setDriving(driving: boolean) {
      drivingTarget = driving ? 1 : 0;
    },
    setIndoor(indoor: boolean, bounds: IndoorBounds | null = null) {
      indoorTarget = indoor ? 1 : 0;
      indoorBounds = indoor ? bounds : null;
    },
    dispose() {
      domElement.removeEventListener('pointerdown', onPointerDown);
      domElement.removeEventListener('dblclick', onDoubleClick);
      domElement.removeEventListener('contextmenu', preventDefault);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      domElement.removeEventListener('wheel', onWheel);
    },
  };
}
