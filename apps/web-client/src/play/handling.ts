import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, damp, minJerk, smooth } from '../character/clips';
import { FINGERS, type FingerPose, type FingerPoseName, type Hand, type JointPose } from '../character/hands';
import type { ArmTarget, Person } from '../character/person';
import { holdMatrix, type Grip, type HoldPose, type Item } from './item';
import { Cancelled, type Timeline } from './timeline';

/** Measured every time something is picked up, so tests can check the physical claims. */
export interface HandlingReport {
  item: string;
  /** How far the object moved before the hand reached it. */
  movedBeforeContact: number;
  /** Palm-to-grip distance when the fingers closed. */
  contactError: number;
  /** Largest palm-to-grip drift while held. */
  holdError: number;
  /** Distance from its resting place when let go. */
  releaseError: number;
  peakSpeed: number;
}

const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const qa = new Quaternion();
const qb = new Quaternion();
const ONE = new Vector3(1, 1, 1);
const m = new Matrix4();
const m2 = new Matrix4();
const UP = new Vector3(0, 1, 0);
const SIDES = ['L', 'R'] as const;
const UPPER_ARM = { L: 'Bip01_L_UpperArm', R: 'Bip01_R_UpperArm' } as const;
const m3 = new Matrix4();
/** Target height above the feet (m) against how much the body may give for it. */
const HEIGHTS = [0.05, 0.3, 0.45, 0.6, 0.68, 0.7, 0.9, 1.15];
/** Back bow in radians a reach at that height may use freely... */
const BOW = [1.0, 0.72, 0.45, 0.3, 0.2, 0.12, 0.08, 0.04];
/**
 * ...and at most, once shoulders, hips and turn are spent. Nothing at or above 0.7 m may bow
 * the back past 12 degrees (0.2 rad): people stand close, stretch the arm and bring the
 * shoulder and hip forward for a table, and only fold over for things near the floor.
 */
export const BOW_LIMIT = [1.25, 1.0, 0.68, 0.45, 0.35, 0.2, 0.2, 0.12];
/**
 * How far the hips may sink on bent knees, metres, all told. A table or a counter is reached
 * standing (at most 2 cm of soft knees, 3 cm with the legs' own give); between 0.45 and 0.7 m
 * the knees bend, more the lower it is, and the body still stands; only below that does it crouch.
 */
export const KNEES = [0.64, 0.52, 0.32, 0.17, 0.1, 0.012, 0.01, 0.008];
/** How far the hips may move forward over the front of the feet once the back is at its limit, metres. */
const SHIFT = [0.02, 0.03, 0.06, 0.08, 0.09, 0.08, 0.08, 0.06];
/** Share of the arm's full length a reach may use before the body gives; the IK keeps a little more. */
const REACH = 0.98;
/** Longest half step in toward something out of reach, metres. */
const HALF_STEP = 0.15;
/**
 * How far ahead of the body's centre the hands work comfortably, metres, by height: standing
 * at a table about 0.3; crouched, the knees go forward and the hands reach further.
 */
const COMFORT = [0.4, 0.38, 0.33, 0.3, 0.3, 0.3, 0.3, 0.3];
/** How far a shoulder may drop on the collarbone for a reach below it, metres. */
const DEPRESS = 0.08;

/** Piecewise-linear lookup over HEIGHTS. */
export function curve(h: number, values: readonly number[]): number {
  if (h <= HEIGHTS[0]) return values[0];
  for (let i = 1; i < HEIGHTS.length; i++) {
    if (h <= HEIGHTS[i]) return values[i - 1] + ((values[i] - values[i - 1]) * (h - HEIGHTS[i - 1])) / (HEIGHTS[i] - HEIGHTS[i - 1]);
  }
  return values[values.length - 1];
}

/** A palm further from the grip than this has not really taken hold. */
export const OUT_OF_REACH = 0.03;
/** How far a giver stretches toward a taker who is short, metres, and how fast. */
const OFFER = { most: 0.25, rate: 0.45, seconds: 1.3 };

