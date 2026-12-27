import { Vector3 } from 'three';
import { road } from '../drive/road-state';
import { keepOutOfCrowd } from '../places/town-life';
import { groundAt, nearestOnRoad, ROADS, SPOTS } from '../places/town-plan';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { silence, someone } from './common';
import { seatPose } from './do-sit';
import { Errand, flat, Gaze, giveWay, hideFar, Homes, rock, StoryCar, stillNow, yawTo } from './props-kit';

const CAR = SPOTS.breakdown;
const COAST = ROADS.find((r) => r.id === 'coast')!;
/** Away from the road, a step behind the car: where the rock is, and where Sam faces from it. */
const AWAY = ((): { x: number; z: number; ox: number; oz: number } => {
  const n = nearestOnRoad(COAST, CAR.x, CAR.z);
  const d = Math.hypot(CAR.x - n.x, CAR.z - n.z) || 1;
  return { x: (CAR.x - n.x) / d, z: (CAR.z - n.z) / d, ox: n.x, oz: n.z };
})();
const ROCK = { x: CAR.x + AWAY.x * 2.1 - Math.sin(CAR.yaw) * 1.2, z: CAR.z + AWAY.z * 2.1 - Math.cos(CAR.yaw) * 1.2 };
const SEAT = { x: ROCK.x, y: groundAt(ROCK.x, ROCK.z) + 0.44, z: ROCK.z, yaw: yawTo(ROCK, { x: AWAY.ox, z: AWAY.oz }), kind: 'bench' as const };
/** Where Sam stands up to wave, and the way the brother's van comes from. */
const UP = { x: ROCK.x + Math.sin(SEAT.yaw) * 0.6, z: ROCK.z + Math.cos(SEAT.yaw) * 0.6, yaw: SEAT.yaw };
const BEND = { x: 104, z: 49.5 };

/** Lines while waiting together, one every so often. */
const WAITING = [
  'You don\'t have to stay. But thanks.',
  'It\'s my dad\'s car. He\'d know what was wrong just by the sound.',
  'I used to drive him out here to look at the sea. Now it\'s me and the car.',
];

/**
 * A car stopped on the coast road with its hazard lights going, and Sam sitting on a rock
 * beside it. Sam says they are fine. Wait a while, offer a lift, ring somebody for them,
 * or take them at their word. Driving past is fine too.
 */
