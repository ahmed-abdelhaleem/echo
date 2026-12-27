import {
  BoxGeometry, CylinderGeometry, Frustum, Group, Matrix4, Mesh, Sphere, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry, type Camera, type Object3D,
} from 'three';
import { FINGERS, type FingerPoseName } from '../../character/hands';
import type { Person } from '../../character/person';
import type { Actor } from '../../places/place';
import { grip, Item, type Grip, type HoldPose, type ItemSpec } from '../../play/item';
import type { Loan, MomentStage } from '../../play/moment';
import { BODY_RADIUS } from '../../play/walker';
import { findPath } from '../../world/collision';
import { flat, hideFar, Props, quiet, someone, yawTo, type Part, type StoryContext } from '../shared/kit';
import type { Dressed } from '../../open/clothing';
import { outfit, type Look } from '../../open/clothing-outfits';
import { rawKeys, type Keys } from '../shared/keys';
import type { StockholmWorld } from '../../places/stockholm/index';
import { behindHouses, belowRoofs } from '../../places/stockholm/plan';
import { storyState } from './state';

/*
 * What Gamla stan's stories share: the place's ground, one set of prop materials, the props
 * themselves, hands on things, a companion who keeps Saga's pace, and people put back where
 * they started only when nobody is looking. Nothing is kept in this module: per-place things
 * hang off the place in WeakMaps and go with it.
 */

export type Ground = (x: number, z: number) => number;

/** The place's own ground. Stories never assume a height. */
export function groundOf(c: StoryContext): Ground {
  const open = (c.place as { open?: { ground: Ground } }).open;
  if (open) return (x, z) => open.ground(x, z);
  const me = c.place.actors[0].person;
  return (x, z) => me.ground(x, z);
}

/** A body and winter clothes for somebody who has no name in the design. */
export const winter = (body: string, wear: Look['wear'], colour: Look['colour'] = {}, more: Partial<Look> = {}): Look => ({ body, wear, colour, ...more });

/**
 * Somebody for a story in their December clothes: a named person of the design (`outfit(name)`
 * gives the body and what they wear) or a look made with `winter`. It is 23 December: nobody
 * in Gamla stan is out in a shirt. Without clothes to put on (another builder's, or the tests)
 * the body comes as it is. `dressed.lift` is how high skates raise the soles.
 */
export async function dressedSomeone(c: StoryContext, who: string | Look, spot: { x: number; z: number; yaw: number }): Promise<Awaited<ReturnType<typeof someone>> & { body: string; dressed: Dressed | null }> {
  const look = typeof who === 'string' ? outfit(who) : who;
  const a = await someone(c, look.body, spot);
  let dressed: Dressed | null = null;
  // The place's own wardrobe: what it makes is freed with the place.
  const world = (c.place as { stockholm?: StockholmWorld }).stockholm;
  try { dressed = (await world?.wear(a.person, look)) ?? null; } catch { /* the body as it is */ }
  return Object.assign(a, { body: look.body, dressed });
}

const props = new WeakMap<object, Props>();
/** One set of prop materials for the whole place, freed with it. */
export function propsOf(c: StoryContext): Props {
  let p = props.get(c.place);
  if (!p) {
    props.set(c.place, p = new Props());
    c.own?.add(p);
  }
  return p;
}

// ---------------------------------------------------------------- shapes

export const box = (w: number, h: number, d: number): BufferGeometry => new BoxGeometry(w, h, d);
export const cyl = (rt: number, rb: number, h: number, seg = 12): BufferGeometry => new CylinderGeometry(rt, rb, h, seg);
export const ball = (r: number, w = 10, h = 8): BufferGeometry => new SphereGeometry(r, w, h);
export const ring = (r: number, t: number, arc = Math.PI * 2): BufferGeometry => new TorusGeometry(r, t, 6, 16, arc);

/** One mesh of parts, in a group so it can be moved as an item. */
export function solidGroup(p: Props, parts: Part[], glow = false): Group {
  const g = new Group();
  g.add(p.solid(parts, glow));
  return g;
}

// ---------------------------------------------------------------- things to hold

/**
 * Two stacked plastic crates of thermoses, carried in front in both hands by the handholes of
 * the lower one. Object space: +X is the carrier's right, +Z toward the carrier.
 */
