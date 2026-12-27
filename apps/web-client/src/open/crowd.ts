import { Color, Frustum, Matrix4, Sphere, Vector3, type Camera, type Mesh, type Object3D } from 'three';
import { angleTo, clamp, damp } from '../character/clips';
import type { Person } from '../character/person';
import type { Cast, CrowdApi } from '../places/place';
import { road, type Finder } from '../drive/road-state';
import type { BeatId } from '../play/beats';
import type { SeatBook } from './seats';
import type { Axis, Mover, Point, Signal } from './types';

/**
 * People going about their day in an open place: walking the pavements, waiting at kerbs,
 * sitting, looking in windows, standing together talking, and the small things between
 * (a glance at the player, a wave to someone they know, a step aside for a cart).
 *
 * Built from a description of the place, so it knows nothing of any one town. Harbor's
 * `town-life.ts` is the model, made smaller; it keeps the same economy: bodies far off save
 * frames, at most 16 are drawn, 10 are posed every frame and 6 cast shadows. Everything is
 * decided by its own seeded numbers, so the same seed, beat and frames give the same day.
 */

/** A walking way between two nodes. `cross` marks the way over a road: people wait at the kerb for it. */
export interface CrowdLink {
  a: number;
  b: number;
  cross?: {
    /** The road being crossed carries traffic along this axis. */
    axis: Axis;
    /** The junction whose signal must stop that traffic; none for a plain crossing. */
    node?: string;
  };
}
export interface CrowdNetwork { nodes: readonly Point[]; links: readonly CrowdLink[] }

export type PastimeKind = 'sit' | 'talk' | 'look' | 'phone' | 'window' | 'stall' | 'view';
/** Somewhere a person can stop and do something. `yaw` faces what they do; a sit names its seat. */
export interface Pastime { kind: PastimeKind; x: number; z: number; yaw: number; seat?: string }

/** A body the crowd may wear. Several entries with one body are several people. */
export interface CrowdBody { body: string; child?: boolean; old?: boolean }

export interface CrowdSpec {
  network: CrowdNetwork;
  pastimes: readonly Pastime[];
  bodies: readonly (string | CrowdBody)[];
  /** How many are about in each stretch; a beat not named has nobody. */
  count: Partial<Record<BeatId, number>>;
  seed: number;
  ground(x: number, z: number): number;
  onRoad(x: number, z: number): boolean;
  /** Room for a body of radius `r` here (no wall, stall or tree). Everywhere if left out. */
  free?(x: number, z: number, r: number): boolean;
  /** Pushes a body out of whatever it walked into. */
  resolve?(p: { x: number; z: number }, r: number): void;
  seats?: SeatBook;
  /** The lights at a junction for traffic along `axis`: walkers cross on red. */
  signal?(node: string, axis: Axis, now: number): Signal;
  /** Clothes for the place: a scarf, a coat, a turban. Called once per person when built. */
  dress?(person: Person, seed: number): void;
  /** The last horn or bell, for heads to turn to. */
  honk?(): { x: number; z: number; at: number } | null;
  /** What people choose to do, by weight, in a stretch; the default suits a day out. */
  likes?: Partial<Record<BeatId, Partial<Record<PastimeKind | 'wander', number>>>>;
  /** Groups standing talking at once, by stretch; 2 if not named. */
  talks?: Partial<Record<BeatId, number>>;
  /**
   * Start each stretch with people already about the named spots (a square, the souk, the
   * quay), wherever the player is, instead of only round the player: `share` of the stretch's
   * count (half if left out) goes to the spots by their `weight` (1 if left out), the rest
   * round the player as before. Someone begun at a spot finds what to do there and is not sent
   * away while still about it, so a square is lived in when the player gets there.
   */
  scatter?: CrowdScatter;
}

/** See `CrowdSpec.scatter`. */
export interface CrowdScatter {
  spots: readonly { x: number; z: number; r: number; weight?: number }[];
  share?: number;
}

/** Room the crowd leaves round the player and story people as it passes, metres. */
export const CLEARANCE = 0.8;
/** Where people may appear or vanish: out of view and not too close; unseen beyond `gone` they come back nearer. */
export const SPAWN = { near: 16, far: 48, gone: 58, unseen: 160 } as const;
/** The economy: drawn at once, posed every frame, casting shadows. */
export const BUDGET = { drawn: 16, full: 10, shadows: 6, shadowRange: 28 } as const;
/** Metres from the camera past which a body of the new open places is posed every second frame at most. */
export const FULL_RANGE = 30;
const BODY_R = 0.24;
const UP_Y = 1.55;

const SIT = { f: ['f_sit_chair_idle_neutral_01', 'f_sit_chair_idle_relaxed_01', 'f_sit_chair_idle_look_around'], m: ['m_sit_chair_idle_neutral_01', 'm_sit_chair_idle_relaxed_01', 'm_sit_chair_idle_look_around'] } as const;
const TALK = { f: ['f_gestic_talk_neutral_01', 'f_gestic_talk_relaxed_01'], m: ['m_gestic_talk_neutral_01', 'm_gestic_talk_neutral_02', 'm_gestic_talk_relaxed_01'] } as const;
const LISTEN = { f: ['f_gestic_listen_neutral_01', 'f_hold_bag_idle_01'], m: ['m_gestic_listen_neutral_01', 'm_idle_neutral_02'] } as const;
const NOD = { f: ['f_gestic_listen_accept_01', 'f_gestic_laugh_low'], m: ['m_gestic_listen_accept_01', 'm_gestic_laugh_low'] } as const;
/** Every clip the crowd plays, so a test can check they were all converted. */
export const CROWD_CLIPS: readonly string[] = [...SIT.f, ...SIT.m, ...TALK.f, ...TALK.m, ...LISTEN.f, ...LISTEN.m, ...NOD.f, ...NOD.m,
  ...['f', 'm'].flatMap((s) => [`${s}_cell_phone_talk_01`, `${s}_idle_waiting_01`, `${s}_idle_neutral_02`, `${s}_idle_look_around_01`, `${s}_idle_neutral_01`])];

const LIKES: Readonly<Record<PastimeKind | 'wander', number>> = { window: 3, stall: 3, sit: 4, view: 2, look: 1, phone: 1, talk: 0, wander: 3 };

type State = 'walk' | 'wait' | 'stay' | 'sit' | 'talk' | 'follow' | 'off';

interface Node { x: number; z: number; edges: Edge[] }
interface Edge { to: number; length: number; cross?: { axis: Axis; node?: string; x: number; z: number } }

interface Agent {
  person: Person;
  body: string;
  meshes: Mesh[];
  child: boolean;
  old: boolean;
  seed: number;
  alive: boolean;
  state: State;
  mover: Mover;
  path: number[];
  leg: number;
  goal: Pastime | null;
  goalIndex: number;
  seat: string | null;
  timer: number;
  pace: number;
  side: number;
  acc: number;
  shadow: boolean;
  leader: Agent | null;
  follower: Agent | null;
  talk: Talk | null;
  glance: number;
  glanceIn: number;
  nod: boolean;
  push: { x: number; z: number; t: number } | null;
  look: Vector3;
  playing: string;
  lastX: number;
  lastZ: number;
  stuckX: number;
  stuckZ: number;
  stuckT: number;
  stuck: number;
  social: number;
  seeing: Mover | null;
  seeingT: number;
  dyed: boolean;
  heardHonk: number;
  /** Distance from the camera this frame, for the economy. */
  dc: number;
  /** The scatter spot this person belongs to, or -1. */
  home: number;
}

interface Talk { members: Agent[]; speaker: number; next: number; until: number; spot: number }

/** Seeded 0..1, Park and Miller as Harbor's. */
const minstd = (s: number): number => (s * 16807) % 2147483647;

/** The share of its nodes a walking network must keep in one piece, or the crowd says so while it is built (dev builds). */
export const NETWORK_KEPT = 0.8;

