import { BoxGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Vector3 } from 'three';
import { FINGERS } from '../character/hands';
import type { Person } from '../character/person';
import { groundAt } from '../places/town-plan';
import { PIANO, reserveSeat, SEATS } from '../places/town-seats';
import type { Actor } from '../places/place';
import type { Loan, Moment, MomentStage } from '../play/moment';
import { someone, type StoryContext } from './common';
import { showKeyHelp, type KeyHelp } from '../ui/hints';
import { keys } from './do-keys';
import { seatPose, standFor } from './do-sit';

/** Keys of the keyboard and the notes they play, piano-1..8, low to high. */
/** F is how to get up, so the fifth note is R (or 5); the number row plays all eight. */
export const NOTE_KEYS: Record<string, number> = {
  Digit1: 1, Digit2: 2, Digit3: 3, KeyE: 4, KeyR: 5, ArrowLeft: 6, ArrowDown: 7, ArrowUp: 8,
  Digit4: 4, Digit5: 5, Digit6: 6, Digit7: 7, Digit8: 8,
};
/** The keys for playing, in the hint line while seated. */
export const PIANO_HELP: KeyHelp = {
  keys: ['1 – 8', 'play notes, → a little phrase. Moving gets up too.'],
  touch: ['', 'Walk to get up.'],
  pad: ['', 'Move to get up.'],
};
/** Small phrases for the right arrow, answering whatever was played last. */
export function phrase(last: number): number[] {
  if (last >= 6) return [last, last - 2, last - 1, last - 3];
  if (last <= 2) return [last, last + 2, last + 4, last + 2];
  return [last, last + 1, last + 3, last + 5].map((n) => Math.min(n, 8));
}

const SEAT = SEATS.find((s) => s.id === 'piano')!;
const FLOOR = groundAt(PIANO.x, PIANO.z);
const KEY_TOP = FLOOR + 0.778;
const KEY_Z = PIANO.z + 0.45;
const WHITE = 21;
const KEY_W = 1.24 / WHITE;
/** World x of note n on the keyboard: the eight notes sit in the middle, a hand's span each side. */
export const noteX = (n: number): number => PIANO.x - 0.36 + (n - 1) * KEY_W * 1.5;