export function thermosCrates(p: Props, id = 'thermos-crates'): ItemSpec {
  const parts: Part[] = [];
  for (const [y, tint] of [[0, 0x2f6f8f], [0.21, 0x356f52]] as const) {
    parts.push(p.part(box(0.42, 0.012, 0.3), tint, 0, y + 0.006));
    for (const z of [-0.144, 0.144]) parts.push(p.part(box(0.42, 0.2, 0.012), tint, 0, y + 0.1, z));
    for (const x of [-0.204, 0.204]) parts.push(p.part(box(0.012, 0.2, 0.3), tint, x, y + 0.1));
    for (let i = 0; i < 3; i++) parts.push(p.part(cyl(0.045, 0.045, 0.19, 10), [0xc8ccd0, 0xb83a2e, 0x2a2c30][i], -0.12 + i * 0.12, y + 0.105, 0));
  }
  return {
    id, object: solidGroup(p, parts), burden: 0.78, zoom: 40, liftHeight: 0.03,
    shape: { kind: 'box', min: [-0.21, 0, -0.15], max: [0.21, 0.41, 0.15] },
    main: grip([0.212, 0.15, 0], [0, -0.35, -1], [-1, 0, 0], 'wrap', [1, 0, 0]),
    second: grip([-0.212, 0.15, 0], [0, -0.35, -1], [1, 0, 0], 'wrap', [-1, 0, 0]),
    inspect: { right: 0, up: -0.42, forward: 0.3, pitch: 0 },
    carry: { right: 0, up: -0.42, forward: 0.3, pitch: 0 },
  };
}

/** A wooden box with rope handles at its ends, carried at the waist in both hands (design: the crate grip). */
export function parcel(p: Props, id = 'parcel'): ItemSpec {
  const parts: Part[] = [p.part(box(0.46, 0.3, 0.32), 0xa07a4e, 0, 0.15), p.part(box(0.47, 0.02, 0.33), 0x8a6640, 0, 0.29)];
  for (const z of [-0.12, 0.12]) parts.push(p.part(box(0.47, 0.03, 0.02), 0x6a4c30, 0, 0.15, z));
  parts.push(p.part(box(0.12, 0.08, 0.002), 0xf2ece0, 0.05, 0.18, 0.161));
  for (const x of [-0.235, 0.235]) parts.push(p.part(ring(0.05, 0.007, Math.PI), 0x5a4630, x, 0.22, 0, 0, Math.PI / 2));
  return {
    id, object: solidGroup(p, parts), burden: 0.72, zoom: 40, liftHeight: 0.03,
    shape: { kind: 'box', min: [-0.23, 0, -0.16], max: [0.23, 0.3, 0.16] },
    main: grip([0.245, 0.24, 0], [0, -0.25, -1], [-1, 0, 0], 'wrap', [1, 0, 0]),
    second: grip([-0.245, 0.24, 0], [0, -0.25, -1], [1, 0, 0], 'wrap', [-1, 0, 0]),
    inspect: { right: 0, up: -0.5, forward: 0.3, pitch: 0 },
    carry: { right: 0, up: -0.5, forward: 0.3, pitch: 0 },
  };
}

/** A small paper bag of pepparkakor, held by its folded top. */
export function cookieBag(p: Props, id: string, label = 0xb8322a): ItemSpec {
  const parts: Part[] = [
    p.part(box(0.13, 0.17, 0.07), 0xd8c49a, 0, 0.085), p.part(box(0.13, 0.03, 0.02), 0xc8b48a, 0, 0.185),
    p.part(box(0.06, 0.05, 0.002), label, 0, 0.09, 0.036),
  ];
  return {
    id, object: solidGroup(p, parts), zoom: 30, liftHeight: 0.02,
    shape: { kind: 'box', min: [-0.065, 0.17, -0.012], max: [0.065, 0.2, 0.012] },
    main: grip([0.03, 0.195, 0], [0, 0, -1], [0, -1, 0], 'wrap', [0, 1, 0]),
    inspect: { right: 0.1, up: -0.2, forward: 0.32, pitch: 0 },
    carry: { right: 0.24, up: -0.6, forward: 0.08, pitch: 0, yaw: Math.PI / 2 },
  };
}
/** The other end of the folded top, for whoever takes it. */
export const BAG_TAKE: Grip = grip([-0.035, 0.195, 0], [0, 0, 1], [0, -1, 0], 'wrap', [0, 1, 0]);
export const BAG_OUT: HoldPose = { right: 0.12, up: -0.18, forward: 0.42, pitch: 0 };
export const BAG_HELD: HoldPose = { right: 0.12, up: -0.3, forward: 0.28, pitch: 0, yaw: Math.PI };

