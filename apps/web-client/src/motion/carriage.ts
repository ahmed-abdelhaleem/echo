import { Matrix4, Quaternion, Vector3 } from 'three';
import { FINGERS, type FingerPose } from '../character/hands';
import { TRUNK_SHARE, type Person, type Seat } from '../character/person';

/** The two sides, left first, as the body's bones name them. */
export const SIDES = ['L', 'R'] as const;
export type Side = (typeof SIDES)[number];

/** Measurements of one body, taken standing, that every pose description is scaled by. */
export interface Build {
  /** Height of the pelvis over the floor, standing. */
  hip: number;
  /** Shoulder joint from the pelvis: out to the side, up the body, forward (to the chest side). */
  shoulder: { out: number; up: number; fwd: number };
  /** Hip joint from the pelvis, out to the side. */
  hipOut: number;
  /** Hip joint to ankle, leg straight. */
  leg: number;
  /** Ankle over the floor, standing. */
  ankle: number;
  arm: number;
  /** The spine's three joints, the left collarbone's root and the head's joint, from the pelvis; see `Person.rest`. */
  spine: readonly { up: number; fwd: number }[];
  collar: { out: number; up: number; fwd: number };
  head: { up: number; fwd: number };
}

/** Measurements of a body at rest; see `Person.rest`. */
export function measure(person: Person): Build {
  const r = person.rest;
  return { hip: r.hip, shoulder: { ...r.shoulder }, hipOut: r.hipOut, leg: r.leg, ankle: r.ankle, arm: person.armLength, spine: r.spine.map((j) => ({ ...j })), collar: { ...r.collar }, head: { ...r.head } };
}

const UP = new Vector3(0, 1, 0);
const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);
const AXIS_Z = new Vector3(0, 0, 1);

/**
 * A carried `Seat` and the arm targets that go with it, filled in from a small description
 * in the body's own frame. Everything a motion says is relative to the pelvis, in metres
 * along three axes that tip and roll with the body:
 *
 * - `out`: away from the body's midline on the side in question (mirrored per side),
 * - `up`: along the body toward the head,
 * - `fwd`: out of the chest (toward the floor for a swimmer face down).
 *
 * The motion calls `orient()` once a frame with the pelvis, heading, pitch and roll, then
 * `foot()`, `arm()` and the like, and `person.seat = carriage.seat` while it holds the body.
 */
export class Carriage {
  readonly seat: Seat;
  /** Pelvis axes in the world for the current orientation. */
  readonly up = new Vector3(0, 1, 0);
  readonly fwd = new Vector3(0, 0, 1);
  readonly left = new Vector3(1, 0, 0);
  /** The heading on the floor, untipped. */
  readonly heading = new Vector3(0, 0, 1);
  readonly tilt = new Quaternion();
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly f = new Vector3();
  private readonly n = new Vector3();
  private readonly x = new Vector3();
  private readonly e = new Vector3();
  private readonly c = new Vector3();
  /** How the trunk's bend turns the chest, and each of the three spine joints on the way, in the pelvis's frame. */
  private readonly chestQ = new Quaternion();
  private readonly jointQ = [new Quaternion(), new Quaternion(), new Quaternion()];
  private readonly joint = [new Vector3(), new Vector3(), new Vector3()];
  private readonly qa = new Quaternion();

  constructor(readonly person: Person, readonly build: Build, fade = 0.6) {
    this.seat = {
      hip: new Vector3(), yaw: 0, fade, carried: true,
      tilt: { pitch: 0, roll: 0 },
      feet: { L: new Vector3(), R: new Vector3() },
      knee: { L: new Vector3(0, 0, 1), R: new Vector3(0, 0, 1) },
      point: { L: 0, R: 0 },
    };
  }

