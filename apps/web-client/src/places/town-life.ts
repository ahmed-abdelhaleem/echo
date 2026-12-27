import { BoxGeometry, BufferGeometry, Color, Frustum, Matrix4, Mesh, MeshStandardMaterial, Object3D, Sphere, TorusGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { angleTo, clamp, damp } from '../character/clips';
import { FINGERS } from '../character/hands';
import type { Person } from '../character/person';
import type { Mover } from '../open/types';
import type { Hour } from '../play/beats';
import type { Life, TownBuild } from './town-build';
import { birds, type Birds } from './town-life-birds';
import { outskirts } from './town-life-outskirts';
import { road } from '../drive/road-state';
import { BUSKER_CASE, CROWD, edgeBetween, mayCross, maySwap, nearestNode, network, pastimes, route, SPAWN, type Edge, type Network, type Place } from './town-life-paths';
import { groundAt, SPOTS } from './town-plan';
import { seatReserved } from './town-seats';

export type { Mover } from '../open/types';

const crowd: Mover[] = [];
/** Townspeople within `r` metres of (x, z), with their velocities. Fills and returns `out`. */
export function peopleNear(x: number, z: number, r: number, out: Mover[] = []): Mover[] {
  out.length = 0;
  for (const m of crowd) if ((m.x - x) ** 2 + (m.z - z) ** 2 < r * r) out.push(m);
  return out;
}

let cars: () => readonly Mover[] = () => [];
/** Traffic tells the crowd where its cars are, so people wait at kerbs and step aside. */
export function carsForPeople(source: () => readonly Mover[]): void { cars = source; }

const actorSources: (() => readonly Mover[])[] = [];
/**
 * Stories register the people they move about, so the crowd gives them the same room as
 * the player. Anyone standing in the scene with a story body is found anyway, a few times a second.
 */
export function avoid(actors: () => readonly Mover[]): void { actorSources.push(actors); }

/** Bodies that only stories use; the crowd steps round anyone wearing one. */
const STORY_BODIES = new Set(['amira', 'berk', 'mara', 'busker', 'fisher', 'elder', 'tourist', 'visitor', 'owner', 'passerby', 'teen', 'volunteer', 'child_a', 'child_b', 'town_a', 'town_b', 'town_c', 'cyclist']);
/** Room the crowd leaves round the player and story people as it passes, metres. */
export const CLEARANCE = 0.8;

/** Ground a story has something on (a case, a bag, a chalk drawing): walkers go round, nobody stops there. */
const statics = new Map<string, { x: number; z: number; r: number }>();
/** Keep the crowd off a round patch of ground (`at` null lets it go again). */
export function keepClear(id: string, at: { x: number; z: number; r: number } | null): void {
  if (at) statics.set(id, { x: at.x, z: at.z, r: at.r }); else statics.delete(id);
}

const reserved = new Set<string>();
/** Bodies a story is using this evening; the crowd stops borrowing them at the next swap. */
export function keepOutOfCrowd(...names: string[]): void { for (const n of names) reserved.add(n); }

/** Cost of the last crowd update, for measuring. */
export const lifeStats = { ms: 0, alive: 0, drawn: 0, full: 0, shadows: 0 };

let census: () => { body: string; state: string; person: Person }[] = () => [];
/** Who is out in town right now and what they are doing: for tools, and for stories wanting a face in the crowd. */
export function townspeople(): { body: string; state: string; person: Person }[] { return census(); }

/**
 * Forget the town: who is out, who the stories asked the crowd to avoid or keep clear of,
 * which bodies they reserved, and where the cars are. Called only when the town is unloaded,
 * so the next town built in this page starts as the first one did.
 */
export function clearLife(): void {
  crowd.length = 0;
  cars = () => [];
  actorSources.length = 0;
  statics.clear();
  reserved.clear();
  census = () => [];
  road.finder = null;
}

/** Bodies the crowd may borrow. Named story people (Noor, Amira, Berk, Mara, the busker) are left out. */
const ADULTS = ['town_a', 'town_b', 'town_c', 'tourist', 'cyclist', 'volunteer', 'teen', 'fisher', 'elder', 'passerby', 'owner', 'visitor'];
const OLD = new Set(['fisher', 'elder', 'town_a', 'visitor']);
const CHILDREN = ['child_a', 'child_b'];

type State = 'walk' | 'wait' | 'stay' | 'sit' | 'talk' | 'follow' | 'off';

/** Where a few people stop to listen to the busker: an arc in front of him, as he faces north. */
export const AUDIENCE: { x: number; z: number }[] = [[-62, 3.1], [-34, 3.3], [22, 3.0], [-8, 4.4]].map(([deg, r]) => {
  const a = (deg * Math.PI) / 180;
  return { x: SPOTS.busker.x + Math.sin(a) * r, z: SPOTS.busker.z - Math.cos(a) * r };
});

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
  /** Where the walk ends, off the network: a seat, a window, the railing. */
  goal: Place | null;
  goalIndex: number;
  timer: number;
  pace: number;
  side: number;
  acc: number;
  shadow: boolean;
  bag: Mesh | null;
  leader: Agent | null;
  follower: Agent | null;
  talk: Talk | null;
  glance: number;
  glanceIn: number;
  nod: boolean;
  /** Small step away after a bump or from a car. */
  push: { x: number; z: number; t: number } | null;
  look: Vector3;
  playing: string;
  lastX: number;
  lastZ: number;
  /** Where the walker was a few seconds ago, to notice being stuck. */
  stuckX: number;
  stuckZ: number;
  stuckT: number;
  stuck: number;
  /** Seconds until the next small sociable thing: a wave, a laugh, a point. */
  social: number;
  /** Listening to the busker at this place in AUDIENCE. */
  audience: number;
  /** Someone being looked at for a moment after a wave. */
  seeing: Mover | null;
  seeingT: number;
  /** Wearing other colours than the body's own, so it can pass for someone else. */
  dyed: boolean;
  /** The last horn or bell this person turned to. */
  heardHonk: number;
}

interface Talk { members: Agent[]; speaker: number; next: number; until: number; spot: number }