/** A paper cup of glögg with almonds and raisins in it. */
export function gloggCup(p: Props, id: string): ItemSpec {
  const parts: Part[] = [
    p.part(cyl(0.036, 0.028, 0.08, 14), 0xf0e8dc, 0, 0.04), p.part(cyl(0.033, 0.033, 0.004, 14), 0x5a1418, 0, 0.074),
    p.part(cyl(0.037, 0.037, 0.018, 14), 0xb8322a, 0, 0.05),
  ];
  return {
    id, object: solidGroup(p, parts), zoom: 30,
    shape: { kind: 'cylinder', radius: 0.034, y0: 0, y1: 0.08 },
    main: grip([0.038, 0.045, 0], [0, 0.1, -1], [-1, 0, 0], 'mug', [1, 0, 0]),
    inspect: { right: 0.06, up: -0.02, forward: 0.3, pitch: 0, yaw: -0.4 },
    carry: { right: 0.16, up: -0.2, forward: 0.3, pitch: 0, yaw: -0.6 },
  };
}
export const CUP_TAKE: Grip = grip([-0.038, 0.045, 0], [0, 0.1, 1], [1, 0, 0], 'mug', [-1, 0, 0]);
/** A cup raised to the mouth, relative to the chest. */
export const DRINK: HoldPose = { right: 0.03, up: 0.08, forward: 0.2, pitch: -0.5, yaw: -0.2 };
export const CUP_HELD: HoldPose = { right: 0.14, up: -0.2, forward: 0.3, pitch: 0, yaw: Math.PI - 0.5 };

/** A saffron bun in a square of paper, held on a flat palm. */
export function bun(p: Props, id: string): ItemSpec {
  const s = ball(0.045, 12, 8);
  s.scale(1.25, 0.55, 1);
  const parts: Part[] = [p.part(box(0.15, 0.004, 0.15), 0xf2eee4, 0, 0.002, 0, 0, 0.5), p.part(s, 0xe0a030, 0, 0.026), p.part(ball(0.008, 6, 4), 0x3a1a10, 0.03, 0.05), p.part(ball(0.008, 6, 4), 0x3a1a10, -0.03, 0.048)];
  return {
    id, object: solidGroup(p, parts), zoom: 30, shape: { kind: 'box', min: [-0.065, 0, -0.06], max: [0.065, 0.06, 0.06] },
    main: grip([0, -0.004, 0], [0, 0, -1], [0, 1, 0], 'plate', [0, -1, 0]),
    inspect: { right: 0.04, up: -0.05, forward: 0.32, pitch: 0 },
    carry: { right: 0.14, up: -0.2, forward: 0.3, pitch: 0 },
  };
}
export const BUN_TAKE: Grip = grip([0.03, -0.004, 0], [0, 0, 1], [0, 1, 0], 'plate', [0, -1, 0]);
export const BUN_HELD: HoldPose = { right: 0.06, up: -0.12, forward: 0.33, pitch: 0, yaw: Math.PI };
export const BITE: HoldPose = { right: 0.02, up: 0.22, forward: 0.14, pitch: -0.4 };

/** A knitted hat with a bobble, worn on a head bone; its origin at the band. */
export function hat(p: Props, tint = 0x8a2a3a): ItemSpec {
  const dome = new SphereGeometry(0.1, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, 1.1, 1.05);
  const parts: Part[] = [p.part(dome, tint, 0, 0.02), p.part(cyl(0.104, 0.104, 0.05, 14), 0xe8e0d0, 0, 0.02), p.part(ball(0.035, 8, 6), 0xe8e0d0, 0, 0.13)];
  return {
    id: 'marta-hat', object: solidGroup(p, parts), zoom: 30, shape: { kind: 'box', min: [-0.1, 0, -0.1], max: [0.1, 0.16, 0.1] },
    main: grip([0.1, 0.04, 0], [0, 1, 0], [-1, 0, 0], 'wrap', [1, 0, 0]),
    inspect: { right: 0.1, up: -0.15, forward: 0.32, pitch: 0 },
    carry: { right: 0.14, up: -0.2, forward: 0.3, pitch: 0 },
  };
}
export const HAT_TAKE: Grip = grip([-0.1, 0.04, 0], [0, 1, 0], [1, 0, 0], 'wrap', [-1, 0, 0]);
export const HAT_OUT: HoldPose = { right: 0.1, up: -0.12, forward: 0.42, pitch: 0 };

