/*
 * EXTRAS: many more people for little, beside the crowd.
 *
 *   const extras = await Extras.load({ cast: c.cast, kit: c.kit, stage: c.stage, own: b.own, world: b.world, ground: PLAN.ground, wardrobe }, 'stockholm', [
 *     { kind: 'cold',   at: { x: 4, z: -12 }, n: 9, r: 3 },                                  // a knot of people treading on the spot
 *     { kind: 'browse', at: { x: 10, z: -8 }, yaw: Math.PI / 2, n: 4 },                      // in a row at a stall, facing `yaw`
 *     { kind: 'talk',   at: { x: 0, z: 0 }, n: 7, r: 4 },                                    // rings of two to four, facing each other
 *     { kind: 'sit',    seats: chairs.map((s) => ({ x: s.x, z: s.z, yaw: s.yaw, height: 0.45 })), n: 24, beats: ['siwa-night'] },
 *     { kind: 'stroll', path: [{ x: -20, z: 3 }, { x: 0, z: 4 }, { x: 22, z: 2 }], n: 6 },   // there and back, a pause at some points
 *     { kind: 'beach',  at: { x: 30, z: 40 }, yaw: Math.PI, n: 8, r: 6 },                    // sitting and lying on the sand, facing `yaw`
 *     { kind: 'play',   at: { x: -6, z: 9 }, n: 3 },                                         // children
 *   ], { seed: PLAN.seed });
 *   b.scene.add(extras.object);            // before the sky's first update, or call lampLitAll(extras.object) yourself
 *   b.own.add(extras);
 *   // begin(beat):  extras.set(beat.id)
 *   // update:       extras.update(dt, now, camera, focus)        (camera: its position, as a place's update gets it)
 *   // reset:        extras.reset()
 *
 * interface ExtraGroup {
 *   kind: 'talk' | 'sit' | 'browse' | 'stroll' | 'beach' | 'cold' | 'play';
 *   at?: Point;              // the middle (every kind but `sit` and `stroll`)
 *   yaw?: number;            // what they face: the stall for `browse`, the sea for `beach`; `cold` and `play` face about if left out
 *   n?: number;              // how many; every seat for `sit` if left out, 1 otherwise
 *   r?: number;              // radius they spread over, metres (a default per kind)
 *   seats?: ExtraSeat[];     // `sit`: { x, z, yaw, height? (0.45: seat top over the ground under it), kind? ('chair' | 'bench' | 'step'), id? }
 *   path?: Point[];          // `stroll`: two points or more; first = last makes a round
 *   beats?: BeatId[];        // only in these stretches; always if left out
 *   looks?: (Look | string)[]; // who: outfits by name (`outfit(name)`) or whole looks; the place's crowd if left out
 *   sip?: number;            // `sit`: how often a hand goes up to drink, against 1 for each other thing (1; 0 for a bench with no tea)
 *   block?: boolean;         // false: no blocker (seats whose chairs block already)
 * }
 * Extras.load(c, place, groups, o?: { seed?, variety? (8 looks at most, each two to five draw calls), looks?: Look[] }): Promise<Extras>
 * extras.object: Group · extras.set(beat | null) · extras.update(dt, now, camera: Vector3, player: Vector3 | null) · extras.reset()
 * extras.people(): { x, z, r }[] (who stands where now) · extras.census() (everyone and what they do) · extras.stats · extras.dispose()
 *
 * What they are. Each look (a body and an outfit from `clothing-outfits.ts`) is dressed once
 * by the wardrobe, welded into one geometry and drawn instanced at three levels of detail,
 * coloured from the cast's own pictures (nothing is copied: pass the place's `wardrobe` and
 * the looks of its crowd, and no picture is added at all). What they do is baked from the real
 * `Person` into a bone texture per body: short loops of standing, talking, listening, laughing,
 * looking at a stall, sitting on a seat of the real height, sipping, sitting on sand, treading
 * on the spot, and one stride of a walk. Each has a phase, a height, a dye and a turn of their own;
 * heads turn to the player within five metres; walkers stop for her and go round; everyone has a
 * blocker in `world`, so nobody walks through them. Near ones cast shadows. Seeded: the same
 * groups, seed, beat and frames give the same people.
 *
 * Not theirs: they do not answer, carry nothing, and are not in `crowd.census()`.
 */
import { Frustum, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Sphere, Vector3, Vector4, type BufferGeometry, type PerspectiveCamera } from 'three';
import { angleTo, clamp, damp, smooth } from '../character/clips';
import type { Cast } from '../places/place';
import type { BeatId } from '../play/beats';
import type { Quality } from '../render/stage';
import type { Blocker, CollisionWorld } from '../world/collision';
import { Wardrobe, type FabricSource } from './clothing';
import { crowd, outfit, type CrowdPlace, type Look } from './clothing-outfits';
import type { Disposables } from './dispose';
import { bake, rigOf, seatBaked, seatKey, simplify, walkSpeed, weld, type Bank, type Loop } from './extras-bake';
import { extraMaterials } from './extras-shade';
import type { SeatKind as PoseKind } from './seat-pose';
import type { Point } from './types';

export type ExtraKind = 'talk' | 'sit' | 'browse' | 'stroll' | 'beach' | 'cold' | 'play';

