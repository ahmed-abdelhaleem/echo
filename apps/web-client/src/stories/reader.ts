import { BoxGeometry, Group, Matrix4, Vector3 } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import { SEATS } from '../places/town-seats';
import { grip } from '../play/item';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { fromSeason, someone } from './common';
import { coloured, hideFar, lookAt, looksAt, palmOn, quiet, sitOn, standUp } from './season-kit';

const ID = 'reader';
/** A bench on the harbour front, under a lamp, looking at the water. */
const HERS = SEATS.find((s) => s.id === 'prom-3a')!;
const FREE = SEATS.find((s) => s.id === 'prom-3b')!;

/** An open book near its end: a thick block of read pages on the left, a few on the right. Spine along Y. */
function book(): Group {
  const g = new Group();
  g.add(coloured([
    [new BoxGeometry(0.3, 0.215, 0.004), 0x2c4a6e, new Matrix4().makeTranslation(0, 0, -0.024)],
    [new BoxGeometry(0.142, 0.205, 0.02), 0xf1ead8, new Matrix4().makeTranslation(-0.073, 0, -0.012)],
    [new BoxGeometry(0.142, 0.205, 0.005), 0xf1ead8, new Matrix4().makeTranslation(0.073, 0, -0.0045)],
    [new BoxGeometry(0.11, 0.004, 0.0005), 0x8a8478, new Matrix4().makeTranslation(0.075, 0.06, -0.0018)],
    [new BoxGeometry(0.11, 0.004, 0.0005), 0x8a8478, new Matrix4().makeTranslation(0.075, 0.03, -0.0018)],
    [new BoxGeometry(0.11, 0.004, 0.0005), 0x8a8478, new Matrix4().makeTranslation(-0.07, 0.05, 0.0002)],
  ], false));
  return g;
}

/** Thumbs on the pages, fingers behind the covers. */
const RIGHT = grip([0.12, -0.03, -0.04], [0.15, 1, 0], [0, 0, 1], 'plate');
const LEFT = grip([-0.12, -0.03, -0.04], [-0.15, 1, 0], [0, 0, 1], 'plate');

