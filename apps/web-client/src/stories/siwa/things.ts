import { BoxGeometry, Matrix4, Vector3, type Mesh } from 'three';
import { GroundSit } from '../../motion/ground-sit';
import { Donkey } from '../../open/animals';
import { DUNES, onDunes, SLUICES, SPOTS } from '../../places/siwa/plan';
import type { Vehicle } from '../../play/vehicle';
import type { SiwaWorld } from '../../places/siwa';
import type { Item } from '../../play/item';
import type { Moment, MomentBuilder, MomentStage } from '../../play/moment';
import { cameraActivity } from '../shared/camera';
import { flat, holdNow, donkeyModel, groundOf, mirror, Palm, prop, release, round, shared, yawTo, type Muzzle } from './kit';
import { bird, COLOURS, date } from './props';
import { CAMP, DO } from './spots';
import type { StoryContext } from '../shared/kit';

/*
 * Siwa's things to do (design 2.4): as often as one likes, none told back. Driving the dunes
 * and letting air out of the tyres are the place's own; here are the channel, lying back
 * under the stars, a date for a donkey, pictures, and the one thought on a dune face taken
 * too slowly. Floating is the place's own water; climbing the fortress is a walk.
 */

const world = (c: StoryContext): SiwaWorld | null => (c.place.scene.userData.siwa as SiwaWorld | undefined) ?? null;

// ---------------------------------------------------------------- the channel

/** How fast a basin fills, per second, once water runs into it: about nine seconds. */
const FILL = 0.11;
/** How far a board lifts out of its slot, metres. */
const LIFT = 0.36;
/** Height of the cross-bar a board is lifted by, over the board's foot, metres. */
const GRIP = 0.78;

/**
 * Open and shut the channel. The sluice at the garden wall lets the water into the garden's
 * ditch; three more boards along it each let it into a basin. E lifts a board, hand on it at the
 * knee-high wall; water runs and fills the basins one by one; when the fourth is full the
 * garden's doves come down to drink at it.
 */
