import { Vector3 } from 'three';
import type { CrowdApi } from '../../places/place';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { SkateMotion } from '../../motion/skate';
import type { Ice } from '../../motion/types';
import { crowdGivesWay, Gaze, quiet } from '../shared/kit';
import { dressedSomeone, ease, Errand, flat, groundOf, Homes, palmOn, turnToward, winter, hideUnseen, worldOf } from './kit';
import { DESIGN, ICE, onIce, RINK, RINK_MATS } from './spots';
import { storyState } from './state';
import { laceForCheck } from './things';
import { PRACTICE as W } from './words';

/*
 * sth-practice, design 3.3.7. Alva, 15, is learning to skate. Her friends are off to the
 * hot-dog kiosk and call her from the gate; she is half turned to go and half wants another
 * try. Saga is on skates. Alva skates with the place's own skating (SkateMotion), steered
 * from here: beside Saga at whatever speed Saga skates, pushing harder to keep up.
 */

const ICE_Y = 0.02;
const RAIL = 1.16;
/** Where she is trying the push, in the middle of the ice. */
const ALVA = { x: DESIGN.practice.x, z: DESIGN.practice.z, yaw: Math.PI / 2 };
/** Her friends, on the mats by the gate, in skates. */
const GATE = DESIGN.gate;
const FRIENDS = [{ x: GATE.x + 1.6, z: GATE.z + 0.8, yaw: -Math.PI / 2 }, { x: GATE.x + 2.3, z: GATE.z - 0.7, yaw: -Math.PI / 2 }];
const KIOSK = DESIGN.kiosk;
/** At the west boards, one hand on the rail. */
const BOARDS = { x: RINK.x0 + 0.62, z: ALVA.z };
/** Down the mats, to the kiosk. */
const OFF = [{ x: GATE.x + 1.2, z: GATE.z }, { x: RINK_MATS.x1 + 1, z: GATE.z }, { x: KIOSK.x - 1.2, z: KIOSK.z + 1.4 }];

