import { Frustum, Matrix4, Object3D, Quaternion, Sphere, Vector3, type Camera } from 'three';
import { FINGERS, type FingerPoseName } from '../../character/hands';
import type { Person } from '../../character/person';
import { loadDonkey, type DonkeyModel } from '../../open/animals';
import { Owned } from '../../open/dispose';
import { Wardrobe, type Outfit } from '../../open/clothing';
import { outfit, type Look } from '../../open/clothing-outfits';
import type { Actor, Stand } from '../../places/place';
import { Item, type HoldPose, type ItemSpec } from '../../play/item';
import type { Loan, MomentStage } from '../../play/moment';
import { BODY_RADIUS } from '../../play/walker';
import { rawKeys, type Keys } from '../shared/keys';
import { crowdGivesWay, flat, Props, someone, yawTo, type StoryContext } from '../shared/kit';

/*
 * The moves Siwa's people share: hands placed on things in the body's own space, people
 * walked back home out of sight, errands that survive a story ending, a companion who keeps
 * the player's pace. Nothing is kept in this module: what one place's stories share hangs
 * off that place (see `shared`), and goes with it.
 */

// ---------------------------------------------------------------- what the place's stories share

/** A donkey a date can be given to, and when it is about. */
export interface Muzzle { at(out: Vector3): Vector3 | null; eat(): void; look(at: Vector3 | null): void }

/** Shared by every story of one Siwa place, made by the first that asks and freed by the last that lets go. */
export interface Shared {
  readonly props: Props;
  /** Clothes for the place's people; null without a page (headless tests). */
  readonly wardrobe: Wardrobe | null;
  /** Raw keys for holding E while pouring; null without a window. */
  readonly keys: Keys | null;
  /** Donkeys that will take a date, registered by the stories that keep them. */
  readonly muzzles: Muzzle[];
  /** Tea poured at the camp tonight, glasses: the camp's guests notice. */
  poured: number;
  /** The donkey's model, loaded once for every donkey the stories keep; null without a page. */
  donkey: Promise<DonkeyModel | null> | null;
  /** Everything the shared things own, freed with the last story. */
  readonly own: Owned;
  users: number;
}

const SHARED = new WeakMap<object, Shared>();

/** The place's shared things; call `release` from the moment's `dispose`. */
export function shared(c: StoryContext): Shared {
  let s = SHARED.get(c.place);
  if (!s) {
    const own = new Owned();
    const page = typeof document !== 'undefined';
    const keys = typeof window !== 'undefined' ? own.add(rawKeys()) : null;
    s = { props: new Props(), wardrobe: page ? new Wardrobe(c.kit, own) : null, keys, muzzles: [], poured: 0, donkey: null, own, users: 0 };
    SHARED.set(c.place, s);
  }
  s.users++;
  return s;
}

export function release(c: StoryContext): void {
  const s = SHARED.get(c.place);
  if (!s || --s.users > 0) return;
  s.own.dispose();
  s.props.dispose();
  // The donkeys are gone with their stories: the model they were made from can go too.
  void s.donkey?.then((m) => m?.dispose());
  s.muzzles.length = 0;
  SHARED.delete(c.place);
}

/** The donkey model, loaded the first time a story asks; null in a test without a page or when it cannot load. */
export function donkeyModel(s: Shared): Promise<DonkeyModel | null> {
  if (!s.donkey) s.donkey = typeof document === 'undefined' ? Promise.resolve(null) : loadDonkey().catch(() => null);
  return s.donkey;
}

/** Put clothes on somebody; nothing happens without a page. The body walks meanwhile. */
export function dress(s: Shared, who: Actor, outfit: Outfit): void {
  if (!s.wardrobe) return;
  void s.wardrobe.dress(who.person, outfit).catch(() => {});
}

/**
 * Somebody with a name in the place's line-up (open/clothing-outfits), on their own body and in
 * their own clothes; or, for the few without one, the look given here.
 */
export async function person(c: StoryContext, s: Shared, name: string | Look, spot: Stand): Promise<Actor & { home: () => void }> {
  const look = typeof name === 'string' ? outfit(name) : name;
  const a = await someone(c, look.body, spot);
  dress(s, a, look);
  return a;
}

/** The ground the place stands on, for props: the open place's own, or the player's feet. */
export function groundOf(c: StoryContext): (x: number, z: number) => number {
  const open = c.place.open;
  if (open) return (x, z) => open.ground(x, z);
  const p = c.place.actors[0].person;
  return (x, z) => p.ground(x, z);
}

