import {
  BoxGeometry, CylinderGeometry, DoubleSide, Frustum, Group, Matrix4, Mesh, MeshStandardMaterial, SphereGeometry, Sphere, TorusGeometry, Vector3, type Camera, type Object3D,
} from 'three';
import { boat, LIVERIES } from '../../open/boats';
import { smallBoat } from '../../places/redsea/smallboat';
import { Wardrobe } from '../../open/clothing';
import { outfit, OUTFITS as OUTFIT_NAMES } from '../../open/clothing-outfits';
import { Owned } from '../../open/dispose';
import type { Actor, CastName, Stand } from '../../places/place';
import { grip, Item, type Grip, type HoldPose, type ItemSpec } from '../../play/item';
import type { Loan, MomentStage } from '../../play/moment';
import type { Walker } from '../../play/walker';
import { rawKeys, type Keys } from '../shared/keys';
import { back, crowdGivesWay, flat, Props, someone, walk as walkOn, yawTo, type Part, type StoryContext } from '../shared/kit';

/*
 * What Marsa Sadaf's stories share: the place's ground and roads, one set of prop materials,
 * one keyboard, the small props people hand each other, and the few moves every story makes
 * (walk along at the player's pace, go home unseen, notice being passed by). Nothing is kept
 * in this module: what is shared hangs off the place it was made for and goes with it.
 */

export type Ctx = StoryContext;
export type Person = Actor & { home: () => void };

// ---------------------------------------------------------------- one per place

/**
 * What one story leaves for another across the day: the boat that went out in the morning is
 * back on the slip in the afternoon; the planks Baba fitted stay on the hull.
 */
export interface Day {
  /** How the north wind went at the slip, if it was answered. */
  wind: 'push' | 'captain' | 'nets' | null;
  /** Planks planed true and fitted to the hull, 0..3. */
  planks: number;
  /** She wears a bracelet from Seif. */
  bracelet: boolean;
  /** The hut's mask is hers for the afternoon. */
  mask: boolean;
  /** Baba has his bread. */
  bread: boolean;
}

/** Made once for a place, freed when the last of its stories lets go of it. */
export interface Shared {
  props: Props;
  /** Boats in vertex colours, both sides drawn (open/boats). */
  hulls: MeshStandardMaterial;
  day: Day;
  keys: Keys;
  /** Dresses the story's people. */
  wardrobe: Wardrobe;
  /** Anything else outside the scene: listeners, materials not in the scene at unload. */
  own: Owned;
  users: number;
  /** Every story person of the place, so that two of them never take the same spot beside her. */
  people: Actor[];
  /** Whoever is walking along beside her just now: company, never an obstacle. */
  escorts: Set<Actor>;
}
/** Keyed by the place, so it goes with it; a WeakMap is the one collection a module may hold (architecture 3.7). */
const PER_PLACE = new WeakMap<object, Shared>();

/** The place's shared things, made on first use. Every story that calls this calls `release` from its `dispose`. */
export function shared(c: Ctx): Shared {
  let s = PER_PLACE.get(c.place);
  if (!s) {
    const own = new Owned();
    const props = new Props();
    own.add(props);
    const hulls = own.add(new MeshStandardMaterial({ name: 'story boats', vertexColors: true, side: DoubleSide, roughness: 0.6 }));
    s = { props, hulls, day: { wind: null, planks: 0, bracelet: false, mask: false, bread: false }, keys: own.add(rawKeys()), wardrobe: new Wardrobe(c.kit, own), own, users: 0, people: [], escorts: new Set() };
    PER_PLACE.set(c.place, s);
  }
  s.users++;
  return s;
}
export function release(c: Ctx): void {
  const s = PER_PLACE.get(c.place);
  if (!s) return;
  if (--s.users <= 0) { s.own.dispose(); PER_PLACE.delete(c.place); }
}

/** Height of the place's own ground. Stories never assume one. */
export const groundOf = (c: Ctx): ((x: number, z: number) => number) => c.place.open?.ground ?? (() => 0);
export const roadOf = (c: Ctx): ((x: number, z: number) => boolean) => c.place.open?.onRoad ?? (() => false);

/**
 * Somebody for a story, at their spot, kept out of the crowd's near ground and given room by
 * it. `home` puts them back.
 */