/** The street piano: sit, play with 1 to 8 (or 1 2 3, E, R and the arrows), F to get up; people may stop to listen. */
export function piano(c: StoryContext, listeners: [Actor & { home: () => void }, Actor & { home: () => void }]): Moment {
  // Our own white keys over the painted keyboard, so they can go down.
  const ivory = new MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.35 });
  const board = new InstancedMesh(new BoxGeometry(KEY_W - 0.003, 0.02, 0.15), ivory, WHITE);
  const m = new Matrix4();
  const down = new Float32Array(WHITE);
  const setKey = (i: number): void => { board.setMatrixAt(i, m.makeTranslation(PIANO.x - 0.62 + (i + 0.5) * KEY_W, KEY_TOP - 0.01 - down[i] * 0.007, KEY_Z)); };
  for (let i = 0; i < WHITE; i++) setKey(i);
  board.instanceMatrix.needsUpdate = true;
  c.place.scene.add(board);
  const keyOf = (n: number): number => Math.round((noteX(n) - (PIANO.x - 0.62)) / KEY_W - 0.5);

  const player = (): Actor => c.place.actors[0];
  let playing = false;
  /** Each hand: where it hovers over the keys and how far into a press it is. */
  const hands = { L: { x: noteX(2), press: 9 }, R: { x: noteX(6), press: 9 } };
  let notes = 0;
  let quietFor = 0;
  let stage: MomentStage | null = null;
  const pos = new Vector3();
  const along = new Vector3(0, -0.25, -1);
  const palm = new Vector3(0, -1, 0.05);
  const queue: { n: number; t: number }[] = [];
  let clock = 0;

  const strike = (n: number): void => {
    const side = n <= 4 ? 'L' : 'R';
    hands[side].x = noteX(n);
    hands[side].press = 0;
    down[keyOf(n)] = 1;
    stage?.sound(`piano-${n}`, pos.set(PIANO.x, KEY_TOP, KEY_Z));
    notes++;
    quietFor = 0;
  };

  /** Two people from round the square drift over when the music has gone on for a while. */
  const listen = [
    { who: listeners[0], at: { x: PIANO.x - 2.6, z: PIANO.benchZ + 2.2, yaw: 2.4 }, after: 8, came: false },
    { who: listeners[1], at: { x: PIANO.x + 2.4, z: PIANO.benchZ + 2.6, yaw: -2.5 }, after: 18, came: false },
  ];
  let clapped = false;

  async function play(s: MomentStage, loan: Loan): Promise<void> {
    const p = s.player.person;
    reserveSeat('piano', true);
    try { await perform(s, loan, p); } finally { reserveSeat('piano', false); }
  }

  async function perform(s: MomentStage, loan: Loan, p: Person): Promise<void> {
    if (!(await loan.walkTo(standFor(SEAT), new Vector3(SEAT.x, SEAT.y, SEAT.z)))) return;
    if (loan.left()) return;
    const pose = seatPose(SEAT, 'f_sit_chair_idle_neutral_01');
    const shot = { position: new Vector3(PIANO.x + 1.7, FLOOR + 1.45, PIANO.benchZ + 1.3), target: new Vector3(PIANO.x - 0.1, FLOOR + 0.85, PIANO.z + 0.2), fov: 42 };
    try {
      p.seat = pose;
      await s.time.wait(1.0);
      loan.view(shot, 1.8);
      playing = true;
      stage = s;
      keys.flush();
      p.lookTarget = pos.set(PIANO.x, KEY_TOP, KEY_Z).clone();
      // The keys go in the hint line; the prompt says how to stop.
      showKeyHelp(PIANO_HELP);
      let up = false;
      void (async () => { while (playing && !up && !loan.left()) if ((await loan.keys([{ key: 'F', label: 'Get up' }], 60)) === 'F') up = true; })().catch(() => {});
      let last = 4;
      while (!up && !loan.left()) {
        await s.time.run(1 / 60);
        for (const code in NOTE_KEYS) if (keys.pressed(code)) { last = NOTE_KEYS[code]; strike(last); }
        if (keys.pressed('ArrowRight')) { phrase(last).forEach((n, i) => queue.push({ n, t: clock + i * 0.22 })); last = phrase(last)[3]; }
      }
    } finally {
      playing = false;
      showKeyHelp(null);
      queue.length = 0;
      p.lookTarget = null;
      for (const side of ['L', 'R'] as const) { p.arms[side].weight = 0; p.arms[side].fingerWeight = 0; p.arms[side].fingers = FINGERS.relaxed; }
      const st = standFor(SEAT);
      p.place(st.x, st.z, SEAT.yaw);
      p.seat = null;
      loan.view(null);
    }
  }

  return {
    id: 'do-piano', title: 'The street piano', notice: 'A painted piano on the square, free to play.', beats: ['afternoon', 'evening', 'late'],
    at: new Vector3(PIANO.x, 0, PIANO.benchZ), radius: 5, leave: 16, repeat: true, actors: listeners, endings: {},
    update: (dt) => {
      clock += dt;
      while (queue.length && queue[0].t <= clock) strike(queue.shift()!.n);
      let moved = false;
      for (let i = 0; i < WHITE; i++) if (down[i] > 0) { down[i] = Math.max(0, down[i] - dt * 4); setKey(i); moved = true; }
      if (moved) board.instanceMatrix.needsUpdate = true;
      quietFor += dt;
      const me = player().person;
      // Two more people cost draw calls; from across town nobody misses them.
      const near = Math.hypot(me.position.x - PIANO.x, me.position.z - PIANO.z) < 55;
      for (const l of listeners) l.person.object.visible = near;
      if (playing && me.seated > 0.9) {
        // Hands rest curved on the keys and dip into each note.
        for (const side of ['L', 'R'] as const) {
          const h = hands[side];
          h.press += dt;
          const dip = h.press < 0.07 ? h.press / 0.07 : Math.max(0, 1 - (h.press - 0.07) / 0.18);
          const arm = me.arms[side];
          palmInto(arm.palm, pos.set(h.x, KEY_TOP + 0.045 - dip * 0.014, KEY_Z + 0.13), along, palm);
          arm.weight = Math.min(1, arm.weight + dt * 2.5);
          arm.fingers = FINGERS.mug;
          arm.fingerWeight = arm.weight;
        }
      }
      // Listeners: come over when it has gone on, clap softly once, drift home when it stops.
      for (const l of listen) {
        if (!l.came && playing && notes >= l.after) {
          l.came = true;
          void l.who.walker.goTo(l.at.x, l.at.z, l.at.yaw, 1.1).then(() => { if (l.came) l.who.person.lookTarget = pos.clone().set(PIANO.x, FLOOR + 1.1, PIANO.benchZ); });
        }
      }
      if (listen[1].came && !clapped && notes >= 26 && quietFor > 2.2) {
        clapped = true;
        listen[1].who.person.play(`${listen[1].who.person.style}_claphands_01`, { upperBody: true, fade: 0.4 });
        stage?.sound('applause', pos.set(listen[1].at.x, FLOOR + 1.2, listen[1].at.z));
      }
      if (!playing && quietFor > 6 && listen.some((l) => l.came)) {
        for (const l of listen) if (l.came) { l.came = false; l.who.person.lookTarget = null; void l.who.walker.goTo(...homeOf(l.who), 1.1); }
        notes = 0;
        clapped = false;
      }
    },
    run: async (s) => {
      let go = false;
      const off = s.prompt({ id: 'piano', prompt: 'Sit at the piano', at: new Vector3(PIANO.x, FLOOR + 0.8, PIANO.benchZ), reach: 1.6, run: () => { go = true; } });
      await s.time.until(() => go || s.distance(new Vector3(PIANO.x, 0, PIANO.benchZ)) > 6, 1e9);
      off();
      if (!go) return null;
      await s.borrow((loan) => play(s, loan));
      return null;
    },
    reset: () => {
      playing = false;
      notes = 0;
      clapped = false;
      for (const l of listen) { l.came = false; l.who.home(); }
    },
  };
}

