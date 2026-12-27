import { Vector3 } from 'three';
import type { CrowdApi } from '../../places/place';
import type { Actor } from '../../places/place';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { crowdGivesWay, Gaze, quiet, silence } from '../shared/kit';
import { outfit } from '../../open/clothing-outfits';
import { flat, giveWay, groundOf, HAT_OUT, HAT_TAKE, hat, Homes, prop, propsOf, recall, turnToward, yawTo, dressedSomeone, winter, hideUnseen } from './kit';
import { bank, bankTop, snowman, Throw } from './snow';
import { DESIGN } from './spots';
import { HAT as W } from './words';

/*
 * sth-hat, design 3.3.6. At the rink's edge by the fire barrel, two children throw snowballs
 * at each other off a plough bank. One goes wide and knocks Märta's hat off; it lands on the
 * bank. She laughs. Sune, her husband, does not: "You saw that. Tell them."
 * Nobody bends: the snow is scooped off the bank's top, and the hat lands there too.
 */

const BARREL = DESIGN.hat;
const POST = DESIGN.hatPost;
/** The bank, along the rink's path, between the couple and the boards. */
const BANK = { x: BARREL.x + 4.4, z: BARREL.z - 4.5 };
const BANK_LEN = 6;
const BANK_W = 1.1;
const BANK_TOP = 0.8;
/** The couple, a step from the barrel; the children either side of the bank's far end. */
const MARTA = { x: BARREL.x + 3.2, z: BARREL.z - 2.6, yaw: 0 };
const SUNE = { x: BARREL.x + 2.3, z: BARREL.z - 3.3, yaw: 0 };
const KID_A = { x: BANK.x + 1.5, z: BANK.z + 2.0, yaw: Math.PI };
const KID_B = { x: BANK.x + 1.6, z: BANK.z - 3.4, yaw: 0 };
/** Where the hat comes down: the bank's top nearest Märta. */
const HAT_LANDS = { x: BANK.x - 0.15, z: BANK.z + 1.4 };
/** Where the children go to aim at the lamp-post. */
const AT_POST = [{ x: POST.x + 4.5, z: POST.z + 0.8, yaw: -Math.PI / 2 }, { x: POST.x + 5.2, z: POST.z - 1, yaw: -Math.PI / 2 }];

