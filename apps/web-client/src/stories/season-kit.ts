import { BufferGeometry, Color, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FINGERS, type FingerPoseName } from '../character/hands';
import type { Person } from '../character/person';
import type { Actor } from '../places/place';
import { avoid } from '../places/town-life';
import { crowdGivesWay as giveWayTo, isGone } from './shared/kit';
import type { MomentStage } from '../play/moment';

/** A direction or point in a body's own space: metres to its right, up from the feet, forward. */
export type Body3 = readonly [right: number, up: number, forward: number];

const m1 = new Matrix4();
const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();
const ONE = new Vector3(1, 1, 1);
const q1 = new Quaternion();

/** A point in the body's space, in the world. */
export function bodyPoint(p: Person, [r, u, f]: Body3, out: Vector3): Vector3 {
  const s = Math.sin(p.yaw);
  const c = Math.cos(p.yaw);
  return out.set(p.position.x - c * r + s * f, p.position.y + u, p.position.z + s * r + c * f);
}

/** A direction in the body's space, in the world. */
export function bodyDir(p: Person, [r, u, f]: Body3, out: Vector3): Vector3 {
  const s = Math.sin(p.yaw);
  const c = Math.cos(p.yaw);
  return out.set(-c * r + s * f, u, s * r + c * f).normalize();
}

/** Palm frame: +Y along the fingers, +Z out of the palm (see Hand). */
export function palmFrame(at: Vector3, fingers: Vector3, palm: Vector3, out: Matrix4): Matrix4 {
  const y = v1.copy(fingers).normalize();
  const z = v2.copy(palm).addScaledVector(y, -palm.dot(y)).normalize();
  const x = v3.crossVectors(y, z);
  return out.makeBasis(x, y, z).setPosition(at);
}

/** Where a story wants a palm, in the body's own space. */
export interface ArmGoal { at: Body3; fingers: Body3; palm: Body3; pose: FingerPoseName }

const lerp3 = (a: Body3, b: Body3, k: number): Body3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const ease = (k: number): number => k * k * (3 - 2 * k);

/**
 * One arm placed by a story: the palm goes to goals given in the body's own space and eases
 * between them, so it walks along with the body. Call `update` every frame before the body.
 * The body's own animation has the arm whenever the weight is 0.
 */
export class Arm {
  private from: ArmGoal | null = null;
  private to: ArmGoal | null = null;
  private k = 1;
  private length = 1;
  private weight = 0;
  private want = 0;
  /** Added to the goal every frame, e.g. a strum. */
  readonly wobble: [number, number, number] = [0, 0, 0];
  /** What this arm wrote last frame, to notice somebody else taking the arm over. */
  private readonly wrote = new Matrix4();

  constructor(readonly person: Person, readonly side: 'L' | 'R') {}

  get on(): boolean { return this.want > 0 || this.weight > 0.001; }
  get arrived(): boolean { return this.k >= 1; }

  /** Move the palm to a goal over `seconds`; returns the seconds. */
  go(goal: ArmGoal, seconds = 0.8): number {
    this.from = this.to && this.weight > 0.05 ? this.now() : goal;
    this.to = goal;
    this.k = this.from === goal ? 1 : 0;
    this.length = Math.max(seconds, 0.05);
    this.want = 1;
    return seconds;
  }

  /** Hand the arm back to the body over `seconds`. */
  free(): void { this.want = 0; }

  /** Let go at once, for resets. */
  clear(): void {
    this.want = 0;
    this.weight = 0;
    this.from = this.to = null;
    const arm = this.person.arms[this.side];
    arm.weight = 0;
    arm.fingerWeight = 0;
    arm.fingers = FINGERS.relaxed;
  }

  /** True when something else (picking up, a car's wheel) moved this arm since the last frame. */
  get taken(): boolean { return this.weight > 0.05 && !this.person.arms[this.side].palm.equals(this.wrote); }

  private now(): ArmGoal {
    const k = ease(this.k);
    return { at: lerp3(this.from!.at, this.to!.at, k), fingers: lerp3(this.from!.fingers, this.to!.fingers, k), palm: lerp3(this.from!.palm, this.to!.palm, k), pose: this.k > 0.6 ? this.to!.pose : this.from!.pose };
  }

