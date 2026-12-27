import { BoxGeometry, Matrix4, type Mesh, type Object3D, Vector3 } from 'three';
import type { Actor } from '../places/place';
import type { MomentStage } from '../play/moment';
import { Arm, bodyPoint, coloured, inHand, leave, mirror, type ArmGoal } from './season-kit';

/** Hand goals for the right hand; the left mirrors them. */
const POCKET: ArmGoal = { at: [0.19, 0.93, 0.03], fingers: [0, -1, 0.1], palm: [-1, 0, 0], pose: 'plate' };
const READ: ArmGoal = { at: [0.08, 1.24, 0.3], fingers: [-0.3, 0.55, 0.8], palm: [-0.15, 0.8, -0.55], pose: 'plate' };
const EAR: ArmGoal = { at: [0.12, 1.5, 0.02], fingers: [0, 1, -0.25], palm: [-1, 0.1, 0.1], pose: 'plate' };
const MOUTH: ArmGoal = { at: [0.08, 1.36, 0.22], fingers: [-0.25, 1, 0.15], palm: [-0.35, 0, -1], pose: 'plate' };
const seen = new Vector3();
const HOLDS = { read: READ, ear: EAR, mouth: MOUTH };
export type PhoneHold = keyof typeof HOLDS;

/** Only one story at a time may use Noor's phone. */
let owner: string | null = null;
/** Seconds of quiet the phone keeps between one story and the next. */
export const PHONE_GAP = 25;
export const phoneOwner = (): string | null => owner;
export function claimPhone(id: string): boolean { if (owner && owner !== id) return false; owner = id; return true; }
export function releasePhone(id: string): void { if (owner === id) owner = null; }
/** Nobody has the phone: for when the town is unloaded with a story still holding it. */
export function clearPhone(): void { owner = null; }

/**
 * A good moment for the phone: nobody else's story close by, not in the middle of
 * doing something with the hands, not on the way to a landmark's door.
 */
export function calm(s: MomentStage, driving: boolean, mine: string): boolean {
  if (owner && owner !== mine) return false;
  if (s.car && !driving) return false;
  return !s.player.hands.holding && s.quiet;
}

/** Noor's phone: out of the pocket, held to read, to the ear or to the mouth, and back. */
export class Phone {
  readonly prop: Mesh;
  /** Where the phone's voice comes from: the phone, or the car's speakers. */
  readonly voice = new Vector3();
  private arm: Arm | null = null;
  /** The story holding the phone, to turn her eyes to the screen while she reads. */
  private stage: MomentStage | null = null;
  /** Where the screen is, for her eyes. */
  private readonly screen = (): Vector3 => this.prop.getWorldPosition(seen);
  private out = false;
  /** Going back into the pocket on its own, after the story was cut short. */
  private stowing = false;

  constructor(private readonly scene: Object3D) {
    this.prop = coloured([
      [new BoxGeometry(0.07, 0.145, 0.008), 0x1d1f24],
      [new BoxGeometry(0.063, 0.133, 0.001), 0xd6e2ee, new Matrix4().makeTranslation(0, 0, 0.0045)],
    ], false);
    this.prop.visible = false;
    scene.add(this.prop);
  }

  get inHand(): boolean { return this.out; }

  /**
   * Take it out of the pocket and hold it. False when the hands are busy or she is driving,
   * or when they were taken (a wheel, handlebars, something picked up) on the way.
   */
  async take(s: MomentStage, hold: PhoneHold): Promise<boolean> {
    if (this.out) { await this.hold(s, hold); return this.out; }
    if (s.car) return false;
    const me = s.player;
    const side = me.hands.holding ? (me.hands.item?.spec.hand === 'L' ? 'R' : 'L') : 'R';
    if (me.hands.holding && me.hands.item?.spec.second) return false;
    this.stage = s;
    const arm = this.arm = new Arm(me.person, side);
    await s.time.wait(arm.go(this.goal(POCKET), 0.65) + 0.12);
    // Every wait is a chance for update() to have put the phone away: check it is still ours.
    if (this.arm !== arm || s.car) { if (this.arm === arm) { arm.clear(); this.arm = null; } return false; }
    inHand(this.prop, me.person, side, new Matrix4().makeTranslation(0, 0.035, 0.008));
    this.prop.visible = true;
    this.out = true;
    s.sound('take-phone', this.prop.getWorldPosition(new Vector3()));
    await s.time.wait(arm.go(this.goal(HOLDS[hold]), 0.8));
    if (this.arm !== arm || !this.out) return false;
    this.look(s, hold);
    return true;
  }