/** Interpolate rigid transforms along a gently raised path. */
function between(from: Matrix4, to: Matrix4, s: number, lift: number, out: Matrix4, turn = s): Matrix4 {
  a.setFromMatrixPosition(from);
  b.setFromMatrixPosition(to);
  a.lerp(b, s).addScaledVector(UP, Math.sin(Math.PI * s) * lift);
  qa.setFromRotationMatrix(from);
  qb.setFromRotationMatrix(to);
  return out.compose(a, qa.slerp(qb, turn), ONE);
}

/**
 * Picks things up and puts them down.
 *
 * Before contact the hand moves and the object does not. From the moment the fingers
 * close, the object is fixed to the palm and goes wherever the palm really is, even if
 * the arm cannot quite reach. It is released only once it is back on a surface.
 */
export class Handling {
  item: Item | null = null;
  /** Where the held object should be right now. */
  private readonly goal = new Matrix4();
  private readonly palmToItem = new Matrix4();
  private readonly chest = new Vector3();
  private attached = false;
  private pose: HoldPose | null = null;
  private secondHeld = false;
  private readonly lastPosition = new Vector3();
  report: HandlingReport | null = null;
  readonly history: HandlingReport[] = [];
  onContact: ((item: Item) => void) | null = null;
  onRelease: ((item: Item) => void) | null = null;

  /**
   * Counts `detach`es. Every step of a reach, carry or release notes it when it starts and
   * stops (a `Cancelled`) once it has changed, so a reset in the middle of handing something
   * over leaves no step running on an object that is no longer held.
   */
  private claim = 0;

  constructor(private readonly person: Person, private readonly time: Timeline) {}

  /** `time.run` for one claim: ticks stop as soon as the claim is dropped, and the step then ends with `Cancelled`. */
  private async step(claim: number, seconds: number, tick: (s: number, dt: number) => void): Promise<void> {
    await this.time.run(seconds, (s, dt) => { if (claim === this.claim) tick(s, dt); });
    this.still(claim);
  }

  private still(claim: number): void { if (claim !== this.claim) throw new Cancelled(); }

  get holding(): boolean { return this.attached; }

  /**
   * What the fingers have closed on, or null. `item` is not this: it is set from the start of a
   * reach (a pick-up, or `receive` from another person's hand), while the object is still on its
   * table or in the giver's hand, so that the hand can be aimed at it. Ask `held` (or wait for
   * `contact()`) before doing anything with the object: sipping from it, moving it, saying whose it is.
   */
  get held(): Item | null { return this.attached ? this.item : null; }

  /**
   * Settles when the fingers next close on something: with the object, at once if they already
   * have. Rejects with `Cancelled` when the reach under way is dropped (a reset, an object out
   * of reach, a giver who was put back first).
   */
  contact(): Promise<Item> {
    if (this.attached && this.item) return Promise.resolve(this.item);
    return new Promise((resolve, reject) => { this.waiting.push({ resolve, reject }); });
  }

  private readonly waiting: { resolve(item: Item): void; reject(e: unknown): void }[] = [];

  /** Nobody waiting for a contact is left waiting for one that will not come. */
  private missed(): void {
    for (const w of this.waiting.splice(0)) w.reject(new Cancelled());
  }

  private hand(side: 'L' | 'R'): { hand: Hand; arm: ArmTarget } {
    return side === 'L' ? { hand: this.person.left, arm: this.person.arms.L } : { hand: this.person.right, arm: this.person.arms.R };
  }

  private get mainSide(): 'L' | 'R' { return this.taken?.side ?? this.item?.spec.hand ?? 'R'; }