  update(dt: number, fade = 0.35): void {
    if (!this.on || !this.to) return;
    this.k = Math.min(this.k + dt / this.length, 1);
    this.weight = this.want ? Math.min(this.weight + dt / fade, 1) : Math.max(this.weight - dt / fade, 0);
    const g = this.now();
    const p = this.person;
    const at = bodyPoint(p, [g.at[0] + this.wobble[0], g.at[1] + this.wobble[1], g.at[2] + this.wobble[2]], new Vector3());
    const arm = p.arms[this.side];
    palmFrame(at, bodyDir(p, g.fingers, new Vector3()), bodyDir(p, g.palm, new Vector3()), arm.palm);
    // Right and left hands mirror each other across the body.
    arm.weight = ease(this.weight);
    arm.fingerWeight = arm.weight;
    arm.fingers = FINGERS[g.pose];
    this.wrote.copy(arm.palm);
    if (!this.want && this.weight === 0) this.clear();
  }
}

/** Mirror a right-hand goal for the left hand. */
export const mirror = (g: ArmGoal): ArmGoal => ({ at: [-g.at[0], g.at[1], g.at[2]], fingers: [-g.fingers[0], g.fingers[1], g.fingers[2]], palm: [-g.palm[0], g.palm[1], g.palm[2]], pose: g.pose });

/** Put an object in a hand: it follows the palm from now on. `local` is its place in the palm frame. */
export function inHand(obj: Object3D, person: Person, side: 'L' | 'R', local: Matrix4): void {
  const hand = side === 'L' ? person.left : person.right;
  person.object.updateMatrixWorld(true);
  hand.palmWorld(m1).multiply(local);
  setWorld(obj, m1);
  hand.bone.attach(obj);
}

/** Leave an object in `parent` where it is now, or at `world`. */
export function leave(obj: Object3D, parent: Object3D, world?: Matrix4): void {
  parent.attach(obj);
  if (world) setWorld(obj, world);
}

/** Place an object at a world transform whatever its parent. */
export function setWorld(obj: Object3D, world: Matrix4): void {
  const parent = obj.parent;
  m1.copy(world);
  if (parent) { parent.updateWorldMatrix(true, false); m1.premultiply(new Matrix4().copy(parent.matrixWorld).invert()); }
  m1.decompose(obj.position, obj.quaternion, obj.scale);
  obj.updateMatrixWorld(true);
}

/** A world transform from a position and a yaw. */
export const placed = (x: number, y: number, z: number, yaw = 0, out = new Matrix4()): Matrix4 => out.compose(new Vector3(x, y, z), q1.setFromAxisAngle(new Vector3(0, 1, 0), yaw), ONE);

/**
 * People and things nobody can see from here are not drawn. Things held by somebody go
 * with them and are skipped. Pass a list made once: this runs every frame.
 */
export function hideFar(camera: Vector3, things: readonly (Actor | Object3D)[], r = 70): void {
  for (const t of things) {
    const o = 'person' in t ? t.person.object : t;
    if (o.parent?.parent) continue;
    if (isGone(o)) { o.visible = false; continue; }
    const d = o.position.distanceToSquared(camera);
    o.visible = d < r * r;
    // A body's shadow is worth its draw calls only close by.
    if ('person' in t && o.visible) shadows(o, d < SHADOWS * SHADOWS);
  }
}
const SHADOWS = 28;
const casters = new WeakMap<Object3D, { meshes: Object3D[]; on: boolean }>();
function shadows(o: Object3D, on: boolean): void {
  let c = casters.get(o);
  if (!c) {
    const meshes: Object3D[] = [];
    o.traverse((m) => { if ((m as Mesh).isMesh && m.castShadow) meshes.push(m); });
    casters.set(o, c = { meshes, on: true });
  }
  if (c.on === on) return;
  c.on = on;
  for (const m of c.meshes) m.castShadow = on;
}

/** Walk through way-points one after another; false when interrupted. */
export async function walkOff(a: Actor, points: { x: number; z: number }[], pace?: number): Promise<void> {
  for (const p of points) await a.walker.goTo(p.x, p.z, null, pace);
}

