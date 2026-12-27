import { Vector3 } from 'three';
import type { Person, Seat as Pose } from '../character/person';
import { seatPose as seatPoseOn, standFor } from '../open/seat-pose';
import { townspeople } from '../places/town-life';
import { groundAt } from '../places/town-plan';
import { reserveSeat, SEATS, type Seat } from '../places/town-seats';
import type { BeatId } from '../play/beats';
import type { Loan, Moment, MomentStage } from '../play/moment';
import type { StoryContext } from './common';

/** The nearest seat nobody is on, within `reach` metres; pianos have their own moment. */
export function nearestSeat(x: number, z: number, taken: (s: Seat) => boolean, reach = 2.4, seats = SEATS): Seat | null {
  let best: Seat | null = null;
  let d = reach * reach;
  for (const s of seats) {
    if (s.kind === 'piano') continue;
    const e = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (e < d && !taken(s)) { d = e; best = s; }
  }
  return best;
}

export { standFor };

/** A seated pose that fits the furniture, feet on Harbor's ground. The working is open/seat-pose's. */
export const seatPose = (s: { x: number; y: number; z: number; yaw: number; kind: Seat['kind'] }, clip: string, fade = 1.1): Pose => seatPoseOn(s, clip, fade, groundAt);

/** Somebody from town is sitting there already. */
export function occupied(s: Seat): boolean {
  for (const t of townspeople()) {
    const seat = t.person.seat;
    if (seat && Math.abs(seat.hip.x - s.x) < 0.4 && Math.abs(seat.hip.z - s.z) < 0.4) return true;
  }
  return false;
}

/** Calm views for each part of town, a thought now and then. Mostly nothing is said. */
const THOUGHTS: { near: { x: number; z: number; r: number }; beats: BeatId[]; lines: string[] }[] = [
  { near: { x: -5, z: 60, r: 120 }, beats: ['afternoon'], lines: ['The water keeps arriving and never quite gets here.', 'Somebody on a boat is having a better day than they think.'] },
  { near: { x: -5, z: 60, r: 120 }, beats: ['evening', 'late'], lines: ['The lights on the water move more than the water does.', 'I could stay here. Nobody needs me for a while.'] },
  { near: { x: 28, z: 28, r: 12 }, beats: ['afternoon', 'evening', 'late'], lines: ['The fountain says the same thing over and over. It is nice anyway.'] },
  { near: { x: -28, z: 28, r: 30 }, beats: ['afternoon', 'evening', 'late'], lines: ['Grass smells different when you sit still long enough.', 'A dog somewhere is very pleased about something.'] },
  { near: { x: 44, z: 14, r: 12 }, beats: ['afternoon', 'evening', 'late'], lines: ['Everyone here is half listening to somebody else.'] },
];

export function thoughtFor(beat: BeatId, x: number, z: number, n: number): string | null {
  const all = THOUGHTS.filter((t) => t.beats.includes(beat) && Math.hypot(t.near.x - x, t.near.z - z) < t.near.r);
  if (!all.length) return null;
  const lines = all.flatMap((t) => t.lines);
  return lines[n % lines.length];
}

/** Gentle seated clips: Noor settles differently each time, never the same twice running. */
const CLIPS = ['f_sit_chair_idle_relaxed_01', 'f_sit_chair_idle_neutral_01', 'f_sit_chair_idle_look_around'];

/**
 * Sit on a seat with the borrowed body until the player moves: walk up, turn, sit back,
 * let the camera settle on the view, look about now and then. Moving gets up at once.
 * Shared by the bench moment and anything else with a seat.
 */
