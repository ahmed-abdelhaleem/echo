import { Vector3 } from 'three';
import { angleTo, clamp, damp } from '../character/clips';
import type { FingerPose } from '../character/hands';
import type { Motion } from '../places/place';
import { BODY_RADIUS } from '../play/walker';
import { Carriage, measure, SIDES, Track, type Build, type Side } from './carriage';
import type { Mover, MotionEvent, MotionListener, Water } from './types';

/** Numbers of design 1.5, in one place. */
export const SWIM = {
  /** Breaststroke, m/s; with Shift a harder stroke; and the head-up paddle of a half-pushed stick. */
  speed: 0.9,
  hurry: 1.4,
  easy: 0.55,
  /** Seconds per stroke at each pace. */
  cycle: 2.0,
  hurryCycle: 1.55,
  easyCycle: 2.2,
  /** Most the heading turns, rad/s. */
  turn: 1.6,
  /** Seconds she treads water, left alone, before she lies back. */
  floatAfter: 2.5,
  /** Seconds to lie back from upright, to come up again, and between upright and swimming. */
  roll: 1.9,
  rise: 1.1,
  tread: 0.8,
  /** Glide: share of the speed kept after a second of not stroking. */
  glide: 0.5,
} as const;

/** Fingers together and straight, barely cupped: a swimmer's hand. */
export const FLAT_HAND: FingerPose = [0.1, 0.05, 0.04, 0.05, 0.07];

/*
 * One stroke of breaststroke, phase 0..1, studied against side, front and underwater footage
 * of club and recreational swimmers:
 *
 *   0.00-0.17  out-sweep: from the stretch the palms turn out and press wide, to 1.6 shoulder
 *              widths, a hand's depth down; the head is still in the water
 *   0.17-0.31  in-sweep, the fast part: elbows stay high, forearms and hands sweep down, back
 *              and in under the chin; the chest rides up on it, the hips drop, she breathes
 *   0.31-0.46  the hands shoot forward together just under the surface, elbows squeezed in;
 *              the heels are drawn up to the seat, knees no wider than the hips, feet turned out
 *   0.46-0.60  the whip kick: feet out, round and together, the body stretched over it
 *   0.60-1.00  the glide: arms long, legs together, toes pointed, face in the water
 *
 * Numbers are metres. The stroke's hands are placed against the water, from the shoulder in
 * the level frame: out from the midline, ahead along the heading, down. Legs are from the
 * pelvis in the body's frame: out, up the body, out of the chest (down, for a swimmer).
 */

/** Palm: [out, ahead, down,  fingers along (out, ahead, down),  palm facing (out, ahead, down),  elbow pole (out, ahead, down)]. */
const ARM = new Track([
  [0.00, -0.14, 0.525, 0.085, 0.0, 1, 0.05, 0.25, 0, 1, 1, 0.1, -0.5],
  [0.07, -0.05, 0.52, 0.1, 0.2, 1, 0.05, 0.75, 0, 0.7, 1, 0.1, -0.5],
  [0.17, 0.27, 0.41, 0.2, 0.55, 1, 0.1, 0.8, -0.25, 0.55, 1, 0.1, -0.7],
  [0.23, 0.26, 0.2, 0.34, 0.2, 0.35, 0.9, 0.15, -0.95, 0.3, 1, 0.3, -0.7],
  [0.28, 0.06, 0.07, 0.33, -0.5, 0.45, 0.75, -0.75, -0.55, 0.35, 0.9, -0.3, -0.2],
  [0.32, -0.1, 0.1, 0.27, -0.25, 0.95, 0.25, -0.85, 0.0, 0.55, 0.5, -0.8, 0.3],
  [0.39, -0.13, 0.33, 0.21, -0.05, 1, 0.08, -0.5, 0, 0.87, 0.5, -0.5, 0.5],
  [0.47, -0.14, 0.525, 0.085, 0.0, 1, 0.05, 0.1, 0, 1, 1, 0.1, -0.5],
]);

