import { PerspectiveCamera, Scene, Vector3 } from 'three';
import type { Actor, Place } from '../src/places/place';
import { PLAN } from '../src/places/redsea/plan';
import { JOURNEYS, type BeatId } from '../src/play/beats';
import { styleOf } from '../src/play/cast';
import { Director } from '../src/play/director';
import type { Item } from '../src/play/item';
import { newEvening, type Evening } from '../src/play/journal';
import type { Moment, MomentBuilder } from '../src/play/moment';
import { Timeline } from '../src/play/timeline';
import { actor } from '../src/world/build';
import { CollisionWorld } from '../src/world/collision';
import { loadPerson } from './support/body';
import { describe as group, expect as want, it as check } from 'vitest';

/*
 * Marsa Sadaf's moments run headless against a real director with real bodies, on the plan's
 * own ground, and a stand-in game: the player is moved by hand, prompts pressed and replies
 * picked like a player would. Several moments can be loaded at once (the day's one Baba is
 * listed by the plank and borrowed by the bread and the boat); the last one is the one tested.
 */

const DT = 1 / 15;

export interface SeaRig {
  moment: Moment;
  moments: Moment[];
  director: Director;
  player: Actor;
  evening: Evening;
  said: string[];
  carried: (Item | null)[];
  leaving: { on: boolean };
  /** What the next `loan.keys` calls answer, in order; empty answers ''. */
  keys: string[];
  step(seconds: number): Promise<void>;
  until(test: () => boolean, seconds: number): Promise<boolean>;
  press(id: string): boolean;
  prompts(): string[];
  reply(id: string): boolean;
  replies(): string[];
  /** Put her here, facing +z. */
  at(x: number, z: number): void;
  /** Walk her to here over `seconds`, as a player pushing the stick would. */
  walkTo(x: number, z: number, seconds: number): Promise<void>;
  /** The ending told for this moment, if any. */
  told(): string | null;
}

const cast = { person: (name: string) => loadPerson(name, styleOf(name)) };

/** The ball's markings are painted on a canvas; nothing here looks at them. */
function canvasStub(): void {
  const ctx: unknown = new Proxy({}, { get: () => () => ({ width: 10 }), set: () => true });
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ getContext: () => ctx, width: 0, height: 0, style: {} }) };
}