/**
 * Put a piece of furniture a story needs (a counter, a bench, a trestle) into the world, unless
 * the place already has something standing there: the place's own wins. It stays in every
 * stretch. Returns whether it was added.
 */
export function furnish(c: StoryContext, o: Object3D, name: string, x: number, z: number, w: number, d: number, top: number, yaw = 0): boolean {
  if (!c.place.world.isFree(x, z, 0.15)) return false;
  o.userData.stays = true;
  c.place.scene.add(o);
  const b = c.place.world.box(name, x, z, w, d, { yaw, y1: top });
  b.stays = true;
  return true;
}

/** Tell the crowd to leave these people room, when there is a crowd. */
export function makeRoom(c: StoryContext, actors: readonly Actor[]): void {
  const crowd = c.place.open?.crowd;
  if (crowd) crowdGivesWay(actors, crowd);
}

/** Keep a story's people from walking through the player. */
export function giveWay(actors: readonly Actor[], player: Actor): void {
  for (const a of actors) if (!a.walker.others.includes(player.walker)) a.walker.others = [...a.walker.others, player.walker];
}

// ---------------------------------------------------------------- things to hold

/** Put an item at rest in the world and remember it as home. */
export function rest(item: Item, x: number, y: number, z: number, yaw = 0): Item {
  item.object.position.set(x, y, z);
  item.object.rotation.set(0, yaw, 0);
  item.object.updateMatrixWorld(true);
  item.captureRest();
  item.home.copy(item.rest);
  return item;
}

/** An Item from a spec, in the scene, resting at a point. */
export function prop(scene: Object3D, spec: ItemSpec, x: number, y: number, z: number, yaw = 0): Item {
  scene.add(spec.object);
  return rest(new Item(spec), x, y, z, yaw);
}

/** Take an item back from whoever holds it and put it home. Safe at any time. */
export function recall(item: Item, hands: readonly { item: Item | null; detach(): unknown }[]): void {
  for (const h of hands) if (h.item === item) h.detach();
  item.held = false;
  item.setWorld(item.home);
  item.captureRest();
}

/** A transform at a point, turned about the vertical. */
export function at(x: number, y: number, z: number, yaw = 0): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw), new Vector3(1, 1, 1));
}

/** Put an item where someone's right hand is now, close the hand on it and lift it to `pose`. */
export async function holdNow(who: Actor, it: Item, pose: HoldPose): Promise<void> {
  it.object.visible = true;
  who.person.object.updateMatrixWorld(true);
  const palm = who.person.right.palmWorld(new Matrix4());
  it.setWorld(palm.multiply(new Matrix4().copy(it.spec.main.matrix).invert()));
  it.captureRest();
  await who.hands.pickUp(it, pose);
}

/**
 * The player picks an item up with the borrowed body: to a stand in front of it, then the
 * hand to it. True once it is in hand.
 */
export async function pickUpWith(s: MomentStage, loan: Loan, item: Item, face: number, gap = 0.48): Promise<boolean> {
  const p = s.player;
  const where = item.position(new Vector3());
  const stand = p.walker.workSpot({ x: where.x - Math.sin(face) * gap, z: where.z - Math.cos(face) * gap, yaw: face }, where, 'R');
  if (!(await loan.walkTo(stand, where)) || loan.left()) return false;
  if (p.hands.item) return false;
  await p.hands.pickUp(item, item.spec.carry);
  if (p.hands.item !== item) return false;
  s.carry(item);
  return true;
}

/** Where to stand to face someone at arm's length: in front when there is room, else the nearest free place round them. */
export function before(other: Actor, gap = 0.85): Stand {
  const o = other.person.position;
  const { world } = other.walker;
  const stand = (turn: number): Stand => {
    const yaw = other.person.yaw + turn;
    return { x: o.x + Math.sin(yaw) * gap, z: o.z + Math.cos(yaw) * gap, yaw: yaw + Math.PI };
  };
  for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6]) {
    const s = stand(turn);
    if (world.isFree(s.x, s.z, BODY_RADIUS)) return s;
  }
  return stand(0);
}

/** Stop whatever a body is playing without a zero fade (a zero fade on a fresh act fills the skeleton with NaN). */
export const stillNow = (a: Actor): void => a.person.stopActs(0.05);

// ---------------------------------------------------------------- hands placed by a story

