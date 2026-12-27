import { clamp, damp } from '../character/clips';
import type { Drive } from '../play/vehicle';
import type { CollisionWorld } from '../world/collision';

/**
 * How a bicycle moves, with nothing about how it looks: pedalled up to a gentle town
 * speed, coasting when the feet rest, leaning into bends by the speed it carries. Pure,
 * so it can be tested without a browser. The collision world keeps it out of the sea.
 */
export interface BikeGround {
  height(x: number, z: number): number;
  /** Top speed allowed here: slower on grass and on the pier's boards. */
  top(x: number, z: number): number;
}

export const BIKE_TOP = 7;
export const BIKE_WHEELBASE = 1.12;
/** Sideways grip a rider uses, m/s²: a calm rider, not a racer. */
const GRIP = 3.4;
const MAX_STEER = 0.55;
/** Metres travelled for one turn of the cranks. */
export const GEAR = 4.6;
const BACK = 0.7;
/** Front wheel, rear wheel and the middle, along the frame. */
const PROBES = [0.5, -0.45, 0];

export class BikePhysics {
  x = 0;
  z = 0;
  yaw = 0;
  /** Along the frame, m/s; a little backward only when walked back with the feet. */
  speed = 0;
  steer = 0;
  yawRate = 0;
  /** Lean, radians, positive right side down. */
  lean = 0;
  /** Crank angle; it turns only while pedalling (a freewheel). */
  crank = 0;
  pedalling = false;
  travelled = 0;
  y = 0;
  /** Ground tilt along the frame, nose up. */
  pitch = 0;
  /** Saddle bounce from kerbs, metres, and its rate. */
  bounce = 0;
  private bounceVel = 0;
  /** Speed of the last knock against something, or 0. */
  contact = 0;
  private readonly hf = { h: 0 };
  private readonly hr = { h: 0 };
  private readonly p = { x: 0, z: 0 };

  constructor(readonly world: CollisionWorld | null, readonly ground: BikeGround) {}

  place(x: number, z: number, yaw: number): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.speed = this.steer = this.yawRate = this.lean = this.bounce = this.bounceVel = 0;
    this.settle(0, true);
  }

  /** One step. `cap` is the most speed allowed ahead, e.g. for somebody in the way. */
  step(dt: number, input: Drive, cap = Infinity): void {
    this.contact = 0;
    if (dt <= 0) return;
    const top = Math.min(BIKE_TOP, this.ground.top(this.x, this.z));
    const t = clamp(input.throttle, -1, 1);
    const v = this.speed;
    let acc: number;
    this.pedalling = false;
    if (t > 0.05 && v > -0.05) {
      this.pedalling = v < top + 0.2;
      acc = v > top ? -1.6 : 1.9 * t * clamp(1 - v / top, 0, 1) + (v < 1.2 ? 0.8 * t : 0);
    } else if (t < -0.05) {
      // Brakes, and once stopped, a few slow steps back with the feet.
      acc = v > 0.05 ? -4.6 * -t : -1.4 * -t * clamp(1 + v / BACK, 0, 1);
    } else acc = -Math.sign(v) * (0.18 + 0.012 * v * v);
    if (v > top + 0.3) acc = Math.min(acc, -2.2);
    if (input.handbrake && v > 0) acc = Math.min(acc, -3);
    // Somebody ahead: slow firmly to them, whatever the feet do.
    if (v > cap) acc = Math.min(acc, -Math.min(6, 2 + (v - cap) * 4));
    // Hills: a gentle pull, so the harbour slope can be coasted down.
    acc -= 9.8 * Math.sin(this.pitch) * 0.7;
    let next = v + acc * dt;
    const pushing = (t > 0.05 && v >= -0.05) || (t < -0.05 && v <= 0.05);
    if (!pushing && Math.sign(next) !== Math.sign(v) && v !== 0) next = 0;
    if (Math.abs(next) < 0.02 && Math.abs(t) < 0.05) next = 0;
    this.speed = next;

    // Steering: generous when slow, softer when quick, and it eases to where it is asked.
    const lock = Math.min(MAX_STEER, Math.atan((BIKE_WHEELBASE * GRIP) / Math.max(next * next, 1e-3)));
    this.steer = damp(this.steer, clamp(input.steer, -1, 1) * lock, 7, dt);
    this.yawRate = (-next * Math.tan(this.steer)) / BIKE_WHEELBASE;
    // Nearly still, a foot on the ground shuffles the bike round on the spot.
    if (Math.abs(next) < 0.4) this.yawRate -= clamp(input.steer, -1, 1) * 0.7 * (1 - Math.abs(next) / 0.4);
    this.yaw += this.yawRate * dt;
    // Lean balances the turn: tan(lean) = v·ω / g, toward the inside.
    const want = clamp(Math.atan((next * -this.yawRate) / 9.8), -0.45, 0.45);
    this.lean = damp(this.lean, want, 6, dt);

    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    this.x += fx * next * dt;
    this.z += fz * next * dt;
    this.travelled += next * dt;
    if (this.pedalling) this.crank += (next * dt * Math.PI * 2) / GEAR;
    this.collide(fx, fz);
    this.settle(dt);
  }

  /** Push the wheels out of walls and kerbside things; the speed into them goes. */
  private collide(fx: number, fz: number): void {
    if (!this.world) return;
    const p = this.p;
    for (const u of PROBES) {
      const r = u === 0 ? 0.26 : 0.22;
      p.x = this.x + fx * u;
      p.z = this.z + fz * u;
      const cx = p.x;
      const cz = p.z;
      if (!this.world.resolve(p, r)) continue;
      const dx = p.x - cx;
      const dz = p.z - cz;
      const d = Math.hypot(dx, dz);
      if (d < 1e-6) continue;
      this.x += dx;
      this.z += dz;
      const into = -(fx * dx + fz * dz) / d;
      if (into * Math.sign(this.speed) > 0.2) {
        this.contact = Math.max(this.contact, Math.abs(this.speed));
        // Head on stops it; a glancing touch turns it along the wall and keeps a little speed.
        this.speed *= clamp(1 - Math.abs(into), 0, 0.6);
        // Turn away from the wall: a push toward the right turns the front right.
        const side = (-fz * dx + fx * dz) / d;
        this.yaw -= clamp(side * 0.25, -0.12, 0.12) * Math.sign(this.speed || 1);
      }
    }
  }

  /** Wheels follow the ground; the saddle feels kerbs on a soft spring. */
  private settle(dt: number, snap = false): void {
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const a = BIKE_WHEELBASE / 2;
    const hf = this.ground.height(this.x + fx * a, this.z + fz * a);
    const hr = this.ground.height(this.x - fx * a, this.z - fz * a);
    const mid = (hf + hr) / 2;
    if (!snap) {
      const step = Math.max(Math.abs(hf - this.hf.h), Math.abs(hr - this.hr.h));
      if (step > 0.04) {
        this.bounceVel -= Math.min(step, 0.15) * 6;
        // Up a kerb costs a little speed; down one hardly any.
        if (hf - this.hf.h > 0.04 || hr - this.hr.h > 0.04) this.speed *= 0.93;
      }
      this.bounceVel += (-14 * 14 * this.bounce - 2 * 0.5 * 14 * this.bounceVel) * dt;
      this.bounce += this.bounceVel * dt;
    }
    this.hf.h = hf;
    this.hr.h = hr;
    this.y = mid;
    this.pitch = Math.atan2(hf - hr, BIKE_WHEELBASE);
  }
}