  /** Move an empty hand onto a grip fixed in the world. */
  async reach(side: 'L' | 'R', target: () => Matrix4, approach: Vector3, fingers: FingerPoseName | JointPose, options: { seconds?: number; standoff?: number; meet?: (short: Vector3, dt: number) => void } = {}): Promise<number> {
    const claim = this.claim;
    const { hand, arm } = this.hand(side);
    const start = hand.palmWorld(new Matrix4());
    const goal = target();
    const distance = a.setFromMatrixPosition(start).distanceTo(b.setFromMatrixPosition(goal));
    const seconds = options.seconds ?? clamp(0.42 + distance * 0.75, 0.6, 1.15);
    const standoff = options.standoff ?? 0.075;
    const closed = typeof fingers === 'string' ? FINGERS[fingers] : fingers;
    arm.fingers = FINGERS.open;
    // The body starts to give with the arm, not after it, so a reach is one movement.
    const aim = { side, goal: new Matrix4(), weight: 0 };
    this.aim = aim;
    await this.step(claim, seconds, (t) => {
      const s = minJerk(t);
      const end = target();
      aim.goal.copy(end);
      aim.weight = smooth(t / 0.45);
      // Curve in through a point just off the surface so the hand never cuts the object.
      a.setFromMatrixPosition(start);
      c.setFromMatrixPosition(end);
      b.copy(c).addScaledVector(approach, standoff + distance * 0.12);
      const u = 1 - s;
      a.multiplyScalar(u * u).addScaledVector(b, 2 * u * s).addScaledVector(c, s * s);
      qa.setFromRotationMatrix(start).slerp(qb.setFromRotationMatrix(end), smooth(clamp(s * 1.15, 0, 1)));
      arm.palm.compose(a, qa, ONE);
      arm.weight = Math.max(arm.weight, smooth(t / 0.22));
      arm.fingerWeight = Math.max(arm.fingerWeight, smooth(t / 0.4));
      if (t > 0.72) arm.fingers = closed;
    });
    // Let the body finish leaning in if the arm is still short.
    const meet = options.meet;
    if (meet) {
      // Somebody holds it out: they stretch toward this hand, which follows what they hold.
      let past = 0;
      while (past < OFFER.seconds && this.error(hand, target()) >= 0.008) {
        await this.step(claim, 1 / 60, (_s, dt) => {
          past += dt;
          const end = target();
          aim.goal.copy(end);
          arm.palm.copy(end);
          meet(c.setFromMatrixPosition(hand.palmWorld(m)).sub(b.setFromMatrixPosition(end)), dt);
        });
      }
    } else await this.time.until(() => claim !== this.claim || this.error(hand, target()) < 0.008, 0.9);
    this.still(claim);
    await this.step(claim, 0.09, () => { if (meet) arm.palm.copy(target()); });
    if (this.aim === aim) this.aim = null;
    return this.error(hand, target());
  }

  /** Finger pose for a grip, fitted to the object's real thickness when it is known. */
  private closed(side: 'L' | 'R', by: Grip): FingerPose | JointPose {
    const shape = this.item?.spec.shape;
    return shape ? this.hand(side).hand.fit(by.matrix, shape, FINGERS[by.fingers]) : FINGERS[by.fingers];
  }

  private error(hand: Hand, target: Matrix4): number {
    return a.setFromMatrixPosition(hand.palmWorld(m)).distanceTo(b.setFromMatrixPosition(target));
  }

  async letGo(side: 'L' | 'R', approach: Vector3, seconds = 0.55): Promise<void> {
    // Not tied to a claim: drawing an empty hand back is safe after a reset, and stories
    // let go of what they detached.
    const { arm } = this.hand(side);
    const start = arm.palm.clone();
    arm.fingers = FINGERS.open;
    await this.time.wait(0.12);
    await this.time.run(seconds, (t) => {
      const s = minJerk(t);
      a.setFromMatrixPosition(start).addScaledVector(approach, 0.11 * s);
      arm.palm.copy(start).setPosition(a);
      arm.weight = 1 - smooth((t - 0.15) / 0.85);
      arm.fingerWeight = 1 - smooth((t - 0.3) / 0.7);
      if (t > 0.35) arm.fingers = FINGERS.relaxed;
    });
    arm.weight = 0;
    arm.fingerWeight = 0;
  }

  private gripWorld(g: Grip, out: Matrix4): Matrix4 {
    return out.multiplyMatrices(this.item!.object.matrixWorld, g.matrix);
  }

  private approachWorld(g: Grip): Vector3 {
    return g.approach.clone().transformDirection(this.item!.object.matrixWorld);
  }

