import { BoxGeometry, Matrix4, Mesh, TorusGeometry, Vector3 } from 'three';
import type { Item } from '../../play/item';
import { Timeline } from '../../play/timeline';
import type { Moment, MomentBuilder, MomentStage } from '../../play/moment';
import { quiet, Gaze } from '../shared/kit';
import {
  bread, BREAD_HELD, BREAD_TAKE, flat, giveRoom, groundOf, holdNow, Homes, person, plane, prop, recall, release, shared, still, walk, yawTo,
  type Ctx, type Person, type Shared,
} from './kit';
import { ground as groundAt } from '../../places/redsea/plan';
import { SPOTS } from './spots';
import { DO, THREAD, WIND } from './words';

/**
 * Baba (Amm Hassan) in the boatyard, morning and afternoon: one person shared by the bread
 * thread, `sea-boat` and the plank activity, so there is never a second of him. He is already
 * at work when anyone comes: planing the plank on the trestles in long strokes, sighting along
 * it now and then. A story that needs him `take`s him and `free`s him after; meanwhile his
 * work stops where it is, the plane laid flat on the plank, never in mid-air.
 */
export interface Baba {
  readonly who: Person;
  readonly plane: Item;
  /** The plank on the trestles, and the three he fits to the hull (hidden until fitted). */
  readonly plank: Mesh;
  readonly fitted: readonly Mesh[];
  /** Whoever has him now, or null while he works. */
  owner: string | null;
  /** Gone to the paid work for the rest of the day: not in the yard, the plane on its nail. */
  away: boolean;
  take(owner: string): boolean;
  free(owner: string): void;
  /** Hang the plane back on the plank where he works, ready for the next stroke. */
  settle(): Promise<void>;
  /** Let the stroke under way finish, the plane kept in hand. */
  idle(): Promise<void>;
  /** The plane in his hand to its nail on the post, carried there, and off with Karim: gone for the day. */
  hangUp(): Promise<void>;
  /** Shavings curl off the plane's mouth. */
  shave(at: Vector3): void;
  update(dt: number): void;
  reset(): void;
}

const PLANK_W = 0.24;
/** The plane carried at the side, walking. */
const CARRIED = { right: 0.22, up: -0.5, forward: 0.12, pitch: 0, yaw: -Math.PI / 2 };
const PLANK_T = 0.04;

/** Where Baba stands to work, close enough that the plank is in front of his hands. */
export const WORK = { x: SPOTS.trestle.x - 0.5, z: SPOTS.trestle.z, yaw: SPOTS.trestle.yaw };
/** Where Yara stands at the trestle: a little closer in, and toward the plane's end. */
export const HERS = { x: WORK.x + 0.15, z: WORK.z + 0.12, yaw: WORK.yaw };
/** The plane on the plank in front of a worker at WORK, `k` 0 at the stroke's start (to the right), 1 at its end. */
export const STROKE = (k: number): { right: number; up: number; forward: number; pitch: number; yaw: number } => ({
  // Relative to the chest, 1.3 m over the worker's feet: the plane's sole on the plank's face.
  right: 0.3 - 0.6 * k, up: SPOTS.trestle.top + PLANK_T - (groundAt(WORK.x, WORK.z) + 1.3), forward: 0.42, pitch: 0, yaw: -Math.PI / 2,
});

/** The plane's world transform lying on the plank at `along` metres from the plank's middle (+z). */
const onPlank = (along: number, out: Matrix4): Matrix4 => out.makeRotationY(Math.PI).setPosition(SPOTS.trestle.x, SPOTS.trestle.top + PLANK_T, SPOTS.trestle.z + along);

