import { PerspectiveCamera, Scene, Vector3 } from 'three';
import type { Actor, Place } from '../src/places/place';
import { BEATS, JOURNEYS, type BeatId } from '../src/play/beats';
import { styleOf } from '../src/play/cast';
import { Director } from '../src/play/director';
import type { Item } from '../src/play/item';
import { newEvening, type Evening } from '../src/play/journal';
import type { Moment, MomentBuilder } from '../src/play/moment';
import { Timeline } from '../src/play/timeline';
import type { Vehicle } from '../src/play/vehicle';
import { actor } from '../src/world/build';
import { CollisionWorld } from '../src/world/collision';
import { loadPerson } from './support/body';

/*
 * A stand-in game for Siwa's stories, headless: a real director, real bodies and hands, the
 * player moved by hand, prompts pressed and replies picked as a player would. Shared by the
 * siwa-stories and siwa-things tests.
 */

export const DT = 1 / 15;
export const SIWA = { x0: -200, x1: 200, z0: -170, z1: 200 };

export interface Rig {
  moment: Moment;
  director: Director;
  player: Actor;
  evening: Evening;
  said: string[];
  carried: (Item | null)[];
  place: Place;
  car: { v: Vehicle | null };
  leaving: { on: boolean };
  /** A key pressed while the body is lent (E to get off, say): taken by the next `keys` wait. */
  key: { now: string };
  step(seconds: number): Promise<void>;
  until(test: () => boolean, seconds: number): Promise<boolean>;
  press(id: string): boolean;
  prompts(): string[];
  replies(): string[];
  reply(id: string): boolean;
  at(x: number, z: number, yaw?: number): void;
  /** Walk the player toward a point at `speed` m/s for `seconds`, as the walking keys would. */
  walkTo(x: number, z: number, seconds: number, speed?: number): Promise<void>;
  ending(): { title: string; text: string } | null;
  state(): string | undefined;
}

const cast = { person: (name: string) => loadPerson(name, styleOf(name)) };

/** A car that can be got into and out of, standing at `at`. */
export function fakeCar(at = new Vector3(72, 0, 140.5), yaw = Math.PI / 2): Vehicle & { inside: Actor[] } {
  const inside: Actor[] = [];
  const position = at.clone();
  const car = {
    id: 'toyota', kind: 'car', prompt: 'Get in', object: new Scene(), position, yaw, speed: 0, driver: null as Actor | null, passengers: inside, inside, onEvent: null,
    door: (side: 'driver' | 'passenger') => ({ x: position.x + (side === 'driver' ? -0.9 : -0.9), z: position.z + (side === 'driver' ? -1.1 : 1.1), yaw: 0 }),
    enter: async (who: Actor) => { inside.push(who); who.person.seat = { hip: position.clone().setY(0.9), yaw }; },
    exit: async (who: Actor) => { inside.splice(inside.indexOf(who), 1); who.person.seat = null; who.person.place(position.x - 0.9, position.z + 1.6, 0); return true; },
    drop: (who: Actor) => { const i = inside.indexOf(who); if (i >= 0) inside.splice(i, 1); who.person.seat = null; },
    drive: () => {}, update: () => {}, reset: () => {},
  };
  return car as unknown as Vehicle & { inside: Actor[] };
}

