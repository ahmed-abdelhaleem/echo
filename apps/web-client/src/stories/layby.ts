import { Vector3 } from 'three';
import { road } from '../drive/road-state';
import { keepOutOfCrowd } from '../places/town-life';
import { SPOTS } from '../places/town-plan';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { silence, someone } from './common';
import { Errand, face, flat, Gaze, giveWay, hideFar, Homes, StoryCar, stillNow } from './props-kit';

const CAR = SPOTS.layBy;
/** He paces up and down on the field side of his car, away from the road. */
const SIDE = { x: CAR.x - Math.cos(CAR.yaw) * 1.7, z: CAR.z + Math.sin(CAR.yaw) * 1.7 };
const PACE = [
  { x: SIDE.x + Math.sin(CAR.yaw) * 2.2, z: SIDE.z + Math.cos(CAR.yaw) * 2.2 },
  { x: SIDE.x - Math.sin(CAR.yaw) * 2.2, z: SIDE.z - Math.cos(CAR.yaw) * 2.2 },
];
const TURNS = [{ ...PACE[0], yaw: CAR.yaw + Math.PI }, { ...PACE[1], yaw: CAR.yaw }];
const START = TURNS[0];

/** The speech, as far as it has got. */
const SPEECH = [
  'Thank you all for coming. I\'m Rosie\'s dad. I\'ve been told to keep it short.',
  'When Rosie was six she ran away from home. She got as far as the gate.',
  'She sat on the wall with a sandwich and said she was seeing the world.',
  'I sat with her till it got dark. Best evening of my life, I think.',
  'Tom, she will run off sometimes. Sit on the wall with her. That\'s all I know.',
  'To Rosie and Tom.',
];

/**
 * In the lay-by out on the coast road a man practises a speech aloud beside his car: his
 * daughter marries tomorrow. Seeing someone, he asks if they would listen once. Listen and
 * say what you think, honestly or kindly, say nothing, or tell him no.
 */