/** A seat an extra sits on. `height` is the seat top over the ground under it (0.45); `y` the seat top in world metres, if known. */
export interface ExtraSeat { x: number; z: number; yaw: number; height?: number; y?: number; kind?: 'chair' | 'bench' | 'step' | 'wall' | 'crate'; id?: string }

export interface ExtraGroup {
  kind: ExtraKind;
  at?: Point;
  yaw?: number;
  n?: number;
  r?: number;
  seats?: readonly ExtraSeat[];
  path?: readonly Point[];
  beats?: readonly BeatId[];
  looks?: readonly (Look | string)[];
  sip?: number;
  block?: boolean;
}

export interface ExtrasContext {
  cast: Cast;
  kit: FabricSource | null;
  stage: { camera: PerspectiveCamera; quality: Quality };
  own: Disposables;
  /** Everyone gets a blocker here; walkers are pushed out of what stands in it. Null: no blockers. */
  world: CollisionWorld | null;
  /** The place's ground; flat at 0 if left out. */
  ground?: (x: number, z: number) => number;
  /** The place's own wardrobe: its painted bodies are then shared with the crowd's. */
  wardrobe?: Wardrobe;
}

export interface ExtrasOptions {
  seed?: number;
  /** How many looks the place's extras are drawn from, at most; each costs two to five draw calls. */
  variety?: number;
  /** The looks to draw from, instead of `crowd(place, seed, variety)`: the crowd's own, so that no picture is added. */
  looks?: readonly Look[];
}

/** Where levels of detail change and where shadows end, metres from the camera, by quality. */
export const EXTRA_RANGE: Readonly<Record<Quality, { near: number; mid: number; shadow: number }>> = {
  high: { near: 11, mid: 27, shadow: 27 }, medium: { near: 8, mid: 20, shadow: 20 }, low: { near: 5, mid: 14, shadow: 5 },
};
/** Cube sides the two simpler levels are welded with, metres. */
export const EXTRA_CELLS = [0.022, 0.05] as const;
const BODY_R = 0.22;
const HEAD_REACH = 5;
const FADE = 0.5;

/** Park and Miller, as the crowd's. */
const minstd = (s: number): number => (s * 16807) % 2147483647;

// ---------------------------------------------------------------- where everyone is

export type GroundPose = 'cross' | 'legs-out' | 'lie-back';
/** One extra as planned: where, facing what, doing what. */
export interface Slot {
  group: number;
  kind: ExtraKind;
  x: number;
  z: number;
  yaw: number;
  seed: number;
  /** `sit`: the seat's kind, its top over the ground, and in the world if known. */
  seat?: { kind: PoseKind; height: number; y?: number };
  /** `beach`: how they sit. */
  pose?: GroundPose;
  /** `talk`: which ring of the group they stand in. */
  ring?: number;
  /** `stroll`: how far along the path they start, 0..1, and which way they go. */
  along?: number;
  dir?: 1 | -1;
}

const POSE_KIND: Readonly<Record<NonNullable<ExtraSeat['kind']>, PoseKind>> = { chair: 'chair', bench: 'bench', step: 'step', wall: 'step', crate: 'step' };
const SPREAD: Readonly<Record<ExtraKind, number>> = { talk: 0, sit: 0, browse: 0, stroll: 0, beach: 4, cold: 2.2, play: 2.5 };
const APART: Readonly<Record<ExtraKind, number>> = { talk: 1.9, sit: 0, browse: 0.72, stroll: 0, beach: 1.5, cold: 0.78, play: 1 };

/**
 * Stand everyone of every group: pure, seeded, and the same for the same groups and seed.
 * Nobody of one group stands nearer another of it than the kind's room (`APART`).
 */