/** A folded paper star, about 0.4 m across, with a bulb inside; held by the cord at its top. */
export function paperStar(p: Props): ItemSpec {
  const parts: Part[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const g = new CylinderGeometry(0, 0.06, 0.2, 4);
    parts.push(p.part(g, 0xf4ead0, Math.sin(a) * 0.1, Math.cos(a) * 0.1, 0, 0, 0, -a));
  }
  parts.push(p.part(ball(0.08, 10, 8), 0xf6eedc, 0, 0, 0), p.part(cyl(0.004, 0.004, 0.12, 4), 0x3a3a3a, 0, 0.26));
  const g = new Group();
  const lit = p.solid(parts, true);
  lit.position.y = -0.32;
  g.add(lit);
  return {
    id: 'paper-star', object: g, zoom: 40, shape: { kind: 'box', min: [-0.01, -0.02, -0.01], max: [0.01, 0.0, 0.01] },
    main: grip([0, -0.02, 0], [0, 0, -1], [0, -1, 0], 'plate', [0, 1, 0]),
    inspect: { right: 0.12, up: 0.05, forward: 0.36, pitch: 0 },
    carry: { right: 0.18, up: 0.0, forward: 0.32, pitch: 0 },
  };
}

// ---------------------------------------------------------------- things that stand

/** A small aluminium stepladder, two steps (0.25 and 0.5 m), facing +Z. */
export function stepladder(p: Props): Mesh {
  const parts: Part[] = [];
  for (const x of [-0.22, 0.22]) {
    parts.push(p.part(box(0.035, 1.05, 0.02), 0xb8bcc0, x, 0.5, 0.06, -0.12));
    parts.push(p.part(box(0.03, 0.95, 0.02), 0xa8acb0, x, 0.46, -0.2, 0.2));
  }
  parts.push(p.part(box(0.46, 0.03, 0.14), 0x9aa0a6, 0, 0.25, 0.1), p.part(box(0.46, 0.03, 0.14), 0x9aa0a6, 0, 0.5, 0.04), p.part(box(0.5, 0.04, 0.2), 0x8a9096, 0, 0.98, -0.04));
  return p.solid(parts);
}

/** A cargo bike with a wooden box in front, its top 0.78 m up; along +Z. */
export function cargoBike(p: Props): Mesh {
  const parts: Part[] = [
    p.part(ring(0.3, 0.022), 0x1a1a1a, 0, 0.31, -0.62, 0, Math.PI / 2), p.part(ring(0.22, 0.02), 0x1a1a1a, 0, 0.23, 0.72, 0, Math.PI / 2),
    p.part(box(0.62, 0.42, 0.75), 0x6e5236, 0, 0.56, 0.55), p.part(box(0.64, 0.03, 0.77), 0x5a4228, 0, 0.36, 0.55),
    p.part(cyl(0.02, 0.02, 0.9, 6), 0x2a3a4a, 0, 0.5, -0.2, Math.PI / 2.4), p.part(box(0.12, 0.05, 0.26), 0x222222, 0, 0.88, -0.48),
    p.part(cyl(0.015, 0.015, 0.62, 6), 0x555555, 0, 1.0, 0.05, 0, 0, Math.PI / 2),
  ];
  return p.solid(parts);
}

/** A wooden barrel by a door, its lid 0.8 m up: somewhere to leave things at hand height. */
export function barrel(p: Props): Mesh {
  return p.solid([p.part(cyl(0.27, 0.25, 0.8, 14), 0x6a4a30, 0, 0.4), p.part(ring(0.272, 0.012), 0x2a2a2a, 0, 0.12, 0, Math.PI / 2), p.part(ring(0.276, 0.012), 0x2a2a2a, 0, 0.68, 0, Math.PI / 2), p.part(cyl(0.26, 0.26, 0.02, 14), 0x7a5a3a, 0, 0.79)]);
}

/** A plastic barrier post with a weighted foot, 1 m: what a cordon's tape is tied to. */
export function barrierPost(p: Props): Mesh {
  return p.solid([p.part(cyl(0.18, 0.2, 0.06, 10), 0x2a2a2a, 0, 0.03), p.part(cyl(0.025, 0.03, 1.0, 8), 0xe8e8e8, 0, 0.5), p.part(cyl(0.028, 0.028, 0.12, 8), 0xc0262a, 0, 0.75), p.part(cyl(0.028, 0.028, 0.12, 8), 0xc0262a, 0, 0.45)]);
}

// ---------------------------------------------------------------- items at rest

/** Put an item at rest in the world and remember it as home. */
export function rest(item: Item, x: number, y: number, z: number, yaw = 0): Item {
  item.object.position.set(x, y, z);
  item.object.rotation.set(0, yaw, 0);
  item.object.updateMatrixWorld(true);
  item.captureRest();
  item.home.copy(item.rest);
  return item;
}