export async function person(c: Ctx, who: string, spot: Stand): Promise<Person> {
  // A named person of the journey comes with a body and clothes (open/clothing-outfits); anyone else is a bare cast body.
  const look = OUTFIT_NAMES.includes(who) ? outfit(who) : null;
  const name = (look?.body ?? who) as CastName;
  const a = await someone(c, name, spot);
  c.place.open?.crowd?.reserve(name);
  PER_PLACE.get(c.place)?.people.push(a);
  if (look) await shared(c).wardrobe.dress(a.person, look);
  return a;
}
/** The crowd leaves these people room as it does the player. */
export function giveRoom(c: Ctx, people: readonly Actor[]): void {
  const crowd = c.place.open?.crowd;
  if (crowd) crowdGivesWay(people, crowd);
  const me = c.place.actors[0];
  for (const a of people) if (!a.walker.others.includes(me.walker)) a.walker.others = [...a.walker.others, me.walker];
  // And she walks round them, not through them (the man at the sweet-potato cart, Baba at his plank). Only while they
  // are to be seen: somebody waiting unseen for his scene, or gone for the day, is in nobody's way.
  const escorts = PER_PLACE.get(c.place)?.escorts;
  for (const a of people) me.walker.others.push(standing(a, escorts));
}
/** A story person as the player's walker meets them: where they stand while they are drawn, nowhere while they are not. */
function standing(a: Actor, escorts?: Set<Actor>): Walker {
  const nowhere = new Vector3(1e6, 0, 1e6);
  // Standing or sitting only: somebody on the move finds his own way round her (she is in his walker's `others`), and
  // somebody walking along beside her must never pin her against a wall on a metre of pavement.
  const inTheWay = (): boolean => a.person.object.visible && !a.walker.busy && a.person.speed < 0.15 && !escorts?.has(a);
  const person = { get position(): Vector3 { return inTheWay() ? a.person.position : nowhere; } };
  return { person } as unknown as Walker;
}

// ---------------------------------------------------------------- moves

export { flat, yawTo };
export const walk = (c: Ctx, a: Actor, to: { x: number; z: number; yaw?: number }, pace = 1.3): Promise<void> => walkOn(a, to, pace, roadOf(c));
/** A point `d` metres from `a` toward `b`. */
export const toward = (a: { x: number; z: number }, b: { x: number; z: number }, d: number): { x: number; z: number } => {
  const l = Math.max(flat(a, b), 1e-6);
  return { x: a.x + ((b.x - a.x) / l) * d, z: a.z + ((b.z - a.z) / l) * d };
};
/** Stop a body's acts without a zero fade (a zero fade on an act started this frame fills the skeleton with NaN). */
export const still = (a: Actor): void => a.person.stopActs(0.05);
/** The right gesture clip for a body: talk, listen, nod, laugh. */
export const clip = (a: Actor, what: 'talk' | 'listen' | 'accept' | 'laugh' | 'idle' | 'wait' | 'look' | 'wave' | 'shrug' | 'sitIdle' | 'sitLook' | 'work' | 'drink' | 'claps'): string => {
  const f = a.person.style === 'f';
  switch (what) {
    case 'talk': return f ? 'f_gestic_talk_relaxed_01' : 'm_gestic_talk_relaxed_01';
    case 'listen': return f ? 'f_gestic_listen_neutral_01' : 'm_gestic_listen_neutral_01';
    case 'accept': return f ? 'f_gestic_listen_accept_01' : 'm_gestic_listen_accept_01';
    case 'laugh': return f ? 'f_gestic_laugh_low' : 'm_gestic_laugh_low';
    case 'idle': return f ? 'f_idle_neutral_02' : 'm_idle_neutral_02';
    case 'wait': return f ? 'f_idle_waiting_01' : 'm_idle_waiting_01';
    case 'look': return f ? 'f_idle_look_around_01' : 'm_idle_look_around_01';
    case 'wave': return f ? 'f_wave_01' : 'm_wave_01';
    case 'shrug': return f ? 'f_gestic_shrug_01' : 'm_gestic_listen_accept_01';
    case 'sitIdle': return f ? 'f_sit_chair_idle_relaxed_01' : 'm_sit_chair_idle_relaxed_01';
    case 'sitLook': return f ? 'f_sit_chair_idle_look_around' : 'm_sit_chair_idle_look_around';
    case 'work': return 'm_work_table';
    case 'drink': return f ? 'f_drink_drinking' : 'm_gestic_listen_neutral_01';
    case 'claps': return f ? 'f_claphands_01' : 'm_claphands_01';
  }
};