export const herHat: MomentBuilder = async (c) => {
  const ground = groundOf(c);
  const p = propsOf(c);
  const me = c.place.actors[0];
  const scene = c.place.scene;
  const m = await dressedSomeone(c, { ...outfit('marta'), wear: outfit('marta').wear.filter((g) => g !== 'bobble-beanie' && g !== 'beanie') }, MARTA);
  const s0 = await dressedSomeone(c, 'sune', SUNE);
  const a = await dressedSomeone(c, winter('child_a', ['puffer', 'bobble-beanie', 'mittens'], { puffer: 0x2f6f73, 'bobble-beanie': 0xc9a13b, mittens: 0xc9a13b }, { child: true }), KID_A);
  const b = await dressedSomeone(c, winter('child_b', ['puffer', 'beanie', 'mittens'], { puffer: 0x8a2b2b, beanie: 0x2c4f72, mittens: 0x2c4f72 }, { child: true }), KID_B);
  const people = [m, s0, a, b];
  for (const x of people) x.person.ground = ground;
  const crowd = (c.place as { open?: { crowd: CrowdApi | null } }).open?.crowd ?? null;
  if (crowd) { crowdGivesWay(people, crowd); }
  giveWay(people, me);

  const mound = bank(p, BANK_LEN, BANK_W, BANK_TOP);
  mound.position.set(BANK.x, ground(BANK.x, BANK.z), BANK.z);
  scene.add(mound);
  // The children's snowman at the bank's far end, his snow lantern lit beside him.
  const man = snowman(p);
  man.position.set(BANK.x - 0.5, ground(BANK.x - 0.5, BANK.z - BANK_LEN / 2 - 0.9), BANK.z - BANK_LEN / 2 - 0.9);
  man.rotation.y = -Math.PI / 2;
  scene.add(man);
  const bankY = (x: number, z: number): number => ground(BANK.x, BANK.z) + bankTop(BANK, BANK_LEN, BANK_W, BANK_TOP, x, z);
  const theHat = prop(scene, hat(p), HAT_LANDS.x, bankY(HAT_LANDS.x, HAT_LANDS.z), HAT_LANDS.z);
  theHat.object.name = 'marta-hat';
  const throws = [a, b].map((k) => new Throw(k.person, p, ground));
  for (const t of throws) scene.add(t.ball);

  const gaze = new Gaze();
  const homes = new Homes(c.stage.camera);
  homes.add(m, MARTA, () => m.home());
  homes.add(s0, SUNE, () => s0.home());
  homes.add(a, KID_A, () => a.home());
  homes.add(b, KID_B, () => b.home());
  const v = new Vector3();
  const w = new Vector3();
  let last: MomentStage | null = null;
  /** On her head, flying off it, or a thing in someone's hands or on the bank. */
  let worn = true;
  let flying = 0;
  const from = new Vector3();
  const vel = new Vector3();
  /** What the children aim at: each other, the lamp-post, or nothing for a while. */
  let aim: 'each' | 'post' | 'none' = 'each';
  let turn = 0;
  let next = 1.2;
  let said = 0;
  /** The next ball is the stray one: thrown at Märta's head. */
  let stray: (() => void) | null = null;
  /** Each run's choreography after it is told: a stale one stops when a new one begins. */
  let run = 0;
  /** Once answered, the hat goes back on her head before it is over: walking off then does not lose it. */
  let after = false;

  const scoopFor = (k: Actor, out: Vector3): Vector3 => {
    // The bank's top nearest the child, a little in from its edge.
    const z = Math.min(Math.max(k.person.position.z, BANK.z - BANK_LEN / 2 + 0.6), BANK.z + BANK_LEN / 2 - 0.6);
    const x = BANK.x + Math.sign(k.person.position.x - BANK.x) * BANK_W * 0.22;
    return out.set(x, bankY(x, z) + 0.03, z);
  };

  /** Märta goes to the bank, takes her hat off its top, and puts it back on. */
  const fetch = async (token: number, by: Actor): Promise<void> => {
    if (worn || by.hands.item === theHat) return;
    // Beside the bank, on the couple's side of it, the hat at hand height in front.
    const stand = { x: HAT_LANDS.x - 0.62, z: HAT_LANDS.z };
    await by.walker.goTo(stand.x, stand.z, yawTo(stand, HAT_LANDS), 1);
    if (token !== run || worn) return;
    await by.hands.pickUp(theHat, HAT_OUT);
    if (token !== run) return;
    if (by !== m) {
      await by.walker.goTo(m.person.position.x + Math.sin(m.person.yaw) * 0.75, m.person.position.z + Math.cos(m.person.yaw) * 0.75, yawTo(by.person.position, m.person.position), 1);
      if (token !== run) return;
      by.person.yaw = yawTo(by.person.position, m.person.position);
      await m.hands.receive(by.hands, 'R', HAT_TAKE, HAT_OUT);
      if (token !== run) return;
    }
    // Up and on: the hands bring it to the head, and it stays there.
    await m.hands.moveTo({ right: 0, up: 0.42, forward: 0.06, pitch: 0 }, { seconds: 0.8 });
    if (token !== run) return;
    m.hands.release();
    worn = true;
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    // The stray ball goes once she is close enough to see it.
    await s.time.until(() => s.distance(m.person.position) < 10, 600);
    await s.time.until(() => !throws[1].busy, 6);
    let hit = false;
    stray = () => { hit = true; };
    await s.time.until(() => hit, 8);
    m.person.play('f_gestic_laugh_low', { upperBody: true, fade: 0.25 });
    aim = 'none';
    await s.time.wait(1.2);
    gaze.set(s0, me);
    const tell = s.say(s0, W.sune, W.tell);
    quiet(tell);
    const answer = await s.offer([
      { id: 'sune', label: `"${W.replies.sune}"` },
      { id: 'laughing', label: `"${W.replies.laughing}"` },
      { id: 'kids', label: `"${W.replies.kids}"` },
    ], silence(s, () => s0.person.position, 16, 11));
    await tell.catch(() => {});
    const token = ++run;
    if (answer === 'sune') {
      s0.person.nod();
      gaze.set(a, me);
      gaze.set(b, me);
      await s.time.wait(1.4);
      gaze.set(s0, a);
      after = true;
      await fetch(token, m);
      return 'sune';
    }
    if (answer === 'laughing') {
      gaze.set(m, s0);
      await s.say(m, W.marta, W.hatBack);
      gaze.set(s0, m);
      s0.person.shrug();
      after = true;
      await fetch(token, s0);
      return 'laughing';
    }
    if (answer === 'kids') {
      gaze.set(a, me);
      gaze.set(b, me);
      await s.time.wait(1.1);
      gaze.set(a, null);
      gaze.set(b, null);
      // The game moves to the lamp-post.
      for (const [i, k] of [a, b].entries()) void k.walker.goTo(AT_POST[i].x, AT_POST[i].z, AT_POST[i].yaw, 1.6).catch(() => {});
      after = true;
      const fetching = fetch(token, m);
      await s.time.until(() => [a, b].every((k, i) => flat(k.person.position, AT_POST[i]) < 0.6), 12);
      aim = 'post';
      next = 0.3;
      await s.time.until(() => said > 0, 10);
      await fetching;
      return 'kids';
    }
    // Nobody says anything: Sune shakes his head, she fetches it herself, the game goes on.
    gaze.set(s0, null);
    s0.person.shake();
    aim = 'each';
    after = true;
    await fetch(token, m);
    return 'silence';
  };

  const target = (i: number, out: Vector3): Vector3 => {
    if (aim === 'post') return out.set(POST.x, ground(POST.x, POST.z) + 2.3 - i * 0.4, POST.z);
    const other = [a, b][1 - i].person;
    return out.set(other.position.x, other.position.y + 0.9, other.position.z);
  };

  return {
    id: 'sth-hat', title: W.title, notice: W.notice, beats: ['sth-blue'],
    at: () => m.person.position, radius: 12,
    get leave() { return after ? Infinity : 30; },
    actors: people,
    endings: W.endings,
    run: async (s) => {
      last = s;
      await homes.ready(s);
      try { return await story(s); } finally { last = null; stray = null; after = false; }
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      // The hat on her head, or on its way to the bank.
      if (worn && !m.hands.item) {
        m.person.object.updateMatrixWorld(true);
        m.person.headPosition(v);
        theHat.object.position.set(v.x, v.y + 0.04, v.z);
        theHat.object.rotation.set(0, m.person.yaw, 0);
      } else if (flying > 0) {
        flying += dt;
        const t = Math.min(flying, 0.7);
        theHat.object.position.copy(from).addScaledVector(vel, t);
        theHat.object.position.y -= 4.9 * t * t;
        theHat.object.rotation.z = t * 5;
        if (flying >= 0.7) {
          flying = 0;
          theHat.object.rotation.set(0, 0.4, 0.1);
          theHat.object.position.set(HAT_LANDS.x, bankY(HAT_LANDS.x, HAT_LANDS.z) - 0.01, HAT_LANDS.z);
          theHat.object.updateMatrixWorld(true);
          theHat.captureRest();
        }
      }
      // The children's game: turn about, scoop off the bank, throw.
      next -= dt;
      for (const [i, t] of throws.entries()) {
        const k = [a, b][i];
        t.update(dt);
        if (t.winding && t.phase !== 'scoop') turnToward(k, target(i, w), dt, 5);
        else if (t.phase === 'scoop') turnToward(k, scoopFor(k, w), dt, 5);
        else if (!t.busy && aim !== 'none' && !k.walker.busy) turnToward(k, target(i, w), dt, 2);
      }
      if (next <= 0 && aim !== 'none') {
        const i = turn % 2;
        const k = [a, b][i];
        const t = throws[i];
        if (!t.busy && !k.walker.busy) {
          turn++;
          next = aim === 'post' ? 2.2 : 2.6;
          if (stray && i === 1 && worn) {
            // The one that goes wide.
            m.person.headPosition(w);
            const done = stray;
            stray = null;
            t.start(scoopFor(k, v), w.add(new Vector3(0, 0.05, 0)), 0.75, () => {
              worn = false;
              m.hands.reset();
              from.copy(theHat.object.position);
              vel.set((HAT_LANDS.x - from.x) / 0.7, 0, (HAT_LANDS.z - from.z) / 0.7);
              vel.y = (bankY(HAT_LANDS.x, HAT_LANDS.z) - from.y + 4.9 * 0.49) / 0.7;
              flying = 1e-6;
              last?.sound('bump', from);
              done();
            });
          } else {
            const post = aim === 'post';
            t.start(scoopFor(k, v), target(i, w), post ? 0.7 : 0.8, (at) => {
              if (post) {
                last?.sound('bell', at);
                if (last && said++ === 0) quiet(last.say(k, W.child, W.five));
              } else {
                [a, b][1 - i].person.play(i ? 'f_gestic_laugh_low' : 'm_gestic_laugh_low', { upperBody: true, fade: 0.2 });
                if (last && turn % 3 === 0 && last.distance(k.person.position) < 14) quiet(last.say(k, W.child, W.idle[turn % W.idle.length]));
              }
            });
          }
        }
      }
      hideUnseen(c.stage.camera, people);
    },
    reset: () => {
      run++;
      for (const t of throws) t.stop();
      gaze.clear();
      aim = 'each';
      turn = 0;
      next = 1.2;
      said = 0;
      stray = null;
      flying = 0;
      for (const k of people) k.hands.reset();
      recall(theHat, people.map((k) => k.hands));
      worn = true;
      for (const k of people) homes.later(k);
    },
  };
};

export const HAT_SPOTS = { marta: MARTA, sune: SUNE, kids: [KID_A, KID_B], bank: BANK, lands: HAT_LANDS, post: POST };