export const channel: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const scene = c.place.scene;
  const me = c.place.actors[0];
  // A plank for each board, the stories' own, so it can be lifted: in the slot the place made.
  const planks: Mesh[] = SLUICES.map((s) => {
    const main = s.id === 'sluice';
    // Two uprights nailed to the board and a cross-bar between them, at a standing hand's height
    // (GRIP over the board's foot): the board is lifted standing, not bent double over a knee-high wall.
    const along = (d: number): [number, number] => (main ? [0, d] : [d, 0]);
    const [ux, uz] = along(0.26);
    const m = sh.props.solid([
      sh.props.part(new BoxGeometry(main ? 0.06 : 0.72, 0.5, main ? 0.82 : 0.06), COLOURS.wood, 0, 0.25),
      sh.props.part(new BoxGeometry(0.045, GRIP - 0.45, 0.045), COLOURS.wood, ux, (GRIP + 0.45) / 2, uz),
      sh.props.part(new BoxGeometry(0.045, GRIP - 0.45, 0.045), COLOURS.wood, -ux, (GRIP + 0.45) / 2, -uz),
      sh.props.part(new BoxGeometry(main ? 0.06 : 0.64, 0.05, main ? 0.64 : 0.06), COLOURS.woodLight, 0, GRIP),
    ]);
    // The sluice's plank stands in the slot of the knee-high wall itself (the place builds the wall at x 103.6), its hand-hold over the wall's top.
    m.position.set(main ? 103.6 : s.x, main ? ground(103.2, s.z) + 0.1 : ground(s.x, s.z) + 0.07, main ? s.z : s.z + 0.03);
    m.userData.stays = true;
    scene.add(m);
    return m;
  });
  const rest = planks.map((p) => p.position.y);
  const open = SLUICES.map(() => false);
  const fills = SLUICES.map(() => 0);
  // The doves, up in the palms until the fourth basin is full.
  const doves = Array.from({ length: 6 }, (_, i) => {
    const d = bird(sh.props, i % 2 ? 0xa89a8a : 0x9a8e80);
    d.userData.stays = true;
    d.visible = false;
    scene.add(d);
    return d;
  });
  const b4 = DO.basins[3];
  const perch = doves.map((_, i) => ({ x: b4.x0 + 1 + i * 1.1, z: b4.z0 + 0.3 + (i % 2) * 0.25, from: new Vector3(b4.x0 - 4 + i * 3, 9 + (i % 3), b4.z0 - 8 - i) }));
  let doveTime = -1;
  let walkedOff = false;
  /** The thought for every board open has been had this stretch. */
  let allSaid = false;
  let near = 0;
  const where = new Vector3();
  /** The board nearest the player, by index: the activity is met there. */
  const nearest = (): number => {
    const p = me.person.position;
    let best = 0;
    let d = Infinity;
    SLUICES.forEach((s, i) => { const e = Math.hypot(p.x - s.x, p.z - s.z); if (e < d) { d = e; best = i; } });
    return best;
  };
  const right = new Palm(me.person, 'R');
  const left = new Palm(me.person, 'L');
  /** The hand that lifts: the right, or the left when the right is carrying something (the date box, a glass). */
  let hand = right;
  /** The board being raised or lowered: it slides in its slot, straight up and down, by as much as the palm on its hand-hold has moved. */
  let sliding: { plank: Mesh; from: number; palm: number; lo: number; hi: number } | null = null;
  const palmAt = new Matrix4();
  const palmY = (): number => (hand === left ? me.person.left : me.person.right).palmWorld(palmAt).elements[13];
  /** Where to stand at a board: on the track side of the sluice, the ditch side of the others. */
  const standAt = (i: number): { x: number; z: number; yaw: number } => {
    const s = SLUICES[i];
    return s.id === 'sluice' ? { x: 103.12, z: s.z, yaw: Math.PI / 2 } : { x: s.x, z: s.z + 0.62, yaw: Math.PI };
  };

  const lift = async (s: MomentStage, i: number): Promise<void> => {
    const carried = me.hands.item;
    hand = carried && (carried.spec.hand ?? 'R') === 'R' ? left : right;
    const main = (k: number): boolean => SLUICES[k].id === 'sluice';
    const goal = (up: number, fwd: number): ReturnType<typeof round> => (hand === left ? mirror(round(0.02, up, fwd)) : round(0.02, up, fwd));
    await s.borrow(async (loan) => {
      const st = standAt(i);
      const plank = planks[i];
      if (!(await loan.walkTo(st, plank.position)) || loan.left()) return;
      const top = plank.position.y - ground(st.x, st.z) + GRIP + 0.02;
      // To the cross-bar on the board's uprights, over the knee-high wall: standing, arm out.
      const reach = main(i) ? 0.46 : 0.4;
      await s.time.wait(hand.go(goal(top, reach), 0.7));
      const up = !open[i];
      s.sound(up ? 'scrape' : 'thud', plank.position);
      // The fingers are on the hand-hold: from here the board goes where the palm goes, in its slot.
      sliding = { plank, from: plank.position.y, palm: palmY(), lo: rest[i], hi: rest[i] + LIFT };
      await s.time.wait(hand.go(goal(top + (up ? LIFT : -LIFT), reach), 0.9));
      sliding = null;
      plank.position.y = rest[i] + (up ? LIFT : 0);
      open[i] = up;
      hand.free();
      await s.time.wait(0.4);
    });
    hand.free();
    if (sliding) { sliding.plank.position.y = rest[i] + (open[i] ? LIFT : 0); sliding = null; }
  };

  const m: Moment = {
    id: 'siwa-do-channel', title: 'The channel', notice: 'A sluice in the garden wall, and boards along the ditch.',
    beats: ['siwa-morning', 'siwa-afternoon'], at: () => where.set(SLUICES[near].x, 0, SLUICES[near].z), repeat: true,
    // The sluice is worked from the track, over the channel: it is offered to anyone walking down the track past it.
    get radius() { return near === 0 ? 5.2 : 2.6; },
    get leave() { return near === 0 ? 8 : 5; },
    actors: [], endings: {},
    update: (dt) => {
      near = nearest();
      for (const h of [right, left]) { h.after(); h.update(dt); }
      if (sliding) sliding.plank.position.y = Math.min(sliding.hi, Math.max(sliding.lo, sliding.from + palmY() - sliding.palm));
      // Water runs while the sluice is open: into the first basin, then into each one whose board is up, in order.
      if (open[0]) {
        const next = fills.findIndex((f, i) => f < 1 && (i === 0 || open[i]));
        if (next >= 0) {
          fills[next] = Math.min(1, fills[next] + dt * FILL);
          world(c)?.fillBasin(next, fills[next]);
        }
      }
      if (fills[3] >= 1 && doveTime < 0) doveTime = 0;
      if (doveTime >= 0) {
        doveTime += dt;
        doves.forEach((d, i) => {
          const p = perch[i];
          const k = Math.min(1, Math.max(0, (doveTime - i * 0.6) / 3));
          const y0 = ground(p.x, p.z) + 0.2;
          d.visible = k > 0;
          d.position.set(p.from.x + (p.x - p.from.x) * k, p.from.y + (y0 - p.from.y) * k + Math.sin(k * Math.PI) * 1.2, p.from.z + (p.z - p.from.z) * k);
          d.rotation.y = yawTo(p.from, p) + (k >= 1 ? Math.sin(doveTime * 0.7 + i) * 0.8 : 0);
          // Drinking: the head down to the water now and then.
          d.rotation.x = k >= 1 && Math.sin(doveTime * 2.1 + i * 1.7) > 0.6 ? 0.5 : 0;
        });
      }
    },
    run: async (s) => {
      const i = near;
      if (s.car) return null;
      let go = false;
      const off = s.prompt({ id: `board-${i}`, prompt: open[i] ? 'Shut the board' : (i === 0 ? 'Open the sluice' : 'Lift the board'), at: () => planks[i].position.clone().setY(planks[i].position.y + 0.5), reach: i === 0 ? 4.8 : 1.8, run: () => { go = true; } });
      try {
        await s.time.until(() => go || near !== i, 1e9);
        off();
        if (go) await lift(s, i);
        // Every board up: the turn is done, and the morning now points at the way out.
        if (go && !allSaid && open.every(Boolean)) {
          allSaid = true;
          s.objective('The water is running into every basin. Out by the gap in the fence at the garden\'s far end.');
          await s.think('All four open. The water knows its own way from here.');
        }
      } catch (e) {
        // Walked away from the boards: the water stays as it is (see reset).
        walkedOff = true;
        throw e;
      }
      return null;
    },
    reset: () => {
      for (const h of [right, left]) h.clear();
      sliding = null;
      planks.forEach((p, i) => { p.position.y = rest[i] + (open[i] ? LIFT : 0); });
      // Walked away (the director puts a left activity back): the channel stays as it was.
      // Only a new stretch starts dry.
      if (walkedOff) { walkedOff = false; return; }
      planks.forEach((p, i) => { p.position.y = rest[i]; open[i] = false; fills[i] = 0; world(c)?.fillBasin(i, 0); });
      allSaid = false;
      doveTime = -1;
      for (const d of doves) d.visible = false;
    },
    dispose: () => release(c),
  };
  return Object.assign(m, { state: { open, fills, doves: () => doves.filter((d) => d.visible).length } });
};