/** A direction or point in a body's own space: right, up from the feet, forward. */
export type Body3 = readonly [right: number, up: number, forward: number];
/** Where a palm goes, in the body's space. */
export interface Goal { at: Body3; fingers: Body3; palm: Body3; pose: FingerPoseName }

const ease = (k: number): number => k * k * (3 - 2 * k);
const lerp3 = (a: Body3, b: Body3, k: number): Body3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** Mirror a right-hand goal for the left hand. */
export const mirror = (g: Goal): Goal => ({ at: [-g.at[0], g.at[1], g.at[2]], fingers: [-g.fingers[0], g.fingers[1], g.fingers[2]], palm: [-g.palm[0], g.palm[1], g.palm[2]], pose: g.pose });

/**
 * One arm placed by a story: the palm goes to goals in the body's own space and eases between
 * them, so it moves with the body (seated or standing). A thing put in it with `hold` follows
 * the real palm. The body's own animation has the arm whenever the weight is 0. Call `update`
 * every frame, before the body updates.
 */
export class Palm {
  private from: Goal | null = null;
  private to: Goal | null = null;
  private k = 1;
  private length = 1;
  private weight = 0;
  private want = 0;
  /** Added to the goal every frame: a twist, a saw stroke. */
  readonly wobble: [number, number, number] = [0, 0, 0];
  private held: Object3D | null = null;
  private readonly local = new Matrix4();
  private readonly v = new Vector3();
  private readonly f = new Vector3();
  private readonly n = new Vector3();
  private readonly x = new Vector3();
  private readonly m = new Matrix4();

  constructor(readonly person: Person, readonly side: 'L' | 'R') {}

  get on(): boolean { return this.want > 0 || this.weight > 0.001; }
  get arrived(): boolean { return this.k >= 1; }
  get holding(): Object3D | null { return this.held; }

  /** Move the palm to a goal over `seconds`; returns the seconds. */
  go(goal: Goal, seconds = 0.8): number {
    this.from = this.to && this.weight > 0.05 ? this.now() : goal;
    this.to = goal;
    this.k = this.from === goal ? 1 : 0;
    this.length = Math.max(seconds, 0.05);
    this.want = 1;
    return seconds;
  }

  /** Hand the arm back to the body. */
  free(): void { this.want = 0; }

  /** Let go at once, for resets. Whatever was held stays where it is. */
  clear(): void {
    this.want = 0;
    this.weight = 0;
    this.from = this.to = null;
    this.drop();
    const arm = this.person.arms[this.side];
    arm.weight = 0;
    arm.fingerWeight = 0;
    arm.fingers = FINGERS.relaxed;
  }

  /** From now on `o` follows this palm, kept as it is against the palm right now. */
  hold(o: Object3D): void {
    this.held = o;
    this.palmWorld(this.m);
    o.updateMatrixWorld(true);
    this.local.copy(this.m).invert().multiply(o.matrixWorld);
  }

  /** Stop carrying; the thing stays where it is in the world. */
  drop(): Object3D | null { const o = this.held; this.held = null; return o; }

  private palmWorld(out: Matrix4): Matrix4 {
    const hand = this.side === 'L' ? this.person.left : this.person.right;
    this.person.object.updateMatrixWorld(true);
    return hand.palmWorld(out);
  }

  private now(): Goal {
    const k = ease(this.k);
    const a = this.from!;
    const b = this.to!;
    return { at: lerp3(a.at, b.at, k), fingers: lerp3(a.fingers, b.fingers, k), palm: lerp3(a.palm, b.palm, k), pose: this.k > 0.6 ? b.pose : a.pose };
  }

  update(dt: number, fade = 0.35): void {
    if (!this.on || !this.to) return;
    this.k = Math.min(this.k + dt / this.length, 1);
    this.weight = this.want ? Math.min(this.weight + dt / fade, 1) : Math.max(this.weight - dt / fade, 0);
    const g = this.now();
    const p = this.person;
    const s = Math.sin(p.yaw);
    const c = Math.cos(p.yaw);
    const w = this.wobble;
    const [r, u, fw] = [g.at[0] + w[0], g.at[1] + w[1], g.at[2] + w[2]];
    this.v.set(p.position.x - c * r + s * fw, p.position.y + u, p.position.z + s * r + c * fw);
    const dir = (b: Body3, out: Vector3): Vector3 => out.set(-c * b[0] + s * b[2], b[1], s * b[0] + c * b[2]).normalize();
    dir(g.fingers, this.f);
    dir(g.palm, this.n).addScaledVector(this.f, -this.n.dot(this.f)).normalize();
    this.x.crossVectors(this.f, this.n);
    const arm = p.arms[this.side];
    arm.palm.makeBasis(this.x, this.f, this.n).setPosition(this.v);
    arm.weight = ease(this.weight);
    arm.fingerWeight = arm.weight;
    arm.fingers = FINGERS[g.pose];
    if (!this.want && this.weight === 0) { this.from = this.to = null; arm.weight = 0; arm.fingerWeight = 0; arm.fingers = FINGERS.relaxed; }
  }

