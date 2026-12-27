import { Scene, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Actor, Place } from '../src/places/place';
import { TOWN } from '../src/places/town-plan';
import { BEATS, type BeatId } from '../src/play/beats';
import { styleOf } from '../src/play/cast';
import { Director } from '../src/play/director';
import type { Item } from '../src/play/item';
import { newEvening, type Evening } from '../src/play/journal';
import type { Moment, MomentBuilder } from '../src/play/moment';
import { Timeline } from '../src/play/timeline';
import type { RoadEvent, Vehicle } from '../src/play/vehicle';
import { townStories } from '../src/stories/town-stories';
import { actor } from '../src/world/build';
import { CollisionWorld } from '../src/world/collision';
import { loadPerson } from './support/body';

/*
 * Every town story, run headless against a real director with real bodies and a stand-in
 * game: the player is moved by hand, prompts are pressed and replies picked like a player
 * would, and after each run reset() must leave nothing behind.
 */

const DT = 1 / 15;

interface Rig {
  moment: Moment;
  director: Director;
  player: Actor;
  evening: Evening;
  said: string[];
  carried: (Item | null)[];
  car: { v: Vehicle | null };
  placeTime: Timeline;
  step(seconds: number): Promise<void>;
  until(test: () => boolean, seconds: number): Promise<boolean>;
  press(id: string): boolean;
  prompts(): string[];
  reply(id: string): boolean;
  at(x: number, z: number): void;
  road(e: RoadEvent): void;
  leaving: { on: boolean };
  scene: Scene;
}

const bodies = new Map<string, Promise<unknown>>();
const cast = { person: (name: string) => { const p = loadPerson(name, styleOf(name)); bodies.set(name, p); return p; } };

function fakeCar(): Vehicle & { inside: Actor[] } {
  const inside: Actor[] = [];
  const position = new Vector3(-20, 0, 1.55);
  const car = {
    id: 'noor-car', prompt: 'Get in', object: new Scene(), position, yaw: -Math.PI / 2, speed: 0, driver: null as Actor | null, passengers: inside, inside, onEvent: null,
    door: (side: 'driver' | 'passenger') => ({ x: position.x + (side === 'driver' ? -0.4 : 0.4), z: position.z + (side === 'driver' ? -1.2 : 1.2), yaw: 0 }),
    enter: async (who: Actor) => { inside.push(who); who.person.seat = { hip: position.clone(), yaw: 0 }; },
    exit: async (who: Actor) => { inside.splice(inside.indexOf(who), 1); who.person.seat = null; who.person.place(position.x, position.z + 1.5, 0); return true; },
    drive: () => {}, update: () => {}, reset: () => {},
  };
  return car as unknown as Vehicle & { inside: Actor[] };
}

async function rig(make: MomentBuilder, beat: BeatId): Promise<Rig & { carObj: ReturnType<typeof fakeCar> }> {
  const scene = new Scene();
  const world = new CollisionWorld({ ...TOWN });
  const placeTime = new Timeline();
  const player = actor('noor', await loadPerson('noor', 'f'), world, placeTime);
  scene.add(player.person.object);
  const carObj = fakeCar();
  const place = { id: 'town', scene, world, actors: [player], vehicles: [carObj] } as unknown as Place;
  const own = new Timeline();
  const moment = await make({ keep: () => {}, kit: {} as never, cast, stage: { camera: { position: new Vector3(0, 30, 0) } } as never, time: own, place });
  const evening = newEvening();
  const said: string[] = [];
  const carried: (Item | null)[] = [];
  const car = { v: null as Vehicle | null };
  const leaving = { on: false };
  const director = new Director({
    player: () => player, car: () => car.v, carry: (i) => carried.push(i), sound: () => {}, changed: () => {},
    borrow: async (run) => {
      if (car.v) return null;
      const start = player.person.position.clone();
      return run({
        left: () => leaving.on || player.person.position.distanceTo(start) > 1.2,
        walkTo: async (stand) => { player.person.place(stand.x, stand.z, stand.yaw); start.copy(player.person.position); return !leaving.on; },
        keys: async () => '', view: () => {},
      });
    },
    speak: (_at, name, text) => { said.push(`${name}: ${text}`); return () => {}; },
    think: (text) => { said.push(`(${text})`); return () => {}; },
  }, () => evening);
  director.load([{ moment, time: own }]);
  director.begin(BEATS.find((b) => b.id === beat)!);
  const everyone = (): Actor[] => [player, ...moment.actors];
  let clock = 0;
  const step = async (seconds: number): Promise<void> => {
    for (let t = 0; t < seconds; t += DT) {
      clock += DT;
      director.update(DT, clock, true);
      placeTime.update(DT);
      for (const a of moment.actors) if (!a.manual) a.walker.follow(DT);
      for (const a of everyone()) { a.hands.beforeBody(DT); a.person.update(DT); a.hands.afterBody(DT); }
      for (let i = 0; i < 8; i++) await Promise.resolve();
    }
  };
  const r: Rig & { carObj: ReturnType<typeof fakeCar> } = {
    moment, director, player, evening, said, carried, car, placeTime, leaving, carObj, scene,
    step,
    until: async (test, seconds) => { for (let t = 0; t < seconds && !test(); t += 0.5) await step(0.5); return test(); },
    prompts: () => [...director.prompts()].map((p) => p.id.split(':')[1]),
    press: (id) => {
      const p = [...director.prompts()].find((x) => x.id === `${moment.id}:${id}`);
      if (!p) return false;
      const at = p.at();
      // Like the game: E works only within reach.
      if (Math.hypot(at.x - player.person.position.x, at.z - player.person.position.z) > p.reach + 0.5) player.person.place(at.x - 0.6, at.z, Math.PI / 2);
      p.run();
      return true;
    },
    reply: (id) => { const o = director.replies; if (!o || !o.replies.some((x) => x.id === id)) return false; o.pick(id); return true; },
    at: (x, z) => player.person.place(x, z, 0),
    road: (e) => director.onRoad(e),
  };
  return r;
}

