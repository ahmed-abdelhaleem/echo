import { Vector3 } from 'three';
import type { Person } from '../../character/person';
import type { SeatSpot } from '../../open/seats';
import { standFor } from '../../open/seat-pose';
import { PITCH } from '../../places/siwa/plan';
import type { SiwaWorld } from '../../places/siwa';
import type { BeatId } from '../../play/beats';
import type { Moment, MomentBuilder } from '../../play/moment';
import { ballActivity } from '../shared/ball';
import type { StoryContext } from '../shared/kit';
import { groundOf } from './kit';

/*
 * More to do in Siwa, as often as one likes and never told back: a seat wherever there is one
 * (the square's benches, the tea houses' chairs, the rim of the palm bed, the spring's wall),
 * and the boys' football on the pitch behind the house.
 */

const world = (c: StoryContext): SiwaWorld | null => (c.place.scene.userData.siwa as SiwaWorld | undefined) ?? null;

/** Seated clips; a different one each time he sits. */
const CLIPS = ['m_sit_chair_idle_relaxed_01', 'm_sit_chair_idle_neutral_01', 'm_sit_chair_idle_look_around'] as const;

/** What crosses his mind once he has sat a while, by where the seat is. Plain, his own, nothing graded. */
const THOUGHTS: readonly { near: { x: number; z: number; r: number }; beats: readonly BeatId[]; lines: readonly string[] }[] = [
  { near: { x: 128, z: 100, r: 14 }, beats: ['siwa-morning', 'siwa-afternoon'], lines: ['The spring comes up warm. In December that is the only warm thing before noon.', 'You can see every stone on the bottom, and it is deeper than two men.'] },
  { near: { x: 128, z: 100, r: 14 }, beats: ['siwa-night'], lines: ['The water is warmer than the air now. It steams a little.'] },
  { near: { x: 2, z: -28, r: 30 }, beats: ['siwa-morning'], lines: ['Shali has the sun before the square does.', 'Somebody is frying falafel and somebody is burning palm wood. Morning.'] },
  { near: { x: 2, z: -28, r: 30 }, beats: ['siwa-afternoon'], lines: ['Half the town crosses this square before sunset. The other half is watching them do it.', 'The old walls go the colour of dates at this hour.'] },
  { near: { x: 2, z: -28, r: 30 }, beats: ['siwa-night'], lines: ['Three lamps and a television somewhere. The square keeps its voice down at night.'] },
  { near: { x: 60, z: 4, r: 90 }, beats: ['siwa-morning', 'siwa-afternoon', 'siwa-night'], lines: ['A cart, a tuk-tuk, a cart. Nobody here is late for anything.'] },
];

function thoughtFor(beat: BeatId, x: number, z: number, n: number): string | null {
  const here = THOUGHTS.find((t) => t.beats.includes(beat) && Math.hypot(t.near.x - x, t.near.z - z) < t.near.r);
  return here ? here.lines[n % here.lines.length] : null;
}

/**
 * Somewhere to sit: whichever free seat is nearest can be sat on with E. He walks to it, turns
 * and sits back; the view settles low over his shoulder; moving gets him up at once.
 */
