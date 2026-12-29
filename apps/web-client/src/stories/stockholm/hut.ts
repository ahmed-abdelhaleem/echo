import { Vector3 } from 'three';
import type { CrowdApi, Hotspot } from '../../places/place';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { crowdGivesWay, Gaze, quiet } from '../shared/kit';
import {
  barrel, standStill, CUP_HELD, CUP_TAKE, DRINK, ease, flat, giveWay, gloggCup, groundOf, holdNow, Homes, pickUpWith, prop, propsOf, putDownWith, recall, thermosCrates, worldOf, yawTo, dressedSomeone, lend, hideUnseen,
} from './kit';
import { COUNTERS, DESIGN, HUT } from './spots';
import { CRATES, DO } from './words';

/*
 * Her aunt Lena's hut on Stortorget (hut-w4, its counter looking east at (-8, -12)).
 * The day's thread: two thermos crates from the cellar door on Västerlånggatan to the hut,
 * the hut still shut and her aunt waiting beside it. Then, from the blue hour on, the shutter
 * up and glögg over the counter (design 3.4): the cup taken in the hand, drunk walking, and put
 * back on any hut's counter.
 */

const C = DESIGN.hut;
/** Toward the market and along the counter. */
const FX = Math.sin(C.face);
const FZ = Math.cos(C.face);
const local = (out: number, along: number, yaw: number): { x: number; z: number; yaw: number } => ({ x: C.x + FX * out - FZ * along, z: C.z + FZ * out + FX * along, yaw });
/** The counter's top, just inside its front edge. */
const COUNTER = local(-0.18, 0, 0);
/** Behind the counter (shutter up) and beside the shut hut (the day). */
const BEHIND = local(-0.75, 0, C.face);
const BESIDE = local(0.9, 1.9, C.face + Math.PI * 0.7);
/** The crates wait on a barrel by the cellar door, the lane side. */
const CELLAR = DESIGN.cellar;
const BARREL = { x: CELLAR.x - 0.55, z: CELLAR.z + 1.05 };

