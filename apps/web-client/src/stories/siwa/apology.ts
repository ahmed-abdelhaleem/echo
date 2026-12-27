import { BoxGeometry, Vector3 } from 'three';
import type { Actor } from '../../places/place';
import type { HoldPose } from '../../play/item';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { face, hideFar, walk } from '../shared/kit';
import { Alongside, at, Errand, flat, flatOn, furnish, giveWay, groundOf, Homes, makeRoom, Palm, person, prop, recall, release, round, shared, silence, stillNow, whenFree, yawTo } from './kit';
import { BASKET_HELD, BASKET_TAKE, basket, COLOURS } from './props';
import { APOLOGY } from './spots';

/** Held out over the wall: the basket's bottom clears the wall's top. */
const OVER: HoldPose = { right: 0.04, up: -0.14, forward: 0.56, pitch: 0, yaw: Math.PI / 2 };
/** Held out across the gateway to the man inside it. */
const ACROSS: HoldPose = { right: 0.1, up: -0.42, forward: 0.46, pitch: 0, yaw: Math.PI / 2 };

/**
 * `siwa-apology`, Dates walk faster than words. Afternoon, the channel bank. Hagg Idris fell
 * out with his neighbour Abu Bakr over the water. Custom would settle it at the festival in
 * October. He is sorting a basket of dates on top of his garden wall when Omar comes along the
 * bank, and holds it out over the wall to him.
 */