export const layby: MomentBuilder = async (c) => {
  keepOutOfCrowd('visitor');
  const gerald = await someone(c, 'visitor', START);
  const car = new StoryCar(c.place.scene, c.place.world, 'lay-by car', CAR, 0x2c3e55, 'estate');
  const me = c.place.actors[0];
  const camera = c.stage.camera.position;
  const gaze = new Gaze();
  const walk = new Errand(gerald);
  giveWay([gerald], me);
  const homes = new Homes(c.stage.camera);
  homes.add(gerald, START, () => { gerald.home(); gerald.person.object.visible = true; });
  const at = new Vector3(SIDE.x, 0, SIDE.z);
  /** Up and down, reading from his card, until somebody stops. */
  let pacing = true;
  let leg = 0;
  let lit = false;
  const read = (): void => { gerald.person.play('m_documents_check', { loop: true, upperBody: true, fade: 0.5 }); };

  return {
    id: 'layby', title: 'The lay-by', notice: 'In the lay-by a man walks up and down beside his car, talking to himself from a card.',
    beats: ['evening', 'late'], at, radius: 12, actors: [gerald],
    endings: {
      honest: { title: 'You told Gerald what to cut', text: 'In the lay-by you listened to Gerald\'s speech for his daughter\'s wedding, and told him honestly what to cut.' },
      kind: { title: 'You told Gerald not to change a word', text: 'In the lay-by you listened to Gerald\'s speech for his daughter\'s wedding, and told him it was right as it was.' },
      slower: { title: 'You told Gerald to look at her', text: 'In the lay-by you listened to Gerald\'s speech for his daughter\'s wedding, and told him to say it slowly, looking at her.' },
      listened: { title: 'You listened to Gerald\'s speech', text: 'In the lay-by you listened to Gerald practise a speech for his daughter\'s wedding, and said nothing.' },
      no: { title: 'You couldn\'t stop for Gerald', text: 'A man practising a wedding speech in the lay-by asked you to listen. You said you couldn\'t stop.' },
      quiet: { title: 'You let Gerald practise', text: 'You came by the lay-by while a man practised a speech, and let him be.' },
    },
    run: async (s: MomentStage) => {
      await homes.ready(s);
      const p = s.player;
      pacing = true;
      read();
      const stopped = (): boolean => !s.car || Math.abs(s.car.speed) < 0.6;
      const near = (): boolean => s.distance(at) < (s.car ? 16 : 8) && stopped();
      await s.time.until(() => near() || s.distance(at) > 26, 90);
      if (!near()) return null;
      await s.time.until(() => s.quiet, 6);
      pacing = false;
      walk.stop();
      gerald.walker.cancel();
      stillNow(gerald);
      await face(gerald, p.person.position);
      gaze.set(gerald, p);
      await s.say(gerald, 'Gerald', 'Oh. Sorry. You caught me talking to a hedge.');
      await s.say(gerald, 'Gerald', 'My daughter gets married tomorrow, and I\'m to say something.');
      await s.say(gerald, 'Gerald', 'Would you listen to it once? And be honest with me.');
      const away = s.car ? 22 : 11;
      const said = await s.offer([
        { id: 'yes', label: '"Go on. I\'m listening."' },
        { id: 'no', label: '"I can\'t stop, sorry. Good luck tomorrow."' },
      ], silence(s, at, 16, away));
      if (said === 'no') {
        await s.say(gerald, 'Gerald', 'No, of course. Thank you anyway. Mind the bend.');
        gaze.clear();
        pacing = true;
        return 'no';
      }
      if (said !== 'yes') {
        await s.say(gerald, 'Gerald', 'No, you\'re right. It\'s late for speeches.').catch(() => {});
        gaze.clear();
        pacing = true;
        return 'quiet';
      }
      // The speech, card in hand; walking off part way is an answer too.
      read();
      let heard = 0;
      for (const line of SPEECH) {
        if (s.distance(at) > away) break;
        await s.say(gerald, 'Gerald', line);
        heard++;
        await s.time.wait(0.8);
      }
      gerald.person.stopActs(0.5);
      if (heard < SPEECH.length) { gaze.clear(); pacing = true; return heard >= 3 ? 'listened' : 'quiet'; }
      await s.say(gerald, 'Gerald', 'Well? Be honest.');
      const verdict = await s.offer([
        { id: 'honest', label: '"Cut the first line. Start at the gate."' },
        { id: 'kind', label: '"Don\'t change a word."' },
        { id: 'slower', label: '"Say it slowly. Look at her."' },
      ], silence(s, at, 14, away));
      if (verdict === 'honest') await s.say(gerald, 'Gerald', 'Start at the gate. Yes. That\'s better, isn\'t it.');
      else if (verdict === 'kind') await s.say(gerald, 'Gerald', 'Not a word? I\'ll hold you to that.');
      else if (verdict === 'slower') await s.say(gerald, 'Gerald', 'Slowly. Looking at her. I can do that. I think.');
      else await s.say(gerald, 'Gerald', 'That kind of quiet, eh? I\'ll take it as a good one.').catch(() => {});
      gerald.person.nod();
      await s.say(gerald, 'Gerald', 'Thank you. Go on, I\'ve kept you long enough.').catch(() => {});
      gaze.clear();
      pacing = true;
      return verdict ?? 'listened';
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      walk.update();
      if (!lit && road.hour !== 'golden') { lit = true; car.lights(true); } else if (lit && road.hour === 'golden') { lit = false; car.lights(false); }
      car.update(dt, camera);
      // Up and down beside the car, turning at each end.
      if (pacing && !walk.going && !gerald.walker.busy && gerald.person.object.visible && flat(gerald.person.position, camera) < 90) {
        leg = 1 - leg;
        walk.go(TURNS[leg], 0.8);
      }
      hideFar([gerald], camera);
    },
    reset: () => {
      walk.stop();
      gaze.clear();
      pacing = true;
      homes.later(gerald);
    },
  };
};