export function layout(groups: readonly ExtraGroup[], seed = 1): Slot[] {
  const out: Slot[] = [];
  groups.forEach((g, gi) => {
    let s = minstd((seed * 7919 + gi * 104729 + 17) % 2147483647 || 1);
    const rand = (): number => { s = minstd(s); return s / 2147483647; };
    const push = (x: number, z: number, yaw: number, more: Partial<Slot> = {}): void => { out.push({ group: gi, kind: g.kind, x, z, yaw, seed: Math.floor(rand() * 2147483646) + 1, ...more }); };
    const at = g.at ?? g.seats?.[0] ?? g.path?.[0] ?? { x: 0, z: 0 };
    const n = Math.max(0, Math.floor(g.n ?? (g.kind === 'sit' ? g.seats?.length ?? 0 : 1)));
    /** `count` points within `r` of the middle, `apart` from each other where there is room. */
    const scatter = (count: number, r: number, apart: number): Point[] => {
      const pts: Point[] = [];
      for (let i = 0; i < count; i++) {
        let best: Point = at;
        let room = -1;
        for (let k = 0; k < 24; k++) {
          const a = rand() * Math.PI * 2;
          const d = Math.sqrt(rand()) * r;
          const p = { x: at.x + Math.sin(a) * d, z: at.z + Math.cos(a) * d };
          const nearest = Math.min(...pts.map((q) => Math.hypot(q.x - p.x, q.z - p.z)), 99);
          if (nearest > room) { room = nearest; best = p; }
          if (nearest >= apart) break;
        }
        pts.push(best);
      }
      return pts;
    };
    if (g.kind === 'sit') {
      const seats = [...(g.seats ?? [])];
      // Fewer sitters than seats: which seats stay empty is drawn, not the first ones.
      const order = seats.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      for (const i of order.slice(0, Math.min(n, seats.length)).sort((a, b) => a - b)) {
        const q = seats[i];
        push(q.x, q.z, q.yaw, { seat: { kind: POSE_KIND[q.kind ?? 'chair'], height: q.height ?? 0.45, y: q.y } });
      }
    } else if (g.kind === 'talk') {
      // Rings of two to four; never one left over alone unless one was asked for.
      const sizes: number[] = [];
      for (let left = n; left > 0;) {
        let size = left <= 4 ? left : 2 + Math.floor(rand() * 2);
        if (left - size === 1) size++;
        sizes.push(size);
        left -= size;
      }
      const centres = scatter(sizes.length, g.r ?? 0.9 * Math.sqrt(sizes.length - 1) * APART.talk, APART.talk);
      sizes.forEach((size, ring) => {
        const c = ring === 0 && sizes.length === 1 ? at : centres[ring];
        const radius = size === 1 ? 0 : size === 2 ? 0.42 : size === 3 ? 0.56 : 0.68;
        const turn = rand() * Math.PI * 2;
        for (let i = 0; i < size; i++) {
          const a = turn + (i / size) * Math.PI * 2 + (rand() - 0.5) * 0.3;
          const d = radius * (0.92 + rand() * 0.2);
          push(c.x + Math.sin(a) * d, c.z + Math.cos(a) * d, size === 1 ? g.yaw ?? a : a + Math.PI + (rand() - 0.5) * 0.25, { ring });
        }
      });
    } else if (g.kind === 'browse') {
      // A row along the stall's front, a second one behind it when the first is full.
      const yaw = g.yaw ?? 0;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const perRow = Math.min(n, Math.max(1, Math.floor((g.r ?? 2.2) * 2 / APART.browse) + 1));
      for (let i = 0; i < n; i++) {
        const row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, n - row * perRow);
        const side = ((i % perRow) - (inRow - 1) / 2) * APART.browse + (rand() - 0.5) * 0.16 + (row % 2) * 0.3;
        const back = row * 0.85 + (rand() - 0.5) * 0.2;
        push(at.x - fz * side - fx * back, at.z + fx * side - fz * back, yaw + (rand() - 0.5) * 0.5);
      }
    } else if (g.kind === 'stroll') {
      for (let i = 0; i < n; i++) push(at.x, at.z, 0, { along: (i + rand() * 0.8) / Math.max(n, 1), dir: rand() < 0.5 ? 1 : -1 });
    } else {
      const pts = scatter(n, g.r ?? Math.max(SPREAD[g.kind], APART[g.kind] * 0.6 * Math.sqrt(n)), APART[g.kind]);
      for (const p of pts) {
        const toMiddle = Math.atan2(at.x - p.x, at.z - p.z);
        const yaw = g.yaw !== undefined ? g.yaw + (rand() - 0.5) * (g.kind === 'beach' ? 0.9 : 1.2) : g.kind === 'play' ? toMiddle + (rand() - 0.5) * 0.5 : rand() * Math.PI * 2;
        const k = rand();
        push(p.x, p.z, yaw, g.kind === 'beach' ? { pose: k < 0.42 ? 'cross' : k < 0.78 ? 'legs-out' : 'lie-back' } : {});
      }
    }
  });
  return out;
}

/** What each kind does, by weight: loop names of `extras-bake.ts`. */
export const EXTRA_DOES: Readonly<Record<ExtraKind, readonly (readonly [string, number])[]>> = {
  talk: [['stand.listen', 3], ['stand.nod', 1.5], ['stand.idle', 1], ['stand.look', 0.6]],
  browse: [['stand.look', 2.5], ['stand.peer', 3], ['stand.look2', 2], ['stand.wait', 1.5], ['stand.bag', 1], ['stand.idle', 1]],
  cold: [['stand.stamp', 3], ['stand.stamp2', 2], ['stand.shake', 1.6], ['stand.wait', 2], ['stand.idle', 1]],
  play: [['stand.clap', 2], ['stand.wave', 1.5], ['stand.crouch', 2.5], ['stand.look', 1.5], ['stand.idle', 1]],
  sit: [['idle', 2.5], ['relaxed', 2.5], ['look', 2], ['talk', 2], ['listen', 1.5]],
  beach: [],
  stroll: [['stand.idle', 1], ['stand.look', 1.5], ['stand.look2', 1]],
};
const SPEAKS = ['stand.talk', 'stand.talk2'] as const;