export const apology: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const scene = c.place.scene;
  const me = c.place.actors[0];
  const idris = await person(c, sh, 'idris', APOLOGY.idris);
  // Abu Bakr has no outfit in the line-up yet: an older man in a brown galabeya and white cap.
  const abu = await person(c, sh, 'abubakr', APOLOGY.abuBakr);
  const people = [idris, abu];
  giveWay(people, me);
  makeRoom(c, people);

  // Idris's garden wall along the bank and Abu Bakr's gate are the place's own; or, without
  // them (a bare test place), a length of wall to hold the basket over.
  const W = APOLOGY.wall;
  const wy = ground(W.x, W.z);
  const wall = sh.props.solid([
    sh.props.part(new BoxGeometry(W.length, W.height - 0.06, W.thick), COLOURS.mud, 0, (W.height - 0.06) / 2),
    sh.props.part(new BoxGeometry(W.length + 0.04, 0.06, W.thick + 0.06), 0xb39a76, 0, W.height - 0.03),
  ]);
  wall.position.set(W.x, wy, W.z);
  furnish(c, wall, 'idris wall', W.x, W.z, W.length, W.thick, wy + W.height);

  const onWall = at(APOLOGY.basket.x, wy + W.height, APOLOGY.basket.z, 0);
  const dates = prop(scene, basket(sh.props), APOLOGY.basket.x, wy + W.height, APOLOGY.basket.z, 0);

  const homes = new Homes(c.stage.camera);
  homes.add(idris, APOLOGY.idris, () => idris.home());
  homes.add(abu, APOLOGY.abuBakr, () => abu.home());
  const sort = new Palm(idris.person, 'R');
  const steady = new Palm(idris.person, 'L');
  const lean = new Palm(abu.person, 'R');
  const clasp = new Palm(abu.person, 'L');
  const knuckle = new Palm(me.person, 'R');
  const look = new Vector3();
  const along = new Alongside(idris, () => me, -1);
  const idrisGoes = new Errand(idris);
  const abuGoes = new Errand(abu);
  /** What is going on now: changes where the story is measured from and how far it lets him go. */
  let mode: 'wall' | 'carry' | 'walk' = 'wall';
  let busy = false;
  let clock = 0;
  let last: MomentStage | null = null;
  const middle = new Vector3(APOLOGY.between.x, 0, APOLOGY.between.z);
  const bank = new Vector3(W.x, 0, W.z - 1);

  /** Before Omar comes: Idris picks over the dates in the basket on the wall top; Abu Bakr leans in his gateway. */
  const idle = (): void => {
    if (!busy && !homes.waiting(idris) && !idris.walker.busy && flat(idris.person.position, APOLOGY.idris) < 0.5) {
      if (!sort.on) {
        sort.go(flatOn(-0.5, W.height + 0.16, 0.92, 'plate'), 0.8);
        steady.go(flatOn(-0.25, W.height + 0.02, 0.98, 'relaxed'), 0.8);
      }
      sort.wobble[0] = Math.sin(clock * 1.7) * 0.04;
      sort.wobble[1] = Math.max(0, Math.sin(clock * 3.4)) * 0.03;
    }
    if (!homes.waiting(abu) && !abu.walker.busy && !abu.hands.item && flat(abu.person.position, APOLOGY.abuBakr) < 0.4) {
      // Out on the track before his gate, hands clasped behind him, looking up and down it.
      if (!lean.on) lean.go({ at: [0.02, 0.98, -0.2], fingers: [0, -0.3, -1], palm: [0, 0, -1], pose: 'relaxed' }, 0.9);
      if (!clasp.on) clasp.go({ at: [-0.04, 0.96, -0.21], fingers: [0, -0.3, -1], palm: [0, 0, 1], pose: 'relaxed' }, 0.9);
      if (!abu.person.lookTarget || Math.floor(clock / 6) !== Math.floor((clock - 1 / 30) / 6)) {
        const k = Math.floor(clock / 6) % 3;
        look.set(APOLOGY.abuBakr.x - 6, 1.5, APOLOGY.abuBakr.z + (k - 1) * 14);
        abu.person.lookTarget = look;
      }
    } else if (lean.on) { lean.free(); clasp.free(); }
  };

  /** Idris lifts the basket off the wall top and holds it out over it. */
  const holdOver = async (): Promise<void> => {
    busy = true;
    sort.free();
    steady.free();
    sort.wobble.fill(0);
    await walk(idris, APOLOGY.offer, 0.8, () => false);
    if (!idris.hands.item) await idris.hands.pickUp(dates, OVER);
  };
  /** And puts it back on the wall where it was. */
  const putBack = async (): Promise<void> => {
    if (idris.hands.item !== dates) return;
    await walk(idris, APOLOGY.offer, 0.8, () => false);
    await idris.hands.putDown(onWall);
    busy = false;
  };

  /** Abu Bakr takes it in through his gate and sets it down inside, by the path: it is his now. */
  const takeIn = async (s: MomentStage): Promise<void> => {
    const to = APOLOGY.inside;
    await walk(abu, to, 0.9, () => false);
    if (abu.hands.item !== dates) return;
    const x = to.x + Math.sin(to.yaw) * 0.5;
    const z = to.z + Math.cos(to.yaw) * 0.5;
    await abu.hands.putDown(at(x, ground(x, z), z, to.yaw));
    s.sound('put-luggage', dates.position(new Vector3()));
  };

  /** Omar takes it over the wall from his hand. */
  const takeIt = async (s: MomentStage): Promise<boolean> => {
    const got = await s.borrow(async (loan) => {
      const stand = { x: APOLOGY.offer.x, z: W.z - W.thick / 2 - 0.55, yaw: 0 };
      if (!(await loan.walkTo(stand, dates.position(new Vector3()))) || loan.left()) return false;
      if (idris.hands.item !== dates) return false;
      await s.player.hands.receive(idris.hands, 'R', BASKET_TAKE, BASKET_HELD);
      s.sound('take-luggage', dates.position(new Vector3()));
      s.carry(dates);
      return s.player.hands.item === dates;
    });
    return got === true;
  };

  /** Abu Bakr takes the basket across his gateway from whoever brings it. */
  const intoHisHands = async (s: MomentStage, from: Actor): Promise<boolean> => {
    await face(abu, from.person.position);
    lean.free();
    clasp.free();
    abu.person.lookTarget = from.person.headPosition(new Vector3());
    if (from === me) {
      await me.hands.moveTo(ACROSS, { seconds: 0.5 });
    } else {
      await from.hands.moveTo(ACROSS, { seconds: 0.6 });
    }
    await abu.hands.receive(from.hands, 'R', BASKET_TAKE, BASKET_HELD);
    s.sound('take-luggage', dates.position(new Vector3()));
    if (from === me) s.carry(null);
    return abu.hands.item === dates;
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    const near = (r: number) => (): boolean => s.distance(idris.person.position) < r;
    if (!(await whenFree(s, near(16)))) return null;
    await s.time.until(near(7), 40);
    if (!near(7)()) return null;
    idris.person.lookTarget = me.person.headPosition(new Vector3());
    await holdOver();
    await s.say(idris, 'Hagg Idris', 'Take these to Abu Bakr. Say they are from the channel.');
    let took = false;
    const reach = s.prompt({ id: 'take', prompt: 'Take the basket', at: () => dates.position(new Vector3()), reach: 1.8, run: async () => { if (!took && !me.hands.item) took = await takeIt(s); } });
    const quiet = silence(s, () => idris.person.position, 24, 14);
    const said = await s.offer([
      { id: 'carry', label: '"I\'ll take them."' },
      { id: 'walk', label: '"Come with me. I\'ll knock, you say it."' },
      { id: 'wait', label: '"The festival is the day for it, Hagg. It keeps."' },
    ], () => took || quiet());
    reach();

    if (said === 'carry' || took) {
      if (!took) took = await takeIt(s);
      if (!took) { await putBack(); return 'quiet'; }
      mode = 'carry';
      idris.person.nod();
      busy = false;
      // At the gate Abu Bakr takes it from his hands; Idris goes back to his garden's work.
      s.mark(() => abu.person.headPosition(new Vector3()));
      let given = false;
      let handing = false;
      const give = s.prompt({
        id: 'give', prompt: 'Give the basket to Abu Bakr', at: () => abu.person.headPosition(new Vector3()).setY(1), reach: 2.2,
        run: async () => {
          if (given || handing || me.hands.item !== dates) return;
          handing = true;
          await s.borrow(async (loan) => {
            const stand = { ...APOLOGY.before };
            if (!(await loan.walkTo(stand, abu.person.position)) || loan.left()) return;
            given = await intoHisHands(s, me);
          });
          handing = false;
        },
      });
      await s.time.until(() => given || (!handing && me.hands.item !== dates), 900);
      give();
      s.mark(null);
      if (!given) return null;
      // He holds it a moment, says nothing; then:
      await s.time.wait(1.6);
      abu.person.lookTarget = me.person.headPosition(new Vector3());
      await s.say(abu, 'Abu Bakr', 'Tell him the water runs both ways.');
      abu.person.lookTarget = null;
      await takeIn(s);
      return 'carried';
    }

    if (said === 'walk') {
      mode = 'walk';
      // He keeps the basket, goes out through the gap in his garden fence onto the track, waits
      // there for Omar coming round by the bank, and walks with him at Omar's speed.
      await idris.hands.moveTo(BASKET_HELD, { seconds: 0.6 });
      idris.person.lookTarget = null;
      for (const p of APOLOGY.round) await walk(idris, { ...p }, 1.4, () => false);
      // Out on the track he comes to Omar and walks with him, at Omar's pace.
      along.start();
      // Omar knocks on the gate pillar, with his knuckles at head height.
      const post = APOLOGY.posts[0];
      const pillar = new Vector3(post.x, ground(post.x, post.z) + 1.35, post.z);
      let knocked = false;
      const knock = s.prompt({
        id: 'knock', prompt: 'Knock at the gate', at: () => pillar, reach: 1.7,
        run: async () => {
          if (knocked) return;
          knocked = true;
          await s.borrow(async (loan) => {
            const yaw = yawTo(me.person.position, pillar);
            if (!(await loan.walkTo({ x: post.x - Math.sin(yaw) * 0.62, z: post.z - Math.cos(yaw) * 0.62, yaw }, pillar)) || loan.left()) return;
            for (let i = 0; i < 2; i++) {
              await s.time.wait(knuckle.go(round(0.06, 1.42, 0.5), i ? 0.16 : 0.4));
              s.sound('knock', pillar);
              await s.time.wait(knuckle.go(round(0.06, 1.42, 0.36), 0.16));
            }
            knuckle.free();
          });
          knuckle.free();
        },
      });
      const there = (): boolean => (knocked || flat(me.person.position, APOLOGY.abuBakr) < 3.2) && flat(idris.person.position, APOLOGY.abuBakr) < 5;
      // Omar stays where he is: after a while Idris takes it back over the wall, nothing said.
      const best = { d: flat(me.person.position, APOLOGY.abuBakr), at: clock };
      await s.time.until(() => {
        const d = flat(me.person.position, APOLOGY.abuBakr);
        if (d < best.d - 0.5) { best.d = d; best.at = clock; }
        return there() || clock - best.at > 40;
      }, 900);
      knock();
      along.stop();
      if (!there()) {
        idris.person.shake();
        for (const p of [...APOLOGY.round].reverse()) await walk(idris, { ...p }, 1.2, () => false);
        await putBack();
        return 'quiet';
      }
      // Idris says it himself.
      if (!knocked) s.sound('knock', pillar);
      // He steps up into the gateway beside Omar, on whichever side Omar is not.
      const sides = [0.55, -0.55].map((turn) => {
        const yaw = abu.person.yaw + turn;
        return { x: abu.person.position.x + Math.sin(yaw) * 1.0, z: abu.person.position.z + Math.cos(yaw) * 1.0, yaw: yaw + Math.PI };
      });
      sides.sort((a, b) => flat(b, me.person.position) - flat(a, me.person.position));
      await walk(idris, sides[0], 1.0, () => false);
      await face(abu, idris.person.position);
      abu.person.lookTarget = idris.person.headPosition(new Vector3());
      idris.person.lookTarget = abu.person.headPosition(new Vector3());
      await s.say(idris, 'Hagg Idris', 'They are from the channel.');
      await intoHisHands(s, idris);
      abu.person.nod();
      await s.time.wait(1);
      for (const a of people) a.person.lookTarget = null;
      idrisGoes.go(APOLOGY.idris, 1.1);
      await takeIn(s);
      return 'walked';
    }

    if (said === 'wait') {
      await s.say(idris, 'Hagg Idris', 'Ten months is long for a basket.');
      await putBack();
      idris.person.lookTarget = null;
      return 'wait';
    }

    // Nothing said: he lowers it back onto the wall and goes on sorting.
    idris.person.lookTarget = null;
    idris.person.shake();
    await putBack();
    return 'quiet';
  };

  return {
    id: 'siwa-apology', title: 'Dates walk faster than words', notice: 'A man holding a basket of dates over his garden wall.',
    beats: ['siwa-afternoon'],
    // Once there is somewhere to go, the story is measured from half way to the gate.
    at: () => (mode === 'wall' ? bank : middle),
    radius: 12,
    get leave() { return mode === 'wall' ? 30 : 64; },
    // Given to Abu Bakr, the basket is his and stays with him.
    carriedOff: ['basket'],
    actors: people,
    endings: {
      carried: { title: 'You carried an apology', text: 'You carried an apology from one neighbour to the other.' },
      walked: { title: 'You walked a neighbour to the gate', text: 'You walked a neighbour to the gate so he could say it himself.' },
      wait: { title: 'You said it could wait for the festival', text: 'You said it could wait for the festival.' },
      quiet: { title: 'You passed a man holding a basket of dates', text: 'You passed a man holding a basket of dates.' },
    },
    run: async (s) => {
      last = s;
      await homes.ready(s);
      try { return await story(s); } finally {
        along.stop();
        for (const a of people) a.person.lookTarget = null;
        // Whoever was left holding the basket at the end puts it on the wall top, or in Abu Bakr's garden it stays his.
        if (idris.hands.item === dates) { idris.hands.detach(); dates.setWorld(onWall); dates.captureRest(); }
        busy = false;
      }
    },
    update: (dt) => {
      clock += dt;
      homes.update();
      idle();
      along.update(dt);
      idrisGoes.update();
      abuGoes.update();
      sort.update(dt);
      steady.update(dt);
      lean.update(dt);
      clasp.update(dt);
      knuckle.after();
      knuckle.update(dt);
      hideFar(c.stage.camera.position, people);
    },
    reset: () => {
      mode = 'wall';
      busy = false;
      along.stop();
      idrisGoes.stop();
      abuGoes.stop();
      for (const p of [sort, steady, lean, clasp, knuckle]) { p.clear(); p.wobble.fill(0); }
      if (last && me.hands.item === dates) last.carry(null);
      for (const a of people) { a.hands.reset(); stillNow(a); }
      recall(dates, [idris.hands, abu.hands, me.hands]);
      dates.setWorld(onWall);
      dates.captureRest();
      dates.home.copy(dates.rest);
      dates.object.visible = true;
      for (const a of people) homes.later(a);
    },
    dispose: () => release(c),
  };
};