/** An Item from a spec, already in the scene, resting at a point. */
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

/** Put an item where someone's right hand already is, close the hand on it and lift it to `pose`. */
export async function holdNow(who: Actor, it: Item, pose: HoldPose): Promise<void> {
  it.object.visible = true;
  who.person.object.updateMatrixWorld(true);
  const palm = who.person.right.palmWorld(new Matrix4());
  it.setWorld(palm.multiply(new Matrix4().copy(it.spec.main.matrix).invert()));
  it.captureRest();
  await who.hands.pickUp(it, pose);
}

/** The hand drops to the coat pocket or the tote and comes back empty. */
export async function pocket(who: Actor, it: Item): Promise<void> {
  if (who.hands.item !== it) return;
  await who.hands.moveTo({ right: 0.2, up: -0.42, forward: 0.06, pitch: 0 }, { seconds: 0.6 });
  if (who.hands.item !== it) return;
  it.object.visible = false;
  who.hands.release();
}

/**
 * A view of the hands' work when the player's own camera cannot show it: she has turned to a
 * counter or a barrel and the camera, left where the player had it, looks at her from the side
 * or the front, often squeezed against the very wall she works at. Then the view eases over her
 * right shoulder for as long as the work lasts; a camera already behind her is left alone.
 * Returns how to give the view back.
 */
export function workView(c: StoryContext | null, loan: Loan, who: Actor, at: Vector3, wide = false): () => void {
  if (!c) return () => {};
  const p = who.person.position;
  const cam = c.stage.camera.position;
  const yaw = who.person.yaw;
  const seen = Math.atan2(p.x - cam.x, p.z - cam.z);
  const off = Math.abs(Math.atan2(Math.sin(seen - yaw), Math.cos(seen - yaw)));
  if (off < 0.9) return () => {};
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const eye = new Vector3(p.x, p.y + 1.5, p.z);
  const dir = wide ? new Vector3(-fz * 0.9 - fx * 3.1, 0.45, fx * 0.9 - fz * 3.1) : new Vector3(-fz * 0.6 - fx * 2.3, 0.35, fx * 0.6 - fz * 2.3);
  const d = dir.length();
  dir.divideScalar(d);
  const room = c.place.world.castCamera(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, d, 0.2);
  const position = eye.clone().addScaledVector(dir, Math.max(room, 0.5));
  loan.view({ position, target: new Vector3(at.x, Math.max(at.y, p.y + 0.9), at.z), fov: 44 }, 0.7);
  return () => loan.view(null, 0.9);
}

/** The player picks an item up with the borrowed body; true once it is in hand. `c`: show it over her shoulder if the camera cannot (workView). */
export async function pickUpWith(s: MomentStage, loan: Loan, item: Item, face?: number, c: StoryContext | null = null): Promise<boolean> {
  const p = s.player;
  const at = item.position(new Vector3());
  const yaw = face ?? yawTo(p.person.position, at);
  const stand = p.walker.workSpot({ x: at.x - Math.sin(yaw) * 0.5, z: at.z - Math.cos(yaw) * 0.5, yaw }, at, 'R');
  if (!(await loan.walkTo(stand, at)) || loan.left()) return false;
  if (p.hands.item) return false;
  const back = workView(c, loan, p, at);
  try {
    await p.hands.pickUp(item, item.spec.carry);
  } finally { back(); }
  // In her hand, not only reached for: out of reach, the reach ends with nothing held.
  if (p.hands.held !== item) return false;
  s.carry(item);
  return true;
}

/**
 * The player sets what she holds down at a world point, facing `yaw`; true once it has left her hands.
 * `c` as in pickUpWith; `after` runs while that view is still up (somebody's thanks), with `look`
 * what the view is turned to (between the counter and whoever speaks).
 */
export async function putDownWith(s: MomentStage, loan: Loan, at: Vector3, yaw: number, turn = 0, c: StoryContext | null = null, after?: () => Promise<void>, look?: Vector3): Promise<boolean> {
  const p = s.player;
  const stand = p.walker.workSpot({ x: at.x - Math.sin(yaw) * 0.5, z: at.z - Math.cos(yaw) * 0.5, yaw }, at, 'R');
  if (!(await loan.walkTo(stand, at)) || loan.left() || !p.hands.item) return false;
  const back = workView(c, loan, p, look ?? at, !!look);
  try {
    await p.hands.putDown(new Matrix4().makeRotationY(yaw + Math.PI + turn).setPosition(at));
    s.carry(null);
    if (after && !loan.left()) await after();
  } finally { back(); }
  s.carry(null);
  return true;
}

