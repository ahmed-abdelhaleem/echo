import { Vector3 } from 'three';
import type { CrowdApi } from '../../places/place';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { crowdGivesWay, Gaze, goneWhenUnseen, quiet, silence, whenFree } from '../shared/kit';
import {
  Along, BITE, BUN_HELD, BUN_TAKE, bun, CUP_HELD, DRINK, ease, Errand, flat, giveWay, gloggCup, groundOf, holdNow, Homes, palmOn, pocket, prop, propsOf, recall, yawTo, dressedSomeone, lend, hideUnseen,
} from './kit';
import { engagedElsewhere } from './state';
import { DESIGN } from './spots';
import { FIKA as W } from './words';

/*
 * sth-fika, design 3.3.3. Yusuf, from last summer's job, with a coffee in his hand, spots
 * Saga by the hut just as the light is turning: "Saga! Ska vi ta en fika?" He walks with her
 * at her pace, wherever the answer takes them.
 */

const HUT = DESIGN.hut;
/** He comes up the market between the huts, coffee in hand. */
const START = { x: HUT.x + 6.5, z: HUT.z + 6, yaw: Math.PI };
const WINDOW = DESIGN.buns;
/** In front of the bun window, in the lane: the sill is 1.05 m up on the west front. */
const AT_WINDOW = { x: WINDOW.x + 0.62, z: WINDOW.z + 0.35, yaw: -Math.PI / 2 };
const SILL = 1.05;
/** Where he goes when it is over: up Västerlånggatan, out of sight. */
const AWAY = [{ x: -40, z: -10 }, { x: -40, z: -60 }];

