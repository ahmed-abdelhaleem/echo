import { Matrix4, Vector3 } from 'three';
import { seatAt, SeatBook } from '../../open/seats';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { quiet, whenFree, Gaze } from '../shared/kit';
import {
  clip, giveRoom, groundOf, Homes, palmAt, passedBy, person, release, shared, skiff, still, Touch, TRANSOM, walk, yawTo,
} from './kit';
import { kneeOver, layNet, mending, net } from './net';
import { SPOTS } from './spots';
import { WIND as W } from './words';

const SKIFF_LENGTH = 4.2;
/** How far the boat goes down the slip under their hands, and they with it. */
const PUSH = 1.9;

/**
 * Design 1.3, `sea-wind`. At the slip Sayed has both hands on the small boat's transom and keeps
 * looking across at Captain Fathy, who coils a line on his deck; Amm Gaber mends a net on a
 * crate. When Yara comes by with the bread they put it to her. Push off with him (hands on the
 * transom, three steps down the slip, he rows out and stays inside the moles), side with the
 * captain (he ties the painter back on its ring), or point him to the nets and the yard (he sits
 * on the next crate). Walking on is told back too.
 */
export const wind: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const sayed = await person(c, 'sayed', SPOTS.sayed);
  const fathy = await person(c, 'fathy', SPOTS.fathy);
  const gaber = await person(c, 'gaber', SPOTS.gaberMorning);
  giveRoom(c, [sayed, gaber]);
  const camera = c.stage.camera;
  const homes = new Homes(camera);
  const gaze = new Gaze();

  // Fathy's boat is the place's, moored at his berth (places/redsea/harbour.ts: 12.5 m, bow east,
  // centred 66.9 m out); he stands on its after deck, so his ground there is the deck.
  const DECK = 0.32;
  const onDeck = (x: number, z: number): boolean => x > 60.9 && x < 72.9 && Math.abs(z - SPOTS.fathy.z) < 1.3;
  fathy.person.ground = (x, z) => (onDeck(x, z) ? DECK : ground(x, z));
  fathy.home();

  // The small boat on the slip, stern to the quay, its keel lying on the slip's slope.
  const boat = skiff(sh, SKIFF_LENGTH, 4, 5);
  c.place.scene.add(boat);
  boat.rotation.order = 'YXZ';
  const placeBoat = (x: number, z: number, yaw: number): void => {
    const fx = Math.sin(yaw) * SKIFF_LENGTH / 2;
    const fz = Math.cos(yaw) * SKIFF_LENGTH / 2;
    // The keel is 0.42 under the waterline at the transom and 0.12 at the stem; afloat it is level.
    const aft = Math.max(ground(x - fx, z - fz) + 0.42, 0);
    const fore = Math.max(ground(x + fx, z + fz) + 0.12, 0);
    boat.position.set(x, (aft + fore) / 2, z);
    boat.rotation.set(Math.atan2(aft - fore, SKIFF_LENGTH), yaw, 0);
    boat.updateMatrixWorld(true);
  };
  placeBoat(SPOTS.skiff.x, SPOTS.skiff.z, SPOTS.skiff.yaw);
  const stern = (): Vector3 => boat.localToWorld(new Vector3(0, TRANSOM - 0.04, -SKIFF_LENGTH / 2 + 0.05));

  // Gaber's crate and net; a second crate beside it for Sayed if he is sent to the nets.
  const seats = new SeatBook([
    seatAt('gaber', SPOTS.gaberMorning.x, SPOTS.gaberMorning.z, SPOTS.gaberMorning.yaw, 'crate', ground),
    seatAt('sayed', SPOTS.sayedCrate.x, SPOTS.sayedCrate.z, SPOTS.sayedCrate.yaw, 'crate', ground),
  ]);
  // The crates themselves are the place's (places/redsea/harbour.ts); only their footing is added here.
  for (const s of seats.all) c.place.world.box(`wind crate ${s.id}`, s.x, s.z, 0.5, 0.36, { yaw: s.yaw, y1: s.y });
  const crateG = seats.get('gaber')!;
  const theNet = net(sh.props, 1.6, kneeOver(crateG.y, ground(crateG.x, crateG.z)));
  layNet(theNet, crateG);
  c.place.scene.add(theNet);
  const seatGaber = (): void => { gaber.person.seat = seats.pose('gaber', ground, 'm_sit_chair_idle_neutral_01'); };
  seatGaber();
  const mend = mending(gaber);

  const hands = { sayed: new Touch(sayed), yara: new Touch(c.place.actors[0]) };
  const m4 = new Matrix4();
  /** A palm on the transom, `across` metres to the right of the boat's centre line, pushing toward the bow. */
  const onTransom = (across: number) => (): Matrix4 => {
    const s = boat.localToWorld(new Vector3(-across, TRANSOM - 0.04, -SKIFF_LENGTH / 2 + 0.02));
    const yaw = boat.rotation.y;
    return palmAt(m4, s, new Vector3(0, 1, 0), new Vector3(Math.sin(yaw), 0, Math.cos(yaw)));
  };
  const FROM = new Vector3(0, 0.3, 0);

  homes.add(sayed, SPOTS.sayed, () => { sayed.home(); sayed.person.seat = null; });
  homes.add(fathy, SPOTS.fathy, () => fathy.home());
  homes.add(gaber, SPOTS.gaberMorning, () => { gaber.home(); seatGaber(); });

  /** What is going on with the boat, whoever is watching. */
  let state: 'waiting' | 'pushing' | 'rowing' | 'tied' | 'ashore' = 'waiting';
  let row = 0;
  /** Where the boat is and which way it heads once it is off the slip. */
  const keel = { x: 0, z: 0, yaw: 0 };
  let idle = 0;
  let line = 0;

  /** Sayed's morning before anyone comes: a hand on the transom, a look at the sky, a word across to Fathy. */
  const busy = (dt: number): void => {
    if (state !== 'waiting' || homes.waiting(sayed)) return;
    idle -= dt;
    if (idle > 0) return;
    idle = 7 + (line % 3) * 2;
    if (!hands.sayed.touching && !sayed.walker.busy) void hands.sayed.lay('R', onTransom(-0.28), FROM, 'plate').catch(() => {});
    if (line % 2 === 0) sayed.person.play(clip(sayed, 'talk'), { upperBody: true, fade: 0.4 });
    else fathy.person.play('m_idle_look_around_01', { fade: 0.6 });
    line++;
  };

  const story = async (s: MomentStage): Promise<string> => {
    const me = s.player;
    const near = (): Vector3 => new Vector3(SPOTS.slip.x, 0, SPOTS.slip.z);
    const passed = passedBy(s, near, 11, 19);
    if (!(await whenFree(s, near, 19))) return 'silence';
    gaze.set(sayed, me);
    await s.say(sayed, 'Sayed', W.sayed);
    gaze.set(fathy, sayed);
    gaze.set(sayed, fathy);
    fathy.person.play(clip(fathy, 'talk'), { upperBody: true, fade: 0.4 });
    await s.say(fathy, 'Fathy', W.fathy);
    gaze.set(sayed, me);
    gaze.set(fathy, me);
    const said = await s.offer([
      { id: 'push', label: W.replies.push },
      { id: 'captain', label: `"${W.replies.captain}"` },
      { id: 'nets', label: `"${W.replies.nets}"` },
    ], () => passed());
    if (said === null) {
      // Nobody waits on her: back to the boat and the argument.
      gaze.clear();
      quiet(s.say(sayed, 'Sayed', W.idle[0]));
      return 'silence';
    }
    if (said === 'push') {
      sh.day.wind = 'push';
      await pushOff(s);
      return 'push';
    }
    if (said === 'captain') {
      sh.day.wind = 'captain';
      state = 'tied';
      fathy.person.nod();
      await hands.sayed.lift(FROM);
      // The painter back on its ring: a reach down to the quay edge.
      await walk(c, sayed, { x: SPOTS.ring.x - 0.55, z: SPOTS.ring.z, yaw: yawTo({ x: SPOTS.ring.x - 0.55, z: SPOTS.ring.z }, SPOTS.ring) }, 1.2);
      const ring = new Vector3(SPOTS.ring.x, ground(SPOTS.ring.x, SPOTS.ring.z) + 0.5, SPOTS.ring.z);
      await sayed.hands.reach('R', () => palmAt(m4, ring, new Vector3(1, 0, 0), new Vector3(0, -1, 0)), new Vector3(0, 1, 0), 'wrap', { seconds: 0.8 });
      await s.time.wait(1.4);
      await sayed.hands.letGo('R', new Vector3(0, 1, 0), 0.5);
      gaze.clear();
      return 'captain';
    }
    sh.day.wind = 'nets';
    state = 'ashore';
    await hands.sayed.lift(FROM);
    gaber.person.nod();
    gaze.set(gaber, sayed);
    const crateSpot = seats.get('sayed')!;
    await walk(c, sayed, { x: crateSpot.x + Math.sin(crateSpot.yaw) * 0.5, z: crateSpot.z + Math.cos(crateSpot.yaw) * 0.5, yaw: crateSpot.yaw }, 1.3);
    sayed.person.seat = seats.pose('sayed', ground, 'm_sit_chair_idle_relaxed_01');
    gaze.set(sayed, gaber);
    return 'nets';
  };

  /** Hands on the transom at hip height, three steps down the slip, and he rows out inside the moles. */
  const pushOff = async (s: MomentStage): Promise<void> => {
    state = 'pushing';
    gaze.clear();
    const done = await s.borrow(async (loan) => {
      const me = s.player;
      const st = stern();
      // On the boat's right (Sayed has the left), behind the transom's corner: never under the gunwale.
      const stand = { x: st.x - Math.sin(boat.rotation.y) * 0.66 - Math.cos(boat.rotation.y) * 0.3, z: st.z - Math.cos(boat.rotation.y) * 0.66 + Math.sin(boat.rotation.y) * 0.3, yaw: boat.rotation.y };
      if (!(await loan.walkTo(stand, st))) return false;
      if (loan.left()) return false;
      // Both hands on the transom; with the bread in her right, the left one only.
      await Promise.all([hands.yara.lay('L', onTransom(0.2), FROM).catch(() => {}), me.hands.item ? null : hands.yara.lay('R', onTransom(0.42), FROM).catch(() => {})]);
      // Three steps together, as far as the boat goes, so the hands stay on it.
      const from = boat.position.x;
      const fwd = { x: Math.sin(boat.rotation.y), z: Math.cos(boat.rotation.y) };
      void walk(c, sayed, { x: sayed.person.position.x + fwd.x * PUSH, z: sayed.person.position.z + fwd.z * PUSH, yaw: boat.rotation.y }, 0.6);
      void me.walker.goTo(me.person.position.x + fwd.x * PUSH, me.person.position.z + fwd.z * PUSH, boat.rotation.y, 0.6);
      s.sound('scrape', boat.position);
      await s.time.run(3.3, (k) => { const e = k * k * (3 - 2 * k); placeBoat(from + fwd.x * PUSH * e, SPOTS.skiff.z + fwd.z * PUSH * e, SPOTS.skiff.yaw); });
      return true;
    });
    await hands.yara.lift(FROM);
    await hands.sayed.lift(FROM);
    if (!done) {
      // She stepped away: he pushes it off alone.
      const from = boat.position.x;
      await s.time.run(2.5, (k) => placeBoat(from + (SPOTS.skiff.x + PUSH - from) * k, SPOTS.skiff.z, SPOTS.skiff.yaw));
    }
    // He steps in over the transom onto the stern thwart, a hand on the outboard's tiller.
    keel.x = boat.position.x;
    keel.z = boat.position.z;
    keel.yaw = SPOTS.skiff.yaw;
    sayed.manual = true;
    state = 'rowing';
    row = 0;
  };

  /**
   * The boat out in the basin: straight off the slip first, slowly (he is still climbing in),
   * then steered round toward a slow oval inside the moles (x 74..118, z -72..-36), never past
   * the light, turning no faster than a small boat turns.
   */
  const rowing = (dt: number): void => {
    if (state !== 'rowing') return;
    row += dt;
    let speed = Math.min(0.5 + row * 0.12, 1.4);
    // Straight out until clear of Fathy's berth (it ends at x 73), then round.
    if (row > 4 && keel.x > 76) {
      // A point on the oval a little ahead of where he is round it.
      const a = Math.atan2((keel.z + 54) / 18, (keel.x - 96) / 22) - 0.5;
      const want = Math.atan2(96 + Math.cos(a) * 22 - keel.x, -54 + Math.sin(a) * 18 - keel.z);
      const turn = Math.atan2(Math.sin(want - keel.yaw), Math.cos(want - keel.yaw));
      keel.yaw += Math.max(-0.22 * dt, Math.min(0.22 * dt, turn));
    }
    if (row <= 4) speed = 0.35 + row * 0.08;
    keel.x += Math.sin(keel.yaw) * speed * dt;
    keel.z += Math.cos(keel.yaw) * speed * dt;
    const yaw = keel.yaw;
    if (ground(keel.x - Math.sin(yaw) * SKIFF_LENGTH / 2, keel.z - Math.cos(yaw) * SKIFF_LENGTH / 2) > -0.45) placeBoat(keel.x, keel.z, yaw);
    else {
      boat.position.set(keel.x, Math.sin(row * 1.3) * 0.03, keel.z);
      boat.rotation.set(Math.sin(row * 0.9) * 0.02, yaw, Math.sin(row * 1.1) * 0.03);
      boat.updateMatrixWorld(true);
    }
    // Sayed on the stern thwart facing the bow: he sits down into it over the seat's own fade.
    const hip = boat.localToWorld(new Vector3(0, 0.34, -SKIFF_LENGTH / 2 + 0.6));
    sayed.person.seat ??= { hip: new Vector3(), yaw: 0, clip: 'm_sit_chair_idle_neutral_01', fade: 0.9 };
    sayed.person.seat.hip.copy(hip);
    sayed.person.seat.yaw = yaw;
    if (sayed.person.seated > 0.98) {
      sayed.person.position.set(hip.x, boat.position.y, hip.z);
      sayed.person.yaw = yaw;
    }
  };

  return {
    id: 'sea-wind', title: W.title, notice: W.notice, beats: ['sea-morning'],
    at: new Vector3(SPOTS.slip.x, 0, SPOTS.slip.z), radius: 15, leave: 50, actors: [sayed, fathy, gaber],
    endings: W.endings,
    run: async (s) => {
      await homes.ready(s);
      try { return await story(s); } finally { gaze.clear(); }
    },
    update: (dt) => {
      homes.update();
      busy(dt);
      rowing(dt);
      hands.sayed.update();
      hands.yara.update();
      mend.update(dt);
      gaze.update();
    },
    reset: () => {
      gaze.clear();
      hands.yara.clear();
      hands.sayed.clear();
      sayed.manual = false;
      sayed.person.seat = null;
      if (state === 'rowing') still(sayed);
      // The morning is over or begun again: the boat is on the slip.
      if (state !== 'rowing' || !homes.sees(boat.position)) placeBoat(SPOTS.skiff.x, SPOTS.skiff.z, SPOTS.skiff.yaw);
      state = 'waiting';
      idle = 0;
      for (const a of [sayed, fathy, gaber]) homes.later(a);
    },
    dispose: () => release(c),
  };
};