/**
 * Walk alongside the player at the player's own pace (design 0: nobody sets a slower one),
 * half a step behind and to one side, catching up with short trots. Call `update` every frame.
 */
export class Alongside {
  private on = false;
  private since = 1;
  private readonly to = { x: 0, z: 0 };
  /** Which side of her to walk on: 1 her right, -1 her left. */
  side = 1;
  /** How far beside and behind. */
  gap = { across: 0.85, behind: 0.25 };
  /** Stop at the kerb rather than follow her into the road; false for a grown-up crossing with her. */
  kerb = true;
  constructor(private readonly c: Ctx, private readonly a: Actor) {}
  get going(): boolean { return this.on; }
  start(side = 1): void { this.on = true; this.side = side; this.since = 1; PER_PLACE.get(this.c.place)?.escorts.add(this.a); }
  stop(): void { PER_PLACE.get(this.c.place)?.escorts.delete(this.a); if (this.on) { this.on = false; this.a.walker.cancel(); } }
  update(dt: number): void {
    if (!this.on || this.a.person.seat) return;
    this.since += dt;
    const me = this.c.place.actors[0].person;
    const s = Math.sin(me.yaw);
    const k = Math.cos(me.yaw);
    // Her right is (-cos, sin).
    const x = me.position.x - s * this.gap.behind - k * this.gap.across * this.side;
    const z = me.position.z - k * this.gap.behind + s * this.gap.across * this.side;
    const moving = me.speed > 0.25;
    // Two people never share one side of her: if somebody else of the place already walks where this one would
    // (her father on the way home, when a boy or a shopkeeper joins her), this one takes her other side.
    for (const o of PER_PLACE.get(this.c.place)?.people ?? []) {
      if (o === this.a || o.person === me || !o.person.object.visible) continue;
      if (flat(o.person.position, { x, z }) < 0.75 && flat(o.person.position, me.position) < 1.6) { this.side = -this.side; return; }
    }
    const off = flat(this.a.person.position, { x, z });
    if (!moving && off < 0.5) {
      // She stopped: stop beside her and turn to her.
      if (this.a.walker.busy && off < 0.35) this.a.walker.cancel();
      return;
    }
    // Not into the road after her: whoever walks along waits at the kerb (a child above all).
    if (this.kerb && (roadOf(this.c)(x, z) || roadOf(this.c)((x + this.a.person.position.x) / 2, (z + this.a.person.position.z) / 2))) {
      if (this.a.walker.busy) this.a.walker.cancel();
      return;
    }
    if (this.since < 0.25 && this.a.walker.busy) return;
    if (flat(this.to, { x, z }) < 0.3 && this.a.walker.busy) return;
    this.since = 0;
    this.to.x = x;
    this.to.z = z;
    // Her speed, a little more to close a gap, a trot when well behind; never slower than a stroll.
    const pace = Math.min(Math.max(me.speed * 1.05 + Math.max(0, off - 0.6) * 0.9, 1.0), off > 2.5 ? 3.2 : 2.6);
    void this.a.walker.goTo(x, z, moving ? null : yawTo({ x, z }, me.position), pace);
  }
}

/**
 * Has the player passed by without stopping? True once she has been within `near` of a
 * point and is now further than `far` from it. A moment only starts inside its radius, which
 * is always inside `far`, so having been met counts as having come near even if nobody asked
 * while she was close (a line was being said). The told-back line for silence is written
 * then, well before the game's own leaving distance would drop the moment unrecorded.
 */
export function passedBy(s: MomentStage, at: () => Vector3, near: number, far: number): () => boolean {
  let came = s.distance(at()) < Math.max(near, far);
  return () => {
    const d = s.distance(at());
    if (d < near) came = true;
    return came && d > far;
  };
}

/**
 * People going back to where a story starts, never in front of the player: they walk there,
 * and are only put in place once the camera looks elsewhere, is far off, or they arrive.
 */
