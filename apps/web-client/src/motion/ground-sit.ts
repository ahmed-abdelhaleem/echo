import { Vector3 } from 'three';
import { clamp, minJerk } from '../character/clips';
import { FINGERS } from '../character/hands';
import type { Person } from '../character/person';
import { Carriage, measure, SIDES, type Build } from './carriage';
import type { Marks } from './types';

/** How she sits on the ground: cross-legged by a fire, legs out on the sand, or lying back to look at the stars. */
export type GroundPose = 'cross' | 'legs-out' | 'lie-back';

type V3 = readonly [number, number, number];

/**
 * A pose on the ground in the heading's frame, untipped: out from the midline (mirrored per
 * side; negative crosses over), height over the ground, forward of where she sat down.
 */
interface Shape {
  /** Pelvis over the ground, and forward of the spot. */
  hip: number;
  ahead: number;
  /** Whole-body tip (see `Seat.tilt`) and the spine's own bend on top. */
  pitch: number;
  lean: number;
  feet: readonly [V3, V3];
  knees: readonly [V3, V3];
  point: number;
  /** Palms on the ground or the knees, and how much they hold the arms (0 lets them hang). */
  hands: readonly [V3, V3];
  along: V3;
  face: V3;
  grip: number;
}

// The ankle's own height over the floor is added to every foot height below.
const STAND: Shape = { hip: 0, ahead: 0, pitch: 0, lean: 0, feet: [[0.1, 0, 0], [0.1, 0, 0]], knees: [[0, 0.3, 1], [0, 0.3, 1]], point: 0, hands: [[0.25, 0.8, 0], [0.25, 0.8, 0]], along: [0, -1, 0], face: [-1, 0, 0], grip: 0 };
const CROUCH: Shape = { hip: 0.5, ahead: -0.04, pitch: 0.42, lean: 0.22, feet: [[0.14, 0, 0.04], [0.14, 0, 0.04]], knees: [[0.5, 0.3, 1], [0.5, 0.3, 1]], point: 0.15, hands: [[0.28, 0.06, -0.1], [0.28, 0.06, -0.1]], along: [0.3, 0, -1], face: [0, -1, 0], grip: 0.8 };
const CROSS: Shape = { hip: 0.14, ahead: 0, pitch: 0.06, lean: 0.2, feet: [[-0.2, -0.03, 0.3], [-0.17, -0.03, 0.19]], knees: [[1, 0.55, 0.45], [1, 0.55, 0.45]], point: 0.35, hands: [[0.3, 0.2, 0.27], [0.3, 0.2, 0.27]], along: [-0.2, 0, 1], face: [0, -1, 0], grip: 1 };
const LEGS_OUT: Shape = { hip: 0.13, ahead: 0, pitch: -0.24, lean: 0.12, feet: [[0.12, 0, 0.76], [0.16, 0, 0.66]], knees: [[0.1, 1, 0.2], [0.1, 1, 0.2]], point: 0.55, hands: [[0.22, 0.03, -0.3], [0.22, 0.03, -0.3]], along: [0.3, 0, -1], face: [0, -1, 0], grip: 1 };
const ELBOWS: Shape = { hip: 0.12, ahead: 0, pitch: -0.95, lean: 0.25, feet: [[0.13, 0, 0.5], [0.16, 0, 0.44]], knees: [[0.1, 1, 0.2], [0.1, 1, 0.2]], point: 0.2, hands: [[0.2, 0.03, -0.42], [0.2, 0.03, -0.42]], along: [0.2, 0, 1], face: [0, -1, 0], grip: 1 };
const LIE: Shape = { hip: 0.11, ahead: 0, pitch: -1.52, lean: 0.0, feet: [[0.13, 0, 0.44], [0.17, 0, 0.38]], knees: [[0.1, 1, 0.25], [0.12, 1, 0.25]], point: 0.15, hands: [[0.42, 0.04, -0.3], [0.42, 0.04, -0.3]], along: [1, 0, -0.3], face: [0, -1, 0], grip: 0.9 };
const KNEEL: Shape = { hip: 0.36, ahead: 0.06, pitch: 0.7, lean: 0.25, feet: [[0.13, 0, -0.02], [0.13, 0, -0.02]], knees: [[0.2, 0.2, 1], [0.2, 0.2, 1]], point: 0.4, hands: [[0.2, 0.03, 0.38], [0.2, 0.03, 0.38]], along: [0, 0, 1], face: [0, -1, 0], grip: 1 };
const RISE: Shape = { hip: 0.62, ahead: 0.02, pitch: 0.4, lean: 0.2, feet: [[0.12, 0, 0], [0.12, 0, 0]], knees: [[0.2, 0.3, 1], [0.2, 0.3, 1]], point: 0.1, hands: [[0.25, 0.45, 0.2], [0.25, 0.45, 0.2]], along: [0, -1, 0.3], face: [-1, 0, 0], grip: 0 };