const ax = new Vector3();
const az = new Vector3();
/** A palm frame (fingers along y, palm facing z) without allocating, as palmAt builds it. */
function palmInto(out: Matrix4, at: Vector3, along: Vector3, palm: Vector3): Matrix4 {
  const y = ax.copy(along).normalize();
  const z = az.copy(palm).addScaledVector(y, -palm.dot(y)).normalize();
  return out.makeBasis(pos2.crossVectors(y, z), y, z).setPosition(at);
}
const pos2 = new Vector3();

/** Where each listener waits when nobody plays. */
// Kept against the listener, so it goes when the town they stand in does.
const HOMES = new WeakMap<Actor, [number, number, number]>();
const homeOf = (a: Actor): [number, number, number] => HOMES.get(a) ?? [a.person.position.x, a.person.position.z, a.person.yaw];

/** The piano with its two possible listeners, who otherwise stand about the square. */
export async function pianoWithListeners(c: StoryContext): Promise<Moment> {
  const spots = [{ x: 24.2, z: 21.6, yaw: 0.6 }, { x: 8.2, z: 15.2, yaw: -1.2 }];
  const a = await someone(c, 'town_b', spots[0]);
  const b = await someone(c, 'town_c', spots[1]);
  HOMES.set(a, [spots[0].x, spots[0].z, spots[0].yaw]);
  HOMES.set(b, [spots[1].x, spots[1].z, spots[1].yaw]);
  return piano(c, [a, b]);
}
