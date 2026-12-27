import { clamp, damp } from '../character/clips';
import type { Drive } from '../play/vehicle';
import type { Blocker, CollisionWorld } from '../world/collision';

/**
 * How a car moves, with nothing about how it looks. Arcade-realistic: a bicycle model
 * with a little tyre slip, springs that feel kerbs and slopes, and a capsule-and-corners
 * body that slides along walls. Pure, so it can be tested without a browser.
 */
export interface CarSize { length: number; width: number; wheelBase: number; track: number }

/** The land the car drives on. */
export interface Terrain {
  height(x: number, z: number): number;
  /** Off the tarmac and the town's paving: grass, fields, sand. */
  rough(x: number, z: number): boolean;
  /** Extra places only cars may not go, such as the pier: push a circle out and say whether it moved. */
  keepOut?(p: { x: number; z: number }, radius: number): boolean;
  /**
   * How soft the ground is, 0 (firm) to 1 (loose dune sand). Where it is above 0 the car is on
   * sand: top speed `SOFT_TOP`, drag that grows with softness and with climbing, tyres that can
   * only push or hold so much (so a steep face is taken on momentum or not at all, and a car
   * that runs out of speed rolls back down gently), a slow slide down side slopes steeper than
   * 25 degrees, and a soft hop over a crest taken fast. Left out: none of this exists.
   */
  soft?(x: number, z: number): number;
  /** Air let out of the tyres: they float better, so less drag and a little more push on soft ground. */
  aired?: () => boolean;
}

/** Something the car touched this step. */
export interface Contact { speed: number; nx: number; nz: number; x: number; z: number }

export const TOP_SPEED = 17;
export const ROUGH_SPEED = 6;
const REVERSE_SPEED = 5;
/** Top speed on soft ground, whatever `rough` says. */
export const SOFT_TOP = 11;
/** The steepest side slope tyres hold on soft ground, radians (25 degrees). */
export const SLIDE_SLOPE = (25 * Math.PI) / 180;
/** The fastest a car rolls back down a soft slope it failed to climb, m/s. */
export const ROLL_BACK = 4;
/** Over a crest faster than this, on soft ground, the nose lifts. */
export const CREST_SPEED = 9;
/** Sideways grip the steering may use, m/s², so fast steering is gentle by itself. */
const GRIP = 7;
const MAX_STEER = 0.6;

/** A second-order spring: bouncy enough to feel a kerb, damped enough to settle at once. */
class Spring {
  v = 0;
  vel = 0;
  constructor(private readonly w: number, private readonly z: number) {}
  step(target: number, dt: number): number {
    const a = this.w * this.w * (target - this.v) - 2 * this.z * this.w * this.vel;
    this.vel += a * dt;
    this.v += this.vel * dt;
    return this.v;
  }
  set(v: number): void { this.v = v; this.vel = 0; }
}

export class CarPhysics {
  x = 0;
  z = 0;
  yaw = 0;
  /** World velocity. */
  vx = 0;
  vz = 0;
  /** Road-wheel angle, radians, positive to the right. */
  steer = 0;
  /** Forward acceleration last step, for brake lights and pitch. */
  accel = 0;
  yawRate = 0;
  /** Ground height under the middle and the tilt of the ground under the wheels. */
  y = 0;
  groundPitch = 0;
  groundRoll = 0;
  /** Body motion on its springs: bounce in metres, pitch nose-up and roll right-side-down, radians. */
  readonly bounce = new Spring(13, 0.42);
  readonly pitch = new Spring(10, 0.5);
  readonly roll = new Spring(9, 0.5);
  /** Metres the wheels rolled, for turning them. */
  travelled = 0;
  /** Largest impact this step, or null. */
  contact: Contact | null = null;
  /** True while the car is being eased out of a spot it was stuck in. */
  freeing = false;
  /** Softness of the ground under the car right now, 0 where the terrain has none. */
  soft = 0;
  /** How hard the driven wheels spin without gripping, 0..1: for the plume, the hiss and the wheels. */
  spin = 0;
  /** Sideways slide down a slope, m/s, positive to the right. */
  slide = 0;
  /** Seconds left of the nose-up hop over a crest. */
  air = 0;
  private lastPitch = 0;
  private crest = 0;
  readonly wheels = [0, 0, 0, 0];
  private stuckFor = 0;
  private anchorX = 0;
  private anchorZ = 0;
  private glide: { x: number; z: number; yaw: number; fx: number; fz: number; fyaw: number; t: number } | null = null;
  /** Lever and radius of each circle that stands for the body: a capsule plus the four corners. */
  private readonly circles: { u: number; s: number; r: number }[];