/** Everything a story must give back, whatever happened. */
async function clean(r: Rig, holdingAllowed = false): Promise<void> {
  // As when the beat ends: the director stops it, then puts it back.
  r.director.stop();
  // The game puts the player at the new beat's start before the stories are reset.
  r.at(500, 500);
  r.moment.reset();
  // Let whatever was waiting wake up and find itself cancelled, without starting it again.
  await r.step(0.3);
  for (const a of r.moment.actors) {
    expect(a.hands.item, `${r.moment.id} ${a.name} holding`).toBeNull();
    expect(a.walker.busy, `${r.moment.id} ${a.name} walking`).toBe(false);
    expect(a.manual ?? false, `${r.moment.id} ${a.name} manual`).toBe(false);
  }
  if (!holdingAllowed) expect(r.player.hands.item).toBeNull();
  expect(r.player.person.seat).toBeNull();
  expect([...r.director.prompts()]).toEqual([]);
}

const byId = new Map<string, MomentBuilder>();
beforeAll(async () => {
  const scene = new Scene();
  const world = new CollisionWorld({ ...TOWN });
  const t = new Timeline();
  const player = actor('noor', await loadPerson('noor', 'f'), world, t);
  const place = { id: 'town', scene, world, actors: [player], vehicles: [fakeCar()] } as unknown as Place;
  for (const make of townStories) {
    const m = await make({ keep: () => {}, kit: {} as never, cast, stage: { camera: { position: new Vector3() } } as never, time: new Timeline(), place });
    byId.set(m.id, make);
  }
}, 120_000);

const story = (id: string): MomentBuilder => { const m = byId.get(id); if (!m) throw new Error(`no story ${id}`); return m; };

describe('town stories: putting people back', () => {
  it('nobody is put back in view: a reset in sight walks them home, out of sight it places them', async () => {
    const { PerspectiveCamera } = await import('three');
    const { Homes } = await import('../src/stories/props-kit');
    const world = new CollisionWorld({ ...TOWN });
    const t = new Timeline();
    const a = actor('elder', await loadPerson('elder', 'f'), world, t);
    const home = { x: 0, z: 30, yaw: 0 };
    const cam = new PerspectiveCamera(50, 16 / 9, 0.1, 500);
    const homes = new Homes(cam);
    homes.add(a, home, () => a.person.place(home.x, home.z, home.yaw));
    // Looking straight at her from 8 m.
    a.person.place(0, 20, 0);
    cam.position.set(0, 1.6, 12);
    cam.lookAt(0, 1, 20);
    cam.updateMatrixWorld(true);
    homes.later(a);
    homes.update();
    expect(a.person.position.z).toBeCloseTo(20, 3);
    expect(a.walker.busy).toBe(true);
    // Turned away: placed at once.
    cam.lookAt(0, 1, 0);
    cam.updateMatrixWorld(true);
    homes.update();
    expect(a.person.position.z).toBeCloseTo(30, 3);
    expect(homes.idle).toBe(true);
    // Far off counts as out of sight too.
    a.person.place(0, 70, 0);
    cam.position.set(0, 1.6, 10);
    cam.lookAt(0, 1, 70);
    cam.updateMatrixWorld(true);
    homes.later(a);
    homes.update();
    expect(a.person.position.z).toBeCloseTo(30, 3);
  }, 60_000);
});

