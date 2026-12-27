import {
  Color, Float32BufferAttribute, Matrix4, Euler, Mesh, MeshStandardMaterial, Vector3, type BufferGeometry, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Mover } from '../../open/types';
import type { Actor, CastName, CrowdApi, Stand } from '../../places/place';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { actor } from '../../world/build';

/**
 * The few moves and small things every place's stories share. Nothing here knows a place:
 * whatever depends on one (its crowd, its ground, its roads) is an argument, and there is no
 * default, so a story cannot use another place's by forgetting it. Harbor's own kits
 * (season-kit, common, props-kit) call these with Harbor's values.
 */
export type StoryContext = Parameters<MomentBuilder>[0];

// ---------------------------------------------------------------- out of sight

/** Things that have gone in at a door, or on out of the place: not drawn again until put back. Kept against the object, so it goes with it. */
const gone = new WeakSet<Object3D>();
const objectOf = (thing: Actor | Object3D): Object3D => ('person' in thing ? thing.person.object : thing);
// Scratch for `unseen`, overwritten on every call: nothing is remembered in them.
const look = new Vector3();
const toward = new Vector3();

/** Out of sight from the camera: far, or well outside the picture. */
export function unseen(camera: Object3D, at: Vector3, far = 45): boolean {
  if (at.distanceToSquared(camera.position) > far * far) return true;
  camera.getWorldDirection(look);
  toward.subVectors(at, camera.position).normalize();
  return look.dot(toward) < Math.cos((62 * Math.PI) / 180);
}
/** Gone in at a door or on out of the place, once nobody can see it happen. True once gone. */
export function goneWhenUnseen(camera: Object3D, thing: Actor | Object3D): boolean {
  const o = objectOf(thing);
  if (gone.has(o)) return true;
  if (!unseen(camera, 'person' in thing ? thing.person.position : o.position)) return false;
  gone.add(o);
  o.visible = false;
  return true;
}
/** Back in the world, for resets. */
export function back(thing: Actor | Object3D): void { gone.delete(objectOf(thing)); }
export const isGone = (thing: Actor | Object3D): boolean => gone.has(objectOf(thing));

// ---------------------------------------------------------------- people

/** Somebody for a story, standing at their spot on the place's own ground. `home` puts them back there. */
export async function someone(c: StoryContext, name: CastName, spot: Stand): Promise<Actor & { home: () => void }> {
  const a = actor(name, await c.cast.person(name), c.place.world, c.time);
  // Everyone in a place stands on the same ground.
  a.person.ground = c.place.actors[0].person.ground;
  c.place.scene.add(a.person.object);
  const home = (): void => {
    a.hands.reset();
    a.walker.cancel();
    a.person.stopActs(0.05);
    a.person.lookTarget = null;
    a.person.place(spot.x, spot.z, spot.yaw);
    back(a);
  };
  home();
  return Object.assign(a, { home });
}

/**
 * Tell the crowd where these people are and how they move, so it leaves them the same room
 * as the player. Call once when the story is built; the list is refreshed in place.
 */
export function crowdGivesWay(actors: readonly Actor[], crowd: Pick<CrowdApi, 'avoid'>): void {
  const movers: Mover[] = actors.map(() => ({ x: 1e6, z: 1e6, vx: 0, vz: 0 }));
  crowd.avoid(() => {
    for (let i = 0; i < actors.length; i++) {
      const p = actors[i].person;
      const m = movers[i];
      const on = p.object.visible && !p.seat;
      m.x = on ? p.position.x : 1e6;
      m.z = on ? p.position.z : 1e6;
      m.vx = on ? Math.sin(p.yaw) * p.speed : 0;
      m.vz = on ? Math.cos(p.yaw) * p.speed : 0;
    }
    return movers;
  });
}

/** While a story is on, the player walks round its people instead of through them. Returns how to stop. */
export function solid(player: Actor, actors: readonly Actor[]): () => void {
  const others = player.walker.others;
  for (const a of actors) if (!others.includes(a.walker)) others.push(a.walker);
  return () => { player.walker.others = player.walker.others.filter((w) => !actors.some((a) => a.walker === w)); };
}

/** Nobody can tell a body from a bush beyond this; hide it so it costs nothing. Skips whoever has gone. */
export function hideFar(camera: Vector3, things: readonly (Actor | Object3D)[], r = 70): void {
  for (const t of things) {
    const o = objectOf(t);
    // Held by somebody: it goes with them.
    if (o.parent?.parent) continue;
    o.visible = !gone.has(o) && o.position.distanceToSquared(camera) < r * r;
  }
}

// ---------------------------------------------------------------- waiting

/** Let a line or a wait run on its own: if the story is cut short, that is fine. */
export function quiet(p: Promise<unknown>): void { p.catch(() => {}); }

/**
 * When to stop waiting for a reply: after a while of silence near by, or as soon as the
 * player has moved on. Each call starts a new count.
 */
export function silence(s: MomentStage, at: Vector3 | (() => Vector3), seconds: number, away = 9): () => boolean {
  let t = 0;
  let over = false;
  void s.time.run(seconds, (_k, dt) => { t += dt; }).then(() => { over = true; }).catch(() => {});
  return () => over || s.distance(typeof at === 'function' ? at() : at) > away;
}

/** How long it must stay quiet before somebody new begins, seconds. */
export const QUIET_FOR = 1.5;

/**
 * Wait for the player to be free: nobody else's story talking to them or waiting for their
 * answer. True once it is quiet and they are still within `away` metres; false when they
 * went on, or it never got quiet in `seconds`.
 */
