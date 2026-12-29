import { Matrix4, Vector3 } from 'three';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { goneWhenUnseen, quiet, whenFree, Gaze } from '../shared/kit';
import { babaOf, WORK, type Baba } from './baba';
import { clip, flat, giveRoom, Homes, palmAt, passedBy, person, release, shared, still, Touch, walk, type Shared } from './kit';
import { SPOTS } from './spots';
import { BOAT as B } from './words';

/**
 * Design 1.3, `sea-boat`. Baba planes a plank for a boat nobody ordered. Karim comes in at the
 * gate: the dive centre's refit starts today and pays. They put it to Yara. Whatever she says,
 * each of them does something plain with his hands: Baba planes one more plank, or hangs the
 * plane on its nail and goes with Karim; or Karim goes alone, lifting a hand. Saying nothing,
 * she can hold the plank's end while Baba marks it, and they settle it between them.
 */
export const boatNobodyOrdered: MomentBuilder = async (c) => {
  const sh = shared(c) as Shared & { baba?: Baba };
  const baba = await babaOf(c, sh);
  const karim = await person(c, 'karim', SPOTS.karim);
  giveRoom(c, [karim]);
  const homes = new Homes(c.stage.camera);
  homes.add(karim, SPOTS.karim, () => { karim.home(); karim.person.object.visible = true; });
  const gaze = new Gaze();
  const OWNER = 'sea-boat';
  const OUT = 'sea-boat-out';
  const where = new Vector3(SPOTS.trestle.x, 0, SPOTS.trestle.z);
  const hold = { L: new Touch(c.place.actors[0]), R: new Touch(c.place.actors[0]) };
  const m4 = new Matrix4();
  const UP = new Vector3(0, 1, 0);
  /** The plank's south end, where it is held down. */
  const endOf = (across: number) => (): Matrix4 => palmAt(m4, new Vector3(SPOTS.trestle.x + across, SPOTS.trestle.top + 0.045, SPOTS.trestle.z + SPOTS.trestle.length / 2 - 0.12), new Vector3(0, 0, -1), new Vector3(0, -1, 0));
  let leaving = false;
  /** Seconds of planing left before Baba hangs up the plane and goes with Karim ('finish'). */
  let onePlank = 0;
  let gone = false;

  const story = async (s: MomentStage): Promise<string> => {
    const p = s.player;
    const passed = passedBy(s, () => where, 9, 15);
    // Bread first if she has it; Karim comes in a little after, or when she lingers.
    let near = 0;
    // Anywhere in the yard counts: the yard's walls keep her within about 15 m of the trestle.
    void s.time.run(1e9, (_k, dt) => { if (s.distance(where) < 15) near += dt; }).catch(() => {});
    // While the bag is still in her hand Karim keeps out of it: the bread is handed over first, with nothing in its way.
    await s.time.until(() => sh.day.bread || (near > 14 && !p.hands.item) || passed(), 240);
    if (passed()) return 'passed';
    if (!(await whenFree(s, () => where, 16))) return 'passed';
    // Karim comes in at the gate and straight across to the trestle.
    karim.person.object.visible = true;
    await walk(c, karim, SPOTS.karimTalk, 1.7);
    gaze.set(karim, baba.who);
    baba.take(OWNER);
    karim.person.play(clip(karim, 'talk'), { upperBody: true, fade: 0.3 });
    gaze.set(karim, p);
    await s.say(karim, 'Karim', B.karim);
    // Baba does not look up from the plank: he goes on planing while they wait for her.
    baba.free(OWNER);
    await s.say(baba.who, 'Baba', B.baba);
    karim.person.play(clip(karim, 'listen'), { loop: true, upperBody: true, fade: 0.5 });
    let held = false;
    const off = s.prompt({
      id: 'hold', prompt: B.holdPrompt, at: () => new Vector3(SPOTS.trestle.x, SPOTS.trestle.top + 0.1, SPOTS.trestle.z + SPOTS.trestle.length / 2 - 0.1), reach: 2.2,
      run: () => { held = true; },
    });
    const said = await s.offer([
      { id: 'finish', label: `"${B.replies.finish}"` },
      { id: 'refit', label: `"${B.replies.refit}"` },
      { id: 'his', label: `"${B.replies.his}"` },
    ], () => held || passed());
    off();
    baba.take(OWNER);
    if (said === 'finish') {
      await baba.idle();
      baba.who.person.nod();
      await s.say(baba.who, 'Baba', B.finish);
      // Karim waits by the trestle while the plank is finished; then they go together.
      karim.person.play(clip(karim, 'wait'), { loop: true, fade: 0.6 });
      baba.free(OWNER);
      onePlank = 26;
      return 'finish';
    }
    if (said === 'refit') {
      await baba.idle();
      await s.say(baba.who, 'Baba', B.refit);
      // The plane on its nail at the post, then out with Karim.
      karim.person.play(clip(karim, 'wait'), { loop: true, fade: 0.6 });
      await baba.hangUp();
      leaving = true;
      return 'refit';
    }
    if (said === 'his') {
      await s.say(karim, 'Karim', B.his);
      karim.person.play(clip(karim, 'wave'), { upperBody: true, fade: 0.3 });
      baba.free(OWNER);
      leaving = true;
      return 'his';
    }
    if (!held) { baba.free(OWNER); leaving = true; return 'passed'; }
    // Silence, with her hands on the plank's end while he marks it; they settle it between them.
    await s.borrow(async (loan) => {
      const end = new Vector3(SPOTS.trestle.x, SPOTS.trestle.top, SPOTS.trestle.z + SPOTS.trestle.length / 2);
      if (!(await loan.walkTo({ x: end.x, z: end.z + 0.45, yaw: Math.PI }, end))) return;
      await Promise.all([hold.L.lay('L', endOf(-0.08), UP), hold.R.lay('R', endOf(0.08), UP)]).catch(() => {});
      await baba.settle();
      // A pencil line at three places along the plank: his hand goes to each.
      for (const z of [0.9, 0, -0.9]) {
        if (loan.left()) break;
        const mark = new Vector3(SPOTS.trestle.x - 0.05, SPOTS.trestle.top + 0.05, SPOTS.trestle.z + z);
        await walk(c, baba.who, { x: WORK.x, z: SPOTS.trestle.z + z, yaw: WORK.yaw }, 0.8);
        await baba.who.hands.reach('R', () => palmAt(new Matrix4(), mark, new Vector3(1, 0, 0), new Vector3(0, -1, 0)), UP, 'point', { seconds: 0.6 }).catch(() => {});
        await s.time.wait(0.9);
        await baba.who.hands.letGo('R', UP, 0.4).catch(() => {});
        if (z === 0) { karim.person.play(clip(karim, 'talk'), { upperBody: true, fade: 0.3 }); quiet(s.say(karim, 'Karim', B.settle)); }
      }
      if (!loan.left()) await s.time.wait(1.2);
    });
    await Promise.all([hold.L.lift(UP), hold.R.lift(UP)]);
    baba.who.person.nod();
    baba.free(OWNER);
    leaving = true;
    return 'silence';
  };

  return {
    id: 'sea-boat', title: B.title, notice: B.notice, beats: ['sea-morning'],
    at: where, radius: 12, leave: 50, actors: [karim], endings: B.endings,
    run: async (s) => {
      await homes.ready(s);
      try { return await story(s); } finally {
        gaze.clear();
        baba.free(OWNER);
        if (hold.L.touching || hold.R.touching) { hold.L.clear(); hold.R.clear(); }
      }
    },
    update: (dt) => {
      homes.update();
      // One plank, then the plane on its nail and out with Karim, whoever is watching.
      if (onePlank > 0 && (onePlank -= dt) <= 0 && !baba.owner && baba.take('sea-boat-after')) {
        void baba.hangUp().finally(() => { baba.free('sea-boat-after'); leaving = true; });
      }
      gaze.update();
      hold.L.update();
      hold.R.update();
      // Karim off out of the gate once it is settled, and up the Mamsha behind the yard wall, where nobody in the yard
      // sees him go (he used to stop a few steps outside the gate and stand in the road looking in). Baba, when he goes
      // too, walks out with him and is gone when he is: held here meanwhile, or he vanished at his nail.
      if (leaving && !gone) {
        const out = { x: 26.5, z: SPOTS.karim.z - 13 };
        const his = { x: out.x + 1.1, z: out.z + 1.2 };
        if (!karim.walker.busy && flat(karim.person.position, out) > 1.2) void walk(c, karim, out, 1.4);
        const both = baba.away && baba.take(OUT);
        if (both) baba.who.person.object.visible = true;
        if (both && !baba.who.walker.busy && flat(baba.who.person.position, his) > 1.2) void walk(c, baba.who, his, 1.4);
        const there = flat(karim.person.position, out) < 1.6 && (!both || flat(baba.who.person.position, his) < 1.8);
        if (there || (flat(karim.person.position, SPOTS.karim) > 5 && (!both || flat(baba.who.person.position, SPOTS.karim) > 3) && goneWhenUnseen(c.stage.camera, karim))) {
          gone = true;
          karim.person.object.visible = false;
          baba.free(OUT);
        }
      }
      // Before the scene he is not in the yard yet.
      if (!leaving && !gone && !karim.walker.busy && flat(karim.person.position, SPOTS.karim) < 0.5) karim.person.object.visible = false;
    },
    reset: (beat) => {
      // The morning again: nobody has gone out with Karim yet.
      if (beat === 'sea-morning') baba.away = false;
      gaze.clear();
      hold.L.clear();
      hold.R.clear();
      leaving = false;
      gone = false;
      baba.free(OUT);
      onePlank = 0;
      still(karim);
      homes.later(karim);
      karim.person.object.visible = false;
    },
    dispose: () => release(c),
  };
};