export const breakdown: MomentBuilder = async (c) => {
  keepOutOfCrowd('owner');
  const sam = await someone(c, 'owner', UP);
  const car = new StoryCar(c.place.scene, c.place.world, 'broken-down car', CAR, 0x4f6b5a, 'hatch');
  car.hazards = true;
  const stone = rock();
  stone.position.set(ROCK.x, groundAt(ROCK.x, ROCK.z), ROCK.z);
  stone.rotation.y = SEAT.yaw;
  c.place.scene.add(stone);
  c.place.world.box('roadside rock', ROCK.x, ROCK.z, 1.0, 0.8, { yaw: SEAT.yaw, y1: stone.position.y + 0.45 });
  const mine = c.place.vehicles?.find((v) => v.kind !== 'bike') ?? null;
  const me = c.place.actors[0];
  const camera = c.stage.camera.position;
  const gaze = new Gaze();
  const off = new Errand(sam);
  giveWay([sam], me);
  const sitting = seatPose(SEAT, 'm_sit_chair_idle_neutral_01', 0.01);
  const settle = (): void => { sam.home(); sam.person.seat = sitting; sam.person.object.visible = true; };
  const homes = new Homes(c.stage.camera);
  homes.add(sam, UP, settle);
  settle();
  const at = new Vector3(CAR.x, 0, CAR.z);
  /** Gone up the road to meet the van: out of the evening until reset. */
  let gone = false;
  let along = false;
  let lit = false;

  const unseat = (): void => {
    if (mine && mine.passengers.includes(sam)) { if (mine.drop) mine.drop(sam); else mine.passengers.splice(mine.passengers.indexOf(sam), 1); }
  };
  const standUp = async (s: MomentStage): Promise<void> => {
    if (!sam.person.seat) return;
    sam.person.place(UP.x, UP.z, UP.yaw);
    sam.person.seat = null;
    await s.time.wait(0.9);
  };

  /** Waiting together until the van comes; true if it came while the player was there. */
  const wait = async (s: MomentStage): Promise<boolean> => {
    let told = 0;
    for (let t = 0; t < 40; t += 0.5) {
      await s.time.wait(0.5);
      if (s.distance(at) > 14) return false;
      if (t > 4 + told * 9 && told < WAITING.length) await s.say(sam, 'Sam', WAITING[told++]);
    }
    await s.say(sam, 'Sam', 'That\'s Kit\'s van. I\'d know those lights anywhere.');
    await standUp(s);
    sam.person.wave();
    await s.say(sam, 'Sam', 'Thank you. You made the wait short.');
    return true;
  };

  /** Off up the road to the bend, where the van has pulled in. */
  const leave = (): void => { gaze.clear(); stillNow(sam); sam.person.seat = null; along = false; car.hazards = false; gone = true; off.go(BEND, 1.25); };

  return {
    id: 'breakdown', title: 'By the side of the road', notice: 'A car stands at the edge of the coast road with its hazard lights blinking. Someone sits on a rock beside it.',
    beats: ['evening'], at, radius: 12, actors: [sam],
    get leave() { return along ? Infinity : 32; },
    endings: {
      passed: { title: 'You drove past a stopped car', text: 'You passed a car with its hazard lights on by the coast road, and someone sitting beside it.' },
      stopped: { title: 'You stopped by Sam\'s car', text: 'You stopped by a broken-down car on the coast road. Sam said they were fine.' },
      word: { title: 'You took Sam at their word', text: 'Sam\'s car had stopped on the coast road. They said they were fine, and you believed them.' },
      called: { title: 'You rang Kit for Sam', text: 'Sam\'s phone was dead, so you rang their brother to come out to the coast road.' },
      waited: { title: 'You waited with Sam', text: 'You waited with Sam by their dad\'s old car until their brother\'s van came along the road.' },
      lift: { title: 'You drove Sam back to town', text: 'Sam\'s car had stopped on the coast road. You drove them back to town.' },
    },
    run: async (s) => {
      await homes.ready(s);
      if (gone) return null;
      const p = s.player;
      // Going by without stopping is the end of it.
      const stopped = (): boolean => !s.car || Math.abs(s.car.speed) < 0.6;
      const near = (): boolean => s.distance(at) < (s.car ? 20 : 8) && stopped();
      await s.time.until(() => near() || s.distance(at) > 26, 60);
      if (!near()) return s.car ? 'passed' : null;
      await s.time.until(() => s.quiet, 6);
      gaze.set(sam, p);
      await s.say(sam, 'Sam', 'I\'m fine. Honestly. It just stopped.');
      await s.say(sam, 'Sam', 'Someone\'s coming. Probably. My phone died before I could check.');
      const lift = !!mine && (s.car === mine || flat(mine.position, at) < 40);
      let said = await s.offer([
        lift ? { id: 'lift', label: '"I can drive you back to town."' } : { id: 'wait', label: '"I\'ll wait with you a bit."' },
        { id: 'call', label: '"Is there someone I can ring?"' },
        { id: 'word', label: '"All right. Take care."' },
      ], silence(s, at, 18, s.car ? 22 : 10));
      if (said === null) {
        await s.say(sam, 'Sam', 'Really. I\'m fine.').catch(() => {});
        gaze.clear();
        return 'stopped';
      }
      if (said === 'word') {
        await s.say(sam, 'Sam', 'I will. Thanks for stopping. Most don\'t.');
        gaze.clear();
        return 'word';
      }
      let ending = 'stopped';
      if (said === 'call') {
        await s.say(sam, 'Sam', 'Would you? My brother, Kit. I know the number by heart.');
        await s.think('You ring it. Kit picks up on the first ring.');
        await s.say(sam, 'Sam', 'He\'s coming. Twenty minutes, he says, so forty. Thank you.');
        ending = 'called';
        said = await s.offer([{ id: 'wait', label: '"I\'ll wait with you."' }, { id: 'word', label: '"Good. Take care."' }], silence(s, at, 15, s.car ? 22 : 10));
        if (said !== 'wait') { gaze.clear(); return 'called'; }
      }
      if (said === 'wait') {
        await s.say(sam, 'Sam', ending === 'called' ? 'All right. Thank you.' : 'If you like. Kit\'s probably coming. I think.');
        const came = await wait(s);
        if (!came) { gaze.clear(); return ending === 'called' ? 'called' : 'stopped'; }
        leave();
        return 'waited';
      }
      // A lift: Sam locks the car and gets in beside the driver.
      await s.say(sam, 'Sam', 'Really? Thank you. Anywhere in town is fine.');
      await standUp(s);
      gaze.clear();
      if (!mine) return 'word';
      along = true;
      car.hazards = false;
      s.sound('touch', at);
      const door = mine.door('passenger');
      off.go(door, 1.3);
      await s.time.until(() => flat(sam.person.position, door) < 0.5 && !sam.walker.busy, 60);
      off.stop();
      if (flat(sam.person.position, mine.door('passenger')) > 1.5) { along = false; car.hazards = true; homes.later(sam); return 'word'; }
      await mine.enter(sam, 'passenger');
      s.mark(() => mine.position);
      await s.time.until(() => s.car === mine, 40);
      s.mark(null);
      if (s.car !== mine) {
        await s.say(sam, 'Sam', 'Changed your mind? That\'s all right. Kit will come.');
        await mine.exit(sam);
        along = false;
        car.hazards = true;
        homes.later(sam);
        return 'word';
      }
      // Back toward town; anywhere well away from the car will do.
      await s.time.until(() => !s.car || (flat(mine.position, at) > 70 && Math.abs(mine.speed) < 0.5), 600);
      await s.time.until(() => Math.abs(mine.speed) < 0.3, 30);
      await s.say(sam, 'Sam', 'Here\'s perfect. Thank you. I\'ll ring Kit from the pub.');
      if (!(await mine.exit(sam))) { await s.time.wait(2); await mine.exit(sam); }
      along = false;
      gone = true;
      off.go({ x: 60, z: 44 }, 1.3);
      return 'lift';
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      off.update();
      if (!lit && road.hour !== 'golden') { lit = true; car.lights(true); } else if (lit && road.hour === 'golden') { lit = false; car.lights(false); }
      car.update(dt, camera);
      stone.visible = flat(stone.position, camera) < 120;
      if (mine && mine.passengers.includes(sam)) return;
      // Gone up to the bend, out of the evening once nobody sees.
      if (gone && !off.going && !homes.seen(sam)) { sam.person.object.visible = false; return; }
      hideFar([sam], camera);
    },
    reset: () => {
      const inside = !!mine && mine.passengers.includes(sam);
      unseat();
      along = false;
      off.stop();
      gaze.clear();
      car.hazards = true;
      // Seen by nobody: back on the rock. In view: walks back first.
      if (inside || gone || !homes.seen(sam)) { gone = false; homes.now(sam); return; }
      gone = false;
      if (!sam.person.seat) homes.later(sam);
    },
  };
};
