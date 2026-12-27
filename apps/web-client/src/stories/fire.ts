import { Vector3 } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import { groundAt, SPOTS } from '../places/town-plan';
import { setLamp } from '../places/town-sky-lamps';
import type { Actor } from '../places/place';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { silence, someone } from './common';
import { seatPose } from './do-sit';
import { fire as fireMesh, flat, Gaze, giveWay, hideFar, log as logMesh } from './props-kit';

const PIT = SPOTS.firePit;
/** Four logs round the fire; the one nearest the path from town is free. */
const LOGS = [0.9, 2.5, 3.9, 5.4].map((a) => {
  const x = PIT.x + Math.sin(a) * 1.75;
  const z = PIT.z + Math.cos(a) * 1.75;
  // Sitting on the log, facing the fire.
  return { x, y: groundAt(x, z) + 0.42, z, yaw: a + Math.PI, kind: 'bench' as const };
});
const FREE = LOGS[3];

/** What the three of them say among themselves, once somebody sits down with them. */
const TALK: [number, string, string][] = [
  [2, 'Bea', 'So that\'s it. Train\'s at seven.'],
  [0, 'Jonah', 'You\'ll hate it up there. Then you\'ll love it. Then you\'ll ring us.'],
  [1, 'Ana', 'She won\'t ring. She\'ll send pictures of clouds.'],
  [2, 'Bea', 'I\'ll ring.'],
  [1, 'Ana', 'We\'ve done this every summer since we were fourteen. Same logs, mostly.'],
];

/**
 * Late, on the grass above the western beach: three old friends round a small fire, the
 * last night before one of them moves away. There is a log free. Sit and listen, say one
 * thing or nothing, stand at the edge of the light, or walk on. Leaving is always fine.
 */
