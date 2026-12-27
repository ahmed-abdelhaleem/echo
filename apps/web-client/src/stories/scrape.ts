import { Matrix4, Vector3 } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import { groundAt, PARKED } from '../places/town-plan';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { silence, someone } from './common';
import { flat, Gaze, giveWay, hideFar, note, walk, yawTo } from './props-kit';

/** Front doors of the houses the parked cars stand outside, where there is one. */
const DOORS: Record<string, { x: number; z: number } | undefined> = {
  p1: { x: -40, z: -2.6 }, p2: { x: 20, z: -2.6 }, p3: { x: 33, z: -2.6 }, p6: { x: -88, z: -36.6 }, p8: { x: 45, z: -47.7 }, p9: { x: -8, z: -36.6 },
};
const NOWHERE = new Vector3(0, -50, -5000);

/**
 * Only when the player scrapes a parked car. A note under the wiper, a ring at the door,
 * or driving on. Nobody accuses anyone.
 */
export const scrape: MomentBuilder = async (c) => {
  keepOutOfCrowd('town_a');
  const pell = await someone(c, 'town_a', { x: NOWHERE.x, z: NOWHERE.z, yaw: 0 });
  const paper = note();
  paper.visible = false;
  c.place.scene.add(paper);
  const gaze = new Gaze();
  const camera = c.stage.camera.position;
  const me = c.place.actors[0];
  giveWay([pell], me);
  const vehicles = c.place.vehicles ?? [];
  let hit: (typeof PARKED)[number] | null = null;
  const at = new Vector3();
  const m = new Matrix4();
  /** Noor is playing the writing clip, so a reset must stop it. */
  let acting = false;

  return {
    id: 'scrape', title: 'A scraped car', notice: 'A parked car with a fresh scrape along its side.',
    beats: ['afternoon', 'evening', 'late'], at: () => (hit ? at : NOWHERE), radius: 12, leave: Infinity, actors: [pell],
    endings: {
      note: { title: 'You left a note', text: 'You scraped a parked car, got out, and left a note with your number under its wiper.' },
      rang: { title: 'You rang the doorbell', text: 'You scraped a parked car and rang the bell of the house it stood outside.' },
      drove: { title: 'You drove on after a scrape', text: 'You scraped a parked car and drove on.' },
    },
    run: async (s: MomentStage) => {
      const car = hit!;
      const door = DOORS[car.id];
      const p = s.player;
      let answer: string | null = null;
      let shut = false;
      await s.think('That was the side of somebody\'s car.');
      // Windscreen of the parked car: the bonnet points along its yaw.
      const fx = Math.sin(car.yaw);
      const fz = Math.cos(car.yaw);
      const glass = new Vector3(car.x + fx * 0.9, groundAt(car.x, car.z) + 1.0, car.z + fz * 0.9);
      const stand = { x: car.x + fx * 0.9 + fz * 1.25, z: car.z + fz * 0.9 - fx * 1.25, yaw: 0 };
      stand.yaw = yawTo(stand, glass);
      const writing = s.prompt({
        id: 'note', prompt: 'Leave a note under the wiper', at: glass, reach: 1.8,
        run: async () => {
          if (answer) return;
          await s.borrow(async (loan) => {
            if (!(await loan.walkTo(stand, glass)) || loan.left()) return;
            // A page from a notebook, against the window to write on.
            p.person.play('f_documents_check', { upperBody: true, fade: 0.4 });
            acting = true;
            s.sound('paper', glass);
            await s.time.wait(3.2);
            p.person.stopActs(0.3);
            acting = false;
            await s.time.wait(0.3);
            const wiper = m.makeRotationY(car.yaw).setPosition(glass.x, glass.y - 0.08, glass.z);
            await p.hands.reach('R', () => wiper, new Vector3(-fx, 0.3, -fz), 'plate');
            paper.position.set(glass.x, glass.y - 0.06, glass.z);
            paper.rotation.set(-0.5, car.yaw, 0);
            paper.visible = true;
            s.sound('paper', glass);
            await p.hands.letGo('R', new Vector3(-fx, 0.3, -fz));
            answer = 'note';
          });
        },
      });
      let ring: (() => void) | null = null;
      if (door) {
        ring = s.prompt({
          id: 'ring', prompt: 'Ring the doorbell', at: new Vector3(door.x, 1.2, door.z), reach: 1.6,
          run: async () => {
            if (answer) return;
            answer = 'rang';
            s.sound('bell-shop', new Vector3(door.x, 1.5, door.z));
            await s.time.wait(4);
            // He opens the door and comes out on to the step.
            const out = { x: door.x, z: door.z + Math.sign(car.z - door.z) * 0.6 };
            pell.person.place(door.x, door.z, yawTo(door, car));
            s.sound('door', new Vector3(door.x, 1.2, door.z));
            await walk(pell, { ...out, yaw: yawTo(out, p.person.position) }, 1);
            gaze.set(pell, p);
            await s.say(pell, 'Mr Pell', 'Yes? Oh. Is that the car? Let\'s have a look.');
            await walk(pell, { x: car.x + fz * 1.3, z: car.z - fx * 1.3, yaw: yawTo({ x: car.x + fz * 1.3, z: car.z - fx * 1.3 }, car) }, 1);
            pell.person.point(new Vector3(car.x, 0.7, car.z));
            await s.say(pell, 'Mr Pell', 'Ah, that\'s nothing. It\'s had worse off the bin lorry.');
            const said = await s.offer([
              { id: 'pay', label: '"I can pay for it. Here\'s my number."' },
              { id: 'sorry', label: '"I\'m sorry. It was me."' },
            ], silence(s, at, 14, 10));
            if (said === 'pay') await s.say(pell, 'Mr Pell', 'Keep your money. I\'ll keep the number, in case it falls off.');
            else if (said === 'sorry') await s.say(pell, 'Mr Pell', 'I know. Nobody rings a bell to tell me it was someone else.');
            else await s.say(pell, 'Mr Pell', 'Well. Goodnight, then. Mind the bollards.');
            gaze.clear();
            await walk(pell, { ...door, yaw: yawTo(car, door) }, 1);
            s.sound('door-shut', new Vector3(door.x, 1.2, door.z));
            pell.person.place(NOWHERE.x, NOWHERE.z, 0);
            shut = true;
          },
        });
      }
      // Whatever happens, or driving on.
      await s.time.until(() => answer === 'note' || (answer === 'rang' && shut) || (!!s.car && s.distance(at) > 50) || (!s.car && s.distance(at) > 80), 900);
      writing();
      ring?.();
      return answer ?? (s.car ? 'drove' : null);
    },
    // The car tells of a scrape; tools and tests can tell it the same way, standing by a parked car.
    onRoad: (e) => {
      if (e !== 'scrape-parked' || hit) return;
      // The parked car nearest to where it happened: by whatever the player drives, else where they stand.
      const from = vehicles.find((v) => v.driver === me)?.position ?? me.person.position;
      let best = 8;
      for (const q of PARKED) {
        if (q.id === 'noor') continue;
        const d = flat(q, from);
        if (d < best) { best = d; hit = q; }
      }
      if (hit) at.set(hit.x, 0, hit.z);
    },
    update: () => { gaze.update(); hideFar([pell], camera); },
    reset: () => {
      hit = null;
      gaze.clear();
      paper.visible = false;
      if (me.person.arms.R.weight > 0 && !me.hands.item) me.hands.reset();
      if (acting) me.person.stopActs(0);
      acting = false;
      pell.home();
      pell.person.place(NOWHERE.x, NOWHERE.z, 0);
    },
  };
};