export class Homes {
  private readonly spots = new Map<Actor, { x: number; z: number; yaw: number; put: () => void }>();
  private readonly pending = new Set<Actor>();
  private readonly frustum = new Frustum();
  private readonly m = new Matrix4();
  private readonly sphere = new Sphere(new Vector3(), 1.1);
  constructor(private readonly camera: Camera) {}
  add(a: Actor, spot: { x: number; z: number; yaw: number }, put: () => void): void { this.spots.set(a, { ...spot, put }); }
  later(a: Actor): void {
    const s = this.spots.get(a);
    if (!s) return;
    this.pending.add(a);
    a.manual = false;
    still(a);
    a.person.lookTarget = null;
    if (!a.person.seat && flat(a.person.position, s) > 0.4) void a.walker.goTo(s.x, s.z, s.yaw, 1.2);
  }
  now(a: Actor): void { this.pending.delete(a); this.spots.get(a)?.put(); still(a); }
  waiting(a: Actor): boolean { return this.pending.has(a); }
  sees(p: Vector3, up = 0.9): boolean {
    const cam = this.camera;
    if (!cam.isCamera || cam.position.distanceToSquared(p) > 45 * 45) return false;
    this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    this.sphere.center.set(p.x, p.y + up, p.z);
    return this.frustum.intersectsSphere(this.sphere);
  }
  update(): void {
    for (const a of this.pending) {
      const s = this.spots.get(a)!;
      const there = !a.walker.busy && flat(a.person.position, s) < 0.4;
      if (there || !a.person.object.visible || !this.sees(a.person.position)) { this.pending.delete(a); s.put(); still(a); continue; }
      if (!a.walker.busy && !a.person.seat) void a.walker.goTo(s.x, s.z, s.yaw, 1.2);
    }
  }
  async ready(s: MomentStage, seconds = 25): Promise<void> {
    if (this.pending.size === 0) return;
    await s.time.until(() => this.pending.size === 0, seconds);
    for (const a of [...this.pending]) this.now(a);
  }
}

/** Hide bodies and props far from the camera; nobody can tell them from a post past 70 m. */
export function hideFar(camera: Vector3, things: readonly (Actor | Object3D)[], r = 70): void {
  for (const t of things) {
    const o = 'person' in t ? t.person.object : t;
    if (o.parent?.parent && !('person' in t)) continue;
    o.visible = o.position.distanceToSquared(camera) < r * r;
  }
}
export { back };

// ---------------------------------------------------------------- holding things

/** An Item from a spec, in the scene, resting at a point. */
export function prop(scene: Object3D, spec: ItemSpec, x: number, y: number, z: number, yaw = 0): Item {
  scene.add(spec.object);
  const it = new Item(spec);
  rest(it, x, y, z, yaw);
  return it;
}
export function rest(it: Item, x: number, y: number, z: number, yaw = 0): Item {
  it.object.position.set(x, y, z);
  it.object.rotation.set(0, yaw, 0);
  it.object.updateMatrixWorld(true);
  it.captureRest();
  it.home.copy(it.rest);
  return it;
}
/** Take an item back from whoever has it and put it home. Safe any time. */
export function recall(it: Item, hands: readonly { item: Item | null; detach(): unknown }[]): void {
  for (const h of hands) if (h.item === it) h.detach();
  it.held = false;
  it.setWorld(it.home);
  it.captureRest();
}
/** Put an item where someone's right (or left) hand already is, close the hand on it and lift it to `pose`. */
export async function holdNow(who: Actor, it: Item, pose: HoldPose): Promise<void> {
  it.object.visible = true;
  who.person.object.updateMatrixWorld(true);
  const hand = (it.spec.hand ?? 'R') === 'L' ? who.person.left : who.person.right;
  const palm = hand.palmWorld(new Matrix4());
  it.setWorld(palm.multiply(new Matrix4().copy(it.spec.main.matrix).invert()));
  it.captureRest();
  await who.hands.pickUp(it, pose);
}
/** The player picks an item up with the borrowed body. True once it is in her hand. */
export async function pickUpWith(s: MomentStage, loan: Loan, it: Item): Promise<boolean> {
  const p = s.player;
  const at = it.position(new Vector3());
  const yaw = yawTo(p.person.position, at);
  const stand = p.walker.workSpot({ x: at.x - Math.sin(yaw) * 0.5, z: at.z - Math.cos(yaw) * 0.5, yaw }, at, it.spec.hand ?? 'R');
  if (!(await loan.walkTo(stand, at)) || loan.left()) return false;
  if (p.hands.item) return false;
  await p.hands.pickUp(it, it.spec.carry);
  if (p.hands.item !== it) return false;
  s.carry(it);
  return true;
}
/** Into a pocket or a bag at the hip: the hand drops and comes back empty. */
export async function stow(who: Actor, it: Item): Promise<void> {
  if (who.hands.item !== it) return;
  await who.hands.moveTo({ right: 0.2, up: -0.45, forward: 0.08, pitch: 0 }, { seconds: 0.6 });
  if (who.hands.item !== it) return;
  it.object.visible = false;
  who.hands.release();
}
/** A glass raised to the lips, from the chest. */
export const SIP: HoldPose = { right: 0.03, up: 0.08, forward: 0.18, pitch: -0.55, yaw: -0.2 };

