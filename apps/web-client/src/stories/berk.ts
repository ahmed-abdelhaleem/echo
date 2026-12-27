import { BoxGeometry, Matrix4, type Mesh, Vector3 } from 'three';
import { SPOTS } from '../places/town-plan';
import { grip, Item } from '../play/item';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { fromSeason, point, someone, whenFree } from './common';
import { back, coloured, crowdGivesWay, Errand, goneWhenUnseen, hideFar, inHand, isGone, leave, lookAt, placed, quiet, setWorld, solid, stroll } from './season-kit';

const ID = 'berk';
/**
 * Where Berk stopped to rest his fingers, a few doors along from Noor's, on the way home
 * from the market. Out of the way of the bicycle rack, which is past her door the other way.
 */
const REST = { x: -17.5, z: -1.0, yaw: -Math.PI / 2 };
/** Where he puts his shopping down: by the wall under the window, clear of the doorway. */
const DOOR = { x: SPOTS.home.x + 3, z: -1.45, yaw: Math.PI };
/** The front door he shares with Noor; his flat is a floor up. */
const DOORWAY = { x: SPOTS.home.x, z: -1.95, yaw: Math.PI };

/** A reusable shopping bag. Bag space: origin on the bottom, +Y up, thin along Z. */
function bag(colour: number): Mesh {
  return coloured([
    [new BoxGeometry(0.34, 0.33, 0.13), colour, new Matrix4().makeTranslation(0, 0.165, 0)],
    [new BoxGeometry(0.3, 0.05, 0.1), colour, new Matrix4().makeTranslation(0, 0.345, 0)],
    // Leeks and a baguette over the top.
    [new BoxGeometry(0.03, 0.16, 0.03), 0x7aa04a, new Matrix4().makeTranslation(-0.1, 0.4, 0.02).multiply(new Matrix4().makeRotationZ(0.2))],
    [new BoxGeometry(0.05, 0.2, 0.05), 0xc89a58, new Matrix4().makeTranslation(0.09, 0.42, -0.02).multiply(new Matrix4().makeRotationZ(-0.25))],
    [new BoxGeometry(0.02, 0.1, 0.02), colour, new Matrix4().makeTranslation(-0.07, 0.38, 0)],
    [new BoxGeometry(0.02, 0.1, 0.02), colour, new Matrix4().makeTranslation(0.07, 0.38, 0)],
    [new BoxGeometry(0.16, 0.02, 0.02), colour, new Matrix4().makeTranslation(0, 0.43, 0)],
  ]);
}
/** Fingers hooked through the handles, the palm against the bag's flat side. */
const HANDLE = grip([0, 0.42, -0.012], [0, -1, 0], [0, 0, 1], 'wrap');
const HANG = new Matrix4().copy(HANDLE.matrix).invert();

const LINES = [
  'Noor! Perfect timing. You will not believe what the market had on today.',
  'Lemons. Three for one. I bought nine. What does one man do with nine lemons?',
  'And the weekend! My nephew tried to teach me paddle boarding. The sea won.',
  'I stood up once. Once! And nobody had a camera, of course.',
];
const DOG = 'Oh, and my sister got a dog. A tiny thing called Pasha. Bossy as a general.';