  async hold(s: MomentStage, hold: PhoneHold): Promise<void> {
    const arm = this.arm;
    if (!this.out || !arm) return;
    if (hold !== 'read') s.gaze(null);
    await s.time.wait(arm.go(this.goal(HOLDS[hold]), 0.6));
    if (this.arm !== arm || !this.out) return;
    this.look(s, hold);
  }

  /** Eyes on the screen while reading; at the ear or the mouth they wander where they like. */
  private look(s: MomentStage, hold: PhoneHold): void { s.gaze(hold === 'read' && this.out ? this.screen : null); }

  /** Back into the pocket. */
  async away(s: MomentStage): Promise<void> {
    const arm = this.arm;
    if (!this.out || !arm) return;
    s.gaze(null);
    await s.time.wait(arm.go(this.goal(POCKET), 0.75) + 0.1);
    // Getting into the car or onto the bike on the way already put it back.
    if (this.arm !== arm || !this.out) return;
    this.stow();
    arm.free();
    s.sound('put-phone', s.player.person.position);
  }

  private stow(): void {
    leave(this.prop, this.scene);
    this.prop.visible = false;
    this.out = false;
    this.stage?.gaze(null);
  }

  private goal(g: ArmGoal): ArmGoal { return this.arm?.side === 'L' ? mirror(g) : g; }

  /** Every frame: the arm, where the voice is, and her eyes on the screen while reading. */
  update(dt: number, s: { car: { position: Vector3 } | null; player: Actor } | null): void {
    const arm = this.arm;
    if (s?.car) this.voice.copy(s.car.position).setY(s.car.position.y + 1.2);
    else if (this.out) this.prop.getWorldPosition(this.voice);
    else if (s) bodyPoint(s.player.person, [0, 1.5, 0], this.voice);
    if (!arm) return;
    if (this.stowing && arm.arrived) { this.stowing = false; this.stow(); arm.free(); }
    // A wheel or something picked up takes the hand: the phone goes back where it lives.
    if (this.out && (arm.taken || s?.car)) { this.stow(); arm.clear(); this.arm = null; return; }
    arm.update(dt);
    if (!arm.on) this.arm = null;
  }

  /** Put it away without the story's clock, which may have stopped. */
  putAwaySoon(): void {
    if (!this.out || !this.arm) return;
    this.arm.go(this.goal(POCKET), 0.75);
    this.stowing = true;
  }

  clear(): void {
    this.stowing = false;
    if (this.out || this.prop.parent !== this.scene) this.stow();
    this.prop.visible = false;
    this.arm?.clear();
    this.arm = null;
    this.out = false;
    this.stage = null;
  }
}

/** Typing a few words: thumb taps, a pause, sent. */
export async function typeOut(s: MomentStage, phone: Phone, words: number): Promise<void> {
  for (let i = 0; i < words; i++) {
    s.sound('tap', phone.voice);
    await s.time.wait(0.22 + (i % 3) * 0.07);
  }
  s.sound('sent', phone.voice);
}

/**
 * Wait for a good moment: at least `after` seconds into the stretch (or `early` came true
 * after a short while), then for a calm spot. Then the phone is this story's.
 */
export async function whenCalm(s: MomentStage, id: string, after: number, options: { early?: () => boolean; driving?: boolean } = {}): Promise<void> {
  let t = 0;
  // Never straight after another story on the phone: a little quiet in between.
  let free = PHONE_GAP;
  for (;;) {
    await s.time.wait(0.25);
    t += 0.25;
    free = owner && owner !== id ? 0 : free + 0.25;
    if ((t > after || (t > 20 && options.early?.())) && free >= PHONE_GAP && calm(s, options.driving ?? false, id) && claimPhone(id)) return;
  }
}
