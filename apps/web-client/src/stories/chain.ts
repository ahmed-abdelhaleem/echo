import { Matrix4, Vector3 } from 'three';
import { road } from '../drive/road-state';
import { keepOutOfCrowd } from '../places/town-life';
import { groundAt, SPOTS } from '../places/town-plan';
import { grip } from '../play/item';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { silence, someone } from './common';
import { bicycle, Errand, flat, Gaze, giveWay, hideFar, Homes, stillNow, yawTo } from './props-kit';

/** In the evening on Quay Road by the fuel station; past midnight on the coast road east. */
const PLACES = {
  evening: { bike: { x: -108, z: 52.9, yaw: Math.PI / 2 }, home: SPOTS.orchard, away: { x: -150, z: 40 } },
  late: { bike: { x: 152, z: 61.4, yaw: 1.65 }, home: SPOTS.lighthouseCarPark, away: { x: 188, z: 30 } },
};
const BAR = grip([-0.24, 0.93, 0.5], [0, 0, 1], [0, -1, 0], 'wrap', [0, 1, 0]);
const BAR_R = grip([0.24, 0.93, 0.5], [0, 0, 1], [0, -1, 0], 'wrap', [0, 1, 0]);

/**
 * A cyclist with a broken chain by the road. Hold the bike while he fixes it, give him a
 * lift if the car is near, wish him luck, or drive past.
 */