export const fire: MomentBuilder = async (c) => {
  keepOutOfCrowd('passerby', 'volunteer', 'tourist');
  const three: (Actor & { home: () => void })[] = [];
  for (const [i, name] of (['passerby', 'volunteer', 'tourist'] as const).entries()) three.push(await someone(c, name, { x: LOGS[i].x, z: LOGS[i].z, yaw: LOGS[i].yaw }));
  const [jonah, ana, bea] = three;
  const scene = c.place.scene;
  const flames = fireMesh();
  flames.group.position.set(PIT.x, groundAt(PIT.x, PIT.z), PIT.z);
  scene.add(flames.group);
  c.place.world.post('fire', PIT.x, PIT.z, 0.6, flames.group.position.y + 0.6);
  for (const l of LOGS) {
    const m = logMesh();
    m.position.set(l.x, l.y - 0.42, l.z);
    m.rotation.y = l.yaw;
    scene.add(m);
    c.place.world.box('log', l.x, l.z, 1.3, 0.45, { yaw: l.yaw, y1: l.y });
  }
  const poses = three.map((_, i) => seatPose(LOGS[i], i === 0 ? 'm_sit_chair_idle_relaxed_01' : 'f_sit_chair_idle_neutral_01', 0.01));
  const me = c.place.actors[0];
  const camera = c.stage.camera.position;
  const gaze = new Gaze();
  giveWay(three, me);
  const glow = new Vector3(PIT.x, flames.group.position.y + 0.3, PIT.z);
  const settle = (): void => three.forEach((a, i) => { a.home(); a.person.seat = poses[i]; a.person.object.visible = true; gaze.set(a, glow); });
  settle();
  let clock = 0;
  let lit = false;
  const at = new Vector3(PIT.x, 0, PIT.z);
  let sat = false;

  /** Sitting on the free log; true while the player stays. */
  const sitDown = async (s: MomentStage, talk: (loan: { left(): boolean }) => Promise<void>): Promise<boolean> => {
    const ok = await s.borrow(async (loan) => {
      const pose = seatPose(FREE, 'f_sit_chair_idle_relaxed_01');
      const front = { x: FREE.x + Math.sin(FREE.yaw) * 0.5, z: FREE.z + Math.cos(FREE.yaw) * 0.5, yaw: FREE.yaw };
      if (!(await loan.walkTo(front, new Vector3(FREE.x, FREE.y, FREE.z)))) return false;
      try {
        me.person.seat = pose;
        sat = true;
        s.sound('cloth', pose.hip);
        await s.time.wait(1.4);
        loan.view({ position: new Vector3(FREE.x + Math.sin(FREE.yaw + 2.4) * 2.6, FREE.y + 1.2, FREE.z + Math.cos(FREE.yaw + 2.4) * 2.6), target: glow, fov: 50 }, 2.4);
        await talk(loan);
        // Then just sitting, for as long as the player likes.
        await s.time.until(() => loan.left(), 900);
      } finally {
        loan.view(null);
        if (me.person.seat === pose) { me.person.place(front.x, front.z, FREE.yaw); me.person.seat = null; }
        sat = false;
      }
      return true;
    });
    return !!ok;
  };

  return {
    id: 'fire', title: 'The fire on the beach', notice: 'Above the western beach a small fire burns, and three people sit round it on logs.',
    beats: ['late'], at, radius: 12, actors: three,
    get leave() { return sat || me.person.seat ? Infinity : 30; },
    endings: {
      told: { title: 'You sat by the fire and said one thing', text: 'You sat by a fire above the beach with three old friends on their last night together, and told them one thing.' },
      sat: { title: 'You sat by the fire and listened', text: 'You sat by a fire above the beach with three old friends on their last night together, and listened.' },
      stood: { title: 'You stood at the edge of the firelight', text: 'You stood a while near a fire above the beach where three friends were saying goodbye.' },
      passed: { title: 'You walked past the fire', text: 'You saw a small fire above the beach, three people round it, and went on your way.' },
    },
    run: async (s) => {
      settle();
      let answer: string | null = null;
      let seen = false;
      let near = 0;
      let invited = false;
      let up = 0;
      let once = false;
      const p = s.player;
      const take = s.prompt({
        id: 'sit', prompt: 'Sit by the fire', at: new Vector3(FREE.x, FREE.y, FREE.z), reach: 1.8,
        run: async () => {
          if (answer === 'sat' || answer === 'told') return;
          answer = 'sat';
          take();
          const ok = await sitDown(s, async (loan) => {
            const left = (): boolean => loan.left();
            if (!invited) await s.say(jonah, 'Jonah', 'Welcome. Bea\'s leaving us tomorrow. We\'re being brave about it.');
            for (const [who, name, line] of TALK) {
              if (left()) return;
              gaze.set(three[who], three[(who + 1) % 3]);
              await s.say(three[who], name, line);
              gaze.set(three[who], glow);
              await s.time.wait(1.6);
            }
            if (left()) return;
            gaze.set(jonah, p);
            await s.say(jonah, 'Jonah', 'What about you? Anything you\'d miss, if you went?');
            const quiet = silence(s, at, 16, 4);
            const said = await s.offer([
              { id: 'sea', label: '"The sea. Even when it\'s grey."' },
              { id: 'people', label: '"The people. That\'s the hard part."' },
            ], () => left() || quiet());
            gaze.set(jonah, glow);
            if (said === 'sea') { answer = 'told'; await s.say(bea, 'Bea', 'The sea. Yeah. Where I\'m going there\'s none at all.'); }
            else if (said === 'people') { answer = 'told'; await s.say(ana, 'Ana', 'That\'s the hard part. That\'s the whole part, really.'); }
            else if (!left()) await s.say(jonah, 'Jonah', 'Fair enough. The fire does the talking out here.');
            for (let t = 0; t < 18 && !left(); t += 1) await s.time.wait(1);
            if (!left()) await s.say(bea, 'Bea', 'Thanks for sitting with us. A new face. It makes it feel normal.');
          });
          if (!ok && answer === 'sat') answer = null;
        },
      });
      try {
        for (let t = 0; t < 1800; t += 0.25) {
          await s.time.wait(0.25);
          if (answer === 'sat' || answer === 'told') {
            // Up again: a few steps away, or a few seconds standing, and that is the end of it.
            if (sat) once = true;
            // Still on the way over to the log: nothing to end yet.
            if (!once) continue;
            up = !sat && me.person.seat === null ? up + 0.25 : 0;
            if (up > 0 && (flat(p.person.position, FREE) > 2.5 || up > 5)) break;
            continue;
          }
          const d = s.distance(at);
          if (d < 9) seen = true;
          if (d < 8 && !invited && s.quiet && !s.car) {
            invited = true;
            gaze.set(jonah, p);
            await s.say(jonah, 'Jonah', 'There\'s a log free, if you want it. No speeches required.');
            gaze.set(jonah, glow);
          }
          near = d < 5 ? near + 0.25 : Math.max(0, near - 0.5);
          if (near > 15 && !answer) {
            answer = 'stood';
            await s.say(ana, 'Ana', 'Sit, if you like. Or stand. The fire doesn\'t mind.');
          }
          if (seen && d > 18) { answer ??= 'passed'; break; }
          if (!seen && d > 30) break;
        }
      } finally {
        take();
      }
      for (const a of three) gaze.set(a, glow);
      return answer;
    },
    update: (dt) => {
      clock += dt;
      gaze.update();
      const d = flat(camera, at);
      flames.group.visible = d < 400;
      if (d < 160) setLamp(PIT, flames.flicker(clock));
      if (!lit) { lit = true; settle(); }
      hideFar(three, camera);
    },
    reset: () => {
      setLamp(PIT, 0);
      gaze.clear();
      if (me.person.seat && Math.hypot(me.person.seat.hip.x - FREE.x, me.person.seat.hip.z - FREE.z) < 0.6) {
        me.person.seat = null;
        me.person.update(5);
      }
      sat = false;
      settle();
    },
  };
};
