// Weather particles (instruction.md step 9.5): one Points mesh for rain or snow,
// wrapped around the camera so it always rains where you stand. Two draw calls
// at most (one here, plus the sky already drawn), and no allocation per frame.
//
// Positions are kept in a Float32Array the GPU reads directly. A particle that
// falls below the ground is moved back up to the top of the camera's box, which
// is cheaper than spawning and despawning.
import * as THREE from 'three';
import type { WeatherState } from '../../sim/weather.ts';
import { createRng } from '../../sim/rng.ts';

const MAX_DROPS = 1200;
const BOX = 70;
const HEIGHT = 26;

interface Style {
  colour: number;
  size: number;
  fall: number;
  drift: number;
}

const STYLE: Record<'rain' | 'snow', Style> = {
  rain: { colour: 0xb9c8e0, size: 0.09, fall: 26, drift: 1.5 },
  snow: { colour: 0xffffff, size: 0.16, fall: 2.4, drift: 3 },
};

export interface WeatherMesh {
  group: THREE.Group;
  /** Advance the particles and show/hide them for this frame's weather. */
  update(dtSeconds: number, camera: THREE.Camera, weather: WeatherState | undefined): void;
}

export function createWeatherMesh(): WeatherMesh {
  const group = new THREE.Group();
  const positions = new Float32Array(MAX_DROPS * 3);
  // Everything starts high and spread out so the first frame is not a downpour.
  // Seeded, like all randomness (CLAUDE.md §2.5).
  const rng = createRng(0x5eed);
  for (let i = 0; i < MAX_DROPS; i += 1) {
    positions[i * 3] = (rng() - 0.5) * BOX;
    positions[i * 3 + 1] = rng() * HEIGHT;
    positions[i * 3 + 2] = (rng() - 0.5) * BOX;
  }
  const geometry = new THREE.BufferGeometry();
  const attribute = new THREE.BufferAttribute(positions, 3);
  attribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', attribute);
  const material = new THREE.PointsMaterial({
    color: STYLE.rain.colour,
    size: STYLE.rain.size,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'weather';
  points.frustumCulled = false;
  points.visible = false;
  group.add(points);

  let kind: 'rain' | 'snow' | null = null;

  function update(dtSeconds: number, camera: THREE.Camera, weather: WeatherState | undefined): void {
    const active = weather && (weather.kind === 'rain' || weather.kind === 'snow') ? weather.kind : null;
    if (!active) {
      points.visible = false;
      return;
    }
    if (active !== kind) {
      // Switching rain ↔ snow: recolour and resize once, not per frame.
      kind = active;
      const style = STYLE[active];
      material.color.setHex(style.colour);
      material.size = style.size;
    }
    const style = STYLE[active];
    const count = Math.max(1, Math.round(MAX_DROPS * (weather?.intensity ?? 0)));
    geometry.setDrawRange(0, count);
    points.visible = true;

    const cx = camera.position.x;
    const cz = camera.position.z;
    const drop = style.fall * dtSeconds;
    const drift = style.drift * dtSeconds;
    // One full turn of the box: a particle past the edge reappears opposite.
    for (let i = 0; i < count; i += 1) {
      const base = i * 3;
      positions[base] = positions[base]! + drift;
      positions[base + 1] = positions[base + 1]! - drop;
      if (positions[base + 1]! < 0) positions[base + 1] = HEIGHT;
      if (positions[base]! > BOX / 2) positions[base] = -BOX / 2;
    }
    // The attribute is stored relative to the camera, so the box follows it.
    points.position.set(cx, 0, cz);
    attribute.needsUpdate = true;
  }

  return { group, update };
}