export const chain: MomentBuilder = async (c) => {
  keepOutOfCrowd('cyclist');
  const where = (): (typeof PLACES)['late'] => (road.hour === 'late' ? PLACES.late : PLACES.evening);
  let spot = where();
  const tom = await someone(c, 'cyclist', { x: spot.bike.x, z: spot.bike.z, yaw: 0 });
  const bike = bicycle(0x7a2f2f);
  c.place.scene.add(bike);
  const car = c.place.vehicles?.[0] ?? null;
  const gaze = new Gaze();
  const off = new Errand(tom);
  const camera = c.stage.camera.position;
  const me = c.place.actors[0];
  giveWay([tom], me);
  const homes = new Homes(c.stage.camera);
  /** Laid out again once nobody is looking; until then he goes on wheeling his bike away. */
  let tidy = false;
  const at = new Vector3();
  const m = new Matrix4();
  const m2 = new Matrix4();
  /** Walking the bike: his hands on the bars, the bike rolling at his side. */
  let pushing = false;
  let fixed = false;

  const lay = (): void => {
    spot = where();
    const b = spot.bike;
    bike.position.set(b.x, groundAt(b.x, b.z), b.z);
    bike.rotation.set(0, b.yaw, 0.12);
    bike.updateMatrixWorld(true);
    at.set(b.x, 0, b.z);
    // Crouched at the chain on the near side, facing the bike.
    const side = { x: b.x - Math.cos(b.yaw) * 0.62, z: b.z + Math.sin(b.yaw) * 0.62 };
    tom.home();
    stillNow(tom);
    tom.person.place(side.x, side.z, yawTo(side, b));
    tidy = false;
  };
  lay();
  const release = (): void => { for (const side of ['L', 'R'] as const) { tom.person.arms[side].weight = 0; tom.person.arms[side].fingerWeight = 0; } };
  const crouch = (): void => { tom.person.play('m_crouch_idle', { loop: true, fade: 0.5 }); };

  return {
    id: 'chain', title: 'A broken chain', notice: 'A cyclist kneels by his bike at the roadside, his hands black with oil.',
    beats: ['evening', 'late'], at: () => at, radius: 12, leave: Infinity, actors: [tom],
    endings: {
      held: { title: 'You held the bike for Tomasz', text: 'You held Tomasz\'s bike steady by the road while he put the chain back on.' },
      lift: { title: 'You gave Tomasz a lift', text: 'You stopped for a cyclist with a broken chain and drove him the rest of the way.' },
      luck: { title: 'You wished Tomasz luck', text: 'You wished a cyclist luck with his chain and went on.' },
      passed: { title: 'You drove past a broken-down bike', text: 'You drove past Tomasz kneeling by his bike at the roadside.' },
    },
    run: async (s: MomentStage) => {
      await s.time.until(() => !tidy, 25);
      if (tidy) lay();
      const p = s.player;
      let answer: string | null = null;
      crouch();
      s.sound('touch', at);
      // Driving past without stopping is noticed only as that.
      if (s.car) {
        await s.time.until(() => !s.car || Math.abs(s.car.speed) < 0.5 || s.distance(at) > 30, 30);
        if (s.car && s.distance(at) > 30) return 'passed';
      }
      await s.time.until(() => s.distance(at) < 8, 60);
      if (s.distance(at) > 8) return s.car ? 'passed' : null;
      await s.time.until(() => s.quiet, 8);
      gaze.set(tom, p);
      await s.say(tom, 'Tomasz', 'Chain\'s come off. Third time this week. It\'s my brother\'s bike.');
      let holding = false;
      const hold = s.prompt({
        id: 'hold', prompt: 'Hold the bike steady', at: () => at.clone().setY(0.9), reach: 1.6,
        run: async () => {
          if (holding || answer) return;
          holding = true;
          answer = 'held';
          await s.borrow(async (loan) => {
            const b = spot.bike;
            const stand = { x: b.x + Math.cos(b.yaw) * 0.55 + Math.sin(b.yaw) * 0.25, z: b.z - Math.sin(b.yaw) * 0.55 + Math.cos(b.yaw) * 0.25, yaw: b.yaw - Math.PI / 2 };
            if (!(await loan.walkTo(stand, at))) { holding = false; answer = null; return; }
            const target = (): Matrix4 => m.multiplyMatrices(bike.matrixWorld, BAR_R.matrix);
            await p.hands.reach('R', target, new Vector3(0, 1, 0), 'wrap');
            // Upright now, steady while he works.
            bike.rotation.z = 0;
            await s.time.until(() => fixed || loan.left(), 40);
            await p.hands.letGo('R', new Vector3(0, 1, 0));
            holding = false;
          });
        },
      });
      const replies = [{ id: 'luck', label: '"Good luck with it."' }];
      if (s.car || (car && flat(car.position, at) < 40)) replies.unshift({ id: 'lift', label: '"Want a lift? Leave the bike, lock it here."' });
      const quiet = silence(s, at, 18, 9);
      const said = await s.offer(replies, () => answer !== null || quiet());
      if (said === 'luck') {
        answer = 'luck';
        await s.say(tom, 'Tomasz', 'Thanks. I\'ll need it. My brother will need it more.');
      }
      // The fixing itself, with or without a hand to hold the bike.
      let t = 0;
      for (; t < (answer === 'held' ? 9 : 16) && said !== 'lift'; t += 1.5) { await s.time.wait(1.5); s.sound('touch', at); }
      if (said !== 'lift') {
        fixed = true;
        tom.person.stopActs(0.5);
        await s.time.wait(1);
        hold();
        if (answer === 'held') await s.say(tom, 'Tomasz', 'Got it! You can let go. Thank you, honestly.');
        else if (s.distance(at) < 10) await s.say(tom, 'Tomasz', 'Ha. Got it.');
        gaze.clear();
        pushing = true;
        off.go(spot.away, 1.2);
        return answer;
      }
      // A lift: he locks the bike to the railing and gets in beside the driver.
      answer = 'lift';
      hold();
      await s.say(tom, 'Tomasz', 'Really? You\'re a saint. Let me lock it up.');
      tom.person.stopActs(0.4);
      await s.time.wait(1.5);
      s.sound('touch', at);
      if (!car) return 'luck';
      const door = car.door('passenger');
      off.go(door, 1.4);
      await s.time.until(() => flat(tom.person.position, door) < 0.5 && !tom.walker.busy, 90);
      off.stop();
      if (flat(tom.person.position, car.door('passenger')) > 1.5) { off.go(spot.away, 1.3); return 'luck'; }
      gaze.clear();
      await car.enter(tom, 'passenger');
      await s.time.until(() => s.car === car, 90);
      await s.say(tom, 'Tomasz', road.hour === 'late' ? 'Just up past the lighthouse, the cottages. I start at six.' : 'Up the orchard road, if that\'s all right. My mother\'s.');
      await s.time.until(() => !s.car || (flat(car.position, spot.home) < 25 && Math.abs(car.speed) < 0.5), 600);
      await s.time.until(() => Math.abs(car.speed) < 0.3, 30);
      await s.say(tom, 'Tomasz', 'This is me. Thank you. I owe you a drink, or a chain.');
      await car.exit(tom);
      off.go({ x: tom.person.position.x + 30, z: tom.person.position.z - 40 }, 1.3);
      return 'lift';
    },
    update: () => {
      if (tidy && !homes.seen(tom) && !homes.sees(bike.position)) { off.stop(); pushing = false; release(); lay(); }
      gaze.update();
      off.update();
      if (pushing) {
        // The bike rolls along at his right, his hands on its bars.
        const tp = tom.person.position;
        const y = tom.person.yaw;
        bike.position.set(tp.x - Math.cos(y) * 0.45, groundAt(tp.x, tp.z), tp.z + Math.sin(y) * 0.45);
        bike.rotation.set(0, y, 0);
        bike.updateMatrixWorld(true);
        for (const [side, g] of [['L', BAR], ['R', BAR_R]] as const) {
          const arm = tom.person.arms[side];
          arm.palm.copy(m2.multiplyMatrices(bike.matrixWorld, g.matrix));
          arm.weight = 1;
          arm.fingerWeight = 1;
        }
        if (!off.going) { pushing = false; release(); }
      }
      if (car && car.passengers.includes(tom)) return;
      hideFar([tom], camera);
      bike.visible = tom.person.object.visible || flat(bike.position, camera) < 70;
    },
    reset: () => {
      fixed = false;
      gaze.clear();
      const inside = !!car && car.passengers.includes(tom);
      if (inside) { if (car!.drop) car!.drop(tom); else car!.passengers.splice(car!.passengers.indexOf(tom), 1); }
      tom.person.seat = null;
      if (me.person.arms.R.weight > 0 && !me.hands.item) me.hands.reset();
      tom.person.object.visible = true;
      // The other part of the evening has him somewhere else; where he is now, he is put back unseen.
      const moved = spot !== where();
      if (inside || moved || !homes.seen(tom)) { off.stop(); pushing = false; release(); lay(); return; }
      tidy = true;
      // Still in view: he finishes the chain and wheels the bike off, rather than vanishing.
      if (!pushing) { stillNow(tom); pushing = true; off.go(spot.away, 1.2); }
    },
  };
};