  async pickUp(item: Item, pose: HoldPose = item.spec.inspect): Promise<HandlingReport> {
    const claim = this.claim;
    this.item = item;
    item.captureRest();
    const before = item.position(new Vector3());
    const report: HandlingReport = { item: item.id, movedBeforeContact: 0, contactError: 0, holdError: 0, releaseError: 0, peakSpeed: 0 };
    this.report = report;
    this.history.push(report);
    const spec = item.spec;
    const target = new Matrix4();
    report.contactError = await this.reach(this.mainSide, () => this.gripWorld(spec.main, target), this.approachWorld(spec.main), this.closed(this.mainSide, spec.main));
    report.movedBeforeContact = item.position(a).distanceTo(before);
    if (report.contactError > OUT_OF_REACH) {
      // Never let an object float beside a hand that did not get there.
      await this.letGo(this.mainSide, this.approachWorld(spec.main));
      this.still(claim);
      this.item = null;
      this.missed();
      return report;
    }
    this.attach();
    this.onContact?.(item);
    // Out of a shelf: straight out first, not turning, until it is clear.
    const pull = item.pullAt(item.rest, new Vector3());
    if (pull) {
      await this.slide(pull);
      // And a step back with it, to look at it away from the shelf.
      this.person.stepOut = pull.length();
    }
    await this.moveTo(pose, { seconds: 1.05, lift: spec.liftHeight ?? 0.07, second: true });
    this.still(claim);
    return report;
  }

  /** Move the held object straight by `by`, world metres, keeping how it is turned. */
  private async slide(by: Vector3): Promise<void> {
    const start = this.goal.clone();
    this.pose = null;
    await this.step(this.claim, clamp(0.35 + by.length() * 3, 0.5, 1.0), (t) => {
      const k = minJerk(t);
      this.goal.copy(start);
      this.goal.elements[12] += by.x * k;
      this.goal.elements[13] += by.y * k;
      this.goal.elements[14] += by.z * k;
    });
  }

  private attach(): void {
    this.offer.set(0, 0, 0);
    const item = this.item!;
    const { hand } = this.hand(this.mainSide);
    // Keep the tiny real offset between palm and object so nothing pops at contact.
    this.palmToItem.copy(hand.palmWorld(m)).invert().multiply(item.object.matrixWorld);
    this.goal.copy(item.object.matrixWorld);
    this.attached = true;
    item.held = true;
    item.position(this.lastPosition);
    for (const w of this.waiting.splice(0)) w.resolve(item);
  }

  private holdGoal(pose: HoldPose, out: Matrix4): Matrix4 {
    return holdMatrix(pose, this.chest, this.person.yaw, out);
  }

  /** Carry the held object from where it is to a pose in front of the body. */
  async moveTo(pose: HoldPose, options: { seconds?: number; lift?: number; second?: boolean } = {}): Promise<void> {
    const claim = this.claim;
    if (!this.item) throw new Cancelled();
    // From where it really is, stretched out or not.
    this.offer.set(0, 0, 0);
    const start = this.goal.clone();
    const end = new Matrix4();
    const second = options.second ? this.item!.spec.second : undefined;
    this.pose = null;
    if (!second && this.secondHeld) await this.releaseSecond();
    this.still(claim);
    const { hand, arm } = this.hand(this.mainSide === 'R' ? 'L' : 'R');
    let from: Matrix4 | null = null;
    const target = new Matrix4();
    const closed = second ? this.closed(this.mainSide === 'R' ? 'L' : 'R', second) : null;
    await this.step(claim, options.seconds ?? 0.8, (t) => {
      between(start, this.holdGoal(pose, end), minJerk(t), options.lift ?? 0.03, this.goal, minJerk(clamp((t - 0.12) / 0.88, 0, 1)));
      if (second && !this.secondHeld && t > 0.4) {
        from ??= hand.palmWorld(new Matrix4());
        const s = minJerk((t - 0.4) / 0.6);
        this.gripWorld(second, target);
        between(from, target, s, 0.02, arm.palm, smooth(clamp(s * 1.2, 0, 1)));
        arm.weight = Math.max(arm.weight, smooth((t - 0.4) / 0.2));
        arm.fingerWeight = arm.weight;
        arm.fingers = s > 0.7 ? closed! : FINGERS.open;
      }
    });
    if (second) this.secondHeld = true;
    this.pose = pose;
  }

  private async releaseSecond(): Promise<void> {
    const second = this.item!.spec.second!;
    const side = this.mainSide === 'R' ? 'L' : 'R';
    this.secondHeld = false;
    await this.letGo(side, this.approachWorld(second), 0.4);
  }