export async function rig(make: MomentBuilder, beat: BeatId, o: { car?: Vehicle } = {}): Promise<Rig> {
  const scene = new Scene();
  const world = new CollisionWorld({ ...SIWA });
  const placeTime = new Timeline();
  const player = actor('omar', await loadPerson('teen', 'm'), world, placeTime);
  scene.add(player.person.object);
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 500);
  camera.position.set(0, 400, 0);
  camera.lookAt(0, 0, 1);
  camera.updateMatrixWorld(true);
  const place = { id: 'siwa', scene, world, actors: [player], vehicles: o.car ? [o.car] : [], drops: [], hotspots: [] } as unknown as Place;
  const own = new Timeline();
  const moment = await make({ keep: () => {}, kit: {} as never, cast, stage: { camera } as never, time: placeTime, place });
  const evening = newEvening();
  const said: string[] = [];
  const carried: (Item | null)[] = [];
  const car = { v: null as Vehicle | null };
  const leaving = { on: false };
  const key = { now: '' };
  /** A `keys` wait going on: it ends with the key pressed, or '' when the player leaves or the time is up. */
  const waits: { actions: string[]; until: number; done: (k: string) => void }[] = [];
  let clock = 0;
  const director = new Director({
    player: () => player, car: () => car.v, carry: (i) => carried.push(i), sound: () => {}, changed: () => {},
    borrow: async (run) => {
      if (car.v) return null;
      const start = player.person.position.clone();
      return run({
        // Seated on something that moves, the body goes with it: only walking off is leaving.
        left: () => leaving.on || (!player.person.seat && player.person.position.distanceTo(start) > 1.2),
        walkTo: async (stand) => { player.person.place(stand.x, stand.z, stand.yaw); start.copy(player.person.position); return !leaving.on; },
        keys: (actions, seconds) => new Promise<string>((done) => {
          if (leaving.on) { done(''); return; }
          // With no time given, the first key is pressed at once, as a player standing there would.
          if (seconds === undefined) { done(actions[0]?.key ?? ''); return; }
          waits.push({ actions: actions.map((a) => a.key), until: clock + seconds, done });
        }),
        view: () => {},
      });
    },
    speak: (_at, name, text) => { said.push(`${name}: ${text}`); return () => {}; },
    think: (text) => { said.push(`(${text})`); return () => {}; },
  }, () => evening);
  director.load([{ moment, time: own }]);
  const b = BEATS.find((x) => x.id === beat) ?? JOURNEYS.siwa.beats.find((x) => x.id === beat)!;
  director.begin(b);
  const everyone = (): Actor[] => [player, ...moment.actors];
  const step = async (seconds: number): Promise<void> => {
    for (let t = 0; t < seconds; t += DT) {
      clock += DT;
      for (const w of [...waits]) {
        const k = leaving.on ? '' : w.actions.includes(key.now) ? key.now : clock >= w.until ? '' : null;
        if (k === null) continue;
        if (k) key.now = '';
        waits.splice(waits.indexOf(w), 1);
        w.done(k);
      }
      director.update(DT, clock, true);
      placeTime.update(DT);
      for (const a of moment.actors) if (!a.manual) a.walker.follow(DT);
      for (const a of everyone()) { a.hands.beforeBody(DT); a.person.update(DT); a.hands.afterBody(DT); }
      for (let i = 0; i < 8; i++) await Promise.resolve();
    }
  };
  const r: Rig = {
    moment, director, player, evening, said, carried, place, car, leaving, key, step,
    until: async (test, seconds) => { for (let t = 0; t < seconds && !test(); t += 0.25) await step(0.25); return test(); },
    prompts: () => [...director.prompts()].map((p) => p.id.split(':')[1]),
    replies: () => director.replies?.replies.map((x) => x.id) ?? [],
    press: (id) => {
      const p = [...director.prompts()].find((x) => x.id === `${moment.id}:${id}`);
      if (!p) return false;
      const at = p.at();
      if (Math.hypot(at.x - player.person.position.x, at.z - player.person.position.z) > p.reach + 0.5) player.person.place(at.x - 0.6, at.z, Math.PI / 2);
      p.run();
      return true;
    },
    reply: (id) => { const o = director.replies; if (!o || !o.replies.some((x) => x.id === id)) return false; o.pick(id); return true; },
    at: (x, z, yaw = 0) => player.person.place(x, z, yaw),
    walkTo: async (x, z, seconds, speed = 1.5) => {
      for (let t = 0; t < seconds; t += DT) {
        const p = player.person.position;
        const dx = x - p.x;
        const dz = z - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.1) { player.person.speed = 0; await step(DT); continue; }
        const v = Math.min(speed * DT, d);
        player.person.place(p.x + (dx / d) * v, p.z + (dz / d) * v, Math.atan2(dx, dz));
        player.person.speed = speed;
        await step(DT);
      }
      player.person.speed = 0;
    },
    ending: () => evening.echoes.find((e) => e.id === moment.id) ?? null,
    state: () => evening.moments[moment.id]?.state,
  };
  return r;
}

/** Everything a story must give back, whatever happened: as when the stretch ends. */
export async function clean(r: Rig, expect: (v: unknown, m?: string) => { toBe(x: unknown): void; toBeNull(): void; toEqual(x: unknown): void }): Promise<void> {
  r.director.stop();
  r.at(-190, -160);
  r.moment.reset();
  await r.step(0.4);
  for (const a of r.moment.actors) {
    expect(a.hands.item, `${r.moment.id} ${a.name} holding`).toBeNull();
    expect(a.walker.busy && !a.person.object.visible, `${r.moment.id} ${a.name} walking unseen`).toBe(false);
    expect(a.manual ?? false, `${r.moment.id} ${a.name} manual`).toBe(false);
  }
  expect(r.player.hands.item, 'player holding').toBeNull();
  expect(r.player.person.seat, 'player seated').toBeNull();
  expect([...r.director.prompts()], 'prompts left').toEqual([]);
}

// The rig is shared by tests/siwa-stories.test.ts and tests/siwa-things.test.ts; it checks itself here.
import { describe, expect as want, it } from 'vitest';
describe('siwa story rig', () => {
  it('walks the player at the speed asked', async () => {
    const r = await rig(async () => ({ id: 'none', title: '', notice: '', beats: ['siwa-morning'], at: new Vector3(), radius: 1, endings: {}, actors: [], run: async () => null, reset: () => {} }), 'siwa-morning');
    r.at(0, 0);
    await r.walkTo(0, 10, 2, 1.5);
    want(r.player.person.position.z).toBeCloseTo(3, 0);
  }, 30_000);
});