// ---------------------------------------------------------------- the stars

/** Lie back on the sand at the camp or on the big dune's pad, at night, and look up. Moving gets up. */
export const stars: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const me = c.place.actors[0];
  const down = new GroundSit(me.person, ground);
  let near: (typeof CAMP.lie)[number] = CAMP.lie[0];
  let lying = false;
  const where = new Vector3();
  const head = new Vector3();
  return {
    id: 'siwa-do-stars', title: 'The stars', notice: 'Sand to lie back on, and the whole sky.',
    beats: ['siwa-night'], at: () => where.set(near.x, 0, near.z), radius: 2.4, leave: 5, repeat: true,
    actors: [], endings: {},
    update: (dt) => {
      if (!lying) near = CAMP.lie.reduce((a, b) => (flat(b, me.person.position) < flat(a, me.person.position) ? b : a));
      if (down.busy) down.update(dt);
    },
    run: async (s) => {
      const spot = near;
      if (s.car) return null;
      let go = false;
      const off = s.prompt({ id: 'lie', prompt: 'Lie back and look up', at: () => where.set(spot.x, ground(spot.x, spot.z) + 0.3, spot.z), reach: 2, run: () => { go = true; } });
      await s.time.until(() => go || flat(spot, me.person.position) > 3, 1e9);
      off();
      if (!go) return null;
      await s.borrow(async (loan) => {
        if (!(await loan.walkTo(spot, where.set(spot.x, 0, spot.z))) || loan.left()) return;
        lying = true;
        down.sit('lie-back', spot.yaw);
        s.sound('cloth', me.person.position);
        await s.time.until(() => down.state === 'sat' || loan.left(), 4);
        // The view tips up to the Milky Way, from just above his face.
        me.person.headPosition(head);
        loan.view({ position: new Vector3(head.x - Math.sin(spot.yaw) * 0.6, head.y + 0.7, head.z - Math.cos(spot.yaw) * 0.6), target: new Vector3(head.x + Math.sin(spot.yaw) * 8, head.y + 40, head.z + Math.cos(spot.yaw) * 8), fov: 62 }, 2.4);
        await s.time.until(() => loan.left(), 1e9);
        loan.view(null, 1.2);
        down.stand();
        await s.time.until(() => down.state === 'off', 5);
      });
      if (down.busy) down.release();
      lying = false;
      return null;
    },
    reset: () => { if (down.busy) down.release(); lying = false; },
    dispose: () => { if (down.busy) down.release(); release(c); void sh; },
  };
};