/** Empty hands laid on something in the world: each palm follows its own `palm()` every frame until `lift`. One hand or both. */
export class Touch {
  private readonly palms: { L: (() => Matrix4) | null; R: (() => Matrix4) | null } = { L: null, R: null };
  constructor(private readonly a: Actor) {}
  get touching(): boolean { return !!(this.palms.L || this.palms.R); }
  async lay(side: 'L' | 'R', palm: () => Matrix4, approach: Vector3, fingers: 'plate' | 'wrap' | 'open' = 'plate'): Promise<void> {
    try {
      await this.a.hands.reach(side, palm, approach, fingers, { seconds: 0.7 });
      this.palms[side] = palm;
    } catch (e) {
      // A reach that was stopped half way leaves no arm held out.
      this.drop(side);
      throw e;
    }
  }
  update(): void {
    for (const side of ['L', 'R'] as const) { const palm = this.palms[side]; if (palm) this.a.person.arms[side].palm.copy(palm()); }
  }
  async lift(approach: Vector3): Promise<void> {
    const sides = (['L', 'R'] as const).filter((side) => this.palms[side]);
    for (const side of sides) this.palms[side] = null;
    await Promise.all(sides.map((side) => this.a.hands.letGo(side, approach, 0.45).catch(() => this.drop(side))));
  }
  clear(): void {
    for (const side of ['L', 'R'] as const) if (this.palms[side]) this.drop(side);
  }
  private drop(side: 'L' | 'R'): void {
    this.palms[side] = null;
    // The hand that carries something keeps its hold.
    if (this.a.hands.item && side === (this.a.hands.item.spec.hand ?? 'R')) return;
    const arm = this.a.person.arms[side];
    arm.weight = 0;
    arm.fingerWeight = 0;
  }
}
/** A palm frame in the world: at a point, fingers along one direction, palm facing another. */
export function palmAt(out: Matrix4, at: Vector3, along: Vector3, palm: Vector3): Matrix4 {
  const y = along.clone().normalize();
  const z = palm.clone().addScaledVector(y, -palm.dot(y)).normalize();
  const x = new Vector3().crossVectors(y, z);
  return out.makeBasis(x, y, z).setPosition(at);
}

// ---------------------------------------------------------------- props

const box = (w: number, h: number, d: number): BoxGeometry => new BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg = 12): CylinderGeometry => new CylinderGeometry(rt, rb, h, seg);
type P = Props;

/** Aish baladi, five round loaves in a thin bag, carried by the knot at the top. */
export function bread(p: P): ItemSpec {
  const g = new Group();
  const parts: Part[] = [];
  for (let i = 0; i < 5; i++) {
    const loaf = cyl(0.11, 0.11, 0.022, 16);
    parts.push(p.part(loaf, i % 2 ? 0xc89a5e : 0xbf8d50, 0, 0.04 + i * 0.024, 0, 0, i * 0.7, 0.06 * (i % 2 ? 1 : -1)));
  }
  // The bag, gathered at the top into a knot.
  parts.push(p.part(cyl(0.125, 0.12, 0.15, 14), 0xe8eef0, 0, 0.09), p.part(cyl(0.03, 0.06, 0.07, 8), 0xe8eef0, 0, 0.2), p.part(new TorusGeometry(0.03, 0.008, 6, 10), 0xe8eef0, 0, 0.245, 0, 0, 0, Math.PI / 2));
  g.add(p.solid(parts));
  return {
    id: 'bread', object: g, burden: 0.95, zoom: 34, liftHeight: 0.02,
    shape: { kind: 'box', min: [-0.02, 0.22, -0.02], max: [0.02, 0.26, 0.02] },
    main: grip([0, 0.25, 0], [1, 0, 0], [0, -1, 0], 'wrap', [0, 1, 0]),
    inspect: BREAD_HELD, carry: BREAD_HELD,
  };
}
export const BREAD_HELD: HoldPose = { right: 0.24, up: -0.68, forward: 0.08, pitch: 0, yaw: Math.PI / 2 };
/** Taken by the knot from the other side. */
export const BREAD_TAKE: Grip = grip([0, 0.25, 0], [-1, 0, 0], [0, -1, 0], 'wrap', [0, 1, 0]);