// ---------------------------------------------------------------- hands on things

const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();
/** Arms `palmOn` holds right now: kept against the arm itself, so it goes with the body. */
const held = new WeakSet<object>();

/**
 * A palm held on a point in the world (a ladder's rail, a tape, a barrel's rim) for as long
 * as `update` is called with a weight above zero. Fingers point along `fingers`, the palm
 * faces `palm`. Easing in and out is the caller's: pass the weight.
 */
export function palmOn(p: Person, side: 'L' | 'R', at: Vector3, fingers: Vector3, palm: Vector3, pose: FingerPoseName, weight: number): void {
  const arm = p.arms[side];
  // The last step of an ease out lands here, so an arm is always handed back whole.
  if (weight <= 0.08) {
    // Only an arm this put somewhere is handed back: one that is carrying something is the hands'.
    if (held.has(arm)) { held.delete(arm); arm.weight = 0; arm.fingerWeight = 0; arm.fingers = FINGERS.relaxed; }
    return;
  }
  held.add(arm);
  const y = v1.copy(fingers).normalize();
  const z = v2.copy(palm).addScaledVector(y, -palm.dot(y)).normalize();
  const x = v3.crossVectors(y, z);
  arm.palm.makeBasis(x, y, z).setPosition(at);
  arm.weight = weight;
  arm.fingerWeight = weight;
  arm.fingers = FINGERS[pose];
}

/** Let go of whatever `palmOn` held, at once. */
export function palmOff(p: Person, side: 'L' | 'R'): void { palmOn(p, side, v1, v1, v1, 'relaxed', 0); }

/** Ease a 0..1 weight toward on or off at `rate` per second. */
export const ease = (w: number, on: boolean, dt: number, rate = 3): number => {
  const n = Math.min(1, Math.max(0, w + (on ? rate : -rate) * dt));
  // One frame at a hair above nothing before nothing, so `if (w > 0)` callers hand the arm back.
  return !on && n === 0 && w > 1e-6 ? 1e-6 : n;
};

// ---------------------------------------------------------------- a companion

/**
 * Somebody walking with the player at the player's own pace (design 0: nobody sets a slower
 * pace). They keep a place beside her, a little behind, trot to catch up when left behind,
 * stop when she stops and turn the way she faces. Around corners they follow the way, not a
 * straight line through a wall. Driven from the moment's `update`; `stop` hands the body back.
 */
export class Along {
  on = false;
  /** +1 walks on her right, -1 on her left. */
  side = 1;
  /** Metres beside her and behind her. */
  beside = 0.85;
  behind = 0.35;
  private path: { x: number; z: number }[] = [];
  private plan = 0;
  private readonly goal = new Vector3();
  constructor(readonly a: Actor, readonly player: () => Actor) {}

  start(side = 1): void {
    this.on = true;
    this.side = side;
    this.path = [];
    this.plan = 0;
    this.a.walker.cancel();
    this.a.manual = true;
  }

  stop(): void {
    if (!this.on) return;
    this.on = false;
    this.a.manual = false;
    this.a.walker.steer(0, 0, false, 1 / 60);
  }

  /** How far the companion is from where they mean to be. */
  get gap(): number { return flat(this.a.person.position, this.goal); }

  update(dt: number): void {
    if (!this.on) return;
    const me = this.player().person;
    const a = this.a.person;
    const fx = Math.sin(me.yaw);
    const fz = Math.cos(me.yaw);
    // Her right is (-cos yaw, sin yaw).
    this.goal.set(me.position.x - fz * this.side * this.beside - fx * this.behind, 0, me.position.z + fx * this.side * this.beside - fz * this.behind);
    // Beside her is inside a wall in a narrow lane: fall in behind instead.
    if (!this.a.walker.world.isFree(this.goal.x, this.goal.z, BODY_RADIUS)) this.goal.set(me.position.x - fx * 0.95, 0, me.position.z - fz * 0.95);
    const d = flat(a.position, this.goal);
    this.plan -= dt;
    if (this.plan <= 0) {
      this.plan = 0.5;
      this.path = d > 2.5 ? findPath(this.a.walker.world, a.position, this.goal, BODY_RADIUS) : [];
    }
    while (this.path.length > 1 && flat(a.position, this.path[0]) < 0.6) this.path.shift();
    const to = this.path.length > 1 ? this.path[0] : this.goal;
    const still = me.speed < 0.15;
    if (d < (still ? 0.45 : 0.2)) {
      // Arrived: match her heading, at her speed.
      const k = still ? 0 : Math.min(me.speed / 1.5, 1);
      this.a.walker.steer(fx * k * 0.02 + (this.goal.x - a.position.x) * 0.5, fz * k * 0.02 + (this.goal.z - a.position.z) * 0.5, false, dt);
      if (still && a.speed < 0.05) a.yaw += Math.atan2(Math.sin(me.yaw - a.yaw), Math.cos(me.yaw - a.yaw)) * Math.min(1, dt * 2);
      return;
    }
    // Her speed, plus a little more for every metre behind: short trots, never a slower pace.
    const want = Math.min(2.35, me.speed + 0.9 * Math.max(0, d - 0.2));
    const hurry = want > 1.5;
    const wish = Math.min(1, want / (hurry ? 2.35 : 1.5));
    const dx = to.x - a.position.x;
    const dz = to.z - a.position.z;
    const len = Math.hypot(dx, dz) || 1;
    this.a.walker.steer((dx / len) * wish, (dz / len) * wish, hurry, dt);
  }
}