// ---------------------------------------------------------------- a date for a donkey

/**
 * The garden's donkey, tied by its post, and Hamza's at his cart: E holds out a date on the
 * flat of the hand, the donkey turns its head to it and takes it.
 */
export const donkeyDate: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const scene = c.place.scene;
  const me = c.place.actors[0];
  const model = await donkeyModel(sh);
  const g = DO.donkey;
  const own = model ? new Donkey(model, { seed: 7 }) : null;
  if (own) {
    own.ground = ground;
    own.place(g.x, g.z, g.yaw);
    own.object.userData.stays = true;
    scene.add(own.object);
  }
  const headAt = new Vector3();
  const garden: Muzzle = {
    at: (out) => out.set(g.x + Math.sin(g.yaw) * 0.95, ground(g.x, g.z) + 1.1, g.z + Math.cos(g.yaw) * 0.95),
    eat: () => {},
    look: (p) => { if (own) own.lookTarget = p; },
  };
  sh.muzzles.push(garden);
  const treat: Item = prop(scene, date(sh.props), 0, -50, 0);
  treat.object.visible = false;
  let near: Muzzle | null = null;
  const where = new Vector3();
  const held = (): Item | null => me.hands.item;
  const nearest = (): Muzzle | null => {
    let best: Muzzle | null = null;
    let d = Infinity;
    for (const mz of sh.muzzles) {
      const h = mz.at(headAt);
      if (!h) continue;
      const e = flat(h, me.person.position);
      if (e < d) { d = e; best = mz; }
    }
    return best;
  };
  return {
    id: 'siwa-do-donkey', title: 'A date for the donkey', notice: 'A donkey, and dates in your pocket.',
    beats: ['siwa-morning', 'siwa-afternoon', 'siwa-night'], at: () => (near?.at(where) ?? where.set(-1e4, 0, -1e4)), radius: 2.6, leave: 5, repeat: true,
    actors: [], endings: {},
    update: (dt) => { if (!me.hands.item) near = nearest(); own?.update(dt); },
    run: async (s) => {
      const mz = near;
      if (!mz || s.car || me.hands.item) return null;
      let go = false;
      const off = s.prompt({ id: 'date', prompt: 'Give the donkey a date', at: () => mz.at(where) ?? where, reach: 1.9, run: () => { go = true; } });
      await s.time.until(() => go || near !== mz, 1e9);
      off();
      if (!go) return null;
      await s.borrow(async (loan) => {
        const h = mz.at(new Vector3());
        if (!h) return;
        const yaw = yawTo(me.person.position, h);
        const stand = { x: h.x - Math.sin(yaw) * 0.75, z: h.z - Math.cos(yaw) * 0.75, yaw };
        if (!(await loan.walkTo(stand, h)) || loan.left()) return;
        // On the flat of the hand, held out under its nose.
        await holdNow(me, treat, { right: 0.08, up: -0.28, forward: 0.45, pitch: 0 });
        mz.look(treat.position(new Vector3()));
        await s.time.wait(1.3);
        s.sound('chew', h);
        treat.object.visible = false;
        me.hands.detach();
        mz.eat();
        await s.time.wait(0.8);
        mz.look(null);
      });
      // Walked off with it still held out: it goes back in the pocket.
      if (held() === treat) { me.hands.detach(); treat.object.visible = false; }
      return null;
    },
    reset: () => { if (me.hands.item === treat) me.hands.detach(); treat.object.visible = false; garden.look(null); },
    dispose: () => {
      const i = sh.muzzles.indexOf(garden);
      if (i >= 0) sh.muzzles.splice(i, 1);
      own?.dispose();
      release(c);
    },
  };
};

// ---------------------------------------------------------------- pictures

/** The phone camera at the fortress top, Fatnas, the spring and the big dune's pad. */
export const pictures: MomentBuilder = async (c) => {
  const sh = shared(c);
  if (!sh.keys) {
    // No keyboard to frame with (a test without a page): nothing to do here.
    return { id: 'siwa-do-camera', title: 'Pictures', notice: '', beats: ['siwa-morning'], at: new Vector3(0, 0, -1e4), radius: 1, actors: [], endings: {}, run: async () => null, reset: () => {}, dispose: () => release(c) };
  }
  const m = cameraActivity(c, {
    spots: DO.pictures, ground: groundOf(c), keys: sh.keys, keep: c.keep,
    moment: { id: 'siwa-do-camera', title: 'Pictures', notice: 'A view worth keeping.', beats: ['siwa-morning', 'siwa-afternoon', 'siwa-night'] },
  });
  const own = m.dispose;
  return { ...m, dispose: () => { own?.(); release(c); } };
};

