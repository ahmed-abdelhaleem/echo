import { BoxGeometry, CylinderGeometry, Group, Vector3 } from 'three';
import { seatAt, SeatBook } from '../../open/seats';
import { grip, type ItemSpec } from '../../play/item';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { quiet, whenFree, Gaze, type Props } from '../shared/kit';
import { clip, crate, framed, giveRoom, groundOf, holdNow, Homes, passedBy, person, prop, recall, release, shared, skiff, still, stow, walk, yawTo } from './kit';
import { kneeOver, layNet, mending, net } from './net';
import { SPOTS } from './spots';
import { PHOTO as T } from './words';

/** A visitor's camera, held in both hands. */
function camera(p: Props): ItemSpec {
  const g = new Group();
  g.add(p.solid([p.part(new BoxGeometry(0.13, 0.085, 0.07), 0x1e1e20, 0, 0.0425), p.part(new CylinderGeometry(0.03, 0.03, 0.06, 12), 0x2a2a2e, 0, 0.04, 0.06, Math.PI / 2)]));
  return {
    id: 'visitor-camera', object: g, zoom: 30, shape: { kind: 'box', min: [-0.065, 0, -0.035], max: [0.065, 0.085, 0.035] },
    main: grip([0.065, 0.04, 0], [0, 1, 0], [-1, 0, 0], 'wrap', [1, 0, 0]),
    second: grip([-0.065, 0.04, 0], [0, 1, 0], [1, 0, 0], 'wrap', [-1, 0, 0]),
    inspect: LOW, carry: LOW,
  };
}
/** At the chest, looking at the screen; raised to the eye. */
const LOW = { right: 0.02, up: -0.22, forward: 0.3, pitch: 0.3, yaw: Math.PI };
const EYE = { right: 0.0, up: 0.36, forward: 0.16, pitch: 0, yaw: Math.PI };

/**
 * Design 1.3, `sea-photo`. Amm Gaber mends a net on a fish crate by the bollard (the crate is
 * why he sits). A visitor lifts a camera; Gaber turns his face to the water. The visitor asks
 * Yara to ask for him. Each answer ends with the camera doing something plain: a picture taken
 * on Gaber's terms, the hulls instead, or the visitor trying the words himself.
 *
 * In the afternoon the small boat from the morning lies on the slip, with a crate in it if it
 * went out.
 */