/** What became of a walking network: how many nodes were asked for, how many the largest connected part kept, and the parts. */
export interface NetworkLoss {
  asked: number;
  kept: number;
  /** Nodes on a road or not on free ground: dropped before anything was linked. */
  blocked: number;
  /** Every connected part, largest first, each with one of its nodes to go and look at. */
  parts: { nodes: number; at: Point }[];
}

/** The warning for a network that fell apart: what was lost and where to look. */
export function networkWarning(t: NetworkLoss): string {
  const lost = t.parts.slice(1, 5).map((p) => `${p.nodes} at (${p.at.x.toFixed(0)}, ${p.at.z.toFixed(0)})`).join(', ');
  return `Crowd: the walking network keeps ${t.kept} of ${t.asked} nodes (${Math.round((t.kept / t.asked) * 100)}%, under ${NETWORK_KEPT * 100}%). `
    + `${t.blocked} are on a road or not on free ground; ${t.parts.length} separate parts`
    + (lost ? `, the others: ${lost}${t.parts.length > 5 ? ', …' : ''}` : '')
    + '. Nobody walks to the parts that were dropped: look for a link that runs through a wall or along a road.';
}

export class Crowd implements CrowdApi {
  /** Cost and counts of the last update, for measuring. */
  readonly stats = { ms: 0, alive: 0, drawn: 0, full: 0, shadows: 0 };
  private readonly nodes: Node[];
  private readonly places: Pastime[];
  private readonly taken: Uint8Array;
  private readonly agents: Agent[];
  private readonly movers: Mover[] = [];
  private readonly statics = new Map<string, { x: number; z: number; r: number }>();
  private readonly reserved = new Set<string>();
  private readonly sources: (() => readonly Mover[])[] = [];
  private cars: () => readonly Mover[] = () => [];
  private readonly actors: Mover[] = [];
  private readonly talks: Talk[] = [];
  private readonly frustum = new Frustum();
  private readonly viewProj = new Matrix4();
  private readonly sphere = new Sphere(new Vector3(), 1.3);
  private readonly me = { x: 0, z: 0, vx: 0, vz: 0, y: 0, speed: 0, here: false };
  private readonly order: Agent[] = [];
  private readonly wp = { x: 0, z: 0 };
  private readonly horn: Mover = { x: 0, z: 0, vx: 0, vz: 0 };
  private beat: BeatId | null = null;
  private rngState = 1;
  private frame = 0;
  private swapIn = 0;
  private disposed = false;

  /** Loads every body the description names, then builds the crowd. Bodies are hidden until placed. */
  static async load(c: { cast: Cast; scene: Object3D; camera: Camera }, spec: CrowdSpec): Promise<Crowd> {
    const people = await Promise.all(spec.bodies.map((b) => c.cast.person(typeof b === 'string' ? b : b.body)));
    return new Crowd(spec, people, c.scene, c.camera);
  }

  constructor(private readonly spec: CrowdSpec, people: readonly Person[], scene: Object3D | null, private readonly camera: Camera) {
    if (people.length !== spec.bodies.length) throw new Error('One person is needed for every body');
    // Cars and the bicycle find people on foot through the road; one open place, so one crowd owns it.
    road.finder = this.finder;
    const told: NetworkLoss = { asked: 0, kept: 0, blocked: 0, parts: [] };
    this.nodes = Crowd.network(spec, told);
    // A network cut in two is not an error (the largest part still has routes), and so it went unseen:
    // a square with nobody on it, because one link to it ran through a wall. Said out loud while building.
    if (import.meta.env?.DEV && told.asked > 0 && told.kept < told.asked * NETWORK_KEPT) console.warn(networkWarning(told));
    const free = spec.free ?? (() => true);
    this.places = spec.pastimes.filter((p) => p.kind === 'sit' ? !!p.seat && !!spec.seats?.get(p.seat) : free(p.x, p.z, 0.22) && !spec.onRoad(p.x, p.z));
    this.taken = new Uint8Array(this.places.length);
    const seen = new Map<string, number>();
    this.agents = people.map((person, i) => {
      const b = spec.bodies[i];
      const body = typeof b === 'string' ? b : b.body;
      const copy = seen.get(body) ?? 0;
      seen.set(body, copy + 1);
      // A second wearer of the same clothes gets them in another dye.
      if (copy > 0) person.setTint('body', new Color().setHSL(((spec.seed + i) * 0.137) % 1, 0.25, 0.5 + 0.08 * Math.min(copy, 3)));
      spec.dress?.(person, spec.seed * 31 + i);
      person.ground = spec.ground;
      const meshes: Mesh[] = [];
      person.object.traverse((o) => { if ((o as Mesh).isMesh) { meshes.push(o as Mesh); (o as Mesh).castShadow = false; } });
      person.object.visible = false;
      scene?.add(person.object);
      return {
        person, body, meshes, child: typeof b !== 'string' && !!b.child, old: typeof b !== 'string' && !!b.old, seed: i * 7 + 3,
        alive: false, state: 'off', mover: { x: 0, z: 0, vx: 0, vz: 0 }, path: [], leg: 0, goal: null, goalIndex: -1, seat: null,
        timer: 0, pace: 1.25, side: 0.45, acc: 0, shadow: false, leader: null, follower: null, talk: null, glance: 0, glanceIn: 2,
        nod: false, push: null, look: new Vector3(), playing: '', lastX: 0, lastZ: 0, stuckX: 0, stuckZ: 0, stuckT: 0, stuck: 0,
        social: 0, seeing: null, seeingT: 0, dyed: copy > 0, heardHonk: -Infinity, dc: 0, home: -1,
      } satisfies Agent;
    });
    if (!this.nodes.length) throw new Error('The crowd has nowhere to walk: no node of its network is free ground');
  }