// ---------------------------------------------------------------- the dune thought

/**
 * The one thought the design gives the dunes (2.5): a slip face taken too slowly, the car
 * settling and rolling back down. Floating and the fortress top have no words in the design,
 * so none are added here. Once a stretch.
 */
export const thoughts: MomentBuilder = async (c) => {
  const me = c.place.actors[0];
  const toyota = (): Vehicle | null => c.place.vehicles?.find((v) => v.id === 'toyota') ?? null;
  /** Seconds since the Toyota last went up a dune with some speed; the thought is waiting to be said. */
  let run = 0;
  let had = false;
  let due = false;
  /** The big dune's top was reached this afternoon (on foot or by car), and is waiting to be said. */
  let topDue = false;
  let topHad = false;
  const where = new Vector3();
  const look = new Vector3();
  return {
    id: 'siwa-do-thoughts', title: 'Thoughts', notice: '', beats: ['siwa-afternoon', 'siwa-night'],
    at: () => where.copy(me.person.position), radius: 1, leave: Infinity, repeat: true, actors: [], endings: {},
    update: (dt) => {
      // Forward up a dune face, then rolling back: the car ran out of speed on it.
      const t = toyota();
      if (t && t.driver === me && onDunes(t.position.x, t.position.z)) {
        // Nose up a face: the sand three metres ahead stands well over the sand under the car (about 8 degrees or more).
        const rise = DUNES.height(t.position.x + Math.sin(t.yaw) * 3, t.position.z + Math.cos(t.yaw) * 3) - DUNES.height(t.position.x, t.position.z);
        run = t.speed > 2.5 && rise > 0.4 ? 3 : Math.max(0, run - dt);
        // Rolling back down it, still nose up: braking to a stop on the flat or a crest is not this.
        if (run > 0 && t.speed < -0.6 && rise > 0.4 && !had) due = true;
      } else run = 0;
      // On the big dune's top in the afternoon: the first half of the stretch is done.
      const at = t && t.driver === me ? t.position : me.person.position;
      if (!topHad && c.place.open && world(c)?.beat() === 'siwa-afternoon' && flat(at, SPOTS.dunePad) < 9) { topHad = true; topDue = true; }
    },
    run: async (s) => {
      await s.time.until(() => due || topDue, 1e9);
      if (topDue) {
        topDue = false;
        s.objective('On to the camp: down the far side and east, to the fire under the palms.');
        // "The whole oasis" is said when it is in sight. The route reaches the top heading east along the
        // crest, with the oasis off to the left: on foot the view turns out over it while he thinks; at the
        // wheel the thought waits until the car stands on the pad and he has turned the view to the north.
        const pad = SPOTS.dunePad;
        const over = (): boolean => {
          const t = toyota();
          if (!t || t.driver !== me) return true;
          c.stage.camera.getWorldDirection(look);
          return Math.abs(t.speed) < 0.6 && look.z < -0.55 && flat(t.position, pad) < 14;
        };
        await s.time.until(() => over() || flat(me.person.position, pad) > 40, 1e9);
        if (flat(me.person.position, pad) > 40) return null;
        const y = DUNES.height(pad.x, pad.z);
        const seen = s.borrow(async (loan) => {
          loan.view({ position: new Vector3(pad.x + 2.5, y + 4.2, pad.z + 3.5), target: new Vector3(pad.x - 16, y - 12, pad.z - 75), fov: 56 }, 1.6);
          await s.time.wait(5.2);
          loan.view(null, 1.4);
        });
        await s.think('The whole oasis from up here, Shali and the lake and all of it. Now the camp.');
        await seen;
        return null;
      }
      due = false;
      had = true;
      // A low face wants more run. The big dune's faces toward the oasis want another way: no run clears them.
      const t = toyota();
      const big = !!t && t.position.x > -20 && t.position.x < 96 && DUNES.height(t.position.x + Math.sin(t.yaw) * 14, t.position.z + Math.cos(t.yaw) * 14) - t.position.y > 4.5;
      await s.think(big ? 'Not up this face. Follow the poles round by the salt works and come up its back.' : 'Back down, and take it with more run.');
      return null;
    },
    reset: () => { run = 0; had = false; due = false; topDue = false; topHad = false; },
  };
};