const SIT = { f: ['f_sit_chair_idle_neutral_01', 'f_sit_chair_idle_relaxed_01', 'f_sit_chair_idle_look_around'], m: ['m_sit_chair_idle_neutral_01', 'm_sit_chair_idle_relaxed_01', 'm_sit_chair_idle_look_around', 'm_sit_table_idle_neutral_01'] };
const TALK = { f: ['f_gestic_talk_neutral_01', 'f_gestic_talk_relaxed_01'], m: ['m_gestic_talk_neutral_01', 'm_gestic_talk_neutral_02', 'm_gestic_talk_relaxed_01'] };
const LISTEN = { f: ['f_gestic_listen_neutral_01', 'f_hold_bag_idle_01'], m: ['m_gestic_listen_neutral_01', 'm_idle_neutral_02'] };
const NOD = { f: ['f_gestic_listen_accept_01', 'f_gestic_laugh_low'], m: ['m_gestic_listen_accept_01', 'm_gestic_laugh_low'] };
const CLAP = { f: 'f_claphands_01', m: 'm_claphands_01' };
const LAUGH = { f: 'f_gestic_laugh_low', m: 'm_gestic_laugh_low' };

/** Every clip the crowd plays, so a test can check they were all converted. */
export const LIFE_CLIPS = [...SIT.f, ...SIT.m, ...TALK.f, ...TALK.m, ...LISTEN.f, ...LISTEN.m, ...NOD.f, ...NOD.m,
  ...['f', 'm'].flatMap((s) => [`${s}_cell_phone_talk_01`, `${s}_idle_waiting_01`, `${s}_idle_neutral_02`, `${s}_idle_look_around_01`, `${s}_idle_neutral_01`]),
  'f_take_picture', 'f_hold_bag_idle_01', 'm_hold_bag_idle', CLAP.f, CLAP.m];

const v = new Vector3();
const sphere = new Sphere(new Vector3(), 1.3);
const frustum = new Frustum();
const viewProj = new Matrix4();
const UP_Y = 1.55;