  /** Where the pelvis is, which way the body heads, and how it is tipped (see `Seat.tilt`). */
  orient(x: number, y: number, z: number, yaw: number, pitch: number, roll: number): void {
    const s = this.seat;
    s.hip.set(x, y, z);
    s.yaw = yaw;
    s.tilt!.pitch = pitch;
    s.tilt!.roll = roll;
    this.heading.set(Math.sin(yaw), 0, Math.cos(yaw));
    // The person's own convention: pitch about the side-to-side axis, then roll about the heading.
    const side = this.v.crossVectors(UP, this.heading);
    this.tilt.setFromAxisAngle(this.heading, roll).multiply(this.q.setFromAxisAngle(side, pitch));
    this.up.copy(UP).applyQuaternion(this.tilt);
    this.fwd.copy(this.heading).applyQuaternion(this.tilt);
    this.left.copy(side).applyQuaternion(this.tilt);
  }

  /**
   * Curve the spine over the pelvis (see `Seat.trunk`): `bend` forward (negative arches the
   * back), `side` toward her right, `twist` the chest to her left, radians. Arms given after
   * this hang from the shoulders where the bend has put them. Call it after `orient()`.
   */
  trunk(bend: number, side = 0, twist = 0): void {
    const t = (this.seat.trunk ??= { bend: 0, side: 0, twist: 0, shrug: { L: 0, R: 0 }, reach: { L: 0, R: 0 } });
    t.bend = bend; t.side = side; t.twist = twist;
    this.chestQ.identity();
    const spine = this.build.spine;
    for (let i = 0; i < 3; i++) this.joint[i].set(0, spine[i].up, spine[i].fwd);
    for (let i = 0; i < 3; i++) {
      const a = TRUNK_SHARE[i][1];
      const q = this.jointQ[i].setFromAxisAngle(AXIS_Z, side * a).multiply(this.qa.setFromAxisAngle(AXIS_Y, twist * a)).multiply(this.qa.setFromAxisAngle(AXIS_X, bend * a));
      for (let k = i + 1; k < 3; k++) this.joint[k].sub(this.joint[i]).applyQuaternion(q).add(this.joint[i]);
      this.chestQ.premultiply(q);
    }
  }

  /** Lift one shoulder toward the ear and bring it forward round the ribs, radians at the collarbone. */
  collar(side: Side, shrug: number, reach = 0): void {
    const t = (this.seat.trunk ??= { bend: 0, side: 0, twist: 0, shrug: { L: 0, R: 0 }, reach: { L: 0, R: 0 } });
    t.shrug![side] = shrug;
    t.reach![side] = reach;
  }

  /**
   * A point that rides on the chest, given where it is on the standing body from the pelvis
   * (to her left, up, forward), in the world now, after the trunk's bend and the tilt.
   */
  chest(target: Vector3, left: number, up: number, fwd: number): Vector3 {
    const p = this.bent(target.set(left, up, fwd));
    return this.world(p).add(this.seat.hip);
  }

  /** Where the head's joint is now, in the world. */
  headAt(target: Vector3): Vector3 { return this.chest(target, 0, this.build.head.up, this.build.head.fwd); }

  /** A pelvis-frame point through the three spine joints as they are bent. */
  private bent(p: Vector3): Vector3 {
    if (!this.seat.trunk) return p;
    const spine = this.build.spine;
    for (let i = 0; i < 3; i++) {
      // Each joint turns everything above it about where the joints below have carried it.
      const rest = this.c.set(0, spine[i].up, spine[i].fwd);
      if (i === 0) p.sub(rest).applyQuaternion(this.jointQ[0]).add(rest);
      else p.sub(this.joint[i]).applyQuaternion(this.jointQ[i]).add(this.joint[i]);
    }
    return p;
  }

  /** Pelvis-frame components (left, up, forward) to a world direction. */
  private world(p: Vector3): Vector3 {
    const { x, y, z } = p;
    return p.set(0, 0, 0).addScaledVector(this.left, x).addScaledVector(this.up, y).addScaledVector(this.fwd, z);
  }

  /** A direction in the chest's frame on one side (mirrored), in the world. */
  chestDir(target: Vector3, side: Side, out: number, up: number, fwd: number): Vector3 {
    target.set(side === 'L' ? out : -out, up, fwd);
    if (this.seat.trunk) target.applyQuaternion(this.chestQ);
    return this.world(target);
  }