/** Ankle: [out, up, fwd,  knee pole (out, up, fwd),  ankle stretch, feet turned out]. */
const LEG = new Track([
  [0.00, 0.035, -0.83, -0.03, 0.0, 0, 1, 1.05, 0.0],
  [0.28, 0.035, -0.83, -0.03, 0.0, 0, 1, 1.05, 0.0],
  [0.37, 0.1, -0.6, -0.08, 0.05, -0.1, 1, 0.3, 0.3],
  [0.45, 0.2, -0.34, -0.12, 0.02, -0.2, 1, -0.55, 0.85],
  [0.5, 0.38, -0.5, -0.03, -0.1, -0.1, 1, -0.6, 0.9],
  [0.55, 0.34, -0.72, 0.01, 0.0, 0, 1, -0.2, 0.55],
  [0.61, 0.08, -0.82, -0.01, 0.0, 0, 1, 0.8, 0.1],
  [0.66, 0.035, -0.83, -0.03, 0.0, 0, 1, 1.05, 0.0],
]);

/** Body: [pitch, pelvis under the surface, spine bend, head pitch, speed share, shoulders shrugged, hips roll]. */
const BODY = new Track([
  [0.00, 1.48, 0.185, -0.1, -0.1, 0.9, 0.7, 0],
  [0.10, 1.46, 0.19, -0.14, -0.14, 0.85, 0.6, 0],
  [0.19, 1.42, 0.2, -0.24, -0.26, 1.0, 0.35, 0],
  [0.26, 1.36, 0.22, -0.4, -0.42, 1.25, 0.1, 0],
  [0.32, 1.33, 0.235, -0.48, -0.46, 0.9, 0.15, 0],
  [0.4, 1.37, 0.225, -0.3, -0.2, 0.45, 0.4, 0],
  [0.47, 1.44, 0.205, -0.1, 0.04, 0.55, 0.65, 0],
  [0.55, 1.5, 0.185, 0.0, 0.08, 1.5, 0.7, 0],
  [0.63, 1.5, 0.18, -0.04, 0.0, 1.7, 0.7, 0],
  [0.8, 1.49, 0.182, -0.09, -0.09, 1.2, 0.7, 0],
]);

/** The same stroke with the head kept out: the body lies steeper, the back stays arched, the chin rides on the water. */
const BODY_EASY = new Track([
  [0.00, 1.26, 0.3, -0.52, -0.64, 0.9, 0.3, 0],
  [0.19, 1.24, 0.3, -0.55, -0.62, 1.0, 0.2, 0],
  [0.3, 1.2, 0.305, -0.6, -0.56, 1.1, 0.1, 0],
  [0.42, 1.23, 0.305, -0.56, -0.6, 0.5, 0.2, 0],
  [0.55, 1.28, 0.295, -0.5, -0.66, 1.45, 0.3, 0],
  [0.7, 1.27, 0.297, -0.51, -0.65, 1.3, 0.3, 0],
]);

/** Where the stroke rests while she glides without a push. */
const GLIDE = 0.78;

/** On her back: the same layouts as ARM, LEG and BODY. */
const FLOAT_ARM = [0.44, -0.18, 0.03, 0.9, -0.45, 0.0, 0.0, 0.0, 1, 0.1, -1, -0.35];
const FLOAT_LEG = [0.16, -0.815, 0.07, 0.1, 0, 1, 0.5, 0.25];
const FLOAT_BODY = [-1.47, 0.11, 0.1, -0.02, 0, 0.0, 0];
/** Upright, treading: hands sculling out in front under the surface, legs working under her. */
const TREAD_ARM = [0.36, -0.14, 0.24, 0.9, 0.0, 0.45, 0.0, -1, 0.15, 0.6, -0.8, -0.3];
const TREAD_LEG = [0.13, -0.77, 0.03, 0.15, 0, 1, 0.5, 0.2];
const TREAD_BODY = [0.17, 0.565, -0.06, -0.08, 0, 0.2, 0];