/** Baba for this place, made by whichever story asks first. */
export async function babaOf(c: Ctx, sh: Shared & { baba?: Baba }): Promise<Baba> {
  if (sh.baba) return sh.baba;
  const ground = groundOf(c);
  // His own clock, run every frame by `update`: a moment's clock stops whenever that moment is
  // not being played, and Baba works on (and is handed bread, and talks to Karim) whichever
  // moment is going on round him.
  const clock = new Timeline();
  const who = await person({ ...c, time: clock }, 'baba', WORK);
  giveRoom(c, [who]);
  const p = sh.props;
  // The trestle, its plank and the plane's nail post are the place's (places/redsea/boatyard.ts):
  // this is only the plank's outline, never drawn, for whoever needs where it lies.
  const plank = p.solid([p.part(new BoxGeometry(PLANK_W, PLANK_T, SPOTS.trestle.length), 0xc79a62, 0, PLANK_T / 2)]);
  plank.position.set(SPOTS.trestle.x, SPOTS.trestle.top, SPOTS.trestle.z);
  plank.visible = false;
  // Three planks for the hull's south side, shown as each is fitted, held by two clamps each.
  const fitted = [0, 1, 2].map((i) => {
    const m = p.solid([
      p.part(new BoxGeometry(5.2 - i * 0.6, 0.16, 0.035), 0xc89c66, 0, 0, 0),
      p.part(new TorusGeometry(0.06, 0.012, 5, 8, Math.PI * 1.4), 0x3a3a3a, -1.2, 0, 0.03, 0, Math.PI / 2),
      p.part(new TorusGeometry(0.06, 0.012, 5, 8, Math.PI * 1.4), 0x3a3a3a, 1.2, 0, 0.03, 0, Math.PI / 2),
    ]);
    m.position.set(SPOTS.hull.x, ground(SPOTS.hull.x, SPOTS.hull.z) + 1.25 + i * 0.17, SPOTS.hull.z + 1.75 - i * 0.03);
    m.visible = false;
    c.place.scene.add(m);
    return m;
  });
  const planeItem = prop(c.place.scene, plane(p), 0, 0, 0);
  planeItem.setWorld(onPlank(0, new Matrix4()));
  planeItem.captureRest();
  planeItem.home.copy(planeItem.rest);
  const bench = planeItem.rest.clone();
  // Shavings: a few curls reused round and round, each falling from the plane to the sand.
  const curls = Array.from({ length: 10 }, () => {
    const m = p.solid([p.part(new TorusGeometry(0.022, 0.006, 4, 10, Math.PI * 1.6), 0xe8c898)]);
    m.visible = false;
    c.place.scene.add(m);
    return { m, vy: 0, life: 0 };
  });
  let next = 0;
  let owner: string | null = null;
  let away = false;
  let k = 0;
  let stroke = 0;
  let pause = 0;
  let busy = false;
  const gaze = new Gaze();
  const sight = new Vector3();

  /** One stroke along the plank, then back; every fourth he stops and sights along it. */
  let current: Promise<void> | null = null;
  const work = (): Promise<void> => {
    if (busy || owner || who.walker.busy) return Promise.resolve();
    current = stroking().finally(() => { current = null; });
    return current;
  };
  const stroking = async (): Promise<void> => {
    busy = true;
    try {
      // Back at the plank and facing it: after turning to talk to someone he turns to his work again.
      const turned = Math.abs(Math.atan2(Math.sin(who.person.yaw - WORK.yaw), Math.cos(who.person.yaw - WORK.yaw)));
      if (flat(who.person.position, WORK) > 0.3 || turned > 0.25) { await walk(c, who, WORK, 1.1); return; }
      if (who.hands.item !== planeItem) {
        planeItem.object.visible = true;
        await who.hands.pickUp(planeItem, STROKE(0)).catch(() => {});
        return;
      }
      if (owner) return;
      await who.hands.moveTo(STROKE(1), { seconds: 1.3 });
      baba.shave(planeItem.position(sight));
      if (owner) return;
      await who.hands.moveTo({ ...STROKE(0), up: STROKE(0).up + 0.06 }, { seconds: 0.8, lift: 0.04 });
      if (++stroke % 4 === 0) {
        sight.set(SPOTS.trestle.x, SPOTS.trestle.top, SPOTS.trestle.z - SPOTS.trestle.length / 2);
        who.person.lookTarget = sight;
        pause = 2.2;
      }
    } finally { busy = false; }
  };

  const baba: Baba = {
    who, plane: planeItem, plank, fitted,
    get owner() { return owner; },
    set owner(v) { owner = v; },
    get away() { return away; },
    set away(v) {
      away = v;
      if (v) { planeItem.home.copy(new Matrix4().makeRotationX(Math.PI / 2).setPosition(SPOTS.nail.x, groundAt(SPOTS.nail.x, SPOTS.nail.z) + 1.45, SPOTS.nail.z)); } else {
        planeItem.home.copy(bench);
        if (!planeItem.held) recall(planeItem, []);
      }
    },
    take(o) { if (owner && owner !== o) return false; owner = o; who.person.lookTarget = null; return true; },
    free(o) { if (owner === o) owner = null; gaze.clear(); },
    async idle() {
      while (current) await current.catch(() => {});
    },
    async hangUp() {
      while (current) await current.catch(() => {});
      const nail = new Vector3(SPOTS.nail.x, ground(SPOTS.nail.x, SPOTS.nail.z) + 1.45, SPOTS.nail.z);
      const hung = new Matrix4().makeRotationX(Math.PI / 2).setPosition(nail.x, nail.y, nail.z);
      if (who.hands.item !== planeItem || !who.hands.holding) {
        if (flat(who.person.position, WORK) > 0.3) await walk(c, who, WORK, 1.1);
        planeItem.object.visible = true;
        await who.hands.pickUp(planeItem, CARRIED).catch(() => {});
      } else await who.hands.moveTo(CARRIED, { seconds: 0.6 }).catch(() => {});
      // To the post, the plane at his side; then up onto its nail.
      await walk(c, who, { x: SPOTS.nail.x - 0.6, z: SPOTS.nail.z, yaw: SPOTS.nail.yaw }, 1.1);
      if (who.hands.item === planeItem && who.hands.holding) await who.hands.putDown(hung).catch(() => {});
      if (who.hands.item === planeItem) recall(planeItem, [who.hands]);
      if (!who.hands.item && planeItem.position(sight).distanceTo(nail) > 0.05) { planeItem.setWorld(hung); planeItem.captureRest(); }
      away = true;
      planeItem.home.copy(hung);
    },
    async settle() {
      // Let the stroke or the pick-up under way finish first: two hands' worth of plans at once would fight.
      while (current) await current.catch(() => {});
      if (who.hands.item === planeItem) await who.hands.putDown(onPlank(0.45, new Matrix4())).catch(() => {});
      if (who.hands.item === planeItem) recall(planeItem, [who.hands]);
    },
    shave(at) {
      const s = curls[next++ % curls.length];
      s.m.position.copy(at).add(new Vector3(0, 0.06, -0.12));
      s.m.rotation.set(next * 0.7, next * 1.3, 0);
      s.vy = 0.2;
      s.life = 3;
      s.m.visible = true;
    },
    update(dt) {
      clock.update(dt);
      k += dt;
      for (const s of curls) {
        if (s.life <= 0) continue;
        s.life -= dt;
        const floor = ground(s.m.position.x, s.m.position.z) + 0.01;
        if (s.m.position.y > floor) { s.vy -= 9.8 * dt * 0.25; s.m.position.y = Math.max(floor, s.m.position.y + s.vy * dt); s.m.position.x -= dt * 0.15; s.m.rotation.x += dt * 2; }
        if (s.life <= 0) s.life = 0.0001;
      }
      for (let i = 0; i < fitted.length; i++) fitted[i].visible = sh.day.planks > i;
      if (away && !owner) { who.person.object.visible = false; return; }
      if (owner) return;
      if (pause > 0) { pause -= dt; if (pause <= 0) who.person.lookTarget = null; return; }
      void work().catch(() => {});
    },
    reset() {
      owner = null;
      busy = false;
      pause = 0;
      gaze.clear();
      recall(planeItem, [who.hands]);
      who.hands.reset();
      still(who);
      who.home();
    },
  };
  sh.baba = baba;
  return baba;
}

