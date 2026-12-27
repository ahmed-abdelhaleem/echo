import { Vector3 } from 'three';
import { road } from '../drive/road-state';
import { keepOutOfCrowd } from '../places/town-life';
import { onRoad } from '../places/town-plan';
import { SEATS } from '../places/town-seats';
import type { MomentBuilder } from '../play/moment';
import { someone } from './common';
import { seatPose } from './do-sit';
import { Ball, type Kicker } from './props-ball';
import { flat, Gaze, giveWay, hideFar, Homes, Post, stillNow, walk, yawTo } from './props-kit';

/** Ada and Sami pass on the west lawn of the park (the pitch has its own ball); Grace watches from the bench. */
const GOAL = { x: -44.2, z: 17.6 };
const SPOT = { x: -48.5, z: 12.8 };
const BENCH = SEATS.find((s) => s.id === 'park-5b')!;
/** The long ball heads west, out of the park toward West Street. */
const OUT = { x: -64, z: 11.5 };
const KERB = { x: -55.1, z: 12.1 };

type Play = 'passing' | 'loose' | 'fetch' | 'still';

/**
 * Two children play with a ball by the park. One long kick rolls toward the road just as
 * a car comes; it brakes in time. The ball can be stopped with a foot, kicked back, or watched.
 */
export const footballStory: MomentBuilder = async (c) => {
  keepOutOfCrowd('child_a', 'teen', 'volunteer');
  const ada = await someone(c, 'child_a', { ...SPOT, yaw: yawTo(SPOT, GOAL) });
  const sami = await someone(c, 'teen', { ...GOAL, yaw: yawTo(GOAL, SPOT) });
  const grace = await someone(c, 'volunteer', { x: BENCH.x, z: BENCH.z, yaw: BENCH.yaw });
  const ball = new Ball(c.place.world);
  ball.mesh.name = 'story-football';
  c.place.scene.add(ball.mesh);
  const post = new Post(c.place.world, 'ball');
  const gaze = new Gaze();
  const camera = c.stage.camera.position;
  const me = c.place.actors[0].person;
  giveWay([ada, sami, grace], c.place.actors[0]);
  const homes = new Homes(c.stage.camera);
  /** Put back after a reset, once nobody is watching the lawn; until then the game just goes on. */
  let tidy = false;
  // Only the player's legs stop it; the children always come round it to play it.
  const bodies: Kicker[] = [me];
  const sit = seatPose(BENCH, 'f_sit_chair_idle_relaxed_01', 0.01);
  const BENCH_FRONT = { x: BENCH.x + Math.sin(BENCH.yaw) * 0.5, z: BENCH.z + Math.cos(BENCH.yaw) * 0.5, yaw: BENCH.yaw };
  let play: Play = 'passing';
  let kicks = 0;
  let wait = 0;
  let aim = 0;
  let stuck = 0;
  /** Set by the story when the long one should go. */
  let long = false;
  let braked = false;
  const events: string[] = [];

  const settle = (): void => {
    play = 'passing';
    kicks = 0;
    wait = 1;
    long = false;
    braked = false;
    events.length = 0;
    ball.place(SPOT.x + 0.3, SPOT.z + 0.35);
    post.off();
    grace.person.seat = sit;
    for (const a of [ada, sami]) stillNow(a);
  };

  /** A child plays the ball on: to the goal, back out, or long. */
  const take = (who: typeof ada, dt: number, to: { x: number; z: number }, speed: number, lift = 0): void => {
    const p = who.person.position;
    const d = flat(p, ball.p);
    // Out of reach (in the net, under a bench): picked up and put down at their feet.
    stuck += dt;
    if (stuck > 7) { stuck = 0; ball.place(p.x + Math.sin(who.person.yaw) * 0.45, p.z + Math.cos(who.person.yaw) * 0.45); return; }
    // Come round behind the ball, then strike it.
    const bx = ball.p.x - Math.sin(yawTo(ball.p, to)) * 0.38;
    const bz = ball.p.z - Math.cos(yawTo(ball.p, to)) * 0.38;
    // The children never go into the road for it: their mum fetches it.
    if (who !== grace && acrossRoad(p, ball.p)) { play = 'fetch'; who.walker.cancel(); return; }
    if (d > 0.55 || flat(p, { x: bx, z: bz }) > 0.35) {
      aim -= dt;
      if (aim <= 0 || !who.walker.busy) { aim = 0.5; void walk(who, { x: bx, z: bz, yaw: yawTo({ x: bx, z: bz }, to) }, 2.0); }
      return;
    }
    who.walker.cancel();
    stuck = 0;
    ball.kick(to.x, to.z, speed, lift);
    ball.touched = who.person;
    events.push(who === ada ? 'ada-kick' : 'sami-kick');
    wait = 0.8;
  };

  /** Whether going straight from one point to another would take a child into the road. */
  const acrossRoad = (a: { x: number; z: number }, b: { x: number; z: number }): boolean => {
    for (let i = 1; i <= 8; i++) { const k = i / 8; if (onRoad(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k)) return true; }
    return false;
  };

  const tick = (dt: number): void => {
    ball.step(dt, bodies);
    if (onRoad(ball.p.x, ball.p.z)) { post.at(ball.p.x, ball.p.z); if (!events.includes('road')) events.push('road'); } else post.off();
    // A car coming at the ball brakes for it (traffic stops for the post); it is heard too.
    if (onRoad(ball.p.x, ball.p.z) && !braked) {
      for (const t of road.traffic) if (Math.abs(t.speed) > 2 && flat(t, ball.p) < 26) { braked = true; events.push('brake'); }
    }
    if (wait > 0) { wait -= dt; return; }
    if (play === 'passing') {
      // Whoever it comes to traps it: a keeper's save, a foot on it.
      for (const k of [ada, sami]) if (ball.touched !== k.person && ball.speed > 0.3 && flat(k.person.position, ball.p) < 0.6) { ball.v.multiplyScalar(0.12); ball.touched = k.person; }
      if (ball.speed > 0.4) return;
      const shooter = flat(ada.person.position, ball.p) < flat(sami.person.position, ball.p);
      if (shooter) {
        if (long) { take(ada, dt, { x: OUT.x, z: ball.p.z }, 10, 0.6); if (wait > 0) { play = 'loose'; long = false; events.push('long'); } return; }
        take(ada, dt, { x: sami.person.position.x + Math.sin(kicks * 2.1) * 0.3, z: sami.person.position.z }, 4.2);
      } else take(sami, dt, { x: ada.person.position.x + Math.sin(kicks * 1.3) * 0.3, z: ada.person.position.z }, 4.0);
      if (wait > 0) kicks++;
    } else if (play === 'loose') {
      // Ada runs after it and stops at the kerb, as she was told.
      if (!ada.walker.busy && flat(ada.person.position, KERB) > 0.4) void walk(ada, { ...KERB, yaw: -Math.PI / 2 }, 2.3);
      if (ball.speed < 0.05 && ball.since > 1) { play = 'still'; wait = 1.5; }
    } else if (play === 'still' || play === 'fetch') {
      if (flat(ball.p, SPOT) < 6 && ball.speed < 0.3) { play = 'passing'; void walk(ada, { ...SPOT, yaw: yawTo(SPOT, GOAL) }, 1.6); return; }
      if (play === 'still') return;
      // Grace fetches it and plays it back with a gentle side-foot.
      take(grace, dt, SPOT, 4.2);
    }
  };

  settle();
  return {
    id: 'football', title: 'Football in the park', notice: 'Two children pass a ball on the lawn by West Street. Their mum watches from a bench.',
    beats: ['afternoon'], at: new Vector3(-46.5, 0, 15), radius: 14, leave: Infinity, actors: [ada, sami, grace],
    endings: {
      stopped: { title: 'You stopped the ball', text: 'You put your foot on the ball before it reached the road, and Ada came to get it.' },
      kicked: { title: 'You kicked the ball back', text: 'You sent the ball back across the grass to Ada. She said it was a good one.' },
      watched: { title: 'You watched the ball go', text: 'You watched the ball run out into West Street while Ada waited at the kerb.' },
    },
    run: async (s) => {
      // Back in their places first, if they were moved about the last time.
      await s.time.until(() => !tidy, 25);
      if (tidy) { tidy = false; for (const a of [ada, sami, grace]) { a.home(); stillNow(a); } settle(); }
      const p = s.player;
      let answer: string | null = null;
      // Some shots first; the long one comes once someone is there to see it.
      await s.time.until(() => s.distance(ball.p) < 15 && kicks > 2, 40);
      if (s.distance(ball.p) > 15) await s.time.until(() => s.distance(ball.p) < 13, 600);
      // The long ball waits for a moment when no other story near by is talking.
      await s.time.until(() => s.quiet, 8);
      long = true;
      await s.time.until(() => play !== 'passing', 20);
      void s.say(sami, 'Sami', 'Ada! Not that hard!').catch(() => {});
      await s.time.wait(0.8);
      void s.say(grace, 'Grace', 'Ada, stop at the kerb!').catch(() => {});
      grace.person.seat = null;
      grace.person.place(BENCH.x + Math.sin(BENCH.yaw) * 0.5, BENCH.z + Math.cos(BENCH.yaw) * 0.5, BENCH.yaw);
      void walk(grace, { x: KERB.x + 0.6, z: KERB.z + 0.8, yaw: -Math.PI / 2 }, 1.8);
      const kick = s.prompt({
        id: 'kick', prompt: 'Kick it back', at: () => ball.p, reach: 1.1,
        run: async () => {
          if (answer === 'kicked') return;
          await s.borrow(async (loan) => {
            const to = ada.person.position;
            const yaw = yawTo(ball.p, to);
            if (!(await loan.walkTo({ x: ball.p.x - Math.sin(yaw) * 0.42, z: ball.p.z - Math.cos(yaw) * 0.42, yaw }, ball.p)) || loan.left()) return;
            s.sound('kick', ball.p);
            // Along the grass to her feet, not over her head into the street.
            ball.kick(to.x, to.z, Math.min(6.5, 2.2 + flat(ball.p, to) * 0.5));
            ball.touched = p.person;
            answer = 'kicked';
          });
        },
      });
      // Watching it go, or stepping into its way.
      await s.time.until(() => play !== 'loose' || answer === 'kicked' || (ball.touched === p.person && ball.since < 0.3), 12);
      if (ball.touched === p.person && answer !== 'kicked') answer = 'stopped';
      if (events.includes('brake')) { s.sound('brake', ball.p); void s.think('The car stopped for it.').catch(() => {}); }
      if (answer === 'stopped') {
        gaze.set(ada, p);
        await s.say(ada, 'Ada', 'Thanks! Can you kick it back? Sami can\'t save anything.');
        await s.time.until(() => answer === 'kicked' || s.distance(ball.p) > 8, 20);
      } else if (answer !== 'kicked') {
        await s.time.until(() => play === 'still' || answer === 'kicked', 10);
        if (answer !== 'kicked' && events.includes('road') && s.distance(ball.p) < 30) answer = 'watched';
        if (answer !== 'kicked') {
          // Grace goes out for it, Ada stays put.
          await s.say(grace, 'Grace', 'Stay there. I\'ve got it.');
          play = 'fetch';
          await s.time.until(() => play === 'passing' || answer === 'kicked', 30);
        }
      }
      kick();
      if (answer === 'kicked') {
        gaze.set(ada, p);
        ada.person.wave();
        await s.say(ada, 'Ada', 'Good one!');
      }
      await s.time.wait(1.5);
      gaze.clear();
      play = 'still';
      // Back on the bench; the game goes on.
      await walk(grace, { x: BENCH.x + Math.sin(BENCH.yaw) * 0.5, z: BENCH.z + Math.cos(BENCH.yaw) * 0.5, yaw: BENCH.yaw }, 1.3);
      grace.person.seat = seatPose(BENCH, 'f_sit_chair_idle_relaxed_01');
      play = 'passing';
      return answer;
    },
    update: (dt) => {
      if (tidy) {
        if (![ada, sami, grace].some((a) => homes.seen(a)) && !homes.sees(ball.p)) {
          tidy = false;
          for (const a of [ada, sami, grace]) { a.home(); stillNow(a); a.person.object.visible = true; }
          settle();
        } else if (play === 'passing' && !grace.person.seat && !grace.walker.busy) {
          // In sight the game goes on; Grace goes back to her bench once the ball is in play again.
          if (flat(grace.person.position, BENCH_FRONT) < 0.3) grace.person.seat = sit;
          else void walk(grace, BENCH_FRONT, 1.3);
        }
      }
      tick(dt);
      gaze.update();
      hideFar([ada, sami, grace], camera, 65);
      ball.mesh.visible = ada.person.object.visible;
    },
    reset: () => {
      gaze.clear();
      long = false;
      // Outside its part of the evening nobody plays, and the ball is not left lying about.
      ball.mesh.visible = false;
      tidy = true;
      if (play === 'loose' || play === 'still') play = 'fetch';
    },
  };
};
