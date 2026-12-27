import { BoxGeometry, CylinderGeometry, Vector3 } from 'three';
import { seatAt, SeatBook } from '../../open/seats';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { quiet, Gaze } from '../shared/kit';
import { Alongside, flat, giveRoom, groundOf, Homes, person, prop, release, shared, still, teaGlass, walk } from './kit';
import { SPOTS } from './spots';
import { THREAD } from './words';

/**
 * The thread of the night: Baba at his table on the harbour ahwa's terrace, a glass of tea and
 * a game of tawla going on round him. Yara does not go in (it is the men's café): at the edge of
 * the terrace she calls him; he gets up and walks home beside her at her pace, a few words on
 * the way, for as long as she goes that way. If she turns off, he says so and goes on alone.
 */
export const homeWithBaba: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const baba = await person(c, 'baba', { x: SPOTS.babaTable.x, z: SPOTS.babaTable.z, yaw: SPOTS.babaTable.yaw });
  giveRoom(c, [baba]);
  // His chair and the small table with his glass on it.
  const seats = new SeatBook([seatAt('baba', SPOTS.babaTable.x, SPOTS.babaTable.z, SPOTS.babaTable.yaw, 'chair', ground)]);
  const seat = seats.get('baba')!;
  const fx = Math.sin(seat.yaw);
  const fz = Math.cos(seat.yaw);
  const tableAt = { x: seat.x + fx * 0.7, z: seat.z + fz * 0.7 };
  const p = sh.props;
  const table = p.solid([
    p.part(new CylinderGeometry(0.32, 0.32, 0.03, 16), 0xe8e4da, 0, 0.71), p.part(new CylinderGeometry(0.03, 0.03, 0.7, 8), 0x8a8a8a, 0, 0.35),
    p.part(new CylinderGeometry(0.2, 0.2, 0.02, 12), 0x8a8a8a, 0, 0.01),
  ]);
  table.position.set(tableAt.x, ground(tableAt.x, tableAt.z), tableAt.z);
  // A white plastic chair under him.
  const chair = p.solid([
    p.part(new BoxGeometry(0.46, 0.04, 0.44), 0xf0efe8, 0, 0.44), p.part(new BoxGeometry(0.46, 0.42, 0.04), 0xf0efe8, 0, 0.66, -0.22, -0.12),
    ...[[-0.2, -0.19], [0.2, -0.19], [-0.2, 0.19], [0.2, 0.19]].map(([x, z]) => p.part(new BoxGeometry(0.035, 0.44, 0.035), 0xe8e6de, x, 0.22, z)),
  ]);
  chair.position.set(seat.x, ground(seat.x, seat.z), seat.z);
  chair.rotation.y = seat.yaw;
  c.place.scene.add(table, chair);
  c.place.world.box('baba table', tableAt.x, tableAt.z, 0.6, 0.6, { y1: ground(tableAt.x, tableAt.z) + 0.75 });
  prop(c.place.scene, teaGlass(p), tableAt.x - 0.1, ground(tableAt.x, tableAt.z) + 0.725, tableAt.z + 0.05);
  const sitDown = (): void => { baba.person.seat = seats.pose('baba', ground, 'm_sit_chair_idle_relaxed_01'); };
  sitDown();
  const homes = new Homes(c.stage.camera);
  homes.add(baba, SPOTS.babaTable, () => { baba.home(); sitDown(); });
  const along = new Alongside(c, baba);
  // He crosses the Corniche with her.
  along.kerb = false;
  const gaze = new Gaze();
  const edge = new Vector3(SPOTS.terrace.x, 0, SPOTS.terrace.z);
  const door = new Vector3(SPOTS.home.x, 0, SPOTS.home.z);
  let walking = false;
  let alone = false;
  let sip = 6;

  const story = async (s: MomentStage): Promise<string | null> => {
    const pl = s.player;
    let called = false;
    // From wherever she comes to the terrace (the plaza is north of it, the quay east, the Mamsha south): anywhere she can see him from.
    const head = new Vector3();
    const front = new Vector3();
    const look = new Vector3();
    // Close to his table (within 7 m, however she stands) the call is at hand: it is put just in
    // front of her look, so she need not turn round to him first. (The game offers only what is
    // in front of the camera; a call is a voice, not a thing to face.) Further off, it is on him.
    const near = (): boolean => flat(pl.person.position, seat) < 7;
    const at = (): Vector3 => {
      if (!near()) return baba.person.headPosition(head);
      c.stage.camera.getWorldDirection(look);
      const l = Math.hypot(look.x, look.z) || 1;
      return front.set(pl.person.position.x + (look.x / l) * 0.8, pl.person.position.y + 1.4, pl.person.position.z + (look.z / l) * 0.8);
    };
    const off = s.prompt({ id: 'call', prompt: THREAD.call.prompt, at, reach: 9.5, run: () => { called = true; } });
    // He is one man among the tables: a quiet marker over him until she has called.
    s.mark(() => baba.person.headPosition(head));
    // He sees her come: looks up from the game to her, lifts his chin and says her name.
    let seen = false;
    await s.time.until(() => {
      if (!seen && flat(pl.person.position, seat) < 6.5) {
        seen = true;
        gaze.set(baba, pl);
        baba.person.nod();
        if (s.quiet) quiet(s.say(baba, 'Baba', THREAD.call.sees));
      } else if (seen && flat(pl.person.position, seat) > 12) {
        // She went on by: back to the game, and he will see her again if she comes back.
        seen = false;
        gaze.set(baba, null);
      }
      return called;
    }, 1e9);
    s.mark(null);
    off();
    await s.say(pl, 'Yara', THREAD.call.yara);
    gaze.set(baba, pl);
    baba.person.wave('R');
    await s.time.wait(0.8);
    // Up from his chair, and out across the terrace to her.
    baba.person.place(seat.x + fx * 0.45, seat.z + fz * 0.45, seat.yaw);
    baba.person.seat = null;
    quiet(s.say(baba, 'Baba', THREAD.call.baba));
    await s.time.wait(0.9);
    // To her, wherever she called from: a step short of her, on the open ground between the tables.
    const from = { x: seat.x + fx * 0.45, z: seat.z + fz * 0.45 };
    const her = pl.person.position;
    const gap = Math.max(flat(from, her), 0.01);
    if (gap > 1.6) await walk(c, baba, { x: her.x + ((from.x - her.x) / gap) * 1.1, z: her.z + ((from.z - her.z) / gap) * 1.1 }, 1.5);
    walking = true;
    along.start(-1);
    s.objective(THREAD.objective.home);
    // The way is hers to choose; home is marked, quietly, over the door.
    s.mark(new Vector3(door.x, ground(door.x, door.z) + 2.2, door.z));
    // Home together; a word now and then; if she goes another way for long, he goes on alone.
    let off2 = 0;
    let said = 0;
    let t = 0;
    let best = flat(pl.person.position, door);
    for (;;) {
      await s.time.run(0.5, (_k, dt) => { t += dt; });
      const d = flat(pl.person.position, door);
      if (d < 9) return 'walked';
      // Generous: the lane's far end, a glass handed back, a look at the sea are all still the way home.
      if (d < best - 0.5) { best = d; off2 = 0; } else if (d > best + 12) off2 += 0.5;
      if (off2 > 20 || d > best + 40) {
        along.stop();
        await s.say(baba, 'Baba', THREAD.leftBehind);
        alone = true;
        s.objective(THREAD.objective.alone);
        return 'part';
      }
      if (t > 14 + said * 22 && said < THREAD.homeward.length && s.quiet) quiet(s.say(baba, 'Baba', THREAD.homeward[said++]));
    }
  };

  return {
    id: 'sea-home', title: 'Home with Baba', notice: 'Baba is at his table on the harbour ahwa\'s terrace.', beats: ['sea-night'],
    at: () => (walking ? baba.person.position : edge), radius: 14,
    get leave() { return walking ? Infinity : 30; },
    actors: [baba], endings: { walked: THREAD.endings.walked, part: THREAD.endings.part },
    run: async (s) => {
      await homes.ready(s);
      try { return await story(s); } finally { gaze.clear(); }
    },
    update: (dt) => {
      homes.update();
      along.update(dt);
      gaze.update();
      // He goes on home by himself.
      if (alone && !baba.walker.busy && flat(baba.person.position, door) > 2) void walk(c, baba, { x: SPOTS.home.x, z: SPOTS.home.z - 1.4 }, 1.3);
      // At his table: a sip now and then, his eyes on the game at the next table.
      sip -= dt;
      if (sip <= 0 && !walking && baba.person.seat) { sip = 11; baba.person.nod(); }

    },
    reset: () => {
      along.stop();
      gaze.clear();
      walking = false;
      alone = false;
      still(baba);
      homes.later(baba);
    },
    dispose: () => release(c),
  };
};
