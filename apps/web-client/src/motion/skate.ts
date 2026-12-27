import { Vector3 } from 'three';
import { angleTo, clamp, damp, minJerk } from '../character/clips';
import { FINGERS } from '../character/hands';
import type { Motion } from '../places/place';
import { Carriage, measure, ramp, SIDES, Track, type Build, type Side } from './carriage';
import type { Ice, Marks, Mover, MotionEvent, MotionListener } from './types';

/** Numbers of design 3.5, in one place. */
export const SKATE = {
  /** Top speed stroking, and with Shift (deeper strokes), m/s. */
  speed: 3.8,
  hurry: 5.5,
  /** Top speed in her first minute on the ice each stretch. */
  unsure: 2.6,
  /** Seconds on the ice until she has found her feet. */
  findFeet: 60,
  /**
   * The share of that time she also looks a beginner: stepping instead of gliding, eyes on her
   * feet, arms out and catching. After it (9 s) she skates as she will, only slower for the
   * rest of the minute. And the smaller share (5 s) in which the arms are out at all.
   */
  green: 0.15,
  greenArms: 0.085,
  /** Speed lost gliding, m/s each second. */
  glide: 0.18,
  /** Snowplough braking, m/s each second. */
  plough: 2.8,
  /** Faster than this into the boards or a person, she sits down. */
  fall: 3.5,
  /** Hips lower than standing over the gliding knee, metres; how much lower as the push reaches out; and gliding on two feet. */
  crouch: 0.055,
  dip: 0.075,
  rest: 0.012,
  /** Torso forward, radians, and how much more at top speed. */
  lean: 0.3,
  leanFast: 0.16,
  /**
   * The whole body tipped forward from the ankles, radians, gliding and stroking: the hips go
   * ahead over the toes and the shins slope forward, instead of sitting back over the heels
   * and folding at the waist (which reads as a crouch from the side).
   */
  ankle: 0.035,
  ankleStroke: 0.1,
  /** Most she leans into a turn, radians (22 degrees). */
  bank: 0.38,
  /** How far a push takes the foot out and back, and how high it recovers, metres. */
  push: 0.55,
  lift: 0.1,
  /** How far the hips move over the gliding foot. */
  sway: 0.11,
  /** Seconds for a stroke of each leg at cruising speed, and from a standstill. */
  stride: 2.0,
  strideSlow: 1.25,
} as const;

/*
 * One stride, phase 0..1, is a stroke of each leg; this is the left foot's half of it (the
 * right is the same half a stride later). Studied against side, front and rear footage of
 * forward stroking by good recreational skaters:
 *
 *   0.00       it lands under the hip, a little ahead, and takes all her weight on a bent knee
 *   0.00-0.50  the glide: the blade runs straight under her while the other leg pushes,
 *              recovers and hangs beside it; hips and shoulders have come across over this foot
 *   0.50-0.68  the push: the other foot is down now; this one goes out and back on its inside
 *              edge, turned out, until the leg is nearly straight
 *   0.68-0.90  it lifts and recovers low: trails toe-down behind, then swings in under the hip
 *   0.90-1.00  it hangs by the other heel, just off the ice, through the quiet of the glide
 */

/** One foot over its stride, in the path's frame: [out from the path, ahead, off the ice, toe pointed down]. */
const FOOT = new Track([
  [0.00, 0.13, 0.05, 0, 0],
  [0.25, 0.132, 0.0, 0, 0],
  [0.5, 0.135, -0.05, 0, 0],
  [0.59, 0.26, -0.17, 0, 0],
  [0.7, 0.43, -0.36, 0, 0.1],
  [0.77, 0.41, -0.56, 0.8, 0.7],
  [0.85, 0.24, -0.5, 0.9, 0.65],
  [0.92, 0.125, -0.24, 0.5, 0.3],
  [0.97, 0.125, -0.04, 0.3, 0.1],
]);
const PUSH_FROM = 0.5;
const PUSH_TO = 0.7;

/** Body over the stride: [hips to her left (1 = over the left foot), dip of the hips, right arm forward (-1 = left arm)]. */
const BODY = new Track([
  [0.00, -0.45, 0.5, 0.1],
  [0.09, 0.2, 0.9, 0.7],
  [0.18, 0.85, 1.0, 1.0],
  [0.28, 1.0, 0.45, 0.8],
  [0.38, 0.95, 0.0, 0.35],
  [0.46, 0.7, 0.1, 0.0],
  [0.5, 0.45, 0.5, -0.1],
  [0.59, -0.2, 0.9, -0.7],
  [0.68, -0.85, 1.0, -1.0],
  [0.78, -1.0, 0.45, -0.8],
  [0.88, -0.95, 0.0, -0.35],
  [0.96, -0.7, 0.1, 0.0],
]);

/** How far ahead of itself a blade is steered, seconds: it is aimed at where it should be this much later. */
const AIM = 0.12;

/** One blade: where it is on the ice, its heading, and what it is doing. */
interface Blade {
  side: Side;
  readonly at: Vector3;
  yaw: number;
  /** glide: carries her along its length; push: on its inside edge going out and back; air: recovering; plough: scraping to a stop. */
  role: 'glide' | 'push' | 'air' | 'plough';
  /** Height over the ice. */
  lift: number;
  edge: number;
  /** Toe pointed down, radians. */
  point: number;
  /** Where an `air` move started, relative to the path point in the heading's frame (to her left, forward). */
  readonly from: Vector3;
  fromYaw: number;
  /** Its own phase when it left the ice. */
  fromPhase: number;
  /** Seconds in this role. */
  time: number;
  /** Metres since the last mark it left. */
  marked: number;
}