// ---------------------------------------------------------------- putting people back

const frustum = new Frustum();
const viewProj = new Matrix4();
const sphere = new Sphere(new Vector3(), 1.1);
/** Nobody is put back where they started in front of the player: only this far off, or out of view. */
export const OUT_OF_SIGHT = 45;

/**
 * People going back to where a story starts. A reset sends them walking back, and they are
 * placed there only once the camera looks elsewhere or is far off, or when they arrive.
 */
export class Homes {
  private readonly spots = new Map<Actor, { x: number; z: number; yaw: number; put: () => void }>();
  private readonly pending = new Set<Actor>();
  constructor(private readonly camera: Camera | { position: Vector3 }) {}

  add(a: Actor, spot: { x: number; z: number; yaw: number }, put: () => void): void { this.spots.set(a, { ...spot, put }); }

  later(a: Actor): void {
    const s = this.spots.get(a);
    if (!s) return;
    // Behind a counter nobody walks: they are simply there again.
    if (standsStill(a)) { a.manual = true; s.put(); a.person.stopActs(0.05); a.person.lookTarget = null; return; }
    this.pending.add(a);
    a.manual = false;
    a.person.stopActs(0.05);
    a.person.lookTarget = null;
    if (!a.person.seat && flat(a.person.position, s) > 0.4) void a.walker.goTo(s.x, s.z, s.yaw, 1.2);
  }

  now(a: Actor): void { this.pending.delete(a); this.spots.get(a)?.put(); a.person.stopActs(0.05); }
  waiting(a: Actor): boolean { return this.pending.has(a); }
  get idle(): boolean { return this.pending.size === 0; }

  /** Whether the camera could see a point (raised by `up`) within 45 m. */
  sees(p: Vector3, up = 0.9): boolean {
    const cam = this.camera as Camera;
    if (!cam.isCamera || cam.position.distanceToSquared(p) > OUT_OF_SIGHT * OUT_OF_SIGHT) return false;
    viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProj);
    sphere.center.set(p.x, p.y + up, p.z);
    return frustum.intersectsSphere(sphere);
  }

  update(): void {
    if (this.pending.size === 0) return;
    for (const a of this.pending) {
      const s = this.spots.get(a)!;
      const there = !a.walker.busy && flat(a.person.position, s) < 0.4;
      if (there || !a.person.object.visible || !this.sees(a.person.position)) { this.pending.delete(a); s.put(); a.person.stopActs(0.05); continue; }
      if (!a.walker.busy && !a.person.seat) void a.walker.goTo(s.x, s.z, s.yaw, 1.2);
    }
  }

  /** Before a story begins again: wait for everyone to be back, placing whoever is not. */
  async ready(s: MomentStage, seconds = 20): Promise<void> {
    if (this.pending.size === 0) return;
    await s.time.until(() => this.pending.size === 0, seconds);
    for (const a of [...this.pending]) this.now(a);
  }
}

/**
 * Somewhere a person is going after the story is over, driven from `update`: the game stops a
 * story's walks when it ends, and this sets off again from where the body stands.
 */
export class Errand {
  private to: { x: number; z: number; yaw?: number }[] = [];
  private pace = 1.3;
  constructor(private readonly a: Actor) {}
  go(points: { x: number; z: number; yaw?: number }[], pace = 1.3): void { this.to = [...points]; this.pace = pace; }
  stop(): void { this.to = []; }
  get going(): boolean { return this.to.length > 0; }
  update(): void {
    const next = this.to[0];
    if (!next || this.a.manual || this.a.walker.busy || this.a.person.seat) return;
    if (flat(this.a.person.position, next) < 0.45) { this.to.shift(); return; }
    void this.a.walker.goTo(next.x, next.z, this.to.length === 1 ? next.yaw ?? null : null, this.pace);
  }
}

