// Walks a character along an A* path at a believable speed. No DOM, no
// Three.js: ticks deterministically, so headless tests and the sim worker agree.
//
// The game clock runs faster than real time at every speed, so the speed is
// metres per REAL second and scales with game time: 1x walks at a real human
// pace, 20x walks 20 times faster.

import {
  GAME_SECONDS_PER_REAL_SECOND,
  GAME_SECONDS_PER_TICK,
} from './clock.ts';
import type { Path } from './pathfinding.ts';

export const WALK_SPEED_M_PER_REAL_SECOND = 1.4;
const METRES_PER_GAME_SECOND =
  WALK_SPEED_M_PER_REAL_SECOND / GAME_SECONDS_PER_REAL_SECOND;

export interface WalkerSnapshot {
  x: number;
  z: number;
  /** Radians; atan2(dx, dz) so a +Z-facing mesh points along travel. */
  heading: number;
  moving: boolean;
}

interface Point {
  x: number;
  z: number;
}

export class Walker {
  private readonly points: Point[];
  private index: number;
  private px: number;
  private pz: number;
  private headingValue: number;
  private movingValue: boolean;

  constructor(path: Path) {
    const first = path.nodes[0];
    if (!first) throw new Error('path has no nodes');
    this.points = path.nodes.map((n) => ({ x: n.x, z: n.z }));
    this.px = first.x;
    this.pz = first.z;
    this.index = 1;
    const next = this.points[this.index];
    this.headingValue = next ? headingTo(this.px, this.pz, next.x, next.z) : 0;
    this.movingValue = next !== undefined;
  }

  get snapshot(): WalkerSnapshot {
    return {
      x: this.px,
      z: this.pz,
      heading: this.headingValue,
      moving: this.movingValue,
    };
  }

  get moving(): boolean {
    return this.movingValue;
  }

  /** One fixed sim tick. `speed` is the clock's speed multiplier. */
  tick(speed: number): void {
    if (!this.movingValue || speed <= 0) return;
    let budget = METRES_PER_GAME_SECOND * GAME_SECONDS_PER_TICK * speed;
    while (budget > 0 && this.index < this.points.length) {
      const target = this.points[this.index]!;
      const dx = target.x - this.px;
      const dz = target.z - this.pz;
      const dist = Math.hypot(dx, dz);
      this.headingValue = headingTo(this.px, this.pz, target.x, target.z);
      if (dist <= budget) {
        this.px = target.x;
        this.pz = target.z;
        budget -= dist;
        this.index += 1;
      } else {
        this.px += (dx / dist) * budget;
        this.pz += (dz / dist) * budget;
        budget = 0;
      }
    }
    this.movingValue = this.index < this.points.length;
  }
}

function headingTo(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(toX - fromX, toZ - fromZ);
}