/** Townspeople walking, waiting at kerbs, sitting, looking in windows and talking. */
export async function life(c: TownBuild): Promise<Life> {
  // Cars brake for whoever the crowd says is near.
  road.finder = peopleNear;
  const net: Network = network((x, z) => c.world.isFree(x, z, 0.3));
  const places = pastimes().filter((p) => c.world.isFree(p.x, p.z, 0.22) || p.kind === 'sit');
  const taken = new Uint8Array(places.length);
  const names = [...ADULTS, ...ADULTS, 'town_a', 'town_b', 'town_c', 'tourist', ...CHILDREN];
  let seed = 1;
  const rnd = (): number => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)];
  const seen = new Map<string, number>();
  // A paper shopping bag and a soft canvas tote, hanging from the handles in the hand.
  const handle = (w: number, y: number): BufferGeometry => new TorusGeometry(w, 0.006, 4, 12, Math.PI).translate(0, y, 0);
  const bagGeometries = [
    mergeGeometries([new BoxGeometry(0.26, 0.3, 0.12, 1, 1, 1).translate(0, -0.25, 0), handle(0.05, -0.1)]),
    mergeGeometries([new BoxGeometry(0.34, 0.34, 0.045, 1, 1, 1).translate(0, -0.3, 0), handle(0.09, -0.13)]),
  ];
  const bagMaterials = [new MeshStandardMaterial({ color: 0xa88458, roughness: 0.92 }), new MeshStandardMaterial({ color: 0xcfc6b0, roughness: 0.97 }), new MeshStandardMaterial({ color: 0x6b6a4a, roughness: 0.97 })];
  const agents: Agent[] = await Promise.all(names.map(async (body, i) => {
    const person = await c.cast.person(body);
    const copy = seen.get(body) ?? 0;
    seen.set(body, copy + 1);
    // A second wearer of the same clothes gets them in another dye.
    if (copy > 0) person.setTint('body', new Color().setHSL((i * 0.137) % 1, 0.25, 0.62 + 0.1 * copy));
    person.ground = groundAt;
    const meshes: Mesh[] = [];
    person.object.traverse((o) => { if ((o as Mesh).isMesh) { meshes.push(o as Mesh); (o as Mesh).castShadow = false; } });
    person.object.visible = false;
    c.scene.add(person.object);
    const child = CHILDREN.includes(body);
    let bag: Mesh | null = null;
    if (!child && i % 3 === 1) {
      const paper = i % 2 === 0;
      bag = new Mesh(bagGeometries[paper ? 0 : 1], bagMaterials[paper ? 0 : 1 + (i % 4 === 1 ? 1 : 0)]);
      person.arms.R.fingers = FINGERS.wrap;
      person.arms.R.fingerWeight = 1;
      bag.visible = false;
      c.scene.add(bag);
    }
    return {
      person, body, meshes, child, old: OLD.has(body), seed: i * 7 + 3, alive: false, state: 'off' as State,
      mover: { x: 0, z: 0, vx: 0, vz: 0 }, path: [], leg: 0, goal: null, goalIndex: -1, timer: 0,
      pace: 1.25, side: 0.45, acc: 0, shadow: false, bag, leader: null, follower: null, talk: null,
      glance: 0, glanceIn: 2, nod: false, push: null, look: new Vector3(), playing: '', lastX: 0, lastZ: 0,
      stuckX: 0, stuckZ: 0, stuckT: 0, stuck: 0, social: 0, audience: -1, seeing: null, seeingT: 0, dyed: copy > 0, heardHonk: -Infinity,
    };
  }));
  const flock: Birds = birds(c);
  // A walker on the headland and somebody fishing off the pier, beyond the crowd's reach.
  const beyond = await outskirts(c);
  census = () => agents.filter((a) => a.alive).map((a) => ({ body: a.body, state: a.state === 'stay' && a.goal ? a.goal.kind : a.state, person: a.person }));
  // Tools read the crowd from the page (the module a tool imports may be a newer copy).
  if (import.meta.env?.DEV) Object.assign(globalThis, { townspeople, lifeStats });

  let hour: Hour = 'golden';
  let player: Object3D | null = null;
  let findIn = 0;
  const me = { x: 0, z: 0, vx: 0, vz: 0, y: 0, speed: 0 };
  let frame = 0;
  let swapIn = 0;
  const talks: Talk[] = [];
  // Story people standing about: found by body, and from the stories that register them.
  const mine = new Set<Object3D>(agents.map((a) => a.person.object));
  const others: { o: Object3D; m: Mover; lx: number; lz: number }[] = [];
  const actors: Mover[] = [];
  const heard = new Uint8Array(AUDIENCE.length);
  let busker: Object3D | null = null;
  let scanIn = 0;
  /** Patches to go round this frame: stories' and the busker's open case while he plays. */
  const clears: { x: number; z: number; r: number }[] = [];
  const scan = (): void => {
    if ((scanIn -= 1) > 0) return;
    scanIn = 20;
    clears.length = 0;
    for (const q of statics.values()) clears.push(q);
    busker = null;
    const keep = others.filter((e) => e.o.parent && e.o.visible);
    others.length = 0;
    others.push(...keep);
    for (const o of c.scene.children) {
      if (!STORY_BODIES.has(o.name) || mine.has(o) || !o.visible) continue;
      if (o.name === 'busker') { busker = o; clears.push(BUSKER_CASE); }
      if (!others.some((e) => e.o === o)) others.push({ o, m: { x: o.position.x, z: o.position.z, vx: 0, vz: 0 }, lx: o.position.x, lz: o.position.z });
    }
  };
  /** Everyone the crowd must leave CLEARANCE round, other than the player. */
  const readActors = (dt: number): void => {
    scan();
    actors.length = 0;
    for (const e of others) {
      const p = e.o.position;
      e.m.vx = dt > 0 ? (p.x - e.lx) / dt : 0;
      e.m.vz = dt > 0 ? (p.z - e.lz) / dt : 0;
      e.m.x = e.lx = p.x;
      e.m.z = e.lz = p.z;
      actors.push(e.m);
    }
    for (const src of actorSources) for (const m of src()) actors.push(m);
  };

  const inView = (x: number, y: number, z: number): boolean => { sphere.center.set(x, y + 0.9, z); return frustum.intersectsSphere(sphere); };
  const style = (a: Agent): 'f' | 'm' => a.person.style;
  const play = (a: Agent, clip: string | null, loop = true): void => {
    if (a.playing === clip) return;
    a.playing = clip ?? '';
    if (!clip) { a.person.stopActs(0.6); return; }
    const len = a.person.clips.get(clip).duration;
    a.person.play(clip, { loop, fade: 0.6, from: loop ? rnd() * len : 0 });
  };

  const release = (a: Agent): void => {
    if (a.audience >= 0) heard[a.audience] = 0;
    a.audience = -1;
    if (a.goalIndex >= 0) taken[a.goalIndex] = 0;
    a.goalIndex = -1;
    a.goal = null;
  };

  const kill = (a: Agent): void => {
    release(a);
    // Finish getting up at once, so the next life does not start by sliding off this bench.
    if (a.person.seat || a.person.seated > 0) { a.person.seat = null; a.person.update(5); }
    a.alive = false;
    a.state = 'off';
    a.person.object.visible = false;
    if (a.bag) a.bag.visible = false;
    play(a, null);
    a.person.lookTarget = null;
    if (a.follower) { const f = a.follower; a.follower = null; f.leader = null; kill(f); }
    if (a.leader) { a.leader.follower = null; a.leader = null; }
    if (a.talk) { const t = a.talk; a.talk = null; t.members = t.members.filter((m) => m !== a); }
    const i = crowd.indexOf(a.mover);
    if (i >= 0) crowd.splice(i, 1);
  };

  const place = (a: Agent, x: number, z: number, yaw: number): void => {
    a.alive = true;
    a.person.place(x, z, yaw);
    a.mover.x = a.lastX = x;
    a.mover.z = a.lastZ = z;
    a.mover.vx = a.mover.vz = 0;
    a.acc = 0.5;
    a.push = null;
    a.glance = 0;
    a.glanceIn = 0;
    a.pace = a.child ? 1.2 : a.old ? 0.85 + rnd() * 0.15 : 1.15 + rnd() * 0.35;
    a.side = 0.3 + rnd() * 0.45;
    a.playing = '';
    a.stuckX = x;
    a.stuckZ = z;
    a.stuckT = 0;
    a.stuck = 0;
    a.social = 6 + rnd() * 20;
    if (!crowd.includes(a.mover)) crowd.push(a.mover);
  };

  /** Choose what to do next and the way there. */
  const plan = (a: Agent): void => {
    release(a);
    a.state = 'walk';
    play(a, null);
    a.person.lookTarget = null;
    const here = nearestNode(net, a.person.position.x, a.person.position.z);
    const kinds: [Place['kind'] | 'wander', number][] = hour === 'golden'
      ? [['window', 3], ['stall', 3], ['sit', 4], ['sea', 2], ['look', 1], ['phone', 1], ['wander', 3]]
      : hour === 'night' ? [['window', 1], ['sit', 3], ['sea', 2], ['phone', 1], ['wander', 4]] : [['sea', 2], ['sit', 1], ['wander', 4]];
    // Someone walking with a child or a friend keeps to things both can do standing.
    // Older people like a slow walk by the water.
    if (a.old) kinds.push(['sea', 4]);
    // While the busker plays, some stop to listen.
    const near = busker && Math.hypot(busker.position.x - a.person.position.x, busker.position.z - a.person.position.z) < 60;
    if (near && !a.follower && heard.some((h) => !h)) kinds.push(['listen' as Place['kind'], 4]);
    const pool = kinds.filter(([k]) => !(a.follower && k === 'sit') && !(a.old && k === 'window' && rnd() < 0.5));
    let roll = rnd() * pool.reduce((s, [, w]) => s + w, 0);
    let kind: Place['kind'] | 'wander' = 'wander';
    for (const [k, w] of pool) { roll -= w; if (roll <= 0) { kind = k; break; } }
    let to = -1;
    if ((kind as string) === 'listen') {
      const spots = [...heard.keys()].filter((i) => !heard[i]);
      const i = pick(spots);
      heard[i] = 1;
      a.audience = i;
      const q = AUDIENCE[i];
      a.goal = { kind: 'look', x: q.x, z: q.z, yaw: Math.atan2(SPOTS.busker.x - q.x, SPOTS.busker.z - q.z) };
      to = nearestNode(net, q.x, q.z);
    } else if (kind !== 'wander') {
      const p = a.person.position;
      const options: number[] = [];
      // Somewhere near the player is better: that is the part of town anyone sees.
      places.forEach((q, i) => { if (q.kind === kind && !taken[i] && Math.hypot(q.x - p.x, q.z - p.z) < 70 && Math.hypot(q.x - me.x, q.z - me.z) < 55 && !spoken(q)) options.push(i); });
      if (options.length) {
        const i = pick(seenFirst(options, (k) => places[k]));
        taken[i] = 1;
        a.goalIndex = i;
        a.goal = places[i];
        to = nearestNode(net, a.goal.x, a.goal.z);
      }
    }
    if (to < 0) {
      // A stroll to somewhere a short walk away.
      const p = a.person.position;
      // Mostly somewhere still round the player, where it will be seen.
      const near = net.nodes.filter((n) => { const d = Math.hypot(n.x - p.x, n.z - p.z); return d > 18 && d < 80 && Math.hypot(n.x - me.x, n.z - me.z) < 46; });
      to = near.length ? pick(seenFirst(near, (n) => n)).id : pick(net.nodes).id;
    }
    a.path = route(net, here, to);
    a.leg = 0;
  };

  /** Mostly somewhere the camera looks, when there is such a place: that is where life shows. */
  const seenFirst = <T,>(list: T[], at: (t: T) => { x: number; z: number }): T[] => {
    if (rnd() > 0.7) return list;
    const shown = list.filter((t) => { const q = at(t); return Math.hypot(q.x - me.x, q.z - me.z) < 45 && inView(q.x, groundAt(q.x, q.z), q.z); });
    return shown.length ? shown : list;
  };

  /** A place somebody else has a claim on now: a kept seat, the player's own spot, a story's. */
  const spoken = (q: Place): boolean => {
    if (q.seat && seatReserved(q.seat.id)) return true;
    if (player && Math.hypot(q.x - me.x, q.z - me.z) < 1.6) return true;
    for (const m of actors) if (Math.hypot(q.x - m.x, q.z - m.z) < 1.3) return true;
    for (const k of clears) if (Math.hypot(q.x - k.x, q.z - k.z) < k.r + 0.8) return true;
    return false;
  };

  /** Bring someone into the world at a node, perhaps with company. */
  const spawnAt = (a: Agent, node: number): void => {
    const n = net.nodes[node];
    const e = n.edges.length ? net.nodes[pick(n.edges).to] : n;
    place(a, n.x, n.z, Math.atan2(e.x - n.x, e.z - n.z));
    a.leader = null;
    a.follower = null;
    plan(a);
    const company = rnd();
    if (hour !== 'late' && company < (hour === 'golden' ? 0.36 : 0.24) && !a.child) {
      const kid = hour === 'golden' && company < 0.1 && !a.old;
      const f = free((b) => (kid ? b.child : !b.child), n.x, n.z);
      if (f) {
        place(f, n.x - Math.sin(a.person.yaw) * 0.6, n.z - Math.cos(a.person.yaw) * 0.6, a.person.yaw);
        f.state = 'follow';
        f.leader = a;
        a.follower = f;
        f.pace = a.pace = Math.min(a.pace, 1.15);
        if (a.goal?.kind === 'sit') plan(a);
      }
    }
    if (a.bag) a.bag.visible = true;
  };

  /** An unused body, preferring one not already seen nearby. */
  const free = (ok: (b: Agent) => boolean, x: number, z: number): Agent | null => {
    let best: Agent | null = null;
    let score = -Infinity;
    for (const b of agents) {
      if (b.alive || !ok(b) || b.body === 'busker') continue;
      // A story's body may still walk in the crowd, in other clothes and far from the story.
      if (reserved.has(b.body) && others.some((e) => e.o.name === b.body && Math.hypot(e.m.x - x, e.m.z - z) < 60)) continue;
      let s = rnd();
      if (reserved.has(b.body)) s -= 0.5;
      for (const o of agents) if (o.alive && o.body === b.body) s -= 4 / (1 + Math.hypot(o.mover.x - x, o.mover.z - z) / 30);
      if (s > score) { score = s; best = b; }
    }
    if (best && reserved.has(best.body) && !best.dyed) {
      best.dyed = true;
      best.person.setTint('body', new Color().setHSL((best.seed * 0.0731) % 1, 0.3, 0.55));
    }
    return best;
  };

  /** Two or three people standing together, chatting. */
  const spawnTalk = (spot: number): boolean => {
    const q = places[spot];
    const size = rnd() < 0.4 ? 3 : 2;
    const members: Agent[] = [];
    for (let i = 0; i < size; i++) {
      const b = free((x) => !x.child && !members.includes(x), q.x, q.z);
      if (b) { members.push(b); b.alive = true; }
    }
    for (const m of members) m.alive = false;
    if (members.length < 2) return false;
    taken[spot] = 1;
    const t: Talk = { members, speaker: 0, next: 0, until: 35 + rnd() * 60, spot };
    const turn = rnd() * Math.PI * 2;
    members.forEach((m, i) => {
      const ang = turn + (i * Math.PI * 2) / members.length;
      const r = members.length === 2 ? 0.55 : 0.68;
      const x = q.x + Math.sin(ang) * r;
      const z = q.z + Math.cos(ang) * r;
      place(m, x, z, ang + Math.PI);
      m.state = 'talk';
      m.talk = t;
      m.path = [];
      m.leader = m.follower = null;
    });
    talks.push(t);
    return true;
  };

  const target = (): number => CROWD[hour];
  const living = (): number => agents.reduce((n, a) => n + (a.alive ? 1 : 0), 0);

  /** Fill the town around the player. At the start of a stretch the opening shot hides any arrival. */
  const populate = (everywhere: boolean): void => {
    let tries = 0;
    // Only nodes within reach are worth trying.
    const around = net.nodes.filter((n) => Math.hypot(n.x - me.x, n.z - me.z) < SPAWN.far);
    if (!around.length) return;
    while (living() < target() && tries++ < 60) {
      const n = pick(around);
      const d = Math.hypot(n.x - me.x, n.z - me.z);
      if (everywhere ? d < 7 || d > SPAWN.far : d > SPAWN.far || !maySwap(d, inView(n.x, groundAt(n.x, n.z), n.z))) continue;
      // Some of the town is talking.
      if (talks.length < (hour === 'golden' ? 3 : hour === 'night' ? 1 : 0) && rnd() < 0.3 && target() - living() >= 3) {
        const spots: number[] = [];
        places.forEach((q, i) => { if (q.kind === 'talk' && !taken[i]) { const e = Math.hypot(q.x - me.x, q.z - me.z); if (everywhere ? e > 7 && e < SPAWN.far : e < SPAWN.far && maySwap(e, inView(q.x, 0, q.z))) spots.push(i); } });
        if (spots.length && spawnTalk(pick(spots))) continue;
      }
      const a = free((b) => !b.child, n.x, n.z);
      if (!a) break;
      spawnAt(a, n.id);
      // Spread the first lot along their routes, so nobody starts on a corner together.
      if (everywhere && a.state === 'walk' && a.path.length > 2) {
        a.leg = Math.floor(rnd() * (a.path.length - 1));
        const m = net.nodes[a.path[a.leg]];
        a.person.place(m.x, m.z, a.person.yaw);
        if (a.follower) a.follower.person.place(m.x - 0.6, m.z - 0.4, a.person.yaw);
      }
    }
  };

  const findPlayer = (): void => {
    if (player?.parent) return;
    if ((findIn -= 1) > 0) return;
    findIn = 30;
    player = c.scene.getObjectByName('noor') ?? null;
  };

  const readPlayer = (dt: number): void => {
    findPlayer();
    if (!player) return;
    const p = player.position;
    if (dt > 0) {
      me.vx = damp(me.vx, (p.x - me.x) / dt, 10, dt);
      me.vz = damp(me.vz, (p.z - me.z) / dt, 10, dt);
    }
    me.x = p.x; me.z = p.z; me.y = p.y;
    me.speed = Math.hypot(me.vx, me.vz);
    // Fast means driving: a body is never that quick on foot.
    if (me.speed > 12) { me.vx = me.vz = 0; me.speed = 0; }
  };

  const reset = (): void => {
    for (const a of agents) if (a.alive) kill(a);
    for (const t of talks.splice(0)) taken[t.spot] = 0;
    taken.fill(0);
    seed = hour === 'golden' ? 11 : hour === 'night' ? 23 : 37;
    findIn = 0;
    readPlayer(0);
    populate(true);
    flock.setHour(hour);
  };

  /** Next way-point for a walker: the node, held a little to the right of the way. */
  const waypoint = (a: Agent, out: { x: number; z: number }): void => {
    const n = net.nodes[a.path[a.leg]];
    const prev = a.leg > 0 ? net.nodes[a.path[a.leg - 1]] : null;
    const next = a.leg + 1 < a.path.length ? net.nodes[a.path[a.leg + 1]] : null;
    out.x = n.x; out.z = n.z;
    const from = prev ?? { x: a.person.position.x, z: a.person.position.z };
    const dx = n.x - from.x;
    const dz = n.z - from.z;
    const l = Math.hypot(dx, dz);
    if (l < 0.01) return;
    // Right of travel: (-cos yaw, sin yaw) with forward (sin yaw, cos yaw), i.e. (-dz, dx).
    let rx = -dz / l;
    let rz = dx / l;
    if (next) {
      const nx = next.x - n.x;
      const nz = next.z - n.z;
      const m = Math.hypot(nx, nz) || 1;
      rx = (rx - nz / m) / 2; rz = (rz + nx / m) / 2;
    }
    out.x += rx * a.side;
    out.z += rz * a.side;
  };

  const wp = { x: 0, z: 0 };
  /** Is a car coming that would reach this kerb soon? */
  const carComing = (x: number, z: number): boolean => {
    for (const m of cars()) {
      const dx = x - m.x;
      const dz = z - m.z;
      const d = Math.hypot(dx, dz);
      const s = Math.hypot(m.vx, m.vz);
      if (d < 26 && s > 1.2 && (dx * m.vx + dz * m.vz) / (d * s) > 0.5 && d / s < 4.5) return true;
    }
    return false;
  };

  /** Turn, then travel where the body faces, as people do. */
  const travel = (a: Agent, tx: number, tz: number, speed: number, dt: number, near: boolean): void => {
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
        // Step to the right unless they are already off to the right.
        const away = lateral > 0.35 ? -1 : 1;
        sx += -dz * k * away;
        sz += dx * k * away;
        if (r < 1.0 && ahead > 0.5) slow = Math.min(slow, clamp((r - 0.45) / 0.55, 0.15, 1));
      };
      // Plan to pass the player and story people with CLEARANCE to spare: where will they be
      // nearest, and how far apart? Swing out early by what is missing.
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
        // Head on: go round on the right.
        if (miss < 0.05) { cx = dz; cz = -dx; miss = 1; } else { cx /= miss; cz /= miss; }
        const k = ((want - miss) * 2.2) / (t + 0.35);
        sx -= cx * k;
        sz -= cz * k;
        if (Math.hypot(rx, rz) < CLEARANCE + 0.25 && (rx * dx + rz * dz) > 0) slow = Math.min(slow, 0.35);
      };
      for (const o of agents) if (o !== a && o.alive && o !== a.follower && o !== a.leader) avoid(o.mover.x, o.mover.z, o.mover.vx, o.mover.vz, 1);
      if (player) { avoid(me.x, me.z, me.vx, me.vz, 1.6); clear(me.x, me.z, me.vx, me.vz); }
      for (const m of actors) { avoid(m.x, m.z, m.vx, m.vz, 1.6); clear(m.x, m.z, m.vx, m.vz); }
      // Things on the ground: swing round them early, by their own size.
      for (const k of clears) {
        const rx = k.x - p.x;
        const rz = k.z - p.z;
        const r = Math.hypot(rx, rz);
        if (r > k.r + 3 || r < 1e-4) continue;
        const ahead = (rx * dx + rz * dz) / r;
        if (ahead < 0) continue;
        // Where the straight line passes it, and how much room is missing.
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
    // Bodies never overlap, near or far.
    {
      for (const o of agents) {
        if (o === a || !o.alive) continue;
        const ox = p.x - o.mover.x;
        const oz = p.z - o.mover.z;
        const r = Math.hypot(ox, oz);
        if (r < 0.46 && r > 1e-4) { p.x = o.mover.x + (ox / r) * 0.46; p.z = o.mover.z + (oz / r) * 0.46; }
      }
      // The player and story people: never closer than CLEARANCE while walking past.
      const keep = (ox: number, oz: number): void => {
        const qx = p.x - ox;
        const qz = p.z - oz;
        const r = Math.hypot(qx, qz);
        if (r < CLEARANCE && r > 1e-4) { p.x = ox + (qx / r) * CLEARANCE; p.z = oz + (qz / r) * CLEARANCE; }
      };
      if (player) keep(me.x, me.z);
      for (const m of actors) keep(m.x, m.z);
      for (const k of clears) {
        const qx = p.x - k.x;
        const qz = p.z - k.z;
        const r = Math.hypot(qx, qz);
        const room = k.r + 0.25;
        if (r < room && r > 1e-4) { p.x = k.x + (qx / r) * room; p.z = k.z + (qz / r) * room; }
      }
      if (near) c.world.resolve(p, 0.24);
    }
    // Feet go at the speed the body really moved, so nobody walks on the spot against a wall.
    if (dt > 0) {
      const moved = Math.hypot(p.x - x0, p.z - z0) / dt;
      if (moved < a.person.speed * 0.8) a.person.speed = Math.max(moved, a.person.speed * 0.5);
    }
  };

  /** Stop where we are, settling the feet. */
  const halt = (a: Agent, dt: number): void => { a.person.speed = Math.max(0, a.person.speed - 3.5 * dt); };

  const faceTo = (a: Agent, yaw: number, dt: number): void => {
    halt(a, dt);
    a.person.yaw += clamp(angleTo(a.person.yaw, yaw), -2.5 * dt, 2.5 * dt);
  };

  /** Arrived at the goal: begin the thing itself. */
  const arrive = (a: Agent): void => {
    const g = a.goal;
    if (!g) { plan(a); return; }
    a.state = 'stay';
    const s = style(a);
    if (g.kind === 'sit' && g.seat) {
      const fx = Math.sin(g.yaw);
      const fz = Math.cos(g.yaw);
      a.state = 'sit';
      a.timer = 25 + rnd() * 50;
      // Feet flat on the ground a little in front, a hip's width apart.
      const foot = (side: number): Vector3 => {
        const x = g.seat!.x + fx * 0.42 + Math.cos(g.yaw) * side * 0.11;
        const z = g.seat!.z + fz * 0.42 - Math.sin(g.yaw) * side * 0.11;
        return new Vector3(x, groundAt(x, z) + 0.085, z);
      };
      a.person.seat = { hip: new Vector3(g.seat.x - fx * 0.04, g.seat.y + 0.1, g.seat.z - fz * 0.04), yaw: g.yaw, clip: pick(SIT[s]), fade: 1.1, feet: { L: foot(1), R: foot(-1) } };
      return;
    }
    if (a.audience >= 0) {
      // Listening: still, facing him, now and then clapping.
      a.timer = 22 + rnd() * 30;
      play(a, `${s}_idle_waiting_01`);
      a.person.lookTarget = a.look.set(SPOTS.busker.x, groundAt(SPOTS.busker.x, SPOTS.busker.z) + 1.5, SPOTS.busker.z);
      a.social = 5 + rnd() * 10;
      return;
    }
    a.timer = g.kind === 'window' ? 5 + rnd() * 9 : g.kind === 'stall' ? 8 + rnd() * 14 : g.kind === 'sea' ? 12 + rnd() * 25 : g.kind === 'phone' ? 14 + rnd() * 18 : 4.5;
    const clip = g.kind === 'phone' ? `${s}_cell_phone_talk_01`
      : g.kind === 'sea' ? (rnd() < 0.5 ? `${s}_idle_waiting_01` : s === 'f' && rnd() < 0.4 ? 'f_take_picture' : `${s}_idle_neutral_02`)
        : g.kind === 'look' ? `${s}_idle_look_around_01`
          : a.bag ? (s === 'f' ? 'f_hold_bag_idle_01' : 'm_hold_bag_idle') : `${s}_idle_neutral_01`;
    play(a, clip, g.kind !== 'look');
    if (g.kind === 'window') a.person.lookTarget = a.look.set(g.x + (rnd() - 0.5) * 1.2, 1.3, g.z - 1.6);
    // Eyes down on the goods on the counter in front.
    if (g.kind === 'stall') a.person.lookTarget = a.look.set(g.x + (rnd() - 0.5) * 0.8, groundAt(g.x, g.z) + 0.95, g.z + 0.95);
  };

  const stand = (a: Agent, x: number, z: number): { x: number; z: number } => {
    const g = a.goal!;
    if (g.kind === 'sit') return { x: x + Math.sin(g.yaw) * 0.5, z: z + Math.cos(g.yaw) * 0.5 };
    return { x, z };
  };

  const boat = new Vector3();
  /**
   * Small sociable things, now and then: a wave to someone they know passing the other way,
   * friends laughing together as they walk, a child pointing out the boats.
   */
  const sociable = (a: Agent): void => {
    const p = a.person.position;
    if (a.state === 'follow' && a.child && a.leader && p.z > 50 && p.z < 62) {
      a.person.point(boat.set(p.x + (rnd() - 0.5) * 8, 0.8, 72));
      a.leader.seeing = a.mover; a.leader.seeingT = 2.2;
      return;
    }
    if (a.state === 'walk' && a.follower && !a.follower.child && rnd() < 0.5) {
      for (const m of [a, a.follower]) m.person.play(LAUGH[style(m)], { loop: false, upperBody: true, fade: 0.5, from: 0 });
      a.seeing = a.follower.mover; a.seeingT = 1.6;
      a.follower.seeing = a.mover; a.follower.seeingT = 2;
      return;
    }
    if (a.state !== 'walk' || a.child) return;
    const fx = Math.sin(a.person.yaw);
    const fz = Math.cos(a.person.yaw);
    for (const o of agents) {
      if (o === a || !o.alive || o.child || o === a.follower || o === a.leader || o.state !== 'walk') continue;
      const rx = o.mover.x - p.x;
      const rz = o.mover.z - p.z;
      const r = Math.hypot(rx, rz);
      // Coming toward each other, a few steps apart: one waves, the other nods back.
      if (r < 3 || r > 8 || (rx * fx + rz * fz) / r < 0.7 || o.mover.vx * fx + o.mover.vz * fz > -0.3) continue;
      a.person.wave();
      a.seeing = o.mover; a.seeingT = 2.5;
      o.seeing = a.mover; o.seeingT = 2.5;
      o.social = 0.6;
      o.nod = true;
      return;
    }
  };

  /** Where the last horn or bell sounded, for heads to turn to. */
  const horn: Mover = { x: 0, z: 0, vx: 0, vz: 0 };

  /** Everyday small things: a glance at the player, a nod, a step back after a bump, a step aside for a car. */
  const react = (a: Agent, dt: number, d: number, now: number): void => {
    a.glanceIn -= dt;
    // A horn or a bell nearby, just now: heads turn to it for a moment, a little after the sound.
    const h = road.honk;
    if (h.at > a.heardHonk && now - h.at < 1.5 && now - h.at > 0.15 + (a.seed % 5) * 0.06) {
      a.heardHonk = h.at;
      if ((a.mover.x - h.x) ** 2 + (a.mover.z - h.z) ** 2 < 28 * 28) {
        horn.x = h.x;
        horn.z = h.z;
        a.seeing = horn;
        a.seeingT = 1.3 + rnd() * 0.8;
        a.nod = false;
        a.glance = 0;
      }
    }
    if (a.seeingT > 0 && a.seeing) {
      a.seeingT -= dt;
      a.person.lookTarget = a.look.set(a.seeing.x, a.person.position.y + UP_Y, a.seeing.z);
      // The one waved at nods back once they have seen it.
      if (a.nod && a.seeingT < 1.9) { a.nod = false; a.person.nod(); }
      if (a.seeingT <= 0) { a.seeing = null; a.person.lookTarget = null; }
    } else if (a.audience < 0 && (a.social -= dt) <= 0) {
      a.social = 14 + rnd() * 26;
      sociable(a);
    }
    const p = a.person.position;
    if (player) {
      const ox = me.x - p.x;
      const oz = me.z - p.z;
      if (a.glance <= 0 && a.glanceIn <= 0 && d < 3 && d > 0.4) {
        const facing = (Math.sin(a.person.yaw) * ox + Math.cos(a.person.yaw) * oz) / d;
        if (facing > -0.1) { a.glance = 1.2 + rnd() * 1.2; a.glanceIn = 8 + rnd() * 10; a.nod = rnd() < 0.35; }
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
        const l = miss > 0.05 ? miss : 1;
        const sx = miss > 0.05 ? mx / l : -m.vz / Math.sqrt(s2);
        const sz = miss > 0.05 ? mz / l : m.vx / Math.sqrt(s2);
        a.push = { x: sx * 2.2, z: sz * 2.2, t: 0.8 };
      };
      for (const m of cars()) check(m, 2.4);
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
      p.x += a.push.x * k * 0.6;
      p.z += a.push.z * k * 0.6;
      a.person.speed = Math.max(a.person.speed, 0.4);
      c.world.resolve(p, 0.24);
      if (a.push.t <= 0) a.push = null;
    }
  };

  const talkUpdate = (t: Talk, dt: number, now: number): void => {
    t.until -= dt;
    if (t.next <= now) {
      // The turn passes to someone else; the rest listen, now and then nodding or laughing.
      t.speaker = (t.speaker + 1 + Math.floor(rnd() * (t.members.length - 1))) % t.members.length;
      t.next = now + 4 + rnd() * 6;
      t.members.forEach((m, i) => {
        const s = style(m);
        play(m, i === t.speaker ? pick(TALK[s]) : rnd() < 0.25 ? pick(NOD[s]) : pick(LISTEN[s]), !(NOD[s] as readonly string[]).includes(m.playing) || i === t.speaker);
      });
    }
    t.members.forEach((m, i) => {
      const speaker = t.members[t.speaker];
      const other = i === t.speaker ? t.members[(i + 1 + Math.floor(now / 3) % Math.max(1, t.members.length - 1)) % t.members.length] : speaker;
      if (m.glance <= 0) {
        m.person.lookTarget = m.look.set(other.mover.x, other.person.position.y + (other.child ? 1.1 : UP_Y), other.mover.z);
        m.person.lookStrength = 0.9;
      }
      const cx = other.mover.x - m.mover.x;
      const cz = other.mover.z - m.mover.z;
      // Bodies stay turned to the circle; only the shoulders lean toward whoever speaks.
      const centre = angleToCentre(m, t);
      faceTo(m, centre + angleTo(centre, Math.atan2(cx, cz)) * 0.3, dt);
    });
    if (t.until <= 0 || t.members.length < 2) {
      for (const m of t.members) { m.talk = null; play(m, null); plan(m); }
      taken[t.spot] = 0;
      talks.splice(talks.indexOf(t), 1);
    }
  };
  const angleToCentre = (m: Agent, t: Talk): number => {
    let x = 0;
    let z = 0;
    for (const o of t.members) { x += o.mover.x; z += o.mover.z; }
    x /= t.members.length; z /= t.members.length;
    const yaw = Math.atan2(x - m.mover.x, z - m.mover.z);
    return m.person.yaw + angleTo(m.person.yaw, yaw);
  };

  const think = (a: Agent, dt: number, now: number, near: boolean): void => {
    const p = a.person.position;
    switch (a.state) {
      case 'walk': {
        // The seat was kept for somebody, or the player is about to sit there: choose again.
        const seat = a.goal?.seat;
        if (seat && (seatReserved(seat.id) || (player && Math.hypot(seat.x - me.x, seat.z - me.z) < 1.0))) { plan(a); return; }
        if (a.leg >= a.path.length) {
          if (!a.goal) { plan(a); return; }
          const s = stand(a, a.goal.x, a.goal.z);
          const d = Math.hypot(s.x - p.x, s.z - p.z);
          if (d < 0.18 || (d < 0.6 && a.person.speed < 0.05)) {
            const yaw = a.goal.kind === 'sit' ? a.goal.yaw + Math.PI : a.goal.yaw;
            faceTo(a, yaw, dt);
            if (Math.abs(angleTo(a.person.yaw, yaw)) < 0.12 || ((a.goal.kind === 'look' || a.goal.kind === 'phone') && a.audience < 0)) arrive(a);
          } else travel(a, s.x, s.z, Math.min(a.pace, Math.sqrt(2 * 1.4 * d) + 0.1), dt, near);
          return;
        }
        waypoint(a, wp);
        const d = Math.hypot(wp.x - p.x, wp.z - p.z);
        const edge: Edge | undefined = a.leg + 1 < a.path.length ? edgeBetween(net, a.path[a.leg], a.path[a.leg + 1]) : undefined;
        if (d < (edge?.cross ? 0.35 : 1.1)) {
          if (edge?.cross && (!mayCross(edge, now) || carComing(edge.cross.x, edge.cross.z))) {
            a.state = 'wait';
            return;
          }
          a.leg++;
          return;
        }
        const crossing = a.leg > 0 && edgeBetween(net, a.path[a.leg - 1], a.path[a.leg])?.cross;
        travel(a, wp.x, wp.z, crossing ? Math.max(a.pace, 1.35) : a.pace, dt, near);
        return;
      }
      case 'wait': {
        // At the kerb, facing across, until the way is clear.
        const n = net.nodes[a.path[a.leg + 1]];
        faceTo(a, Math.atan2(n.x - p.x, n.z - p.z), dt);
        const edge = edgeBetween(net, a.path[a.leg], a.path[a.leg + 1])!;
        if (mayCross(edge, now) && !carComing(edge.cross!.x, edge.cross!.z) && (!edge.cross!.lights || mayCross(edge, now + 3))) { a.state = 'walk'; a.leg++; }
        return;
      }
      case 'stay': {
        halt(a, dt);
        a.timer -= dt;
        if (a.audience >= 0 && (a.social -= dt) <= 0) {
          a.social = 9 + rnd() * 14;
          a.person.play(CLAP[style(a)], { loop: false, upperBody: true, fade: 0.4, from: 0 });
        }
        if (a.timer <= 0 || (a.audience >= 0 && !busker)) plan(a);
        return;
      }
      case 'sit': {
        a.timer -= dt;
        // Somebody needs this seat: get up and go, unhurried.
        if (a.goal?.seat && seatReserved(a.goal.seat.id)) a.timer = Math.min(a.timer, 0);
        if (a.timer <= 0 && a.goal) {
          const s = stand(a, a.goal.x, a.goal.z);
          a.person.place(s.x, s.z, a.goal.yaw);
          a.person.seat = null;
          a.state = 'stay';
          a.timer = 1.3;
        }
        return;
      }
      case 'follow': {
        const l = a.leader;
        if (!l || !l.alive) { a.leader = null; plan(a); return; }
        const fx = Math.sin(l.person.yaw);
        const fz = Math.cos(l.person.yaw);
        // At the leader's side, half a step behind; a child keeps closer.
        const gap = a.child ? 0.55 : 0.7;
        const tx = l.mover.x + -fz * -gap - fx * 0.25;
        const tz = l.mover.z + fx * -gap - fz * 0.25;
        const d = Math.hypot(tx - p.x, tz - p.z);
        if (d > 0.25) travel(a, tx, tz, clamp(l.person.speed + d * 0.8, 0, 1.9), dt, near);
        else faceTo(a, l.person.yaw, dt);
        if (l.state !== 'walk' && a.glance <= 0) {
          a.person.lookTarget = a.look.set(l.mover.x, l.person.position.y + UP_Y, l.mover.z);
          play(a, a.child ? `${style(a)}_idle_look_around_01` : `${style(a)}_idle_neutral_02`);
        } else if (l.state === 'walk' && a.playing) { play(a, null); if (a.glance <= 0) a.person.lookTarget = null; }
        return;
      }
      default:
    }
  };

  const update = (dt: number, now: number, camera: Vector3): void => {
    const t0 = performance.now();
    frame++;
    readPlayer(dt);
    readActors(dt);
    const cam = c.stage.camera;
    cam.updateMatrixWorld();
    frustum.setFromProjectionMatrix(viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    if ((swapIn -= dt) <= 0) {
      swapIn = 0.5;
      // Out of sight and far behind: gone, to come back somewhere nearer.
      for (const a of agents) {
        if (!a.alive || a.leader) continue;
        const d = Math.hypot(a.mover.x - me.x, a.mover.z - me.z);
        if (d > SPAWN.gone && maySwap(d, inView(a.mover.x, a.person.position.y, a.mover.z) || (a.follower !== null && inView(a.follower.mover.x, 0, a.follower.mover.z)))) {
          if (a.talk) { const t = a.talk; for (const m of [...t.members]) kill(m); taken[t.spot] = 0; talks.splice(talks.indexOf(t), 1); } else kill(a);
        }
      }
      // Too many for the hour: the farthest unseen ones leave first.
      while (living() > target()) {
        let worst: Agent | null = null;
        let far = SPAWN.near;
        for (const a of agents) {
          if (!a.alive || a.leader || a.talk) continue;
          const d = Math.hypot(a.mover.x - me.x, a.mover.z - me.z);
          if (d > far && maySwap(d, inView(a.mover.x, a.person.position.y, a.mover.z))) { far = d; worst = a; }
        }
        if (!worst) break;
        kill(worst);
      }
      populate(false);
    }
    for (const t of [...talks]) talkUpdate(t, dt, now);
    let drawn = 0;
    let full = 0;
    let shadows = 0;
    for (const a of agents) {
      if (!a.alive) continue;
      const p = a.person.position;
      const d = Math.hypot(p.x - me.x, p.z - me.z);
      const dc = Math.hypot(p.x - camera.x, p.z - camera.z);
      const near = d < 40;
      // Far away nobody needs to make way: just keep to the route.
      if (near || (frame + a.seed) % 3 === 0) {
        const step = near ? dt : dt * 3;
        if (a.state !== 'talk') think(a, step, now, near);
        if (near) react(a, dt, d, now);
      }
      if (a.state !== 'sit') p.y = groundAt(p.x, p.z);
      // Walking but getting nowhere: find another way; if that fails too, leave when unseen.
      if (a.state === 'walk' && (a.stuckT += dt) > 4) {
        const moved = Math.hypot(p.x - a.stuckX, p.z - a.stuckZ);
        a.stuckT = 0;
        a.stuckX = p.x;
        a.stuckZ = p.z;
        if (moved < 0.5) {
          a.stuck++;
          if (a.stuck > 2 && !inView(p.x, p.y, p.z)) { kill(a); continue; }
          plan(a);
        } else a.stuck = 0;
      }
      a.mover.vx = (p.x - a.lastX) / Math.max(dt, 1e-4);
      a.mover.vz = (p.z - a.lastZ) / Math.max(dt, 1e-4);
      a.mover.x = a.lastX = p.x;
      a.mover.z = a.lastZ = p.z;
      const seen = dc < 170 && inView(p.x, p.y, p.z);
      a.person.object.visible = seen;
      if (a.bag) a.bag.visible = seen && a.state !== 'sit';
      if (!seen) { a.acc = Math.min(a.acc + dt, 0.3); continue; }
      drawn++;
      // Fewer pose updates the farther away; a hand's twitch is invisible at 60 m.
      const rate = dc < 22 ? 1 : dc < 45 ? 2 : dc < 80 ? 3 : 6;
      a.acc += dt;
      if ((frame + a.seed) % rate === 0) {
        a.person.update(Math.min(a.acc, 0.25));
        a.acc = 0;
        full++;
      }
      const shadow = dc < 28;
      if (shadow !== a.shadow) { a.shadow = shadow; for (const m of a.meshes) m.castShadow = shadow; }
      if (shadow) shadows++;
      if (a.bag && a.bag.visible) {
        a.person.right.bone.getWorldPosition(v);
        a.bag.position.copy(v);
        a.bag.rotation.y = a.person.yaw + Math.PI / 2;
        a.bag.castShadow = shadow;
      }
    }
    flock.update(dt, now, camera, crowd, player ? me : null);
    beyond.update(dt, camera);
    lifeStats.ms = lifeStats.ms * 0.9 + (performance.now() - t0) * 0.1;
    lifeStats.alive = living();
    lifeStats.drawn = drawn;
    lifeStats.full = full;
    lifeStats.shadows = shadows;
  };

  return {
    setHour: (h) => { hour = h; reset(); beyond.setHour(h); },
    update,
    reset: () => { reset(); beyond.reset(); },
    settle: () => { frame = 0; swapIn = 0; scanIn = 0; },
  };
}
