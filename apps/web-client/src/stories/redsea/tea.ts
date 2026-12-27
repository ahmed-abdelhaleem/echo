import { CylinderGeometry, Group, Matrix4, SphereGeometry, Vector3 } from 'three';
import { grip, type ItemSpec } from '../../play/item';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { quiet, Gaze, type Props } from '../shared/kit';
import { Alongside, clip, flat, giveRoom, GLASS_HELD, GLASS_TAKE, Homes, passedBy, person, prop, recall, release, shared, SIP, still, teaGlass, walk, yawTo } from './kit';
import { SPOTS } from './spots';
import { TEA as T } from './words';

/** A small enamel teapot, held by its handle. */
function teapot(p: Props): ItemSpec {
  const g = new Group();
  const body = new SphereGeometry(0.075, 12, 9);
  body.scale(1, 0.85, 1);
  g.add(p.solid([
    p.part(body, 0x2f6a8a, 0, 0.065), p.part(new CylinderGeometry(0.03, 0.035, 0.02, 10), 0x2f6a8a, 0, 0.13),
    p.part(new CylinderGeometry(0.008, 0.014, 0.11, 6), 0x2f6a8a, 0, 0.08, 0.1, 0.9), p.part(new CylinderGeometry(0.008, 0.008, 0.1, 6), 0x1e1e1e, 0, 0.08, -0.095),
  ]));
  return {
    id: 'teapot', object: g, zoom: 30, shape: { kind: 'cylinder', radius: 0.01, y0: 0.03, y1: 0.13 },
    main: grip([0, 0.08, -0.1], [0, 1, 0], [0, 0, 1], 'wrap', [0, 0, -1]),
    inspect: POT_HELD, carry: POT_HELD,
  };
}
/** A glass carried walking: low and close, the elbow at the side, not held out. */
const WALKING = { right: 0.15, up: -0.32, forward: 0.2, pitch: 0, yaw: Math.PI - 0.5 };
const POT_HELD = { right: 0.18, up: -0.2, forward: 0.36, pitch: 0, yaw: Math.PI / 2 };

/**
 * Design 1.3, `sea-tea`. At night Amm Ramzy pours a glass in his door as Yara comes down the
 * covered lane on her way home, and walks out with it; the talk happens walking. She can take
 * it and drink it as they go (he walks with her to the lane's end and takes the glass back),
 * promise to send visitors, or thank him and not take it. If she says nothing he sets the glass
 * on his ledge.
 */
