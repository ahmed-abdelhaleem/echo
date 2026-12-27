import { Bone, Object3D, Quaternion, Vector3 } from 'three';
import { angleTo, clamp, damp, smooth } from './clips';
import { rotateWorld, solveTwoBone } from './ik';

const UP = new Vector3(0, 1, 0);

class Foot {
  readonly offset = new Vector3();
  readonly anchor = new Vector3();
  yaw = 0;
  anchorYaw = 0;
  locked = false;
  step = -1;
  readonly stepFrom = new Vector3();
  stepYawFrom = 0;
  lift = 0;
  readonly ankle = new Vector3();
  /** Where the ankle should end up this frame. */
  readonly goal = new Vector3();
  /** Longest hip-to-ankle distance this leg can hold without straightening fully. */
  readonly length: number;
  readonly toe = new Vector3();
  heading = 0;
  readonly pole = new Vector3();
  /** World-space slip of a planted toe this frame, for tests. */
  slip = 0;
  private readonly lastToe = new Vector3();
  private wasLocked = false;
  /** Lifted early because the body had moved on; stays up until the walk lifts it anyway. */
  freed = false;
  /** Lowest the animated toe has been above the feet, i.e. its height on the floor. */
  low = Infinity;
  /** Seconds a swinging foot has been waiting to land after the body stopped. */
  airborne = 0;
  /** How far a planted leg is from reaching its foot, metres; above zero it is overstretched. */
  stretch = 0;
  stepTime = 0.34;
  /** Height of the ground under this foot, eased while it swings so a kerb never pops it up. */
  floor = NaN;
  /** The foot's side-to-side axis in its own space. It stays level when the toe points down. */
  private readonly across = new Vector3();

  constructor(readonly thigh: Bone, readonly calf: Bone, readonly foot: Bone, readonly ball: Object3D) {
    const at = (o: Object3D): Vector3 => o.getWorldPosition(new Vector3());
    this.length = (at(thigh).distanceTo(at(calf)) + at(calf).distanceTo(at(foot))) * 0.996;
    const toward = at(ball).sub(at(foot)).setY(0).normalize();
    this.across.crossVectors(UP, toward).applyQuaternion(foot.getWorldQuaternion(new Quaternion()).invert());
  }

  /** Which way the foot points on the floor, steady even on tiptoe or mid-swing. */
  measureHeading(): number {
    tmp.copy(this.across).applyQuaternion(this.foot.getWorldQuaternion(q));
    return Math.atan2(-tmp.z, tmp.x);
  }

  reset(): void {
    this.offset.set(0, 0, 0);
    this.yaw = 0;
    this.locked = false;
    this.wasLocked = false;
    this.freed = false;
    this.step = -1;
    this.lift = 0;
    this.slip = 0;
    this.airborne = 0;
    this.floor = NaN;
  }

  measure(): void {
    this.ball.getWorldPosition(tmp);
    this.slip = this.locked && this.wasLocked ? Math.hypot(tmp.x - this.lastToe.x, tmp.z - this.lastToe.z) : 0;
    this.lastToe.copy(tmp);
    this.wasLocked = this.locked;
  }
}

const tmp = new Vector3();
const pull = new Vector3();
const nudge = new Vector3();
const spin = new Quaternion();
const from = new Vector3();
const STEP_TIME = 0.34;

/**
 * Keeps feet planted. While a foot bears weight its toe is pinned to the floor; the
 * correction fades once it lifts. When standing, a foot that has drifted too far from
 * where the body needs it takes a real step, one foot at a time.
 */
export class FootPlanter {
  readonly left: Foot;
  readonly right: Foot;
  /** The one slot the game's footstep sound uses; it is reassigned on every entry to a place. */
  onStep: ((side: 'L' | 'R', strength: number) => void) | null = null;
  private readonly listeners = new Set<(side: 'L' | 'R', strength: number, at: Vector3) => void>();

