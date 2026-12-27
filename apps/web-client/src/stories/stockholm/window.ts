import { Group, PointLight, Vector3 } from 'three';
import type { CrowdApi } from '../../places/place';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { crowdGivesWay, Gaze, quiet, silence } from '../shared/kit';
import { ease, giveWay, groundOf, holdNow, Homes, palmOn, paperStar, propsOf, recall, stepladder, prop, dressedSomeone, lend, hideUnseen } from './kit';
import { DESIGN } from './spots';
import { WINDOW as W } from './words';

/*
 * sth-window, design 3.3.8. Every window in Prästgatan has a star, except one flat. Ingrid, a
 * neighbour, holds a paper star by her street door, a small stepladder open beside her:
 * Henrik up there lost his wife this autumn. Would Saga help hang one in the stairwell window?
 * The stairwell's own window over the street door is in reach from the ladder's top step;
 * Henrik's landing window is two floors up, and only he can hang one there.
 */

const DOOR = DESIGN.ingrid;
/** The front is at x -26.5; the lane is to the west. */
const FRONT_X = -26.5;
/** The stairwell window over the door, and Henrik's landing window two floors up. */
const FANLIGHT = 2.55;
const LANDING = DESIGN.henrik.up;
/** The ladder, open, square to the front just south of the door; she climbs it facing the wall. */
const LADDER = { x: FRONT_X - 0.42, z: DOOR.z + 0.05 };
const STEP = 0.5;
const INGRID = { x: FRONT_X - 0.95, z: DOOR.z - 0.9, yaw: Math.PI * 0.75 };
/** Where Saga holds the ladder: at its side, facing north, both hands on its near rail. */
const HOLD = { x: LADDER.x - 0.1, z: LADDER.z + 0.62, yaw: Math.PI };
/** The entry phone, at the door's side. */
const PHONE = { x: FRONT_X - 0.03, z: DOOR.z - 0.75, y: 1.4 };