// ---------------------------------------------------------------- the bread (thread, morning)

/**
 * The thread of the morning: the baker holds the bag out over his sill as she comes along Sharia
 * El Souk; she takes it from his hand and carries it to the boatyard, where Baba lays the plane
 * down and takes it from hers. If she sent Sayed to the yard, Baba answers that too.
 */
export const breadForBaba: MomentBuilder = async (c) => {
  const sh = shared(c) as Shared & { baba?: Baba };
  const baba = await babaOf(c, sh);
  const baker = await person(c, 'sobhy', SPOTS.baker);
  // The pavement at his window is hers to step up to: the crowd walks round it.
  c.place.open?.crowd?.keepClear('bakery-window', { x: SPOTS.bakery.x, z: SPOTS.bakery.z - 0.9, r: 2.2 });
  const bag = prop(c.place.scene, bread(sh.props), SPOTS.sill.x + 0.35, SPOTS.sill.y, SPOTS.sill.z - 0.05, 0.3);
  const camera = c.stage.camera;
  const homes = new Homes(camera);
  homes.add(baker, SPOTS.baker, () => baker.home());
  const gaze = new Gaze();
  const me = c.place.actors[0];
  const where = new Vector3();
  let stage: 'bakery' | 'carry' | 'given' = 'bakery';
  let last: MomentStage | null = null;
  const OWNER = 'bread';
  /** The baker at his own morning's work while nobody is at the window. */
  let working = false;

  const story = async (s: MomentStage): Promise<string | null> => {
    const p = s.player;
    await s.time.until(() => s.distance(where.set(SPOTS.bakery.x, 0, SPOTS.bakery.z)) < 7, 120);
    gaze.set(baker, p);
    quiet(s.say(baker, 'Sobhy', THREAD.baker.hello));
    // The bag from the sill into his hand, held out over the sill.
    await holdNow(baker, bag, { right: 0.12, up: -0.38, forward: 0.42, pitch: 0, yaw: Math.PI / 2 });
    let took = false;
    let got = false;
    const off = s.prompt({
      id: 'bread', prompt: THREAD.bread.prompt, at: () => bag.position(where), reach: 2.4,
      run: async () => {
        if (took) return;
        took = true;
        const ok = await s.borrow(async (loan) => {
          const b = bag.position(new Vector3());
          if (!(await loan.walkTo({ x: b.x, z: SPOTS.bakery.z - 0.75, yaw: 0 }, b))) return false;
          await p.hands.receive(baker.hands, 'R', BREAD_TAKE, BREAD_HELD);
          s.carry(bag);
          return true;
        });
        if (!ok || p.hands.item !== bag) took = false; else got = true;
      },
    });
    // Not `hands.item === bag`: that is already so while her hand is still on its way, and the baker must hold on until it has closed.
    await s.time.until(() => got, 1e9);
    off();
    gaze.clear();
    baker.hands.reset();
    stage = 'carry';
    quiet(s.think(THREAD.bread.thought));
    // To the boatyard, however long the way: a quiet marker over Baba, who the bread is for.
    const head = new Vector3();
    s.mark(() => baba.who.person.headPosition(head));
    await s.time.until(() => p.hands.item !== bag || s.distance(baba.who.person.position) < 4.6, 1e9);
    s.mark(null);
    if (p.hands.item !== bag) return null;
    if (!baba.take(OWNER)) await s.time.until(() => baba.take(OWNER), 30);
    try {
      gaze.set(baba.who, p);
      await baba.settle();
      // He turns to her and takes the bag from her hand by its knot.
      await walk(c, baba.who, { x: baba.who.person.position.x, z: baba.who.person.position.z, yaw: yawTo(baba.who.person.position, p.person.position) }, 1);
      // She stopped a few steps off: he comes to her, to an arm's length, and never reaches across the yard.
      const near = (): boolean => s.distance(baba.who.person.position) < 1.25;
      for (let tries = 0; tries < 4 && !near() && p.hands.item === bag; tries++) {
        const me2 = baba.who.person.position;
        const her = p.person.position;
        const d = Math.max(flat(me2, her), 0.01);
        await walk(c, baba.who, { x: her.x + ((me2.x - her.x) / d) * 0.95, z: her.z + ((me2.z - her.z) / d) * 0.95, yaw: yawTo(me2, her) }, 1.1);
      }
      if (p.hands.item !== bag) return null;
      await walk(c, baba.who, { x: baba.who.person.position.x, z: baba.who.person.position.z, yaw: yawTo(baba.who.person.position, p.person.position) }, 1);
      await baba.who.hands.receive(p.hands, 'R', BREAD_TAKE, BREAD_HELD);
      s.carry(null);
      stage = 'given';
      sh.day.bread = true;
      s.objective(THREAD.objective.fed);
      await s.say(baba.who, 'Baba', THREAD.give.baba);
      if (sh.day.wind === 'nets') await s.say(baba.who, 'Baba', WIND.baba);
      // On the end of the trestle, where he can reach it between strokes.
      if (flat(baba.who.person.position, WORK) > 0.3) await walk(c, baba.who, { x: WORK.x, z: WORK.z - SPOTS.trestle.length / 2 + 0.5, yaw: WORK.yaw }, 1.1);
      await baba.who.hands.putDown(new Matrix4().makeRotationY(0.4).setPosition(SPOTS.trestle.x + 0.1, SPOTS.trestle.top + PLANK_T, SPOTS.trestle.z - SPOTS.trestle.length / 2 + 0.15)).catch(() => {});
      return 'bread';
    } finally {
      gaze.clear();
      baba.free(OWNER);
    }
  };

  const moment: Moment = {
    id: 'sea-bread', title: 'Breakfast for Baba', notice: 'Bread from the bakery window, for Baba in the boatyard.', beats: ['sea-morning'],
    at: () => (stage === 'bakery' ? where.set(SPOTS.bakery.x, 0, SPOTS.bakery.z) : where.copy(baba.who.person.position)),
    radius: 9,
    get leave() { return stage === 'carry' || me.hands.item === bag ? Infinity : 30; },
    actors: [baker],
    endings: { bread: THREAD.endings.bread },
    run: async (s) => {
      last = s;
      await homes.ready(s);
      try { return await story(s); } finally {
        if (baker.hands.item === bag) { baker.hands.reset(); recall(bag, []); }
        gaze.clear();
      }
    },
    update: () => {
      homes.update();
      gaze.update();
      // Between customers he squares the loaves on the sill with both hands, the work at the window.
      if (stage === 'bakery' && !baker.hands.item && !working) { working = true; baker.person.play('m_work_table', { loop: true, upperBody: true, fade: 0.6 }); }
      if ((stage !== 'bakery' || baker.hands.item) && working) { working = false; baker.person.stopActs(0.4); }
    },
    reset: () => {
      gaze.clear();
      if (last && me.hands.item === bag) last.carry(null);
      recall(bag, [baker.hands, me.hands, baba.who.hands]);
      bag.object.visible = true;
      if (stage !== 'given') stage = 'bakery';
      if (stage === 'given') { bag.setWorld(new Matrix4().makeRotationY(0.4).setPosition(SPOTS.trestle.x + 0.1, SPOTS.trestle.top + PLANK_T, SPOTS.trestle.z - SPOTS.trestle.length / 2 + 0.15)); bag.captureRest(); }
      working = false;
      homes.later(baker);
    },
    dispose: () => release(c),
  };
  return moment;
};