/** The loops a slot may play, with weights. A sitter's are for its seat; a walker's include its stride. */
export function loopsOf(slot: Slot, g: ExtraGroup, look: Pick<Look, 'child' | 'old'>): [string, number][] {
  if (slot.kind === 'sit') {
    const s = slot.seat!;
    const list = EXTRA_DOES.sit.map(([k, w]): [string, number] => [seatKey(s.kind, s.height, k), w]);
    if ((g.sip ?? 1) > 0) list.push([seatKey(s.kind, s.height, 'sip'), (g.sip ?? 1) * 2]);
    return list;
  }
  if (slot.kind === 'beach') return [[`ground.${slot.pose}`, 1]];
  const list = EXTRA_DOES[slot.kind].map(([k, w]): [string, number] => [k, w]);
  if (slot.kind === 'talk') list.push(...SPEAKS.map((k): [string, number] => [k, 0]), ['stand.laugh', 0]);
  if (slot.kind === 'stroll') list.push([`walk.${Math.round(walkSpeed(!!look.old, !!look.child) * 100)}`, 0]);
  return list;
}

/**
 * Who plays each slot: an index into `looks`. Children play, stroll, sit on the beach and look
 * at stalls, and do not sit in the coffee house or stand talking; a group's own `looks` are
 * kept to. Neighbours in the list differ where the looks allow.
 */
export function assign(slots: readonly Slot[], looks: readonly Look[], own: readonly (readonly number[] | null)[], seed = 1): number[] {
  let s = minstd((seed * 48271 + 11) % 2147483647 || 1);
  const used = looks.map(() => 0);
  let last = -1;
  return slots.map((slot) => {
    const mine = own[slot.group];
    const child = slot.kind === 'play';
    const grown = slot.kind === 'sit' || slot.kind === 'talk' || slot.kind === 'cold';
    let pool = (mine ?? looks.map((_, i) => i)).filter((i) => (mine ? true : child ? !!looks[i].child : grown ? !looks[i].child : true));
    if (!pool.length) pool = mine ? [...mine] : looks.map((_, i) => i);
    // Whoever has been out least comes next; chance breaks ties.
    let best = pool[0];
    let score = Infinity;
    for (const i of pool) {
      s = minstd(s);
      const v = used[i] + (i === last ? 1.5 : 0) + (s / 2147483647) * 0.9;
      if (v < score) { score = v; best = i; }
    }
    used[best]++;
    last = best;
    return best;
  });
}

// ---------------------------------------------------------------- the people

interface Playing { loop: Loop; t: number }
interface One {
  slot: Slot;
  group: ExtraGroup;
  arch: number;
  on: boolean;
  x: number; y: number; z: number; yaw: number;
  scale: number;
  tint: [number, number, number, number];
  rng: number;
  does: [Loop, number][];
  a: Playing;
  b: Playing | null;
  mix: number;
  hold: number;
  turn: number;
  blocker: Blocker | null;
  /** Walkers. */
  walk: Loop | null;
  target: number;
  dir: 1 | -1;
  speed: number;
  pause: number;
  side: number;
  stuck: number;
  dodge: number;
}
interface Ring { members: One[]; speaker: number; until: number; laugh: number }
interface Arch { look: Look; bank: Bank; meshes: InstancedMesh[]; attrs: { a: InstancedBufferAttribute; b: InstancedBufferAttribute; tint: InstancedBufferAttribute }[]; counts: number[]; height: number }

export class Extras {
  readonly object = new Group();
  /** Cost and counts of the last update: milliseconds, how many are about, drawn, at each level, and draw calls with shadows. */
  readonly stats = { ms: 0, on: 0, drawn: 0, near: 0, mid: 0, far: 0, calls: 0, looks: 0, rows: 0, triangles: 0, /** Triangles of all looks together at each level. */ levels: [0, 0, 0], loadMs: 0, castMs: 0, weldMs: 0, bakeMs: 0, simplifyMs: 0 };
  private readonly ones: One[] = [];
  private readonly rings: Ring[] = [];
  private readonly archs: Arch[] = [];
  private readonly frustum = new Frustum();
  private readonly viewProj = new Matrix4();
  private readonly sphere = new Sphere(new Vector3(), 2.2);
  private readonly p = { x: 0, z: 0 };
  /** Draw everyone at this level of detail, whatever the distance: for looking at a level in the lab. */
  level: 0 | 1 | 2 | null = null;
  private beat: BeatId | null = null;
  private disposed = false;

  private constructor(private readonly c: ExtrasContext) {
    this.object.name = 'extras';
  }

