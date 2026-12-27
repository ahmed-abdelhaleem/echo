import { Vector3 } from 'three';
import type { CrowdApi } from '../../places/place';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { seatPose } from '../../open/seat-pose';
import { crowdGivesWay, Gaze, goneWhenUnseen, quiet } from '../shared/kit';
import { Along, ease, Errand, flat, giveWay, groundOf, Homes, palmOn, dressedSomeone, winter, hideUnseen } from './kit';
import { DESIGN, STEPS_SLUSSEN } from './spots';
import { SAGA, SLIP as W } from './words';

/*
 * sth-slip, design 3.3.5. On the first flight of the Slussen steps (x -62..-58, rising south
 * from z 134), a woman in her forties coming down has just sat down hard on the ice. "Det är
 * ingen fara." The gritted side is the west one, on the left going down.
 */

const FLIGHT = STEPS_SLUSSEN.first.rect;
const DOWN = Math.PI;
/** Where she sits: on a tread of the east half, facing down the steps. */
const SEAT = { x: Math.min(DESIGN.slip.x, FLIGHT.x1 - 0.75), z: DESIGN.slip.z + 0.5 };
/** Two steps higher, where she is when she slips. */
const ABOVE = { x: SEAT.x, z: SEAT.z + 1.6, yaw: DOWN };
/** The gritted side, going down. */
const GRIT_X = FLIGHT.x0 + 0.8;
/** The foot of the flight, and the way she goes on from there: toward the T entrance. */
const FOOT = { x: SEAT.x - 1, z: FLIGHT.z0 - 1.2 };
const AWAY = [{ x: FLIGHT.x0 - 6, z: 128.6 }, { x: -30, z: 128.6 }];

