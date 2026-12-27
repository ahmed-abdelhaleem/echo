import { Matrix4, Vector3 } from 'three';
import { seatAt, SeatBook } from '../../open/seats';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { quiet, whenFree, Gaze } from '../shared/kit';
import { clip, flat, framed, giveRoom, groundOf, Homes, passedBy, person, release, shared, still, Touch, walk, palmAt } from './kit';
import { SPOTS } from './spots';
import { SHIFT as T } from './words';

/**
 * Design 1.3, `sea-shift`. Mina and Mahmoud, from the hotel, sit on the sea wall on their break
 * opposite the gate with the Christmas lights, working out who goes home. They know Yara from
 * the hut and ask her. Whatever she says they go on talking; nobody is told he was right. If
 * she says nothing she can sit on the wall with them (the free place beside Mahmoud).
 */
export const whoGoesHome: MomentBuilder = async (c) => {
  shared(c);
  const ground = groundOf(c);
  const mina = await person(c, 'mina', SPOTS.mina);
  const mahmoud = await person(c, 'mahmoud', SPOTS.mahmoud);
  giveRoom(c, [mina, mahmoud]);
  const seats = new SeatBook([
    seatAt('mina', SPOTS.mina.x, SPOTS.mina.z, SPOTS.mina.yaw, 'wall', ground, SPOTS.wallTop),
    seatAt('mahmoud', SPOTS.mahmoud.x, SPOTS.mahmoud.z, SPOTS.mahmoud.yaw, 'wall', ground, SPOTS.wallTop),
    seatAt('free', SPOTS.free.x, SPOTS.free.z, SPOTS.free.yaw, 'wall', ground, SPOTS.wallTop),
  ]);
  const sit = (a: typeof mina, id: string): void => { a.person.seat = seats.pose(id, ground, 'm_sit_chair_idle_relaxed_01'); };
  const homes = new Homes(c.stage.camera);
  homes.add(mina, SPOTS.mina, () => { mina.home(); mina.person.object.visible = true; sit(mina, 'mina'); });
  homes.add(mahmoud, SPOTS.mahmoud, () => { mahmoud.home(); sit(mahmoud, 'mahmoud'); });
  sit(mina, 'mina');
  sit(mahmoud, 'mahmoud');
  const gaze = new Gaze();
  gaze.set(mina, mahmoud);
  gaze.set(mahmoud, mina);
  const shoulder = new Touch(mahmoud);
  const m = new Matrix4();
  const where = new Vector3(SPOTS.mahmoud.x, 0, (SPOTS.mina.z + SPOTS.mahmoud.z) / 2);
  const me = c.place.actors[0];
  let talk = 0;
  let line = 0;
  let inside = false;

  /** One more line between them, whoever is listening. */
  const chat = (s: MomentStage): void => {
    const a = line % 2 === 0 ? mina : mahmoud;
    const b = a === mina ? mahmoud : mina;
    a.person.play(clip(a, 'talk'), { upperBody: true, fade: 0.4 });
    b.person.play(clip(b, 'listen'), { upperBody: true, fade: 0.4 });
    quiet(s.say(a, a === mina ? 'Mina' : 'Mahmoud', T.talk[line % T.talk.length]));
    line++;
  };

  const story = async (s: MomentStage): Promise<string> => {
    const p = s.player;
    const passed = passedBy(s, () => where, 8, 14);
    // They are already at it as she comes along the Mamsha.
    await s.time.until(() => s.distance(where) < 10 || passed(), 60);
    if (passed()) return 'passed';
    chat(s);
    await s.time.wait(3);
    if (!(await whenFree(s, () => where, 16))) return 'passed';
    gaze.set(mahmoud, p);
    mahmoud.person.play(clip(mahmoud, 'talk'), { upperBody: true, fade: 0.3 });
    await s.say(mahmoud, 'Mahmoud', T.mahmoud);
    gaze.set(mina, p);
    await s.say(mina, 'Mina', T.mina);
    let sat = false;
    const off = s.prompt({ id: 'sit', prompt: T.sit, at: new Vector3(SPOTS.free.x, ground(SPOTS.free.x, SPOTS.free.z) + 0.5, SPOTS.free.z), reach: 1.6, run: () => { sat = true; } });
    const said = await s.offer([
      { id: 'home', label: `"${T.replies.home}"` },
      { id: 'sister', label: `"${T.replies.sister}"` },
      { id: 'ask', label: `"${T.replies.ask}"` },
    ], () => sat || passed());
    off();
    gaze.set(mina, mahmoud);
    gaze.set(mahmoud, mina);
    const unframe = said ? framed(c, s, [mina, mahmoud]) : null;
    try {
      if (said === 'home') {
        mina.person.play(clip(mina, 'accept'), { upperBody: true, fade: 0.3 });
        // Mahmoud's hand on his shoulder, a moment, and they talk on.
        const sh = new Vector3();
        await shoulder.lay('R', () => { mina.person.bone('Bip01_L_UpperArm').getWorldPosition(sh); return palmAt(m, sh.setY(sh.y + 0.04), new Vector3(0, 0, -1), new Vector3(0, -1, 0)); }, new Vector3(0, 1, 0)).catch(() => {});
        await s.time.wait(1.6);
        await shoulder.lift(new Vector3(0, 1, 0));
        // Then they talk on, a line or two, before the camera goes back to her.
        await s.time.wait(0.8);
        chat(s);
        await s.time.wait(3.2);
        return 'home';
      }
      if (said === 'sister') {
        mahmoud.person.nod();
        await s.time.wait(1.2);
        chat(s);
        await s.time.wait(3.4);
        return 'sister';
      }
      if (said === 'ask') {
        // Mina goes in at the gate to ask, and comes back with her answer.
        mina.person.seat = null;
        mina.person.place(SPOTS.mina.x - 0.5, SPOTS.mina.z, SPOTS.mina.yaw);
        await walk(c, mina, { x: SPOTS.gate.x + 0.6, z: SPOTS.gate.z, yaw: -Math.PI / 2 }, 1.4);
        inside = true;
        mina.person.object.visible = false;
        await s.time.wait(14);
        inside = false;
        mina.person.object.visible = true;
        await walk(c, mina, { x: SPOTS.mina.x - 0.5, z: SPOTS.mina.z, yaw: Math.PI / 2 }, 1.4);
        gaze.set(mina, p.person.position.distanceTo(mina.person.position) < 12 ? p : mahmoud);
        await s.say(mina, 'Mina', T.nadia);
        sit(mina, 'mina');
        gaze.set(mina, mahmoud);
        await s.time.wait(2);
        chat(s);
        return 'ask';
      }
    } finally { await unframe?.(); }
    if (!sat) return 'passed';
    // She sits with them; they talk on until she gets up.
    await s.borrow(async (loan) => {
      const seat = seats.get('free')!;
      if (!(await loan.walkTo({ x: seat.x - 0.5, z: seat.z, yaw: seat.yaw }, new Vector3(seat.x, seat.y, seat.z)))) return;
      p.person.seat = seats.pose('free', ground, clip(p, 'sitIdle'));
      try {
        while (!loan.left()) {
          await s.time.run(5, () => {});
          if (!loan.left()) chat(s);
        }
      } finally {
        if (p.person.seat) { p.person.place(seat.x - 0.5, seat.z, seat.yaw); p.person.seat = null; }
      }
    });
    return 'sat';
  };

  return {
    id: 'sea-shift', title: T.title, notice: T.notice, beats: ['sea-night'],
    at: where, radius: 12, leave: 50, actors: [mina, mahmoud], endings: T.endings,
    run: async (s) => {
      await homes.ready(s);
      try { return await story(s); } finally { shoulder.clear(); }
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      shoulder.update();
      // Small gestures while they talk among themselves, nobody near.
      talk += dt;
      if (talk > 6 && !inside && flat(me.person.position, where) > 10) {
        talk = 0;
        const a = line++ % 2 === 0 ? mina : mahmoud;
        if (a.person.seat) a.person.play(clip(a, 'talk'), { upperBody: true, fade: 0.5 });
      }
    },
    reset: () => {
      gaze.set(mina, mahmoud);
      gaze.set(mahmoud, mina);
      shoulder.clear();
      inside = false;
      still(mina);
      still(mahmoud);
      homes.later(mina);
      homes.later(mahmoud);
    },
    dispose: () => release(c),
  };
};