export const darkWindow: MomentBuilder = async (c) => {
  const ground = groundOf(c);
  const p = propsOf(c);
  const me = c.place.actors[0];
  const scene = c.place.scene;
  const g0 = ground(DOOR.x, DOOR.z);
  const ingrid = await dressedSomeone(c, 'ingrid', INGRID);
  // On the ladder's top step her feet stand on it, not on the setts.
  let onLadder = false;
  ingrid.person.ground = (x, z) => ground(x, z) + (onLadder && Math.hypot(x - LADDER.x, z - LADDER.z) < 0.5 ? STEP : 0);
  const crowd = (c.place as { open?: { crowd: CrowdApi | null } }).open?.crowd ?? null;
  if (crowd) { crowdGivesWay([ingrid], crowd); }
  giveWay([ingrid], me);

  const ladder = stepladder(p);
  ladder.position.set(LADDER.x, g0, LADDER.z);
  // Its steps face the lane, its back against the front.
  ladder.rotation.y = -Math.PI / 2;
  scene.add(ladder);
  const star = prop(scene, paperStar(p), INGRID.x, -50, INGRID.z);
  // Henrik's own star, in his window: only there once he has said yes.
  const his = paperStar(p).object as Group;
  his.position.set(FRONT_X - 0.06, g0 + LANDING + 0.32, DOOR.z);
  his.visible = false;
  scene.add(his);
  const light = new PointLight(0xffd9a0, 0, 6, 2);
  scene.add(light);

  const gaze = new Gaze();
  const homes = new Homes(c.stage.camera);
  homes.add(ingrid, INGRID, () => { onLadder = false; ingrid.home(); ingrid.person.object.visible = true; });
  const v = new Vector3();
  const f = new Vector3();
  const u = new Vector3();
  let held = 0;
  let holding = false;
  let ring = 0;
  let ringing = false;
  let hung = false;
  let glow = 0;
  let idle = 4;
  /** Which of her idle lines comes next: each in turn. */
  let said = 0;
  let last: MomentStage | null = null;
  let after = false;

  /** She goes in at her door: the door is hers, so she is simply gone through it. */
  const goIn = async (): Promise<void> => {
    await ingrid.walker.goTo(FRONT_X - 0.4, DOOR.z - 0.25, Math.PI / 2, 1);
    ingrid.person.object.visible = false;
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    await holdNow(ingrid, star, star.spec.inspect);
    await s.time.until(() => s.distance(ingrid.person.position) < 7, 1e9);
    last = null;
    gaze.set(ingrid, me);
    await s.say(ingrid, W.name, W.ask);
    const asking = s.say(ingrid, W.name, W.ask2);
    quiet(asking);
    const said = await s.offer([
      { id: 'ladder', label: `"${W.replies.ladder}"` },
      { id: 'knock', label: `"${W.replies.knock}"` },
      { id: 'dark', label: `"${W.replies.dark}"` },
    ], silence(s, () => ingrid.person.position, 18, 10));
    await asking.catch(() => {});
    after = said !== null;

    if (said === 'ladder') {
      // She waits at the foot of it for Saga's hands to be on it.
      await ingrid.walker.goTo(LADDER.x - 0.55, LADDER.z, Math.PI / 2, 1);
      let go = false;
      // The prompt reaches as far as the marker is plainly "at the ladder": it once reached 2.6 m, so
      // a player waiting 2.8 m off saw the marker, had no prompt, and after two minutes the moment
      // ran out with no ending at all.
      const off = s.prompt({ id: 'hold', prompt: W.holdPrompt, at: () => v.set(LADDER.x, g0 + 0.9, LADDER.z + 0.22), reach: 3.6, run: () => { go = true; } });
      // A quiet marker on the ladder: she has said she will hold it, and it stands three steps off in a dark lane.
      s.mark(() => v.set(LADDER.x, g0 + 0.9, LADDER.z + 0.22));
      await s.time.until(() => go || s.distance(ingrid.person.position) > 14, 45).finally(() => s.mark(null));
      off();
      if (!go && s.distance(ingrid.person.position) > 14) { after = false; return null; }
      if (!go) {
        // She waited at the foot of it, and nobody came to hold it: in she goes with the star.
        await s.say(ingrid, W.name, W.later);
        gaze.set(ingrid, null);
        await goIn();
        recall(star, [ingrid.hands]);
        star.object.visible = false;
        return 'waited';
      }
      const done = await lend(c, s, async (loan) => {
        if (!(await loan.walkTo(HOLD, new Vector3(LADDER.x, g0 + 0.9, LADDER.z))) || loan.left()) return false;
        holding = true;
        // Up two steps, the star up to the window, and down again.
        onLadder = true;
        await ingrid.walker.goTo(LADDER.x, LADDER.z, Math.PI / 2, 0.5);
        await ingrid.hands.moveTo({ right: 0.05, up: 0.55, forward: 0.36, pitch: 0 }, { seconds: 1.1 });
        await s.time.wait(0.8);
        // Hung on its hook in the window over the door; her hand opens and comes down.
        const it = ingrid.hands.item;
        ingrid.hands.release();
        if (it) { it.object.position.set(FRONT_X - 0.06, g0 + FANLIGHT + 0.32, DOOR.z); it.object.rotation.set(0, Math.PI / 2, 0); it.object.updateMatrixWorld(true); it.captureRest(); }
        hung = true;
        await s.say(ingrid, W.name, W.hung);
        await ingrid.walker.goTo(LADDER.x - 0.6, LADDER.z, Math.PI / 2, 0.5);
        onLadder = false;
        holding = false;
        await s.time.wait(0.6);
        return true;
      });
      holding = false;
      onLadder = false;
      if (!done) { after = false; return null; }
      gaze.set(ingrid, me);
      ingrid.person.nod();
      await s.time.wait(1.2);
      return 'ladder';
    }
    if (said === 'knock') {
      // The bell by the door; a voice on the entry phone.
      await ingrid.walker.goTo(PHONE.x - 0.5, PHONE.z, Math.PI / 2, 1);
      ringing = true;
      s.sound('bell', v.set(PHONE.x, g0 + PHONE.y, PHONE.z));
      await s.time.wait(2.4);
      ringing = false;
      await s.say(v.set(PHONE.x, g0 + PHONE.y, PHONE.z).clone(), W.henrik, W.phone);
      gaze.set(ingrid, me);
      ingrid.person.nod();
      await s.time.wait(1);
      gaze.set(ingrid, null);
      // In she goes with the star; a little later it is in his window, two floors up.
      await goIn();
      recall(star, [ingrid.hands]);
      star.object.visible = false;
      await s.time.wait(6);
      his.visible = true;
      hung = true;
      await s.time.wait(1.5);
      return 'knock';
    }
    if (said === 'dark') {
      // She lowers the star and folds it flat against her coat.
      await ingrid.hands.moveTo({ right: 0.1, up: -0.25, forward: 0.22, pitch: 0 }, { seconds: 0.9 });
      await s.say(ingrid, W.name, W.buns);
      gaze.set(ingrid, null);
      await goIn();
      recall(star, [ingrid.hands]);
      star.object.visible = false;
      return 'dark';
    }
    // Nobody says anything: she looks up at the window a while, the star in her hand.
    gaze.set(ingrid, v.set(FRONT_X, g0 + LANDING, DOOR.z).clone());
    await s.time.wait(2.5);
    // Then in at her door with it, for another evening.
    gaze.set(ingrid, null);
    await goIn();
    recall(star, [ingrid.hands]);
    star.object.visible = false;
    return 'silence';
  };

  return {
    id: 'sth-window', title: W.title, notice: W.notice, beats: ['sth-night', 'sth-blue'],
    at: () => ingrid.person.position, radius: 9,
    get leave() { return after || holding ? Infinity : 30; },
    actors: [ingrid],
    endings: W.endings,
    run: async (s) => {
      last = s;
      await homes.ready(s);
      try { return await story(s); } finally { last = null; holding = false; onLadder = false; after = false; gaze.clear(); }
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      // To herself, before anyone asks anything.
      idle -= dt;
      // Each of her lines once while Saga is in the lane; out of it and back, she may start again.
      if (last && last.distance(ingrid.person.position) > 20) said = 0;
      if (idle <= 0 && last && said < W.idle.length && last.distance(ingrid.person.position) < 12) {
        idle = 11;
        quiet(last.say(ingrid, W.name, W.idle[said++]));
      }
      // Saga's hands on the ladder's near rail, one above the other.
      held = ease(held, holding, dt, 3);
      if (held > 0) {
        v.set(LADDER.x - 0.1, g0 + 0.85, LADDER.z + 0.22);
        palmOn(me.person, 'L', v, f.set(0, 0.2, 1), u.set(0, 0, -1), 'wrap', held);
        v.set(LADDER.x + 0.02, g0 + 1.12, LADDER.z + 0.22);
        palmOn(me.person, 'R', v, f.set(0, 0.2, 1), u.set(0, 0, -1), 'wrap', held);
      }
      // Her finger on the bell.
      ring = ease(ring, ringing, dt, 4);
      if (ring > 0 || ringing) palmOn(ingrid.person, 'L', v.set(PHONE.x, g0 + PHONE.y, PHONE.z), f.set(1, 0, 0), u.set(1, 0, 0), 'point', ring);
      // A lit star lights the lane a little.
      glow = ease(glow, hung, dt, 0.6);
      light.intensity = glow * 2.2;
      if (glow > 0) light.position.set(FRONT_X - 0.4, g0 + (his.visible ? LANDING : FANLIGHT), DOOR.z);
      hideUnseen(c.stage.camera, [ingrid]);
    },
    reset: () => {
      holding = false;
      onLadder = false;
      held = 0;
      ringing = false;
      ring = 0;
      hung = false;
      glow = 0;
      his.visible = false;
      light.intensity = 0;
      after = false;
      gaze.clear();
      palmOn(me.person, 'L', v, f, u, 'relaxed', 0);
      palmOn(me.person, 'R', v, f, u, 'relaxed', 0);
      palmOn(ingrid.person, 'L', v, f, u, 'relaxed', 0);
      ingrid.hands.reset();
      recall(star, [ingrid.hands]);
      star.object.visible = false;
      homes.later(ingrid);
    },
    dispose: () => { light.dispose(); },
  };
};

export const WINDOW_SPOTS = { ingrid: INGRID, ladder: LADDER, hold: HOLD };