  static async load(c: ExtrasContext, place: CrowdPlace, groups: readonly ExtraGroup[], o: ExtrasOptions = {}): Promise<Extras> {
    const t0 = performance.now();
    const seed = o.seed ?? 1;
    const self = new Extras(c);
    const slots = layout(groups, seed);
    // The looks: the place's, then whatever a group names for itself.
    const looks: Look[] = [...(o.looks ?? crowd(place, seed, o.variety ?? 8))].slice(0, o.variety ?? 8);
    if (groups.some((g) => g.kind === 'play' && !g.looks) && !looks.some((l) => l.child)) {
      const child = crowd(place, seed + 1, 40).find((l) => l.child);
      if (child) looks.push(child);
    }
    const key = (l: Look): string => JSON.stringify([l.body, l.wear, l.cut, l.colour, l.paint, l.trim]);
    const own = groups.map((g) => (g.looks ? g.looks.map((x) => {
      const l = typeof x === 'string' ? outfit(x) : x;
      let i = looks.findIndex((k) => key(k) === key(l));
      if (i < 0) { i = looks.length; looks.push(l); }
      return i;
    }) : null));
    const who = assign(slots, looks, own, seed);
    const usedLooks = [...new Set(who)].sort((a, b) => a - b);
    const wardrobe = c.wardrobe ?? new Wardrobe(c.kit, c.own);
    // Body by body, in the order of the looks: nothing here depends on which file arrives first.
    const bodies = [...new Set(usedLooks.map((i) => looks[i].body))];
    const archOf = new Map<number, number>();
    for (const body of bodies) {
      let t = performance.now();
      const lap = (k: 'castMs' | 'weldMs' | 'bakeMs' | 'simplifyMs'): void => { const n = performance.now(); self.stats[k] += n - t; t = n; };
      const person = await c.cast.person(body);
      lap('castMs');
      if (self.disposed) return self;
      person.object.updateMatrixWorld(true);
      const rig = rigOf(person);
      const keys = new Set<string>();
      slots.forEach((slot, i) => { if (looks[who[i]].body === body) for (const [k] of loopsOf(slot, groups[slot.group], looks[who[i]])) keys.add(k); });
      const welded = usedLooks.filter((i) => looks[i].body === body).map((i) => {
        const dressed = wardrobe.dressNow(person, looks[i]);
        const w = weld(person, rig, dressed.covered);
        dressed.remove();
        return { i, w };
      });
      lap('weldMs');
      const bank = bake(person, rig, [...keys].sort());
      lap('bakeMs');
      c.own.add(bank.texture);
      self.stats.rows += bank.rows;
      const head = new Vector4(rig.headAt.x, rig.headAt.y, rig.headAt.z, rig.head);
      for (const { i, w } of welded) {
        const capacity = who.filter((x) => x === i).length;
        const lods: BufferGeometry[] = [w.geometry, simplify(w.geometry, EXTRA_CELLS[0], 1 / 12, w.covered), simplify(w.geometry, EXTRA_CELLS[1], 1 / 6, w.covered)];
        const arch: Arch = { look: looks[i], bank, meshes: [], attrs: [], counts: [0, 0, 0], height: rig.headAt.y };
        lods.forEach((geometry, level) => {
          const m = extraMaterials(w.maps, bank.texture, head, level);
          c.own.add(geometry); c.own.add(m.material); c.own.add(m.depth);
          const mesh = new InstancedMesh(geometry, m.material, capacity);
          mesh.name = `extras ${looks[i].body} ${level}`;
          mesh.customDepthMaterial = m.depth;
          mesh.castShadow = level < 2;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          mesh.count = 0;
          mesh.visible = false;
          const attrs = { a: new InstancedBufferAttribute(new Float32Array(capacity * 4), 4), b: new InstancedBufferAttribute(new Float32Array(capacity * 4), 4), tint: new InstancedBufferAttribute(new Float32Array(capacity * 4), 4) };
          geometry.setAttribute('aA', attrs.a);
          geometry.setAttribute('aB', attrs.b);
          geometry.setAttribute('aTint', attrs.tint);
          arch.meshes.push(mesh);
          arch.attrs.push(attrs);
          self.object.add(mesh);
          self.stats.triangles += level === 0 ? geometry.index!.count / 3 : 0;
          self.stats.levels[level] += geometry.index!.count / 3;
        });
        archOf.set(i, self.archs.length);
        self.archs.push(arch);
      }
      lap('simplifyMs');
    }
    self.stats.looks = self.archs.length;
    slots.forEach((slot, i) => {
      const arch = self.archs[archOf.get(who[i])!];
      const g = groups[slot.group];
      const does = loopsOf(slot, g, arch.look).map(([k, w]): [Loop, number] => [arch.bank.loops.get(k)!, w]);
      const walk = does.find(([l]) => l.speed > 0)?.[0] ?? null;
      const one: One = {
        slot, group: g, arch: archOf.get(who[i])!, on: false, x: slot.x, y: 0, z: slot.z, yaw: slot.yaw, scale: 1, tint: [1, 1, 1, 0], rng: slot.seed,
        does: does.filter(([l]) => l.speed === 0), a: { loop: does[0][0], t: 0 }, b: null, mix: 0, hold: 0, turn: 0, blocker: null,
        walk, target: 0, dir: slot.dir ?? 1, speed: 0, pause: 0, side: 0, stuck: 0, dodge: 0,
      };
      if (c.world && g.block !== false) {
        one.blocker = c.world.post(`extra ${i}`, slot.x, slot.z, slot.pose === 'lie-back' ? 0.34 : BODY_R, 1.6, { camera: false });
        one.blocker.enabled = false;
        if (slot.kind === 'stroll') one.blocker.moving = true;
      }
      self.ones.push(one);
    });
    // Rings of talkers take turns.
    const rings = new Map<string, Ring>();
    for (const one of self.ones) if (one.slot.kind === 'talk') {
      const k = `${one.slot.group}|${one.slot.ring}`;
      let ring = rings.get(k);
      if (!ring) { rings.set(k, ring = { members: [], speaker: 0, until: 0, laugh: 0 }); self.rings.push(ring); }
      ring.members.push(one);
    }
    self.stats.loadMs = performance.now() - t0;
    self.set(null);
    return self;
  }