  /**
   * Hear every footfall as well as `onStep` does, for as long as wanted: tracks in snow and
   * sand. `at` is the toe on the ground in world space, valid during the call only. Returns
   * how to stop listening.
   */
  listen(fn: (side: 'L' | 'R', strength: number, at: Vector3) => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private readonly hips: Bone;
  private sink = 0;
  private base = 0;
  private wasMoving = false;
  private readonly shift = new Vector3();
  private readonly shiftSpeed = new Vector3();
  private yaw = 0;
  /** Both feet, kept in one array so the per-frame loops do not build one. */
  private readonly both: Foot[];

  constructor(bone: (name: string) => Bone) {
    this.hips = bone('Bip01');
    const make = (s: string): Foot =>
      new Foot(bone(`Bip01_${s}_Thigh`), bone(`Bip01_${s}_Calf`), bone(`Bip01_${s}_Foot`), bone(`Bip01_${s}_Toe0`));
    this.left = make('L');
    this.right = make('R');
    this.both = [this.left, this.right];
  }

  /** How far the hips are lowered to keep a planted foot in reach, metres. */
  get sunk(): number { return this.sink; }

  reset(): void {
    this.left.reset();
    this.right.reset();
    this.sink = 0;
    this.shift.set(0, 0, 0);
    this.shiftSpeed.set(0, 0, 0);
  }

  /** Read where the animation wants the feet, before the body is bent or lowered. */
  capture(bodyYaw: number): void {
    this.yaw = bodyYaw;
    for (const f of this.both) {
      f.foot.getWorldPosition(f.ankle);
      f.ball.getWorldPosition(f.toe);
      f.heading = f.measureHeading();
      f.calf.getWorldPosition(f.pole);
      f.thigh.getWorldPosition(tmp);
      // Knees bend toward where they already point, biased forward.
      f.pole.sub(tmp).setY(0);
      f.pole.x += Math.sin(bodyYaw) * 0.35;
      f.pole.z += Math.cos(bodyYaw) * 0.35;
      f.pole.normalize();
    }
  }

  update(dt: number, moving: boolean, contactL: boolean, contactR: boolean, ground: (x: number, z: number) => number, base: number): void {
    this.base = base;
    for (const f of this.both) f.low = Math.min(f.low, f.toe.y - base);
    if (this.wasMoving && !moving && this.left.locked && this.right.locked) {
      // Stopping with both feet down: the trailing foot comes up beside the leading one.
      this.hips.getWorldPosition(tmp);
      const ahead = (f: Foot): number => (f.anchor.x - tmp.x) * Math.sin(this.yaw) + (f.anchor.z - tmp.z) * Math.cos(this.yaw);
      const back = ahead(this.left) < ahead(this.right) ? this.left : this.right;
      back.locked = false;
    }
    this.track(this.left, 'L', dt, moving, contactL, this.right);
    this.track(this.right, 'R', dt, moving, contactR, this.left);
    this.wasMoving = moving;
    let need = 0;
    let gain = 0;
    pull.set(0, 0, 0);
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    for (const f of this.both) {
      const x = f.toe.x + f.offset.x;
      const z = f.toe.z + f.offset.z;
      const floor = ground(x, z);
      // A swinging foot clears a kerb a little before it gets there, rather than catching it,
      // and starts down a step as it passes the edge, so it lowers rather than drops.
      if (Number.isNaN(f.floor) || (f.locked && !moving)) f.floor = floor;
      else if (f.locked) f.floor = damp(f.floor, floor, 30, dt);
      else {
        const up = moving ? Math.max(floor, ground(x + fx * 0.22, z + fz * 0.22)) : floor;
        const ahead = up > floor ? up : moving ? Math.min(floor, ground(x + fx * 0.2, z + fz * 0.2)) : floor;
        f.floor = damp(f.floor, ahead, ahead > f.floor ? 22 : 11, dt);
      }
      const rise = f.floor - base;
      spin.setFromAxisAngle(UP, f.yaw);
      // Turn the foot about its toe, then shift it.
      f.goal.copy(f.ankle).sub(f.toe).applyQuaternion(spin).add(f.toe).add(f.offset);
      f.goal.y += f.lift + rise;
      f.stretch = 0;
      if (!f.locked) continue;
      f.thigh.getWorldPosition(tmp);
      const flat = Math.hypot(f.goal.x - tmp.x, f.goal.z - tmp.z);
      const short = tmp.y - f.goal.y - Math.sqrt(Math.max(f.length * f.length - flat * flat, 0));
      f.stretch = short;
      if (moving && short > 0.045) { f.freed = true; f.locked = false; continue; }
      if (short > need) {
        need = short;
        // How much height each centimetre of moving the hips toward this foot gives back.
        gain = flat / Math.max(Math.sqrt(Math.max(f.length * f.length - flat * flat, 0)), 0.3);
        pull.set(f.goal.x - tmp.x, 0, f.goal.z - tmp.z).normalize();
      }
    }
    // Weight goes back over a foot left behind before the hips drop to reach it.
    // Sprung rather than eased, so the hips never change direction in a single frame when a
    // foot lifts and the pull toward it is gone.
    const lean = Math.min(need * 1.2, 0.06);
    pull.multiplyScalar(lean);
    const w = lean > this.shift.length() ? 24 : 13;
    const e = Math.exp(-w * dt);
    tmp.subVectors(this.shift, pull);
    const kick = nudge.copy(this.shiftSpeed).addScaledVector(tmp, w).multiplyScalar(dt);
    this.shift.copy(pull).add(tmp.add(kick).multiplyScalar(e));
    this.shiftSpeed.addScaledVector(kick, -w).multiplyScalar(e);
    need = Math.max(0, need - this.shift.length() * gain);
    if (this.shift.lengthSq() > 1e-8) {
      this.hips.getWorldPosition(tmp);
      const parent = this.hips.parent!;
      parent.worldToLocal(from.copy(tmp));
      this.hips.position.add(parent.worldToLocal(tmp.add(this.shift)).sub(from));
      this.hips.updateMatrixWorld(true);
    }
    // A leg at full stretch cannot hold its foot still, so the hips sink to meet it.
    // Eased both ways so the hips never drop in a single frame.
    this.sink = Math.min(damp(this.sink, need, need > this.sink ? 40 : 9, dt), 0.14);
    if (this.sink > 1e-4) {
      this.hips.position.y -= this.sink;
      this.hips.updateMatrixWorld(true);
    }
    for (const f of this.both) {
      spin.setFromAxisAngle(UP, f.yaw);
      f.foot.getWorldQuaternion(q);
      solveTwoBone(f.thigh, f.calf, f.foot, f.goal, f.pole);
      f.foot.getWorldQuaternion(q2).invert();
      rotateWorld(f.foot, spin.multiply(q).multiply(q2));
      f.measure();
    }
  }

  private track(f: Foot, side: 'L' | 'R', dt: number, moving: boolean, contact: boolean, other: Foot): void {
    if (moving) {
      f.step = -1;
      f.airborne = 0;
      if (!contact) f.freed = false;
      f.lift = damp(f.lift, f.freed ? 0.035 : 0, f.freed ? 14 : 20, dt);
      if (contact && !f.freed) {
        if (!f.locked) {
          f.locked = true;
          f.anchor.copy(f.toe).add(f.offset);
          f.anchorYaw = f.heading + f.yaw;
          this.onStep?.(side, 1);
          for (const fn of this.listeners) fn(side, 1, f.anchor);
        }
        f.offset.subVectors(f.anchor, f.toe).setY(0);
        f.yaw = angleTo(f.heading, f.anchorYaw);
        // Too far behind the body: pick the foot up and step instead of dragging it along.
        // The other foot must be down, unless this leg is about to overstretch.
        // Twisted too far on a turn: the same, a step rather than a screw on the spot.
        const reach = f.offset.length();
        const twist = Math.abs(f.yaw);
        if (reach > (other.locked ? 0.16 : 0.27) || twist > (other.locked ? 0.45 : 0.55)) { f.freed = true; f.locked = false; }
      } else {
        f.locked = false;
        f.offset.multiplyScalar(Math.exp(-11 * dt));
        f.yaw *= Math.exp(-11 * dt);
      }
      return;
    }
    // The foot that was swinging when the body stopped finishes its step to join the other.
    if (this.wasMoving && !f.locked && f.step < 0 && other.step < 0) {
      f.step = 0;
      f.stepFrom.copy(f.offset);
      f.stepYawFrom = f.yaw;
      f.stepTime = 0.3;
    }
    f.freed = false;
    if (f.step >= 0) {
      f.step += dt / f.stepTime;
      const k = smooth(f.step);
      f.offset.copy(f.stepFrom).multiplyScalar(1 - k);
      f.yaw = f.stepYawFrom * (1 - k);
      f.lift = Math.sin(Math.min(f.step, 1) * Math.PI) * 0.055;
      if (f.step >= 1) {
        f.step = -1;
        f.lift = 0;
        f.locked = false;
        this.onStep?.(side, 0.5);
        for (const fn of this.listeners) fn(side, 0.5, f.toe);
      }
      if (f.step >= 0) return;
    }
    f.lift = damp(f.lift, 0, 20, dt);
    if (!f.locked) {
      // A foot still swinging when the body stops lands where the pose puts it, not in mid-air.
      f.airborne += dt;
      if (f.toe.y - this.base > f.low + 0.025 && f.airborne < 0.6) {
        f.offset.multiplyScalar(Math.exp(-11 * dt));
        f.yaw *= Math.exp(-11 * dt);
        return;
      }
      f.airborne = 0;
      f.locked = true;
      f.anchor.copy(f.toe).add(f.offset);
      f.anchorYaw = f.heading + f.yaw;
    }
    f.offset.subVectors(f.anchor, f.toe).setY(0);
    f.yaw = angleTo(f.heading, f.anchorYaw);
    const urgency = Math.max(f.offset.length() / 0.085, Math.abs(f.yaw) / 0.4);
    const otherUrgency = other.step >= 0 ? 0 : Math.max(other.offset.length() / 0.085, Math.abs(other.yaw) / 0.4);
    // A leg left behind at full stretch steps at once rather than pulling the hips down.
    const behind = f.stretch > 0.03 && (other.step < 0 || other.step > 0.55 || f.stretch > 0.07);
    if (behind || (urgency > 1 && urgency >= otherUrgency && other.step < 0)) {
      f.locked = false;
      f.step = 0;
      f.stepTime = clamp(0.24 + f.offset.length() * 0.6, 0.26, STEP_TIME);
      f.stepFrom.copy(f.offset);
      f.stepYawFrom = f.yaw;
    }
  }
}

const q = new Quaternion();
const q2 = new Quaternion();
