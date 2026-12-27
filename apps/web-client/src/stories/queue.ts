import { Matrix4, Vector3 } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import { groundAt } from '../places/town-plan';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { silence, someone } from './common';
import { cup, Errand, flat, Gaze, giveWay, hideFar, Homes, pickUpWith, pocket, prop, recall, walk, DRINK } from './props-kit';

/** The Gull kiosk serves from a hatch on its west side; the queue runs west from it. */
const HATCH = new Vector3(51.05, 0, 20.2);
const COUNTER = { x: 50.82, y: 1.07, z: 20.45 };
const SPOT = [{ x: 49.85, z: 20.2 }, { x: 48.95, z: 20.25 }, { x: 48.05, z: 20.3 }];
const EAST = Math.PI / 2;
const MAUREEN_FROM = { x: 44, z: 25.5, yaw: EAST };
const CAL_FROM = { x: 52, z: 33, yaw: Math.PI };
/** Where Cal pushes in: beside whoever is at the front, nearer the hatch. Never anyone's place. */
const CUT = { x: SPOT[0].x + 0.32, z: SPOT[0].z - 0.62, yaw: EAST };
/** A step out of the line, beside it, for giving up a place. */
const ASIDE = { x: SPOT[0].x - 0.45, z: SPOT[0].z + 0.9, yaw: EAST };
/** Off the square after: Cal north past the lime tree, Maureen to a bench (both off the road). */
const CAL_OFF = { x: 40, z: 44 };
const MAUREEN_OFF = { x: 34.4, z: 27.1, yaw: Math.PI / 2 };
/** Bins on the square, for an empty cup. */
const BINS = [[47.4, 35.4], [34.4, 29.8], [21.6, 26.2], [9.6, 35.8], [7.6, 13.4]];
/** Sips while walking on, a few seconds apart, then the cup is empty. */
const SIPS = 4;

/**
 * At the coffee kiosk someone slips in ahead of an older woman. Speak up, offer her your
 * place, or wait. Coffee can be bought and drunk while walking on; the empty cup goes in a
 * bin, or into a pocket if there is none on the way.
 */