  /** Put the held object down at a world transform, by default where it came from. */
  async putDown(at?: Matrix4): Promise<HandlingReport> {
    const claim = this.claim;
    const item = this.item;
    if (!item) throw new Cancelled();
    const report = this.report!;
    const rest = at?.clone() ?? item.rest.clone();
    if (this.secondHeld) await this.releaseSecond();
    this.still(claim);
    this.pose = null;
    const start = this.goal.clone();
    const pull = item.pullAt(rest, new Vector3());
    if (pull) {
      // Back into a shelf: to just outside its place, already turned as it will sit, then straight in.
      const outside = rest.clone();
      outside.elements[12] += pull.x;
      outside.elements[13] += pull.y;
      outside.elements[14] += pull.z;
      await this.step(claim, 1.1, (t) => between(start, outside, minJerk(t), item.spec.liftHeight ?? 0.06, this.goal, minJerk(clamp(t / 0.85, 0, 1))));
      await this.slide(pull.negate());
    } else {
      await this.step(claim, 1.1, (t) => between(start, rest, minJerk(t), item.spec.liftHeight ?? 0.06, this.goal));
    }
    // Wait for the real object, not just the plan, to touch down.
    await this.time.until(() => claim !== this.claim || item.position(a).distanceTo(b.setFromMatrixPosition(rest)) < 0.004, 1.4);
    this.still(claim);
    report.releaseError = item.position(a).distanceTo(b.setFromMatrixPosition(rest));
    this.attached = false;
    if (report.releaseError > 0.004) {
      // Slide the last bit into place rather than jumping there.
      const short = item.object.matrixWorld.clone();
      await this.step(claim, 0.22, (t) => item.setWorld(between(short, rest, smooth(t), 0, m2)));
    }
    item.held = false;
    item.setWorld(rest);
    item.captureRest();
    this.onRelease?.(item);
    // The palm stays where it is while the fingers open.
    const { hand, arm } = this.hand(this.mainSide);
    hand.palmWorld(arm.palm);
    await this.letGo(this.mainSide, this.approachWorld(this.mainGrip));
    this.still(claim);
    this.item = null;
    this.taken = null;
    return report;
  }

  /**
   * Take something out of another person's hands. The giver keeps hold until these
   * fingers have closed, so there is always at least one hand on the object.
   *
   * A taker who is short is met: the giver stretches up to OFFER.most toward the hand. More than that
   * is a stand too far off, which tools/story-check.mjs reports.
   *
   * `item` is this taker's from the first moment of the reach; `held` (and `holding`) only from
   * contact. Anything that runs beside this (an `update`, a `time.until`) and asks "has she got
   * it?" must ask `held`: with `item` it starts sipping, eating or carrying about a second early,
   * while the giver still has the object, and a `moveTo` begun then drags it out of the giver's
   * hand the moment the fingers close.
   */
  async receive(from: Handling, side: 'L' | 'R', by: Grip, pose: HoldPose): Promise<HandlingReport> {
    const claim = this.claim;
    const item = from.item;
    if (!item) throw new Cancelled();
    this.item = item;
    this.taken = { side, grip: by };
    const report: HandlingReport = { item: item.id, movedBeforeContact: 0, contactError: 0, holdError: 0, releaseError: 0, peakSpeed: 0 };
    this.report = report;
    this.history.push(report);
    const target = new Matrix4();
    report.contactError = await this.reach(side, () => this.gripWorld(by, target), this.approachWorld(by), this.closed(side, by), { meet: (short, dt) => from.stretch(short, dt) });
    // The giver was reset while the hand was on its way: there is nothing left to take.
    if (from.item !== item) { this.detach(); throw new Cancelled(); }
    this.attach();
    this.onContact?.(item);
    from.release();
    // Still short: it settles into the palm as it is drawn in, rather than hang beside the hand.
    if (report.contactError > 0.008) {
      const loose = this.palmToItem.clone();
      const seated = by.matrix.clone().invert();
      void this.step(claim, 0.35, (t) => { if (this.attached && this.item === item) between(loose, seated, smooth(t), 0, this.palmToItem); }).catch(() => {});
    }
    await this.moveTo(pose, { seconds: 1.0, lift: 0.03 });
    this.still(claim);
    return report;
  }