  /** Who stands, sits or walks where right now: for a crowd's `keepClear`, a story's choice of a free spot. */
  people(): { x: number; z: number; r: number }[] {
    return this.ones.filter((o) => o.on).map((o) => ({ x: o.x, z: o.z, r: BODY_R }));
  }

  /** Everyone, out or not, and what they are doing: for checks and for looking. `doing` is a loop's name (`stand.talk`, `walk.120`). */
  census(): { kind: ExtraKind; group: number; body: string; on: boolean; x: number; y: number; z: number; yaw: number; speed: number; turn: number; doing: string }[] {
    return this.ones.map((o) => ({
      kind: o.slot.kind, group: o.slot.group, body: this.archs[o.arch].look.body, on: o.on, x: o.x, y: o.y, z: o.z, yaw: o.yaw, speed: o.speed, turn: o.turn, doing: (o.b ?? o.a).loop.key,
    }));
  }

  /** A stretch begins: the groups of this beat are out, everyone back where the stretch starts. Null: nobody. */
  set(beat: BeatId | null): void {
    this.beat = beat;
    const ground = this.c.ground ?? ((): number => 0);
    for (const one of this.ones) {
      const { slot, group } = one;
      one.on = beat !== null && (!group.beats || group.beats.includes(beat));
      one.rng = slot.seed;
      const r = (): number => this.rand(one);
      one.x = slot.x; one.z = slot.z; one.yaw = slot.yaw;
      one.speed = 0; one.pause = 0; one.stuck = 0; one.dodge = 0; one.turn = 0; one.mix = 0; one.b = null;
      const sitting = slot.kind === 'sit' || slot.kind === 'beach';
      one.scale = sitting ? 0.985 + r() * 0.03 : 0.955 + r() * 0.085;
      // A dye of their own: lighter or darker, and a little off toward warm or cool.
      const light = 0.78 + r() * 0.34;
      const warm = (r() - 0.5) * 0.16;
      // And the cloth's hue turned: most a little, one in three a good way.
      const hue = (r() - 0.5) * (r() < 0.35 ? 1.5 : 0.6);
      one.tint = [light * (1 + warm), light, light * (1 - warm), hue];
      one.side = 0.3 + r() * 0.35;
      if (slot.kind === 'stroll') this.startWalk(one);
      if (slot.seat) {
        // The hips on the real seat: the loop was baked for a height a step away at most.
        const top = slot.seat.y ?? ground(slot.x, slot.z) + slot.seat.height;
        one.y = top - seatBaked(slot.seat.height) * one.scale;
      } else one.y = ground(one.x, one.z);
      one.a = { loop: slot.kind === 'stroll' && one.walk ? one.walk : this.pick(one, null), t: 0 };
      one.a.t = r() * one.a.loop.frames / one.a.loop.fps;
      one.hold = 2 + r() * 9;
      if (one.blocker) { one.blocker.enabled = one.on; one.blocker.x = one.x; one.blocker.z = one.z; }
    }
    for (const ring of this.rings) { ring.speaker = -1; ring.until = 0; ring.laugh = 0; }
  }

  /** Back to the start of the stretch. */
  reset(): void { this.set(this.beat); }

  private rand(one: One): number { one.rng = minstd(one.rng); return one.rng / 2147483647; }

  /** Something else to do, by weight; never what they do now when there is a choice. */
  private pick(one: One, not: Loop | null): Loop {
    let total = 0;
    for (const [l, w] of one.does) if (l !== not) total += w;
    if (total <= 0) return one.does[0]?.[0] ?? one.a.loop;
    let k = this.rand(one) * total;
    for (const [l, w] of one.does) { if (l === not || w <= 0) continue; k -= w; if (k <= 0) return l; }
    return one.does[0][0];
  }

  private play(one: One, loop: Loop, from = 0): void {
    if ((one.b ?? one.a).loop === loop) return;
    // Half way through a change: what was coming in becomes what goes out.
    if (one.b && one.mix > 0.5) one.a = one.b;
    one.b = { loop, t: from };
    one.mix = 0;
  }

  private loopNamed(one: One, key: string): Loop | null {
    return this.archs[one.arch].bank.loops.get(key) ?? null;
  }

  // ---- walkers

  private pathOf(one: One): readonly Point[] { return one.group.path ?? [one.group.at ?? { x: 0, z: 0 }]; }

  private startWalk(one: One): void {
    const path = this.pathOf(one);
    if (path.length < 2) return;
    // Along the path by length.
    const lengths = path.slice(1).map((p, i) => Math.hypot(p.x - path[i].x, p.z - path[i].z));
    let d = (one.slot.along ?? 0) * lengths.reduce((s, l) => s + l, 0);
    let i = 0;
    while (i < lengths.length - 1 && d > lengths[i]) d -= lengths[i++];
    const k = lengths[i] > 0 ? clamp(d / lengths[i], 0, 1) : 0;
    one.dir = one.slot.dir ?? 1;
    one.target = one.dir > 0 ? i + 1 : i;
    const from = path[one.dir > 0 ? i : i + 1];
    const to = path[one.target];
    one.yaw = Math.atan2(to.x - from.x, to.z - from.z);
    // Keeping right of the line.
    one.x = path[i].x + (path[i + 1].x - path[i].x) * k - Math.cos(one.yaw) * one.side;
    one.z = path[i].z + (path[i + 1].z - path[i].z) * k + Math.sin(one.yaw) * one.side;
    one.speed = one.walk?.speed ?? 1;
  }