/** Vignette 4: somebody near the end of a book Noor loved. Saying something, or not. */
export const reader: MomentBuilder = async (c) => {
  keepOutOfCrowd('tourist');
  const hanne = await someone(c, 'tourist', { x: HERS.x, z: HERS.z + 0.5, yaw: HERS.yaw });
  const volume = book();
  c.place.scene.add(volume);
  const page = coloured([[new BoxGeometry(0.142, 0.205, 0.001), 0xf4eedc, new Matrix4().makeTranslation(0.071, 0, 0)]], false);
  const leaf = new Group();
  leaf.add(page);
  volume.add(leaf);
  leaf.visible = false;
  const fwd = new Vector3(Math.sin(HERS.yaw), 0, Math.cos(HERS.yaw));
  const sea = new Vector3(HERS.x, 1, HERS.z).addScaledVector(fwd, 40);
  /** Where the book rests in her hands; `lower` drops it toward the lap. */
  const place = (lower: number, out: Matrix4): Matrix4 => {
    const at = new Vector3(HERS.x, HERS.y + 0.33 - 0.06 * lower, HERS.z).addScaledVector(fwd, 0.3 + 0.03 * lower);
    const z = new Vector3(0, 0.8 - 0.3 * lower, 0).addScaledVector(fwd, -0.6 + 0.25 * lower).normalize();
    const x = new Vector3(Math.cos(HERS.yaw), 0, -Math.sin(HERS.yaw)).negate();
    const y = new Vector3().crossVectors(z, x);
    return out.makeBasis(x, y, z).setPosition(at);
  };
  const m = new Matrix4();
  const palm = new Matrix4();
  let lower = 0;
  let want = 0;
  let clock = 0;
  let flip = -1;
  let stage: MomentStage | null = null;
  let seated = false;
  const seen = [hanne, volume];

  const home = (): void => {
    const me = stage?.player.person;
    if (me && seated) standUp(me, FREE);
    seated = false;
    hanne.home();
    sitOn(hanne.person, HERS, 'f_sit_chair_idle_neutral_01', 0.01);
    lower = want = 0;
    flip = -1;
    leaf.visible = false;
    stage = null;
  };
  home();

  return {
    id: ID, title: 'The reader on the bench', notice: 'Somebody on a bench by the water, nearly at the end of a book you loved.',
    beats: ['evening'], at: new Vector3(HERS.x, 0, HERS.z), radius: 12, leave: 80, actors: [hanne],
    endings: {
      spoke: fromSeason(4, 1, 'You said something about the book', "They look up. 'You've read it?' The next twelve minutes are the best conversation you'll have this week."),
      memory: fromSeason(4, 2, 'You sat with the book in your head', "You sit with the memory of the book instead. It's still yours."),
      watched: fromSeason(4, 3, 'You watched her read', "You watch them reach a passage you remember. Their expression changes slightly. That's enough."),
    },
    run: async (s) => {
      stage = s;
      const at = new Vector3(HERS.x, 0, HERS.z);
      await s.time.until(() => s.distance(at) < 7, 60);
      if (s.distance(at) >= 7) return null;
      quiet(s.think('That cover. You read it three years ago. She is nearly at the end.'));
      const me = s.player.person;
      const off = s.prompt({
        id: 'sit', prompt: 'Sit on the other end of the bench', at: new Vector3(FREE.x, FREE.y, FREE.z), reach: 1.6,
        run: async () => {
          if (seated) return;
          await s.borrow(async (loan) => {
            const fx = Math.sin(FREE.yaw);
            const fz = Math.cos(FREE.yaw);
            if (!(await loan.walkTo({ x: FREE.x + fx * 0.5, z: FREE.z + fz * 0.5, yaw: FREE.yaw }, new Vector3(FREE.x, 0, FREE.z)))) return;
            off();
            sitOn(me, FREE, 'f_sit_chair_idle_relaxed_01');
            seated = true;
            try {
              await s.time.until(() => loan.left(), 900);
            } finally {
              standUp(me, FREE);
              seated = false;
            }
            await s.time.wait(1);
          });
        },
      });
      // Sat on the free end, by this story's prompt or the town's own way of sitting down.
      const onBench = (): boolean => seated || (!!me.seat && Math.hypot(me.seat.hip.x - FREE.x, me.seat.hip.z - FREE.z) < 0.6);
      let near = 0;
      let said: string | null = null;
      let passage = false;
      let watched = false;
      let sat = false;
      let glanced = false;
      /** Eyes somewhere for a little while, then her own again. */
      const glance = (to: Vector3 | (() => Vector3), seconds: number): void => {
        s.gaze(to);
        quiet(s.time.wait(seconds).then(() => s.gaze(null)));
      };
      const close = (): boolean => s.distance(at) < 6;
      // Over once she has read the passage to somebody sitting by her or watching, or when the player walks on.
      const over = (): boolean => (passage && (sat || watched)) || near > 70;
      const asking = s.offer([{ id: 'spoke', label: 'Say it: "That ending is something."' }], () => over() || s.distance(at) > 9).then((r) => { said = r; });
      quiet(asking);
      while (said === null && !over()) {
        await s.time.wait(0.1);
        if (close()) near += 0.1;
        sat ||= onBench();
        // Sat down beside her, a sideways look at the cover.
        if (sat && !glanced) { glanced = true; glance(() => volume.position, 2.2); }
        if (s.distance(at) > 9 && !onBench()) break;
        if (near > 16 && !passage) {
          // The passage: the book comes down a little, she looks at the water, then reads on.
          passage = true;
          want = 1;
          lookAt(hanne.person, sea);
          if (onBench()) glance(sea, 2.6);
          for (let t = 0; t < 4; t += 0.1) {
            await s.time.wait(0.1);
            if (!onBench() && close() && looksAt(c.stage.camera, hanne.person.headPosition(new Vector3()), 22)) watched = true;
          }
          want = 0;
          lookAt(hanne.person, null);
        }
      }
      await asking;
      off();
      if (said === 'spoke') {
        await s.say(s.player, 'Noor', 'That ending is something.');
        want = 0.6;
        lookAt(hanne.person, me.headPosition(new Vector3()));
        await s.say(hanne, 'Hanne', "You've read it?");
        await s.say(s.player, 'Noor', 'Three years ago. That last part. I still think about it.');
        await s.say(hanne, 'Hanne', "I've been making it last. Ten pages a night, like medicine.");
        await s.say(hanne, 'Hanne', "Don't tell me a thing. I'm Hanne, by the way.");
        await s.say(s.player, 'Noor', 'Noor. Enjoy the last ten pages.');
        lookAt(hanne.person, null);
        want = 0;
      }
      // Nobody is stood up by a story ending: it waits for her to get up herself.
      await s.time.until(() => !seated, 900);
      if (said === 'spoke') return 'spoke';
      if (watched) return 'watched';
      return sat ? 'memory' : null;
    },
    update: (dt) => {
      clock += dt;
      lower += Math.max(-dt * 1.5, Math.min(dt * 1.5, want - lower));
      setBook(place(lower, m));
      // Now and then a page.
      if (flip < 0 && clock % 24 < dt && lower < 0.1) { flip = 0; stage?.sound('page', volume.position); }
      if (flip >= 0) {
        flip += dt / 0.9;
        leaf.visible = flip < 1;
        leaf.rotation.y = -Math.PI * Math.min(flip, 1) * 0.98;
        if (flip >= 1) flip = -1;
      }
      hideFar(c.stage.camera.position, seen);
      volume.visible = hanne.person.object.visible;
    },
    reset: home,
  };

  function setBook(world: Matrix4): void {
    world.decompose(volume.position, volume.quaternion, volume.scale);
    volume.updateMatrixWorld(true);
    palmOn(hanne.person, 'R', palm.multiplyMatrices(world, RIGHT.matrix), 'plate');
    palmOn(hanne.person, 'L', palm.multiplyMatrices(world, LEFT.matrix), 'plate');
  }
};