/** Sitting down on the ice and getting up: [hips over the ice, pitch, feet forward, feet out, hands back, hands weight, knees up, spine bend]. */
const FALL = new Track([
  [0.00, 0.83, 0.15, 0.05, 0.12, 0.0, 0.0, 0.2, 0.1],
  [0.10, 0.45, -0.15, 0.3, 0.2, 0.15, 0.6, 0.6, 0.25],
  [0.18, 0.16, -0.38, 0.5, 0.22, 0.28, 1.0, 0.9, 0.3],
  [0.50, 0.16, -0.34, 0.48, 0.22, 0.28, 1.0, 0.9, 0.28],
  [0.62, 0.2, -0.1, 0.25, 0.2, 0.22, 1.0, 0.95, 0.35],
  [0.74, 0.42, 0.55, 0.02, 0.16, 0.05, 0.6, 0.6, 0.3],
  [0.88, 0.78, 0.2, 0.02, 0.12, 0.0, 0.0, 0.25, 0.15],
  [0.98, 0.83, 0.12, 0.02, 0.1, 0.0, 0.0, 0.2, 0.1],
]);
const FALL_TIME = 3.8;

export interface SkateOptions {
  /** How high the skate's boot stands over the ice, metres (the blade and sole). */
  blade?: number;
  /** Where the blades leave their marks: the trail map's stamp. */
  marks?: Marks;
}

/**
 * Skating (design 3.5). Holding a direction strokes, left and right by herself; letting go
 * she stands up out of it and glides on two feet; pulling back against the glide is a
 * snowplough stop. The heading carves toward the stick, tighter when slow, and she leans her
 * whole body into the turn over her edges. For her first minute on the ice each stretch the
 * steps are short, the legs straight, the arms out, the top speed lower. Into the boards or a
 * person too fast, she sits down, laughs, and gets up.
 *
 * A stroke puts all her weight over one gliding leg, knee bent and nose over the toe, while
 * the other pushes out and back to nearly straight and then recovers low under the hip; hips
 * and shoulders travel across over each gliding foot, and the arm on the pushing side swings
 * forward across her.
 *
 * Feet: a blade on the ice moves only along its own length (README rule 1, with the ice
 * exception). Each is steered, like a real one, toward where the stride wants it a moment
 * later; a push is the blade turned out and run away from her. Only a stop scrapes sideways.
 */
export class SkateMotion implements Motion {
  readonly id = 'skate' as const;
  readonly camera = { distance: 3.4, height: 1.25, lag: 1.25, fov: 50, roll: (): number => (this.reduce ? 0 : this.bank * (3 / 22)) };
  /** 0 in her first moments on the ice .. 1 once she has found her feet. */
  sure = 0;
  speed = 0;
  readonly carriage: Carriage;
  readonly build: Build;
  readonly blades: Record<Side, Blade>;
  state: 'skate' | 'stop' | 'fall' = 'skate';
  /** Reduce Motion: no camera roll. */
  reduce = false;
  /** Where the stride is, 0..1: a stroke of each leg. */
  phase = 0;
  /** 0 gliding on two feet .. 1 stroking. */
  effort = 0;
  private readonly at = new Vector3();
  private yaw = 0;
  private turn = 0;
  private bank = 0;
  private holding = false;
  private stroking = false;
  private hurried = 0;
  private fallTime = 0;
  private sway = 0;
  private dip = 0;
  private swing = 0;
  private torso = 0;
  private time = 0;
  private stride: number = SKATE.strideSlow;
  /** Seconds left of standing where something stopped her, rather than stroking against it. */
  private blocked = 0;
  private recoil = 0;
  /** How far the hips have had to drop for the legs to reach their blades, metres; eases back. */
  private sink = 0;
  private readonly look = new Vector3();
  private readonly v = new Vector3();
  private readonly w = new Vector3();
  private readonly pole = new Vector3();
  private readonly palm = new Vector3();
  private readonly along = new Vector3();
  private readonly face = new Vector3();
  private readonly listeners = new Set<MotionListener>();
  private readonly fall: number[] = [];
  private readonly foot: number[] = [];
  private readonly body: number[] = [];

  constructor(readonly who: Mover, readonly ice: Ice, readonly options: SkateOptions = {}) {
    this.build = measure(who.person);
    this.carriage = new Carriage(who.person, this.build, 0.4);
    this.carriage.seat.turn = { L: 0, R: 0 };
    this.carriage.seat.edge = { L: 0, R: 0 };
    this.carriage.flex = 0.6;
    const blade = (side: Side): Blade => ({ side, at: new Vector3(), yaw: 0, role: 'glide', lift: 0, edge: 0, point: 0, from: new Vector3(), fromYaw: 0, fromPhase: 0, time: 0, marked: 0 });
    this.blades = { L: blade('L'), R: blade('R') };
  }

