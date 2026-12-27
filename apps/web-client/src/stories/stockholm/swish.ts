import { Vector3 } from 'three';
import type { CrowdApi } from '../../places/place';
import type { Item } from '../../play/item';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { crowdGivesWay, Gaze, quiet, silence } from '../shared/kit';
import {
  BAG_HELD, BAG_OUT, BAG_TAKE, box, cookieBag, ease, giveWay, groundOf, Homes, palmOn, pocket, prop, propsOf, recall, standStill, yawTo, dressedSomeone, lend, hideUnseen,
} from './kit';
import { storyState } from './state';
import { DESIGN } from './spots';
import { SAGA, SWISH as W } from './words';

/*
 * sth-swish, design 3.3.2. Göran's gingerbread hut on Stortorget, next to her aunt's. Saga
 * buys one bag; worn out on the last day, he puts a second in her hands for her aunt. A
 * child in the queue behind is watching the bag.
 *
 * The hut's counter faces south, its front at the design point, its top 0.95 m up.
 */

const HUT = DESIGN.goran;
const TOP = 0.95;
/** Toward the customers, and along the counter. */
const FX = Math.sin(HUT.face);
const FZ = Math.cos(HUT.face);
const local = (out: number, along: number, yaw: number): { x: number; z: number; yaw: number } => ({ x: HUT.x + FX * out - FZ * along, z: HUT.z + FZ * out + FX * along, yaw });
/** Behind the counter, and in front of it. */
const GORAN = local(-0.65, 0, HUT.face);
const FRONT = local(0.4, -0.05, HUT.face + Math.PI);
/** The queue: a child and her father behind where Saga will stand. */
const CHILD = local(1.5, 1.2, HUT.face + Math.PI - 0.35);
const PARENT = local(2.1, 1.6, HUT.face + Math.PI - 0.3);
/** Where the bags wait on the counter, along it. */
const ON_COUNTER = [-0.45, -0.15, 0.2, 0.45];

