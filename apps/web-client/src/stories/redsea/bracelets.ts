import { CylinderGeometry, Group, Matrix4, Vector3, type Mesh } from 'three';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { quiet, Gaze } from '../shared/kit';
import { Alongside, batata, bracelet, clip, flat, giveRoom, groundOf, Homes, palmAt, passedBy, person, prop, recall, release, shared, still, Touch, walk, yawTo } from './kit';
import { SPOTS } from './spots';
import { BRACELETS as T } from './words';

const COLOURS = [0x2f6fd0, 0xd84a3a, 0xe8c13a];
/** Eating, the sweet potato near his mouth. */
const BITE = { right: 0.03, up: 0.2, forward: 0.16, pitch: -0.3 };

/**
 * Design 1.3, `sea-bracelets`. Seif, ten, has three bracelets left on his hand and wants to go
 * home. He walks alongside at her pace. He ties the blue one on her wrist as they walk; or they
 * go to the sweet-potato cart and he eats, steam in the cold; or at the wall, standing, he shows
 * her the sliding knot. Said nothing to, he drops back to the juice stand.
 */
export const lastThree: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  // Seif is ten: a child's body. (The outfits' `seif` is a grown, hooded one, which at night reads as a stranger at her shoulder.)
  const seif = await person(c, 'seif', SPOTS.seif);
  const cartMan = await person(c, 'fisher', SPOTS.cartMan);
  giveRoom(c, [seif, cartMan]);
  const homes = new Homes(c.stage.camera);
  homes.add(seif, SPOTS.seif, () => seif.home());
  homes.add(cartMan, SPOTS.cartMan, () => cartMan.home());
  const along = new Alongside(c, seif);
  const gaze = new Gaze();
  const me = c.place.actors[0];
  // Three bracelets hung over his fingers; the blue one, once tied, on her wrist.
  const onHand = new Group();
  const rings: Mesh[] = COLOURS.map((col, i) => { const r = bracelet(sh.props, col); r.position.set(0, 0.03 + i * 0.012, 0.02); r.rotation.x = Math.PI / 2; onHand.add(r); return r; });
  c.place.scene.add(onHand);
  const worn = bracelet(sh.props, COLOURS[0]);
  worn.visible = false;
  c.place.scene.add(worn);
  // The cart is the place's (places/redsea/beach.ts): the roasted ones wait on its tray beside the oven.
  const potato = prop(c.place.scene, batata(sh.props), SPOTS.cart.x + 0.45, ground(SPOTS.cart.x, SPOTS.cart.z) + 0.82, SPOTS.cart.z + 0.75);
  potato.object.visible = false;
  // Steam: a few soft puffs rising from what he eats.
  const puffs = [0, 1, 2, 3].map(() => {
    const m = sh.props.solid([sh.props.part(new CylinderGeometry(0.03, 0.05, 0.05, 6), 0xf4f4f0)]);
    m.visible = false;
    c.place.scene.add(m);
    return m;
  });
  const wrist = new Touch(seif);
  const knot = { L: new Touch(me), R: new Touch(me) };
  /** Seif's right hand, held out palm up between them with the bracelet over it, while she tries the knot. */
  const offerHand = new Touch(seif);
  const m4 = new Matrix4();
  const m4b = new Matrix4();
  const held = new Vector3();
  const at = new Vector3();
  const where = new Vector3(SPOTS.juice.x, 0, SPOTS.juice.z);
  let eating = 0;
  let bite = 2;
  let tied = false;
  let offer = 0;

  /** Her left wrist, palm down: where his hands go to tie it. */
  const herWrist = (dx: number) => (): Matrix4 => {
    me.person.left.palmWorld(m4);
    at.setFromMatrixPosition(m4);
    at.x += dx;
    at.y += 0.02;
    return palmAt(m4, at, new Vector3(Math.sin(me.person.yaw), 0, Math.cos(me.person.yaw)), new Vector3(0, -1, 0));
  };

  const story = async (s: MomentStage): Promise<string> => {
    const p = s.player;
    const passed = passedBy(s, () => (along.going ? p.person.position : where), 8, 14);
    if (!(await s.time.until(() => s.distance(seif.person.position) < 8 || passed(), 60).then(() => !passed()))) return 'silence';
    along.start(1);
    gaze.set(seif, p);
    await s.time.wait(1);
    seif.person.play(clip(seif, 'talk'), { upperBody: true, fade: 0.3 });
    await s.say(seif, 'Seif', T.seif);
    const tooFar = (): boolean => flat(seif.person.position, SPOTS.juice) > 45;
    const said = await s.offer([
      { id: 'blue', label: `"${T.replies.blue}"` },
      { id: 'batata', label: `"${T.replies.batata}"` },
      { id: 'knot', label: `"${T.replies.knot}"` },
    ], (w) => passed() || tooFar() || w > 30);
    if (said === 'blue') {
      // He ties it on her wrist as they walk: both his hands at her wrist, then it is hers.
      await s.time.until(() => s.distance(seif.person.position) < 1.2, 6);
      await wrist.lay('R', herWrist(0), new Vector3(0, 1, 0), 'plate').catch(() => {});
      await s.time.wait(1.8);
      tied = true;
      sh.day.bracelet = true;
      rings[0].visible = false;
      await wrist.lift(new Vector3(0, 1, 0));
      quiet(s.say(seif, 'Seif', T.tied));
      await s.time.wait(2);
      along.stop();
      return 'blue';
    }
    if (said === 'batata') {
      // To the cart: he leads the way (she knows it), the man takes one off the tray beside his oven and hands it over.
      along.stop();
      const stand = { x: SPOTS.cart.x - 1.0, z: SPOTS.cart.z - 1.3 };
      await walk(c, seif, { ...stand, yaw: yawTo(stand, SPOTS.cart) }, 1.3);
      await cartMan.hands.pickUp(potato, { right: 0.05, up: -0.25, forward: 0.4, pitch: 0 }).catch(() => {});
      const there = { x: stand.x + 0.55, z: stand.z + 0.45 };
      await walk(c, cartMan, { ...there, yaw: yawTo(there, seif.person.position) }, 0.9);
      if (cartMan.hands.item === potato) await seif.hands.receive(cartMan.hands, 'R', potato.spec.main, potato.spec.carry).catch(() => {});
      void walk(c, cartMan, SPOTS.cartMan, 0.9);
      quiet(s.say(seif, 'Seif', T.hot));
      eating = 1;
      // He eats it there by the cart, steam in the cold, three bites and it is gone.
      await s.time.until(() => eating === 0, 20);
      return 'batata';
    }
    if (said === 'knot') {
      // At the wall, standing: he holds the bracelet up, she tries the knot, twice.
      // He goes ahead to the wall and waits there, a quiet marker over him: she knows which wall, the player does not.
      along.stop();
      // He takes the far place of the two along the wall, seen from where she comes: the camera behind her then looks
      // past her at him, and never through him.
      const far = p.person.position.z > SPOTS.knotWall.z ? -1 : 1;
      const spot = { x: SPOTS.knotWall.x - 0.7, z: SPOTS.knotWall.z + far * 0.45, yaw: SPOTS.knotWall.yaw - far * 0.5 };
      const head = new Vector3();
      s.mark(() => seif.person.headPosition(head));
      await walk(c, seif, spot, 1.6);
      await s.time.until(() => flat(p.person.position, SPOTS.knotWall) < 4 || flat(p.person.position, SPOTS.knotWall) > 45, 90);
      s.mark(null);
      if (flat(p.person.position, SPOTS.knotWall) >= 4) return 'silence';
      seif.person.play(clip(seif, 'talk'), { upperBody: true, fade: 0.3 });
      quiet(s.say(seif, 'Seif', T.knot));
      await s.borrow(async (loan) => {
        const there = { x: SPOTS.knotWall.x - 0.7, z: SPOTS.knotWall.z - far * 0.45, yaw: SPOTS.knotWall.yaw + far * 0.5 };
        if (!(await loan.walkTo(there, seif.person.headPosition(new Vector3())))) return;
        const knotAt = (): Vector3 => seif.person.right.palmWorld(m4) && at.setFromMatrixPosition(m4).add(new Vector3(0, 0.05, 0));
        // From the side, off the town's shoulder, a little above: both of them and the hands between them, never
        // from behind her (the camera there looked at her back with Seif hidden past it, or faded at the lens).
        const mid = new Vector3((p.person.position.x + seif.person.position.x) / 2, 0, (p.person.position.z + seif.person.position.z) / 2);
        const gy = ground(mid.x, mid.z);
        // He holds his hand out to her, palm up, at the height of his chest: the knot is tied over it.
        const toward = new Vector3(p.person.position.x - seif.person.position.x, 0, p.person.position.z - seif.person.position.z).normalize();
        const holdOut = (): Matrix4 => {
          held.set(seif.person.position.x + toward.x * 0.34, gy + 1.0, seif.person.position.z + toward.z * 0.34);
          return palmAt(m4b, held, toward, new Vector3(0, 1, 0));
        };
        await offerHand.lay('R', holdOut, new Vector3(0, 1, 0), 'open').catch(() => {});
        loan.view({ position: new Vector3(mid.x - 2.6, gy + 1.75, mid.z - far * 1.1), target: new Vector3(mid.x + 0.15, gy + 1.05, mid.z), fov: 38 }, 0.8);
        for (let i = 0; i < 2 && !loan.left(); i++) {
          await knot.R.lay('R', () => palmAt(m4, knotAt(), new Vector3(Math.sin(p.person.yaw), 0, Math.cos(p.person.yaw)), new Vector3(0, -1, 0)), new Vector3(0, 1, 0), 'plate').catch(() => {});
          await s.time.wait(1.4);
          await knot.R.lift(new Vector3(0, 1, 0));
          await s.time.wait(0.6);
        }
        loan.view(null, 0.8);
        await offerHand.lift(new Vector3(0, 1, 0));
      });
      offerHand.clear();
      return 'knot';
    }
    along.stop();
    return 'silence';
  };

  return {
    id: 'sea-bracelets', title: T.title, notice: T.notice, beats: ['sea-night'],
    at: () => (along.going ? seif.person.position : where), radius: 10,
    get leave() { return along.going ? Infinity : 50; },
    actors: [seif, cartMan], endings: T.endings,
    run: async (s) => {
      await homes.ready(s);
      try { return await story(s); } finally { along.stop(); gaze.clear(); wrist.clear(); knot.R.clear(); offerHand.clear(); }
    },
    update: (dt) => {
      homes.update();
      along.update(dt);
      gaze.update();
      wrist.update();
      knot.R.update();
      offerHand.update();
      // The bracelets hang from his left fingers; the tied one sits on her wrist.
      seif.person.left.palmWorld(m4);
      onHand.position.setFromMatrixPosition(m4);
      onHand.quaternion.setFromRotationMatrix(m4);
      onHand.visible = seif.person.object.visible;
      if (tied || sh.day.bracelet) {
        me.person.left.palmWorld(m4);
        worn.position.setFromMatrixPosition(m4);
        worn.quaternion.setFromRotationMatrix(m4);
        worn.translateY(-0.07);
        worn.visible = true;
      }
      // Waiting at the stand, he holds the bracelets up to whoever passes, now and then.
      offer += dt;
      if (offer > 8 && !along.going && !seif.walker.busy && !eating) {
        offer = 0;
        seif.person.play(clip(seif, 'look'), { upperBody: true, fade: 0.5 });
      }
      if (eating > 0) {
        eating += dt;
        bite -= dt;
        if (bite <= 0 && seif.hands.item === potato) { bite = 5; void seif.hands.moveTo(BITE, { seconds: 0.5 }).then(() => seif.hands.moveTo(potato.spec.carry, { seconds: 0.5 })).catch(() => {}); }
        potato.position(at);
        puffs.forEach((m, i) => {
          const k = (eating * 0.5 + i / puffs.length) % 1;
          m.visible = seif.hands.item === potato;
          m.position.set(at.x, at.y + 0.08 + k * 0.4, at.z);
          m.scale.setScalar(0.6 + k * 1.6);
        });
        if (eating > 16 && seif.hands.item === potato) { recall(potato, [seif.hands]); potato.object.visible = false; for (const m of puffs) m.visible = false; eating = 0; }
      }
    },
    reset: () => {
      along.stop();
      gaze.clear();
      wrist.clear();
      knot.R.clear();
      offerHand.clear();
      recall(potato, [seif.hands, cartMan.hands]);
      potato.object.visible = false;
      for (const m of puffs) m.visible = false;
      eating = 0;
      rings[0].visible = !sh.day.bracelet;
      still(seif);
      homes.later(seif);
      homes.later(cartMan);
    },
    dispose: () => release(c),
  };
};