export interface SwimOptions {
  /** Game time for the swell; a step counter of its own when left out. */
  clock?: () => number;
  /** The salt pool: she lies high and cannot sink, and floats from the start. */
  buoyant?: boolean;
}

/**
 * Everything she does out of her depth. Pushed, she swims breaststroke in the water, not on
 * it: hips a hand's breadth under, shoulders awash, the chest riding up to breathe on the
 * in-sweep and going back down along the glide. A half push, or `easy`, is the head-up paddle.
 * Left alone she comes upright and treads water, then lies back and floats; a push brings her
 * up and over again. With a mask she can keep her face in and look under.
 *
 * The body is carried by a `Seat` (carried), with its spine, head and shoulders set per frame
 * and the arm and leg solvers on targets in the body's frame. Steer it like a walker;
 * `release()` stands her up where she is.
 */
export class SwimMotion implements Motion {
  /** Camera while swimming; its numbers change in place as she floats or looks under. */
  readonly camera = { distance: 3.2, height: 1.05, lag: 1.3, fov: 50 };
  /** Where the stroke is, 0..1. */
  phase = GLIDE;
  speed = 0;
  /** 0 face down or upright .. 1 on her back. */
  floating = 0;
  /** 0 swimming .. 1 upright, treading water (also on the way to and from her back). */
  upright = 0;
  /** Face in the water with a mask. */
  under = false;
  /** Keep the head out while swimming, for talking with someone alongside; a half-pushed stick does the same. */
  easy = false;
  readonly carriage: Carriage;
  readonly build: Build;
  private yaw = 0;
  private turnRate = 0;
  private stroking = false;
  private still = 0;
  /** Seconds she has been upright and left alone. */
  private trod = 0;
  private holding = false;
  private time = 0;
  private hipY = NaN;
  /** 0 the full stroke .. 1 head up; and 0 breathing .. 1 face kept in. */
  private headUp = 0;
  private faceIn = 0;
  private readonly at = new Vector3();
  private readonly listeners = new Set<MotionListener>();
  private readonly arm: number[] = [];
  private readonly leg: number[] = [];
  private readonly body: number[] = [];
  private readonly easyBody: number[] = [];
  private readonly pole: [number, number, number] = [0, 0, 1];
  private readonly other: number[] = [];
  private readonly mixA: number[] = [];
  private readonly mixL: number[] = [];
  private readonly mixB: number[] = [];
  private readonly hipAt = new Vector3();
  private readonly palm = new Vector3();
  private readonly along = new Vector3();
  private readonly face = new Vector3();
  private readonly elbow = new Vector3();
  private readonly v = new Vector3();
  private readonly w = new Vector3();
  /** Mean of the speed share over one stroke, so the pace averages what it says. */
  private readonly mean: number;
  private readonly easyMean: number;

  constructor(readonly who: Mover, readonly water: Water, readonly options: SwimOptions = {}) {
    this.build = measure(who.person);
    this.carriage = new Carriage(who.person, this.build, 0.7);
    this.carriage.seat.head = { pitch: 0, yaw: 0, roll: 0 };
    this.carriage.seat.splay = { L: 0, R: 0 };
    this.carriage.together = 0.9;
    let sum = 0;
    let easy = 0;
    for (let i = 0; i < 200; i++) { sum += BODY.sample(i / 200, this.body)[4]; easy += BODY_EASY.sample(i / 200, this.body)[4]; }
    this.mean = sum / 200;
    this.easyMean = easy / 200;
  }

  get id(): 'swim' | 'float' { return this.floating > 0.5 ? 'float' : 'swim'; }