export const sit: MomentBuilder = async (c) => {
  const ground = groundOf(c);
  const me = c.place.actors[0];
  const player = (): Person => me.person;
  let seat: SeatSpot | null = null;
  let since = 1;
  let count = 0;
  let beat: BeatId = 'siwa-morning';
  const where = new Vector3();
  /** The seat being walked to or sat on, whatever is nearest meanwhile. */
  let mineNow: SeatSpot | null = null;
  // With no free seat about, or his hands or the car in use, this is nowhere: placed at his own
  // feet with its usual reach, it would begin and end again on every frame. So it has no reach
  // then (nothing comes within -1 m) and lies under his feet, below the ground the map and the
  // journal show (they leave out what is under y -10), but still on the sheet for the tools.
  const target = (): SeatSpot | null => mineNow ?? (me.hands.item ? null : seat);
  const at = (): Vector3 => {
    const it = target();
    return it ? where.set(it.x, it.y, it.z) : where.set(player().position.x, -100, player().position.z);
  };
  const m: Moment = {
    id: 'siwa-do-sit', title: 'Somewhere to sit', notice: 'A bench, a chair outside the tea house, the rim of the spring.',
    beats: ['siwa-morning', 'siwa-afternoon', 'siwa-night'], at, get radius() { return target() ? 2.2 : -1; }, leave: 4, repeat: true, actors: [], endings: {},
    update: (dt) => {
      // Looked up a few times a second, and never while sitting.
      since += dt;
      beat = world(c)?.beat?.() ?? beat;
      if (since < 0.25 || player().seated > 0) return;
      since = 0;
      const p = player().position;
      seat = world(c)?.seats?.near(p.x, p.z, 2.4)[0] ?? null;
    },
    run: async (s) => {
      const mine = seat;
      const book = world(c)?.seats;
      if (!mine || !book || me.hands.item) return null;
      if (s.car) { await s.time.until(() => !s.car || seat !== mine, 1e9); return null; }
      let go = false;
      const spot = new Vector3(mine.x, mine.y, mine.z);
      const off = s.prompt({ id: 'sit', prompt: 'Sit down', at: () => spot, reach: 1.8, run: () => { go = true; } });
      await s.time.until(() => go || seat !== mine || s.distance(where.set(mine.x, 0, mine.z)) > 3, 1e9);
      off();
      if (!go) return null;
      if (!book.take(mine.id, 'omar')) { seat = null; since = -2; return null; }
      mineNow = mine;
      try {
        await s.borrow(async (loan) => {
          const p = player();
          const stand = standFor(mine);
          if (!(await loan.walkTo(stand, spot)) || loan.left()) return;
          const pose = book.pose(mine.id, ground, CLIPS[count % CLIPS.length]);
          const fx = Math.sin(mine.yaw);
          const fz = Math.cos(mine.yaw);
          const n = count++;
          try {
            p.seat = pose;
            s.sound('cloth', pose.hip);
            await s.time.wait(1.2);
            // Behind and beside the shoulder, low, so the square or the water fills the picture.
            const side = n % 2 ? 1 : -1;
            loan.view({
              position: new Vector3(pose.hip.x - fx * 2.3 - fz * side * 1.1, pose.hip.y + 0.85, pose.hip.z - fz * 2.3 + fx * side * 1.1),
              target: new Vector3(pose.hip.x + fx * 30, pose.hip.y + 0.9, pose.hip.z + fz * 30), fov: 44,
            }, 2.6);
            let t = 0;
            let next = 6;
            let thought = 14;
            let said = 0;
            const look = new Vector3();
            while (!loan.left()) {
              await s.time.run(1 / 30, (_k, dt) => { t += dt; });
              if (t > next) {
                next = t + 7 + ((t * 13.7) % 6);
                const a = mine.yaw + Math.sin(t * 0.71);
                look.set(pose.hip.x + Math.sin(a) * 12, pose.hip.y + 0.6 + Math.sin(t * 0.37) * 1.4, pose.hip.z + Math.cos(a) * 12);
                p.lookTarget = Math.floor(t) % 3 === 0 ? null : look;
              }
              if (t > thought) {
                thought = t + 60;
                const line = thoughtFor(beat, mine.x, mine.z, n + said++);
                if (line) void s.think(line).catch(() => {});
              }
            }
          } finally {
            p.lookTarget = null;
            if (p.seat === pose || p.seated > 0) {
              p.place(stand.x, stand.z, mine.yaw);
              p.seat = null;
            }
            loan.view(null);
          }
          await s.time.wait(0.5);
        });
      } finally { mineNow = null; book.leave(mine.id, 'omar'); }
      return null;
    },
    reset: () => { mineNow = null; if (seat) world(c)?.seats?.leave(seat.id, 'omar'); seat = null; },
  };
  return m;
};

/** The boys' ball on the pitch behind the house: walk into it to dribble, E lines up and shoots at the netted goal. */
export const football: MomentBuilder = async (c) => ballActivity(c, {
  area: PITCH.area,
  goal: PITCH.goal,
  ponds: [], home: PITCH.home, ground: groundOf(c),
  moment: { id: 'siwa-do-football', title: 'A ball on the pitch', notice: 'Somebody left a football behind the house.', beats: ['siwa-morning', 'siwa-afternoon'] },
});