/** Each way down and up as keyed shapes, times in seconds. */
const DOWN: Record<GroundPose, readonly (readonly [number, Shape])[]> = {
  cross: [[0, STAND], [0.65, CROUCH], [1.5, CROSS]],
  'legs-out': [[0, STAND], [0.65, CROUCH], [1.5, LEGS_OUT]],
  'lie-back': [[0, STAND], [0.65, CROUCH], [1.4, LEGS_OUT], [2.1, ELBOWS], [2.9, LIE]],
};
const UP: Record<GroundPose, readonly (readonly [number, Shape])[]> = {
  cross: [[0, CROSS], [0.8, KNEEL], [1.35, RISE], [1.9, STAND]],
  'legs-out': [[0, LEGS_OUT], [0.8, KNEEL], [1.35, RISE], [1.9, STAND]],
  'lie-back': [[0, LIE], [0.8, ELBOWS], [1.5, LEGS_OUT], [2.3, KNEEL], [2.85, RISE], [3.4, STAND]],
};

/**
 * Sitting or lying on the ground, which no chair clip can do: the body is carried by a `Seat`
 * through keyed shapes, down by way of a crouch and a hand to the ground, up by way of the
 * knees. Call `update(dt)` every frame while `busy`; move the walking keys to `stand()`.
 */
export class GroundSit {
  readonly carriage: Carriage;
  readonly build: Build;
  /** 'down' while sitting down, 'sat' once there, 'up' while getting up, 'off' when stood. */
  state: 'off' | 'down' | 'sat' | 'up' = 'off';
  pose: GroundPose = 'cross';
  private time = 0;
  private readonly spot = new Vector3();
  private yaw = 0;
  private readonly shape: { -readonly [K in keyof Shape]: Shape[K] extends number ? number : Shape[K] } = { ...STAND };
  private readonly v = new Vector3();
  private readonly f = new Vector3();
  private readonly n = new Vector3();
  private readonly e = new Vector3();
  private readonly look = new Vector3();

  constructor(readonly person: Person, readonly ground: (x: number, z: number) => number, readonly marks?: Marks) {
    this.build = measure(person);
    this.carriage = new Carriage(person, this.build, 0.25);
  }

  get busy(): boolean { return this.state !== 'off'; }

  /** Sit down where she stands, facing `yaw`. */
  sit(pose: GroundPose, yaw = this.person.yaw): void {
    this.pose = pose;
    this.spot.copy(this.person.position);
    this.yaw = yaw;
    this.time = 0;
    this.state = 'down';
    this.apply(0);
    this.person.seat = this.carriage.seat;
    this.person.speed = 0;
  }

  /** Get up again, the way people do from the ground. */
  stand(): void {
    if (this.state === 'down' || this.state === 'sat') { this.state = 'up'; this.time = 0; }
  }

  update(dt: number): void {
    if (this.state === 'off') return;
    this.time += dt;
    const keys = this.state === 'up' ? UP[this.pose] : DOWN[this.pose];
    const end = keys[keys.length - 1][0];
    if (this.state === 'down' && this.time >= end) {
      this.state = 'sat';
      this.marks?.(this.spot.x, this.spot.z, 'sit', this.yaw);
    }
    if (this.state === 'up' && this.time >= end) { this.release(); return; }
    this.apply(dt);
  }