  /**
   * The walking network as built: nodes on a road or not free are dropped, links that run
   * along a road (other than crossings) or through anything are dropped, and only the
   * largest connected part is kept, so every route has an end.
   */
  static network(spec: Pick<CrowdSpec, 'network' | 'onRoad' | 'free'>, told?: NetworkLoss): Node[] {
    const free = spec.free ?? (() => true);
    const all: Node[] = spec.network.nodes.map((n) => ({ x: n.x, z: n.z, edges: [] }));
    const ok = all.map((n) => free(n.x, n.z, 0.3) && !spec.onRoad(n.x, n.z));
    const clear = (a: Node, b: Node, cross: boolean): boolean => {
      const steps = Math.max(1, Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 0.8));
      for (let i = 1; i < steps; i++) {
        const x = a.x + ((b.x - a.x) * i) / steps;
        const z = a.z + ((b.z - a.z) * i) / steps;
        if ((!cross && spec.onRoad(x, z)) || !free(x, z, 0.2)) return false;
      }
      return true;
    };
    for (const l of spec.network.links) {
      const a = all[l.a];
      const b = all[l.b];
      if (!a || !b || l.a === l.b || !ok[l.a] || !ok[l.b] || !clear(a, b, !!l.cross)) continue;
      const length = Math.hypot(a.x - b.x, a.z - b.z);
      const cross = l.cross ? { axis: l.cross.axis, node: l.cross.node, x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 } : undefined;
      if (a.edges.some((e) => e.to === l.b)) continue;
      a.edges.push({ to: l.b, length, cross });
      b.edges.push({ to: l.a, length, cross });
    }
    const part = new Int32Array(all.length).fill(-1);
    let best = -1;
    let size = 0;
    const parts: { nodes: number; at: Point }[] = [];
    for (let i = 0; i < all.length; i++) {
      if (part[i] >= 0 || !ok[i]) continue;
      const stack = [i];
      part[i] = i;
      let n = 0;
      while (stack.length) {
        const k = stack.pop()!;
        n++;
        for (const e of all[k].edges) if (part[e.to] < 0) { part[e.to] = i; stack.push(e.to); }
      }
      parts.push({ nodes: n, at: { x: all[i].x, z: all[i].z } });
      if (n > size) { size = n; best = i; }
    }
    if (told) {
      told.asked = all.length;
      told.kept = size;
      told.blocked = ok.filter((k) => !k).length;
      told.parts = parts.sort((a, b) => b.nodes - a.nodes);
    }
    const keep = all.map((_, i) => i).filter((i) => part[i] === best);
    const renumber = new Map(keep.map((k, i) => [k, i]));
    return keep.map((k) => ({ x: all[k].x, z: all[k].z, edges: all[k].edges.filter((e) => renumber.has(e.to)).map((e) => ({ ...e, to: renumber.get(e.to)! })) }));
  }

  // ---- CrowdApi ----

  peopleNear(x: number, z: number, r: number, out: Mover[] = []): Mover[] {
    out.length = 0;
    for (const m of this.movers) if ((m.x - x) ** 2 + (m.z - z) ** 2 < r * r) out.push(m);
    return out;
  }

  keepClear(id: string, at: { x: number; z: number; r: number } | null): void {
    if (at) this.statics.set(id, { x: at.x, z: at.z, r: at.r }); else this.statics.delete(id);
  }

  reserve(...bodies: string[]): void { for (const b of bodies) this.reserved.add(b); }

  avoid(actors: () => readonly Mover[]): void { this.sources.push(actors); }

  carsForPeople(source: () => readonly Mover[]): void { this.cars = source; }

  census(): { body: string; state: string; person: Person }[] {
    // Standing at a pastime reads as what they do there; just up from a seat reads as standing.
    return this.agents.filter((a) => a.alive).map((a) => ({ body: a.body, state: a.state === 'stay' && a.goal && a.goal.kind !== 'sit' ? a.goal.kind : a.state, person: a.person }));
  }

  // ---- Running ----

  /** Start a stretch: the same people in the same places every time for the same beat and player. */
  begin(beat: BeatId, player: Vector3 | null = null): void {
    this.beat = beat;
    this.reset(player);
  }

  /** Everyone gone and the stretch filled afresh round the player. */
  reset(player: Vector3 | null = null): void {
    for (const a of this.agents) if (a.alive) this.kill(a);
    this.talks.length = 0;
    this.taken.fill(0);
    let h = this.spec.seed >>> 0;
    for (const ch of this.beat ?? '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    this.rngState = (h % 2147483646) + 1;
    this.frame = 0;
    this.swapIn = 0;
    if (player) this.readPlayer(player, 0);
    this.viewFrom();
    this.populate(true);
  }

  update(dt: number, now: number, camera: Vector3, player: Vector3 | null): void {
    if (this.disposed) return;
    const t0 = performance.now();
    this.frame++;
    this.readPlayer(player, dt);
    this.readActors();
    this.viewFrom();
    if ((this.swapIn -= dt) <= 0) {
      this.swapIn = 0.5;
      this.swap();
    }
    for (const t of [...this.talks]) this.talkUpdate(t, dt, now);
    const order = this.order;
    order.length = 0;
    for (const a of this.agents) {
      if (!a.alive) continue;
      const p = a.person.position;
      const d = Math.hypot(p.x - this.me.x, p.z - this.me.z);
      const near = d < 40;
      // Far away nobody needs to make way: just keep to the route, a third as often.
      if (near || (this.frame + a.seed) % 3 === 0) {
        if (a.state !== 'talk') this.think(a, near ? dt : dt * 3, now, near);
        if (near) this.react(a, dt, d, now);
        if (!a.alive) continue;
      }
      if (a.state !== 'sit') p.y = this.spec.ground(p.x, p.z);
      if (a.state === 'walk' && (a.stuckT += dt) > 4) {
        const moved = Math.hypot(p.x - a.stuckX, p.z - a.stuckZ);
        a.stuckT = 0;
        a.stuckX = p.x;
        a.stuckZ = p.z;
        if (moved < 0.5) {
          a.stuck++;
          if (a.stuck > 2 && !this.inView(p.x, p.y, p.z)) { this.kill(a); continue; }
          this.plan(a);
        } else a.stuck = 0;
      }
      a.mover.vx = (p.x - a.lastX) / Math.max(dt, 1e-4);
      a.mover.vz = (p.z - a.lastZ) / Math.max(dt, 1e-4);
      a.mover.x = a.lastX = p.x;
      a.mover.z = a.lastZ = p.z;
      a.dc = Math.hypot(p.x - camera.x, p.z - camera.z);
      if (a.dc < 170 && this.inView(p.x, p.y, p.z)) order.push(a); else { a.person.object.visible = false; a.acc = Math.min(a.acc + dt, 0.3); }
    }
    // Nearest first: they are drawn, posed every frame and cast shadows; the rest wait their turn or are not drawn.
    order.sort((a, b) => a.dc - b.dc || a.seed - b.seed);
    let full = 0;
    let shadows = 0;
    order.forEach((a, i) => {
      const drawn = i < BUDGET.drawn;
      a.person.object.visible = drawn;
      a.acc += dt;
      if (!drawn) { a.acc = Math.min(a.acc, 0.3); return; }
      // In the new open places nobody past FULL_RANGE is posed every frame, however few are nearer:
      // across a square or a rink a body posed thirty times a second looks the same. Harbor's crowd is as it was.
      const rate = i < BUDGET.full && !(a.person.bounded && a.dc >= FULL_RANGE) ? 1 : a.dc < 45 ? 2 : a.dc < 80 ? 3 : 6;
      if (rate === 1 || (this.frame + a.seed) % rate === 0) {
        a.person.update(Math.min(a.acc, 0.25));
        a.acc = 0;
        if (rate === 1) full++;
      }
      const shadow = i < BUDGET.shadows && a.dc < BUDGET.shadowRange;
      if (shadow !== a.shadow) { a.shadow = shadow; for (const m of a.meshes) m.castShadow = shadow; }
      if (shadow) shadows++;
    });
    this.stats.ms = this.stats.ms * 0.9 + (performance.now() - t0) * 0.1;
    this.stats.alive = this.living();
    this.stats.drawn = Math.min(order.length, BUDGET.drawn);
    this.stats.full = full;
    this.stats.shadows = shadows;
  }

  private readonly finder: Finder = (x, z, r) => this.peopleNear(x, z, r);

  /** Takes every body out of the scene. The bodies themselves belong to the cast. */
  dispose(): void {
    if (this.disposed) return;
    if (road.finder === this.finder) road.finder = null;
    for (const a of this.agents) {
      if (a.seat) this.spec.seats?.leave(a.seat, this.who(a));
      a.person.object.removeFromParent();
      // Out of the scene, the sweep that frees a place will not find them: each body's own
      // bone texture is let go here. The shapes and skins they share stay the cast's.
      a.person.object.traverse((o) => (o as { skeleton?: { dispose(): void } }).skeleton?.dispose());
    }
    this.movers.length = 0;
    this.sources.length = 0;
    this.statics.clear();
    this.disposed = true;
  }

  // ---- Inside ----

  private rnd(): number { this.rngState = minstd(this.rngState); return (this.rngState - 1) / 2147483646; }
  private pick<T>(list: readonly T[]): T { return list[Math.floor(this.rnd() * list.length)]; }
  private who(a: Agent): string { return `crowd:${a.seed}`; }
  private living(): number { let n = 0; for (const a of this.agents) if (a.alive) n++; return n; }
  private target(): number { return this.beat ? this.spec.count[this.beat] ?? 0 : 0; }

  private viewFrom(): void {
    const cam = this.camera;
    cam.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  }

  private inView(x: number, y: number, z: number): boolean { this.sphere.center.set(x, y + 0.9, z); return this.frustum.intersectsSphere(this.sphere); }

  private maySwap(d: number, seen: boolean): boolean { return d >= SPAWN.near && (!seen || d > SPAWN.unseen); }

  private readPlayer(p: Vector3 | null, dt: number): void {
    const me = this.me;
    me.here = !!p;
    if (!p) return;
    if (dt > 0) {
      me.vx = damp(me.vx, (p.x - me.x) / dt, 10, dt);
      me.vz = damp(me.vz, (p.z - me.z) / dt, 10, dt);
    }
    me.x = p.x; me.z = p.z; me.y = p.y;
    me.speed = Math.hypot(me.vx, me.vz);
    // Faster than anyone walks: riding or driving, or a jump to somewhere else.
    if (me.speed > 12) { me.vx = me.vz = me.speed = 0; }
  }

  private readActors(): void {
    this.actors.length = 0;
    for (const src of this.sources) for (const m of src()) this.actors.push(m);
  }

  private nearest(x: number, z: number): number {
    let best = 0;
    let d = Infinity;
    this.nodes.forEach((n, i) => { const e = (n.x - x) ** 2 + (n.z - z) ** 2; if (e < d) { d = e; best = i; } });
    return best;
  }

  /** Shortest way between two nodes, both ends included; crossing a road costs a little extra. */
  private route(from: number, to: number): number[] {
    const n = this.nodes.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    dist[from] = 0;
    for (;;) {
      let u = -1;
      let best = Infinity;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0 || u === to) break;
      done[u] = 1;
      for (const e of this.nodes[u].edges) {
        const w = dist[u] + e.length + (e.cross ? 6 : 0);
        if (w < dist[e.to]) { dist[e.to] = w; prev[e.to] = u; }
      }
    }
    if (from !== to && prev[to] < 0) return [from];
    const out = [to];
    while (out[0] !== from) out.unshift(prev[out[0]]);
    return out;
  }

  private edge(a: number, b: number): Edge | undefined { return this.nodes[a]?.edges.find((e) => e.to === b); }

  /** May someone set off over this crossing now? Only on the walkers' turn where there are lights. */
  private mayCross(e: Edge, now: number): boolean {
    if (!e.cross?.node || !this.spec.signal) return true;
    return this.spec.signal(e.cross.node, e.cross.axis, now) === 'red';
  }

  private carComing(x: number, z: number): boolean {
    for (const m of this.cars()) {
      const dx = x - m.x;
      const dz = z - m.z;
      const d = Math.hypot(dx, dz);
      const s = Math.hypot(m.vx, m.vz);
      if (d < 26 && s > 1.2 && (dx * m.vx + dz * m.vz) / (d * s) > 0.5 && d / s < 4.5) return true;
    }
    return false;
  }

  private play(a: Agent, clip: string | null, loop = true): void {
    if (a.playing === (clip ?? '')) return;
    a.playing = clip ?? '';
    if (!clip) { a.person.stopActs(0.6); return; }
    const len = a.person.clips.get(clip).duration;
    a.person.play(clip, { loop, fade: 0.6, from: loop ? this.rnd() * len : 0 });
  }

  private release(a: Agent): void {
    if (a.goalIndex >= 0) this.taken[a.goalIndex] = 0;
    a.goalIndex = -1;
    a.goal = null;
    if (a.seat) { this.spec.seats?.leave(a.seat, this.who(a)); a.seat = null; }
  }

  private kill(a: Agent): void {
    this.release(a);
    a.home = -1;
    // Finish getting up at once, so the next life does not start by sliding off a bench.
    if (a.person.seat || a.person.seated > 0) { a.person.seat = null; a.person.update(5); }
    a.alive = false;
    a.state = 'off';
    a.person.object.visible = false;
    this.play(a, null);
    a.person.lookTarget = null;
    if (a.follower) { const f = a.follower; a.follower = null; f.leader = null; this.kill(f); }
    if (a.leader) { a.leader.follower = null; a.leader = null; }
    if (a.talk) { const t = a.talk; a.talk = null; t.members = t.members.filter((m) => m !== a); }
    const i = this.movers.indexOf(a.mover);
    if (i >= 0) this.movers.splice(i, 1);
  }

  private place(a: Agent, x: number, z: number, yaw: number): void {
    a.alive = true;
    a.person.place(x, z, yaw);
    a.mover.x = a.lastX = x;
    a.mover.z = a.lastZ = z;
    a.mover.vx = a.mover.vz = 0;
    a.acc = 0.5;
    a.push = null;
    a.glance = 0;
    a.glanceIn = 0;
    a.pace = a.child ? 1.2 : a.old ? 0.85 + this.rnd() * 0.15 : 1.15 + this.rnd() * 0.35;
    a.side = 0.3 + this.rnd() * 0.45;
    a.playing = '';
    a.stuckX = x;
    a.stuckZ = z;
    a.stuckT = 0;
    a.stuck = 0;
    a.social = 6 + this.rnd() * 20;
    if (!this.movers.includes(a.mover)) this.movers.push(a.mover);
  }

  /** A place somebody else has a claim on now: a kept seat, the player's spot, a story's patch. */
  private spoken(q: Pastime): boolean {
    if (q.seat && this.spec.seats && !this.spec.seats.isFree(q.seat)) return true;
    if (this.me.here && Math.hypot(q.x - this.me.x, q.z - this.me.z) < 1.6) return true;
    for (const m of this.actors) if (Math.hypot(q.x - m.x, q.z - m.z) < 1.3) return true;
    for (const k of this.statics.values()) if (Math.hypot(q.x - k.x, q.z - k.z) < k.r + 0.8) return true;
    return false;
  }

  /** Mostly somewhere the camera looks, when there is such a place: that is where life shows. */
  private seenFirst<T>(list: T[], at: (t: T) => Point): T[] {
    if (this.rnd() > 0.7) return list;
    const shown = list.filter((t) => { const q = at(t); return Math.hypot(q.x - this.me.x, q.z - this.me.z) < 45 && this.inView(q.x, this.spec.ground(q.x, q.z), q.z); });
    return shown.length ? shown : list;
  }

  /** Choose what to do next and the way there. */
  private plan(a: Agent): void {
    this.release(a);
    a.state = 'walk';
    this.play(a, null);
    a.person.lookTarget = null;
    const p = a.person.position;
    const here = this.nearest(p.x, p.z);
    const likes = { ...LIKES, ...(this.beat ? this.spec.likes?.[this.beat] : undefined) };
    const kinds = (Object.keys(likes) as (PastimeKind | 'wander')[]).filter((k) => k !== 'talk' && likes[k] > 0 && !(a.follower && k === 'sit'));
    // Older people like a slow while looking out at something.
    const weight = (k: PastimeKind | 'wander'): number => likes[k] + (a.old && k === 'view' ? 3 : 0);
    let roll = this.rnd() * kinds.reduce((s, k) => s + weight(k), 0);
    let kind: PastimeKind | 'wander' = 'wander';
    for (const k of kinds) { roll -= weight(k); if (roll <= 0) { kind = k; break; } }
    let to = -1;
    if (kind !== 'wander') {
      const options: number[] = [];
      const home = this.homeOf(a);
      this.places.forEach((q, i) => {
        if (q.kind !== kind || this.taken[i] || this.spoken(q)) return;
        // Someone at home at a spot finds things to do there; the rest, round the player.
        const near = home ? Math.hypot(q.x - home.x, q.z - home.z) < home.r + 12 : Math.hypot(q.x - p.x, q.z - p.z) < 70 && (!this.me.here || Math.hypot(q.x - this.me.x, q.z - this.me.z) < 55);
        if (near) options.push(i);
      });
      if (options.length) {
        const i = this.pick(this.seenFirst(options, (k) => this.places[k]));
        this.taken[i] = 1;
        a.goalIndex = i;
        a.goal = this.places[i];
        to = this.nearest(a.goal.x, a.goal.z);
      }
    }
    if (to < 0) {
      // A stroll somewhere a short walk away, mostly still round the player where it is seen.
      const ids = this.nodes.map((_, i) => i);
      const home = this.homeOf(a);
      const near = home
        ? ids.filter((i) => { const n = this.nodes[i]; return Math.hypot(n.x - home.x, n.z - home.z) < home.r + 6 && Math.hypot(n.x - p.x, n.z - p.z) > 4; })
        : ids.filter((i) => { const n = this.nodes[i]; const d = Math.hypot(n.x - p.x, n.z - p.z); return d > 18 && d < 80 && (!this.me.here || Math.hypot(n.x - this.me.x, n.z - this.me.z) < 46); });
      to = near.length ? this.pick(home ? near : this.seenFirst(near, (i) => this.nodes[i])) : this.pick(ids);
    }
    a.path = this.route(here, to);
    a.leg = 0;
  }

  /** An unused body, preferring one not already seen nearby. */
  private free(ok: (b: Agent) => boolean, x: number, z: number): Agent | null {
    let best: Agent | null = null;
    let score = -Infinity;
    for (const b of this.agents) {
      if (b.alive || !ok(b)) continue;
      // A story's body may still walk in the crowd, in other clothes and far from the story.
      if (this.reserved.has(b.body) && this.actors.some((m) => Math.hypot(m.x - x, m.z - z) < 60)) continue;
      let s = this.rnd();
      if (this.reserved.has(b.body)) s -= 0.5;
      for (const o of this.agents) if (o.alive && o.body === b.body) s -= 4 / (1 + Math.hypot(o.mover.x - x, o.mover.z - z) / 30);
      if (s > score) { score = s; best = b; }
    }
    if (best && this.reserved.has(best.body) && !best.dyed) {
      best.dyed = true;
      best.person.setTint('body', new Color().setHSL((best.seed * 0.0731) % 1, 0.3, 0.55));
    }
    return best;
  }

  /** Bring someone into the world at a node, perhaps with company. */
  private spawnAt(a: Agent, node: number): void {
    const n = this.nodes[node];
    const e = n.edges.length ? this.nodes[this.pick(n.edges).to] : n;
    this.place(a, n.x, n.z, Math.atan2(e.x - n.x, e.z - n.z));
    a.leader = null;
    a.follower = null;
    this.plan(a);
    const company = this.rnd();
    if (company < 0.3 && !a.child) {
      const kid = company < 0.1 && !a.old;
      const f = this.free((b) => (kid ? b.child : !b.child), n.x, n.z);
      if (f) {
        this.place(f, n.x - Math.sin(a.person.yaw) * 0.6, n.z - Math.cos(a.person.yaw) * 0.6, a.person.yaw);
        f.state = 'follow';
        f.leader = a;
        a.follower = f;
        f.pace = a.pace = Math.min(a.pace, 1.15);
        if (a.goal?.kind === 'sit') this.plan(a);
      }
    }
  }

  /** Two or three people standing together, chatting. */
  private spawnTalk(spot: number): boolean {
    const q = this.places[spot];
    const size = this.rnd() < 0.4 ? 3 : 2;
    const members: Agent[] = [];
    for (let i = 0; i < size; i++) {
      const b = this.free((x) => !x.child && !members.includes(x), q.x, q.z);
      if (b) { members.push(b); b.alive = true; }
    }
    for (const m of members) m.alive = false;
    if (members.length < 2) return false;
    this.taken[spot] = 1;
    const t: Talk = { members, speaker: 0, next: 0, until: 35 + this.rnd() * 60, spot };
    const turn = this.rnd() * Math.PI * 2;
    const r = members.length === 2 ? 0.55 : 0.68;
    members.forEach((m, i) => {
      const ang = turn + (i * Math.PI * 2) / members.length;
      this.place(m, q.x + Math.sin(ang) * r, q.z + Math.cos(ang) * r, ang + Math.PI);
      m.state = 'talk';
      m.talk = t;
      m.path = [];
      m.leader = m.follower = null;
    });
    this.talks.push(t);
    return true;
  }

  /** Fill the place round the player. At the start of a stretch the opening shot hides any arrival. */
  private populate(everywhere: boolean): void {
    if (everywhere && this.spec.scatter) this.scatterFirst(this.spec.scatter);
    const me = this.me;
    const around = this.nodes.map((_, i) => i).filter((i) => !me.here || Math.hypot(this.nodes[i].x - me.x, this.nodes[i].z - me.z) < SPAWN.far);
    if (!around.length) return;
    const talks = this.beat ? this.spec.talks?.[this.beat] ?? 2 : 0;
    let tries = 0;
    while (this.living() < this.target() && tries++ < 60) {
      const id = this.pick(around);
      const n = this.nodes[id];
      const d = me.here ? Math.hypot(n.x - me.x, n.z - me.z) : SPAWN.far;
      if (everywhere ? d < 7 || d > SPAWN.far : d > SPAWN.far || !this.maySwap(d, this.inView(n.x, this.spec.ground(n.x, n.z), n.z))) continue;
      if (this.talks.length < talks && this.rnd() < 0.3 && this.target() - this.living() >= 3) {
        const spots: number[] = [];
        this.places.forEach((q, i) => {
          if (q.kind !== 'talk' || this.taken[i] || this.spoken(q)) return;
          const e = me.here ? Math.hypot(q.x - me.x, q.z - me.z) : SPAWN.far;
          if (everywhere ? e > 7 && e <= SPAWN.far : e <= SPAWN.far && this.maySwap(e, this.inView(q.x, 0, q.z))) spots.push(i);
        });
        if (spots.length && this.spawnTalk(this.pick(spots))) continue;
      }
      const a = this.free((b) => !b.child, n.x, n.z);
      if (!a) break;
      this.spawnAt(a, id);
      // Spread the first lot along their routes, so nobody starts on a corner together.
      if (everywhere && a.state === 'walk' && a.path.length > 2) {
        a.leg = Math.floor(this.rnd() * (a.path.length - 1));
        const m = this.nodes[a.path[a.leg]];
        this.place(a, m.x, m.z, a.person.yaw);
        if (a.follower) this.place(a.follower, m.x - 0.6, m.z - 0.4, a.person.yaw);
      }
    }
  }

  /** The spot someone belongs to while still about it; leaving it, they belong to nobody. */
  private homeOf(a: Agent): { x: number; z: number; r: number } | null {
    if (a.home < 0) return null;
    const spot = this.spec.scatter?.spots[a.home];
    if (!spot) { a.home = -1; return null; }
    if (Math.hypot(a.mover.x - spot.x, a.mover.z - spot.z) > spot.r + 15) { a.home = -1; return null; }
    return spot;
  }

  /** The first people of a stretch at the scatter spots: by weight, on paths inside each, wherever the player is. */
  private scatterFirst(o: CrowdScatter): void {
    const spots = o.spots;
    if (!spots.length) return;
    const want = Math.round(this.target() * clamp(o.share ?? 0.5, 0, 1));
    const weights = spots.map((q) => Math.max(0, q.weight ?? 1));
    const sum = weights.reduce((x, y) => x + y, 0);
    if (sum <= 0) return;
    const inside = spots.map((q) => this.nodes.map((_, i) => i).filter((i) => Math.hypot(this.nodes[i].x - q.x, this.nodes[i].z - q.z) <= q.r));
    for (let k = 0, tries = 0; k < want && tries < want * 3; tries++) {
      let roll = this.rnd() * sum;
      let s = 0;
      while (s < spots.length - 1 && (roll -= weights[s]) > 0) s++;
      const q = spots[s];
      const nodes = inside[s].filter((i) => !this.me.here || Math.hypot(this.nodes[i].x - this.me.x, this.nodes[i].z - this.me.z) > 7);
      const node = nodes.length ? this.pick(nodes) : inside[s].length ? -1 : this.nearest(q.x, q.z);
      if (node < 0) continue;
      const a = this.free((b) => !b.child, this.nodes[node].x, this.nodes[node].z);
      if (!a) break;
      a.home = s;
      this.spawnAt(a, node);
      if (a.follower) a.follower.home = s;
      k += a.follower ? 2 : 1;
    }
  }

  /** Twice a second: the far and unseen leave, and others arrive nearer. */
  private swap(): void {
    const me = this.me;
    for (const a of this.agents) {
      if (!a.alive || a.leader || this.homeOf(a)) continue;
      const d = Math.hypot(a.mover.x - me.x, a.mover.z - me.z);
      const seen = this.inView(a.mover.x, a.person.position.y, a.mover.z) || (a.follower !== null && this.inView(a.follower.mover.x, 0, a.follower.mover.z));
      if (d > SPAWN.gone && this.maySwap(d, seen)) {
        if (a.talk) this.endTalk(a.talk, true); else this.kill(a);
      }
    }
    while (this.living() > this.target()) {
      let worst: Agent | null = null;
      let far: number = SPAWN.near;
      for (const a of this.agents) {
        if (!a.alive || a.leader || a.talk || this.homeOf(a)) continue;
        const d = Math.hypot(a.mover.x - me.x, a.mover.z - me.z);
        if (d > far && this.maySwap(d, this.inView(a.mover.x, a.person.position.y, a.mover.z))) { far = d; worst = a; }
      }
      if (!worst) break;
      this.kill(worst);
    }
    this.populate(false);
  }

  private endTalk(t: Talk, gone: boolean): void {
    for (const m of [...t.members]) {
      m.talk = null;
      if (gone) this.kill(m); else { this.play(m, null); this.plan(m); }
    }
    this.taken[t.spot] = 0;
    const i = this.talks.indexOf(t);
    if (i >= 0) this.talks.splice(i, 1);
  }

  /** Next way-point for a walker: the node, held a little to the right of the way. */
  private waypoint(a: Agent, out: { x: number; z: number }): void {
    const n = this.nodes[a.path[a.leg]];
    const prev = a.leg > 0 ? this.nodes[a.path[a.leg - 1]] : null;
    const next = a.leg + 1 < a.path.length ? this.nodes[a.path[a.leg + 1]] : null;
    out.x = n.x; out.z = n.z;
    const from = prev ?? a.person.position;
    const dx = n.x - from.x;
    const dz = n.z - from.z;
    const l = Math.hypot(dx, dz);
    if (l < 0.01) return;
    let rx = -dz / l;
    let rz = dx / l;
    if (next) {
      const nx = next.x - n.x;
      const nz = next.z - n.z;
      const m = Math.hypot(nx, nz) || 1;
      rx = (rx - nz / m) / 2; rz = (rz + nx / m) / 2;
    }
    // Never held out into the road or into a wall.
    const x = n.x + rx * a.side;
    const z = n.z + rz * a.side;
    if (!this.spec.onRoad(x, z) && (this.spec.free?.(x, z, BODY_R) ?? true)) { out.x = x; out.z = z; }
  }

  /**
   * May a body stand here: free ground, and the road only on a crossing being used, or to get
   * off it again (a companion a step behind as the crossing ends).
   */
  private allowed(a: Agent, x: number, z: number, from: Point): boolean {
    if (this.spec.free && !this.spec.free(x, z, BODY_R * 0.8)) return false;
    if (!this.spec.onRoad(x, z)) return true;
    return this.onCrossing(a) || this.spec.onRoad(from.x, from.z);
  }

  private onCrossing(a: Agent): boolean {
    if (a.state === 'follow' && a.leader) return this.onCrossing(a.leader);
    if (a.state !== 'walk' || a.leg <= 0 || a.leg >= a.path.length) return false;
    return !!this.edge(a.path[a.leg - 1], a.path[a.leg])?.cross;
  }

  /** Turn, then travel where the body faces, as people do. */
  private travel(a: Agent, tx: number, tz: number, speed: number, dt: number, near: boolean): void {
    const p = a.person.position;
    let dx = tx - p.x;
    let dz = tz - p.z;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d; dz /= d;
    let slow = 1;
    if (near) {
      // Give way: drift right of anyone ahead and ease off when close; the player most of all.
      let sx = 0;
      let sz = 0;
      const avoid = (ox: number, oz: number, ovx: number, ovz: number, weight: number): void => {
        const rx = ox - p.x;
        const rz = oz - p.z;
        const r = Math.hypot(rx, rz);
        if (r > 3 || r < 1e-4) return;
        const ahead = (rx * dx + rz * dz) / r;
        if (ahead < -0.2) return;
        const lateral = rx * -dz + rz * dx;
        const closing = Math.max(0, -((ovx - dx * speed) * rx + (ovz - dz * speed) * rz) / r);
        const k = weight * (1 - r / 3) * (0.6 + closing * 0.4) * Math.max(ahead, 0.2);
        const away = lateral > 0.35 ? -1 : 1;
        sx += -dz * k * away;
        sz += dx * k * away;
        if (r < 1.0 && ahead > 0.5) slow = Math.min(slow, clamp((r - 0.45) / 0.55, 0.15, 1));
      };
      // Plan to pass the player and story people with CLEARANCE to spare.
      const clear = (ox: number, oz: number, ovx: number, ovz: number): void => {
        const rx = ox - p.x;
        const rz = oz - p.z;
        if (rx * rx + rz * rz > 25) return;
        const ux = dx * speed - ovx;
        const uz = dz * speed - ovz;
        const u2 = ux * ux + uz * uz;
        const t = u2 > 1e-4 ? clamp((rx * ux + rz * uz) / u2, 0, 3) : 0;
        let cx = rx - ux * t;
        let cz = rz - uz * t;
        let miss = Math.hypot(cx, cz);
        const want = CLEARANCE + 0.3;
        if (miss >= want) return;
        if (miss < 0.05) { cx = dz; cz = -dx; miss = 1; } else { cx /= miss; cz /= miss; }
        const k = ((want - miss) * 2.2) / (t + 0.35);
        sx -= cx * k;
        sz -= cz * k;
        if (Math.hypot(rx, rz) < CLEARANCE + 0.25 && rx * dx + rz * dz > 0) slow = Math.min(slow, 0.35);
      };
      for (const o of this.agents) if (o !== a && o.alive && o !== a.follower && o !== a.leader) avoid(o.mover.x, o.mover.z, o.mover.vx, o.mover.vz, 1);
      if (this.me.here) { avoid(this.me.x, this.me.z, this.me.vx, this.me.vz, 1.6); clear(this.me.x, this.me.z, this.me.vx, this.me.vz); }
      for (const m of this.actors) { avoid(m.x, m.z, m.vx, m.vz, 1.6); clear(m.x, m.z, m.vx, m.vz); }
      for (const k of this.statics.values()) {
        const rx = k.x - p.x;
        const rz = k.z - p.z;
        const r = Math.hypot(rx, rz);
        if (r > k.r + 3 || r < 1e-4) continue;
        const ahead = (rx * dx + rz * dz) / r;
        if (ahead < 0) continue;
        const lateral = rx * -dz + rz * dx;
        const miss = k.r + 0.45 - Math.abs(lateral);
        if (miss <= 0) continue;
        const away = lateral > 0 ? -1 : 1;
        const w = (miss * 2.2 * ahead) / Math.max(r - k.r, 0.3);
        sx += -dz * w * away;
        sz += dx * w * away;
      }
      dx += sx * 0.9;
      dz += sz * 0.9;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
    }
    const want = Math.atan2(dx, dz);
    const off = angleTo(a.person.yaw, want);
    a.person.yaw += clamp(off, -4.5 * dt, 4.5 * dt);
    const goal = speed * slow * clamp(1.2 - Math.abs(off) / 1.6, 0.15, 1);
    a.person.speed += clamp(goal - a.person.speed, -3.5 * dt, 2.2 * dt);
    if (a.person.speed < 0.01) { a.person.speed = 0; return; }
    const x0 = p.x;
    const z0 = p.z;
    p.x += Math.sin(a.person.yaw) * a.person.speed * dt;
    p.z += Math.cos(a.person.yaw) * a.person.speed * dt;
    this.separate(a, p, near);
    const from = { x: x0, z: z0 };
    if (!this.allowed(a, p.x, p.z, from)) {
      // Not into the road off a crossing, not into a wall: try sliding along it, else stop.
      if (this.allowed(a, p.x, z0, from)) p.z = z0;
      else if (this.allowed(a, x0, p.z, from)) p.x = x0;
      else { p.x = x0; p.z = z0; }
    }
    // Feet go at the speed the body really moved, so nobody walks on the spot against a wall.
    if (dt > 0) {
      const moved = Math.hypot(p.x - x0, p.z - z0) / dt;
      if (moved < a.person.speed * 0.8) a.person.speed = Math.max(moved, a.person.speed * 0.5);
    }
  }

  /** Bodies never overlap, and keep CLEARANCE from the player and story people. */
  private separate(a: Agent, p: Vector3, near: boolean): void {
    for (const o of this.agents) {
      if (o === a || !o.alive) continue;
      const ox = p.x - o.mover.x;
      const oz = p.z - o.mover.z;
      const r = Math.hypot(ox, oz);
      if (r < 0.46 && r > 1e-4) { p.x = o.mover.x + (ox / r) * 0.46; p.z = o.mover.z + (oz / r) * 0.46; }
    }
    const keep = (ox: number, oz: number, room: number): void => {
      const qx = p.x - ox;
      const qz = p.z - oz;
      const r = Math.hypot(qx, qz);
      if (r < room && r > 1e-4) { p.x = ox + (qx / r) * room; p.z = oz + (qz / r) * room; }
    };
    if (this.me.here) keep(this.me.x, this.me.z, CLEARANCE);
    for (const m of this.actors) keep(m.x, m.z, CLEARANCE);
    for (const k of this.statics.values()) keep(k.x, k.z, k.r + 0.25);
    if (near) this.spec.resolve?.(p, BODY_R);
  }

  private halt(a: Agent, dt: number): void { a.person.speed = Math.max(0, a.person.speed - 3.5 * dt); }

  private faceTo(a: Agent, yaw: number, dt: number): void {
    this.halt(a, dt);
    a.person.yaw += clamp(angleTo(a.person.yaw, yaw), -2.5 * dt, 2.5 * dt);
  }

  /** Arrived at the goal: begin the thing itself. */
  private arrive(a: Agent): void {
    const g = a.goal;
    if (!g) { this.plan(a); return; }
    a.state = 'stay';
    const s = a.person.style;
    const seats = this.spec.seats;
    if (g.kind === 'sit' && g.seat && seats) {
      if (!seats.take(g.seat, this.who(a))) { this.plan(a); return; }
      a.seat = g.seat;
      a.state = 'sit';
      a.timer = 25 + this.rnd() * 50;
      a.person.seat = seats.pose(g.seat, this.spec.ground, this.pick(SIT[s]));
      return;
    }
    a.timer = g.kind === 'window' ? 5 + this.rnd() * 9 : g.kind === 'stall' ? 8 + this.rnd() * 14 : g.kind === 'view' ? 12 + this.rnd() * 25 : g.kind === 'phone' ? 14 + this.rnd() * 18 : 4.5;
    const clip = g.kind === 'phone' ? `${s}_cell_phone_talk_01`
      : g.kind === 'view' ? (this.rnd() < 0.5 ? `${s}_idle_waiting_01` : `${s}_idle_neutral_02`)
        : g.kind === 'look' ? `${s}_idle_look_around_01` : `${s}_idle_neutral_01`;
    this.play(a, clip, g.kind !== 'look');
    const ahead = (d: number, h: number): Vector3 => a.look.set(g.x + Math.sin(g.yaw) * d + (this.rnd() - 0.5) * 0.8, this.spec.ground(g.x, g.z) + h, g.z + Math.cos(g.yaw) * d);
    if (g.kind === 'window') a.person.lookTarget = ahead(1.6, 1.3);
    // Eyes down on the goods on the counter in front.
    if (g.kind === 'stall') a.person.lookTarget = ahead(0.95, 0.95);
  }

  /** Where to stand for a goal: in front of a seat, or on the spot. */
  private stand(a: Agent): Point {
    const g = a.goal!;
    const s = g.seat ? this.spec.seats?.get(g.seat) : undefined;
    if (g.kind === 'sit' && s) return { x: s.x + Math.sin(s.yaw) * 0.5, z: s.z + Math.cos(s.yaw) * 0.5 };
    return { x: g.x, z: g.z };
  }

  private sociable(a: Agent): void {
    if (a.state === 'walk' && a.follower && !a.follower.child && this.rnd() < 0.5) {
      for (const m of [a, a.follower]) m.person.play(NOD[m.person.style][1], { loop: false, upperBody: true, fade: 0.5, from: 0 });
      a.seeing = a.follower.mover; a.seeingT = 1.6;
      a.follower.seeing = a.mover; a.follower.seeingT = 2;
      return;
    }
    if (a.state !== 'walk' || a.child) return;
    const p = a.person.position;
    const fx = Math.sin(a.person.yaw);
    const fz = Math.cos(a.person.yaw);
    for (const o of this.agents) {
      if (o === a || !o.alive || o.child || o === a.follower || o === a.leader || o.state !== 'walk') continue;
      const rx = o.mover.x - p.x;
      const rz = o.mover.z - p.z;
      const r = Math.hypot(rx, rz);
      // Coming toward each other a few steps apart: one waves, the other nods back.
      if (r < 3 || r > 8 || (rx * fx + rz * fz) / r < 0.7 || o.mover.vx * fx + o.mover.vz * fz > -0.3) continue;
      a.person.wave();
      a.seeing = o.mover; a.seeingT = 2.5;
      o.seeing = a.mover; o.seeingT = 2.5;
      o.social = 0.6;
      o.nod = true;
      return;
    }
  }

  /** Everyday small things: a glance at the player, a nod, a step back after a bump, a step aside for a car. */
  private react(a: Agent, dt: number, d: number, now: number): void {
    a.glanceIn -= dt;
    // The place's own horn if it gave one, otherwise the road's (the player's car and bicycle sound there).
    const h = this.spec.honk ? this.spec.honk() : road.honk;
    if (h && h.at > a.heardHonk && now - h.at < 1.5 && now - h.at > 0.15 + (a.seed % 5) * 0.06) {
      a.heardHonk = h.at;
      if ((a.mover.x - h.x) ** 2 + (a.mover.z - h.z) ** 2 < 28 * 28) {
        this.horn.x = h.x;
        this.horn.z = h.z;
        a.seeing = this.horn;
        a.seeingT = 1.3 + this.rnd() * 0.8;
        a.nod = false;
        a.glance = 0;
      }
    }
    if (a.seeingT > 0 && a.seeing) {
      a.seeingT -= dt;
      a.person.lookTarget = a.look.set(a.seeing.x, a.person.position.y + UP_Y, a.seeing.z);
      if (a.nod && a.seeingT < 1.9) { a.nod = false; a.person.nod(); }
      if (a.seeingT <= 0) { a.seeing = null; a.person.lookTarget = null; }
    } else if ((a.social -= dt) <= 0) {
      a.social = 14 + this.rnd() * 26;
      this.sociable(a);
    }
    const p = a.person.position;
    const me = this.me;
    if (me.here) {
      const ox = me.x - p.x;
      const oz = me.z - p.z;
      if (a.glance <= 0 && a.glanceIn <= 0 && d < 3 && d > 0.4) {
        const facing = (Math.sin(a.person.yaw) * ox + Math.cos(a.person.yaw) * oz) / d;
        if (facing > -0.1) { a.glance = 1.2 + this.rnd() * 1.2; a.glanceIn = 8 + this.rnd() * 10; a.nod = this.rnd() < 0.35; }
      }
      // A gentle bump: half a step back and a look.
      if (d < 0.62 && me.speed > 0.3 && a.state !== 'sit' && !a.push && (me.vx * -ox + me.vz * -oz) / d > 0.2) {
        a.push = { x: -ox / d, z: -oz / d, t: 0.5 };
        a.glance = 2.2;
        a.nod = false;
      }
    }
    // Something big and quick coming: hurry out of its way.
    if (!a.push && a.state !== 'sit' && d < 30) {
      const check = (m: Mover, size: number): void => {
        const rx = p.x - m.x;
        const rz = p.z - m.z;
        const s2 = m.vx * m.vx + m.vz * m.vz;
        if (s2 < 2 || rx * rx + rz * rz > 100) return;
        const t = (rx * m.vx + rz * m.vz) / s2;
        if (t < 0 || t > 2.2) return;
        const mx = rx - m.vx * t;
        const mz = rz - m.vz * t;
        const miss = Math.hypot(mx, mz);
        if (miss > size) return;
        const sx = miss > 0.05 ? mx / miss : -m.vz / Math.sqrt(s2);
        const sz = miss > 0.05 ? mz / miss : m.vx / Math.sqrt(s2);
        a.push = { x: sx * 2.2, z: sz * 2.2, t: 0.8 };
      };
      for (const m of this.cars()) check(m, 2.4);
      if (me.speed > 3) check(me, 2.4);
    }
    if (a.glance > 0) {
      a.glance -= dt;
      const k = a.nod ? Math.max(0, Math.sin(clamp((2 - a.glance) / 0.6, 0, 1) * Math.PI)) * 0.25 : 0;
      a.person.lookTarget = a.look.set(me.x, me.y + UP_Y - k, me.z);
      a.person.lookStrength = 0.85;
      if (a.glance <= 0) { a.person.lookTarget = null; a.person.lookStrength = 1; }
    }
    if (a.push) {
      const k = Math.min(dt, a.push.t);
      a.push.t -= dt;
      const x0 = p.x;
      const z0 = p.z;
      p.x += a.push.x * k * 0.6;
      p.z += a.push.z * k * 0.6;
      a.person.speed = Math.max(a.person.speed, 0.4);
      this.spec.resolve?.(p, BODY_R);
      if (!this.allowed(a, p.x, p.z, { x: x0, z: z0 })) { p.x = x0; p.z = z0; }
      if (a.push.t <= 0) a.push = null;
    }
  }

  private talkUpdate(t: Talk, dt: number, now: number): void {
    t.until -= dt;
    if (t.next <= now) {
      // The turn passes to someone else; the rest listen, now and then nodding or laughing.
      t.speaker = (t.speaker + 1 + Math.floor(this.rnd() * (t.members.length - 1))) % t.members.length;
      t.next = now + 4 + this.rnd() * 6;
      t.members.forEach((m, i) => {
        const s = m.person.style;
        const nodding = this.rnd() < 0.25;
        this.play(m, i === t.speaker ? this.pick(TALK[s]) : nodding ? this.pick(NOD[s]) : this.pick(LISTEN[s]), i === t.speaker || !nodding);
      });
    }
    t.members.forEach((m, i) => {
      const speaker = t.members[t.speaker] ?? t.members[0];
      const other = i === t.speaker ? t.members[(i + 1) % t.members.length] : speaker;
      if (!other) return;
      if (m.glance <= 0) {
        m.person.lookTarget = m.look.set(other.mover.x, other.person.position.y + (other.child ? 1.1 : UP_Y), other.mover.z);
        m.person.lookStrength = 0.9;
      }
      let cx = 0;
      let cz = 0;
      for (const o of t.members) { cx += o.mover.x; cz += o.mover.z; }
      cx /= t.members.length; cz /= t.members.length;
      // Bodies stay turned to the circle; only the shoulders lean toward whoever speaks.
      const centre = m.person.yaw + angleTo(m.person.yaw, Math.atan2(cx - m.mover.x, cz - m.mover.z));
      this.faceTo(m, centre + angleTo(centre, Math.atan2(other.mover.x - m.mover.x, other.mover.z - m.mover.z)) * 0.3, dt);
    });
    if (t.until <= 0 || t.members.length < 2) this.endTalk(t, false);
  }

  private think(a: Agent, dt: number, now: number, near: boolean): void {
    const p = a.person.position;
    const seats = this.spec.seats;
    switch (a.state) {
      case 'walk': {
        const seat = a.goal?.seat;
        // The seat was kept for somebody, or the player is about to sit there: choose again.
        if (seat && seats && (!seats.isFree(seat) || (this.me.here && Math.hypot((seats.get(seat)?.x ?? 0) - this.me.x, (seats.get(seat)?.z ?? 0) - this.me.z) < 1.0))) { this.plan(a); return; }
        if (a.leg >= a.path.length) {
          if (!a.goal) { this.plan(a); return; }
          const s = this.stand(a);
          const d = Math.hypot(s.x - p.x, s.z - p.z);
          if (d < 0.18 || (d < 0.6 && a.person.speed < 0.05)) {
            const yaw = a.goal.kind === 'sit' ? a.goal.yaw + Math.PI : a.goal.yaw;
            this.faceTo(a, yaw, dt);
            if (Math.abs(angleTo(a.person.yaw, yaw)) < 0.12 || a.goal.kind === 'look' || a.goal.kind === 'phone') this.arrive(a);
          } else this.travel(a, s.x, s.z, Math.min(a.pace, Math.sqrt(2 * 1.4 * d) + 0.1), dt, near);
          return;
        }
        this.waypoint(a, this.wp);
        const d = Math.hypot(this.wp.x - p.x, this.wp.z - p.z);
        const edge = a.leg + 1 < a.path.length ? this.edge(a.path[a.leg], a.path[a.leg + 1]) : undefined;
        if (d < (edge?.cross ? 0.35 : 1.1)) {
          if (edge?.cross && (!this.mayCross(edge, now) || this.carComing(edge.cross.x, edge.cross.z))) { a.state = 'wait'; return; }
          a.leg++;
          return;
        }
        const crossing = a.leg > 0 && this.edge(a.path[a.leg - 1], a.path[a.leg])?.cross;
        this.travel(a, this.wp.x, this.wp.z, crossing ? Math.max(a.pace, 1.35) : a.pace, dt, near);
        return;
      }
      case 'wait': {
        // At the kerb, facing across, until the way is clear and there is time to get over.
        const n = this.nodes[a.path[a.leg + 1]];
        this.faceTo(a, Math.atan2(n.x - p.x, n.z - p.z), dt);
        const edge = this.edge(a.path[a.leg], a.path[a.leg + 1])!;
        if (this.mayCross(edge, now) && this.mayCross(edge, now + 3) && !this.carComing(edge.cross!.x, edge.cross!.z)) { a.state = 'walk'; a.leg++; }
        return;
      }
      case 'stay': {
        this.halt(a, dt);
        a.timer -= dt;
        if (a.timer <= 0) this.plan(a);
        return;
      }
      case 'sit': {
        a.timer -= dt;
        // Somebody needs this seat: get up and go, unhurried.
        if (a.seat && seats?.mustLeave(a.seat, this.who(a))) a.timer = Math.min(a.timer, 0);
        if (a.timer <= 0 && a.goal) {
          const s = this.stand(a);
          a.person.place(s.x, s.z, a.goal.yaw);
          a.person.seat = null;
          if (a.seat) { seats?.leave(a.seat, this.who(a)); a.seat = null; }
          a.state = 'stay';
          a.timer = 1.3;
        }
        return;
      }
      case 'follow': {
        const l = a.leader;
        if (!l || !l.alive) { a.leader = null; this.plan(a); return; }
        const fx = Math.sin(l.person.yaw);
        const fz = Math.cos(l.person.yaw);
        // At the leader's side, half a step behind; a child keeps closer.
        const gap = a.child ? 0.55 : 0.7;
        const tx = l.mover.x + fz * gap - fx * 0.25;
        const tz = l.mover.z - fx * gap - fz * 0.25;
        const d = Math.hypot(tx - p.x, tz - p.z);
        if (d > 0.25) this.travel(a, tx, tz, clamp(l.person.speed + d * 0.8, 0, 1.9), dt, near);
        else this.faceTo(a, l.person.yaw, dt);
        if (l.state !== 'walk' && a.glance <= 0) {
          a.person.lookTarget = a.look.set(l.mover.x, l.person.position.y + UP_Y, l.mover.z);
          this.play(a, a.child ? `${a.person.style}_idle_look_around_01` : `${a.person.style}_idle_neutral_02`);
        } else if (l.state === 'walk' && a.playing) { this.play(a, null); if (a.glance <= 0) a.person.lookTarget = null; }
        return;
      }
      default:
    }
  }
}