export async function sitOn(s: MomentStage, loan: Loan, seat: Seat, opts: { beat: () => BeatId; count: number; settle?: (p: Person) => void; view?: boolean } ): Promise<void> {
  const p = s.player.person;
  const stand = standFor(seat);
  if (!(await loan.walkTo(stand, new Vector3(seat.x, seat.y, seat.z)))) return;
  if (loan.left()) return;
  const fx = Math.sin(seat.yaw);
  const fz = Math.cos(seat.yaw);
  const pose = seatPose(seat, CLIPS[opts.count % CLIPS.length]);
  const look = new Vector3();
  const shot = { position: new Vector3(), target: new Vector3(), fov: 44 };
  try {
    p.seat = pose;
    s.sound('cloth', pose.hip);
    await s.time.wait(1.2);
    if (opts.view !== false) {
      // Behind and beside the shoulder, low, so the horizon or the square fills the picture.
      const side = opts.count % 2 ? 1 : -1;
      shot.position.set(pose.hip.x - fx * 2.3 - fz * side * 1.1, pose.hip.y + 0.85, pose.hip.z - fz * 2.3 + fx * side * 1.1);
      shot.target.set(pose.hip.x + fx * 30, pose.hip.y + 0.9, pose.hip.z + fz * 30);
      loan.view(shot, 2.6);
    }
    opts.settle?.(p);
    // Every so often the gaze drifts somewhere; a thought comes once in a long while.
    let t = 0;
    let next = 6;
    let thought = 24;
    let said = 0;
    p.lookStrength = 0.8;
    while (!loan.left()) {
      await s.time.run(1 / 30, (_k, dt) => { t += dt; });
      if (t > next) {
        next = t + 7 + ((t * 13.7) % 6);
        const a = seat.yaw + Math.sin(t * 0.71) * 1.0;
        look.set(pose.hip.x + Math.sin(a) * 12, pose.hip.y + 0.6 + Math.sin(t * 0.37) * 1.4, pose.hip.z + Math.cos(a) * 12);
        p.lookTarget = (Math.floor(t) % 3) === 0 ? null : look;
      }
      if (t > thought) {
        thought = t + 70;
        const line = thoughtFor(opts.beat(), seat.x, seat.z, opts.count + said++);
        if (line) void s.think(line).catch(() => {});
      }
    }
  } finally {
    // Up the way people get up: to the spot in front, the seat let go of.
    p.lookTarget = null;
    p.lookStrength = 1;
    if (p.seat === pose || p.seated > 0) {
      p.place(stand.x, stand.z, seat.yaw);
      p.seat = null;
    }
    loan.view(null);
  }
  await s.time.wait(0.6);
}

/** One moment that follows the player around: whichever free seat is nearest can be sat on. */
export function sit(c: StoryContext, beat: () => BeatId): Moment {
  const player = (): Person => c.place.actors[0].person;
  let seat: Seat | null = null;
  let since = 1;
  let count = 0;
  const where = new Vector3();
  const at = (): Vector3 => (seat ? where.set(seat.x, seat.y, seat.z) : player().position);
  return {
    id: 'do-sit', title: 'Somewhere to sit', notice: 'Benches, chairs, a step in the sun.', beats: ['afternoon', 'evening', 'late'],
    at, radius: 2.2, leave: 4, repeat: true, actors: [], endings: {},
    update: (dt) => {
      // Looked up a few times a second, and never while sitting.
      since += dt;
      if (since < 0.25 || player().seated > 0) return;
      since = 0;
      const p = player().position;
      seat = nearestSeat(p.x, p.z, occupied);
    },
    run: async (s) => {
      const mine = seat;
      if (!mine || s.car) return null;
      let go = false;
      const off = s.prompt({ id: 'sit', prompt: 'Sit down', at: () => where.set(mine.x, mine.y, mine.z), reach: 1.8, run: () => { go = true; } });
      await s.time.until(() => go || seat !== mine || s.distance(where.set(mine.x, 0, mine.z)) > 3, 1e9);
      off();
      if (!go) return null;
      reserveSeat(mine.id, true);
      try { await s.borrow((loan) => sitOn(s, loan, mine, { beat, count: count++ })); } finally { reserveSeat(mine.id, false); }
      return null;
    },
    reset: () => { seat = null; },
  };
}