/** Make a body look somewhere for a while, written into a kept vector. */
export function lookAt(p: Person, at: Vector3 | null): void {
  if (!at) { p.lookTarget = null; return; }
  let mine = looks.get(p);
  if (!mine) looks.set(p, mine = new Vector3());
  p.lookTarget = mine.copy(at);
}
const looks = new WeakMap<Person, Vector3>();

let paint: MeshStandardMaterial | null = null;
/** Small props in one draw call each: every part keeps its own colour in the vertices. */
export function coloured(parts: [geometry: BufferGeometry, colour: number, at?: Matrix4][], shadows = true): Mesh {
  paint ??= new MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
  const c = new Color();
  const all = parts.map(([g0, colour, at]) => {
    const g = (g0.index ? g0.toNonIndexed() : g0.clone());
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (at) g.applyMatrix4(at);
    c.setHex(colour).convertSRGBToLinear();
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    g0.dispose();
    return g;
  });
  const mesh = new Mesh(mergeGeometries(all)!, paint);
  for (const g of all) g.dispose();
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  return mesh;
}

/** Sit a body on one of the town's seats, feet flat a little in front, as the crowd does. */
export function sitOn(p: Person, seat: { x: number; y: number; z: number; yaw: number }, clip: string, fade = 1.1): void {
  const fx = Math.sin(seat.yaw);
  const fz = Math.cos(seat.yaw);
  const foot = (side: number): Vector3 => {
    const x = seat.x + fx * 0.42 + Math.cos(seat.yaw) * side * 0.11;
    const z = seat.z + fz * 0.42 - Math.sin(seat.yaw) * side * 0.11;
    return new Vector3(x, p.ground(x, z) + 0.085, z);
  };
  p.seat = { hip: new Vector3(seat.x - fx * 0.04, seat.y + 0.1, seat.z - fz * 0.04), yaw: seat.yaw, clip, fade, feet: { L: foot(1), R: foot(-1) } };
}

/** Get up from a seat onto the ground just in front of it. */
export function standUp(p: Person, seat: { x: number; z: number; yaw: number }): void {
  if (!p.seat) return;
  p.place(seat.x + Math.sin(seat.yaw) * 0.5, seat.z + Math.cos(seat.yaw) * 0.5, seat.yaw);
  p.seat = null;
}

const look = new Vector3();
/** Whether the camera looks at a point, within `degrees` of the middle of the picture. */
export function looksAt(camera: Object3D, at: Vector3, degrees = 25): boolean {
  camera.getWorldDirection(look);
  v1.subVectors(at, camera.getWorldPosition(v2)).normalize();
  return look.dot(v1) > Math.cos((degrees * Math.PI) / 180);
}

/** Put a palm on a world transform this frame, e.g. on a book held still. */
export function palmOn(p: Person, side: 'L' | 'R', palm: Matrix4, pose: FingerPoseName, weight = 1): void {
  const arm = p.arms[side];
  arm.palm.copy(palm);
  arm.weight = weight;
  arm.fingerWeight = weight;
  arm.fingers = FINGERS[pose];
}

/** How close a walking story body comes to the player before it stops and waits, metres. */
export const ROOM = 1.0;

/**
 * The player stands in this body's way: within `room` and ahead of it, and nearer than
 * where it is going (somebody walking up to stand beside the player is not in the way).
 */
export function inTheWay(a: Actor, player: Actor, goal: { x: number; z: number } | null, room = ROOM): boolean {
  if (!a.person.object.visible) return false;
  const p = a.person.position;
  const q = player.person.position;
  const dx = q.x - p.x;
  const dz = q.z - p.z;
  const d2 = dx * dx + dz * dz;
  if (d2 > room * room) return false;
  // Right up close, any side is in the way.
  if (d2 < 0.36) return true;
  let fx = Math.sin(a.person.yaw);
  let fz = Math.cos(a.person.yaw);
  if (goal) {
    const gx = goal.x - p.x;
    const gz = goal.z - p.z;
    const g2 = gx * gx + gz * gz;
    if (g2 < d2 + 0.04) return false;
    const g = Math.sqrt(g2);
    fx = gx / g;
    fz = gz / g;
  }
  // Ahead: within about 60 degrees of the way it is going. Passing beside them is fine.
  return dx * fx + dz * fz > 0.5 * Math.sqrt(d2);
}