// ---------------------------------------------------------------- plane the plank (activity)

/**
 * Design 1.4, "Plane the plank". Baba's plane is hers when she asks: E takes it off the plank,
 * holding E pushes it along in long strokes and shavings curl off. Each plank takes about twelve
 * strokes; when the third is true Baba fits it to the hull with two clamps, and it stays there
 * for the rest of the day. Moving off puts the plane back on the plank. This activity also
 * carries Baba in the morning and afternoon, whoever else needs him.
 */
export const planeThePlank: MomentBuilder = async (c) => {
  const sh = shared(c) as Shared & { baba?: Baba };
  const baba = await babaOf(c, sh);
  const OWNER = 'plank';
  const where = new Vector3(SPOTS.trestle.x, 0, SPOTS.trestle.z);
  let strokes = 0;
  const work = async (s: MomentStage): Promise<void> => {
    const p = s.player;
    if (!baba.take(OWNER)) return;
    try {
      // He steps back and hands her the plane, handle first.
      await baba.settle();
      await walk(c, baba.who, { x: WORK.x - 0.2, z: WORK.z - 1.1, yaw: yawTo({ x: WORK.x, z: WORK.z - 1.1 }, SPOTS.trestle) }, 1);
      await s.borrow(async (loan) => {
        // A step nearer the trestle than Baba stands: her arms are shorter than his.
        if (!(await loan.walkTo(HERS, baba.plane.position(new Vector3())))) return;
        await p.hands.pickUp(baba.plane, STROKE(0));
        if (p.hands.item !== baba.plane) return;
        quiet(s.think(DO.plank.thought));
        const keys = sh.keys;
        keys.flush();
        while (!loan.left()) {
          const key = await loan.keys([{ key: 'E', label: DO.plank.push }, { key: 'F', label: DO.plank.put }], 30);
          if (key !== 'E') break;
          // One long stroke while E is held, back on its own.
          await p.hands.moveTo(STROKE(1), { seconds: 1.2 });
          baba.shave(baba.plane.position(new Vector3()));
          s.sound('plane', baba.plane.position(new Vector3()));
          await p.hands.moveTo(STROKE(0), { seconds: 0.7, lift: 0.04 });
          strokes++;
          if (strokes % 12 === 0 && sh.day.planks < 3) {
            sh.day.planks++;
            const line = sh.day.planks === 3 ? DO.plank.done : DO.plank.fitted;
            quiet(s.say(baba.who, 'Baba', line));
            if (sh.day.planks < 3) quiet(s.time.wait(2.5).then(() => s.say(baba.who, 'Baba', DO.plank.next)));
          }
        }
        await baba.settle();
        if (p.hands.item === baba.plane) await p.hands.putDown(new Matrix4().makeRotationY(Math.PI).setPosition(SPOTS.trestle.x, SPOTS.trestle.top + PLANK_T, SPOTS.trestle.z + 0.45)).catch(() => {});
        if (p.hands.item === baba.plane) { recall(baba.plane, [p.hands]); s.carry(null); }
      });
    } finally {
      if (p.hands.item === baba.plane) { recall(baba.plane, [p.hands]); s.carry(null); }
      baba.free(OWNER);
    }
  };
  return {
    id: 'do-plank', title: DO.plank.title, notice: DO.plank.notice, beats: ['sea-morning', 'sea-afternoon'],
    at: where, radius: 5, leave: 8, repeat: true, actors: [baba.who], endings: {},
    run: async (s) => {
      for (;;) {
        // Out with Karim, his plane is on its nail: nothing to take up here until he is back.
        await s.time.until(() => !baba.away || s.distance(where) > 6, 1e9);
        if (s.distance(where) > 6) return null;
        let go = false;
        const off = s.prompt({ id: 'plane', prompt: DO.plank.take, at: () => baba.plane.position(new Vector3()), reach: 2.4, run: () => { go = true; } });
        await s.time.until(() => go || baba.away || s.distance(where) > 6, 1e9);
        off();
        if (go && !baba.away) await work(s);
      }
    },
    update: (dt) => baba.update(dt),
    reset: () => baba.reset(),
    dispose: () => release(c),
  };
};