  /**
   * A current: the water carries her by (dx, dz) metres a second, world space, whatever she
   * does (swimming, treading, floating), until told otherwise; `drift(0, 0)` is still water.
   * It is the water that moves, so her stroke, her pace through the water and `speed` are
   * unchanged, and whatever stops a swimmer stops her drifting too. Set it once, or every
   * frame from where she is (`swim.drift(...flow(spot.x, spot.z))`).
   */
  drift(dx: number, dz: number): void {
    this.flow.set(Number.isFinite(dx) ? dx : 0, 0, Number.isFinite(dz) ? dz : 0);
  }
  private readonly flow = new Vector3();

  /** Hear strokes, kicks, breaths and rolls, e.g. for sound. Returns how to stop. */
  listen(fn: MotionListener): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** Is the body on this carriage now? */
  get holds(): boolean { return this.holding; }

  /** Take the body from wherever it stands into the water, heading as it faces. */
  begin(): void {
    const p = this.who.person;
    this.at.set(p.position.x, 0, p.position.z);
    this.yaw = p.yaw;
    this.speed = Math.min(p.speed, SWIM.speed);
    this.phase = this.speed > 0.2 ? 0 : GLIDE;
    this.floating = this.options.buoyant ? 1 : 0;
    // Walking in, she pushes off into the stroke; standing, she is upright in the water first.
    this.upright = this.options.buoyant || this.speed <= 0.2 ? 1 : 0;
    this.still = 0;
    this.hipY = NaN;
    this.holding = true;
    this.pose(0);
    p.seat = this.carriage.seat;
  }

  steer(dx: number, dz: number, hurry: boolean, dt: number): void {
    if (!this.holding) this.begin();
    this.time += dt;
    const buoyant = this.options.buoyant === true;
    const wish = Math.min(Math.hypot(dx, dz), 1);
    const pushing = wish > 0.08;
    this.still = pushing ? 0 : this.still + dt;
    // Stopping comes up from looking under.
    if (this.under && this.still > 1.2) this.under = false;
    // Left alone she comes upright, treads water, and after a while lies back; any push brings
    // her up and over again. Looking under, she lies face down where she is.
    this.trod = !pushing && this.upright === 1 ? this.trod + dt : 0;
    const lie = buoyant || (!this.under && this.trod > SWIM.floatAfter);
    const was = this.floating;
    this.floating = clamp(this.floating + (lie ? dt / SWIM.roll : -dt / SWIM.rise), 0, 1);
    if ((was === 0 && this.floating > 0) || (was === 1 && this.floating < 1)) this.emit('roll', 0.6);
    const settle = !pushing && !this.under && this.speed < 0.3 && !this.stroking;
    this.upright = clamp(this.upright + (this.floating > 0 || settle ? dt : -dt) / SWIM.tread, 0, 1);

    // On her back she goes head first, sculling: the heading is where her feet point.
    const back = this.floating > 0.5;
    if (pushing) {
      const want = Math.atan2(dx, dz) + (back && buoyant ? Math.PI : 0);
      const most = back ? 0.6 : SWIM.turn * (1 - 0.4 * this.upright);
      this.turnRate = damp(this.turnRate, clamp(angleTo(this.yaw, want) * 3, -most, most), 6, dt);
    } else this.turnRate = damp(this.turnRate, 0, 6, dt);
    this.yaw += this.turnRate * dt;

    const soft = this.easy || wish < 0.6;
    this.headUp = damp(this.headUp, soft && !this.under && !hurry ? 1 : 0, 2.2, dt);
    this.faceIn = damp(this.faceIn, this.under ? 1 : 0, 3, dt);

    const swimming = this.floating === 0 && this.upright < 0.45;
    const before = this.phase;
    if (swimming && (pushing || this.phase < GLIDE)) {
      // Once started, a stroke is finished; then she glides until pushed again.
      const cycle = hurry ? SWIM.hurryCycle : SWIM.cycle + (SWIM.easyCycle - SWIM.cycle) * this.headUp;
      this.phase += dt / (this.under ? cycle * 1.2 : cycle);
      if (this.phase >= 1) this.phase -= 1;
      if (!pushing && before < GLIDE && this.phase >= GLIDE) this.phase = GLIDE;
    }
    this.stroking = swimming && (pushing || before < GLIDE);
    if (crossed(before, this.phase, 0.08)) this.emit('stroke', hurry ? 1 : 0.7);
    if (crossed(before, this.phase, 0.3) && !this.under && this.headUp < 0.5) this.emit('breath', 0.6);
    if (crossed(before, this.phase, 0.5)) this.emit('kick', hurry ? 1 : 0.7);

    const e = this.headUp;
    const share = (BODY.sample(this.phase, this.body)[4] / this.mean) * (1 - e) + (BODY_EASY.sample(this.phase, this.easyBody)[4] / this.easyMean) * e;
    const full = hurry ? SWIM.hurry : SWIM.speed;
    const pace = (this.easy && wish >= 0.6 ? full * 0.85 : Math.max(full * wish, Math.min(SWIM.easy, full * wish * 1.4))) * (this.under ? 0.75 : 1);
    if (this.stroking) this.speed = damp(this.speed, pace * share * clamp(1.2 - Math.abs(this.turnRate) / 2.5, 0.4, 1), 5, dt);
    else if (back && buoyant && pushing) this.speed = damp(this.speed, -0.3 * wish, 1.5, dt);
    else this.speed *= Math.exp(Math.log(this.speed < 0 || this.upright > 0.5 ? 0.2 : SWIM.glide) * dt);
    this.at.x += (Math.sin(this.yaw) * this.speed + this.flow.x) * dt;
    this.at.z += (Math.cos(this.yaw) * this.speed + this.flow.z) * dt;
    // Piers, boats and the shore wall are solid for a swimmer too.
    this.who.walker.world.resolve(this.at, BODY_RADIUS);
    this.who.person.speed = Math.abs(this.speed);
    this.pose(dt);
  }