  /** After the body has updated: whatever is held goes where the palm really is. */
  after(): void {
    if (!this.held) return;
    this.palmWorld(this.m).multiply(this.local);
    const parent = this.held.parent;
    if (parent) { parent.updateWorldMatrix(true, false); this.m.premultiply(new Matrix4().copy(parent.matrixWorld).invert()); }
    this.m.decompose(this.held.position, this.held.quaternion, this.held.scale);
    this.held.updateMatrixWorld(true);
  }
}

/** A palm goal for a hand flat on a level surface `up` metres high, `forward` in front, `right` across. */
export const flatOn = (right: number, up: number, forward: number, pose: FingerPoseName = 'relaxed'): Goal => ({ at: [right, up, forward], fingers: [0, 0, 1], palm: [0, -1, 0], pose });
/** A palm goal round something held upright (a rope, a handle, a glass), fingers wrapped across. */
export const round = (right: number, up: number, forward: number, pose: FingerPoseName = 'wrap'): Goal => ({ at: [right, up, forward], fingers: [-1, 0, 0.25], palm: [0, 0, 1], pose });
/** Held out, palm up, offering something on it. */
export const offer = (right: number, up: number, forward: number): Goal => ({ at: [right, up, forward], fingers: [0, 0.1, 1], palm: [0, 1, 0], pose: 'plate' });

// ---------------------------------------------------------------- people going home, unseen

const SIGHT = 45;

/**
 * People going back to where a story starts. Nobody vanishes and reappears in view: a reset
 * sends them walking back, and they are placed there only once the camera looks elsewhere or
 * is more than 45 m off, or when they get there on foot.
 */
export class Homes {
  private readonly spots = new Map<Actor, { x: number; z: number; yaw: number; put: () => void }>();
  private readonly pending = new Set<Actor>();
  private readonly frustum = new Frustum();
  private readonly view = new Matrix4();
  private readonly sphere = new Sphere(new Vector3(), 1.1);
  constructor(private readonly camera: Camera | { position: Vector3 }) {}

  add(a: Actor, spot: { x: number; z: number; yaw: number }, put: () => void): void { this.spots.set(a, { ...spot, put }); }

  /** Back to the start once nobody sees it; walks there meanwhile. */
  later(a: Actor): void {
    const s = this.spots.get(a);
    if (!s) return;
    this.pending.add(a);
    a.manual = false;
    stillNow(a);
    a.person.lookTarget = null;
    if (!a.person.seat && flat(a.person.position, s) > 0.4) void a.walker.goTo(s.x, s.z, s.yaw, 1.2);
  }

  /** At once, whoever might see. */
  now(a: Actor): void { this.pending.delete(a); this.spots.get(a)?.put(); stillNow(a); }

  waiting(a: Actor): boolean { return this.pending.has(a); }
  get idle(): boolean { return this.pending.size === 0; }

  /** Whether the camera could see a point (raised by `up`) within 45 m. */
  sees(p: Vector3, up = 0.9): boolean {
    const cam = this.camera as Camera;
    if (!cam.isCamera || cam.position.distanceToSquared(p) > SIGHT * SIGHT) return false;
    this.view.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.view);
    this.sphere.center.set(p.x, p.y + up, p.z);
    return this.frustum.intersectsSphere(this.sphere);
  }

  update(): void {
    for (const a of this.pending) {
      const s = this.spots.get(a)!;
      const there = !a.walker.busy && flat(a.person.position, s) < 0.4;
      if (there || !a.person.object.visible || !this.sees(a.person.position)) { this.pending.delete(a); s.put(); stillNow(a); continue; }
      if (!a.walker.busy && !a.person.seat) void a.walker.goTo(s.x, s.z, s.yaw, 1.2);
    }
  }

  /** Before a story begins again: wait for everyone to be back, placing the rest at the end. */
  async ready(s: MomentStage, seconds = 20): Promise<void> {
    if (this.pending.size === 0) return;
    await s.time.until(() => this.pending.size === 0, seconds);
    for (const a of [...this.pending]) this.now(a);
  }
}