export const swish: MomentBuilder = async (c) => {
  const ground = groundOf(c);
  const p = propsOf(c);
  const me = c.place.actors[0];
  const scene = c.place.scene;
  const y = ground(HUT.x, HUT.z) + TOP;
  const goran = await dressedSomeone(c, 'goran', GORAN);
  standStill(goran);
  const child = await dressedSomeone(c, 'queue-child', CHILD);
  const parent = await dressedSomeone(c, 'queue-parent', PARENT);
  for (const a of [goran, child, parent]) a.person.ground = ground;
  const crowd = (c.place as { open?: { crowd: CrowdApi | null } }).open?.crowd ?? null;
  if (crowd) { crowdGivesWay([child, parent], crowd); }
  giveWay([child, parent], me);

  // Bags along the counter: the first is Saga's; the second is Göran's gift.
  const bags = ON_COUNTER.map((d, i) => { const at = local(-0.1, d, 0); return prop(scene, cookieBag(p, `pepparkakor-${i}`, i % 2 ? 0x2f5a3a : 0xb8322a), at.x, y, at.z, HUT.face + Math.PI + (i - 1.5) * 0.12); });
  const mine = bags[1];
  const gift = bags[2];
  // A crate of more behind the counter, and the card reader.
  const crate = p.solid([p.part(box(0.4, 0.22, 0.3), 0x8a6a48, 0, 0.11), p.part(box(0.36, 0.06, 0.26), 0xd8c49a, 0, 0.22)]);
  const behind = local(-0.5, 0.55, 0);
  crate.position.set(behind.x, y - 0.35, behind.z);
  crate.rotation.y = HUT.face;
  const reader = p.solid([p.part(box(0.08, 0.02, 0.14), 0x222428, 0, 0.01), p.part(box(0.06, 0.003, 0.05), 0x4a8ac0, 0, 0.021, -0.03)]);
  const till = local(-0.05, -0.65, 0);
  reader.position.set(till.x, y, till.z);
  reader.rotation.y = HUT.face;
  scene.add(crate, reader);

  const gaze = new Gaze();
  const homes = new Homes(c.stage.camera);
  homes.add(goran, GORAN, () => goran.home());
  homes.add(child, CHILD, () => { child.home(); child.person.object.visible = true; });
  homes.add(parent, PARENT, () => { parent.home(); parent.person.object.visible = true; });
  const v = new Vector3();
  const f = new Vector3();
  const u = new Vector3();
  /** Göran squaring the bags up while nobody is at the counter: which bag his hand is on. */
  let tidy = 0;
  let tidyW = 0;
  let serving = false;
  /** The phone in Saga's left hand while she sends the money, 0..1. */
  let phone = 0;
  let phoning = false;
  let last: MomentStage | null = null;
  /** In her hand, not only reached for. */
  const holds = (it: Item): boolean => me.hands.held === it;

  const story = async (s: MomentStage): Promise<string | null> => {
    // The queue moves; he talks to it while he works.
    let i = 0;
    let buying = false;
    const buy = s.prompt({ id: 'buy', prompt: W.buy, at: () => mine.position(v), reach: 1.8, run: () => { buying = true; } });
    while (!buying) {
      await s.time.until(() => buying || s.distance(goran.person.position) > 14, 7);
      if (buying) break;
      if (s.distance(goran.person.position) > 14) { buy(); return null; }
      // Each of his lines once while she stands about: a man at work, not a loop.
      if (s.quiet && i < W.idle.length && s.distance(goran.person.position) < 9) await s.say(goran, W.name, W.idle[i++]);
    }
    buy();
    // At the counter: pay, take the bag, into the tote it goes. Nobody else calls out to her meanwhile.
    storyState(c.place).engaged.add('sth-swish');
    serving = true;
    const paid = await lend(c, s, async (loan) => {
      if (!(await loan.walkTo(FRONT, mine.position(v))) || loan.left()) return false;
      gaze.set(goran, me);
      s.sound('card', reader.position);
      await me.hands.pickUp(mine, mine.spec.inspect);
      if (!holds(mine)) return false;
      s.carry(mine);
      await pocket(me, mine);
      s.carry(null);
      if (loan.left()) return true;
      // He holds the second one out over the counter.
      // He stays behind his counter: only his body turns, his feet do not walk into the hut's walls.
      goran.person.yaw = yawTo(GORAN, me.person.position);
      await goran.hands.pickUp(gift, gift.spec.inspect);
      await goran.hands.moveTo(BAG_OUT, { seconds: 0.6 });
      return true;
    });
    if (!paid) { serving = false; return null; }
    const giving = s.say(goran, W.name, W.give);
    quiet(giving);
    // The bag into her hands while he speaks, if she is still there.
    if (s.distance(goran.person.position) < 2.2 && goran.hands.item === gift) {
      await lend(c, s, async (loan) => {
        if (loan.left()) return;
        await me.hands.receive(goran.hands, 'R', BAG_TAKE, BAG_HELD);
        s.carry(gift);
      });
    }
    if (goran.hands.item === gift) { await goran.hands.putDown(); }
    gaze.set(child, gift.object.position);
    serving = false;
    await giving.catch(() => {});

    let paying = false;
    const pay = s.prompt({ id: 'pay', prompt: W.pay, at: () => goran.person.position, reach: 3.2, run: () => { paying = true; } });
    const said = holds(gift) ? await s.offer([
      { id: 'take', label: `"${W.replies.take}"` },
      { id: 'child', label: `(To the child) "${W.replies.child}"` },
    ], (t) => paying || silence(s, goran.person.position, 14, 7)() || t > 30) : null;
    pay();
    gaze.set(child, null);
    let answer: string = paying ? 'pay' : said ?? 'silence';
    if (!holds(gift)) answer = said === 'take' ? 'take' : paying ? 'pay' : 'silence';

    if (answer === 'child' && holds(gift)) {
      const given = await lend(c, s, async (loan) => {
        const cp = child.person.position;
        const yaw = yawTo(me.person.position, cp);
        if (!(await loan.walkTo({ x: cp.x - Math.sin(yaw) * 0.75, z: cp.z - Math.cos(yaw) * 0.75, yaw }, cp)) || loan.left()) return false;
        gaze.set(child, me);
        await me.hands.moveTo({ right: 0.1, up: -0.42, forward: 0.42, pitch: 0 }, { seconds: 0.6 });
        // She looks up at her father first; he nods.
        gaze.set(child, parent);
        await s.time.wait(0.9);
        parent.person.nod();
        await s.time.wait(0.9);
        gaze.set(child, gift.object.position);
        await child.hands.receive(me.hands, 'R', gift.spec.main, { right: 0.12, up: -0.25, forward: 0.28, pitch: 0 });
        s.carry(null);
        return true;
      });
      if (given) {
        gaze.set(goran, child);
        await s.say(goran, W.name, W.works);
        // Into her father's shopping bag with it.
        await s.time.wait(1.2);
        if (child.hands.item === gift) await pocket(child, gift);
      } else answer = 'take';
    }
    if (answer === 'pay') {
      // She sends it as she walks off; his phone pings behind her.
      quiet((async () => {
        await s.time.wait(1.5);
        phoning = true;
        await s.time.wait(2.2);
        s.sound('sent', me.person.position);
        void s.think(W.thought).catch(() => {});
        await s.time.wait(0.6);
        phoning = false;
        s.sound('signal', goran.person.position);
        gaze.set(goran, new Vector3(goran.person.position.x, y - 0.2, goran.person.position.z + 0.2));
      })());
    }
    // God jul is hers to say or not, as she goes.
    let jul = false;
    const julOff = s.prompt({ id: 'god-jul', prompt: W.godJul, at: () => goran.person.position, reach: 7, run: () => { jul = true; } });
    await s.time.until(() => jul || s.distance(goran.person.position) > 7.5, 12);
    julOff();
    if (jul) {
      await s.say(me, SAGA, W.godJulLine);
      gaze.set(goran, me);
      await s.say(goran, W.name, W.godJulBack);
    }
    if (answer === 'pay') await s.time.until(() => !phoning, 5);
    // The bag goes in the tote after a while, whichever way it went.
    if (holds(gift)) {
      await s.time.wait(2.5);
      if (holds(gift)) { await pocket(me, gift); s.carry(null); }
    }
    return answer;
  };

  return {
    id: 'sth-swish', title: W.title, notice: W.notice, beats: ['sth-day'],
    at: new Vector3(FRONT.x + FX, ground(HUT.x, HUT.z), FRONT.z + FZ), radius: 10,
    get leave() { return holds(gift) ? Infinity : 22; },
    actors: [goran, child, parent],
    endings: W.endings,
    run: async (s) => {
      last = s;
      await homes.ready(s);
      try { return await story(s); } finally {
        storyState(c.place).engaged.delete('sth-swish');
        gaze.clear();
        serving = false;
        phoning = false;
        if (goran.hands.item) { goran.hands.reset(); }
      }
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      // His hand on the bags in turn, squaring them up, while no one is being served.
      tidyW = ease(tidyW, !serving && !goran.hands.item, dt, 1.5);
      tidy += dt * 0.4;
      const b = bags[Math.floor(tidy) % bags.length];
      if (goran.hands.item) { /* his hands are busy with a bag */ } else if (b.object.visible && !b.held) {
        b.position(v).setY(y + 0.12);
        palmOn(goran.person, 'R', v, f.set(FX, -0.3, FZ), u.set(0, -1, 0), 'plate', tidyW * Math.sin((tidy % 1) * Math.PI));
      } else palmOn(goran.person, 'R', v, f, u, 'relaxed', 0);
      // Saga's phone, in her left hand at her chest.
      phone = ease(phone, phoning, dt, 3);
      if (phone > 0 || phoning) {
        const mp = me.person;
        const fx = Math.sin(mp.yaw);
        const fz = Math.cos(mp.yaw);
        v.set(mp.position.x + fx * 0.28 + fz * 0.08, mp.position.y + 1.1, mp.position.z + fz * 0.28 - fx * 0.08);
        palmOn(mp, 'L', v, f.set(fx, 0.6, fz), u.set(0, 1, 0), 'plate', phone);
      }
      hideUnseen(c.stage.camera, [goran, child, parent]);
    },
    reset: () => {
      gaze.clear();
      serving = false;
      phoning = false;
      phone = 0;
      palmOn(me.person, 'L', v, f, u, 'relaxed', 0);
      palmOn(goran.person, 'R', v, f, u, 'relaxed', 0);
      if (last && (me.hands.item === mine || me.hands.item === gift)) last.carry(null);
      for (const bag of bags) { recall(bag, [me.hands, goran.hands, child.hands]); bag.object.visible = true; }
      goran.hands.reset();
      child.hands.reset();
      for (const a of [goran, child, parent]) homes.later(a);
    },
  };
};

export const SWISH_SPOTS = { hut: HUT, front: FRONT, child: CHILD, parent: PARENT, top: TOP };