  /** One shoulder joint in the world, with the trunk's bend and the collarbone's lift. */
  shoulderAt(target: Vector3, side: Side, out = 0, up = 0, fwd = 0): Vector3 {
    const b = this.build;
    const s = side === 'L' ? 1 : -1;
    const t = this.seat.trunk;
    target.set((b.shoulder.out - b.collar.out) * s, b.shoulder.up - b.collar.up, b.shoulder.fwd - b.collar.fwd);
    if (t && (t.shrug![side] !== 0 || t.reach![side] !== 0)) target.applyQuaternion(this.qa.setFromAxisAngle(AXIS_Y, -t.reach![side] * s)).applyQuaternion(this.qa.setFromAxisAngle(AXIS_Z, t.shrug![side] * s));
    target.x += b.collar.out * s + out * s;
    target.y += b.collar.up + up;
    target.z += b.collar.fwd + fwd;
    return this.world(this.bent(target)).add(this.seat.hip);
  }

  /** A point in the body's frame on one side, relative to the pelvis, into `target`. */
  point(target: Vector3, side: Side, out: number, up: number, fwd: number): Vector3 {
    return this.dir(target, side, out, up, fwd).add(this.seat.hip);
  }

  /** A direction in the body's frame on one side (not normalised). */
  dir(target: Vector3, side: Side, out: number, up: number, fwd: number): Vector3 {
    const o = side === 'L' ? out : -out;
    return target.set(0, 0, 0).addScaledVector(this.left, o).addScaledVector(this.up, up).addScaledVector(this.fwd, fwd);
  }

  /** Ankle of one leg, body frame; the knee bends toward the pole; the ankle stretched by `point`. */
  foot(side: Side, out: number, up: number, fwd: number, pole: readonly [number, number, number], point: number): void {
    const s = this.seat;
    this.point(s.feet![side], side, out, up, fwd);
    this.dir(s.knee![side], side, pole[0], pole[1], pole[2]).normalize();
    s.point![side] = point;
  }

  /** Ankle of one leg in world space, with a world knee direction. */
  footWorld(side: Side, at: Vector3, pole: Vector3, point = 0): void {
    const s = this.seat;
    s.feet![side].copy(at);
    s.knee![side].copy(pole).normalize();
    s.point![side] = point;
  }

  /**
   * The palm of one hand, its centre given from that side's shoulder in the body frame,
   * fingers along `along`, the palm's face toward `face`, the elbow toward `pole` (all body
   * frame, mirrored per side).
   */
  arm(side: Side, weight: number, at: readonly [number, number, number], along: readonly [number, number, number], face: readonly [number, number, number], pole: readonly [number, number, number], fingers: FingerPose, fingerWeight = 1): void {
    // From the shoulder where the bent trunk has it, along the chest's own axes.
    const p = this.shoulderAt(this.v, side).add(this.chestDir(this.c, side, at[0], at[1], at[2]));
    this.palmWorld(side, weight, p, this.chestDir(this.f, side, along[0], along[1], along[2]), this.chestDir(this.n, side, face[0], face[1], face[2]), this.chestDir(this.e, side, pole[0], pole[1], pole[2]), fingers, fingerWeight);
  }

  /** The palm of one hand in world space. `along` and `face` need not be square to each other. */
  palmWorld(side: Side, weight: number, at: Vector3, along: Vector3, face: Vector3, pole: Vector3, fingers: FingerPose, fingerWeight = 1): void {
    const arm = this.person.arms[side];
    // Nothing else eases a carried body's fingers (the game's handling does it only for the player).
    (side === 'L' ? this.person.left : this.person.right).approach(fingers, 0.2);
    const y = this.f.copy(along).normalize();
    const z = this.n.copy(face).addScaledVector(y, -face.dot(y)).normalize();
    const x = this.x.crossVectors(y, z);
    arm.palm.makeBasis(x, y, z).setPosition(at);
    arm.weight = weight;
    arm.fingers = fingers;
    arm.fingerWeight = fingerWeight * weight;
    arm.pole ??= new Vector3();
    arm.pole.copy(pole).normalize();
    arm.together = this.together;
    // The motion puts the palm where it wants it; the wrist does not tip to make up a reach.
    arm.flex = this.flex;
  }