  /** Give the body back standing where she sat, at once. */
  release(): void {
    if (this.state === 'off') return;
    this.state = 'off';
    const p = this.person;
    p.place(this.spot.x, this.spot.z, this.yaw);
    p.seat = null;
    p.lookTarget = null;
    p.lean = 0;
    this.carriage.freeArms();
  }

  /** The shape at this moment of the way down, sitting, or up. */
  private current(): Shape {
    const keys = this.state === 'up' ? UP[this.pose] : DOWN[this.pose];
    const t = this.state === 'sat' ? Infinity : this.time;
    let i = 0;
    while (i < keys.length - 1 && keys[i + 1][0] <= t) i++;
    if (i >= keys.length - 1) return keys[keys.length - 1][1];
    const [t0, a] = keys[i];
    const [t1, b] = keys[i + 1];
    const k = minJerk(clamp((t - t0) / (t1 - t0), 0, 1));
    const s = this.shape;
    const mix = (x: number, y: number): number => x + (y - x) * k;
    const v3 = (x: V3, y: V3): V3 => [mix(x[0], y[0]), mix(x[1], y[1]), mix(x[2], y[2])];
    s.hip = mix(a.hip || this.build.hip, b.hip || this.build.hip);
    s.ahead = mix(a.ahead, b.ahead);
    s.pitch = mix(a.pitch, b.pitch);
    s.lean = mix(a.lean, b.lean);
    s.feet = [v3(a.feet[0], b.feet[0]), v3(a.feet[1], b.feet[1])];
    s.knees = [v3(a.knees[0], b.knees[0]), v3(a.knees[1], b.knees[1])];
    s.point = mix(a.point, b.point);
    s.hands = [v3(a.hands[0], b.hands[0]), v3(a.hands[1], b.hands[1])];
    s.along = v3(a.along, b.along);
    s.face = v3(a.face, b.face);
    s.grip = mix(a.grip, b.grip);
    return s;
  }

  private apply(dt: number): void {
    void dt;
    const s = this.current();
    const hipH = s.hip || this.build.hip;
    const c = this.carriage;
    const p = this.person;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const g = this.ground(this.spot.x, this.spot.z);
    // A point in the heading's frame: `out` to the given side, `h` over the ground, `fwd` ahead.
    const at = (out: Vector3, side: 'L' | 'R', o: number, h: number, fwd: number): Vector3 => {
      const sign = side === 'L' ? 1 : -1;
      const x = this.spot.x + cos * o * sign + sin * fwd;
      const z = this.spot.z - sin * o * sign + cos * fwd;
      return out.set(x, this.ground(x, z) + h, z);
    };
    const dir = (out: Vector3, side: 'L' | 'R', d: V3): Vector3 => {
      const sign = side === 'L' ? 1 : -1;
      return out.set(cos * d[0] * sign + sin * d[2], d[1], -sin * d[0] * sign + cos * d[2]);
    };
    c.orient(this.spot.x + sin * s.ahead, g + hipH, this.spot.z + cos * s.ahead, this.yaw, s.pitch, 0);
    p.lean = s.lean;
    SIDES.forEach((side, i) => {
      at(this.v, side, s.feet[i][0], s.feet[i][1] + this.build.ankle, s.feet[i][2]);
      dir(this.e, side, s.knees[i]);
      c.footWorld(side, this.v, this.e, s.point);
      if (s.grip > 0.01) {
        at(this.v, side, s.hands[i][0], s.hands[i][1], s.hands[i][2]);
        dir(this.f, side, s.along);
        dir(this.n, side, s.face);
        dir(this.e, side, [1, -0.3, -0.5]);
        c.palmWorld(side, s.grip, this.v, this.f, this.n, this.e, FINGERS.open, 0.7);
      } else {
        const arm = p.arms[side];
        arm.weight = 0;
        arm.fingerWeight = 0;
        arm.pole = undefined;
      }
    });
    // Lying back she looks up at the sky; sitting, out ahead and a little down.
    p.headPosition(this.look);
    const up = clamp(-s.pitch / 1.5, 0, 1);
    this.look.x += sin * 4 * (1 - up);
    this.look.z += cos * 4 * (1 - up);
    this.look.y += -0.6 * (1 - up) + 5 * up;
    p.lookTarget = this.look;
    p.lookStrength = 1;
  }
}