  /** Stand her up where she is, on the bed, and give the body back to the walker. */
  release(): void {
    if (!this.holding) return;
    this.holding = false;
    const p = this.who.person;
    p.place(this.at.x, this.at.z, this.yaw);
    p.seat = null;
    p.lookTarget = null;
    p.lean = 0;
    this.carriage.freeArms();
    this.under = false;
    this.floating = 0;
    this.upright = 0;
    this.speed = 0;
  }

  /** Put the mask's face in the water, or lift it. */
  lookUnder(on: boolean): void {
    this.under = on && this.floating < 0.5;
    this.still = 0;
  }

  private emit(event: MotionEvent, strength: number): void {
    for (const fn of this.listeners) fn(event, strength);
  }

  /** Fill in the carriage for this frame. */
  private pose(dt: number): void {
    const c = this.carriage;
    const b = this.build;
    const p = this.who.person;
    const kf = smooth(this.floating);
    const ku = smooth(this.upright) * (1 - kf);
    const e = this.headUp;
    const t = this.time;
    const buoyant = this.options.buoyant === true;

    // The stroke's own body, between the full stroke and the head-up one, or face down under a mask.
    const body = mix(BODY.sample(this.phase, this.body), BODY_EASY.sample(this.phase, this.easyBody), e, this.mixB);
    if (this.faceIn > 0.001) {
      const u = this.faceIn;
      // A snorkeller lies at the surface: back and the back of the head awash, eyes on the bed ahead.
      body[0] += (1.52 - body[0]) * u; body[1] += (0.135 - body[1]) * u; body[2] += (-0.03 - body[2]) * u; body[3] += (0.24 - body[3]) * u;
    }
    // Upright she bobs a little with her legs; on her back she rises and sinks with her breath.
    const tread = this.other;
    for (let i = 0; i < TREAD_BODY.length; i++) tread[i] = TREAD_BODY[i];
    tread[1] += 0.012 * Math.sin(t * 5.2);
    tread[0] += 0.03 * Math.sin(t * 1.3);
    mix(body, tread, ku, body);
    for (let i = 0; i < FLOAT_BODY.length; i++) tread[i] = FLOAT_BODY[i];
    tread[1] += (buoyant ? -0.07 : 0) + 0.012 * Math.sin(t * 1.5);
    mix(body, tread, kf, body);

    const swell = this.options.clock ? this.options.clock() : this.time;
    const surface = this.water.surfaceY(this.at.x, this.at.z, swell);
    // The body rides the swell a moment behind it, as a floating body does.
    this.hipY = Number.isNaN(this.hipY) || dt === 0 ? surface - body[1] : damp(this.hipY, surface - body[1], 6, dt);
    // Rolled a little by the swell and into a turn.
    const roll = 0.04 * Math.sin(swell * 2.1) * (1 - ku) + clamp(this.turnRate * 0.12, -0.15, 0.15) * (1 - kf);
    c.orient(this.at.x, this.hipY, this.at.z, this.yaw, body[0], roll);
    c.trunk(body[2], -roll * 0.6, 0);
    const between = 4 * kf * (1 - kf);
    if (between > 0.01) {
      // Lying back and coming up again, it is her head that stays at the water, not her hips.
      const lift = (surface + 0.03 - 0.08 * kf - c.headAt(this.v).y) * Math.min(1, between * 1.5);
      c.orient(this.at.x, this.hipY + lift, this.at.z, this.yaw, body[0], roll);
    }
    const head = c.seat.head!;
    head.pitch = body[3];
    // Head up, she looks where she turns.
    head.yaw = clamp(this.turnRate * 0.35, -0.5, 0.5) * Math.max(e * (1 - this.faceIn), ku);
    head.roll = roll * 0.5;
    p.lean = 0;
    p.lookTarget = null;

    const arm = ARM.sample(this.phase, this.arm);
    const leg = LEG.sample(this.phase, this.leg);
    // The arms leave the stroke first when she comes upright, so they never wave in the air.
    const ka = smooth(clamp(this.upright * 2.2, 0, 1)) * (1 - kf);
    const own = Math.max(ka, kf);
    for (const side of SIDES) {
      const s = side === 'L' ? 1 : -1;
      const o = this.other;
      c.collar(side, body[5] * (1 - kf), 0);
      // The stroke, against the water. Head up, the hands do not reach as far and stay deeper.
      const at = c.shoulderAt(this.palm, side).add(c.levelDir(this.v, side, arm[0], arm[1] * (1 - 0.12 * e), arm[2] + 0.03 * e));
      // Never out of the water: the hands slide forward under the surface.
      at.y = Math.min(at.y, surface - 0.05 - 0.04 * e);
      const along = c.levelDir(this.along, side, arm[3], arm[4], arm[5]);
      const face = c.levelDir(this.face, side, arm[6], arm[7], arm[8]);
      const elbow = c.levelDir(this.elbow, side, arm[9], arm[10], arm[11]);
      if (own > 0.001) {
        // Treading: both hands scull out and in under the surface, the palm leading each way.
        for (let i = 0; i < 12; i++) o[i] = TREAD_ARM[i];
        const sc = Math.sin(t * 3.2);
        o[0] += 0.14 * sc;
        o[2] += 0.03 * Math.cos(t * 6.4);
        o[6] += 0.5 * Math.cos(t * 3.2);
        // On her back: arms out from the sides, palms up, a slow small scull.
        const f = this.mixA;
        for (let i = 0; i < 12; i++) f[i] = FLOAT_ARM[i];
        const fl = Math.sin(t * 1.9 + (side === 'L' ? 0 : 0.6));
        f[0] += 0.03 * fl;
        f[1] += 0.04 * Math.cos(t * 1.9);
        f[6] += 0.3 * fl;
        mix(o, f, kf, o);
        at.lerp(c.shoulderAt(this.v, side).add(c.chestDir(this.w, side, o[0], o[1], o[2])), own);
        along.lerp(c.chestDir(this.v, side, o[3], o[4], o[5]), own);
        face.lerp(c.chestDir(this.v, side, o[6], o[7], o[8]), own);
        elbow.lerp(c.chestDir(this.v, side, o[9], o[10], o[11]), own);
      }
      c.palmWorld(side, 1, at, along, face, elbow, FLAT_HAND);

      const l = this.mixL;
      for (let i = 0; i < 8; i++) l[i] = leg[i];
      // Treading: long legs under her taking turns, a slow easy pedalling.
      for (let i = 0; i < 8; i++) o[i] = TREAD_LEG[i];
      const w = t * 3.6 + (side === 'L' ? 0 : Math.PI);
      o[0] += 0.05 * Math.sin(w);
      o[1] += 0.045 * Math.cos(w);
      o[2] += 0.14 * Math.sin(w);
      mix(l, o, ku, l);
      for (let i = 0; i < 8; i++) o[i] = FLOAT_LEG[i];
      o[2] += 0.015 * Math.sin(t * 1.1 + s);
      mix(l, o, kf, l);
      this.pole[0] = l[3]; this.pole[1] = l[4]; this.pole[2] = l[5];
      c.foot(side, l[0], l[1], l[2], this.pole, l[6]);
      c.seat.splay![side] = l[7];
      legLength(c, side, b, this.hipAt);
    }

    // The camera: behind and just over the water; on her back lower and closer; under, below the surface.
    const standHip = b.hip;
    const depth = surface - this.hipY;
    const want = this.under
      ? { distance: 2.2, height: standHip + depth - 1.45, lag: 1.2 }
      : kf > 0.5 ? { distance: 3.0, height: standHip + depth + 0.15, lag: 1.8 } : { distance: 3.2, height: standHip + depth + 0.1, lag: 1.3 };
    const r = dt > 0 ? 1 - Math.exp(-2.5 * dt) : 1;
    this.camera.distance += (want.distance - this.camera.distance) * r;
    this.camera.height += (want.height - this.camera.height) * r;
    this.camera.lag += (want.lag - this.camera.lag) * r;
  }