export const crates: MomentBuilder = async (c) => {
  const ground = groundOf(c);
  const p = propsOf(c);
  const me = c.place.actors[0];
  const scene = c.place.scene;
  const aunt = await dressedSomeone(c, 'aunt', BESIDE);
  aunt.person.ground = ground;
  const crowd = (c.place as { open?: { crowd: CrowdApi | null } }).open?.crowd ?? null;
  if (crowd) { crowdGivesWay([aunt], crowd); }
  giveWay([aunt], me);
  const b = barrel(p);
  b.position.set(BARREL.x, ground(BARREL.x, BARREL.z), BARREL.z);
  scene.add(b);
  const top = ground(BARREL.x, BARREL.z) + 0.8;
  // Solid: nobody walks into it, and she stands at it to take the crates, not in it.
  c.place.world.post('sth-crates-barrel', BARREL.x, BARREL.z, 0.28, top);
  // Their handholes at the ends, the long side to the lane: whoever takes them stands in the lane, facing the door.
  const load = prop(scene, thermosCrates(p), BARREL.x, top, BARREL.z, -Math.PI / 2);
  const gaze = new Gaze();
  const homes = new Homes(c.stage.camera);
  homes.add(aunt, BESIDE, () => aunt.home());
  const counter = new Vector3(COUNTER.x, ground(C.x, C.z) + HUT.counter, COUNTER.z);
  let idle = 5;
  /** Which of her idle lines comes next: each in turn. */
  let said = 0;
  let last: MomentStage | null = null;
  let carrying = false;
  /**
   * The way on ("Open the hut") is only a quiet marker until the crates are on the counter: no
   * prompt, so the day is not ended at the hut before its errand. It opens once they are set down,
   * once this moment is over either way, or when she has stood at the counter for a while without
   * them (opening the hut without the crates is hers to do).
   */
  let opened = false;
  let lingered = 0;
  let reach = 0;
  const way = (dt: number): void => {
    const exit = c.place.exit as Hotspot | undefined;
    if (!exit) return;
    if (exit.reach) reach = Math.max(reach, exit.reach);
    if (!opened && !carrying && me.hands.item !== load) {
      lingered = flat(me.person.position, exit.at) < 2.2 ? lingered + dt : 0;
      if (lingered > 1.2) opened = true;
    }
    exit.reach = opened ? reach || 1.6 : 0;
  };

  return {
    id: 'sth-crates', title: CRATES.title, notice: CRATES.notice, beats: ['sth-day'],
    at: () => load.position(new Vector3()), radius: 6,
    get leave() { return carrying || me.hands.item === load ? Infinity : 12; },
    actors: [aunt],
    endings: CRATES.endings,
    run: async (s) => {
      last = s;
      let go = false;
      const off = s.prompt({ id: 'pick', prompt: CRATES.pick, at: () => load.position(new Vector3()).setY(top + 0.2), reach: 1.8, run: () => { go = true; } });
      try {
        await s.time.until(() => go, 1e9);
        off();
        const took = await lend(c, s, (loan) => pickUpWith(s, loan, load, CELLAR.yaw + Math.PI, c));
        if (!took) return null;
        carrying = true;
        quiet(s.think(CRATES.thought));
        // Over to the hut at her own pace; her aunt turns to watch her come.
        let set = false;
        // The way on ("Open the hut") is at this same counter and counts 0.7 m nearer than it is: with the
        // crates in her arms, E must put them down, not end the stretch with them still carried.
        const put = s.prompt({ id: 'put', prompt: CRATES.put, at: counter, reach: 1.9, bias: 1.6, run: () => { set = true; } });
        await s.time.until(() => s.distance(aunt.person.position) < 16 || me.hands.item !== load, 1e9);
        gaze.set(aunt, me);
        await s.time.until(() => set || me.hands.item !== load, 1e9);
        put();
        if (me.hands.item !== load) return null;
        // Her aunt thanks her while the crates are still under her hands, both of them in the picture.
        let thanked = false;
        const thanks = async (): Promise<void> => {
          carrying = false;
          thanked = true;
          idle = 40;
          aunt.person.nod();
          await s.say(aunt, CRATES.aunt, CRATES.thanks);
        };
        const between = counter.clone().lerp(aunt.person.position, 0.5).setY(counter.y + 0.35);
        const done = await lend(c, s, (loan) => putDownWith(s, loan, counter.clone(), C.face + Math.PI, 0, c, thanks, between));
        carrying = false;
        if (!done) return null;
        if (!thanked) await thanks();
        return 'carried';
      } finally {
        // Over either way: the way on opens now (this moment may not be updated again once it is over).
        opened = true;
        way(0);
        off();
        carrying = false;
        gaze.clear();
        last = null;
      }
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      way(dt);
      idle -= dt;
      // Each of her lines once while Saga is near; walking off and coming back, she starts again.
      if (last && last.distance(aunt.person.position) > 16) said = 0;
      if (idle <= 0 && last && said < CRATES.idle.length && last.distance(aunt.person.position) < 8) {
        idle = 12;
        quiet(last.say(aunt, CRATES.aunt, CRATES.idle[said++]));
      }
      hideUnseen(c.stage.camera, [aunt]);
    },
    reset: () => {
      gaze.clear();
      carrying = false;
      opened = false;
      lingered = 0;
      if (me.hands.item === load) { me.hands.detach(); last?.carry(null); }
      recall(load, [me.hands]);
      homes.later(aunt);
    },
  };
};