  private stepWalk(one: One, dt: number, player: Vector3 | null): void {
    const path = this.pathOf(one);
    const walk = one.walk;
    if (path.length < 2 || !walk) return;
    const round = path.length > 2 && Math.hypot(path[0].x - path[path.length - 1].x, path[0].z - path[path.length - 1].z) < 0.5;
    const fx = Math.sin(one.yaw), fz = Math.cos(one.yaw);
    let goal = 0;
    if (one.pause > 0) one.pause -= dt;
    else {
      const to = path[one.target];
      const prev = path[clamp(one.target - one.dir, 0, path.length - 1)];
      const heading = Math.atan2(to.x - prev.x, to.z - prev.z);
      const off = one.side + one.dodge;
      // Aim a little way ahead along the line, the offset to its right: a step aside is taken here, not at the far end.
      const dx = Math.sin(heading), dz = Math.cos(heading);
      const length = Math.hypot(to.x - prev.x, to.z - prev.z);
      const along = (one.x - prev.x) * dx + (one.z - prev.z) * dz;
      const reach = Math.min(along + 2, length);
      const tx = prev.x + dx * reach - dz * off, tz = prev.z + dz * reach + dx * off;
      const err = angleTo(one.yaw, Math.atan2(tx - one.x, tz - one.z));
      one.yaw += clamp(err, -2.6 * dt, 2.6 * dt);
      goal = walk.speed * Math.max(0.3, Math.cos(err));
      if (along > length - 0.45 || length < 0.1) {
        // There: on to the next point, round at an end, and at some points a look about first.
        let next = one.target + one.dir;
        if (next < 0 || next >= path.length) {
          if (round) next = next < 0 ? path.length - 2 : 1;
          else { one.dir = one.dir > 0 ? -1 : 1; next = one.target + one.dir; }
        }
        one.target = next;
        if (this.rand(one) < 0.45) one.pause = 2.5 + this.rand(one) * 6;
      }
      // Round somebody and back to the line once they are behind.
      if (!player || Math.hypot(player.x - one.x, player.z - one.z) > 2.4) one.dodge = damp(one.dodge, 0, 0.6, dt);
    }
    if (player) {
      // Somebody in the way: stop short, and after a while go round.
      const dx = player.x - one.x, dz = player.z - one.z;
      const ahead = dx * fx + dz * fz;
      const across = dx * fz - dz * fx;
      if (ahead > 0 && ahead < 1.35 && Math.abs(across) < 0.6) {
        goal = 0;
        one.stuck += dt;
        if (one.stuck > 1.2) { one.dodge = clamp(one.dodge + (across > 0 ? 1.1 : -1.1), -1.7, 1.7); one.stuck = 0; }
      } else one.stuck = Math.max(0, one.stuck - dt);
    }
    one.speed += clamp(goal - one.speed, -3.2 * dt, 1.8 * dt);
    if (one.speed < 0.02) one.speed = 0;
    one.x += fx * one.speed * dt;
    one.z += fz * one.speed * dt;
    if (this.c.world && one.blocker) {
      // Out of whatever stands there, the others' blockers too; not out of their own.
      one.blocker.enabled = false;
      this.p.x = one.x; this.p.z = one.z;
      if (this.c.world.resolve(this.p, BODY_R)) { one.x = this.p.x; one.z = this.p.z; }
      one.blocker.enabled = true;
      one.blocker.x = one.x; one.blocker.z = one.z;
    }
    one.y = (this.c.ground ?? ((): number => 0))(one.x, one.z);
    const moving = one.speed > 0.14;
    const now = (one.b ?? one.a).loop;
    if (moving && now !== walk) this.play(one, walk, one.a.loop === walk ? one.a.t : 0);
    else if (!moving && now === walk && goal === 0) this.play(one, this.pick(one, null), this.rand(one) * 3);
  }

  // ---- every frame