/** A small tea glass with dark tea, on a saucer-less rim: held round the glass. */
export function teaGlass(p: P): ItemSpec {
  const g = new Group();
  g.add(p.solid([p.part(cyl(0.028, 0.022, 0.085, 12), 0x6a2a12, 0, 0.042), p.part(cyl(0.031, 0.031, 0.01, 12), 0xd8e2e4, 0, 0.088)]));
  return {
    id: 'tea', object: g, zoom: 28, shape: { kind: 'cylinder', radius: 0.03, y0: 0, y1: 0.09 },
    main: grip([0.032, 0.045, 0], [0, 0.1, -1], [-1, 0, 0], 'mug', [1, 0, 0]),
    inspect: { right: 0.06, up: -0.02, forward: 0.3, pitch: 0, yaw: -0.4 },
    carry: { right: 0.15, up: -0.2, forward: 0.28, pitch: 0, yaw: -0.5 },
  };
}
export const GLASS_TAKE: Grip = grip([-0.032, 0.045, 0], [0, 0.1, 1], [1, 0, 0], 'mug', [-1, 0, 0]);
export const GLASS_HELD: HoldPose = { right: 0.12, up: -0.2, forward: 0.3, pitch: 0, yaw: Math.PI - 0.5 };

/** A tall glass of sahlab (cream, cinnamon on top) or karkadeh (deep red). */
export function juiceGlass(p: P, kind: 'sahlab' | 'karkadeh', id: string = kind): ItemSpec {
  const g = new Group();
  const fill = kind === 'sahlab' ? 0xf1e6cf : 0x8a1626;
  g.add(p.solid([p.part(cyl(0.036, 0.03, 0.12, 12), fill, 0, 0.06), p.part(cyl(0.038, 0.038, 0.012, 12), kind === 'sahlab' ? 0xa0623a : 0xc8d4d8, 0, 0.124)]));
  return {
    id, object: g, zoom: 30, shape: { kind: 'cylinder', radius: 0.036, y0: 0, y1: 0.13 },
    main: grip([0.04, 0.06, 0], [0, 0.1, -1], [-1, 0, 0], 'mug', [1, 0, 0]),
    inspect: { right: 0.06, up: -0.02, forward: 0.3, pitch: 0, yaw: -0.4 },
    carry: { right: 0.15, up: -0.2, forward: 0.28, pitch: 0, yaw: -0.5 },
  };
}

/** A child's pink plastic sandal (shibshib), lying flat; picked up from above by the strap. */
export function sandal(p: P): ItemSpec {
  const g = new Group();
  const sole = cyl(0.045, 0.045, 0.014, 12);
  sole.scale(1, 1, 2.1);
  g.add(p.solid([p.part(sole, 0xf07aa8, 0, 0.007), p.part(new TorusGeometry(0.035, 0.009, 6, 12, Math.PI), 0xff9cc4, 0, 0.012, 0.02, 0, Math.PI / 2, 0)]));
  return {
    id: 'sandal', object: g, zoom: 30, shape: { kind: 'box', min: [-0.04, 0, -0.09], max: [0.04, 0.05, 0.09] },
    main: grip([0, 0.07, 0.01], [0, 0, -1], [0, -1, 0], 'plate', [0, 1, 0]),
    inspect: { right: 0.04, up: -0.08, forward: 0.3, pitch: 0.6 },
    carry: { right: 0.22, up: -0.5, forward: 0.08, pitch: 1.3 },
  };
}