export async function whenFree(s: MomentStage, at: () => Vector3, away: number, seconds = 180): Promise<boolean> {
  const here = (): boolean => s.distance(at()) < away;
  // Quiet for a breath, not just the instant between two of somebody else's lines.
  let calm = 0;
  let t = 0;
  while (t < seconds && here() && calm < QUIET_FOR) {
    await s.time.run(1 / 30, (_k, dt) => { t += dt; calm = s.quiet ? calm + dt : 0; });
  }
  return here() && calm >= QUIET_FOR;
}

/** Wait until the player is within `r` metres. False when that did not happen in time. */
export async function comes(s: MomentStage, at: Vector3, r: number, seconds = 60): Promise<boolean> {
  await s.time.until(() => s.distance(at) < r, seconds);
  return s.distance(at) < r;
}

// ---------------------------------------------------------------- moves

export const point = (spot: { x: number; z: number }, y = 0): Vector3 => new Vector3(spot.x, y, spot.z);
export const yawTo = (from: { x: number; z: number }, to: { x: number; z: number }): number => Math.atan2(to.x - from.x, to.z - from.z);
export const flat = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Turn on the spot to face a point. */
export const face = (a: Actor, to: { x: number; z: number }): Promise<void> => a.walker.goTo(a.person.position.x, a.person.position.z, yawTo(a.person.position, to));

/**
 * A point beside whoever stands in the way from `a` to `to`, or null when the way is clear.
 * `onRoad` is the place's: nobody steps out into the road to get round someone, unless
 * already on it or going there anyway.
 */
export function aside(a: Actor, to: { x: number; z: number }, onRoad: (x: number, z: number) => boolean): { x: number; z: number } | null {
  const p = a.person.position;
  const dx = to.x - p.x;
  const dz = to.z - p.z;
  const len = Math.hypot(dx, dz);
  if (len < 1) return null;
  const ux = dx / len;
  const uz = dz / len;
  const road = onRoad(p.x, p.z);
  for (const o of a.walker.others) {
    const q = o.person.position;
    const along = (q.x - p.x) * ux + (q.z - p.z) * uz;
    const across = (q.x - p.x) * uz - (q.z - p.z) * ux;
    if (along < 0.3 || along > len - 0.2 || Math.abs(across) > 0.65) continue;
    // Round the side away from them, or the other side if that one is blocked.
    for (const side of across >= 0 ? [-1, 1] : [1, -1]) {
      const x = q.x + uz * side * 0.95;
      const z = q.z - ux * side * 0.95;
      if (a.walker.world.isFree(x, z, 0.25) && (!onRoad(x, z) || road || onRoad(to.x, to.z))) return { x, z };
    }
  }
  return null;
}

/**
 * Walk somewhere, then face `yaw` (or the way of walking). Somebody this walker gives way to
 * standing right on the line is passed by a step to the side, not walked into.
 */
export async function walk(a: Actor, to: { x: number; z: number; yaw?: number }, pace: number, onRoad: (x: number, z: number) => boolean): Promise<void> {
  const round = aside(a, to, onRoad);
  if (round) {
    await a.walker.goTo(round.x, round.z, null, pace);
    // Called off on the way: stop there, as a plain walk would.
    if (flat(a.person.position, round) > 0.5) return;
  }
  return a.walker.goTo(to.x, to.z, to.yaw ?? yawTo(a.person.position, to), pace);
}

/** Keeps a person's eyes on another person's face as both move, without allocating. */
export class Gaze {
  private readonly to = new Map<Actor, { other: Actor | null; at: Vector3 }>();
  set(a: Actor, other: Actor | Vector3 | null): void {
    if (!other) { this.to.delete(a); a.person.lookTarget = null; return; }
    const at = this.to.get(a)?.at ?? new Vector3();
    if (other instanceof Vector3) at.copy(other);
    this.to.set(a, { other: other instanceof Vector3 ? null : other, at });
    a.person.lookTarget = at;
  }
  update(): void { for (const [, g] of this.to) if (g.other) g.other.person.headPosition(g.at); }
  clear(): void { for (const [a] of this.to) a.person.lookTarget = null; this.to.clear(); }
}

// ---------------------------------------------------------------- small props

/** A piece of a prop: its geometry and its one colour. */
export type Part = [geometry: BufferGeometry, colour: number];

/**
 * Small props for one place: each is one mesh with its colours in the vertices, all on the
 * same two materials, so a prop is one draw call and a place's props share two programs.
 * Make one per place (hang it off the build context) and `dispose()` it with the place.
 */
export class Props {
  readonly plain = new MeshStandardMaterial({ name: 'story props', vertexColors: true, roughness: 0.72, envMapIntensity: 0.6 });
  /** For things that give off a little light of their own: a lantern's glass, embers. */
  readonly glow = new MeshStandardMaterial({ name: 'story props, lit', vertexColors: true, roughness: 0.5, emissive: 0xffd9a0, emissiveIntensity: 0.6 });
  private readonly m4 = new Matrix4();
  private readonly euler = new Euler();

  /** Move a geometry into place and give it one colour. The geometry is changed: pass a fresh one. */
  part(g: BufferGeometry, colour: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Part {
    g.applyMatrix4(this.m4.makeRotationFromEuler(this.euler.set(rx, ry, rz)).setPosition(x, y, z));
    return [g, colour];
  }

  /** Join the parts into one mesh with its colours baked into the vertices. */
  solid(parts: readonly Part[], glow = false): Mesh {
    const c = new Color();
    const all = parts.map(([g, colour]) => {
      const n = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
      c.set(colour);
      const a = new Float32Array(n.attributes.position.count * 3);
      for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
      n.setAttribute('color', new Float32BufferAttribute(a, 3));
      return n;
    });
    const mesh = new Mesh(mergeGeometries(all), glow ? this.glow : this.plain);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  dispose(): void {
    this.plain.dispose();
    this.glow.dispose();
  }
}