  /** Most the wrist may tip toward the shoulder to make a reach, radians. */
  flex = 0.2;
  /** How far the fingers close up side by side, 0..1 (see `ArmTarget.together`). */
  together = 0;

  /**
   * A direction in the level frame on one side: out from the midline, ahead along the heading,
   * and down, whatever way the body is tipped. A swimmer's hands are placed against the water,
   * not against her chest.
   */
  levelDir(target: Vector3, side: Side, out: number, ahead: number, down: number): Vector3 {
    const o = side === 'L' ? out : -out;
    // Her left is the heading turned a quarter to the left.
    return target.set(this.heading.z * o + this.heading.x * ahead, -down, -this.heading.x * o + this.heading.z * ahead);
  }

  /** Let the arms go back to the body's own swing. */
  freeArms(): void {
    for (const side of SIDES) {
      const arm = this.person.arms[side];
      arm.weight = 0;
      arm.fingerWeight = 0;
      arm.pole = undefined;
      arm.flex = undefined;
      arm.together = undefined;
      arm.fingers = FINGERS.relaxed;
      (side === 'L' ? this.person.left : this.person.right).approach(FINGERS.relaxed, 1);
    }
  }
}

/** A palm frame (fingers along +Y, palm facing +Z) as a matrix, for tests. */
export function palmOf(m: Matrix4): { at: Vector3; along: Vector3; face: Vector3 } {
  const at = new Vector3().setFromMatrixPosition(m);
  const along = new Vector3().setFromMatrixColumn(m, 1);
  const face = new Vector3().setFromMatrixColumn(m, 2);
  return { at, along, face };
}

/** Smooth 0..1 over [a, b]. */
export function ramp(p: number, a: number, b: number): number {
  const t = Math.min(Math.max((p - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * A looping track of keyframes over a phase 0..1, eased between neighbours with a
 * Catmull-Rom curve so a hand or a foot moves through its path without corners.
 */
export class Track {
  private readonly at: number[];
  private readonly values: number[][];

  /** Keys as `[phase, ...values]`, phases rising from 0 and below 1. */
  constructor(keys: readonly (readonly [number, ...number[]])[]) {
    if (keys[0]?.[0] !== 0 || keys.some((k, i) => i > 0 && !(k[0] > keys[i - 1][0] && k[0] < 1))) throw new Error('A track starts at phase 0 and rises below 1');
    this.at = keys.map((k) => k[0]);
    this.values = keys.map((k) => k.slice(1));
  }

  /** The values at phase `p` (wrapped), into `out`. */
  sample(p: number, out: number[]): number[] {
    const n = this.at.length;
    const u = p - Math.floor(p);
    let i = n - 1;
    for (let k = 0; k < n; k++) if (this.at[k] <= u) i = k;
    const j = (i + 1) % n;
    const t0 = this.at[i];
    const t1 = j === 0 ? this.at[0] + 1 : this.at[j];
    const span = t1 - t0;
    const t = span > 0 ? (u < t0 ? u + 1 - t0 : u - t0) / span : 0;
    const a = this.values[(i + n - 1) % n];
    const b = this.values[i];
    const c = this.values[j];
    const d = this.values[(j + 1) % n];
    // Neighbours' phases, unwrapped round the loop, so the tangents follow uneven spacing.
    const time = (k: number): number => this.at[((k % n) + n) % n] + Math.floor(k / n);
    const ta = time(i - 1);
    const td = time(i + 2);
    const t2 = t * t;
    const t3 = t2 * t;
    for (let k = 0; k < b.length; k++) {
      // Catmull-Rom over uneven keys, its tangents in this segment's own span; a held pose
      // (two equal keys) stays held because both its tangents are then small.
      const m1 = ((c[k] - a[k]) / Math.max(t1 - ta, 1e-6)) * span * 0.9;
      const m2 = ((d[k] - b[k]) / Math.max(td - t0, 1e-6)) * span * 0.9;
      out[k] = (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * c[k] + (t3 - t2) * m2;
    }
    return out;
  }
}