// ---------------------------------------------------------------- walking

/**
 * Somewhere a person is going, driven from `update`: the director stops every walk when a
 * moment ends, and this sets off again from wherever the body stands until it arrives.
 */
export class Errand {
  private to: { x: number; z: number; yaw?: number } | null = null;
  private pace = 1.3;
  private then: (() => void) | null = null;
  constructor(private readonly a: Actor) {}
  go(to: { x: number; z: number; yaw?: number }, pace = 1.3, then: (() => void) | null = null): void { this.to = to; this.pace = pace; this.then = then; void this.a.walker.goTo(to.x, to.z, to.yaw ?? null, pace); }
  stop(): void { this.to = null; this.then = null; }
  get going(): boolean { return this.to !== null; }
  update(): void {
    if (!this.to || this.a.walker.busy || this.a.person.seat) return;
    if (flat(this.a.person.position, this.to) < 0.45) {
      const then = this.then;
      this.to = null;
      this.then = null;
      then?.();
      return;
    }
    void this.a.walker.goTo(this.to.x, this.to.z, this.to.yaw ?? null, this.pace);
  }
}

/**
 * Somebody who walks along with the player: half a step behind and to one side, at the
 * player's own speed, catching up with a short trot when left behind. Nobody sets a slower
 * pace. Driven from `update`; `stop` leaves them standing where they are.
 */
export class Alongside {
  private on = false;
  private readonly goal = { x: 0, z: 0 };
  private sinceGo = 0;
  constructor(private readonly a: Actor, private readonly player: () => Actor, private readonly side = 1, private readonly back = 0.55) {}
  start(): void { this.on = true; this.sinceGo = 1; }
  stop(): void { if (this.on) this.a.walker.cancel(); this.on = false; }
  get going(): boolean { return this.on; }
  /** The pace they walk at right now, m/s: the player's, more while catching up. */
  static pace(playerSpeed: number, gap: number): number {
    return Math.min(3.8, Math.max(0.9, playerSpeed + Math.max(0, gap - 0.9) * 1.4));
  }
  update(dt: number): void {
    if (!this.on) return;
    this.sinceGo += dt;
    const me = this.player().person;
    const s = Math.sin(me.yaw);
    const c = Math.cos(me.yaw);
    // Beside and a little behind: right of the player is (-cos, sin).
    const gx = me.position.x - s * this.back - c * 0.75 * this.side;
    const gz = me.position.z - c * this.back + s * 0.75 * this.side;
    const gap = flat(this.a.person.position, { x: gx, z: gz });
    const still = me.speed < 0.15;
    if (still && gap < 0.6) {
      if (this.a.walker.busy && gap < 0.3) this.a.walker.cancel();
      return;
    }
    if (flat(this.goal, { x: gx, z: gz }) < 0.4 && this.a.walker.busy && this.sinceGo < 0.5) return;
    this.goal.x = gx;
    this.goal.z = gz;
    this.sinceGo = 0;
    void this.a.walker.goTo(gx, gz, still ? yawTo(this.a.person.position, me.position) : me.yaw, Alongside.pace(me.speed, gap));
  }
}

// ---------------------------------------------------------------- waiting

/** Wait for the player to be free (nobody else's story talking to them) and still near. */
export async function whenFree(s: MomentStage, near: () => boolean, seconds = 120): Promise<boolean> {
  let calm = 0;
  let t = 0;
  while (t < seconds && near() && calm < 1.5) await s.time.run(1 / 30, (_k, dt) => { t += dt; calm = s.quiet ? calm + dt : 0; });
  return near() && calm >= 1.5;
}

/**
 * When to stop waiting for an answer: after `seconds` of silence near by, or as soon as the
 * player is `away` metres off. Each call starts a new count.
 */
export function silence(s: MomentStage, where: () => { x: number; z: number }, seconds: number, away = 9): () => boolean {
  let over = false;
  void s.time.wait(seconds).then(() => { over = true; }).catch(() => {});
  return () => over || flat(s.player.person.position, where()) > away;
}

/** A line or a wait that may be cut short when the story ends. */
export function aside(p: Promise<unknown>): void { p.catch(() => {}); }

export { flat, yawTo };