export const teaInTheShop: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ramzy = await person(c, 'ramzy', SPOTS.ramzy);
  giveRoom(c, [ramzy]);
  const homes = new Homes(c.stage.camera);
  homes.add(ramzy, SPOTS.ramzy, () => ramzy.home());
  const gaze = new Gaze();
  const along = new Alongside(c, ramzy);
  // The ledge is behind him as he stands in his door (places/redsea/souk.ts): he turns to it, a step west.
  const AT_LEDGE = { x: SPOTS.ledge.x + 0.12, z: SPOTS.ledge.z - 0.5, yaw: 0 };
  const ledgeAt = (dx: number): Matrix4 => new Matrix4().setPosition(SPOTS.ledge.x + dx, SPOTS.ledge.y, SPOTS.ledge.z);
  const glass = prop(c.place.scene, teaGlass(sh.props), SPOTS.ledge.x, SPOTS.ledge.y, SPOTS.ledge.z);
  const pot = prop(c.place.scene, teapot(sh.props), SPOTS.ledge.x + 0.22, SPOTS.ledge.y, SPOTS.ledge.z, Math.PI / 2);
  const me = c.place.actors[0];
  const where = new Vector3(SPOTS.shop.x, 0, SPOTS.shop.z);
  const v = new Vector3();
  let poured = false;
  let chat = 3;
  let last: MomentStage | null = null;
  let live = false;
  /** She is in the covered lane, coming or going, within sight of his door. */
  const inLane = (): boolean => {
    const q = me.person.position;
    return q.x > SPOTS.lane.x0 - 2 && q.x < SPOTS.lane.x1 + 2 && q.z > SPOTS.lane.z0 - 0.5 && q.z < SPOTS.lane.z1 + 0.5 && flat(q, where) < 34;
  };

  /** Back in his door, the glass on the ledge for whoever comes next. */
  const backToShop = async (): Promise<void> => {
    along.stop();
    gaze.clear();
    // Whatever gesture he was making ends: he does not walk back with a hand held out.
    ramzy.person.stopActs(0.4);
    if (ramzy.hands.item === glass) {
      await walk(c, ramzy, AT_LEDGE, 1.3);
      if (ramzy.hands.item === glass) await ramzy.hands.putDown(ledgeAt(0)).catch(() => {});
      if (ramzy.hands.item === glass) recall(glass, [ramzy.hands]);
    }
    await walk(c, ramzy, SPOTS.ramzy, 1.3);
  };

  /**
   * Back to his door with the glass, the moment still running until he is there: his hands keep
   * their time (a closed moment's time stops, and a hand would hang in the air where it was).
   */
  let returning = false;
  const goingBack = async (): Promise<void> => {
    returning = true;
    try { await backToShop(); } finally { returning = false; }
  };

  /** The glass drawn in close before he walks back with it, while his story's time still runs. */
  const drawIn = async (): Promise<void> => {
    if (ramzy.hands.holding && ramzy.hands.item === glass) await ramzy.hands.moveTo(WALKING, { seconds: 0.5 }).catch(() => {});
  };

  const story = async (s: MomentStage): Promise<string> => {
    const p = s.player;
    const passed = passedBy(s, () => (along.going ? ramzy.person.position : where), 7, 14);
    // He pours as she comes down the lane, from as soon as she is in it: the pot over the glass on
    // the ledge, a short pour, so the glass is ready even for somebody hurrying through.
    await s.time.until(() => s.distance(where) < 11 || inLane() || passed(), 60);
    if (!poured) {
      poured = true;
      await walk(c, ramzy, AT_LEDGE, 1);
      await ramzy.hands.pickUp(pot, POT_HELD).catch(() => {});
      if (ramzy.hands.holding && ramzy.hands.item === pot) {
        await ramzy.hands.moveTo({ right: 0.1, up: -0.12, forward: 0.42, pitch: 0, yaw: Math.PI / 2, roll: 0.9 }, { seconds: 0.6 });
        s.sound('pour', glass.position(v));
        await s.time.wait(0.8);
        await ramzy.hands.putDown(pot.home.clone()).catch(() => {});
      }
      await ramzy.hands.pickUp(glass, GLASS_HELD).catch(() => {});
    }
    if (passed()) { await goingBack(); return 'silence'; }
    // Out into the lane with it, toward her.
    gaze.set(ramzy, p);
    along.start(me.person.position.z < SPOTS.ramzy.z - 1.5 ? 1 : -1);
    quiet(s.say(ramzy, 'Ramzy', T.ramzy));
    await s.time.wait(1.2);
    let nearest = flat(p.person.position, where);
    const said = await s.offer([
      { id: 'drink', label: `"${T.replies.drink}"` },
      { id: 'send', label: `"${T.replies.send}"` },
      { id: 'later', label: `"${T.replies.later}"` },
    ], () => {
      // Still coming down the lane toward him is not going away: only going off from the nearest she came.
      const d = flat(p.person.position, where);
      nearest = Math.min(nearest, d);
      return passed() || d > Math.max(16, nearest + 6);
    });
    if (said === 'drink') {
      // The glass from his hand to hers, standing: both stop, he steps round in front of her and holds it out.
      // (Handed over walking, her arm chased his moving hand and stayed stretched out for the length of the lane.)
      const side = along.side;
      let got = false;
      for (let tries = 0; tries < 4 && !got; tries++) {
        // He keeps beside her with it until she stands (a hand cannot take a glass from a hand that is walking away).
        await s.time.until(() => p.person.speed < 0.2 && s.distance(ramzy.person.position) < 2.4, tries ? 18 : 2.5);
        if (flat(p.person.position, where) > 36) break;
        along.stop();
        await s.borrow(async (loan) => {
          const q = p.person.position;
          const toHim = yawTo(q, ramzy.person.position);
          const meet = { x: q.x + Math.sin(toHim) * 0.8, z: q.z + Math.cos(toHim) * 0.8 };
          const coming = walk(c, ramzy, { ...meet, yaw: yawTo(meet, q) }, 1.2);
          if (!(await loan.walkTo({ x: q.x, z: q.z, yaw: toHim }, ramzy.person.headPosition(v)))) return;
          await coming;
          if (loan.left()) return;
          await p.hands.receive(ramzy.hands, 'R', GLASS_TAKE, WALKING).catch(() => {});
        });
        got = p.hands.held === glass;
        if (!got) along.start(side);
      }
      if (!got) {
        // Thanked, and walked on without ever stopping for it: the glass goes back to the ledge.
        await drawIn();
        await goingBack();
        return 'later';
      }
      s.carry(glass);
      along.start(side);
      for (let i = 0; i < 3 && p.hands.item === glass; i++) {
        await s.time.wait(i ? 3.5 : 1.5);
        if (p.hands.item !== glass) break;
        await p.hands.moveTo(SIP, { seconds: 0.6 });
        await s.time.wait(0.9);
        if (p.hands.holding && p.hands.item === glass) await p.hands.moveTo(WALKING, { seconds: 0.5 });
      }
      // At the lane's end he takes the glass back, and goes home to his shop.
      const end = p.person.position.x < SPOTS.ramzy.x ? SPOTS.laneWest : SPOTS.laneEast;
      // Or, the glass drunk, as soon as she stands still for a few seconds: he takes it there.
      const stood = p.person.position.clone();
      let stoodFor = 0;
      for (let t = 0; t < 120; t += 0.25) {
        if (flat(p.person.position, end) < 6 || flat(p.person.position, where) > 30 || p.hands.item !== glass || stoodFor > 4) break;
        await s.time.wait(0.25);
        if (flat(p.person.position, stood) > 0.4) { stood.copy(p.person.position); stoodFor = 0; } else stoodFor += 0.25;
      }
      if (p.hands.holding && p.hands.item === glass) {
        // Not handed back walking, arms out: both stop, he steps round in front of her, and takes it.
        along.stop();
        await s.borrow(async (loan) => {
          const q = p.person.position;
          const toHim = yawTo(q, ramzy.person.position);
          const meet = { x: q.x + Math.sin(toHim) * 0.75, z: q.z + Math.cos(toHim) * 0.75 };
          const coming = walk(c, ramzy, { ...meet, yaw: yawTo(meet, q) }, 1.1);
          if (!(await loan.walkTo({ x: q.x, z: q.z, yaw: toHim }, ramzy.person.headPosition(v)))) return;
          await coming;
          if (loan.left() || !(p.hands.holding && p.hands.item === glass)) return;
          await ramzy.hands.receive(p.hands, 'R', grip([0.032, 0.045, 0], [0, 0.1, -1], [-1, 0, 0], 'mug', [1, 0, 0]), WALKING).catch(() => {});
        });
        if (p.hands.item !== glass) s.carry(null);
      }
      ramzy.person.nod();
      await drawIn();
      await goingBack();
      return 'drink';
    }
    if (said === 'send') {
      await s.say(ramzy, 'Ramzy', T.send);
      ramzy.person.play(clip(ramzy, 'accept'), { upperBody: true, fade: 0.3 });
      await s.time.wait(1.4);
      await drawIn();
      await goingBack();
      return 'send';
    }
    if (said === 'later') {
      await s.say(ramzy, 'Ramzy', T.later);
      await drawIn();
      await goingBack();
      return 'later';
    }
    // Nothing said: he stops, and sets the glass on his ledge.
    await drawIn();
    await goingBack();
    return 'silence';
  };

  return {
    id: 'sea-tea', title: T.title, notice: T.notice, beats: ['sea-night'],
    // Met as soon as she is in the lane (the lane is straight and lit: he sees her from his door);
    // otherwise within 12 m of his shop, as from the street ends of El Balad's alleys.
    at: () => (along.going ? ramzy.person.position : !live && inLane() ? me.person.position : where), radius: 12,
    get leave() { return me.hands.item === glass || returning ? Infinity : 50; },
    actors: [ramzy], endings: T.endings,
    run: async (s) => {
      last = s;
      live = true;
      await homes.ready(s);
      try { return await story(s); } finally { along.stop(); gaze.clear(); live = false; }
    },
    update: (dt) => {
      homes.update();
      along.update(dt);
      gaze.update();
      // Between customers he stands in his door and talks across the lane to the shop opposite.
      chat -= dt;
      if (chat <= 0) {
        chat = 9;
        if (!along.going && !ramzy.walker.busy && !ramzy.hands.item && flat(ramzy.person.position, SPOTS.ramzy) < 0.4) ramzy.person.play(clip(ramzy, 'talk'), { upperBody: true, fade: 0.5 });
      }
    },
    reset: () => {
      along.stop();
      gaze.clear();
      poured = false;
      returning = false;
      if (last && me.hands.item === glass) last.carry(null);
      recall(glass, [ramzy.hands, me.hands]);
      recall(pot, [ramzy.hands]);
      ramzy.hands.reset();
      still(ramzy);
      homes.later(ramzy);
    },
    dispose: () => release(c),
  };
};
