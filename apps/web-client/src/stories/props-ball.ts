import { Quaternion, Vector3, type Mesh } from 'three';
import { groundAt, onRoad } from '../places/town-plan';
import type { CollisionWorld } from '../world/collision';
import { football } from './props-kit';

const R = 0.11;
const G = 9.81;
const axis = new Vector3();
const q = new Quaternion();
const p2 = { x: 0, z: 0 };

/** Something round bodies can bump into: a foot, a shin. */
export interface Kicker { position: Vector3; speed: number; yaw: number }

/**
 * A real ball: it falls, bounces, rolls and slows on grass faster than on tarmac, spins
 * as it rolls, bounces off kerbs, walls and legs. Nothing is allocated per step.
 */
export class Ball {
  readonly mesh: Mesh = football();
  readonly v = new Vector3();
  /** Who touched it last, and how long ago. */
  touched: Kicker | null = null;
  since = 99;
  constructor(private readonly world: CollisionWorld) {}

  get p(): Vector3 { return this.mesh.position; }
  get speed(): number { return Math.hypot(this.v.x, this.v.z); }

  place(x: number, z: number): void {
    this.p.set(x, groundAt(x, z) + R, z);
    this.v.set(0, 0, 0);
    this.since = 99;
  }

  /** Kick toward a point on the ground at a speed, with a little lift for long ones. */
  kick(toX: number, toZ: number, speed: number, lift = 0): void {
    const dx = toX - this.p.x;
    const dz = toZ - this.p.z;
    const d = Math.hypot(dx, dz) || 1;
    this.v.set((dx / d) * speed, lift, (dz / d) * speed);
    this.since = 0;
  }

  /** Where it will come to rest on this surface if nothing touches it. */
  restsAt(out: { x: number; z: number }): { x: number; z: number } {
    const s = this.speed;
    const k = (s * s) / (2 * this.friction(this.p.x, this.p.z));
    out.x = this.p.x + (s > 0 ? (this.v.x / s) * k : 0);
    out.z = this.p.z + (s > 0 ? (this.v.z / s) * k : 0);
    return out;
  }

  private friction(x: number, z: number): number { return onRoad(x, z) ? 0.35 : 1.1; }

  step(dt: number, bodies: readonly Kicker[]): void {
    this.since += dt;
    const p = this.p;
    const v = this.v;
    const floor = groundAt(p.x, p.z) + R;
    if (p.y > floor + 0.005 || v.y > 0) {
      v.y -= G * dt;
      v.multiplyScalar(1 - 0.08 * dt);
    } else {
      // Rolling: friction against the way it rolls, until it stops.
      const s = this.speed;
      const f = this.friction(p.x, p.z) * dt;
      if (s <= f) { v.x = 0; v.z = 0; } else { v.x -= (v.x / s) * f; v.z -= (v.z / s) * f; }
    }
    const ox = p.x;
    const oz = p.z;
    p.addScaledVector(v, dt);
    const ground = groundAt(p.x, p.z) + R;
    if (ground - p.y > 0.06 && ground - (groundAt(ox, oz) + R) > 0.06) {
      // A kerb face: it bounces back off the step.
      p.x = ox;
      p.z = oz;
      v.x *= -0.45;
      v.z *= -0.45;
    } else if (p.y < ground) {
      p.y = ground;
      v.y = Math.abs(v.y) > 0.6 ? -v.y * 0.55 : 0;
    }
    p2.x = p.x;
    p2.z = p.z;
    if (this.world.resolve(p2, R)) {
      // Off a wall or a post: the way into it is turned back.
      const nx = p2.x - p.x;
      const nz = p2.z - p.z;
      const n = Math.hypot(nx, nz) || 1;
      const into = (v.x * nx + v.z * nz) / n;
      if (into < 0) { v.x -= (1.6 * into * nx) / n; v.z -= (1.6 * into * nz) / n; }
      p.x = p2.x;
      p.z = p2.z;
    }
    for (const b of bodies) {
      const dx = p.x - b.position.x;
      const dz = p.z - b.position.z;
      const d = Math.hypot(dx, dz);
      const min = 0.24 + R;
      if (d >= min || p.y > b.position.y + 0.9) continue;
      const nx = d > 1e-4 ? dx / d : 1;
      const nz = d > 1e-4 ? dz / d : 0;
      p.x = b.position.x + nx * min;
      p.z = b.position.z + nz * min;
      // A leg in the way takes most of the pace off; a moving one pushes it along.
      const bx = Math.sin(b.yaw) * b.speed;
      const bz = Math.cos(b.yaw) * b.speed;
      const rel = (v.x - bx) * nx + (v.z - bz) * nz;
      if (rel < 0) { v.x -= 1.25 * rel * nx; v.z -= 1.25 * rel * nz; v.x *= 0.55; v.z *= 0.55; }
      if (b.speed > 0.3) { v.x += nx * b.speed * 0.6; v.z += nz * b.speed * 0.6; }
      if (this.touched !== b || this.since > 0.5) { this.touched = b; this.since = 0; }
    }
    // Spin with the distance rolled.
    const moved = Math.hypot(p.x - ox, p.z - oz);
    if (moved > 1e-5) {
      axis.set(p.z - oz, 0, -(p.x - ox)).normalize();
      this.mesh.quaternion.premultiply(q.setFromAxisAngle(axis, moved / R));
    }
  }
}
