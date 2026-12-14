// Ambient sound (instruction.md step 11.5): birds near the park, low traffic hum
// near roads and rain while it rains. There is no audio pack, so every sound is
// synthesised with Web Audio from one seeded noise buffer — no files, no licence.
//
// The mixing maths is pure and exported so it is tested headless; nothing here
// runs until the player's first gesture starts the context (autoplay policy).
import type { WeatherState } from '../../sim/weather.ts';
import { createRng } from '../../sim/rng.ts';

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Metres from a point to a rectangle (0 inside). */
export function rectDistance(x: number, z: number, rect: Rect): number {
  const dx = Math.max(rect.minX - x, 0, x - rect.maxX);
  const dz = Math.max(rect.minZ - z, 0, z - rect.maxZ);
  return Math.hypot(dx, dz);
}

/** Audible range of each source: beyond it the gain is 0, not merely quiet. */
export const BIRD_RANGE_M = 45;
export const TRAFFIC_RANGE_M = 60;

export interface AmbientMix {
  /** 0..1 target gains. */
  birds: number;
  traffic: number;
  rain: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export function newMix(): AmbientMix {
  return { birds: 0, traffic: 0, rain: 0 };
}

/** Traffic is loudest in the rush hours and thin at night; birds sing by day. */
export function hourCurves(hour: number, out = newMix()): { birds: number; traffic: number } {
  const rush = Math.exp(-(((hour - 8) / 2.2) ** 2)) + Math.exp(-(((hour - 17.5) / 2.2) ** 2));
  const traffic = 0.25 + 0.55 * clamp01(rush) + 0.2 * clamp01(1 - Math.abs(hour - 13) / 6);
  // Birds from about 06:00 to 20:00, strongest around 10:00.
  out.traffic = clamp01(traffic);
  out.birds = clamp01(1 - Math.abs(hour - 10) / 7);
  return out;
}

/**
 * Target gains for the three beds, written into `out` so the frame loop can
 * reuse one object. Distance falls off quadratically so the traffic bed is a
 * soft hum a street away and clearly present on the pavement.
 */
export function ambientMix(
  input: {
    birdDistance: number;
    roadDistance: number;
    hour: number;
    weather?: WeatherState;
    muted: boolean;
  },
  out: AmbientMix = newMix(),
): AmbientMix {
  if (input.muted) {
    out.birds = 0;
    out.traffic = 0;
    out.rain = 0;
    return out;
  }
  hourCurves(input.hour, out);
  const weather = input.weather;
  // Bad weather keeps birds down, like the crowd (step 9.5).
  const wet = weather && weather.kind !== 'clear' ? 0.35 : 1;
  out.birds *= wet * clamp01(1 - input.birdDistance / BIRD_RANGE_M) ** 2;
  out.traffic *= clamp01(1 - input.roadDistance / TRAFFIC_RANGE_M) ** 2;
  out.rain =
    weather?.kind === 'rain'
      ? 0.12 + 0.3 * weather.intensity
      : weather?.kind === 'snow'
        ? 0.03
        : 0;
  return out;
}

/** Nearest distance from a point to any of the roads' rectangles. */
export function nearestRoadDistance(x: number, z: number, roads: readonly Rect[]): number {
  let best = Infinity;
  for (const road of roads) best = Math.min(best, rectDistance(x, z, road));
  return best;
}

const NOISE_SECONDS = 2;
const GAIN_EPSILON = 0.01;

export interface AmbientAudio {
  /** Call from a pointer/key gesture once; safe to call again. */
  start(): void;
  /** Smoothly move the beds toward a mix. No allocation per call. */
  update(mix: AmbientMix, dtSeconds: number): void;
  setMuted(muted: boolean): void;
  readonly muted: boolean;
  /** True once an AudioContext is live (for the headless check). */
  readonly started: boolean;
  dispose(): void;
}

export function createAmbientAudio(): AmbientAudio {
  let context: AudioContext | null = null;
  let master: GainNode | null = null;
  let muted = false;
  let disposed = false;
  let nextChirp = 1.5;
  // Written only by `update`; compared before touching an AudioParam.
  const last: AmbientMix = { birds: 0, traffic: 0, rain: 0 };
  const beds = {} as Record<keyof AmbientMix, GainNode>;
  const rng = createRng(0xa11bee);

  function noise(seconds: number): AudioBuffer {
    const buffer = context!.createBuffer(1, Math.ceil(context!.sampleRate * seconds), context!.sampleRate);
    const data = buffer.getChannelData(0);
    // One-pole low-passed white noise: smoother than raw white noise, and the
    // filter costs nothing at build time.
    let y = 0;
    for (let i = 0; i < data.length; i += 1) {
      y = y * 0.82 + (rng() * 2 - 1) * 0.18;
      data[i] = y;
    }
    return buffer;
  }

  function loopFiltered(sample: AudioBuffer, type: BiquadFilterType, frequency: number): GainNode {
    const source = context!.createBufferSource();
    source.buffer = sample;
    source.loop = true;
    const filter = context!.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    const gain = context!.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(master!);
    source.start();
    return gain;
  }

  function start(): void {
    if (context || disposed) return;
    const Ctor = window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    context = new Ctor();
    master = context.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(context.destination);
    const sample = noise(NOISE_SECONDS);
    beds.traffic = loopFiltered(sample, 'lowpass', 210);
    beds.rain = loopFiltered(sample, 'highpass', 1400);
    beds.birds = loopFiltered(sample, 'bandpass', 3200);
    if (context.state === 'suspended') void context.resume();
  }

  function chirp(): void {
    if (!context || !master) return;
    const now = context.currentTime;
    const osc = context.createOscillator();
    osc.type = 'sine';
    const gain = context.createGain();
    const base = 2200 + rng() * 1800;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * (0.6 + rng() * 0.5), now + 0.12);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.05 * last.birds, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain).connect(master);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  function update(mix: AmbientMix, dtSeconds: number): void {
    if (!context) return;
    for (const key of ['birds', 'traffic', 'rain'] as const) {
      const target = Math.max(0, mix[key]);
      if (Math.abs(target - last[key]) > GAIN_EPSILON) {
        beds[key].gain.setTargetAtTime(target * 0.5, context.currentTime, 0.4);
        last[key] = target;
      }
    }
    nextChirp -= dtSeconds;
    if (nextChirp <= 0) {
      nextChirp = 2 + rng() * 5;
      if (last.birds > 0.02) chirp();
    }
  }

  return {
    start,
    update,
    setMuted(next: boolean) {
      muted = next;
      if (master && context) master.gain.setTargetAtTime(next ? 0 : 1, context.currentTime, 0.06);
    },
    get muted() {
      return muted;
    },
    get started() {
      return context !== null;
    },
    dispose() {
      disposed = true;
      void context?.close();
      context = null;
      master = null;
    },
  };
}