  /** Where the pelvis is now, for tests and the lab. */
  get pelvis(): Vector3 { return this.carriage.seat.hip; }
  /** The water line over the pelvis now. */
  surface(): number { return this.water.surfaceY(this.at.x, this.at.z, this.options.clock ? this.options.clock() : this.time); }
}

/**
 * The salt pool (design 2.4): nobody can sink. She lies high on her back from the moment
 * she is in, and sculls slowly, head first, where she is steered.
 */
export class FloatMotion extends SwimMotion {
  constructor(who: Mover, water: Water, options: Omit<SwimOptions, 'buoyant'> = {}) {
    super(who, water, { ...options, buoyant: true });
  }
}

/** The ankle a little short of a straight leg, so the knee never locks and pops. */
function legLength(c: Carriage, side: Side, b: Build, scratch: Vector3): void {
  const foot = c.seat.feet![side];
  const hip = c.point(scratch, side, b.hipOut, 0, 0);
  const d = foot.distanceTo(hip);
  const most = b.leg * 0.996;
  if (d > most) foot.sub(hip).multiplyScalar(most / d).add(hip);
}

const smooth = (x: number): number => x * x * (3 - 2 * x);

/** `a` towards `b` by `k`, into `out`. */
function mix(a: readonly number[], b: readonly number[], k: number, out: number[]): number[] {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) out[i] = a[i] + (b[i] - a[i]) * k;
  return out;
}

/** Did the phase pass `at` going from `a` to `b` (wrapping at 1)? */
function crossed(a: number, b: number, at: number): boolean {
  return a === b ? false : a < b ? a < at && b >= at : a < at || b >= at;
}