/** A step to the side, away from the player, on free ground; null when there is none. */
function aside(a: Actor, player: Actor): { x: number; z: number } | null {
  const p = a.person.position;
  const q = player.person.position;
  const fx = Math.sin(a.person.yaw);
  const fz = Math.cos(a.person.yaw);
  // The player's side of the body's line: step to the other.
  const side = (q.x - p.x) * -fz + (q.z - p.z) * fx > 0 ? -1 : 1;
  for (const k of [1, -1]) {
    const x = p.x - fz * side * k * 1.1 + fx * 0.3;
    const z = p.z + fx * side * k * 1.1 + fz * 0.3;
    if (a.walker.world.isFree(x, z, 0.3) && Math.hypot(x - q.x, z - q.z) > ROOM) return { x, z };
  }
  return null;
}

/**
 * Walk somewhere during a story, giving way to the player: stop short of them, wait a
 * moment for them to move, then step round. Resolves on arrival, or when the walk was
 * cancelled from outside (the story ended).
 */
export async function stroll(s: MomentStage, a: Actor, x: number, z: number, yaw: number | null, pace?: number): Promise<void> {
  const goal = { x, z };
  for (let tries = 0; tries < 20; tries++) {
    let done = false;
    let held = false;
    void a.walker.goTo(x, z, yaw, pace).then(() => { if (!held) done = true; });
    await s.time.until(() => done || inTheWay(a, s.player, goal), 180);
    if (done || !inTheWay(a, s.player, goal)) return;
    held = true;
    a.walker.cancel();
    await s.time.until(() => !inTheWay(a, s.player, goal, ROOM + 0.3), 2.5);
    if (!inTheWay(a, s.player, goal, ROOM + 0.3)) continue;
    const step = aside(a, s.player);
    if (step) await a.walker.goTo(step.x, step.z, null, pace);
  }
}

/**
 * Somewhere to walk after a story is over, driven from `update`: the game cancels a story's
 * walks when it ends, and this simply sets off again from where the body stands. It waits
 * for the player to move out of the way rather than walking into them; `patient` bodies
 * wait as long as it takes, others walk on round them after a few seconds. The last point
 * may say which way to face on arrival.
 */
export class Errand {
  private i = 0;
  private going = false;
  private held = false;
  private tries = 0;
  private waited = 0;
  constructor(
    readonly a: Actor, readonly points: readonly { x: number; z: number; yaw?: number }[], readonly pace = 1.2,
    readonly player: (() => Actor | null) | null = null, readonly patient = false,
  ) {}
  get done(): boolean { return this.i >= this.points.length; }
  update(dt = 1 / 60): void {
    if (this.done) return;
    const p = this.points[this.i];
    const me = this.player?.() ?? null;
    if (me && (this.patient || this.waited < 4) && inTheWay(this.a, me, p, this.going ? ROOM : ROOM + 0.3)) {
      this.waited += dt;
      if (this.going) { this.held = true; this.a.walker.cancel(); }
      return;
    }
    if (this.going) return;
    if (!me || !inTheWay(this.a, me, p, ROOM + 0.3)) this.waited = 0;
    this.going = true;
    this.held = false;
    void this.a.walker.goTo(p.x, p.z, p.yaw ?? null, this.pace).then(() => {
      this.going = false;
      if (this.held) return;
      const there = Math.hypot(this.a.person.position.x - p.x, this.a.person.position.z - p.z) < 0.9;
      if (there || ++this.tries > 4) { this.i++; this.tries = 0; this.waited = 0; }
    });
  }
}

// Who has gone in or out of town, walking round story people, and the crowd giving them room:
// the working is stories/shared/kit's, here with Harbor's crowd.
export { back, goneWhenUnseen, isGone, quiet, solid, unseen } from './shared/kit';

/**
 * Tell the crowd where these people are and how they move, so it leaves them the same room
 * as the player. Call once when the story is built; the list is refreshed in place.
 */
export function crowdGivesWay(actors: readonly Actor[]): void { giveWayTo(actors, { avoid }); }

