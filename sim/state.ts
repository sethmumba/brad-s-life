// Shared sim state types. Headless-safe: no Three.js, no DOM.
//
// The worker computes a SimState each tick and posts it to the client. The
// client interpolates between the last two states for smooth 60 fps rendering.

import type { Season, SimClock } from './clock.ts';

export interface CharacterState {
  x: number;
  y: number;
  z: number;
}

export interface SimState {
  tick: number;
  totalSeconds: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Monday
  season: Season;
  speed: number;
  character: CharacterState;
}

// The character drifts in a slow circle around the origin, driven purely by
// game time so it is deterministic and reproducible. No Math.random here.
const RADIUS = 5;
const ANGLE_SPEED = 0.05; // radians per game second

export function computeState(clock: SimClock, tick: number): SimState {
  const s = clock.state;
  const angle = clock.totalSecondsElapsed * ANGLE_SPEED;
  return {
    tick,
    totalSeconds: clock.totalSecondsElapsed,
    hour: s.hour,
    minute: s.minute,
    second: s.second,
    weekday: s.weekday,
    season: s.season,
    speed: s.speed,
    character: {
      x: Math.cos(angle) * RADIUS,
      y: 0,
      z: Math.sin(angle) * RADIUS,
    },
  };
}