  /** Open both hands and draw them back, leaving the object with whoever has it now. */
  release(): void {
    const item = this.item;
    if (!item) return;
    const main = this.approachWorld(this.mainGrip);
    const second = this.secondHeld ? this.approachWorld(item.spec.second!) : null;
    const [a1, a2] = this.mainSide === 'R' ? (['R', 'L'] as const) : (['L', 'R'] as const);
    this.attached = false;
    this.secondHeld = false;
    this.pose = null;
    this.item = null;
    this.taken = null;
    void this.letGo(a1, main).catch(() => {});
    if (second) void this.letGo(a2, second).catch(() => {});
  }

  private taken: { side: 'L' | 'R'; grip: Grip } | null = null;
  private get mainGrip(): Grip { return this.taken?.grip ?? this.item!.spec.main; }

  /** How far what is held is stretched toward whoever is taking it, world metres; see `receive`. */
  private readonly offer = new Vector3();

  /** Stretch what is held `by` further toward a taker's hand, as far as an arm gives. */
  private stretch(short: Vector3, dt: number): void {
    const d = short.length();
    if (!this.attached || d < 1e-4) return;
    this.offer.addScaledVector(short, Math.min(1, (OFFER.rate * dt) / d)).clampLength(0, OFFER.most);
  }

  /** Drop all claims on the object at once, for resets. */
  detach(): Item | null {
    const item = this.item;
    this.claim++;
    this.attached = false;
    this.secondHeld = false;
    this.pose = null;
    if (item) item.held = false;
    this.item = null;
    this.taken = null;
    this.missed();
    return item;
  }

  reset(): void {
    this.detach();
    for (const arm of [this.person.arms.L, this.person.arms.R]) {
      arm.weight = 0;
      arm.fingerWeight = 0;
      arm.fingers = FINGERS.relaxed;
    }
    this.bend = 0;
    this.bendRate = 0;
    this.rescue = 0;
    this.spentFor = 0;
    this.aim = null;
    this.person.protract.L = 0;
    this.person.protract.R = 0;
    this.person.depress.L = 0;
    this.person.depress.R = 0;
    this.person.lean = 0;
    this.person.drop = 0;
    this.person.shift = 0;
    this.person.stepIn = 0;
    this.person.stepOut = 0;
    this.person.twist = 0;
  }

  /** Before the body updates: set hand targets and lean toward them. */
  beforeBody(dt: number): void {
    const person = this.person;
    // Chest position without the current lean, so holding does not chase itself.
    this.chest.set(person.position.x, person.position.y + 1.3, person.position.z);
    // A hand holding something keeps its wrist as it took hold, or the thing would turn with it.
    person.arms[this.mainSide].flex = this.attached ? 0 : undefined;
    person.arms[this.mainSide === 'R' ? 'L' : 'R'].flex = this.secondHeld ? 0 : undefined;
    if (this.attached && this.item) {
      if (this.pose) {
        this.holdGoal(this.pose, this.goal);
        this.goal.elements[12] += this.offer.x;
        this.goal.elements[13] += this.offer.y;
        this.goal.elements[14] += this.offer.z;
      }
      const { arm } = this.hand(this.mainSide);
      arm.palm.multiplyMatrices(this.goal, m.copy(this.palmToItem).invert());
      arm.weight = 1;
      arm.fingerWeight = 1;
      if (this.secondHeld) {
        const other = this.hand(this.mainSide === 'R' ? 'L' : 'R').arm;
        other.palm.multiplyMatrices(this.goal, this.item.spec.second!.matrix);
        other.weight = 1;
        other.fingerWeight = 1;
      }
    }
    for (const side of SIDES) {
      const hand = side === 'L' ? this.person.left : this.person.right;
      hand.approach(this.person.arms[side].fingers, 1 - Math.exp(-11 * dt));
    }
    this.leanIn(dt);
  }