export const fika: MomentBuilder = async (c) => {
  const ground = groundOf(c);
  const p = propsOf(c);
  const me = c.place.actors[0];
  const scene = c.place.scene;
  const yusuf = await dressedSomeone(c, 'yusuf', START);
  yusuf.person.ground = ground;
  const crowd = (c.place as { open?: { crowd: CrowdApi | null } }).open?.crowd ?? null;
  if (crowd) { crowdGivesWay([yusuf], crowd); }
  giveWay([yusuf], me);
  const coffee = prop(scene, gloggCup(p, 'yusuf-coffee'), START.x, -50, START.z);
  const buns = [0, 1].map((i) => prop(scene, bun(p, `lussekatt-${i}`), WINDOW.x - 0.25, ground(WINDOW.x, WINDOW.z) + SILL, WINDOW.z + 0.3 * i));
  for (const b of buns) b.object.visible = false;

  const gaze = new Gaze();
  const along = new Along(yusuf, () => me);
  const errand = new Errand(yusuf);
  const homes = new Homes(c.stage.camera);
  const v = new Vector3();
  const f = new Vector3();
  const u = new Vector3();
  let last: MomentStage | null = null;
  /** A sip of coffee now and then while he waits or walks. */
  let sip = 6;
  let sipping = false;
  /** His hand on the sill as he pays, 0..1. */
  let sill = 0;
  let paying = false;
  /** Walking along to the view after it is told: lines now and then while the stage lasts. */
  let chat: { s: MomentStage; next: number; i: number } | null = null;

  const cupInHand = async (): Promise<void> => {
    if (yusuf.hands.item === coffee) return;
    await holdNow(yusuf, coffee, CUP_HELD);
  };
  homes.add(yusuf, START, () => { yusuf.home(); yusuf.person.object.visible = true; });

  /** Eating a bun walking along: a bite every few seconds, the paper into a pocket at the end. */
  const eat = async (s: MomentStage, it: typeof buns[number]): Promise<void> => {
    const shape = it.object.children[0];
    for (let bites = 1; bites <= 3 && me.hands.held === it; bites++) {
      await s.time.wait(bites === 1 ? 2 : 4);
      if (me.hands.held !== it) return;
      await me.hands.moveTo(BITE, { seconds: 0.55 });
      await s.time.wait(0.6);
      shape.scale.setScalar(1 - bites * 0.25);
      if (me.hands.held === it && bites < 3) await me.hands.moveTo(it.spec.carry, { seconds: 0.5 });
      if (bites === 1) void s.think(W.thought).catch(() => {});
    }
    if (me.hands.held === it) { await pocket(me, it); s.carry(null); }
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    await cupInHand();
    // He comes along the square and sees her.
    await s.time.until(() => s.distance(yusuf.person.position) < 12, 600);
    // Not while she is at a counter or in the middle of somebody else's question.
    for (;;) {
      await s.time.until(() => !engagedElsewhere(c.place, 'sth-fika') || s.distance(yusuf.person.position) > 16, 600);
      if (!(await whenFree(s, () => yusuf.person.position, 16))) return null;
      if (!engagedElsewhere(c.place, 'sth-fika')) break;
    }
    const yaw = yawTo(yusuf.person.position, me.person.position);
    await yusuf.walker.goTo(yusuf.person.position.x + Math.sin(yaw) * 2, yusuf.person.position.z + Math.cos(yaw) * 2, null, 1.4);
    // She turned to a counter while he came over: he waits until her hands are free again.
    if (engagedElsewhere(c.place, 'sth-fika')) {
      await s.time.until(() => !engagedElsewhere(c.place, 'sth-fika') || s.distance(yusuf.person.position) > 16, 120);
      if (engagedElsewhere(c.place, 'sth-fika') || s.distance(yusuf.person.position) > 16) return null;
      await s.time.wait(0.6);
    }
    gaze.set(yusuf, me);
    yusuf.person.wave();
    const asking = s.say(yusuf, W.name, W.ask);
    quiet(asking);
    const said = await s.offer([
      { id: 'buns', label: `"${W.replies.buns}"` },
      { id: 'view', label: `"${W.replies.view}"` },
      { id: 'later', label: `"${W.replies.later}"` },
    ], silence(s, () => yusuf.person.position, 16, 10));
    // Walking starts at once; what he says waits for his own line to end.
    if (said === 'buns' || said === 'view') along.start(1);
    await asking.catch(() => {});

    if (said === 'later') {
      gaze.set(yusuf, me);
      await s.say(yusuf, W.name, W.deal);
      yusuf.person.wave();
      gaze.set(yusuf, null);
      errand.go(AWAY, 1.3);
      return 'later';
    }
    if (said === 'view') {
      // Along as far as she goes: told once they are on their way; he keeps walking with her after.
      chat = { s, next: 4, i: 0 };
      await s.time.until(() => flat(yusuf.person.position, me.person.position) > 20, 40);
      return 'view';
    }
    if (said === 'buns') {
      // To the window together, at her pace; then he buys two.
      let i = 0;
      let next = 3;
      const away = (): boolean => flat(yusuf.person.position, me.person.position) > 14;
      // She said yes and then did not go: after half a minute standing about, he goes on alone.
      let idleFor = 0;
      // Nor does he trail her across town: led 30 m further from the window than they came to it,
      // or two minutes on, he leaves it for another day. (He once followed her to Slussen, saying
      // the same three things over and over.)
      let nearest = flat(me.person.position, AT_WINDOW);
      let walked = 0;
      const astray = (): boolean => flat(me.person.position, AT_WINDOW) > nearest + 30 || walked > 120;
      while (flat(me.person.position, AT_WINDOW) > 3.2 || flat(yusuf.person.position, AT_WINDOW) > 3.6) {
        await s.time.wait(0.25);
        next -= 0.25;
        walked += 0.25;
        nearest = Math.min(nearest, flat(me.person.position, AT_WINDOW));
        idleFor = me.person.speed < 0.2 ? idleFor + 0.25 : 0;
        if (away() || idleFor > 30 || astray()) break;
        // Each thing he has to say on the way, once.
        if (next <= 0 && me.person.speed > 0.3 && i < W.walking.length) { next = 7; quiet(s.say(yusuf, W.name, W.walking[i++])); }
      }
      if (away() || idleFor > 30 || astray()) {
        along.stop();
        yusuf.person.wave();
        await s.say(yusuf, W.name, W.bye);
        errand.go(AWAY, 1.3);
        await pocket(yusuf, coffee).catch(() => {});
        return null;
      }
      along.stop();
      await yusuf.walker.goTo(AT_WINDOW.x, AT_WINDOW.z, AT_WINDOW.yaw, 1.2);
      await s.say(yusuf, W.name, W.window);
      paying = true;
      s.sound('coin', new Vector3(WINDOW.x, ground(WINDOW.x, WINDOW.z) + SILL, WINDOW.z));
      await s.time.wait(1.4);
      paying = false;
      for (const b of buns) b.object.visible = true;
      // His coffee in the other hand a moment; a bun held out to her on the paper.
      coffee.object.visible = false;
      yusuf.hands.reset();
      await holdNow(yusuf, buns[0], { right: 0.08, up: -0.12, forward: 0.42, pitch: 0 });
      // A step back from the sill, turning to her: the window is behind him, she is in front.
      const back = { x: AT_WINDOW.x + 0.55, z: AT_WINDOW.z };
      await yusuf.walker.goTo(back.x, back.z, yawTo(back, me.person.position), 0.9);
      gaze.set(yusuf, me);
      const offered = s.say(yusuf, W.name, W.bun);
      quiet(offered);
      let took = false;
      if (s.distance(yusuf.person.position) < 3) {
        await lend(c, s, async (loan) => {
          const yp = yusuf.person.position;
          // Facing him across the bun, on the side she is on, never through him.
          const yy = yawTo(yp, me.person.position);
          if (!(await loan.walkTo({ x: yp.x + Math.sin(yy) * 0.8, z: yp.z + Math.cos(yy) * 0.8, yaw: yy + Math.PI }, buns[0].position(v))) || loan.left()) return;
          await me.hands.receive(yusuf.hands, 'R', BUN_TAKE, BUN_HELD).catch(() => {});
          if (me.hands.held !== buns[0]) return;
          s.carry(buns[0]);
          took = true;
        });
      }
      if (!took) { recall(buns[0], [yusuf.hands]); buns[0].object.visible = false; }
      await offered.catch(() => {});
      // His own, and his coffee back in hand.
      buns[1].object.visible = false;
      await cupInHand();
      along.start(1);
      const eating = took ? eat(s, buns[0]) : Promise.resolve();
      await s.time.wait(6);
      along.stop();
      gaze.set(yusuf, me);
      yusuf.person.wave();
      await s.say(yusuf, W.name, W.bye);
      gaze.set(yusuf, null);
      errand.go(AWAY, 1.3);
      await eating;
      return 'buns';
    }
    // Nothing said, or she went on: he waits a moment, then goes his way.
    await s.time.wait(1.5).catch(() => {});
    gaze.set(yusuf, null);
    errand.go(AWAY, 1.3);
    return 'silence';
  };

  return {
    id: 'sth-fika', title: W.title, notice: W.notice, beats: ['sth-day', 'sth-blue'],
    at: () => yusuf.person.position, radius: 12,
    get leave() { return along.on || me.hands.item === buns[0] ? Infinity : 30; },
    actors: [yusuf],
    endings: W.endings,
    // Along to the view he keeps his coffee: it goes with him, on purpose.
    carriedOff: ['yusuf-coffee'],
    run: async (s) => {
      last = s;
      await homes.ready(s);
      try {
        const end = await story(s);
        // His cup is empty by now: into his coat pocket as he goes (along to the view, he keeps it).
        if (end !== 'view') await pocket(yusuf, coffee).catch(() => {});
        return end;
      } finally {
        chat = null;
        paying = false;
        gaze.clear();
        // Left on the way to the buns: he says nothing and goes. Along to the view, he stays.
        if (along.on && !chat && flat(yusuf.person.position, me.person.position) > 14) { along.stop(); errand.go(AWAY, 1.3); }
      }
    },
    update: (dt) => {
      homes.update();
      errand.update();
      along.update(dt);
      gaze.update();
      // He loses her if she goes far off (the boat, the steps); then he waves and goes his way.
      if (along.on && last && flat(yusuf.person.position, me.person.position) > 25) { along.stop(); errand.go(AWAY, 1.3); }
      if (chat) {
        chat.next -= dt;
        if (chat.next <= 0 && me.person.speed > 0.3 && flat(yusuf.person.position, me.person.position) < 3) {
          chat.next = 9;
          if (chat.i < W.along.length) quiet(chat.s.say(yusuf, W.name, W.along[chat.i++]));
        }
      }
      // A sip of coffee every so often.
      sip -= dt;
      if (sip <= 0 && yusuf.hands.held === coffee && !sipping) {
        sip = 9;
        sipping = true;
        void yusuf.hands.moveTo(DRINK, { seconds: 0.6 })
          .then(() => (yusuf.hands.held === coffee ? yusuf.hands.moveTo(CUP_HELD, { seconds: 0.7 }) : undefined))
          .catch(() => {}).finally(() => { sipping = false; });
      }
      // His left hand on the sill while he pays.
      sill = ease(sill, paying, dt, 3);
      if (sill > 0 || paying) {
        v.set(WINDOW.x + 0.12, ground(WINDOW.x, WINDOW.z) + SILL + 0.03, WINDOW.z + 0.15);
        palmOn(yusuf.person, 'L', v, f.set(-1, 0, 0), u.set(0, -1, 0), 'plate', sill);
      }
      if (errand.going && flat(yusuf.person.position, AWAY[AWAY.length - 1]) < 30) goneWhenUnseen(c.stage.camera, yusuf);
      hideUnseen(c.stage.camera, [yusuf]);
    },
    reset: () => {
      along.stop();
      errand.stop();
      chat = null;
      paying = false;
      sill = 0;
      gaze.clear();
      palmOn(yusuf.person, 'L', v, f, u, 'relaxed', 0);
      if (last && buns.some((b) => me.hands.item === b)) last.carry(null);
      for (const b of buns) { recall(b, [me.hands, yusuf.hands]); b.object.visible = false; b.object.children[0].scale.setScalar(1); }
      recall(coffee, [yusuf.hands]);
      coffee.object.visible = false;
      yusuf.hands.reset();
      homes.later(yusuf);
    },
  };
};

export const FIKA_SPOTS = { start: START, window: AT_WINDOW };