export const queue: MomentBuilder = async (c) => {
  keepOutOfCrowd('elder', 'teen');
  const maureen = await someone(c, 'elder', MAUREEN_FROM);
  const cal = await someone(c, 'teen', CAL_FROM);
  const coffee = prop(c.place.scene, cup('coffee'), COUNTER.x, COUNTER.y, COUNTER.z);
  coffee.object.visible = false;
  const gaze = new Gaze();
  const goM = new Errand(maureen);
  const goC = new Errand(cal);
  const homes = new Homes(c.stage.camera);
  homes.add(maureen, MAUREEN_FROM, () => { maureen.home(); maureen.person.object.visible = true; });
  homes.add(cal, CAL_FROM, () => { cal.home(); cal.person.object.visible = true; });
  const camera = c.stage.camera.position;
  const me = c.place.actors[0];
  giveWay([maureen, cal], me);
  let last: MomentStage | null = null;
  const v = new Vector3();
  const voice = HATCH.clone().setY(1.6);
  const bins = BINS.map(([x, z]) => new Vector3(x, groundAt(x, z) + 0.98, z));
  const nearestBin = (): Vector3 => { let best = bins[0]; for (const b of bins) if (flat(b, me.person.position) < flat(best, me.person.position)) best = b; return best; };
  const holds = (): boolean => me.hands.item === coffee;

  /** Which place in the line someone stands in, or -1. */
  const placeOf = (a: { person: { position: Vector3 } }): number => SPOT.findIndex((q) => flat(a.person.position, q) < 0.6);

  /** Sips now and then while she walks; nothing stops for it. */
  const sip = async (s: MomentStage): Promise<number> => {
    let left = SIPS;
    while (left > 0 && holds()) {
      await s.time.wait(left === SIPS ? 2.5 : 5);
      if (!holds()) break;
      await me.hands.moveTo(DRINK, { seconds: 0.6 });
      await s.time.wait(0.9);
      if (!holds()) break;
      left--;
      await me.hands.moveTo(coffee.spec.carry, { seconds: 0.6 });
    }
    return left;
  };

  return {
    id: 'queue', title: 'The coffee queue', notice: 'There is a short queue at the Gull kiosk on the square.',
    beats: ['evening'], at: HATCH, radius: 11, actors: [maureen, cal],
    // A coffee being drunk goes along with the player; otherwise walking off ends it.
    get leave() { return holds() ? Infinity : 40; },
    endings: {
      spoke: { title: 'You spoke up in the coffee queue', text: 'You told the young man at the kiosk that Maureen had been there first. He stepped back.' },
      gave: { title: 'You gave up your place', text: 'You let Maureen go ahead of you at the kiosk.' },
      waited: { title: 'You waited your turn', text: 'You waited at the kiosk while a young man went ahead of Maureen.' },
      bought: { title: 'You bought a coffee at the Gull', text: 'You queued at the kiosk on the square and walked on with a coffee.' },
    },
    run: async (s) => {
      last = s;
      await homes.ready(s);
      const p = s.player;
      let answer: string | null = null;
      const inQueue = (): boolean => placeOf(p) >= 0;
      // Maureen comes to queue at the front; whoever gets there first is first.
      let mine = -1;
      let hers = 0;
      void walk(maureen, { ...SPOT[0], yaw: EAST }, 0.9);
      let bought = false;
      let served = false;
      const join = s.prompt({
        id: 'join', prompt: 'Queue for a coffee', at: new Vector3(SPOT[0].x, 1, SPOT[0].z), reach: 1.6,
        run: async () => {
          if (mine >= 0) return;
          // Behind her if she is already there; otherwise the front, and she comes in behind.
          const first = hers === 0 && flat(maureen.person.position, SPOT[0]) > 1.6;
          mine = first ? 0 : hers + 1;
          if (first) { hers = 1; void walk(maureen, { ...SPOT[1], yaw: EAST }, 0.9); }
          const ok = await s.borrow((loan) => loan.walkTo({ ...SPOT[mine], yaw: EAST }, voice));
          if (!ok) mine = -1;
        },
      });
      await s.time.until(() => inQueue() || s.distance(HATCH) < 6, 60);
      await s.time.wait(1.5);
      await s.time.until(() => s.quiet, 8);
      cal.person.play('m_cell_phone_talk_01', { upperBody: true, loop: true, fade: 0.4 });
      // He slides in at the hatch beside the front of the line, as if nobody were there.
      await walk(cal, CUT, 1.5);
      gaze.set(maureen, cal);
      maureen.person.play('f_idle_waiting_01', { fade: 0.5 });
      await s.say(cal, 'Cal', 'Yeah. No, I\'m getting them now. Two minutes.');
      gaze.set(maureen, p);
      const replies = [{ id: 'spoke', label: '"Excuse me, I think she was here first."' }];
      const ahead = (): boolean => mine === 0 && placeOf(p) === 0;
      if (ahead()) replies.push({ id: 'gave', label: 'Offer her your place' });
      const said = await s.offer(replies, silence(s, HATCH, 16, 9));
      if (said === 'spoke') {
        answer = 'spoke';
        gaze.set(cal, p);
        cal.person.stopActs(0.3);
        await s.say(cal, 'Cal', 'Oh. Sorry. I genuinely didn\'t see. Go on, go on.');
        // Out of the line altogether, round the side of it.
        await walk(cal, { x: SPOT[2].x - 0.8, z: SPOT[2].z + 1.1, yaw: EAST }, 1.2);
        if (placeOf(p) !== 0) await walk(maureen, { ...SPOT[0], yaw: EAST }, 0.8);
        await s.say(maureen, 'Maureen', 'Thank you, love. Tea, please, Dev. Strong enough to stand a spoon in.');
      } else if (said === 'gave') {
        answer = 'gave';
        await s.say(p, 'Noor', 'Go ahead of me. Please.');
        // A step out to the side first, so she can come up without anyone squeezing past.
        await s.borrow((loan) => loan.walkTo(ASIDE, voice));
        await walk(maureen, { ...SPOT[0], yaw: EAST }, 0.8);
        await s.say(maureen, 'Maureen', 'Aren\'t you kind. I\'ll be quick, I always have the same.');
      } else if (inQueue() || s.distance(HATCH) < 9) {
        answer = 'waited';
        await s.say(voice, 'Dev', 'Who\'s next? You, mate? Go on then.');
        await s.say(cal, 'Cal', 'Two flat whites. Cheers.');
        await s.time.wait(2);
        await s.say(maureen, 'Maureen', 'Some people are in such a hurry.');
      }
      // Whoever was served goes on with their evening.
      cal.person.stopActs(0.4);
      goC.go(CAL_OFF, 1.4);
      await s.time.wait(2.5);
      s.sound('till', voice);
      join();
      goM.go(MAUREEN_OFF, 0.8);
      gaze.clear();
      // Coffee, if wanted, once the hatch is clear: Dev sets it on the counter and it is picked up from there.
      await s.time.until(() => flat(maureen.person.position, SPOT[0]) > 1.2 && flat(cal.person.position, SPOT[0]) > 1.2, 12);
      let order: (() => void) | null = s.prompt({
        id: 'buy', prompt: 'Buy a coffee', at: new Vector3(SPOT[0].x, 1, SPOT[0].z), reach: 1.4,
        run: async () => {
          if (served) return;
          served = true;
          await s.borrow((loan) => loan.walkTo({ ...SPOT[0], yaw: EAST }, voice));
          await s.say(voice, 'Dev', 'What can I get you?');
          await s.say(p, 'Noor', 'A coffee, please. Just black.');
          s.sound('coin', voice);
          await s.time.wait(2.5);
          coffee.object.visible = true;
          s.sound('put-coffee', coffee.position(v));
          await s.say(voice, 'Dev', 'There you go. Careful, it\'s hot.');
          if (await s.borrow((loan) => pickUpWith(s, loan, coffee))) bought = true;
          else { served = false; recall(coffee, [me.hands]); coffee.object.visible = false; }
        },
      });
      // Long enough to decide; standing about after that is not waiting for anything.
      await s.time.until(() => bought || (!served && s.distance(HATCH) > 25), 45);
      if (served && !bought) await s.time.until(() => bought || !served, 20);
      order?.();
      order = null;
      if (!bought) return answer;
      // Drunk on the way, a sip at a time.
      const left = await sip(s);
      if (holds() && left === 0) {
        void s.think('That\'s the last of it.').catch(() => {});
        // The nearest bin takes the empty cup; with none on the way it goes in a pocket.
        let binned = false;
        const bin = s.prompt({
          id: 'bin', prompt: 'Put the cup in the bin', at: nearestBin, reach: 1.4,
          run: async () => {
            const at = nearestBin();
            await s.borrow(async (loan) => {
              const stand = me.walker.workSpot({ x: at.x - Math.sin(me.person.yaw) * 0.6, z: at.z - Math.cos(me.person.yaw) * 0.6, yaw: me.person.yaw }, at, 'R');
              if (!(await loan.walkTo(stand, at)) || loan.left() || !holds()) return;
              await me.hands.putDown(new Matrix4().setPosition(at.x, at.y + 0.02, at.z));
              s.carry(null);
              coffee.object.visible = false;
              binned = true;
            });
          },
        });
        await s.time.until(() => binned || !holds(), 30);
        bin();
      }
      if (holds()) { await pocket(me, coffee); s.carry(null); }
      return answer ?? 'bought';
    },
    update: () => { gaze.update(); goM.update(); goC.update(); homes.update(); hideFar([maureen, cal], camera); },
    reset: () => {
      goM.stop();
      goC.stop();
      gaze.clear();
      if (last && holds()) last.carry(null);
      recall(coffee, [me.hands]);
      coffee.object.visible = false;
      for (const a of [maureen, cal]) homes.later(a);
    },
  };
};