  /** After the body updates: the object goes where the palm actually ended up. */
  afterBody(dt: number): void {
    if (!this.attached || !this.item) return;
    const hand = this.mainSide === 'L' ? this.person.left : this.person.right;
    this.item.setWorld(hand.palmWorld(m3).multiply(this.palmToItem));
    const r = this.report;
    if (r && dt > 0) {
      const p = this.item.position(a);
      r.peakSpeed = Math.max(r.peakSpeed, Math.max(0, p.distanceTo(this.lastPosition) / dt - this.person.speed * 1.3));
      this.lastPosition.copy(p);
      const drift = b.setFromMatrixPosition(this.gripWorld(this.mainGrip, m)).distanceTo(c.setFromMatrixPosition(hand.palmWorld(m3)));
      r.holdError = Math.max(r.holdError, drift);
    }
  }

  /** Effort spent closing a reach, 0..1.25: shoulders first, then a turn, then knees and back. */
  private bend = 0;
  private bendRate = 0;
  /** Where a reach under way will end, so the body can move with the arm. */
  private aim: { side: 'L' | 'R'; goal: Matrix4; weight: number } | null = null;
  /** Height of the lowest active palm target above the feet; decides how the body may bend. */
  private height = 1.3;
  /** How short each arm still is, 0..1, reused every frame. */
  private readonly reachShort = { L: 0, R: 0 };
  /** How steeply down from the shoulder the target is: 0 level, 1 straight down. */
  private down = 0;
  /** How much lower than it is a target out of a standing reach is treated, metres; see leanIn. */
  private rescue = 0;
  /** How long the body has been bent as far as it goes with the hand still short, seconds. */
  private spentFor = 0;