export const practice: MomentBuilder = async (c) => {
  const ground = groundOf(c);
  const me = c.place.actors[0];
  const iceY = ground(0, (ICE.z0 + ICE.z1) / 2) + ICE_Y;
  const ice: Ice = {
    onIce, height: () => iceY, boards: c.place.world,
    onMat: (x, z) => x > RINK_MATS.x0 && x < RINK_MATS.x1 && z > RINK_MATS.z0 && z < RINK_MATS.z1,
  };
  // Alva and her two friends, all on skates (a bare skater still skates where there are no clothes).
  const alva = await dressedSomeone(c, 'alva', ALVA);
  const friends = await Promise.all(FRIENDS.map((f, i) => dressedSomeone(c, i
    ? winter('passerby', ['puffer', 'beanie', 'mittens', 'skates'], { puffer: 0x8a3a3a, beanie: 0x2b2b2e, mittens: 0x2b2b2e })
    : winter('noor', ['coat', 'scarf', 'bobble-beanie', 'skates'], { coat: 0x27405e, scarf: 0xd8cfbd, 'bobble-beanie': 0xc27a2a }), f)));
  const people = [alva, ...friends];
  for (const p of people) p.person.ground = (x, z) => (onIce(x, z) ? iceY : ground(x, z));
  const lift = alva.dressed?.lift ?? 0;
  const crowd = (c.place as { open?: { crowd: CrowdApi | null } }).open?.crowd ?? null;
  if (crowd) { crowdGivesWay(people, crowd); }
  const skate = new SkateMotion({ person: alva.person, walker: alva.walker }, ice, { blade: lift });
  // The rink's other skaters give Alva and her friends room, as they give Saga.
  worldOf(c)?.rink.skaters.keep('sth-practice', () => people.filter((p) => onIce(p.person.position.x, p.person.position.z)).map((p) => (p === alva && skate.holds ? skate.spot : p.person.position)));
  const gaze = new Gaze();
  const homes = new Homes(c.stage.camera);
  homes.add(alva, ALVA, () => { off(); alva.person.place(ALVA.x, ALVA.z, ALVA.yaw); });
  for (const [i, f] of friends.entries()) homes.add(f, FRIENDS[i], () => f.home());
  const errands = friends.map((f) => new Errand(f));
  const alvaWalks = new Errand(alva);
  const v = new Vector3();
  const fw = new Vector3();
  const up = new Vector3();

  /** What she does on the ice now. */
  let mode: 'try' | 'beside' | 'boards' | 'off' | 'idle' = 'try';
  let clock = 0;
  let rail = 0;
  let last: MomentStage | null = null;
  let lap = 0;
  /** Which of her lines on the lap comes next: each in turn. */
  let spoke = 0;
  let tried = 0;

  const on = (): void => {
    if (skate.holds) return;
    alva.walker.cancel();
    alva.manual = true;
    skate.begin();
    skate.sure = 0.15;
  };
  function off(): void {
    if (!skate.holds) return;
    skate.release();
    alva.manual = false;
  }
  const steerTo = (to: { x: number; z: number }, dt: number, hurry = false, slow = 1): number => {
    const d = flat(skate.spot, to);
    const dx = to.x - skate.spot.x;
    const dz = to.z - skate.spot.z;
    const k = d > 0.05 ? Math.min(1, d / 2) * slow / d : 0;
    skate.steer(dx * k, dz * k, hurry, dt);
    return d;
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    const st = storyState(c.place);
    // Only met on skates, on the ice.
    await s.time.until(() => st.skates.on && onIce(me.person.position.x, me.person.position.z) && s.distance(alva.person.position) < 9, 1e9);
    last = s;
    gaze.set(friends[0], alva);
    await s.say(friends[0], W.friends, W.call);
    mode = 'idle';
    gaze.set(alva, me);
    const nearly = s.say(alva, W.name, W.nearly);
    quiet(nearly);
    const said = await s.offer([
      { id: 'go', label: `"${W.replies.go}"` },
      { id: 'lap', label: `"${W.replies.lap}"` },
      { id: 'boards', label: `"${W.replies.boards}"` },
    ], () => !onIce(me.person.position.x, me.person.position.z) || s.distance(alva.person.position) > 25);
    await nearly.catch(() => {});

    if (said === 'go') {
      mode = 'off';
      await s.time.until(() => !skate.holds, 20);
      gaze.set(alva, me);
      alva.person.wave();
      await s.say(alva, W.name, W.wave);
      gaze.set(alva, null);
      alvaWalks.go(OFF.slice(1), 1.1);
      for (const e of errands) e.go(OFF.slice(1), 1.1);
      return 'go';
    }
    if (said === 'lap') {
      mode = 'beside';
      lap = 5;
      gaze.set(alva, null);
      // The lap ends wherever Saga leaves the ice.
      await s.time.until(() => !onIce(me.person.position.x, me.person.position.z) || !st.skates.on, 1e9);
      mode = 'idle';
      return 'lap';
    }
    if (said === 'boards') {
      mode = 'boards';
      gaze.set(alva, null);
      await s.time.until(() => flat(skate.spot, BOARDS) < 0.5, 25);
      await s.time.wait(2);
      return 'boards';
    }
    gaze.set(alva, null);
    mode = 'try';
    return 'silence';
  };

  return {
    id: 'sth-practice', title: W.title, notice: W.notice, beats: ['sth-blue', 'sth-night'],
    at: () => alva.person.position, radius: 12,
    get leave() { return mode === 'beside' ? Infinity : 30; },
    // Met on skates, as a player comes to it: laced first.
    forCheck: () => laceForCheck(c),
    actors: people,
    endings: W.endings,
    run: async (s) => {
      await homes.ready(s);
      try { return await story(s); } finally { last = null; gaze.clear(); }
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      alvaWalks.update();
      for (const e of errands) e.update();
      clock += dt;
      // She is on the ice as long as she is not walking off it.
      if (mode !== 'off' && !alvaWalks.going && !homes.waiting(alva) && onIce(alva.person.position.x, alva.person.position.z)) on();
      if (skate.holds) {
        if (mode === 'idle' || mode === 'try') {
          // The same push, again: a few strokes across her patch of ice and a glide back round.
          tried += dt;
          const t = (tried % 9) / 9;
          const to = { x: ALVA.x + Math.cos(t * Math.PI * 2) * 3.2, z: ALVA.z + Math.sin(t * Math.PI * 2) * 1.6 };
          // Talking, she lets the glide run out and listens; nor does she push on into Saga when
          // Saga skates up close: she lets it run out there too.
          const close = flat(skate.spot, me.person.position);
          if (close < 2.4) {
            // Too near: a push away from her, which ploughs out what glide there is toward her.
            const ax = skate.spot.x - me.person.position.x;
            const az = skate.spot.z - me.person.position.z;
            const k = 0.45 / Math.max(close, 0.1);
            skate.steer(ax * k, az * k, false, dt);
          } else if (mode === 'idle') skate.steer(0, 0, false, dt);
          else steerTo(to, dt, false, 0.55);
        } else if (mode === 'beside') {
          // Beside Saga, a little behind, on her left: harder when behind, eased when level.
          const h = me.person.yaw;
          const want = { x: me.person.position.x + Math.cos(h) * 1.4 - Math.sin(h) * 0.5, z: me.person.position.z - Math.sin(h) * 1.4 - Math.cos(h) * 0.5 };
          const inside = { x: Math.min(Math.max(want.x, ICE.x0 + 0.8), ICE.x1 - 0.8), z: Math.min(Math.max(want.z, ICE.z0 + 0.8), ICE.z1 - 0.8) };
          const d = flat(skate.spot, inside);
          // Pushing harder to keep up: deeper strokes when she falls behind, and the nerve comes with it.
          skate.sure = Math.max(skate.sure, 0.6);
          steerTo(inside, dt, d > 1.6, d < 0.4 ? 0 : 1);
          lap -= dt;
          // Each of her lap lines once: three on one lap, then she skates quiet.
          if (lap <= 0 && last && d < 3 && spoke < W.lap.length) { lap = 9; quiet(last.say(alva, W.name, W.lap[spoke++])); }
        } else if (mode === 'boards') {
          const d = steerTo(BOARDS, dt, false, 0.6);
          if (d < 0.5) {
            // One hand on the rail; small pushes back and forth along the boards.
            const t = Math.sin(clock * 0.9);
            steerTo({ x: BOARDS.x, z: BOARDS.z + t * 1.6 }, dt, false, 0.35);
          }
        } else if (mode === 'off') {
          const d = steerTo({ x: ICE.x1 - 0.2, z: GATE.z }, dt, false, 0.7);
          if (d < 0.5 || !onIce(skate.spot.x, skate.spot.z)) { off(); alvaWalks.go([OFF[0]], 0.8); }
        }
      }
      // Her left hand on the rail at the boards.
      rail = ease(rail, mode === 'boards' && skate.holds && flat(skate.spot, BOARDS) < 2, dt, 2.5);
      if (rail > 0) {
        v.set(RINK.x0 + 0.04, iceY + RAIL, alva.person.position.z + 0.15);
        palmOn(alva.person, 'L', v, fw.set(0, 0, 1), up.set(0, -1, 0), 'wrap', rail);
      }
      // Her friends wait at the gate, looking her way, until they go.
      for (const [i, f] of friends.entries()) if (!errands[i].going && !f.walker.busy) turnToward(f, alva.person.position, dt, 2);
      if (!skate.holds && !alvaWalks.going && mode === 'off') alvaWalks.go(OFF.slice(1), 1.1);
      hideUnseen(c.stage.camera, people);
    },
    reset: () => {
      mode = 'try';
      rail = 0;
      tried = 0;
      spoke = 0;
      gaze.clear();
      alvaWalks.stop();
      for (const e of errands) e.stop();
      palmOn(alva.person, 'L', v, fw, up, 'relaxed', 0);
      off();
      for (const p of people) homes.later(p);
    },
  };
};

export const PRACTICE_SPOTS = { alva: ALVA, boards: BOARDS, gate: GATE };
