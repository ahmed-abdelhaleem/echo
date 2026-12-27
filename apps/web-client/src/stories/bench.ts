import { Vector3 } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import { DECK } from '../places/town-plan';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { silence, someone } from './common';
import { seatPose } from './do-sit';
import { bench as benchMesh, cup, Gaze, hideFar, prop, recall, DRINK } from './props-kit';

/** A bench at the very end of the pier, facing the sea and the far shore. */
const AT = new Vector3(-20, 0, 94.55);
const SEAT_Y = DECK + 0.45;
const HERS = { id: 'pier-a', x: AT.x - 0.42, y: SEAT_Y, z: AT.z, yaw: 0, kind: 'bench' as const };
const FREE = { id: 'pier-b', x: AT.x + 0.42, y: SEAT_Y, z: AT.z, yaw: 0, kind: 'bench' as const };

/**
 * Somebody alone at the end of the pier with two cups. Sit beside her, stand at the rail
 * near by, or leave her the quiet. Nothing happens; a few lines, the lights over the water.
 */
export const bench: MomentBuilder = async (c) => {
  keepOutOfCrowd('town_b');
  const dilys = await someone(c, 'town_b', { x: HERS.x, z: HERS.z + 0.5, yaw: 0 });
  const seat = benchMesh();
  seat.position.set(AT.x, DECK, AT.z);
  // Part of the pier at every hour, with or without her.
  seat.userData.stays = true;
  c.place.scene.add(seat);
  c.place.world.box('pier bench', AT.x, AT.z - 0.02, 1.6, 0.46, { y1: DECK + 0.9 }).stays = true;
  const mine = prop(c.place.scene, cup('tea-hers'), AT.x - 0.72, SEAT_Y, AT.z + 0.02, 0.3);
  // The other cup stands between them, on her right and on the right hand of whoever sits down.
  const other = prop(c.place.scene, cup('tea'), AT.x - 0.02, SEAT_Y, AT.z + 0.03, 0);
  const sitting = seatPose(HERS, 'f_sit_chair_idle_neutral_01', 0.01);
  const gaze = new Gaze();
  const camera = c.stage.camera.position;
  const me = c.place.actors[0];
  const far = new Vector3(-20, 2, 400);
  let last: MomentStage | null = null;

  const settle = (): void => {
    dilys.home();
    dilys.person.seat = sitting;
    gaze.set(dilys, far);
  };
  settle();

  return {
    id: 'bench', title: 'Two cups on the pier', notice: 'At the very end of the pier a woman sits alone on a bench, two paper cups beside her.',
    beats: ['evening', 'late'], at: new Vector3(AT.x, 0, AT.z), radius: 12, actors: [dilys],
    // Sitting beside her lasts as long as the player likes; otherwise walking back up the pier ends it.
    get leave() { return me.person.seat ? Infinity : 45; },
    endings: {
      sat: { title: 'You sat with Dilys on the pier', text: 'You sat on the bench beside Dilys and looked at the lights across the water.' },
      tea: { title: 'You drank the other tea', text: 'You sat beside Dilys at the end of the pier and drank the tea she had bought for someone else.' },
      rail: { title: 'You stood at the rail near Dilys', text: 'You stood at the end of the pier for a while, a few steps from Dilys and her two cups.' },
      quiet: { title: 'You left Dilys her quiet', text: 'You saw Dilys alone on the pier with two cups and went back the way you came.' },
    },
    run: async (s) => {
      last = s;
      const p = s.player;
      let answer: string | null = null;
      let near = 0;
      let seen = false;
      let sitting = false;
      const take = s.prompt({
        id: 'sit', prompt: 'Sit beside her', at: new Vector3(FREE.x, 0.5, FREE.z + 0.6), reach: 1.5,
        run: async () => {
          if (answer === 'sat' || answer === 'tea') return;
          answer = 'sat';
          take();
          sitting = true;
          await s.borrow(async (loan) => {
            const pose = seatPose(FREE, 'f_sit_chair_idle_relaxed_01');
            if (!(await loan.walkTo({ x: FREE.x, z: FREE.z + 0.5, yaw: 0 }, new Vector3(FREE.x, FREE.y, FREE.z)))) { answer = null; return; }
            try {
              p.person.seat = pose;
              s.sound('cloth', pose.hip);
              await s.time.wait(1.6);
              loan.view({ position: new Vector3(AT.x + 1.6, 1.5, AT.z - 2.6), target: new Vector3(AT.x - 4, 1.2, AT.z + 30), fov: 46 }, 2.4);
              gaze.set(dilys, p);
              await s.say(dilys, 'Dilys', 'You\'re welcome to it. The bench, I mean. And the tea, if you like it sweet.');
              gaze.set(dilys, far);
              const quiet = silence(s, AT, 18, 4);
              const said = await s.offer([
                { id: 'who', label: '"Who\'s the other one for?"' },
                { id: 'lights', label: '"What are the lights over there?"' },
                { id: 'tea', label: 'Take the other cup' },
              ], () => loan.left() || quiet());
              if (said === 'who') await s.say(dilys, 'Dilys', 'Habit. Thirty-one years of buying two. Go on, before it\'s cold.');
              else if (said === 'lights') await s.say(dilys, 'Dilys', 'That\'s Carrow. The ferry went twice a day once. I\'ve never been.');
              else if (said === null && !loan.left()) await s.say(dilys, 'Dilys', 'This is nice. Nobody saying anything.');
              if ((said === 'tea' || said === 'who') && !loan.left()) {
                // The cup on her side of the bench, taken from where it stands.
                await p.hands.pickUp(other, { right: 0.08, up: -0.32, forward: 0.3, pitch: 0, yaw: -0.4 });
                if (p.hands.item === other) {
                  s.carry(other);
                  answer = 'tea';
                  await s.time.wait(2.5);
                  await p.hands.moveTo(DRINK, { seconds: 0.7 });
                  await s.time.wait(1.4);
                  await p.hands.moveTo({ right: 0.08, up: -0.32, forward: 0.3, pitch: 0, yaw: -0.4 }, { seconds: 0.6 });
                  if (said === 'tea') await s.say(dilys, 'Dilys', 'Sweet, isn\'t it? He took four sugars. Terrible man.');
                }
              }
              // Then just sitting, for as long as she likes.
              await s.time.until(() => loan.left(), 600);
            } finally {
              if (p.hands.item === other) {
                await p.hands.putDown(other.home.clone()).catch(() => {});
                s.carry(null);
              }
              loan.view(null);
              // Only if still on this bench: a reset may already have stood her up elsewhere.
              if (p.person.seat === pose) { p.person.place(FREE.x, FREE.z + 0.55, 0); p.person.seat = null; }
            }
          }).finally(() => { sitting = false; });
          if (answer === null) sitting = false;
        },
      });
      // Standing a while close by, or turning back: both are answers.
      let after = 0;
      let up = 0;
      for (let t = 0; t < 900; t += 0.25) {
        await s.time.wait(0.25);
        if (answer === 'sat' || answer === 'tea') {
          // Not while still walking over to sit down; up again, a few steps or a few seconds end it.
          up = !sitting && p.person.seat === null ? up + 0.25 : 0;
          if (up > 0 && (s.distance(AT) > 2 || up > 5)) break;
          continue;
        }
        const d = s.distance(AT);
        if (d < 8) seen = true;
        near = d < 4 ? near + 0.25 : Math.max(0, near - 0.5);
        if (near > 12 && !answer && s.quiet) {
          answer = 'rail';
          await s.say(dilys, 'Dilys', 'Those lights are Carrow. Forty years I\'ve been looking at them.');
        }
        // After her few words there is nothing more to wait for: it ends with a little quiet.
        if (answer === 'rail') { after += 0.25; if (d > 10 || after > 12) break; }
        if (seen && !answer && d > 22) { answer = 'quiet'; break; }
        if (!seen && d > 40) break;
      }
      take();
      gaze.set(dilys, far);
      return answer;
    },
    update: () => { gaze.update(); hideFar([dilys], camera, 60); },
    reset: () => {
      gaze.clear();
      if (last && me.hands.item === other) last.carry(null);
      recall(other, [me.hands]);
      recall(mine, []);
      if (me.person.seat && Math.abs(me.person.seat.hip.x - FREE.x) < 0.3 && Math.abs(me.person.seat.hip.z - FREE.z) < 0.5) {
        // Stood up where the game has just put her, at once.
        me.person.seat = null;
        me.person.update(5);
      }
      settle();
      dilys.person.object.visible = true;
    },
  };
};