/** Vignette 3: Berk, three bags of shopping and a good morning to tell somebody about. */
export const berk: MomentBuilder = async (c) => {
  const he = await someone(c, 'berk', REST);
  const ground = (x: number, z: number): number => c.place.actors[0].person.ground(x, z);
  const bags = [bag(0x3f6e4a), bag(0x2f4f7a), bag(0x9a5a2e)];
  for (const b of bags) c.place.scene.add(b);
  const spare = bags[2];
  // The third bag waits a step behind him, out of his way and out of hers.
  const spareAt = placed(REST.x + 0.9, ground(REST.x + 0.9, REST.z + 0.35), REST.z + 0.35, 0);
  const item = new Item({
    id: 'grocery-bag', object: spare, main: HANDLE, hand: 'R', burden: 0.85,
    inspect: { right: 0.24, up: -0.93, forward: 0.03, pitch: 0 }, carry: { right: 0.24, up: -0.93, forward: 0.03, pitch: 0 },
  });
  /** One bag by each hand against the wall, the third a step further along, away from the doorway. */
  const nearDoor = (k: number, out = new Matrix4()): Matrix4 => placed(DOOR.x + [0.45, -0.45, 0.95][k], ground(DOOR.x, DOOR.z - 0.4), DOOR.z - 0.45, Math.PI, out);
  let stage: MomentStage | null = null;
  let carried = false;
  let delivered = false;
  /** After the story: home through the front door. */
  let inside: Errand | null = null;
  let unsolid: (() => void) | null = null;
  crowdGivesWay([he]);

  const home = (): void => {
    const noor = stage?.player;
    if (noor && noor.hands.item === item) { noor.hands.reset(); stage?.carry(null); }
    inside = null;
    unsolid?.();
    unsolid = null;
    he.home();
    back(spare);
    he.walker.others = [];
    he.person.play('m_hold_bag_idle', { loop: true, fade: 0.01 });
    inHand(bags[0], he.person, 'R', HANG);
    inHand(bags[1], he.person, 'L', HANG);
    leave(spare, c.place.scene, spareAt);
    item.captureRest();
    carried = delivered = false;
    stage = null;
  };

  /** Down on the floor with bent knees, let go once it stands. */
  const setDown = async (side: 'L' | 'R', b: Mesh, at: Matrix4): Promise<void> => {
    const target = new Matrix4().multiplyMatrices(at, HANDLE.matrix);
    await he.hands.reach(side, () => target, new Vector3(0, 1, 0), 'wrap', { seconds: 1.1 });
    leave(b, c.place.scene);
    setWorld(b, at);
    await he.hands.letGo(side, new Vector3(0, 1, 0));
  };

  /** Shopping back in both hands, then in through the door, once she is out of the doorway. */
  const goIn = (from: 'rest' | 'door'): void => {
    he.person.play('m_hold_bag_idle', { loop: true, fade: 0.4 });
    lookAt(he.person, null);
    inside = new Errand(he, from === 'rest' ? [DOOR, DOORWAY] : [DOORWAY], 0.9, () => stage?.player ?? null, true);
  };

  const pickUp = async (side: 'L' | 'R', b: Mesh): Promise<void> => {
    b.updateMatrixWorld(true);
    const target = new Matrix4().multiplyMatrices(b.matrixWorld, HANDLE.matrix);
    await he.hands.reach(side, () => target, new Vector3(0, 1, 0), 'wrap', { seconds: 1.1 });
    inHand(b, he.person, side, HANG);
    await he.hands.letGo(side, new Vector3(0, 1, 0), 0.6);
  };

  const seen = [he, ...bags];
  home();
  return {
    id: ID, title: 'Berk and his shopping', notice: 'Berk from upstairs, with three bags of shopping and a lot to say.',
    beats: ['afternoon'], at: point(REST), radius: 12, actors: [he],
    // Far enough that he is out of sight when he is put back. Nobody walks off with a
    // neighbour's lemons: while a bag is in her hands this goes on.
    get leave() { return carried && !delivered ? Infinity : 80; },
    endings: {
      listened: fromSeason(3, 1, 'You let Berk finish', "He wraps up in about four minutes. You genuinely don't mind."),
      eased: fromSeason(3, 2, 'You eased away from Berk', "You extract yourself politely. He doesn't seem to notice or mind."),
      late: fromSeason(3, 3, 'You told Berk you were late', "He takes it in stride. You're inside before the guilt gets too loud."),
      stayed: fromSeason(3, 4, 'You carried a bag for Berk', "He tells you about his sister's new dog. You didn't know he had a sister."),
    },
    run: async (s) => {
      stage = s;
      const pos = he.person.position;
      // He waits for her to be free: never over a phone call or somebody else's question.
      const near = (): boolean => s.distance(pos) < 9;
      await s.time.until(near, 60);
      if (!near() || !(await whenFree(s, () => pos, 9, 90))) { goIn('rest'); return null; }
      lookAt(he.person, s.player.person.headPosition(new Vector3()));
      he.person.nod();
      he.walker.others = [s.player.walker];
      unsolid = solid(s.player, [he]);
      // Gone on her way: far from him, and she walked off herself; standing still while he walks on to his door is listening.
      const met = s.player.person.position.clone();
      const gone = (r: number): boolean => s.distance(pos) > r && s.distance(met) > 4;
      let said: string | null = null;
      let lines = 0;
      let away = false;
      // The third bag can be taken to the door at any time.
      const offTake = s.prompt({
        id: 'take', prompt: 'Carry a bag for him', at: () => spare.getWorldPosition(new Vector3()), reach: 1.7,
        run: async () => {
          if (carried) return;
          const ok = await s.borrow(async (loan) => {
            const at = spare.getWorldPosition(new Vector3());
            if (!(await loan.walkTo({ x: at.x, z: at.z - 0.42, yaw: 0 }, at))) return false;
            const r = await s.player.hands.pickUp(item, item.spec.carry);
            return s.player.hands.item === item && r.contactError < 0.1;
          });
          if (!ok) return;
          carried = true;
          offTake();
          s.carry(item);
          quiet(s.say(he, 'Berk', 'Oh! You are a star, Noor.'));
          const doorAt = nearDoor(2).elements;
          const offPut = s.prompt({
            id: 'put', prompt: 'Put the bag down by the door', at: () => new Vector3(doorAt[12], doorAt[13], doorAt[14]), reach: 1.6,
            run: async () => {
              const done = await s.borrow(async (loan) => {
                if (!(await loan.walkTo({ x: doorAt[12], z: doorAt[14] + 0.55, yaw: Math.PI }, new Vector3(doorAt[12], 0, doorAt[14])))) return false;
                await s.player.hands.putDown(nearDoor(2));
                return true;
              });
              if (!done) return;
              offPut();
              s.carry(null);
              delivered = true;
            },
          });
        },
      });
      // He talks and walks on to the door, and she can walk with him. He gives way to her.
      let there = false;
      quiet(stroll(s, he, DOOR.x, DOOR.z, DOOR.yaw, 0.7).then(() => { there = true; he.person.play('m_hold_bag_idle', { loop: true, fade: 0.4 }); }));
      const listen = (async () => {
        while (lines < LINES.length && !away && said !== 'late' && said !== 'eased') {
          const left = [
            ...(lines < 2 ? [{ id: 'late', label: "\"Sorry, Berk, I'm running late!\"" }] : []),
            ...(lines >= 1 ? [{ id: 'eased', label: 'Listen, but let him see you have to go.' }] : []),
            ...(said === null ? [{ id: 'warm', label: '"Nine lemons? Make lemonade."' }] : []),
          ];
          const n = lines;
          const r = await s.offer(left, () => lines !== n || away);
          if (r) said = r;
          if (r === 'warm') { he.person.nod(); said = 'warm'; }
        }
      })();
      quiet(listen);
      for (; lines < LINES.length; lines++) {
        if (said === 'late' || said === 'eased' || away) break;
        if (gone(13)) { away = true; break; }
        await s.say(he, 'Berk', LINES[lines]);
        if (lines === 1 && said === 'warm') await s.say(he, 'Berk', 'Ha! I knew you would say that.');
        await s.time.wait(0.5);
      }
      away ||= gone(13);
      await listen;
      if (said === 'late') {
        await s.say(s.player, 'Noor', "Sorry, Berk, I'm running late!");
        await s.say(he, 'Berk', 'Go, go! Another time.');
      } else if (said === 'eased') {
        await s.say(s.player, 'Noor', 'I should really get going.');
        await s.say(he, 'Berk', 'Of course, of course! Go.');
      } else if (away && lines >= 2) quiet(s.say(he, 'Berk', 'Another time, then!'));
      // At the door the bags go down, and the third is fetched if it is still where he left it.
      await s.time.until(() => there, 40);
      if (carried && !delivered && !away) {
        await s.say(he, 'Berk', 'Just by the door is perfect.');
        await s.time.until(() => delivered || gone(14), 30);
      }
      if (delivered && !away) await s.say(he, 'Berk', DOG);
      he.person.stopActs(0.3);
      await setDown('R', bags[0], nearDoor(0));
      await setDown('L', bags[1], nearDoor(1));
      if (!carried && spare.parent === c.place.scene) {
        const at = spare.getWorldPosition(new Vector3());
        await stroll(s, he, at.x, at.z - 0.45, 0);
        await pickUp('R', spare);
        await stroll(s, he, DOOR.x, DOOR.z, DOOR.yaw);
        await setDown('R', spare, nearDoor(2));
      }
      lookAt(he.person, null);
      offTake();
      // Keys: somewhere in the coat, as always. Then the shopping up again, and in.
      he.person.play('m_documents_check', { loop: true, fade: 0.5 });
      await s.time.wait(s.distance(pos) < 20 ? 5 : 1);
      he.person.stopActs(0.3);
      he.person.nod();
      await pickUp('R', bags[0]);
      await pickUp('L', bags[1]);
      goIn('door');
      if (said === 'late') return 'late';
      if (said === 'eased' || (away && lines >= 2)) return 'eased';
      if (away) return null;
      return delivered ? 'stayed' : 'listened';
    },
    update: (dt) => {
      inside?.update(dt);
      // Gone in: the door is shut behind him, and the bag left outside is fetched unseen.
      if (inside?.done && goneWhenUnseen(c.stage.camera, he)) {
        if (unsolid) { unsolid(); unsolid = null; }
        if (spare.parent === c.place.scene && !isGone(spare)) goneWhenUnseen(c.stage.camera, spare);
      }
      hideFar(c.stage.camera.position, seen);
    },
    reset: home,
  };
};
