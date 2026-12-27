import { Vector3 } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import { SEATS } from '../places/town-seats';
import type { MomentBuilder } from '../play/moment';
import { fromSeason, someone } from './common';
import type { Actor } from '../places/place';
import { crowdGivesWay, Errand, goneWhenUnseen, hideFar, lookAt, looksAt, quiet, sitOn, standUp } from './season-kit';

const ID = 'couple';
/** The corner table of the café terrace, a little apart from the rest. */
const HIS = SEATS.find((s) => s.id === 'terrace-3w')!;
const HERS = SEATS.find((s) => s.id === 'terrace-3e')!;
/** The way they go afterwards: out of the corner and up the pavement of Ferry Street, still talking. */
const AWAY = [{ x: 55.4, z: 10 }, { x: 55.4, z: 0 }, { x: 55.4, z: -37 }];

const QUIET: [who: 0 | 1, text: string][] = [
  [1, "I'm not angry. I'm just tired of saying it."],
  [0, 'I know.'],
  [1, 'Do you?'],
  [0, 'I can be home earlier. Properly, not just saying it.'],
  [1, 'Okay.'],
  [0, 'Okay as in okay, or okay as in we will see?'],
  [1, "We'll see. That's not nothing."],
];

/** Vignette 7: a couple at the next table in the middle of something quiet and hard. */
export const couple: MomentBuilder = async (c) => {
  keepOutOfCrowd('passerby', 'town_b');
  const daniel = await someone(c, 'passerby', { x: HIS.x - 0.5, z: HIS.z, yaw: HIS.yaw });
  const leyla = await someone(c, 'town_b', { x: HERS.x + 0.5, z: HERS.z, yaw: HERS.yaw });
  const two = [daniel, leyla];
  const middle = new Vector3((HIS.x + HERS.x) / 2, 1.1, HIS.z);
  const head = new Vector3();
  let errands: Errand[] = [];
  let player: Actor | null = null;
  const who = (): Actor | null => player;
  crowdGivesWay(two);

  const home = (): void => {
    errands = [];
    player = null;
    daniel.home();
    leyla.home();
    sitOn(daniel.person, HIS, 'm_sit_table_idle_neutral_01', 0.01);
    sitOn(leyla.person, HERS, 'f_sit_chair_idle_neutral_01', 0.01);
    lookAt(daniel.person, leyla.person.headPosition(head));
  };
  home();

  return {
    id: ID, title: 'The couple on the terrace', notice: 'Two people at the corner table of the café, talking quietly. Not a fight.',
    beats: ['afternoon'], at: middle, radius: 13, leave: 80, actors: two,
    endings: {
      away: fromSeason(7, 1, 'You looked away', 'You eat your lunch and watch the street instead.'),
      watched: fromSeason(7, 2, 'You watched them', 'Nothing is resolved while you are there. They leave before you do, still talking.'),
      planned: fromSeason(7, 3, 'You thought about something else', 'You plan your afternoon. It works.'),
    },
    run: async (s) => {
      player = s.player;
      const me = s.player.person;
      await s.time.until(() => s.distance(middle) < 9, 60);
      if (s.distance(middle) >= 9) return null;
      quiet(s.think('She looks like someone who cried this morning. They are not fighting. It is quieter than that.'));
      // Sitting is the town's own: any free seat. Sat at a table, there is the menu.
      let planned = false;
      let asked = false;
      let asking: Promise<string | null> | null = null;
      // Where the player stands and looks, second by second, while near.
      let near = 0;
      let watching = 0;
      let line = 0;
      let next = 3;
      for (let t = 0; near < 50; t += 0.1) {
        await s.time.wait(0.1);
        const d = s.distance(middle);
        if (d > 16) break;
        if (d > 14) continue;
        near += 0.1;
        if (!asked && me.seat && near > 4) {
          asked = true;
          asking = s.offer([{ id: 'planned', label: 'Think about the rest of the afternoon instead.' }], () => near >= 50 || s.distance(middle) > 14);
          quiet(asking.then(async (r) => { if (r) { planned = true; await s.think('Soup. Then the post office, the bakery, and nothing at all till dinner.'); } }));
        }
        if (looksAt(c.stage.camera, middle, 20)) watching += 0.1;
        if (t > next && line < QUIET.length) {
          const [who, text] = QUIET[line++];
          const a = two[who];
          lookAt(a.person, two[1 - who].person.headPosition(head));
          // Only close by is any of it heard.
          if (d < 7) quiet(s.say(a, who ? 'Leyla' : 'Daniel', text));
          next = t + 5 + (line % 3) * 2;
        }
      }
      if (near < 12) return null;
      if (asking) await Promise.race([asking, s.time.wait(0.1)]);
      const ending = planned ? 'planned' : watching / near > 0.4 ? 'watched' : 'away';
      // They go, still talking, whatever the player did.
      for (const [a, seat] of [[daniel, HIS], [leyla, HERS]] as const) { standUp(a.person, seat); lookAt(a.person, null); }
      await s.time.wait(1.2);
      errands = [new Errand(daniel, AWAY, 1.1, who), new Errand(leyla, AWAY.map((p) => ({ x: p.x + 0.65, z: p.z + 0.8 })), 1.1, who)];
      return ending;
    },
    update: (dt) => {
      // Up Ferry Street and on out of town, once nobody is looking.
      for (const e of errands) { e.update(dt); if (e.done) goneWhenUnseen(c.stage.camera, e.a); }
      hideFar(c.stage.camera.position, two);
    },
    reset: home,
  };
};