export const slip: MomentBuilder = async (c) => {
  const ground = groundOf(c);
  const me = c.place.actors[0];
  const woman = await dressedSomeone(c, winter('amira', ['coat', 'scarf', 'mittens'], { coat: 0x6b6f76, scarf: 0xa8332d, mittens: 0x2b2b2e }), ABOVE);
  woman.person.ground = ground;
  const crowd = (c.place as { open?: { crowd: CrowdApi | null } }).open?.crowd ?? null;
  if (crowd) { crowdGivesWay([woman], crowd); }
  giveWay([woman], me);
  const gaze = new Gaze();
  const along = new Along(woman, () => me);
  along.beside = 0.5;
  along.behind = 0.05;
  const errand = new Errand(woman);
  const homes = new Homes(c.stage.camera);
  homes.add(woman, ABOVE, () => { woman.person.seat = null; woman.home(); woman.person.object.visible = true; });
  const v = new Vector3();
  const f = new Vector3();
  const u = new Vector3();
  /** Her hand in the crook of Saga's arm, and Saga's arm offered, 0..1. */
  let arm = 0;
  let linked = false;

  const sit = (fade: number): void => {
    woman.walker.cancel();
    woman.person.seat = seatPose({ x: SEAT.x, y: ground(SEAT.x, SEAT.z), z: SEAT.z, yaw: DOWN, kind: 'step' }, 'f_sit_chair_idle_neutral_01', fade, ground);
  };
  const stand = async (s: MomentStage, to: { x: number; z: number }): Promise<void> => {
    if (!woman.person.seat) return;
    woman.person.place(to.x, to.z, DOWN);
    woman.person.seat = null;
    await s.time.wait(0.9);
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    // Coming down; two steps on, her foot goes.
    await s.time.until(() => s.distance(woman.person.position) < 18, 600);
    await woman.walker.goTo(SEAT.x, SEAT.z + 0.45, DOWN, 0.9);
    s.sound('bump', woman.person.position);
    sit(0.28);
    await s.time.wait(1.2);
    // The foot of the flight, where the way on is offered, is 11.5 m below her: she is heard from there.
    await s.time.until(() => s.distance(woman.person.position) < 12.5, 30);
    gaze.set(woman, me);
    const fine = s.say(woman, W.name, W.fine);
    quiet(fine);
    // Walking on at once is an answer too: past her, or away, before anything is said.
    let close = 0;
    const said = await s.offer([
      { id: 'arm', label: `"${W.replies.arm}"` },
      { id: 'stay', label: W.replies.stay },
      { id: 'grit', label: `"${W.replies.grit}"` },
    ], (t) => s.distance(woman.person.position) > 15 || t > 20);
    await fine.catch(() => {});

    // Offered from the foot of the flight, an arm is given once Saga has come up to her; going
    // off instead is passing by after all.
    // Said from below, the offer needs her to climb: Saga says so, and the quiet marker shows
    // whom to go up to, until she is there or has gone off.
    let came = false;
    if (said === 'arm') {
      const far = s.distance(woman.person.position) > 2.4;
      if (far) { quiet(s.say(me, SAGA, W.coming)); s.mark(() => woman.person.position); }
      came = await s.time.until(() => s.distance(woman.person.position) < 2.4 || s.distance(woman.person.position) > 18, 60)
        .then(() => s.distance(woman.person.position) < 2.4).finally(() => { if (far) s.mark(null); });
    }
    if (said === 'arm' && came) {
      await stand(s, { x: SEAT.x, z: SEAT.z - 0.45 });
      along.start(-1);
      linked = true;
      // Down together at her pace, to the foot of the flight.
      await s.time.until(() => woman.person.position.z < FLIGHT.z0 + 0.2 || s.distance(woman.person.position) > 4, 90);
      linked = false;
      along.stop();
      gaze.set(woman, me);
      await s.say(woman, W.name, W.bottom);
      gaze.set(woman, null);
      errand.go(AWAY, 1.2);
      return 'arm';
    }
    if (said === 'grit') {
      gaze.set(woman, me);
      await s.say(woman, W.name, W.tack);
      await stand(s, { x: SEAT.x, z: SEAT.z - 0.45 });
      gaze.set(woman, null);
      errand.go([{ x: GRIT_X, z: SEAT.z - 1.2 }, { x: GRIT_X, z: FLIGHT.z0 - 0.6 }, ...AWAY], 0.9);
      return 'grit';
    }
    if (said === 'stay') {
      // Up once she has stayed near a moment; walking off first is passing by.
      quiet(s.time.run(30, (_k, dt) => { close = s.distance(woman.person.position) < 5 ? close + dt : 0; }));
      await s.time.until(() => close > 2.5 || s.distance(woman.person.position) > 16, 45);
      if (close > 2.5) {
        await stand(s, { x: SEAT.x, z: SEAT.z - 0.45 });
        gaze.set(woman, me);
        woman.person.nod();
        await s.time.wait(1.2);
        gaze.set(woman, null);
        errand.go([{ x: GRIT_X, z: FLIGHT.z0 - 0.6 }, ...AWAY], 0.9);
        return 'stay';
      }
    }
    // She gets up by herself and goes down the gritted side.
    gaze.set(woman, null);
    await s.time.wait(2).catch(() => {});
    await stand(s, { x: SEAT.x, z: SEAT.z - 0.45 }).catch(() => {});
    errand.go([{ x: GRIT_X, z: FLIGHT.z0 - 0.6 }, ...AWAY], 0.9);
    return 'silence';
  };

  return {
    id: 'sth-slip', title: W.title, notice: W.notice, beats: ['sth-blue'],
    at: new Vector3(SEAT.x, ground(SEAT.x, SEAT.z), SEAT.z), radius: 13,
    get leave() { return along.on ? Infinity : 30; },
    actors: [woman],
    endings: W.endings,
    run: async (s) => {
      await homes.ready(s);
      try { return await story(s); } finally {
        linked = false;
        along.stop();
        gaze.clear();
        // Never left sitting on the ice once it is over.
        if (woman.person.seat && !errand.going) { woman.person.place(SEAT.x, SEAT.z - 0.45, DOWN); woman.person.seat = null; errand.go([{ x: GRIT_X, z: FLIGHT.z0 - 0.6 }, ...AWAY], 0.9); }
      }
    },
    update: (dt) => {
      homes.update();
      errand.update();
      along.update(dt);
      gaze.update();
      // Arm in arm: her right hand on Saga's left forearm, Saga's arm a little out from her side.
      arm = ease(arm, linked, dt, 2.5);
      if (arm > 0 || linked) {
        const mp = me.person;
        const fx = Math.sin(mp.yaw);
        const fz = Math.cos(mp.yaw);
        // Saga's left palm at her waist, forearm forward: the crook of her arm.
        v.set(mp.position.x + fx * 0.22 + fz * 0.24, mp.position.y + 0.98, mp.position.z + fz * 0.22 - fx * 0.24);
        palmOn(mp, 'L', v, f.set(fx, -0.2, fz), u.set(fz, 0, -fx), 'relaxed', arm);
        me.person.bone('Bip01_L_Forearm').getWorldPosition(v);
        palmOn(woman.person, 'R', v.setY(v.y - 0.02), f.set(fx, -0.3, fz), u.set(0, -1, 0).addScaledVector(f.set(-fz, 0, fx), 0.3), 'wrap', arm);
      }
      if (errand.going && flat(woman.person.position, AWAY[AWAY.length - 1]) < 4) goneWhenUnseen(c.stage.camera, woman);
      hideUnseen(c.stage.camera, [woman]);
    },
    reset: () => {
      linked = false;
      arm = 0;
      along.stop();
      errand.stop();
      gaze.clear();
      palmOn(me.person, 'L', v, f, u, 'relaxed', 0);
      palmOn(woman.person, 'R', v, f, u, 'relaxed', 0);
      woman.person.seat = null;
      homes.later(woman);
    },
  };
};

export const SLIP_SPOTS = { seat: SEAT, foot: FOOT, grit: GRIT_X };