describe('town stories: shape', () => {
  it('every story names its file and keeps to the rules', async () => {
    const files = import.meta.glob<string>('../src/stories/*.ts', { query: '?raw', import: 'default', eager: true });
    for (const id of byId.keys()) {
      const code = files[`../src/stories/${id}.ts`];
      expect(code, `src/stories/${id}.ts`).toBeTruthy();
      // Lines people say stay short.
      for (const m of code.matchAll(/say\([^,]+, '[^']+', '((?:[^'\\]|\\.)+)'/g)) expect(m[1].length, m[1]).toBeLessThanOrEqual(92);
    }
  });

  it('two stories never sit within 12 m of each other in the same beat', async () => {
    const all: { id: string; beats: BeatId[]; at: Vector3 }[] = [];
    for (const [id, make] of byId) {
      const r = await rig(make, 'afternoon');
      const at = typeof r.moment.at === 'function' ? r.moment.at() : r.moment.at;
      all.push({ id, beats: r.moment.beats, at: at.clone() });
      expect(r.moment.radius).toBeGreaterThanOrEqual(8);
      expect(r.moment.radius).toBeLessThanOrEqual(14);
    }
    for (const a of all) for (const b of all) {
      if (a === b || !a.beats.some((x) => b.beats.includes(x))) continue;
      expect(Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z), `${a.id} / ${b.id}`).toBeGreaterThan(12);
    }
  }, 120_000);
});

describe('wallet', () => {
  const drop = async () => { const r = await rig(story('wallet'), 'afternoon'); r.at(12, 22); const ok = await r.until(() => r.prompts().includes('pick'), 30); if (!ok) console.log('NO DROP', r.said, r.evening.moments, r.moment.actors[0].person.position); return r; };
  it('falls, and can be handed back', async () => {
    const r = await drop();
    expect(r.said.join()).toMatch(/fell/);
    r.press('pick');
    await r.until(() => r.carried.length > 0, 8);
    expect(r.carried.at(-1)?.id).toBe('wallet');
    await r.step(1);
    expect(r.prompts()).toContain('give');
    r.press('give');
    await r.until(() => r.evening.moments.wallet?.state === 'done', 20);
    expect(r.evening.echoes.map((e) => e.id)).toEqual(['wallet']);
    expect(r.evening.echoes[0].title).toMatch(/gave/);
    expect(r.player.hands.item).toBeNull();
    await clean(r);
  }, 60_000);
  it('can be looked into, and her name called', async () => {
    const r = await drop();
    r.press('pick');
    await r.until(() => r.carried.length > 0, 8);
    await r.step(0.5);
    await r.until(() => r.reply('look'), 5);
    await r.until(() => r.said.some((x) => x.includes('Ines Marlow')), 10);
    await r.until(() => r.reply('call'), 10);
    await r.step(4);
    r.press('give');
    await r.until(() => r.evening.moments.wallet?.state === 'done', 20);
    expect(r.evening.echoes[0].title).toMatch(/name/);
    await clean(r);
  }, 60_000);
  it('can be left at the kiosk', async () => {
    const r = await drop();
    r.press('pick');
    await r.until(() => r.carried.length > 0, 8);
    await r.step(0.5);
    r.press('kiosk');
    await r.until(() => r.evening.moments.wallet?.state === 'done', 20);
    expect(r.evening.echoes[0].title).toMatch(/handed/);
    expect(r.carried.at(-1)).toBeNull();
    await clean(r);
  }, 60_000);
  it('can be left lying, and the beat can end while it is held', async () => {
    const r = await drop();
    r.at(-9, 21);
    await r.until(() => r.evening.moments.wallet?.state === 'done', 10);
    expect(r.evening.echoes[0]?.title).toMatch(/where it fell/);
    const q = await drop();
    q.press('pick');
    await q.until(() => q.carried.length > 0, 8);
    await clean(q);
    expect(q.carried.at(-1)).toBeNull();
  }, 60_000);
  it('carried far away it stays in hand and can be put down anywhere', async () => {
    const r = await drop();
    r.press('pick');
    await r.until(() => r.carried.length > 0, 8);
    // Well past where walking off used to end it, with the wallet still in hand.
    r.at(-30, 21);
    await r.step(3);
    expect(r.evening.moments.wallet?.state).not.toBe('left');
    expect(r.player.hands.item?.id).toBe('wallet');
    expect(r.prompts()).toContain('set');
    r.press('set');
    await r.until(() => r.player.hands.item === null, 10);
    r.at(-60, 21);
    await done(r, 10);
    expect(ending(r)).toMatch(/set the wallet down/);
    await clean(r);
  }, 60_000);
  it('a pause played just before a reset leaves no NaN in her bones', async () => {
    const r = await drop();
    const ines = r.moment.actors[0];
    // What used to happen when a called-off walk started her look-around in the same frame as the reset.
    ines.person.play('f_idle_look_around_01', { fade: 0.4 });
    r.director.stop();
    r.moment.reset();
    await r.step(0.5);
    ines.person.object.updateMatrixWorld(true);
    let bad = false;
    ines.person.object.traverse((o) => { if (o.matrixWorld.elements.some((x) => !Number.isFinite(x))) bad = true; });
    expect(bad).toBe(false);
  }, 60_000);
});

/** Meet a story: stand at a point and wait until it is going on. */
async function meet(id: string, beat: BeatId, x: number, z: number, settle = 2): Promise<Awaited<ReturnType<typeof rig>>> {
  const r = await rig(story(id), beat);
  r.at(x, z);
  await r.step(settle);
  expect(r.evening.moments[id]?.state, `${id} met`).toBeTruthy();
  return r;
}
const done = (r: Rig, seconds = 90): Promise<boolean> => r.until(() => ['done', 'left'].includes(r.evening.moments[r.moment.id]?.state ?? ''), seconds);
const ending = (r: Rig): string | undefined => r.evening.echoes.find((e) => e.id === r.moment.id)?.title;

describe('lost-child', () => {
  for (const [reply, title] of [['crouch', /crouched/], ['call', /called/]] as const) {
    it(`${reply}`, async () => {
      const r = await meet('lost-child', 'afternoon', 37.5, 32.5);
      await r.until(() => r.reply(reply), 10);
      await done(r);
      expect(ending(r)).toMatch(title);
      expect(r.said.join('\n')).toMatch(/Mo!/);
      await clean(r);
    }, 60_000);
  }
  it('walking along together', async () => {
    const r = await meet('lost-child', 'afternoon', 37.5, 32.5);
    await r.until(() => r.reply('ask'), 10);
    await r.until(() => r.reply('walk'), 15);
    // Walk toward the green coat; he follows.
    for (let x = 37; x > 28; x -= 1) { r.player.person.place(x, 33, -Math.PI / 2); await r.step(0.6); }
    await done(r);
    expect(ending(r)).toMatch(/walked/);
    await clean(r);
  }, 60_000);
  it('telling the stall keeper', async () => {
    const r = await meet('lost-child', 'afternoon', 37.5, 32.5);
    await r.step(1);
    r.press('stall');
    await done(r);
    expect(ending(r)).toMatch(/stall keeper/);
    await clean(r);
  }, 60_000);
  it('silence near by, and walking past, both end well', async () => {
    const r = await meet('lost-child', 'afternoon', 37.5, 32.5);
    await done(r);
    expect(ending(r)).toMatch(/stayed near/);
    const q = await meet('lost-child', 'afternoon', 37.5, 30);
    q.at(10, 10);
    await done(q);
    expect(q.evening.moments['lost-child'].state).toBe('left');
    expect(q.said.join('\n')).toMatch(/Mo!/);
    await clean(q);
  }, 60_000);
});

describe('football', () => {
  it('rolls toward the road; watching it is an answer', async () => {
    const r = await meet('football', 'afternoon', -40, 9, 1);
    await done(r, 120);
    expect(r.said.join('\n')).toMatch(/kerb/);
    expect(ending(r)).toMatch(/watched/);
    const ball = r.moment.actors.length;
    expect(ball).toBe(3);
    await clean(r);
  }, 60_000);
  it('can be stopped with a foot and kicked back', async () => {
    const r = await meet('football', 'afternoon', -40, 9, 1);
    // Stand in the line of the long ball.
    await r.until(() => r.said.some((x) => x.includes('Not that hard')), 60);
    r.at(-53, 12.4);
    await r.until(() => r.prompts().includes('kick'), 10);
    await r.step(1.5);
    r.press('kick');
    await done(r, 60);
    expect(ending(r)).toMatch(/kicked/);
    await clean(r);
  }, 60_000);
  it('the ball is not left lying about outside its part of the evening', async () => {
    const r = await meet('football', 'afternoon', -40, 9, 1);
    const ball = r.scene.getObjectByName('story-football')!;
    expect(ball.visible).toBe(true);
    r.director.begin(BEATS.find((b) => b.id === 'evening')!);
    await r.step(1);
    expect(ball.visible).toBe(false);
  }, 60_000);
  it('walking away leaves them playing', async () => {
    const r = await meet('football', 'afternoon', -40, 9, 1);
    r.at(-80, 12);
    await r.step(30);
    expect(r.evening.echoes).toEqual([]);
    await clean(r);
  }, 60_000);
});

describe('crossing-elder', () => {
  it('a bag carried over to her gate', async () => {
    const r = await meet('crossing-elder', 'afternoon', -52, 27);
    r.press('carry');
    await r.until(() => r.carried.length > 0, 10);
    expect(r.carried[0]?.id).toBe('bag-heavy');
    await r.until(() => r.prompts().includes('set'), 60);
    r.at(-65.5, 27.6);
    r.press('set');
    await done(r, 60);
    expect(ending(r)).toMatch(/carried/);
    expect(r.player.hands.item).toBeNull();
    await clean(r);
  }, 60_000);
  it('standing on the crossing', async () => {
    const r = await meet('crossing-elder', 'afternoon', -52, 27);
    r.at(-59, 26);
    await done(r, 60);
    expect(ending(r)).toMatch(/stood/);
    await clean(r);
  }, 60_000);
  it('stopping the car for her', async () => {
    const r = await meet('crossing-elder', 'afternoon', -52, 27);
    r.car.v = r.carObj;
    r.carObj.position.set(-61.7, 0, 34);
    r.at(-61.7, 34);
    await done(r, 60);
    expect(ending(r)).toMatch(/car/);
    r.car.v = null;
    await clean(r);
  }, 60_000);
  it('walking past: she crosses on her own', async () => {
    const r = await meet('crossing-elder', 'afternoon', -52, 27);
    r.at(-40, 20);
    await done(r, 120);
    expect(r.evening.echoes).toEqual([]);
    expect(r.moment.actors[0].person.position.x).toBeLessThan(-63);
    await clean(r);
  }, 60_000);
});

describe('photo', () => {
  it('taking his picture from a few steps back', async () => {
    const r = await meet('photo', 'afternoon', 4, -139);
    await r.until(() => r.reply('yes'), 20);
    await r.until(() => r.prompts().includes('shoot'), 30);
    expect(r.player.hands.item?.id).toBe('phone');
    r.player.person.place(4, -148.3, 0);
    r.press('shoot');
    await done(r, 40);
    expect(ending(r)).toMatch(/took Kenji's photo$/);
    // Given back by itself, then into his pocket: nobody is left holding it.
    expect(r.player.hands.item).toBeNull();
    expect(r.moment.actors[0].hands.item).toBeNull();
    await clean(r);
  }, 60_000);
  it('too close, and facing away', async () => {
    const r = await meet('photo', 'afternoon', 4, -139);
    await r.until(() => r.reply('yes'), 20);
    await r.until(() => r.prompts().includes('shoot'), 30);
    r.player.person.place(4, -145.2, 0);
    r.press('shoot');
    await done(r, 40);
    expect(ending(r)).toMatch(/up close/);
    const q = await meet('photo', 'afternoon', 4, -139);
    await q.until(() => q.reply('yes'), 20);
    await q.until(() => q.prompts().includes('shoot'), 30);
    q.player.person.place(4, -148.3, Math.PI);
    q.press('shoot');
    await done(q, 40);
    expect(ending(q)).toMatch(/the view/);
    await clean(q);
  }, 60_000);
  it('no, silence, and walking off with the phone', async () => {
    const r = await meet('photo', 'afternoon', 4, -139);
    await r.until(() => r.reply('no'), 20);
    await done(r, 30);
    expect(ending(r)).toMatch(/no to a photo/);
    expect(r.moment.actors[0].hands.item).toBeNull();
    await clean(r);
    const q = await meet('photo', 'afternoon', 4, -139);
    await done(q, 60);
    expect(q.evening.echoes).toEqual([]);
    const w = await meet('photo', 'afternoon', 4, -139);
    await w.until(() => w.reply('yes'), 20);
    await w.until(() => w.prompts().includes('shoot'), 30);
    // Walking off with his phone: he comes after it and takes it back.
    w.at(4, -125);
    await w.until(() => w.player.hands.item === null, 40);
    await done(w, 20);
    expect(w.player.hands.item).toBeNull();
    await clean(w);
    expect(w.carried.at(-1)).toBeNull();
  }, 60_000);
});

describe('queue', () => {
  const inLine = async () => {
    const r = await meet('queue', 'evening', 46, 22);
    r.press('join');
    await r.step(1);
    return r;
  };
  it('speaking up', async () => {
    const r = await inLine();
    await r.until(() => r.reply('spoke'), 20);
    await r.until(() => r.prompts().includes('buy'), 30);
    r.at(20, 5);
    await done(r, 60);
    expect(ending(r)).toMatch(/spoke up/);
    await clean(r);
  }, 60_000);
  it('giving her my place, then a coffee drunk and binned', async () => {
    const r = await inLine();
    await r.until(() => r.reply('gave'), 20);
    await r.until(() => r.prompts().includes('buy'), 30);
    r.press('buy');
    await r.until(() => r.carried.at(-1)?.id === 'coffee', 30);
    // Sipped while walking, with nothing to press; empty, it goes in the nearest bin.
    expect(r.prompts()).not.toContain('drink');
    await r.until(() => r.prompts().includes('bin'), 40);
    r.at(46.6, 35.2);
    r.press('bin');
    await done(r, 30);
    expect(ending(r)).toMatch(/gave up/);
    expect(r.carried.at(-1)).toBeNull();
    expect(r.player.hands.item).toBeNull();
    await clean(r);
  }, 60_000);
  it('waiting in silence, and only buying a coffee', async () => {
    const r = await inLine();
    await r.until(() => r.prompts().includes('buy'), 40);
    expect(r.said.join('\n')).toMatch(/Some people/);
    r.at(20, 5);
    await done(r, 30);
    expect(ending(r)).toMatch(/waited/);
    const q = await meet('queue', 'evening', 58, 20, 0.5);
    q.at(80, 30);
    await done(q, 90);
    expect(q.evening.echoes).toEqual([]);
    await clean(q);
  }, 60_000);
  it('the beat ending with a coffee in hand', async () => {
    const r = await inLine();
    await r.until(() => r.prompts().includes('buy'), 40);
    r.press('buy');
    await r.until(() => r.carried.at(-1)?.id === 'coffee', 30);
    await clean(r);
    expect(r.carried.at(-1)).toBeNull();
  }, 60_000);
  it('a coffee never binned ends in a pocket, and nobody stands in the road or in the player', async () => {
    const r = await inLine();
    await r.until(() => r.prompts().includes('buy'), 40);
    r.press('buy');
    await r.until(() => r.carried.at(-1)?.id === 'coffee', 30);
    // Walking along the front, far from any bin.
    r.at(60, 10);
    // The test steps at 15 fps, which a story's clock counts at half speed: twice as long here.
    await done(r, 150);
    expect(ending(r)).toMatch(/waited|bought/);
    expect(r.player.hands.item).toBeNull();
    const { onRoad } = await import('../src/places/town-plan');
    for (const a of r.moment.actors) {
      expect(onRoad(a.person.position.x, a.person.position.z), `${a.name} in the road`).toBe(false);
      expect(a.walker.others).toContain(r.player.walker);
    }
    await clean(r);
  }, 60_000);
});

describe('lift', () => {
  it('driving him to the lighthouse, minding the road', async () => {
    const r = await meet('lift', 'evening', 66, 54);
    r.carObj.position.set(60, 0, 50);
    await r.until(() => r.reply('drive'), 20);
    await r.until(() => r.carObj.inside.length > 0, 120);
    r.car.v = r.carObj;
    // Drive: fast, a horn, along the coast road, then stop at the car park.
    const drive = r.carObj as unknown as { speed: number };
    drive.speed = 17;
    for (let x = 60; x < 170; x += 5) { r.carObj.position.set(x, 0, x > 100 ? 56 : 48); r.at(x, 48); await r.step(1); }
    r.road('horn');
    await r.step(25);
    r.carObj.position.set(176, 0, 48);
    drive.speed = 0;
    await done(r, 60);
    expect(ending(r)).toMatch(/drove Walter to/);
    const all = r.said.join('\n');
    expect(all).toMatch(/Steady/);
    expect(all).toMatch(/coast road/);
    expect(all).toMatch(/tell them/);
    expect(r.carObj.inside).toEqual([]);
    r.car.v = null;
    await clean(r);
  }, 60_000);
  it('walking with him, saying no, saying nothing', async () => {
    const r = await meet('lift', 'evening', 66, 54);
    await r.until(() => r.reply('walk'), 20);
    for (let x = 66; x < 100; x += 1) { r.at(x, 57); await r.step(0.8); }
    await done(r, 60);
    expect(ending(r)).toMatch(/walked/);
    await clean(r);
    const q = await meet('lift', 'late', 66, 54);
    await q.until(() => q.reply('no'), 20);
    await done(q, 30);
    expect(ending(q)).toMatch(/not tonight/);
    const n = await meet('lift', 'evening', 66, 54);
    await done(n, 60);
    expect(n.evening.echoes).toEqual([]);
    await clean(n);
  }, 60_000);
  it('the beat ending with him in the car', async () => {
    const r = await meet('lift', 'evening', 66, 54);
    r.carObj.position.set(60, 0, 50);
    await r.until(() => r.reply('drive'), 20);
    await r.until(() => r.carObj.inside.length > 0, 120);
    await clean(r);
    expect(r.carObj.inside).toEqual([]);
    expect(r.moment.actors[0].person.seat).toBeNull();
  }, 60_000);
});

describe('bench', () => {
  it('sitting beside her and taking the other tea', async () => {
    const r = await meet('bench', 'evening', -20, 86);
    r.press('sit');
    await r.until(() => r.reply('tea'), 20);
    await r.until(() => r.carried.at(-1)?.id === 'tea', 10);
    await r.step(8);
    expect(r.player.person.seat).not.toBeNull();
    // Getting up: the cup goes back on the bench, then away.
    r.leaving.on = true;
    await r.step(6);
    r.leaving.on = false;
    expect(r.player.person.seat).toBeNull();
    expect(r.player.hands.item).toBeNull();
    r.at(-20, 80);
    await done(r, 30);
    expect(ending(r)).toMatch(/other tea/);
    await clean(r);
  }, 60_000);
  it('sitting in silence; the beat ending while seated', async () => {
    const r = await meet('bench', 'late', -20, 86);
    r.press('sit');
    await r.step(30);
    expect(r.said.join()).toMatch(/Nobody saying/);
    await clean(r);
    expect(r.player.person.seat).toBeNull();
  }, 60_000);
  it('standing at the rail, and leaving her the quiet', async () => {
    const r = await meet('bench', 'evening', -17, 93);
    await r.step(16);
    r.at(-20, 80);
    await done(r, 20);
    expect(ending(r)).toMatch(/rail/);
    const q = await meet('bench', 'evening', -20, 88);
    q.at(-20, 66);
    await done(q, 20);
    expect(ending(q)).toMatch(/quiet/);
    await clean(q);
  }, 60_000);
  it('standing on at the rail after her words: it ends by itself', async () => {
    const r = await meet('bench', 'evening', -17, 93);
    await done(r, 40);
    expect(ending(r)).toMatch(/rail/);
    await clean(r);
  }, 60_000);
});

describe('chain', () => {
  it('holding the bike while he fixes it, then he walks it away', async () => {
    const r = await meet('chain', 'evening', -104, 55);
    await r.until(() => r.press('hold'), 20);
    await r.step(3);
    expect(r.player.person.arms.R.weight).toBeGreaterThan(0.9);
    await done(r, 60);
    expect(ending(r)).toMatch(/held/);
    await r.step(3);
    expect(r.player.person.arms.R.weight).toBe(0);
    await clean(r);
  }, 60_000);
  it('wishing luck, silence', async () => {
    const r = await meet('chain', 'evening', -104, 55);
    await r.until(() => r.reply('luck'), 20);
    await done(r, 60);
    expect(ending(r)).toMatch(/luck/);
    const q = await meet('chain', 'evening', -104, 55);
    await done(q, 60);
    expect(q.evening.echoes).toEqual([]);
    expect(q.said.join()).toMatch(/Got it/);
    await clean(q);
  }, 60_000);
  it('a lift in the car, and driving past', async () => {
    const r = await meet('chain', 'evening', -104, 55);
    r.carObj.position.set(-100, 0, 50);
    await r.until(() => r.reply('lift'), 20);
    await r.until(() => r.carObj.inside.length > 0, 90);
    r.car.v = r.carObj;
    r.carObj.position.set(-158, 0, -60);
    await done(r, 60);
    expect(ending(r)).toMatch(/lift/);
    expect(r.carObj.inside).toEqual([]);
    r.car.v = null;
    await clean(r);
    const q = await rig(story('chain'), 'evening');
    q.car.v = q.carObj;
    (q.carObj as unknown as { speed: number }).speed = 12;
    q.at(-104, 49);
    q.carObj.position.set(-104, 0, 49);
    await q.step(1);
    q.at(-60, 48);
    q.carObj.position.set(-60, 0, 48);
    await done(q, 20);
    expect(ending(q)).toMatch(/drove past/);
    q.car.v = null;
    await clean(q);
  }, 60_000);
});

describe('scrape', () => {
  it('told on foot beside a parked car, as tools do, and finished with a note', async () => {
    const r = await rig(story('scrape'), 'afternoon');
    r.at(34, 3);
    r.road('scrape-parked');
    await r.step(2);
    expect(r.evening.moments.scrape?.state).toBe('noticed');
    await r.until(() => r.prompts().includes('note'), 10);
    r.press('note');
    await done(r, 30);
    expect(ending(r)).toMatch(/note/);
    await clean(r);
    // Far from every parked car nothing is told.
    const q = await rig(story('scrape'), 'afternoon');
    q.at(0, 60);
    q.road('scrape-parked');
    await q.step(2);
    expect(q.evening.moments.scrape).toBeUndefined();
  }, 60_000);
  const scraped = async () => {
    const r = await rig(story('scrape'), 'evening');
    r.car.v = r.carObj;
    r.carObj.position.set(31, 0, 2);
    r.at(31, 2);
    await r.step(1);
    expect(r.evening.moments.scrape).toBeUndefined();
    r.road('scrape-parked');
    await r.step(2);
    expect(r.evening.moments.scrape?.state).toBe('noticed');
    return r;
  };
  it('nothing happens without a scrape', async () => {
    const r = await rig(story('scrape'), 'evening');
    r.at(33, 2);
    await r.step(3);
    expect(r.evening.moments.scrape).toBeUndefined();
  }, 60_000);
  it('a note under the wiper', async () => {
    const r = await scraped();
    r.car.v = null;
    await r.until(() => r.prompts().includes('note'), 10);
    r.press('note');
    await done(r, 30);
    expect(ending(r)).toMatch(/note/);
    expect(r.player.person.arms.R.weight).toBe(0);
    await clean(r);
  }, 60_000);
  it('ringing the bell; driving on', async () => {
    const r = await scraped();
    r.car.v = null;
    await r.until(() => r.prompts().includes('ring'), 10);
    r.press('ring');
    await r.until(() => r.reply('sorry'), 30);
    await done(r, 40);
    expect(ending(r)).toMatch(/rang/);
    expect(r.said.join('\n')).toMatch(/Mr Pell/);
    await clean(r);
    const q = await scraped();
    q.carObj.position.set(90, 0, 4);
    q.at(90, 4);
    await done(q, 10);
    expect(ending(q)).toMatch(/drove on/);
    await clean(q);
  }, 60_000);
});

describe('late-baker', () => {
  it('a warm roll taken from his hand and eaten walking', async () => {
    const r = await meet('late-baker', 'late', 41, 3.5, 4);
    await r.until(() => r.press('take'), 30);
    await r.until(() => r.carried.at(-1)?.id === 'roll', 15);
    expect(r.player.hands.item?.id).toBe('roll');
    // Eaten walking on, with nothing to press.
    r.at(30, 10);
    await done(r, 40);
    expect(ending(r)).toMatch(/roll/);
    expect(r.player.hands.item).toBeNull();
    expect(r.carried.at(-1)).toBeNull();
    await clean(r);
  }, 60_000);
  it('talking at the door; walking on', async () => {
    const r = await meet('late-baker', 'late', 41, 3.5, 4);
    await r.until(() => r.reply('early'), 30);
    r.at(30, 10);
    await done(r, 40);
    expect(ending(r)).toMatch(/talked/);
    expect(r.moment.actors[0].hands.item).toBeNull();
    const q = await meet('late-baker', 'late', 50, 4, 4);
    await q.step(5);
    q.at(80, 20);
    await done(q, 40);
    expect(q.evening.echoes).toEqual([]);
    await clean(q);
  }, 60_000);
  it('the beat ending with the roll in hand', async () => {
    const r = await meet('late-baker', 'late', 41, 3.5, 4);
    await r.until(() => r.press('take'), 30);
    await r.until(() => r.carried.at(-1)?.id === 'roll', 15);
    await clean(r);
    expect(r.carried.at(-1)).toBeNull();
  }, 60_000);
});

describe('deliveries', () => {
  const ask = async (): Promise<Awaited<ReturnType<typeof rig>>> => {
    const r = await meet('deliveries', 'afternoon', 31, 45, 2);
    return r;
  };
  const yes = async (r: Rig): Promise<void> => {
    expect(await r.until(() => r.reply('yes'), 30)).toBe(true);
    await r.until(() => r.prompts().includes('take'), 20);
  };
  const take = async (r: Rig): Promise<void> => {
    r.at(30.4, 44.4);
    await r.step(0.5);
    expect(r.press('take')).toBe(true);
    await r.until(() => r.carried.at(-1)?.id.startsWith('box') ?? false, 10);
    expect(r.player.hands.item?.id).toMatch(/^box/);
  };
  it('three boxes by hand, each handed over a different way', async () => {
    const r = await ask();
    await r.until(() => r.reply('who'), 30);
    await r.until(() => r.said.some((x) => x.includes('Lena at the kiosk')), 20);
    await yes(r);
    // Lena only wants it left outside.
    await take(r);
    r.at(-86, 36);
    await r.until(() => r.reply('stay'), 20);
    await r.until(() => r.said.some((x) => x.includes('Outside\'s fine')), 20);
    expect(r.player.hands.item).toBeNull();
    // Walter, with E.
    await take(r);
    r.at(181, 62.5);
    await r.step(1);
    expect(r.prompts()).toContain('give-walter');
    r.press('give-walter');
    await r.until(() => r.said.some((x) => x.includes('All the way out here')), 20);
    // Ted, from Dev, then his apple.
    await take(r);
    r.at(-181.5, -50.5);
    await r.until(() => r.reply('from'), 20);
    await r.until(() => r.prompts().includes('apple'), 30);
    r.press('apple');
    await done(r, 40);
    expect(ending(r)).toMatch(/three boxes/);
    expect(r.player.hands.item).toBeNull();
    expect(r.carried.at(-1)).toBeNull();
    for (const a of r.moment.actors) expect(a.hands.item, a.name).toBeNull();
    await clean(r);
  }, 120_000);
  it('no, silence, and one box then enough', async () => {
    const r = await ask();
    await r.until(() => r.reply('no'), 30);
    await done(r, 20);
    expect(ending(r)).toMatch(/not today/);
    await clean(r);
    const q = await ask();
    await q.step(25);
    q.at(60, 60);
    await done(q, 30);
    expect(q.evening.echoes).toEqual([]);
    await clean(q);
    const t = await ask();
    await yes(t);
    await take(t);
    t.at(-86, 36);
    await t.until(() => t.reply('from'), 20);
    await t.until(() => t.said.some((x) => x.includes('I know. Thanks')), 20);
    t.at(30, 45);
    await t.until(() => t.reply('done'), 20);
    await done(t, 20);
    expect(ending(t)).toMatch(/one of Dev/);
    await clean(t);
  }, 120_000);
  it('by car: Dev loads the boot, and Walter fetches his from it', async () => {
    const r = await ask();
    await yes(r);
    r.car.v = r.carObj;
    r.carObj.position.set(31, 0, 46);
    await r.until(() => r.said.some((x) => x.includes('load them')), 10);
    await r.until(() => !r.prompts().includes('take') && r.moment.actors[0].hands.item === null, 60);
    r.carObj.position.set(178, 0, 56);
    r.at(178, 56);
    await r.until(() => r.reply('stay'), 20);
    await r.until(() => r.said.some((x) => x.includes('coming all this way')), 40);
    await r.until(() => r.moment.actors[1].hands.item === null, 20);
    expect(r.moment.actors[1].hands.item).toBeNull();
    r.car.v = null;
    await clean(r);
  }, 120_000);
  it('the beat ending with a box in hand', async () => {
    const r = await ask();
    await yes(r);
    await take(r);
    await clean(r);
    expect(r.carried.at(-1)).toBeNull();
  }, 60_000);
});

describe('breakdown', () => {
  const near = (): [number, number] => [126.5, 56.5];
  it('taken at their word; silence', async () => {
    const r = await meet('breakdown', 'evening', ...near());
    await r.until(() => r.reply('word'), 30);
    await done(r, 20);
    expect(ending(r)).toMatch(/word/);
    await clean(r);
    const q = await meet('breakdown', 'evening', ...near());
    await done(q, 60);
    expect(ending(q)).toMatch(/stopped/);
    expect(q.moment.actors[0].person.seat).not.toBeNull();
    await clean(q);
  }, 60_000);
  it('ringing Kit, then waiting till the van comes', async () => {
    const r = await meet('breakdown', 'evening', ...near());
    await r.until(() => r.reply('call'), 30);
    await r.until(() => r.reply('wait'), 30);
    await done(r, 90);
    expect(ending(r)).toMatch(/waited/);
    const sam = r.moment.actors[0];
    expect(sam.person.seat).toBeNull();
    await r.step(20);
    expect(Math.hypot(sam.person.position.x - 104, sam.person.position.z - 49.5)).toBeLessThan(3);
    await clean(r);
    expect(sam.person.seat).not.toBeNull();
  }, 60_000);
  it('a lift back to town, and driving past', async () => {
    const r = await meet('breakdown', 'evening', ...near());
    r.carObj.position.set(122, 0, 48);
    await r.until(() => r.reply('lift'), 30);
    await r.until(() => r.carObj.inside.length > 0, 60);
    r.car.v = r.carObj;
    r.carObj.position.set(40, 0, 46);
    await done(r, 60);
    expect(ending(r)).toMatch(/drove Sam back/);
    expect(r.carObj.inside).toEqual([]);
    r.car.v = null;
    await clean(r);
    const q = await rig(story('breakdown'), 'evening');
    q.car.v = q.carObj;
    (q.carObj as unknown as { speed: number }).speed = 12;
    q.at(122, 48);
    q.carObj.position.set(122, 0, 48);
    await q.step(1);
    // Driven on, not stopping: gone round the bend toward town.
    q.at(99, 48);
    q.carObj.position.set(99, 0, 48);
    await done(q, 20);
    expect(ending(q)).toMatch(/drove past/);
    q.car.v = null;
    await clean(q);
  }, 60_000);
});

describe('fire', () => {
  const PIT = { x: -148, z: 56 };
  it('sitting down, saying one thing, getting up', async () => {
    const r = await meet('fire', 'late', PIT.x - 4, PIT.z - 4, 3);
    await r.until(() => r.said.some((x) => x.includes('log free')), 20);
    expect(r.press('sit')).toBe(true);
    await r.until(() => r.player.person.seat !== null, 10);
    await r.until(() => r.reply('people'), 60);
    await r.until(() => r.said.some((x) => x.includes('whole part')), 20);
    r.leaving.on = true;
    await r.until(() => r.player.person.seat === null, 10);
    r.leaving.on = false;
    // Risen from the log before walking off.
    await r.step(2);
    r.at(PIT.x - 8, PIT.z - 8);
    await done(r, 20);
    expect(ending(r)).toMatch(/said one thing/);
    for (const a of r.moment.actors) expect(a.person.seat).not.toBeNull();
    await clean(r);
  }, 60_000);
  it('standing at the edge, and walking past', async () => {
    const r = await meet('fire', 'late', PIT.x - 3, PIT.z - 3, 3);
    await r.step(20);
    r.at(PIT.x - 15, PIT.z - 15);
    await done(r, 20);
    expect(ending(r)).toMatch(/edge of the firelight/);
    await clean(r);
    const q = await meet('fire', 'late', PIT.x - 6, PIT.z - 6, 3);
    q.at(PIT.x - 15, PIT.z - 15);
    await done(q, 20);
    expect(ending(q)).toMatch(/walked past/);
    await clean(q);
  }, 60_000);
});

describe('layby', () => {
  const near = (): [number, number] => [-191, -22];
  it('listening, and saying honestly what to cut', async () => {
    const r = await meet('layby', 'late', ...near());
    await r.until(() => r.reply('yes'), 40);
    await r.until(() => r.reply('honest'), 90);
    await done(r, 30);
    expect(ending(r)).toMatch(/honestly|what to cut/);
    expect(r.said.join('\n')).toMatch(/To Rosie and Tom/);
    await clean(r);
  }, 60_000);
  it('no, silence, and walking off part way', async () => {
    const r = await meet('layby', 'evening', ...near());
    await r.until(() => r.reply('no'), 40);
    await done(r, 20);
    expect(ending(r)).toMatch(/couldn't stop/);
    await clean(r);
    const q = await meet('layby', 'evening', ...near());
    await done(q, 80);
    expect(ending(q)).toMatch(/let Gerald practise/);
    await clean(q);
    const t = await meet('layby', 'evening', ...near());
    await t.until(() => t.reply('yes'), 40);
    await t.until(() => t.said.some((x) => x.includes('seeing the world')), 40);
    t.at(-191, -5);
    await done(t, 30);
    expect(ending(t)).toMatch(/listened/);
    await clean(t);
  }, 60_000);
});
