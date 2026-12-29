import { Matrix4, Vector3 } from 'three';
import type { CrowdApi } from '../../places/place';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { crowdGivesWay, Gaze, quiet, silence } from '../shared/kit';
import { box, cargoBike, giveWay, groundOf, holdNow, Homes, parcel, pickUpWith, prop, propsOf, putDownWith, recall, yawTo, dressedSomeone, winter, lend, hideUnseen } from './kit';
import { ferryOf } from './ferry';
import { DESIGN } from './spots';
import { BOX as W } from './words';

/*
 * sth-box, design 3.3.4. The winter boat is about to cast off. A man with a heavy box in his
 * arms: "Could you ask them to hold a moment? I've one more on the bike." The deckhand has a
 * hand on the rope. The boat waits for as long as the moment is live; there is no clock.
 * Boxes go onto a loading stack by the gangway, its top at waist height: nobody bends.
 */

const BIKE = DESIGN.cargoBike;
/** The bike's box top, where the second box rides. */
const RACK = 0.78;
const STACK_TOP = 0.8;

export const secondBox: MomentBuilder = async (c) => {
  const ground = groundOf(c);
  const p = propsOf(c);
  const me = c.place.actors[0];
  const scene = c.place.scene;
  const ferry = await ferryOf(c);
  const hand = ferry.deckhand;
  // Made at load, when the boat lies at the berth.
  const g = ferry.gangway();
  // The quay runs north-south here; the stack stands a pace south of the gangway, back from the edge.
  const STACK = { x: g.x - 1.6, z: g.z + 2.2 };
  const MAN = { x: STACK.x - 0.3, z: STACK.z + 1.2, yaw: Math.PI };
  const man = await dressedSomeone(c, winter('cyclist', ['puffer', 'beanie', 'mittens'], { puffer: 0x27405e, beanie: 0x3f6b4f, mittens: 0x2b2b2e }), MAN);
  man.person.ground = ground;
  const crowd = (c.place as { open?: { crowd: CrowdApi | null } }).open?.crowd ?? null;
  if (crowd) { crowdGivesWay([man], crowd); }
  giveWay([man], me);

  const stack = p.solid([p.part(box(1.0, STACK_TOP - 0.02, 0.8), 0x7a6040, 0, (STACK_TOP - 0.02) / 2), p.part(box(1.02, 0.04, 0.82), 0x5e4a30, 0, STACK_TOP - 0.02)]);
  stack.position.set(STACK.x, ground(STACK.x, STACK.z), STACK.z);
  scene.add(stack);
  const bike = cargoBike(p);
  bike.position.set(BIKE.x, ground(BIKE.x, BIKE.z), BIKE.z);
  bike.rotation.y = Math.PI;
  scene.add(bike);
  const first = prop(scene, parcel(p, 'box-first'), MAN.x, -50, MAN.z);
  const second = prop(scene, parcel(p, 'box-second'), BIKE.x, ground(BIKE.x, BIKE.z) + RACK, BIKE.z - 0.55, Math.PI / 2);
  const onStack = (i: number, out = new Vector3()): Vector3 => out.set(STACK.x, ground(STACK.x, STACK.z) + STACK_TOP, STACK.z + i * 0);
  // Close in: the box's handholes are at the middle of the load, half a metre is what an arm has.
  const atBike = { x: BIKE.x - 0.5, z: BIKE.z - 0.55, yaw: Math.PI / 2 };

  const gaze = new Gaze();
  const homes = new Homes(c.stage.camera);
  homes.add(man, MAN, () => man.home());
  /** The boxes on the stack so far. */
  let stacked = 0;
  let after = false;
  let stage: MomentStage | null = null;

  const putOnStack = async (it: typeof first): Promise<void> => {
    const at = onStack(stacked);
    const yaw = yawTo(man.person.position, at);
    await man.walker.goTo(at.x - Math.sin(yaw) * 0.62, at.z - Math.cos(yaw) * 0.62, yaw, 1);
    if (man.hands.item !== it) return;
    at.y += stacked * 0.3;
    await man.hands.putDown(new Matrix4().makeRotationY(yaw + Math.PI).setPosition(at));
    stacked++;
    // A step back from the stack, out of the way of whoever brings the next one.
    await man.walker.goTo(MAN.x - 0.4, MAN.z + 0.8, yawTo({ x: MAN.x - 0.4, z: MAN.z + 0.8 }, STACK), 1);
  };
  /** He goes for it himself: down the quay, lifts it off the bike, back. */
  const fetch = async (s: MomentStage, hurry: number): Promise<void> => {
    await man.walker.goTo(atBike.x, atBike.z, atBike.yaw, hurry);
    // Out of the picture his body stands still and no reach of his can end: he simply has it.
    if (man.person.object.visible) await man.hands.pickUp(second, second.spec.carry);
    if (man.hands.item !== second && !man.person.object.visible) await holdNow(man, second, second.spec.carry);
    await man.walker.goTo(STACK.x - 0.3, STACK.z + 1.0, Math.PI, 1.1);
    await putOnStack(second);
    gaze.set(man, me);
    if (s.distance(man.person.position) < 12) await s.say(man, W.name, W.aboard);
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    await holdNow(man, first, first.spec.carry);
    await s.time.until(() => s.distance(man.person.position) < 9, 600);
    gaze.set(man, me);
    const asking = s.say(man, W.name, W.ask);
    quiet(asking);
    const said = await s.offer([
      { id: 'ask', label: `"${W.replies.ask}"` },
      { id: 'carry', label: `"${W.replies.carry}"` },
      { id: 'cannot', label: `"${W.replies.cannot}"` },
    ], silence(s, () => man.person.position, 16, 11));
    await asking.catch(() => {});
    after = true;

    if (said === 'ask') {
      gaze.set(hand, me);
      await s.say(hand, W.deck, W.hold);
      hand.person.nod();
      gaze.set(man, null);
      await putOnStack(first);
      await fetch(s, 1.7);
      return 'ask';
    }
    if (said === 'carry') {
      // He points her down the quay to the bike and puts his own on the stack.
      man.person.point(new Vector3(BIKE.x, 1, BIKE.z));
      await putOnStack(first);
      gaze.set(man, me);
      let lifted = false;
      const off = s.prompt({ id: 'lift', prompt: W.pick, at: () => second.position(new Vector3()), reach: 1.8, run: () => { lifted = true; } });
      await s.time.until(() => lifted || s.distance(man.person.position) > 28, 300);
      off();
      if (!lifted) { await fetch(s, 1.4); return 'cannot'; }
      const took = await lend(c, s, (loan) => pickUpWith(s, loan, second, atBike.yaw, c));
      if (!took) { await fetch(s, 1.4); return 'cannot'; }
      // Back along the quay with it, at her own pace; the stack takes it.
      let set = false;
      const put = s.prompt({ id: 'put', prompt: W.put, at: () => onStack(stacked), reach: 1.8, run: () => { set = true; } });
      await s.time.until(() => set || me.hands.item !== second, 600);
      put();
      if (me.hands.item === second) {
        const at = onStack(stacked).add(new Vector3(0, stacked * 0.3, 0));
        const done = await lend(c, s, (loan) => putDownWith(s, loan, at, yawTo(me.person.position, at), 0, c));
        if (done) stacked++;
      }
      gaze.set(man, me);
      await s.say(man, W.name, W.aboard);
      return 'carry';
    }
    if (said === 'cannot') {
      await s.say(man, W.name, W.himself);
      gaze.set(man, null);
      await putOnStack(first);
      await fetch(s, 1.9);
      return 'cannot';
    }
    // Nobody answers: the deckhand shrugs and waits a little anyway; he goes for it himself.
    gaze.set(man, null);
    hand.person.shrug();
    await putOnStack(first);
    await fetch(s, 1.9);
    return 'silence';
  };

  return {
    id: 'sth-box', title: W.title, notice: W.notice, beats: ['sth-day'],
    at: () => man.person.position, radius: 10,
    get leave() { return after || me.hands.item === second ? Infinity : 30; },
    actors: [man],
    endings: W.endings,
    run: async (s) => {
      await homes.ready(s);
      // The boat is at the berth whenever this can be met: it waits for as long as this is live.
      await s.time.until(() => ferry.s < 0.5 && !ferry.busy, 1e9);
      ferry.busy = true;
      ferry.place();
      ferry.busy = false;
      stage = s;
      ferry.held = true;
      try { return await story(s); } finally { ferry.held = false; after = false; gaze.clear(); }
    },
    update: () => {
      homes.update();
      gaze.update();
      hideUnseen(c.stage.camera, [man]);
    },
    reset: () => {
      after = false;
      stacked = 0;
      gaze.clear();
      man.hands.reset();
      if (me.hands.item === second) stage?.carry(null);
      recall(first, [man.hands, me.hands]);
      recall(second, [man.hands, me.hands]);
      homes.later(man);
    },
  };
};

export const BOX_SPOTS = { bike: BIKE, atBike: { x: DESIGN.cargoBike.x - 0.75, z: DESIGN.cargoBike.z - 0.55 } };