  /**
   * Close the gap between shoulder and hand target the way people do: the shoulder comes
   * forward and the chest turns toward the target first; only then do the knees and back
   * give, and the back gives little unless the target is low. The real shoulder is measured
   * every frame, so this holds for any body and any target.
   */
  private leanIn(dt: number): void {
    const person = this.person;
    let gap = -1;
    let twist = 0;
    let height = Infinity;
    const reach = this.reachShort;
    reach.L = 0;
    reach.R = 0;
    let down = -1;
    let far = 0;
    const cos = Math.cos(person.yaw);
    const sin = Math.sin(person.yaw);
    for (const side of SIDES) {
      const hand = side === 'L' ? person.left : person.right;
      const arm = person.arms[side];
      if (arm.weight < 0.05) continue;
      // Where the wrist must go, after the hand has tipped as far as it comfortably can.
      person.wristFor(hand, arm.palm, a, arm.flex);
      person.bone(UPPER_ARM[side]).getWorldPosition(b);
      const short = a.distanceTo(b) - person.armLength * REACH;
      gap = Math.max(gap, short * arm.weight - (1 - arm.weight) * 0.4);
      if (arm.weight > 0.3) down = Math.max(down, (b.y - a.y) / Math.max(a.distanceTo(b), 0.1));
      a.sub(person.position);
      // How high the thing itself is, where the palm goes, decides how the body may give.
      if (arm.weight > 0.3) height = Math.min(height, arm.palm.elements[13] - person.position.y);
      const ahead = sin * a.x + cos * a.z;
      const sign = side === 'R' ? 1 : -1;
      // How far out to this hand's own side the target is; the shoulder is about 0.17 out.
      const outward = -sign * (cos * a.x - sin * a.z);
      // A target out ahead, or across the body, turns the chest so the working shoulder
      // leads, up to about 25 degrees.
      const turn = clamp((ahead - 0.18) * 1.1 + clamp(0.17 - outward, 0, 0.3) * 0.9, 0, 0.42);
      twist += sign * turn * arm.weight;
      reach[side] = clamp((short + 0.08) / 0.12, 0, 1) * arm.weight;
      // How much further ahead than a comfortable working distance the hand has to go.
      if (arm.weight > 0.3 && short > -0.02) far = Math.max(far, sin * (arm.palm.elements[12] - person.position.x) + cos * (arm.palm.elements[14] - person.position.z) - curve(arm.palm.elements[13] - person.position.y, COMFORT));
    }
    const aim = this.aim;
    if (aim && aim.weight > 0.01) {
      const hand = aim.side === 'L' ? person.left : person.right;
      person.wristFor(hand, aim.goal, a, this.attached && aim.side === this.mainSide ? 0 : undefined);
      person.bone(UPPER_ARM[aim.side]).getWorldPosition(b);
      gap = Math.max(gap, (a.distanceTo(b) - person.armLength * REACH) * aim.weight - (1 - aim.weight) * 0.4);
      down = Math.max(down, (b.y - a.y) / Math.max(a.distanceTo(b), 0.1));
      height = Math.min(height, aim.goal.elements[13] - person.position.y);
      if (gap > -0.02) far = Math.max(far, sin * (aim.goal.elements[12] - person.position.x) + cos * (aim.goal.elements[14] - person.position.z) - curve(aim.goal.elements[13] - person.position.y, COMFORT));
    }
    // A last centimetre is closed at an even pace, not ever more slowly.
    const wanted = this.bend <= 0 && gap <= 0 ? 0 : clamp(gap > 0.002 ? Math.max(gap * 18, 0.5) : gap * 18, -2, 2.6);
    this.bendRate = damp(this.bendRate, wanted, 13, dt);
    this.bend = clamp(this.bend + this.bendRate * dt, 0, 1.25);
    if (this.bend === 0 || this.bend === 1.25) this.bendRate = 0;
    // With the hands at rest these drift back to standing, so the next reach starts the same
    // whatever the last one was.
    this.height = damp(this.height, height < Infinity ? height : 1.3, 9, dt);
    this.down = damp(this.down, down > -1 ? down : 0, 9, dt);
    // Last resort: everything a standing body has is spent and the hand is still short (a grip
    // from below, a stand too far off). Rather than miss, give as if the thing were lower, a
    // little at a time. The playtest flags it, so the grip or the stand gets fixed instead.
    // Only for a real miss that lasts: a few millimetres short is left short rather than bowed
    // for, and a hand still on its way is not short yet.
    this.spentFor = this.bend >= 1.249 && gap > 0.012 ? this.spentFor + dt : 0;
    if (this.spentFor > 0.5) this.rescue = Math.min(this.rescue + 0.3 * dt, 0.3);
    else if (gap < -0.01 || this.bend < 1) this.rescue = Math.max(this.rescue - 0.6 * dt, 0);
    const h = this.height - this.rescue;
    // How far the back may bow for a target this high, the hard limit once all else is
    // spent, and how far the knees give: a dip for a low table, a crouch for the floor.
    const easy = curve(h, BOW);
    const hard = curve(h, BOW_LIMIT);
    // Bent knees bring the hand closer only to things below the shoulder, not far across.
    const below = smooth((this.down - 0.3) / 0.4);
    const knees = curve(h, KNEES) * below;
    const e = this.bend;
    // For a table or a counter the knees and the weight go first and the back last; lower
    // down, knees and hips fold together.
    const high = smooth((h - 0.55) / 0.2);
    const backFrom = 0.3 + 0.25 * high;
    const spent = clamp((e - 1) / 0.25, 0, 1);
    person.lean = easy * clamp((e - backFrom) / (1 - backFrom), 0, 1) + (hard - easy) * spent;
    // Past the free bow the knees give a little more too, so the back is not left to do it all,
    // but never past what this height allows: a table is reached standing.
    person.drop = Math.min(knees * smooth((e - 0.1) / (0.8 - 0.35 * high)) + 0.08 * spent * below, curve(h, KNEES));
    // The weight goes onto the balls of the feet and the hips follow the hand a little.
    person.shift = curve(h, SHIFT) * smooth((e - 0.6) / 0.6);
    // Before the back gives, a half step in toward something too far ahead, where there is room
    // for it (the walker decides). It is what is still left to step, so it ends once there.
    person.stepIn = Math.min(far, HALF_STEP) * smooth((e - 0.15) / 0.3);
    const shoulders = smooth(e / 0.3);
    // A reach that is still short at the end gets the whole shoulder blade behind it, and for
    // something below the chest the shoulder drops too, which is most of how a standing body
    // gets a hand down to a table.
    const protract = 0.055 + 0.02 * spent;
    const depress = DEPRESS * below * smooth(e / 0.6);
    for (const side of SIDES) {
      const k = Math.max(shoulders * Math.sign(reach[side]), reach[side] * 0.5);
      person.protract[side] = damp(person.protract[side], protract * k, 10, dt);
      person.depress[side] = damp(person.depress[side], depress * Math.sign(reach[side]), 10, dt);
    }
    person.twist = damp(person.twist, twist * (0.55 + 0.45 * smooth(e / 0.5)), 6, dt);
  }
}