/** A carpenter's wooden smoothing plane, worked with the right hand on its back and the left on the knob. */
export function plane(p: P): ItemSpec {
  const g = new Group();
  g.add(p.solid([
    p.part(box(0.06, 0.05, 0.24), 0x8a6238, 0, 0.025), p.part(box(0.05, 0.01, 0.06), 0xb0b4b8, 0, 0.055, -0.02, -0.5),
    p.part(cyl(0.014, 0.016, 0.04, 8), 0x5a3a20, 0, 0.07, 0.075), p.part(box(0.022, 0.05, 0.05), 0x5a3a20, 0, 0.07, -0.08),
  ]));
  return {
    id: 'plane', object: g, zoom: 34, liftHeight: 0.03, shape: { kind: 'box', min: [-0.012, 0.045, -0.11], max: [0.012, 0.1, -0.05] },
    // Fingers forward over the back of the plane, palm down on its tote.
    main: grip([0, 0.1, -0.08], [0, -0.3, 1], [0, -1, 0], 'wrap', [0, 1, 0]),
    second: grip([0, 0.1, 0.075], [0, 0, 1], [0, -1, 0], 'wrap', [0, 1, 0]),
    inspect: PLANE_AT(0), carry: { right: 0.18, up: -0.45, forward: 0.2, pitch: 0 },
  };
}
/** The plane on the plank at trestle height, `k` 0 at the near end of a stroke, 1 at the far. */
export const PLANE_AT = (k: number, up = -0.36): HoldPose => ({ right: 0.05, up, forward: 0.22 + k * 0.34, pitch: 0, yaw: Math.PI });

/** A woven bracelet, small enough to hide in a fist. */
export function bracelet(p: P, colour: number): Mesh {
  return p.solid([p.part(new TorusGeometry(0.032, 0.005, 6, 18), colour)]);
}

/** A roasted sweet potato in a twist of paper. */
export function batata(p: P): ItemSpec {
  const g = new Group();
  const tuber = new SphereGeometry(0.035, 10, 8);
  tuber.scale(1, 1, 2.4);
  g.add(p.solid([p.part(tuber, 0x6a3418, 0, 0.04, 0.02), p.part(box(0.09, 0.003, 0.1), 0xe8dcc0, 0, 0.012, -0.03, 0.4)]));
  return {
    id: 'batata', object: g, zoom: 30, shape: { kind: 'box', min: [-0.04, 0, -0.09], max: [0.04, 0.07, 0.09] },
    main: grip([0, -0.004, -0.02], [0, 0, 1], [0, 1, 0], 'plate', [0, -1, 0]),
    inspect: { right: 0.04, up: -0.05, forward: 0.3, pitch: 0 },
    carry: { right: 0.14, up: -0.18, forward: 0.3, pitch: 0 },
  };
}

/** A kite spool: a short wooden bar wound with line. */
export function spool(p: P): ItemSpec {
  const g = new Group();
  g.add(p.solid([p.part(cyl(0.035, 0.035, 0.06, 12), 0xe9e2d0, 0, 0, 0, 0, 0, Math.PI / 2), p.part(cyl(0.012, 0.012, 0.22, 8), 0x8a6a42, 0, 0, 0, 0, 0, Math.PI / 2)]));
  return {
    id: 'spool', object: g, zoom: 30, shape: { kind: 'cylinder', radius: 0.012, y0: -0.11, y1: 0.11 },
    main: grip([0.08, 0, 0], [0, 0, 1], [0, -1, 0], 'wrap', [0, 1, 0]),
    inspect: { right: 0.1, up: -0.1, forward: 0.38, pitch: 0 },
    carry: SPOOL_HELD,
  };
}
export const SPOOL_HELD: HoldPose = { right: 0.1, up: -0.12, forward: 0.4, pitch: -0.3 };
export const SPOOL_TAKE: Grip = grip([-0.08, 0, 0], [0, 0, 1], [0, -1, 0], 'wrap', [0, 1, 0]);

/** A snorkel mask: worn at the head, so it is a plain mesh hung on the head bone. */
export function mask(p: P): Mesh {
  const lens = cyl(0.07, 0.07, 0.03, 16);
  lens.scale(1.15, 1, 0.75);
  return p.solid([
    p.part(lens, 0x2a3a44, 0, 0.0, 0.09, Math.PI / 2), p.part(new TorusGeometry(0.095, 0.009, 6, 18), 0x1e5a7a, 0, 0.01, 0.0, Math.PI / 2),
    p.part(cyl(0.008, 0.008, 0.3, 6), 0xe0e8ec, -0.09, 0.08, 0.02), p.part(cyl(0.012, 0.012, 0.03, 8), 0xf06a30, -0.09, 0.23, 0.02),
  ]);
}