export async function seaRig(make: MomentBuilder | MomentBuilder[], beat: BeatId): Promise<SeaRig> {
  canvasStub();
  const builders = Array.isArray(make) ? make : [make];
  const scene = new Scene();
  const world = new CollisionWorld({ ...PLAN.area });
  const placeTime = new Timeline();
  const player = actor('yara', await loadPerson('mara', 'f'), world, placeTime);
  player.person.ground = PLAN.ground;
  scene.add(player.person.object);
  const place = { id: 'redsea', scene, world, actors: [player], vehicles: [], open: { ground: PLAN.ground, onRoad: PLAN.onRoad, crowd: null } } as unknown as Place;
  // A camera high above and far off: nobody is ever in view, so people are put home at once.
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 500);
  camera.position.set(0, 900, 0);
  camera.lookAt(0, 1000, 1);
  camera.updateMatrixWorld(true);
  const times: Timeline[] = [];
  const moments: Moment[] = [];
  for (const b of builders) {
    const time = new Timeline();
    times.push(time);
    moments.push(await b({ keep: () => {}, kit: {} as never, cast, stage: { camera } as never, time, place }));
  }
  const moment = moments[moments.length - 1];
  const evening = newEvening();
  const said: string[] = [];
  const carried: (Item | null)[] = [];
  const leaving = { on: false };
  const keys: string[] = [];
  const director = new Director({
    player: () => player, car: () => null, carry: (i) => carried.push(i), sound: () => {}, changed: () => {},
    borrow: async (run) => {
      const start = player.person.position.clone();
      return run({
        left: () => leaving.on || player.person.position.distanceTo(start) > 1.2,
        walkTo: async (stand) => { player.person.place(stand.x, stand.z, stand.yaw); start.copy(player.person.position); return !leaving.on; },
        keys: async () => keys.shift() ?? '', view: () => {},
      });
    },
    speak: (_at, name, text) => { said.push(`${name}: ${text}`); return () => {}; },
    think: (text) => { said.push(`(${text})`); return () => {}; },
  }, () => evening);
  director.load(moments.map((m, i) => ({ moment: m, time: times[i] })));
  const journey = JOURNEYS.redsea;
  director.begin(journey.beats.find((b) => b.id === beat)!);
  const everyone = (): Actor[] => [player, ...new Set(moments.flatMap((m) => m.actors))];
  let clock = 0;
  const step = async (seconds: number): Promise<void> => {
    for (let t = 0; t < seconds; t += DT) {
      clock += DT;
      director.update(DT, clock, true);
      placeTime.update(DT);
      for (const a of everyone()) if (a !== player && !a.manual) a.walker.follow(DT);
      if (player.walker.busy) player.walker.follow(DT);
      for (const a of everyone()) { a.hands.beforeBody(DT); a.person.update(DT); a.hands.afterBody(DT); }
      for (let i = 0; i < 8; i++) await Promise.resolve();
    }
  };
  const r: SeaRig = {
    moment, moments, director, player, evening, said, carried, leaving, keys, step,
    until: async (test, seconds) => { for (let t = 0; t < seconds && !test(); t += 0.25) await step(0.25); return test(); },
    prompts: () => [...director.prompts()].map((p) => p.id.split(':')[1]),
    press: (id) => {
      const p = [...director.prompts()].find((x) => x.id.endsWith(`:${id}`));
      if (!p) return false;
      const at = p.at();
      if (Math.hypot(at.x - player.person.position.x, at.z - player.person.position.z) > p.reach + 0.5) player.person.place(at.x - 0.6, at.z, Math.PI / 2);
      p.run();
      return true;
    },
    reply: (id) => { const o = director.replies; if (!o || !o.replies.some((x) => x.id === id)) return false; o.pick(id); return true; },
    replies: () => director.replies?.replies.map((x) => x.id) ?? [],
    at: (x, z) => player.person.place(x, z, 0),
    walkTo: async (x, z, seconds) => {
      const from = player.person.position.clone();
      const to = new Vector3(x, 0, z);
      const n = Math.max(1, Math.round(seconds / 0.25));
      for (let i = 1; i <= n; i++) {
        const p = from.clone().lerp(to, i / n);
        player.person.place(p.x, p.z, Math.atan2(to.x - from.x, to.z - from.z));
        await step(0.25);
      }
    },
    told: () => evening.echoes.find((e) => e.id === moment.id)?.text ?? null,
  };
  return r;
}

/** As when the stretch ends: stopped, the player put elsewhere, everything reset. Then nothing may be left held, walking or seated. */
export async function settle(r: SeaRig): Promise<string[]> {
  r.director.stop();
  r.at(500, 500);
  for (const m of r.moments) m.reset();
  await r.step(0.5);
  const wrong: string[] = [];
  for (const m of r.moments) for (const a of m.actors) {
    if (a.walker.busy) wrong.push(`${m.id} ${a.name} walking`);
    if (a.manual) wrong.push(`${m.id} ${a.name} manual`);
    if (a.hands.item && !a.hands.item.spec.id.startsWith('plane') && !a.hands.item.spec.id.includes('spool')) wrong.push(`${m.id} ${a.name} holding ${a.hands.item.spec.id}`);
  }
  if (r.player.hands.item) wrong.push(`player holding ${r.player.hands.item.spec.id}`);
  if (r.player.person.seat) wrong.push('player seated');
  if ([...r.director.prompts()].length) wrong.push(`prompts left: ${r.prompts().join(',')}`);
  return wrong;
}

// This file is the rig the Marsa Sadaf story and activity tests share (kept under a name the
// story tests own); its one check is that a moment loads on the plan's ground.
group('redsea rig', () => {
  check('loads a moment on the plan ground', async () => {
    const { smallSandal } = await import('../src/stories/redsea/sandal');
    const r = await seaRig(smallSandal, 'sea-afternoon');
    want(r.moment.id).toBe('sea-sandal');
    want(await settle(r)).toEqual([]);
  }, 60_000);
});
