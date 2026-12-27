import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { expect } from 'vitest';
import type { Actor, Motion, Place } from '../src/places/place';
import { JOURNEYS, type BeatId } from '../src/play/beats';
import { styleOf } from '../src/play/cast';
import { Director } from '../src/play/director';
import type { Item } from '../src/play/item';
import { newEvening, type Evening } from '../src/play/journal';
import type { Loan, Moment, MomentBuilder } from '../src/play/moment';
import { Timeline } from '../src/play/timeline';
import { actor } from '../src/world/build';
import { CollisionWorld } from '../src/world/collision';
import { ground as planGround } from '../src/places/stockholm/plan';
import { standsStill } from '../src/stories/stockholm/kit';
import { loadPerson } from './support/body';

/*
 * A stand-in for the game around one of Gamla stan's moments: a real director, real bodies,
 * an empty island (flat, no walls) and a player moved by hand. Prompts are pressed and replies
 * picked like a player would. Shared by the stockholm story and activity tests.
 */

export const DT = 1 / 15;

export interface Rig {
  moment: Moment;
  director: Director;
  player: Actor;
  place: Place;
  evening: Evening;
  said: string[];
  /** Every sound a moment played, by name. */
  sounds: string[];
  carried: (Item | null)[];
  scene: Scene;
  world: CollisionWorld;
  leaving: { on: boolean };
  keys: { next: string };
  motion: { now: Motion | null };
  step(seconds: number): Promise<void>;
  until(test: () => boolean, seconds: number): Promise<boolean>;
  press(id: string): boolean;
  prompts(): string[];
  replies(): string[];
  reply(id: string): boolean;
  at(x: number, z: number, yaw?: number): void;
  /** Walk the player toward a point at a walking pace for some seconds, as the keys would. */
  walk(x: number, z: number, seconds: number, pace?: number): Promise<void>;
  ending(): string | undefined;
  state(): string | undefined;
}

const bodies = new Map<string, Promise<unknown>>();
export const cast = { person: (name: string) => { const p = loadPerson(name === 'saga' ? 'volunteer' : name, styleOf(name)); bodies.set(name, p); return p; } };

export const beat = (id: BeatId) => JOURNEYS.stockholm.beats.find((b) => b.id === id)!;