/** Keep a story's people from walking through the player. */
export function giveWay(actors: readonly Actor[], player: Actor): void {
  for (const a of actors) if (!a.walker.others.includes(player.walker)) a.walker.others = [...a.walker.others, player.walker];
}

/** Turn a standing body toward a point, without walking: a few degrees a frame. */
export function turnToward(a: Actor, to: { x: number; z: number }, dt: number, rate = 3): void {
  if (a.walker.busy || a.manual || a.person.speed > 0.05) return;
  const want = yawTo(a.person.position, to);
  a.person.yaw += Math.atan2(Math.sin(want - a.person.yaw), Math.cos(want - a.person.yaw)) * Math.min(1, dt * rate);
}

/** A world point in front of a stand: `ahead` metres along its yaw, `up` above the ground. */
export function before(s: { x: number; z: number; yaw: number }, ahead: number, y = 0, out = new Vector3()): Vector3 {
  return out.set(s.x + Math.sin(s.yaw) * ahead, y, s.z + Math.cos(s.yaw) * ahead);
}

/** A stand `back` metres in front of a point, facing it. */
export const facing = (at: { x: number; z: number }, yaw: number, back: number): { x: number; z: number; yaw: number } => ({ x: at.x - Math.sin(yaw) * back, z: at.z - Math.cos(yaw) * back, yaw });

export { flat, yawTo };

// ---------------------------------------------------------------- keys and the world's handles

const keyring = new WeakMap<object, Keys & { dispose(): void }>();
/** One set of raw keys for the place's things to do, taken off again with the place. */
export function keysOf(c: StoryContext): Keys {
  let k = keyring.get(c.place);
  if (!k) {
    keyring.set(c.place, k = rawKeys());
    c.own?.add(k);
  }
  return k;
}

/** The built Gamla stan's handles (the aunt's shutter, Saga's clothes), or null in a test. */
export function worldOf(c: StoryContext): StockholmWorld | null {
  return (c.place as { stockholm?: StockholmWorld }).stockholm ?? null;
}

/** Hand a place its keys before its things to do are built: for tests, which press them by hand. */
export function useKeys(place: object, keys: Keys & { dispose(): void }): void { keyring.set(place, keys); }

/** Call `tick(dt)` every frame of the moment's clock until it returns true, or `limit` seconds. */
export async function frames(s: MomentStage, tick: (dt: number) => boolean, limit = 1e6): Promise<void> {
  let over = false;
  quiet(s.time.run(limit, (_k, dt) => { if (!over && tick(dt)) over = true; }));
  await s.time.until(() => over, limit);
}

/** People who work behind a counter: inside a hut the world is solid, so nothing walks them. */
const still = new WeakSet<Actor>();
export function standStill(a: Actor): void { still.add(a); a.manual = true; }
export const standsStill = (a: Actor): boolean => still.has(a);

/**
 * Borrow Saga, and say so while it lasts: whoever means to call out to her (`engagedElsewhere`)
 * waits until she is given back, so nobody asks her something while her hands are on a counter.
 */
export async function lend<T>(c: StoryContext, s: MomentStage, run: (loan: Loan) => Promise<T>): Promise<T | null> {
  const st = storyState(c.place);
  st.lent++;
  try { return await s.borrow(run); } finally { st.lent = Math.max(0, st.lent - 1); }
}

const cullBall = new Sphere(new Vector3(), 6);
/**
 * As the shared `hideFar`, and out of the picture too: a story's people are never culled by the
 * renderer, so one standing behind the camera costs as much as one in front of it. Six metres
 * of margin keeps a body and its shadow in until they are well out of the frame.
 */
export function hideUnseen(camera: Camera, things: readonly (Actor | Object3D)[], r = 70): void {
  hideFar(camera.position, things, r);
  if (!camera.isCamera) return;
  viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(viewProj);
  for (const t of things) {
    const o = 'person' in t ? t.person.object : t;
    if (!o.visible || o.parent?.parent) continue;
    cullBall.center.set(o.position.x, o.position.y + 0.9, o.position.z);
    if (!frustum.intersectsSphere(cullBall)) { o.visible = false; continue; }
    // Behind a house, seen from a lane: not drawn either.
    const e = camera.position;
    if (belowRoofs(e.x, e.y, e.z) && behindHouses(e.x, e.z, o.position.x, o.position.z)) o.visible = false;
  }
}