  constructor(readonly size: CarSize, readonly world: CollisionWorld, readonly ground: Terrain, readonly self: Blocker | null = null) {
    const h = size.length / 2;
    const r = size.width / 2;
    const c = 0.45;
    this.circles = [
      { u: 0, s: 0, r }, { u: h - r, s: 0, r }, { u: -(h - r), s: 0, r },
      ...[-1, 1].flatMap((s) => [-1, 1].map((e) => ({ u: e * (h - c), s: s * (r - c), r: c }))),
    ];
  }

  /** Signed speed along the bonnet, m/s. */
  get speed(): number { return this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw); }

  place(x: number, z: number, yaw: number): void {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.vx = this.vz = this.steer = this.accel = this.yawRate = 0;
    this.soft = this.spin = this.slide = this.air = this.crest = 0;
    this.glide = null;
    this.freeing = false;
    this.stuckFor = 0;
    this.anchorX = x;
    this.anchorZ = z;
    this.settle(0, true);
    this.syncSelf();
  }

  /**
   * One step. `cap` and `capBack` are the most speed allowed forward and backward, e.g.
   * for a person in the way: the car brakes firmly to them whatever the input says.
   */
  step(dt: number, input: Drive, cap = Infinity, capBack = Infinity): void {
    this.contact = null;
    if (dt <= 0) return;
    if (this.glide) { this.easeFree(dt); return; }
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const rx = -fz;
    const rz = fx;
    let fwd = this.vx * fx + this.vz * fz;
    let lat = this.vx * rx + this.vz * rz;
    const v = Math.abs(fwd);
    const rough = this.ground.rough(this.x, this.z);
    // Soft ground is only asked about where the terrain has any; a town's car never enters these branches.
    const soft = this.ground.soft ? clamp(this.ground.soft(this.x, this.z), 0, 1) : 0;
    this.soft = soft;
    const float = soft > 0 && this.ground.aired?.() ? 0.6 : 1;
    const top = soft > 0 ? SOFT_TOP : rough ? ROUGH_SPEED : TOP_SPEED;

    // Steering: the lock the tyres can hold shrinks with speed, and the wheel eases there.
    const lock = Math.min(MAX_STEER, Math.atan((this.size.wheelBase * GRIP) / Math.max(v * v, 1e-3)));
    const want = clamp(input.steer, -1, 1) * lock;
    this.steer = damp(this.steer, want, Math.abs(want) < Math.abs(this.steer) ? 9 : 6, dt);

    const t = clamp(input.throttle, -1, 1);
    let acc: number;
    // On sand the engine pulls past the top speed it will reach, since the drag takes the rest.
    const reach = soft > 0 ? top * 1.25 : top;
    if (t > 0.05) acc = fwd < -0.3 ? 9 * t : 4.4 * t * clamp(1 - fwd / reach, -1, 1) + (fwd < 3 ? 1.2 * t : 0);
    else if (t < -0.05) acc = fwd > 0.3 ? 9 * t : 3 * t * clamp(1 + fwd / REVERSE_SPEED, 0, 1);
    else acc = -Math.sign(fwd) * (0.9 + 0.022 * fwd * fwd + (rough ? 1.5 : 0));
    if (fwd > top + 0.3) acc = Math.min(acc, -3.2);
    if (input.handbrake) acc -= Math.sign(fwd) * 4;
    if (soft > 0) acc = this.onSoft(acc, t, fwd, soft, float, dt);
    // Hills pull the car back; tilt of the ground along the bonnet.
    acc -= 9.8 * Math.sin(this.groundPitch) * 0.85;
    // Someone in the way: brake firmly whatever the foot does.
    if (fwd > cap) acc = Math.min(acc, -Math.min(10, 3 + (fwd - cap) * 5));
    if (-fwd > capBack) acc = Math.max(acc, Math.min(10, 3 + (-fwd - capBack) * 5));
    const before = fwd;
    fwd += acc * dt;
    // Braking and rolling stop at zero rather than driving the other way in the same step.
    const pushing = (t > 0.05 && before >= -0.3) || (t < -0.05 && before <= 0.3);
    if (!pushing && Math.sign(fwd) !== Math.sign(before) && before !== 0) fwd = 0;
    if (Math.abs(fwd) < 0.02 && Math.abs(t) < 0.05) fwd = 0;
    this.accel = (fwd - before) / dt;

    // Tyres pull the sideways slip back; the handbrake lets the tail go a little.
    const grip = input.handbrake && v > 3 ? 2.2 : soft > 0 ? 6 - 2.5 * soft : rough ? 6 : 11;
    if (soft > 0) {
      // Across a slope too steep for sand to hold, the whole car creeps downhill. Left side high slides it right.
      const tilt = Math.abs(this.groundRoll);
      if (tilt > SLIDE_SLOPE) lat += Math.sign(this.groundRoll) * 9.8 * (Math.sin(tilt) - Math.sin(SLIDE_SLOPE)) * 1.6 * soft * dt;
      this.slide = lat;
    }
    lat *= Math.exp(-grip * dt);
    this.yawRate = (-fwd * Math.tan(this.steer)) / this.size.wheelBase * (input.handbrake && v > 3 ? 1.3 : 1);
    this.yaw += this.yawRate * dt;
    // Velocity keeps the old heading's frame, so the turn takes hold through the grip.
    this.vx = fx * fwd + rx * lat;
    this.vz = fz * fwd + rz * lat;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.travelled += fwd * dt;

    this.collide();
    this.settle(dt);
    this.unstick(dt, Math.abs(t) > 0.3 ? Math.sign(t) : 0);
    this.syncSelf();
  }

  /**
   * What soft ground does to the push along the bonnet. Drag fades to nothing at a standstill,
   * so it never holds the car on a slope; the tyres can push and hold only so much, so a face
   * steeper than they can climb is taken on the speed brought to it, and the car that runs out
   * rolls back no faster than `ROLL_BACK`. Never stuck: on the flat there is always push left.
   */
  private onSoft(acc: number, t: number, fwd: number, soft: number, float: number, dt: number): number {
    const sin = Math.sin(this.groundPitch);
    const climbing = Math.max(sin * Math.sign(fwd || t), 0);
    const moving = Math.min(Math.abs(fwd) / 2, 1);
    const drag = ((0.3 + 0.7 * soft) + 0.6 * soft * climbing) * float * moving;
    // What the tyres can put down, less on a slope and a little more with soft tyres.
    const hold = (5 - 1.6 * soft) * (float < 1 ? 1.12 : 1) * Math.cos(this.groundPitch);
    const asked = acc;
    let out = clamp(acc, -hold, hold);
    // Wheels that are asked for more than the sand gives, while the car hardly moves or slips back, spin.
    const spinning = Math.abs(t) > 0.3 && Math.abs(asked) > hold + 0.2 && fwd * Math.sign(t) < 1.2;
    this.spin = damp(this.spin, spinning ? 1 : 0, spinning ? 6 : 4, dt);
    if (this.spin > 0.02) this.travelled += Math.sign(t || 1) * this.spin * 5 * dt;
    out -= Math.sign(fwd) * drag;
    // Rolling back down a face it could not climb: held to a walking pace, whatever the feet do.
    const downhill = -Math.sign(sin) * fwd;
    if (Math.abs(sin) > 0.1 && downhill > ROLL_BACK) out += Math.sign(sin) * Math.min(6, (downhill - ROLL_BACK) * 4 + 9.8 * Math.abs(sin) * 0.85);
    return out;
  }

  /** Push every circle of the body out of the world; slide along, soften, never stick. */
  private collide(): void {
    if (this.self) this.self.enabled = false;
    const p = { x: 0, z: 0 };
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const c of this.circles) {
        const fx = Math.sin(this.yaw);
        const fz = Math.cos(this.yaw);
        const cx = this.x + fx * c.u - fz * c.s;
        const cz = this.z + fz * c.u + fx * c.s;
        p.x = cx;
        p.z = cz;
        const hit = this.world.resolve(p, c.r);
        if (!(this.ground.keepOut?.(p, c.r) ?? false) && !hit) continue;
        const dx = p.x - cx;
        const dz = p.z - cz;
        const d = Math.hypot(dx, dz);
        if (d < 1e-6) continue;
        moved = true;
        this.x += dx;
        this.z += dz;
        // A push off-centre turns the car a little, so it swings along a wall.
        if (Math.abs(c.u) > 0.2) this.yaw += clamp((-(dx * -fz + dz * fx) / c.u) * 0.35, -0.08, 0.08);
        const nx = dx / d;
        const nz = dz / d;
        const vn = this.vx * nx + this.vz * nz;
        if (vn < 0) {
          // A soft bump: the speed into the wall goes, a little comes back, the rest slides on.
          this.vx -= nx * vn * 1.12;
          this.vz -= nz * vn * 1.12;
          this.vx *= 0.94;
          this.vz *= 0.94;
          if (!this.contact || -vn > this.contact.speed) this.contact = { speed: -vn, nx, nz, x: cx - nx * c.r, z: cz - nz * c.r };
        }
      }
      if (!moved) break;
    }
    if (this.self) this.self.enabled = true;
  }

  /** Read the ground under the four wheels and let the body follow it on springs. */
  private settle(dt: number, snap = false): void {
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const a = this.size.wheelBase / 2;
    const s = this.size.track / 2;
    const w = this.wheels;
    let rise = 0;
    // Front left, front right, rear left, rear right. Left is +X at yaw 0.
    for (let i = 0; i < 4; i++) {
      const u = i < 2 ? a : -a;
      const side = i % 2 === 0 ? s : -s;
      const h = this.ground.height(this.x + fx * u + fz * side, this.z + fz * u - fx * side);
      rise = Math.max(rise, h - w[i]);
      w[i] = h;
    }
    const mid = (w[0] + w[1] + w[2] + w[3]) / 4;
    const pitch = Math.atan2((w[0] + w[1] - w[2] - w[3]) / 2, a * 2);
    const roll = Math.atan2((w[0] + w[2] - w[1] - w[3]) / 2, s * 2);
    if (snap) {
      this.y = mid;
      this.groundPitch = pitch;
      this.groundRoll = roll;
      this.bounce.set(0);
      this.pitch.set(0);
      this.roll.set(0);
      return;
    }
    // The wheels follow the ground at once; the body catches up on its springs.
    const step = mid - this.y;
    this.y = mid;
    this.groundPitch = damp(this.groundPitch, pitch, 30, dt);
    this.groundRoll = damp(this.groundRoll, roll, 30, dt);
    if (Math.abs(step) > 0.04) {
      this.bounce.v -= clamp(step, -0.15, 0.15) * 0.8;
      this.pitch.vel += 0.5 * Math.sign(this.speed) * Math.sign(step);
    }
    if (rise > 0.05) {
      // Climbing a kerb costs a little speed.
      const k = 1 - Math.min(rise, 0.15) * 0.6;
      this.vx *= k;
      this.vz *= k;
    }
    const sideways = this.speed * -this.yawRate;
    if (this.soft > 0) {
      // Over a crest at speed the ground falls away under the nose: it lifts for a third of a second and lands soft.
      this.crest = Math.max(0, this.crest - dt * 0.5) + Math.max(0, this.lastPitch - pitch);
      if (this.air <= 0 && this.crest > 0.14 && this.speed > CREST_SPEED) { this.air = 0.33; this.crest = 0; this.bounce.vel += 0.5; }
    }
    this.lastPitch = pitch;
    this.air = Math.max(0, this.air - dt);
    this.bounce.step(0, dt);
    this.pitch.step(clamp(this.accel * 0.0065, -0.05, 0.03) + (this.air > 0 ? 0.07 : 0), dt);
    this.roll.step(clamp(-sideways * 0.011, -0.06, 0.06), dt);
  }

  /** After 3 s of pushing without getting anywhere, ease the car to the nearest free spot. */
  private unstick(dt: number, pushing: number): void {
    if (Math.hypot(this.x - this.anchorX, this.z - this.anchorZ) > 0.6 || !pushing) {
      this.anchorX = this.x;
      this.anchorZ = this.z;
      this.stuckFor = 0;
      return;
    }
    this.stuckFor += dt;
    if (this.stuckFor < 3) return;
    this.stuckFor = 0;
    const spot = this.freeSpot(pushing);
    if (spot) this.glide = { x: this.x, z: this.z, yaw: this.yaw, fx: spot.x, fz: spot.z, fyaw: spot.yaw, t: 0 };
  }

  /** Whether the whole body fits here. */
  fits(x: number, z: number, yaw: number): boolean {
    if (this.self) this.self.enabled = false;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    let ok = true;
    const p = { x: 0, z: 0 };
    for (const c of this.circles) {
      p.x = x + fx * c.u - fz * c.s;
      p.z = z + fz * c.u + fx * c.s;
      if (!this.world.isFree(p.x, p.z, c.r + 0.05) || this.ground.keepOut?.(p, c.r)) { ok = false; break; }
    }
    if (this.self) this.self.enabled = true;
    return ok;
  }

  /**
   * The nearest pose the body fits in, trying the same heading and then turned ones. With a
   * direction, the way that direction must be open too, or the car would only wedge again.
   */
  freeSpot(dir = 0): { x: number; z: number; yaw: number } | null {
    for (let r = 0.5; r <= 9; r += 0.5) {
      for (const turn of [0, 0.4, -0.4, Math.PI / 2, -Math.PI / 2]) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const x = this.x + Math.cos(a) * r;
          const z = this.z + Math.sin(a) * r;
          const y = this.yaw + turn;
          const ahead = dir * 2.5;
          if (this.fits(x, z, y) && (dir === 0 || this.fits(x + Math.sin(y) * ahead, z + Math.cos(y) * ahead, y))) return { x, z, yaw: y };
        }
      }
    }
    return null;
  }

  private easeFree(dt: number): void {
    const g = this.glide!;
    g.t = Math.min(g.t + dt / 0.9, 1);
    const k = g.t * g.t * (3 - 2 * g.t);
    this.freeing = true;
    this.x = g.x + (g.fx - g.x) * k;
    this.z = g.z + (g.fz - g.z) * k;
    this.yaw = g.yaw + (g.fyaw - g.yaw) * k;
    this.vx = this.vz = 0;
    this.settle(dt);
    this.syncSelf();
    if (g.t >= 1) { this.glide = null; this.freeing = false; this.anchorX = this.x; this.anchorZ = this.z; }
  }

  private syncSelf(): void {
    if (!this.self) return;
    this.self.x = this.x;
    this.self.z = this.z;
    this.self.yaw = this.yaw;
  }
}