export async function rig(make: MomentBuilder, at: BeatId, ground: (x: number, z: number) => number = planGround): Promise<Rig> {
  const scene = new Scene();
  const world = new CollisionWorld({ x0: -130, x1: 130, z0: -200, z1: 190 });
  const placeTime = new Timeline();
  const player = actor('saga', await loadPerson('volunteer', 'f'), world, placeTime);
  player.person.ground = ground;
  scene.add(player.person.object);
  const motion = { now: null as Motion | null };
  const place = { id: 'stockholm', playerName: 'saga', scene, world, actors: [player], open: { ground, crowd: null, onRoad: () => false }, motionFor: () => motion.now } as unknown as Place;
  const own = new Timeline();
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 500);
  camera.position.set(0, 30, 0);
  const moment = await make({ keep: () => {}, kit: {} as never, cast, stage: { camera } as never, time: own, place });
  const evening = newEvening();
  const said: string[] = [];
  const sounds: string[] = [];
  const carried: (Item | null)[] = [];
  const leaving = { on: false };
  const keys = { next: '' };
  const director = new Director({
    player: () => player, car: () => null, carry: (i) => carried.push(i), sound: (name: string) => { sounds.push(name); }, changed: () => {},
    borrow: async (run) => {
      const start = player.person.position.clone();
      const loan: Loan = {
        // Walking off is the stick; a story that seats her somewhere has moved her, not she.
        left: () => leaving.on || (!player.person.seat && player.person.position.distanceTo(start) > 1.2),
        walkTo: async (stand) => { player.person.place(stand.x, stand.z, stand.yaw); start.copy(player.person.position); return !leaving.on; },
        keys: async (actions, seconds = 1e9) => {
          for (let t = 0; t < seconds && !keys.next && !leaving.on; t += DT) await own.wait(DT);
          const k = keys.next;
          keys.next = '';
          return actions.some((a) => a.key === k) ? k : '';
        },
        view: () => {},
      };
      return run(loan);
    },
    speak: (_at, name, text) => { said.push(`${name}: ${text}`); return () => {}; },
    think: (text) => { said.push(`(${text})`); return () => {}; },
  }, () => evening);
  director.load([{ moment, time: own }]);
  director.begin(beat(at));
  let clock = 0;
  const everyone = (): Actor[] => [player, ...moment.actors];
  const step = async (seconds: number): Promise<void> => {
    for (let t = 0; t < seconds; t += DT) {
      clock += DT;
      camera.updateMatrixWorld(true);
      director.update(DT, clock, true);
      placeTime.update(DT);
      for (const a of moment.actors) if (!a.manual) a.walker.follow(DT);
      for (const a of everyone()) { a.hands.beforeBody(DT); a.person.update(DT); a.hands.afterBody(DT); }
      for (let i = 0; i < 8; i++) await Promise.resolve();
    }
  };
  const r: Rig = {
    moment, director, player, place, evening, said, sounds, carried, scene, world, leaving, keys, motion, step,
    until: async (test, seconds) => { for (let t = 0; t < seconds && !test(); t += 0.25) await step(0.25); return test(); },
    prompts: () => [...director.prompts()].map((p) => p.id.split(':')[1]),
    replies: () => director.replies?.replies.map((x) => x.id) ?? [],
    press: (id) => {
      const p = [...director.prompts()].find((x) => x.id === `${moment.id}:${id}`);
      if (!p) return false;
      const a = p.at();
      if (Math.hypot(a.x - player.person.position.x, a.z - player.person.position.z) > p.reach + 0.5) player.person.place(a.x - 0.6, a.z, Math.PI / 2);
      p.run();
      return true;
    },
    reply: (id) => { const o = director.replies; if (!o || !o.replies.some((x) => x.id === id)) return false; o.pick(id); return true; },
    at: (x, z, yaw = 0) => player.person.place(x, z, yaw),
    walk: async (x, z, seconds, pace = 1.4) => {
      for (let t = 0; t < seconds; t += DT) {
        const p = player.person.position;
        const d = Math.hypot(x - p.x, z - p.z);
        if (d < 0.1) { player.person.speed = 0; await step(DT); continue; }
        player.walker.steer((x - p.x) / d * (pace / 1.5), (z - p.z) / d * (pace / 1.5), false, DT);
        await step(DT);
      }
    },
    ending: () => r.evening.echoes.find((e) => e.id === moment.id)?.text,
    state: () => r.evening.moments[moment.id]?.state,
  };
  return r;
}

/** Everything a story must give back, whatever happened. */
export async function clean(r: Rig, holdingAllowed = false): Promise<void> {
  r.director.stop();
  r.at(120, 180);
  r.moment.reset();
  // Long enough for a hand that was letting go to finish opening.
  await r.step(1.2);
  for (const a of r.moment.actors) {
    expect(a.hands.item, `${r.moment.id} ${a.name} holding`).toBeNull();
    expect(a.walker.busy, `${r.moment.id} ${a.name} walking`).toBe(false);
    // Skaters are carried by their own motion (it holds a seat): that is not a walk left on.
    expect((a.manual ?? false) && !a.person.seat && !standsStill(a), `${r.moment.id} ${a.name} manual`).toBe(false);
  }
  if (!holdingAllowed) expect(r.player.hands.item).toBeNull();
  expect(r.player.person.seat).toBeNull();
  expect(r.player.person.arms.R.weight + r.player.person.arms.L.weight, 'player arms free').toBeLessThan(0.01);
  expect([...r.director.prompts()]).toEqual([]);
}

/** Wait for the moment to be over, one way or another. */
export const over = (r: Rig, seconds = 90): Promise<boolean> => r.until(() => ['done', 'left'].includes(r.state() ?? ''), seconds);

export { Vector3 };