/** A foam pool noodle, bent round under a child's arms. */
export function noodle(p: P): Mesh {
  return p.solid([p.part(new TorusGeometry(0.32, 0.035, 8, 20, Math.PI * 1.3), 0x39c6a0, 0, 0, 0, Math.PI / 2, 0, -Math.PI * 0.15)]);
}

/** A plain box of the given size and colour, for crates and ledges, its base at the origin. */
export function crate(p: P, w = 0.5, h = 0.38, d = 0.35, colour = 0x3d7fa8): Mesh {
  const parts: Part[] = [p.part(box(w, h, d), colour, 0, h / 2)];
  // Slats and hand holes, so it reads as a fish crate.
  for (const y of [h * 0.3, h * 0.65]) parts.push(p.part(box(w + 0.006, 0.02, d + 0.006), 0x2a5a7a, 0, y));
  return p.solid(parts);
}

/** A small open boat (bow toward +Z, waterline at y 0, keel 0.42 below), in the shared boat material. */
export function skiff(sh: Shared, length: number, livery: number, seed: number, kind: 'open' | 'fishing' = 'open'): Mesh {
  let x = seed * 9301 + 49297;
  const r = (): number => { x = (x * 9301 + 49297) % 233280; return x / 233280; };
  const paint = LIVERIES[livery % LIVERIES.length];
  const m = new Mesh(kind === 'open' ? smallBoat(length, paint, r) : boat(length, paint, kind, r), sh.hulls);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
/** Height of a boat's gunwale at its transom, above its waterline (open/boats hullPoint at s 0). */
export const TRANSOM = 0.72;

/**
 * Hold the camera on a scene while what follows an answer plays out: from a three-quarter view
 * off to one side, never from behind her (from there whoever she talks to stands hidden past her,
 * or so near the lens that they fade). It takes her body as a loan, so walking away ends it at
 * once; call what it gives back when the scene is over (it waits for the camera to be handed back).
 * `who` are the others in the scene, read as it starts.
 */
export function framed(c: Ctx, s: MomentStage, who: readonly Actor[], o: { side?: 1 | -1; dist?: number; fov?: number; lift?: number } = {}): () => Promise<void> {
  const state = { done: false };
  const ground = groundOf(c);
  const shown = s.borrow(async (loan) => {
    const me = s.player.person.position;
    const others = who.filter((a) => a.person.object.visible).map((a) => a.person.position);
    if (others.length === 0) return;
    const ox = others.reduce((t, q) => t + q.x, 0) / others.length;
    const oz = others.reduce((t, q) => t + q.z, 0) / others.length;
    const cx = (ox * others.length + me.x) / (others.length + 1);
    const cz = (oz * others.length + me.z) / (others.length + 1);
    const spread = Math.max(...[me, ...others].map((q) => Math.hypot(q.x - cx, q.z - cz)));
    const dist = o.dist ?? Math.min(7, Math.max(4.2, spread * 1.5));
    // Behind her is the way from the others to her; turn off it by about sixty degrees, the side that is free.
    const back = Math.atan2(me.x - ox, me.z - oz);
    let at: { x: number; z: number } | null = null;
    for (const turn of [1.05, 1.3, 0.85, 1.55]) for (const sign of o.side ? [o.side] : [1, -1] as const) {
      if (at) break;
      const a = back + sign * turn;
      const x = cx + Math.sin(a) * dist;
      const z = cz + Math.cos(a) * dist;
      if (c.place.world.isFree(x, z, 0.45) && c.place.world.isFree((x + cx) / 2, (z + cz) / 2, 0.3)) at = { x, z };
    }
    if (!at) return;
    const gy = ground(cx, cz);
    loan.view({ position: new Vector3(at.x, Math.max(ground(at.x, at.z), gy) + (o.lift ?? 1.75), at.z), target: new Vector3(cx, gy + 1.0, cz), fov: o.fov ?? 44 }, 0.9);
    while (!state.done && !loan.left()) await s.time.wait(0.2);
    loan.view(null, 0.9);
  });
  return async () => { state.done = true; await shown; };
}
