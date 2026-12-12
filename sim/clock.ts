// Game clock. No DOM, no Three.js: runs headless in Node and in the sim worker.
//
// Fixed timestep: the sim ticks TICKS_PER_SECOND times per real second. The
// speed multiplier changes how much game time one tick advances, never the tick
// rate, so the sim stays deterministic at every speed.

export type Speed = 0 | 1 | 2 | 5 | 20;

export const SPEEDS: readonly Speed[] = [0, 1, 2, 5, 20];

export const TICKS_PER_SECOND = 6;
// 1 real second = 1 game minute at 1x, so one game day takes 24 real minutes.
export const GAME_SECONDS_PER_REAL_SECOND = 60;
export const GAME_SECONDS_PER_TICK =
  GAME_SECONDS_PER_REAL_SECOND / TICKS_PER_SECOND; // 10

export const SECONDS_PER_MINUTE = 60;
export const SECONDS_PER_HOUR = 3600;
export const SECONDS_PER_DAY = 86400;
export const DAYS_PER_YEAR = 365;

export const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export interface ClockState {
  speed: Speed;
  paused: boolean;
  year: number; // 1-based
  dayOfYear: number; // 1..365
  weekday: number; // 0 = Monday
  season: Season;
  hour: number;
  minute: number;
  second: number;
}

export interface ClockOptions {
  /** Game minutes since midnight of the first day. Default 07:00. */
  startMinutes?: number;
  /** 1-based day of year to start on. Default 1. */
  startDayOfYear?: number;
  /**
   * Absolute game seconds since the life began (step 7.6: resuming a save).
   * Overrides the two above, which only describe a fresh start.
   */
  startSeconds?: number;
}

export function seasonOf(dayOfYear: number): Season {
  if (dayOfYear <= 91) return 'spring';
  if (dayOfYear <= 182) return 'summer';
  if (dayOfYear <= 273) return 'autumn';
  return 'winter';
}

export class SimClock {
  private totalSeconds: number;
  private speedValue: Speed = 1;
  private accumulator = 0;

  constructor(options: ClockOptions = {}) {
    if (options.startSeconds !== undefined) {
      if (!Number.isFinite(options.startSeconds) || options.startSeconds < 0) {
        throw new Error(`startSeconds out of range: ${options.startSeconds}`);
      }
      this.totalSeconds = options.startSeconds;
      return;
    }
    const minutes = options.startMinutes ?? 7 * 60;
    const day = options.startDayOfYear ?? 1;
    if (minutes < 0 || minutes >= 24 * 60) {
      throw new Error(`startMinutes out of range: ${minutes}`);
    }
    if (day < 1 || day > DAYS_PER_YEAR) {
      throw new Error(`startDayOfYear out of range: ${day}`);
    }
    this.totalSeconds = (day - 1) * SECONDS_PER_DAY + minutes * 60;
  }

  get speed(): Speed {
    return this.speedValue;
  }

  setSpeed(speed: Speed): void {
    if (!SPEEDS.includes(speed)) throw new Error(`invalid speed: ${speed}`);
    this.speedValue = speed;
  }

  pause(): void {
    this.speedValue = 0;
  }

  /** Advance one fixed tick of game time at the current speed. */
  tick(): void {
    if (this.speedValue === 0) return;
    this.totalSeconds += GAME_SECONDS_PER_TICK * this.speedValue;
  }

  /**
   * Feed real elapsed time in seconds. Runs whole ticks and keeps the leftover,
   * so a variable frame delta never changes the result. Returns ticks run.
   */
  advance(realSeconds: number): number {
    if (!Number.isFinite(realSeconds) || realSeconds < 0) {
      throw new Error(`invalid realSeconds: ${realSeconds}`);
    }
    // Tick rate is fixed; speed is applied inside tick(), so paused runs no ticks.
    if (this.speedValue === 0) return 0;
    this.accumulator += realSeconds * TICKS_PER_SECOND;
    const ticks = Math.floor(this.accumulator);
    this.accumulator -= ticks;
    this.totalSeconds += ticks * GAME_SECONDS_PER_TICK * this.speedValue;
    return ticks;
  }

  get totalSecondsElapsed(): number {
    return this.totalSeconds;
  }

  /**
   * Jump to a saved game time and speed (step 7.6). The accumulator is cleared
   * because a save is taken on a tick boundary, so the resumed life has no
   * half-tick owed to it.
   */
  restore(totalSeconds: number, speed: Speed): void {
    if (!Number.isFinite(totalSeconds) || totalSeconds < 0) {
      throw new Error(`invalid saved seconds: ${totalSeconds}`);
    }
    if (!SPEEDS.includes(speed)) throw new Error(`invalid speed: ${speed}`);
    this.totalSeconds = totalSeconds;
    this.speedValue = speed;
    this.accumulator = 0;
  }

  /** Game seconds since midnight, fractional; signals and traffic use this. */
  get secondsOfDay(): number {
    return this.totalSeconds % SECONDS_PER_DAY;
  }

  get state(): ClockState {
    const dayIndex = Math.floor(this.totalSeconds / SECONDS_PER_DAY);
    const secondsOfDay = this.totalSeconds % SECONDS_PER_DAY;
    const dayOfYear = (dayIndex % DAYS_PER_YEAR) + 1;
    return {
      speed: this.speedValue,
      paused: this.speedValue === 0,
      year: Math.floor(dayIndex / DAYS_PER_YEAR) + 1,
      dayOfYear,
      weekday: dayIndex % 7,
      season: seasonOf(dayOfYear),
      hour: Math.floor(secondsOfDay / SECONDS_PER_HOUR),
      minute: Math.floor((secondsOfDay % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE),
      second: secondsOfDay % SECONDS_PER_MINUTE,
    };
  }

  /** "07:05" — HUD-ready, zero padded. */
  formatTime(): string {
    const { hour, minute } = this.state;
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }
}