export const gabersPicture: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const gaber = await person(c, 'gaber', SPOTS.gaber);
  const visitor = await person(c, 'tourist', SPOTS.visitor);
  giveRoom(c, [gaber, visitor]);
  const homes = new Homes(c.stage.camera);
  const gaze = new Gaze();
  const seats = new SeatBook([seatAt('gaber', SPOTS.gaber.x, SPOTS.gaber.z, SPOTS.gaber.yaw, 'crate', ground)]);
  const seat = seats.get('gaber')!;
  // His crate is the place's (places/redsea/harbour.ts), and so is the net spread before it.
  const theNet = net(sh.props, 1.8, kneeOver(seat.y, ground(seat.x, seat.z)));
  layNet(theNet, seat);
  c.place.scene.add(theNet);
  c.place.world.box('photo crate', seat.x, seat.z, 0.5, 0.36, { yaw: seat.yaw, y1: seat.y });
  const sitDown = (): void => { gaber.person.seat = seats.pose('gaber', ground, 'm_sit_chair_idle_neutral_01'); };
  sitDown();
  const mend = mending(gaber);
  homes.add(gaber, SPOTS.gaber, () => { gaber.home(); sitDown(); });
  homes.add(visitor, SPOTS.visitor, () => visitor.home());

  // The morning's small boat, back on the slip; a crate of fish in it if it went out.
  const L = 4.2;
  const boat = skiff(sh, L, 4, 5);
  boat.rotation.order = 'YXZ';
  const aft = Math.max(ground(SPOTS.skiff.x - L / 2, SPOTS.skiff.z) + 0.42, 0);
  const fore = Math.max(ground(SPOTS.skiff.x + L / 2, SPOTS.skiff.z) + 0.12, 0);
  boat.position.set(SPOTS.skiff.x + 0.6, (aft + fore) / 2, SPOTS.skiff.z);
  boat.rotation.set(Math.atan2(aft - fore, L), SPOTS.skiff.yaw, 0);
  const catchBox = crate(sh.props, 0.5, 0.25, 0.34, 0xd8d4c8);
  catchBox.position.set(0, 0.0, -0.4);
  boat.add(catchBox);
  c.place.scene.add(boat);

  const cam = prop(c.place.scene, camera(sh.props), SPOTS.visitor.x, -50, SPOTS.visitor.z);
  cam.object.visible = false;
  const where = new Vector3(SPOTS.bollard.x, 0, SPOTS.bollard.z);
  const away = new Vector3(SPOTS.gaber.x + 8, 2, SPOTS.gaber.z + 4);

  /** The camera up to his eye for a moment, a click, and down again. */
  const shoot = async (s: MomentStage, at: Vector3): Promise<void> => {
    visitor.person.lookTarget = at;
    await visitor.hands.moveTo(EYE, { seconds: 0.8 });
    await s.time.wait(0.9);
    s.sound('camera', visitor.person.position);
    await s.time.wait(0.6);
    await visitor.hands.moveTo(LOW, { seconds: 0.7 });
  };

  const story = async (s: MomentStage): Promise<string> => {
    const p = s.player;
    const passed = passedBy(s, () => where, 9, 15);
    if (!(await whenFree(s, () => where, 17))) return 'silence';
    // The camera comes up; Gaber turns his face to the water and goes on mending.
    if (visitor.hands.item !== cam) await holdNow(visitor, cam, LOW);
    visitor.person.lookTarget = gaber.person.headPosition(new Vector3());
    await visitor.hands.moveTo({ ...EYE, up: 0.2 }, { seconds: 0.8 });
    gaber.person.lookTarget = away;
    await s.time.wait(0.8);
    await visitor.hands.moveTo(LOW, { seconds: 0.6 });
    await walk(c, visitor, { x: p.person.position.x + (SPOTS.visitor.x - p.person.position.x) * 0.5, z: p.person.position.z + (SPOTS.visitor.z - p.person.position.z) * 0.5, yaw: yawTo(visitor.person.position, p.person.position) }, 1.2).catch(() => {});
    gaze.set(visitor, p);
    await s.say(visitor, 'Visitor', T.visitor);
    const said = await s.offer([
      { id: 'ask', label: `(to Gaber) "${T.replies.ask}"` },
      { id: 'boats', label: `(to the visitor) "${T.replies.boats}"` },
      { id: 'words', label: `"${T.replies.words}"` },
    ], () => passed());
    gaze.clear();
    const unframe = said ? framed(c, s, [gaber, visitor]) : null;
    try {
      if (said === 'ask') {
        gaber.person.lookTarget = null;
        gaze.set(gaber, p);
        await s.say(p, 'Yara', T.replies.ask);
        gaze.set(gaber, visitor);
        await s.say(gaber, 'Gaber', T.gaber);
        gaber.person.nod();
        await shoot(s, gaber.person.headPosition(new Vector3()));
        visitor.person.nod();
        quiet(s.say(visitor, 'Visitor', T.thanks));
        await stow(visitor, cam);
        // A breath before the camera goes back to her: he is mending again, the visitor looking at his screen.
        await s.time.wait(1.6);
        return 'ask';
      }
      if (said === 'boats') {
        await s.say(p, 'Yara', T.replies.boats);
        visitor.person.nod();
        gaze.set(visitor, null);
        await walk(c, visitor, { x: SPOTS.bollard.x - 1.2, z: SPOTS.hulls.z - 4, yaw: yawTo({ x: SPOTS.bollard.x - 1.2, z: SPOTS.hulls.z - 4 }, SPOTS.hulls) }, 1.2);
        await shoot(s, new Vector3(SPOTS.hulls.x, 1, SPOTS.hulls.z));
        await shoot(s, new Vector3(SPOTS.hulls.x + 3, 1, SPOTS.hulls.z - 2));
        await stow(visitor, cam);
        return 'boats';
      }
      if (said === 'words') {
        await s.say(p, 'Yara', T.replies.words);
        await walk(c, visitor, { x: SPOTS.gaber.x - 1.4, z: SPOTS.gaber.z + 1.2, yaw: yawTo({ x: SPOTS.gaber.x - 1.4, z: SPOTS.gaber.z + 1.2 }, SPOTS.gaber) }, 1.1);
        gaze.set(visitor, gaber);
        await s.say(visitor, 'Visitor', T.tries);
        gaber.person.lookTarget = null;
        gaze.set(gaber, visitor);
        gaber.person.play(clip(gaber, 'laugh'), { upperBody: true, fade: 0.3 });
        await s.time.wait(1.2);
        gaber.person.nod();
        await s.time.wait(1.0);
        await shoot(s, gaber.person.headPosition(new Vector3()));
        quiet(s.say(visitor, 'Visitor', T.thanks));
        await stow(visitor, cam);
        await s.time.wait(1.6);
        return 'words';
      }
    } finally { await unframe?.(); }
    // Nothing said: he lowers the camera and puts it away.
    await stow(visitor, cam);
    return 'silence';
  };

  return {
    id: 'sea-photo', title: T.title, notice: T.notice, beats: ['sea-afternoon'],
    at: where, radius: 13, leave: 50, actors: [gaber, visitor], endings: T.endings,
    run: async (s) => {
      await homes.ready(s);
      try { return await story(s); } finally {
        gaze.clear();
        gaber.person.lookTarget = null;
      }
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      mend.update(dt);
      catchBox.visible = sh.day.wind === 'push';
    },
    reset: () => {
      gaze.clear();
      recall(cam, [visitor.hands]);
      cam.object.visible = false;
      visitor.hands.reset();
      still(visitor);
      gaber.person.lookTarget = null;
      homes.later(gaber);
      homes.later(visitor);
    },
    dispose: () => release(c),
  };
};