/** do-glogg: her aunt hands a cup over the counter; drunk walking; back on any hut's counter. */
export const glogg: MomentBuilder = async (c) => {
  const W = DO.glogg;
  const ground = groundOf(c);
  const p = propsOf(c);
  const me = c.place.actors[0];
  const scene = c.place.scene;
  const aunt = await dressedSomeone(c, 'aunt', BEHIND);
  aunt.person.ground = ground;
  standStill(aunt);
  const cup = prop(scene, gloggCup(p, 'glogg-cup'), C.x, -50, C.z);
  cup.object.visible = false;
  const homes = new Homes(c.stage.camera);
  homes.add(aunt, BEHIND, () => aunt.home());
  const gaze = new Gaze();
  const counter = new Vector3(COUNTER.x, ground(C.x, C.z) + HUT.counter, COUNTER.z);
  /** The shutter, raised once the blue hour starts: 0 shut, 1 up. */
  let shutter = 0;
  let sips = 0;
  let sipping = false;
  let next = 5;
  let stage: MomentStage | null = null;
  /** Where the cup can go back: the nearest hut counter. */
  const nearest = (out: Vector3): Vector3 => {
    let best = COUNTERS[0];
    for (const k of COUNTERS) if (flat(me.person.position, k) < flat(me.person.position, best)) best = k;
    return out.set(best.x, ground(best.x, best.z) + HUT.counter, best.z);
  };
  const back = new Vector3();

  return {
    id: 'do-glogg', title: W.title, notice: W.notice, beats: ['sth-blue', 'sth-night'],
    at: counter, radius: 3, repeat: true, actors: [aunt], endings: {},
    get leave() { return me.hands.item === cup ? Infinity : 8; },
    run: async (s) => {
      stage = s;
      let go = false;
      const off = s.prompt({ id: 'take', prompt: W.take, at: counter, reach: 1.9, run: () => { go = true; } });
      try {
        await s.time.until(() => go, 1e9);
        off();
        if (me.hands.item) return null;
        // A cup filled and held out over the counter; she takes it from her aunt's hand.
        await holdNow(aunt, cup, { right: 0.08, up: -0.12, forward: 0.46, pitch: 0 });
        gaze.set(aunt, me);
        const took = await lend(c, s, async (loan) => {
          const stand = { x: counter.x + FX * 0.62, z: counter.z + FZ * 0.62, yaw: C.face + Math.PI };
          if (!(await loan.walkTo(stand, counter)) || loan.left()) return false;
          // From under the awning: the player's own camera is usually above it, and sees a roof with legs.
          const side = new Vector3(-FZ, 0, FX).multiplyScalar(1.15);
          const eye = new Vector3(counter.x + FX * 1.75, counter.y + 0.55, counter.z + FZ * 1.75).add(side);
          loan.view({ position: eye, target: new Vector3(counter.x, counter.y + 0.32, counter.z), fov: 44 }, 0.8);
          // A hand-over that was called off throws: then she has not got it.
          await me.hands.receive(aunt.hands, 'R', CUP_TAKE, CUP_HELD).catch(() => {});
          return me.hands.held === cup;
        });
        gaze.set(aunt, null);
        if (!took) { recall(cup, [aunt.hands, me.hands]); cup.object.visible = false; return null; }
        s.carry(cup);
        sips = 0;
        next = 3;
        // Drunk walking; back on the counter of whichever hut she likes.
        let set = false;
        const put = s.prompt({ id: 'back', prompt: W.back, at: () => nearest(back).setY(back.y + 0.05), reach: 1.9, run: () => { set = true; } });
        await s.time.until(() => set || me.hands.item !== cup, 1e9);
        put();
        if (me.hands.item === cup) {
          const at = nearest(new Vector3());
          await lend(c, s, (loan) => putDownWith(s, loan, at, yawTo(me.person.position, at), 0, c));
        }
        // The cup is taken in, washed, and back on the shelf.
        await s.time.wait(2.5);
        recall(cup, [me.hands]);
        cup.object.visible = false;
        return null;
      } finally {
        off();
        stage = null;
        gaze.clear();
      }
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      // The shutter goes up as the blue hour begins, and stays up.
      shutter = ease(shutter, true, dt, 0.5);
      const w = worldOf(c);
      if (w) w.auntShutter.children[0].rotation.x = -1.3 * shutter;
      // A sip now and then, walking or standing; the almonds at the bottom.
      next -= dt;
      if (stage && me.hands.item === cup && next <= 0 && !sipping) {
        next = 7;
        sipping = true;
        sips++;
        const s = stage;
        void me.hands.moveTo(DRINK, { seconds: 0.6 })
          .then(() => (me.hands.item === cup ? me.hands.moveTo(CUP_HELD, { seconds: 0.6 }) : undefined))
          .then(() => { if (sips === 3) quiet(s.think(DO.glogg.thought)); })
          .catch(() => {}).finally(() => { sipping = false; });
      }
      hideUnseen(c.stage.camera, [aunt]);
    },
    reset: () => {
      gaze.clear();
      if (me.hands.item === cup) { me.hands.detach(); stage?.carry(null); }
      recall(cup, [me.hands, aunt.hands]);
      cup.object.visible = false;
      aunt.hands.reset();
      shutter = 0;
      homes.later(aunt);
    },
  };
};

export const HUT_SPOTS = { counter: COUNTER, behind: BEHIND, beside: BESIDE, barrel: BARREL };
