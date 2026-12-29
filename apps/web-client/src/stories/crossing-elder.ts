import { Matrix4, Vector3 } from 'three';
import { road } from '../drive/road-state';
import { keepOutOfCrowd } from '../places/town-life';
import { groundAt } from '../places/town-plan';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { someone } from './common';
import { bag, Errand, flat, Gaze, giveWay, hideFar, Homes, pickUpWith, Post, prop, recall, walk, yawTo } from './props-kit';

/** Elsie waits at the park side of the West Street crossing; she lives just across, in the terrace. */
const KERB = { x: -55.4, z: 26.4, yaw: -Math.PI / 2 };
const FAR = { x: -64.4, z: 26.3 };
const GATE = { x: -66.6, z: 26.2, yaw: -Math.PI / 2 };
const BAG_A = { x: -55.2, z: 26.85 };
const BAG_B = { x: -55.0, z: 25.75 };
/** Where the player sets a bag down for her. */
const BY_GATE = { x: -66.3, z: 27.1 };
const PACE = 0.75;

/**
 * An older woman with two heavy bags at the crossing by the park. One can be carried over,
 * the traffic stopped by standing on the crossing, or the car stopped for her.
 */
export const crossingElder: MomentBuilder = async (c) => {
  keepOutOfCrowd('elder');
  const elsie = await someone(c, 'elder', KERB);
  const a = prop(c.place.scene, bag('bag-elsie', 0xc9b48a), BAG_A.x, groundAt(BAG_A.x, BAG_A.z), BAG_A.z, 0.3);
  const b = prop(c.place.scene, bag('bag-heavy', 0xb89a6a), BAG_B.x, groundAt(BAG_B.x, BAG_B.z), BAG_B.z, -0.2);
  const post = new Post(c.place.world, 'elsie');
  // The second bag as it hangs from her left hand: the same mesh, carried by the hand bone.
  const hung = b.object.clone();
  hung.visible = false;
  hung.position.set(0.02, -0.36, 0.02);
  hung.scale.setScalar(1 / Math.max(elsie.person.object.scale.x, 1e-3));
  elsie.person.bone('Bip01_L_Hand').add(hung);
  const gaze = new Gaze();
  const home = new Errand(elsie);
  const camera = c.stage.camera.position;
  const me = c.place.actors[0];
  giveWay([elsie], me);
  const homes = new Homes(c.stage.camera);
  homes.add(elsie, KERB, () => {
    elsie.home();
    elsie.person.object.visible = true;
    // Her own bags back at her feet with her.
    recall(a, [elsie.hands]);
    a.object.visible = true;
    if (me.hands.item !== b) { recall(b, [elsie.hands]); b.object.visible = true; }
    hung.visible = false;
  });
  let last: MomentStage | null = null;
  /** Crossing by hand, so the traffic sees her as someone on the road. */
  let crossing: { to: { x: number; z: number }; done: boolean } | null = null;
  const v = new Vector3();

  const cross = async (s: MomentStage): Promise<void> => {
    if (!elsie.hands.item) {
      // Round to it first: it stands at her side, and nobody lifts a bag from behind her own back.
      const at = a.position(new Vector3());
      at.y += 0.39;
      const yaw = yawTo(elsie.person.position, at);
      await walk(elsie, elsie.walker.workSpot({ x: at.x - Math.sin(yaw) * 0.42, z: at.z - Math.cos(yaw) * 0.42, yaw }, at, 'R'), 0.7);
      await elsie.hands.pickUp(a, a.spec.carry);
    }
    elsie.walker.burden = 0.8;
    crossing = { to: FAR, done: false };
    await s.time.until(() => crossing!.done, 30);
    crossing = null;
    elsie.manual = false;
    post.off();
    await walk(elsie, GATE, 0.8);
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    const p = s.player;
    let answer: string | null = null;
    let t = 0;
    void s.time.run(900, (_k, dt) => { t += dt; }).catch(() => {});
    await s.time.until(() => s.quiet, 8);
    if (s.distance(elsie.person.position) < 12 && !s.car) void s.think('She has put her bags down to get her breath back.').catch(() => {});
    gaze.set(elsie, new Vector3(-60, 1.4, 12));
    let carrying = false;
    const take = s.prompt({
      id: 'carry', prompt: 'Carry a bag across for her', at: () => b.position(v), reach: 1.4,
      run: async () => {
        if (carrying || answer) return;
        if (await s.borrow((loan) => pickUpWith(s, loan, b, elsie.person.position))) carrying = true;
      },
    });
    // Whatever comes first: a bag taken, someone standing in the road, a car waiting.
    const onCrossing = (): boolean => !s.car && Math.abs(p.person.position.x + 60) < 3.4 && Math.abs(p.person.position.z - 26.2) < 2.4;
    const carWaits = (): boolean => {
      const car = s.car;
      if (!car || Math.abs(car.speed) > 0.4) return false;
      return Math.abs(car.position.x + 60) < 4 && Math.abs(car.position.z - 26.2) > 3 && Math.abs(car.position.z - 26.2) < 16;
    };
    const clear = (): boolean => road.traffic.every((x) => flat(x, { x: -60, z: 26.2 }) > 28);
    await s.time.until(() => carrying || onCrossing() || carWaits() || (t > 50 && clear()), 600);
    take();
    if (carrying) {
      answer = 'carried';
      gaze.set(elsie, p);
      await s.say(elsie, 'Elsie', 'Oh! Are you sure? It\'s mostly tins. I do love a tin.');
      await s.say(elsie, 'Elsie', 'I\'m just over there. The green door.');
    } else if (onCrossing()) {
      answer = 'stood';
      gaze.set(elsie, p);
      elsie.person.nod();
      await s.say(elsie, 'Elsie', 'Look at you, holding back the traffic. Thank you, love.');
    } else if (carWaits()) {
      answer = 'drove';
      gaze.set(elsie, s.car!.position.clone().setY(1.2));
      elsie.person.wave();
      await s.say(elsie, 'Elsie', 'Thank you, dear!');
    }
    // Alone, the other bag goes over her left wrist by its handles.
    if (!carrying) {
      elsie.person.play('f_hold_bag_idle_01', { upperBody: true, fade: 0.4 });
      await s.time.wait(0.6);
      b.object.visible = false;
      hung.visible = true;
    }
    await cross(s);
    if (carrying) {
      const put = s.prompt({
        id: 'set', prompt: 'Set the bag down by her gate', at: new Vector3(BY_GATE.x, 0.3, BY_GATE.z), reach: 1.6,
        run: async () => {
          await s.borrow(async (loan) => {
            const at = new Vector3(BY_GATE.x, groundAt(BY_GATE.x, BY_GATE.z), BY_GATE.z);
            if (!(await loan.walkTo({ x: BY_GATE.x + 0.5, z: BY_GATE.z, yaw: -Math.PI / 2 }, at)) || loan.left()) return;
            await p.hands.putDown(new Matrix4().makeRotationY(0.4).setPosition(at));
            s.carry(null);
            carrying = false;
          });
        },
      });
      await s.time.until(() => !carrying || p.hands.item !== b, 300);
      put();
      if (p.hands.item !== b && carrying) { carrying = false; answer = null; }
      if (answer === 'carried') {
        gaze.set(elsie, p);
        await s.say(elsie, 'Elsie', 'Lovely. My grandson can bring them in. He owes me.');
      }
    } else if (answer === 'drove' || answer === 'stood') {
      await s.time.wait(1);
    }
    gaze.clear();
    // Up her path to the door, and in.
    home.go({ x: GATE.x - 2.2, z: GATE.z, yaw: -Math.PI / 2 }, 0.7);
    return answer;
  };

  return {
    // Her own bag goes home with her.
    carriedOff: ['bag-elsie'],
    id: 'crossing-elder', title: 'Bags at the crossing', notice: 'An older woman stands at the crossing by the park with two heavy shopping bags at her feet.',
    beats: ['afternoon'], at: new Vector3(KERB.x, 0, KERB.z), radius: 12, actors: [elsie],
    // Her bag in the player's hand keeps it going wherever they take it.
    get leave() { return me.hands.item === b ? Infinity : 30; },
    endings: {
      carried: { title: 'You carried a bag across for Elsie', text: 'You took the heavier bag over West Street and set it down by Elsie\'s gate.' },
      stood: { title: 'You stood in the road for Elsie', text: 'You stood on the crossing until the cars waited, and Elsie took her bags over.' },
      drove: { title: 'You stopped the car for Elsie', text: 'You stopped at the crossing and waited while Elsie crossed with her shopping.' },
    },
    run: async (s) => {
      last = s;
      await homes.ready(s);
      try { return await story(s); } finally {
        // However it ended, she is not left standing in the road: over, and up her path.
        crossing = null;
        elsie.manual = false;
        post.off();
        gaze.clear();
        if (!home.going && flat(elsie.person.position, KERB) > 1) home.go({ x: GATE.x - 2.2, z: GATE.z, yaw: -Math.PI / 2 }, 0.7);
      }
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      home.update();
      if (crossing && !crossing.done) {
        // Slow and steady over the road, with the traffic giving way to her.
        elsie.manual = true;
        const p = elsie.person.position;
        const d = flat(p, crossing.to);
        // Somebody in her way: she steps round them, never through them.
        const q = me.person.position;
        const yaw = yawTo(p, crossing.to);
        const ahead = (q.x - p.x) * Math.sin(yaw) + (q.z - p.z) * Math.cos(yaw);
        const across = (q.x - p.x) * Math.cos(yaw) - (q.z - p.z) * Math.sin(yaw);
        const close = !me.person.seat && ahead > 0 && ahead < 1.2 && Math.abs(across) < 0.7;
        // Bend her line away from their side while they are just ahead.
        const way = close ? yaw + (across >= 0 ? -0.9 : 0.9) * (1 - Math.abs(across) / 0.7) : yaw;
        const step = Math.min(d, PACE * dt);
        p.x += Math.sin(way) * step;
        p.z += Math.cos(way) * step;
        const gap = flat(p, q);
        if (!me.person.seat && gap < 0.6 && gap > 1e-4) { p.x = q.x + ((p.x - q.x) / gap) * 0.6; p.z = q.z + ((p.z - q.z) / gap) * 0.6; }
        p.y = groundAt(p.x, p.z);
        elsie.person.yaw += Math.atan2(Math.sin(way - elsie.person.yaw), Math.cos(way - elsie.person.yaw)) * Math.min(1, dt * 6);
        elsie.person.speed = d > 0.05 ? PACE : 0;
        post.at(p.x, p.z);
        if (d < 0.05) crossing.done = true;
      }
      hideFar([elsie], camera);
    },
    reset: () => {
      crossing = null;
      elsie.manual = false;
      elsie.walker.burden = 1;
      post.off();
      home.stop();
      gaze.clear();
      if (last && last.player.hands.item === b) last.carry(null);
      // The player never keeps her bag; what she holds stays with her until she is home.
      if (me.hands.item === b) { recall(b, [me.hands]); b.object.visible = !hung.visible; }
      homes.later(elsie);
    },
  };
};