  /** Hear pushes, scrapes, falls; for the blade hiss, the rasp and the knock. Returns how to stop. */
  listen(fn: MotionListener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  get holds(): boolean { return this.holding; }

  /** A new stretch: her first minute on the ice comes again. */
  reset(): void { this.sure = 0; }

  /** Take the body from where it stands onto its blades. */
  begin(): void {
    const p = this.who.person;
    this.at.set(p.position.x, 0, p.position.z);
    this.yaw = p.yaw;
    this.speed = Math.min(p.speed, 1);
    this.turn = 0;
    this.bank = 0;
    this.state = 'skate';
    this.phase = 0;
    this.effort = 0;
    this.sway = 0;
    this.dip = 0;
    this.swing = 0;
    this.stroking = false;
    this.holding = true;
    // Feet where they are now, gliding.
    for (const side of SIDES) {
      const b = this.blades[side];
      p.bone(`Bip01_${side}_Foot`).getWorldPosition(b.at);
      b.at.y = this.iceY(b.at.x, b.at.z);
      b.yaw = this.yaw;
      b.role = 'glide';
      b.lift = 0;
      b.edge = 0;
      b.point = 0;
      b.time = 0;
    }
    this.pose(0);
    p.seat = this.carriage.seat;
  }

  steer(dx: number, dz: number, hurry: boolean, dt: number): void {
    if (!this.holding) this.begin();
    this.time += dt;
    this.sure = Math.min(1, this.sure + dt / SKATE.findFeet);
    this.hurried = damp(this.hurried, hurry ? 1 : 0, 3, dt);
    const wish = Math.min(Math.hypot(dx, dz), 1);
    const want = Math.atan2(dx, dz);
    if (this.state === 'fall') this.falling(dt);
    else {
      // Pulling back against the glide stops her; once stopped, the same pull starts her that way.
      // A stop, once begun, runs down to a standstill rather than ending at walking pace.
      const against = wish > 0.3 && (this.state === 'stop' || this.speed > 0.45) && Math.cos(angleTo(this.yaw, want)) < -0.35;
      if (against && this.state !== 'stop') { this.state = 'stop'; this.emit('scrape', clamp(this.speed / 4, 0.3, 1)); }
      if (this.state === 'stop' && (!against || this.speed < 0.12)) this.state = 'skate';
      if (this.state === 'stop') this.speed = Math.max(0, this.speed - SKATE.plough * dt);
      else this.carve(wish, want, hurry, dt);
    }
    this.travel(dt);
    this.feet(wish > 0.08 && this.state === 'skate' && this.blocked === 0, hurry, dt);
    this.pose(dt);
    this.who.person.speed = this.speed;
  }

  /** Step off the ice: upright, on her feet where she is. */
  release(): void {
    if (!this.holding) return;
    this.holding = false;
    const p = this.who.person;
    p.place(this.at.x, this.at.z, this.yaw);
    p.seat = null;
    p.lookTarget = null;
    p.lean = 0;
    this.carriage.freeArms();
    this.speed = 0;
    this.state = 'skate';
  }

  /** Where her pelvis is carried now. */
  get pelvis(): Vector3 { return this.carriage.seat.hip; }
  /** Heading, radians. */
  get heading(): number { return this.yaw; }
  /** Where she is on the ice: the point her path runs through, between her feet (the hips sway and lean about it). */
  get spot(): Vector3 { return this.at; }

  private iceY(x: number, z: number): number { return this.ice.height?.(x, z) ?? 0; }

  private emit(event: MotionEvent, strength: number): void {
    for (const fn of this.listeners) fn(event, strength);
  }

  /** How long her strokes reach, 0..1 and a little over: short while unsure and from a standstill, long with Shift. */
  private reachOf(): number {
    return (0.4 + 0.6 * ramp(this.sure, 0, 0.8)) * (0.6 + 0.4 * clamp(this.speed / 2.2, 0, 1)) * (1 + 0.12 * this.hurried);
  }

  /** Steering, stroking and gliding. */
  private carve(wish: number, want: number, hurry: boolean, dt: number): void {
    const v = this.speed;
    if (wish > 0.08) {
      // No turning on the spot: the radius grows with speed; slow, she steps round.
      const most = v > 0.6 ? v / (1.4 + 0.45 * v) : 1.1;
      this.turn = damp(this.turn, clamp(angleTo(this.yaw, want) * 2.6, -most, most), 5, dt);
    } else this.turn = damp(this.turn, 0, 4, dt);
    this.yaw += this.turn * dt;
    const top = (SKATE.unsure + ((hurry ? SKATE.hurry : SKATE.speed) - SKATE.unsure) * this.sure) * wish;
    const pushing = this.stroking && this.blocked === 0 && (this.blades.L.role === 'push' || this.blades.R.role === 'push');
    if (pushing) {
      // Each push makes up what the glide loses, so a stride averages the pace asked for.
      const share = PUSH_TO - PUSH_FROM;
      const aim = top + (SKATE.glide * 0.5) / (3.2 * share) + 0.04;
      const most = (hurry ? 4.4 : 3.3) * (0.6 + 0.4 * this.sure);
      this.speed += clamp(3.2 * (aim - v), 0, most) * dt;
    }
    this.speed = Math.max(0, this.speed - SKATE.glide * dt);
  }

  /** Move the path point; the boards stop her, and too fast she sits down. */
  private travel(dt: number): void {
    const bx = this.at.x;
    const bz = this.at.z;
    this.at.x += Math.sin(this.yaw) * this.speed * dt;
    this.at.z += Math.cos(this.yaw) * this.speed * dt;
    const r = 0.32;
    this.ice.boards.resolve(this.at, r);
    const want = this.speed * dt;
    const gone = Math.hypot(this.at.x - bx, this.at.z - bz);
    const ahead = this.ice.someoneAt?.(this.at.x + Math.sin(this.yaw) * 0.45, this.at.z + Math.cos(this.yaw) * 0.45, 0.3) ?? false;
    this.blocked = Math.max(0, this.blocked - dt);
    // Something solid right in front of her: she stands at it rather than stroke against it.
    this.v.set(this.at.x + Math.sin(this.yaw) * 0.22, 0, this.at.z + Math.cos(this.yaw) * 0.22);
    const px = this.v.x;
    const pz = this.v.z;
    this.ice.boards.resolve(this.v, r);
    if (Math.hypot(this.v.x - px, this.v.z - pz) > 0.1) this.blocked = 0.3;
    if (this.state !== 'fall' && (gone < want * 0.6 || ahead)) {
      if (this.speed > SKATE.fall) { this.startFall(); this.recoil = ahead ? 0.8 : 2.8; if (!ahead) this.speed = 0; }
      else if (gone < want * 0.6) { this.speed = gone / Math.max(dt, 1e-5); this.blocked = 0.4; }
      else this.speed = Math.max(0, this.speed - 4 * dt);
    }
  }

  private startFall(): void {
    this.state = 'fall';
    this.fallTime = 0;
    this.stroking = false;
    this.emit('fall', 1);
    this.options.marks?.(this.at.x, this.at.z, 'fall', this.yaw);
  }

  private falling(dt: number): void {
    this.fallTime += dt;
    // Off what she hit and back a step as she goes down, so she sits clear of it; then she is still.
    this.speed = Math.max(0, this.speed - 7 * dt);
    this.at.x -= Math.sin(this.yaw) * this.recoil * dt;
    this.at.z -= Math.cos(this.yaw) * this.recoil * dt;
    this.recoil *= Math.exp(-4 * dt);
    this.turn = 0;
    if (this.fallTime >= FALL_TIME) {
      this.state = 'skate';
      this.speed = 0;
      this.emit('up', 0.5);
      for (const side of SIDES) this.land(this.blades[side], side === 'L' ? 0.1 : -0.1);
    }
  }

  /** Put a blade down gliding under the body, `out` metres to her left of the path and `ahead` of it. */
  private land(b: Blade, out: number, ahead = 0): void {
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    b.at.set(this.at.x + c * out + s * ahead, this.iceY(this.at.x, this.at.z), this.at.z - s * out + c * ahead);
    b.yaw = this.yaw;
    b.role = 'glide';
    b.lift = 0;
    b.point = 0;
    b.time = 0;
  }

  /** A point of the path's frame (to her left, ahead) in the world, `later` seconds from now, into `out`. */
  private onPath(out: Vector3, left: number, ahead: number, later: number): Vector3 {
    const yaw = this.yaw + this.turn * later;
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    const go = this.speed * later;
    return out.set(this.at.x + Math.sin(this.yaw) * go + c * left + s * ahead, 0, this.at.z + Math.cos(this.yaw) * go - s * left + c * ahead);
  }

  /**
   * Run a blade along itself toward where it should be `AIM` seconds from now: it turns to
   * point there (no further in or out than a foot can) and travels as fast along its length
   * as that asks. This is all a blade on the ice may do.
   */
  private run(b: Blade, target: Vector3, dt: number): number {
    const out = b.side === 'L' ? 1 : -1;
    const cx = (target.x - b.at.x) / AIM;
    const cz = (target.z - b.at.z) / AIM;
    const fast = Math.hypot(cx, cz);
    if (fast > 0.08) {
      // Toes out as far as a push from a standstill needs, barely in.
      const rel = clamp(angleTo(this.yaw, Math.atan2(cx, cz)) * out, -0.14, 1.05) * out;
      b.yaw += clamp(angleTo(b.yaw, this.yaw + rel), -9 * dt, 9 * dt);
    }
    const bs = Math.sin(b.yaw);
    const bc = Math.cos(b.yaw);
    const along = Math.max(0, cx * bs + cz * bc);
    b.at.x += bs * along * dt;
    b.at.z += bc * along * dt;
    b.at.y = this.iceY(b.at.x, b.at.z);
    b.lift = 0;
    b.point = 0;
    return along * dt;
  }

  /** Each blade: glide along itself, push out and back, recover through the air, or scrape. */
  private feet(wanted: boolean, hurry: boolean, dt: number): void {
    const v = this.speed;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    if (this.state === 'fall') return;
    // Quicker, shorter strokes from a standstill and while unsure; long ones at speed.
    const unsure = 1 - ramp(this.sure, 0, 0.8);
    this.stride = (SKATE.strideSlow + (SKATE.stride - SKATE.strideSlow) * clamp(v / 3.2, 0, 1)) * (1 - 0.3 * unsure) * (1 - 0.06 * this.hurried);
    const reach = this.reachOf();
    if (this.state === 'stop') {
      this.stroking = false;
      for (const side of SIDES) {
        const b = this.blades[side];
        b.time += dt;
        const out = side === 'L' ? 1 : -1;
        // Snowplough: toes in, heels out, knees in, scraping sideways on the inside edges.
        if (b.role === 'air') this.land(b, out * 0.12);
        b.role = 'plough';
        b.yaw = this.yaw - out * damp(Math.abs(angleTo(this.yaw, b.yaw)), 0.5, 6, dt);
        const spread = damp(this.lateral(b) * out, 0.3, 4, dt) * out;
        this.w.set(this.at.x + cos * spread, b.at.y, this.at.z - sin * spread);
        // Along the heading the blade keeps up with her, a little ahead; sideways it is pushed out.
        const fwd = damp((b.at.x - this.at.x) * sin + (b.at.z - this.at.z) * cos, 0.1, 5, dt);
        b.at.set(this.w.x + sin * fwd, b.at.y, this.w.z + cos * fwd);
        b.edge = damp(b.edge, 0.34, 6, dt);
        b.lift = 0;
        b.point = 0;
        this.mark(b, 'scrape', v * dt);
      }
      return;
    }
    for (const side of SIDES) { const b = this.blades[side]; if (b.role === 'plough') { b.role = 'glide'; b.yaw = this.yaw; } }

    if (wanted && !this.stroking) {
      // The first push comes from the foot that is further back.
      const l = this.blades.L.at;
      const r = this.blades.R.at;
      const leftBehind = (l.x - r.x) * sin + (l.z - r.z) * cos < 0;
      this.stroking = true;
      this.phase = leftBehind ? PUSH_FROM : 0;
      const first = this.blades[leftBehind ? 'L' : 'R'];
      first.role = 'push';
      first.time = 0;
      this.emit('push', 0.6);
    }
    const before = this.phase;
    if (this.stroking) {
      this.phase += dt / this.stride;
      if (this.phase >= 1) this.phase -= 1;
    }
    this.effort = damp(this.effort, this.stroking ? 1 : 0, this.stroking ? 5 : 2.2, dt);

    for (const side of SIDES) {
      const b = this.blades[side];
      b.time += dt;
      const out = side === 'L' ? 1 : -1;
      const own = side === 'L' ? this.phase : (this.phase + 0.5) % 1;
      const was = side === 'L' ? before : (before + 0.5) % 1;
      if (!this.stroking) {
        // Two feet under her, parallel, one a shoe's length ahead: the easy glide.
        const other = this.blades[side === 'L' ? 'R' : 'L'];
        if (b.role === 'air') this.recover(b, own, reach, dt, true);
        else if (v < 0.5 && other.role !== 'air' && b.time > 0.25 && this.astray(b) > 0.07 && this.astray(b) >= this.astray(other)) {
          // Too slow for the blade to run back under her: she picks the foot up and sets it down.
          this.lift(b, 0.84);
          this.recover(b, own, reach, dt, true);
        } else {
          b.role = 'glide';
          this.onPath(this.w, out * 0.105 - Math.tan(this.bank) * 0.02, out * 0.05 * (this.turn > 0 ? 1 : -1) * clamp(Math.abs(this.bank) * 4, 0.35, 1), AIM);
          this.mark(b, 'blade', this.run(b, this.w, dt));
          b.edge = damp(b.edge, out * this.bank * 0.9, 8, dt);
        }
        continue;
      }
      // Landing: the foot that hung by the other heel takes her weight.
      if (was > own) {
        if (b.role === 'air') { const f = FOOT.sample(0, this.foot); this.land(b, out * f[0], f[1]); }
        b.role = 'glide';
        b.time = 0;
        if (!wanted) { this.stroking = false; continue; }
      }
      if (b.role === 'glide' && own >= PUSH_FROM && own < PUSH_TO) {
        b.role = 'push';
        b.time = 0;
        this.emit('push', hurry ? 1 : 0.7);
      }
      if (b.role === 'push' && (own >= PUSH_TO || own < PUSH_FROM || this.reach(b) > this.reachMost())) this.lift(b, own);
      if (b.role === 'air') { this.recover(b, own, reach, dt, false); continue; }
      // On the ice: steered to where the stride has this foot a moment from now.
      const f = FOOT.sample(Math.min(own + AIM / this.stride, b.role === 'push' ? PUSH_TO + 0.03 : 0.999), this.foot);
      const lean = -Math.tan(this.bank) * 0.03;
      this.onPath(this.w, out * (0.13 + (f[0] - 0.13) * reach) + lean, b.role === 'push' ? f[1] * reach : f[1], AIM);
      this.mark(b, 'blade', this.run(b, this.w, dt));
      // A push is on the inside edge; a glide on the edge the lean puts it on.
      b.edge = damp(b.edge, b.role === 'push' ? 0.3 + 0.12 * this.hurried : out * this.bank * 0.9, 8, dt);
    }
  }

  /** Lift a pushing blade off the ice to recover. */
  private lift(b: Blade, own: number): void {
    b.role = 'air';
    b.time = 0;
    b.fromYaw = b.yaw;
    b.fromPhase = own;
    // Where it is now relative to the path point, in the heading's frame (x to her left, z forward).
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const dx = b.at.x - this.at.x;
    const dz = b.at.z - this.at.z;
    b.from.set(dx * cos - dz * sin, 0, dx * sin + dz * cos);
  }

  /** A foot off the ice: it trails behind toe-down, swings in low under the hip and hangs by the other heel. */
  private recover(b: Blade, own: number, reach: number, dt: number, settle: boolean): void {
    const out = b.side === 'L' ? 1 : -1;
    const unsure = 1 - ramp(this.sure, 0, SKATE.green);
    // Coasting, it simply comes in and is put down.
    const at = settle ? Math.min(0.97, b.fromPhase + b.time / this.stride) : own < b.fromPhase ? 0.999 : own;
    const f = FOOT.sample(at, this.foot);
    const k = minJerk(clamp((at - b.fromPhase) / 0.14, 0, 1));
    const left = b.from.x + (out * (0.13 + (f[0] - 0.13) * reach) - b.from.x) * k;
    const ahead = b.from.z + (f[1] * (f[1] < 0 ? reach : 1) - b.from.z) * k;
    this.onPath(b.at, left, ahead, 0);
    b.at.y = this.iceY(b.at.x, b.at.z);
    // Sure, the foot skims the ice; unsure, she steps.
    b.lift = SKATE.lift * f[2] * (0.5 + 0.5 * reach) * (1 + 0.5 * unsure) * Math.min(1, b.time / 0.12);
    b.point = f[3] * (1 - 0.6 * unsure);
    b.yaw = b.fromYaw + angleTo(b.fromYaw, this.yaw + out * 0.06) * k;
    b.edge = damp(b.edge, 0, 8, dt);
    if (settle && at >= 0.97) this.land(b, out * 0.105);
  }

  /** Horizontal distance from the blade to its own hip joint. */
  private reach(b: Blade): number {
    const out = b.side === 'L' ? 1 : -1;
    const hip = this.carriage.seat.hip;
    const hx = hip.x + Math.cos(this.yaw) * out * this.build.hipOut;
    const hz = hip.z - Math.sin(this.yaw) * out * this.build.hipOut;
    return Math.hypot(b.at.x - hx, b.at.z - hz);
  }

  /** The longest a pushing leg may reach before the knee would lock, at the current crouch. */
  private reachMost(): number {
    const h = this.carriage.seat.hip.y - this.iceY(this.at.x, this.at.z) - (this.options.blade ?? 0) - this.build.ankle;
    const leg = this.build.leg * 0.95;
    return Math.min(SKATE.push, Math.sqrt(Math.max(leg * leg - h * h, 0.01)));
  }

  /** How far a blade is from where it rests under her when she stands, metres. */
  private astray(b: Blade): number {
    const out = b.side === 'L' ? 1 : -1;
    const ahead = (b.at.x - this.at.x) * Math.sin(this.yaw) + (b.at.z - this.at.z) * Math.cos(this.yaw);
    return Math.hypot(this.lateral(b) - out * 0.105, ahead);
  }

  /** Sideways distance of a blade from the path, positive to her left. */
  private lateral(b: Blade): number {
    return (b.at.x - this.at.x) * Math.cos(this.yaw) - (b.at.z - this.at.z) * Math.sin(this.yaw);
  }

  private mark(b: Blade, kind: 'blade' | 'scrape', d: number): void {
    const marks = this.options.marks;
    if (!marks) return;
    b.marked += d;
    if (b.marked < 0.05) return;
    b.marked = 0;
    marks(b.at.x, b.at.z, kind, b.yaw);
  }

  /** Fill in the carriage. */
  private pose(dt: number): void {
    const c = this.carriage;
    const p = this.who.person;
    const b = this.build;
    const blade = this.options.blade ?? 0;
    const v = this.speed;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const lx = cos;
    const lz = -sin;
    const k = (x: number, to: number, rate: number): number => (dt > 0 ? damp(x, to, rate, dt) : to);
    const e = this.effort;
    const unsure = 1 - ramp(this.sure, 0, SKATE.green);
    const sure = 1 - unsure;
    /** Only in her very first seconds: the arms away from her sides, catching her balance. */
    const shaky = 1 - ramp(this.sure, 0, SKATE.greenArms);
    const reach = this.reachOf();
    // Leaning into the turn, as far as the speed and the turn ask.
    // A turn to her left (yaw rising) leans her left, which is a negative roll.
    const bankWant = this.state === 'skate' ? clamp(-Math.atan2(v * this.turn, 9.81), -SKATE.bank, SKATE.bank) : 0;
    this.bank = dt > 0 ? damp(this.bank, bankWant, 6, dt) : bankWant;

    // Hips across over the gliding foot, lowest as the push reaches out; the arms swing with it.
    const body = BODY.sample(this.phase, this.body);
    const stroke = this.state === 'skate' ? e : 0;
    this.sway = k(this.sway, body[0] * SKATE.sway * stroke * (0.55 + 0.45 * reach), 14);
    this.dip = k(this.dip, body[1] * stroke, 14);
    this.swing = k(this.swing, body[2] * stroke * sure, 12);
    const stop = this.state === 'stop';
    // Standing tall with soft knees when she only glides; sat over the knee when she strokes.
    const crouch = stop ? 0.2 : SKATE.rest + 0.03 * unsure + ((SKATE.crouch - SKATE.rest) * (1 - 0.75 * unsure) + 0.035 * this.hurried) * e + (SKATE.dip + 0.02 * this.hurried) * this.dip * sure;
    const leanWant = stop ? 0.22 : 0.06 + 0.2 * unsure + (SKATE.lean - 0.06 + SKATE.leanFast * clamp(v / SKATE.hurry, 0, 1) + 0.06 * this.hurried) * e * (1 - 0.5 * unsure);
    this.torso = k(this.torso, leanWant, 4);
    let hipY = this.iceY(this.at.x, this.at.z) + blade + b.hip - crouch;
    // Leaning from the ankles: the body's line tips forward as one, the hips carried ahead.
    const ankle = stop ? 0 : (SKATE.ankle + (SKATE.ankleStroke - SKATE.ankle) * e) * (1 - 0.6 * unsure);
    const ahead = Math.sin(ankle) * (b.hip - crouch);
    // The pelvis tips forward a little and the spine takes the rest of the lean.
    let pitch = this.torso * 0.62 + ankle;
    let bend = this.torso * 0.38;
    let feetFwd = 0;
    let feetOut = 0;
    let handsBack = 0;
    let hands = 0;
    let kneesUp = 0;
    if (this.state === 'fall') {
      const f = FALL.sample(Math.min(this.fallTime / FALL_TIME, 0.999), this.fall);
      // A laugh: the shoulders shake while she sits.
      const laugh = this.fallTime > 0.8 && this.fallTime < 1.9 ? Math.sin(this.fallTime * 26) * 0.025 : 0;
      hipY = this.iceY(this.at.x, this.at.z) + blade * 0.5 + f[0];
      pitch = f[1] + laugh;
      bend = f[7];
      feetFwd = f[2]; feetOut = f[3]; handsBack = f[4]; hands = f[5]; kneesUp = f[6];
    }
    // Unsure, she wobbles: small catches of balance from side to side.
    const wobble = unsure * (Math.sin(this.time * 2.3) * 0.035 + Math.sin(this.time * 5.1 + 1) * 0.02) * clamp(v, 0.3, 1);
    // The whole body leans from the blades, so the hips go inside the feet in a turn.
    const inside = -Math.tan(this.bank) * (b.hip - crouch) * 0.5;
    const side = this.sway * (1 - 0.5 * Math.abs(this.bank) / SKATE.bank) + inside;
    if (this.state !== 'fall') {
      // A leg on the ice has to reach its blade: she sinks as far as that takes.
      for (const sd of SIDES) {
        const bl = this.blades[sd];
        if (bl.role === 'air') continue;
        const out = sd === 'L' ? 1 : -1;
        const d = Math.hypot(this.at.x + lx * (side + out * b.hipOut) - bl.at.x, this.at.z + lz * (side + out * b.hipOut) - bl.at.z);
        const leg = b.leg * 0.975;
        const most = this.iceY(this.at.x, this.at.z) + blade + b.ankle + Math.sqrt(Math.max(leg * leg - d * d, 0.09));
        this.sink = Math.max(this.sink, hipY - most);
      }
      this.sink = Math.min(this.sink, 0.22);
      hipY -= this.sink;
      this.sink = Math.max(0, this.sink - 0.5 * dt);
    }
    const roll = this.state === 'fall' ? 0 : this.bank - (this.sway / SKATE.sway) * 0.05 + wobble;
    const fwd = this.state === 'fall' ? 0 : 0.03 * e + ahead;
    c.orient(this.at.x + lx * side + sin * fwd, hipY, this.at.z + lz * side + cos * fwd, this.yaw, pitch, roll);
    // The shoulders stay over the gliding foot and turn a little with the arm that comes forward.
    c.trunk(bend, this.state === 'fall' ? 0 : (this.sway / SKATE.sway) * 0.07 - wobble * 0.6, this.swing * 0.24);
    p.lean = 0;

    const seat = c.seat;
    seat.point ??= { L: 0, R: 0 };
    for (const sd of SIDES) {
      const bl = this.blades[sd];
      const out = sd === 'L' ? 1 : -1;
      if (this.state === 'fall') {
        // Sitting on the ice: heels out in front, knees up.
        const fx = this.at.x + sin * feetFwd + lx * out * feetOut;
        const fz = this.at.z + cos * feetFwd + lz * out * feetOut;
        this.w.set(fx, this.iceY(fx, fz) + blade + b.ankle, fz);
        this.pole.set(sin, kneesUp, cos).addScaledVector(this.v.set(lx, 0, lz), out * 0.25);
        c.footWorld(sd, this.w, this.pole);
        seat.turn![sd] = this.yaw + out * 0.25;
        seat.edge![sd] = -0.25;
        seat.point![sd] = 0;
        continue;
      }
      this.w.copy(bl.at);
      this.w.y += blade + b.ankle + bl.lift;
      // Knee over the toe: forward along the blade; in a plough the knees come in.
      this.pole.set(Math.sin(bl.yaw), 0.3, Math.cos(bl.yaw));
      if (bl.role === 'air') this.pole.set(sin, -0.25, cos).addScaledVector(this.v.set(lx, 0, lz), out * 0.2);
      if (stop) this.pole.addScaledVector(this.v.set(lx, 0, lz), -out * 0.5);
      c.footWorld(sd, this.w, this.pole);
      seat.turn![sd] = bl.yaw;
      seat.edge![sd] = bl.edge;
      seat.point![sd] = bl.point;
    }

    if (this.state === 'fall') {
      for (const sd of SIDES) {
        const out = sd === 'L' ? 1 : -1;
        const hx = this.at.x - sin * handsBack + lx * out * 0.26;
        const hz = this.at.z - cos * handsBack + lz * out * 0.26;
        this.w.set(hx, this.iceY(hx, hz) + 0.03, hz);
        this.v.set(sin * 0.2 + lx * out, 0, cos * 0.2 + lz * out);
        this.pole.set(-sin, 0.2, -cos);
        c.palmWorld(sd, hands, this.w, this.v, this.look.set(0, -1, 0), this.pole, FINGERS.open);
      }
    } else {
      // Sure: the arms hang loose and swing with the strokes, the pushing side's arm forward and
      // across, the other back. Gliding they just hang. In her first seconds, or stopping, they
      // are away from her sides for balance: low, elbows bent, hands about hip height and a
      // forearm out, never straight out like a T; and while she is shaky they catch at the air,
      // one up as the other goes down, never twice the same.
      const wide = Math.max(shaky, stop ? 0.6 : 0);
      const flap = shaky * (Math.sin(this.time * 2.9 + 0.5) * 0.07 + Math.sin(this.time * 6.7 + 2.1) * 0.035);
      const reachOut = shaky * (Math.sin(this.time * 1.9 + 1.3) * 0.04);
      for (const sd of SIDES) {
        const out = sd === 'L' ? 1 : -1;
        // +1 this arm forward, -1 back.
        const f = -out * this.swing * (0.75 + 0.25 * this.hurried);
        const fw = Math.max(f, 0);
        const bk = Math.max(-f, 0);
        const amp = 0.7 + 0.3 * clamp(v / 3, 0, 1);
        // From the shoulder, against the ground: out, ahead, down.
        const at = this.palm.set(
          0.07 - 0.24 * fw * amp + 0.12 * bk * amp,
          -0.03 + 0.15 * e + 0.38 * fw * amp - 0.42 * bk * amp,
          0.545 - 0.24 * fw * amp - 0.16 * bk * amp,
        );
        // A little out from the hips and ahead, the elbows bent and low: 0.3 m out, 0.17 ahead,
        // 0.4 below the shoulder (straight out it was 0.46, 0.1, 0.27).
        at.x += (0.3 + reachOut + out * flap * 0.5 - at.x) * wide;
        at.y += (0.17 + out * flap * 0.4 - at.y) * wide;
        at.z += (0.4 - out * flap - at.z) * wide;
        const pos = c.shoulderAt(this.w, sd).add(c.levelDir(this.v, sd, at.x, at.y, at.z));
        const along = c.levelDir(this.along, sd, 0.05 + 0.5 * wide - 0.3 * fw, 0.25 + 0.75 * fw - 0.2 * bk + 0.45 * wide, 1 - 0.55 * wide - 0.5 * fw);
        const face = c.levelDir(this.face, sd, -1 + 0.6 * wide, 0.1 - 0.3 * fw, 0.1 + 0.8 * wide);
        const elbow = c.levelDir(this.look, sd, 0.2 + 0.25 * wide, -1, 0.2 + 0.5 * wide);
        c.palmWorld(sd, 0.92, pos, along, face, elbow, FINGERS.relaxed, 0.6);
      }
    }

    // Eyes on where she is going, a few metres out on the ice; unsure, nearer her feet.
    p.headPosition(this.look);
    const far = 9 - 5 * unsure;
    this.look.x += sin * far + lx * -this.turn * 2.5;
    this.look.z += cos * far + lz * -this.turn * 2.5;
    this.look.y = this.iceY(this.at.x, this.at.z) + 1.3 - 0.9 * unsure;
    p.lookTarget = this.state === 'fall' && this.fallTime < 2.2 ? null : this.look;
    p.lookStrength = 0.85;

    this.camera.fov = 50 + 4 * clamp(v / SKATE.hurry, 0, 1) * (this.reduce ? 0 : 1);
  }
}

/** How slow walking in skates on the rubber mats is, of a normal walk. */
export const MAT_DRAG = 0.6;

/**
 * The rink's say over one body: on the ice she skates; on the mats she walks slowly in her
 * skates. Call `update(dt)` every frame; it returns the skating motion, or null while she walks.
 */
export class IceBody {
  readonly skate: SkateMotion;
  motion: SkateMotion | null = null;

  constructor(readonly who: Mover, readonly ice: Ice, options: SkateOptions = {}) {
    this.skate = new SkateMotion(who, ice, options);
  }

  update(dt: number): SkateMotion | null {
    void dt;
    const { person, walker } = this.who;
    if (this.motion) {
      const at = this.skate.spot;
      // Out through a gap in the boards, she steps off onto her feet.
      if (this.ice.onIce(at.x, at.z) || this.skate.state === 'fall') return this.motion;
      this.skate.release();
      this.motion = null;
    }
    const p = person.position;
    if (this.ice.onIce(p.x, p.z)) {
      walker.drag = 1;
      this.skate.begin();
      this.motion = this.skate;
      return this.motion;
    }
    walker.drag = this.ice.onMat?.(p.x, p.z) ? MAT_DRAG : 1;
    return null;
  }

  /** Leave the rink for good: off the ice and walking normally. */
  release(): void {
    this.skate.release();
    this.motion = null;
    this.who.walker.drag = 1;
  }
}