  update(dt: number, now: number, camera: Vector3, player: Vector3 | null): void {
    void now;
    const t0 = performance.now();
    const cam = this.c.stage.camera;
    this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const range = EXTRA_RANGE[this.c.stage.quality];
    const far = cam.far + 2;
    for (const a of this.archs) a.counts[0] = a.counts[1] = a.counts[2] = 0;

    // Talkers: one speaks, the rest listen; now and then they all laugh.
    for (const ring of this.rings) {
      if (!ring.members[0].on) continue;
      ring.until -= dt;
      if (ring.until > 0) continue;
      const lead = ring.members[0];
      if (ring.members.length < 2) { ring.until = 1e9; continue; }
      const laugh = ring.speaker >= 0 && ring.laugh <= 0 && this.rand(lead) < 0.2;
      ring.laugh = laugh ? 1 : 0;
      if (!laugh) ring.speaker = (Math.max(ring.speaker, 0) + 1 + Math.floor(this.rand(lead) * (ring.members.length - 1))) % ring.members.length;
      ring.until = laugh ? 3.5 + this.rand(lead) * 1.5 : 5 + this.rand(lead) * 7;
      ring.members.forEach((m, i) => {
        const key = laugh ? 'stand.laugh' : i === ring.speaker ? SPEAKS[Math.floor(this.rand(m) * SPEAKS.length)] : null;
        const loop = key ? this.loopNamed(m, key) : this.pick(m, null);
        if (loop) this.play(m, loop, this.rand(m) * 2);
        m.hold = 1e9;
      });
    }

    let on = 0, drawn = 0;
    for (const one of this.ones) {
      if (!one.on) continue;
      on++;
      if (one.slot.kind === 'stroll') this.stepWalk(one, dt, player);
      else if ((one.hold -= dt) <= 0 && one.does.length > 1) {
        this.play(one, this.pick(one, one.a.loop), this.rand(one) * 3);
        one.hold = 5 + this.rand(one) * 11;
      }
      // Time runs in each loop; a stride runs with the ground covered.
      const rate = (p: Playing): number => (p.loop.speed > 0 ? one.speed / p.loop.speed : 1);
      one.a.t += dt * rate(one.a);
      if (one.b) {
        one.b.t += dt * rate(one.b);
        one.mix += dt / FADE;
        if (one.mix >= 1) { one.a = one.b; one.b = null; one.mix = 0; }
      }
      // The head turns to the player when she is near and not behind.
      let want = 0;
      if (player && one.slot.pose !== 'lie-back') {
        const dx = player.x - one.x, dz = player.z - one.z;
        const d = Math.hypot(dx, dz);
        if (d < HEAD_REACH && d > 0.3) {
          const off = angleTo(one.yaw, Math.atan2(dx, dz));
          if (Math.abs(off) < 1.75) want = clamp(off, -0.95, 0.95) * smooth((HEAD_REACH - d) / 1.5) * (0.55 + 0.45 * ((one.slot.seed % 7) / 6));
        }
      }
      one.turn = damp(one.turn, want, 3.2, dt);

      // Seen? And at which level.
      this.sphere.center.set(one.x, one.y + 0.9, one.z);
      const d = Math.hypot(one.x - camera.x, one.z - camera.z, one.y + 1 - camera.y);
      if (d > far || !this.frustum.intersectsSphere(this.sphere)) continue;
      drawn++;
      const level = this.level ?? (d < range.near ? 0 : d < range.mid ? 1 : 2);
      const arch = this.archs[one.arch];
      const k = arch.counts[level]++;
      const mesh = arch.meshes[level];
      const m = mesh.instanceMatrix.array as Float32Array;
      const c = Math.cos(one.yaw) * one.scale, s = Math.sin(one.yaw) * one.scale;
      const o = k * 16;
      m[o] = c; m[o + 1] = 0; m[o + 2] = -s; m[o + 3] = 0;
      m[o + 4] = 0; m[o + 5] = one.scale; m[o + 6] = 0; m[o + 7] = 0;
      m[o + 8] = s; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0;
      m[o + 12] = one.x; m[o + 13] = one.y; m[o + 14] = one.z; m[o + 15] = 1;
      const at = arch.attrs[level];
      const A = at.a.array as Float32Array, B = at.b.array as Float32Array, T = at.tint.array as Float32Array;
      const frame = (p: Playing): number => { const f = (p.t * p.loop.fps) % p.loop.frames; return f < 0 ? f + p.loop.frames : f; };
      A[k * 4] = one.a.loop.row; A[k * 4 + 1] = one.a.loop.frames; A[k * 4 + 2] = frame(one.a); A[k * 4 + 3] = one.turn;
      if (one.b) { B[k * 4] = one.b.loop.row; B[k * 4 + 1] = one.b.loop.frames; B[k * 4 + 2] = frame(one.b); B[k * 4 + 3] = smooth(one.mix); }
      else B[k * 4 + 3] = 0;
      T[k * 4] = one.tint[0]; T[k * 4 + 1] = one.tint[1]; T[k * 4 + 2] = one.tint[2]; T[k * 4 + 3] = one.tint[3];
    }

    let calls = 0;
    const levels = [0, 0, 0];
    for (const arch of this.archs) arch.meshes.forEach((mesh, level) => {
      const n = arch.counts[level];
      mesh.count = n;
      mesh.visible = n > 0;
      levels[level] += n;
      if (!n) return;
      mesh.castShadow = level === 0 ? range.shadow > 0 : level === 1 && range.shadow > range.near;
      calls += mesh.castShadow ? 2 : 1;
      mesh.instanceMatrix.needsUpdate = true;
      const at = arch.attrs[level];
      at.a.needsUpdate = at.b.needsUpdate = at.tint.needsUpdate = true;
    });
    Object.assign(this.stats, { ms: performance.now() - t0, on, drawn, near: levels[0], mid: levels[1], far: levels[2], calls });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.c.world) {
      const mine = new Set(this.ones.map((o) => o.blocker));
      const list = this.c.world.blockers;
      for (let i = list.length - 1; i >= 0; i--) if (mine.has(list[i])) list.splice(i, 1);
    }
    this.object.removeFromParent();
  }
}
