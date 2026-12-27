import { BoxGeometry, Vector3 } from 'three';
import { seatPose } from '../../open/seat-pose';
import type { Drop } from '../../places/place';
import type { Item } from '../../play/item';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { hideFar } from '../shared/kit';
import { at, before, furnish, giveWay, groundOf, Homes, makeRoom, mirror, Palm, person, prop, recall, release, round, shared, silence, whenFree } from './kit';
import { fillOf, GLASS_DRINK, GLASS_HELD, GLASS_TAKE, setFill, SPOUT, stream, teaGlass, teapot, teaTable, tray } from './props';
import { DATES, DO, HEIGHT, TEA } from './spots';

/** The glass held out to somebody standing, from the bench. */
const OUT = { right: -0.12, up: -0.3, forward: 0.6, pitch: 0, yaw: 0.4 };
/** The stool his tray stands on: elbow height for a man on the bench, and high enough that nobody standing has to squat to it. */
const TABLE = 0.62;

/**
 * `siwa-tea`, The third glass. Afternoon toward dusk, the bench outside the barber's. Hagg
 * Suleiman sits by his tea tray, pouring; he has given Omar two glasses today. As Omar comes
 * by he pours a third, very sweet, and holds it out. Omar does not have to stop.
 */
export const tea: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const scene = c.place.scene;
  const me = c.place.actors[0];
  const suleiman = await person(c, sh, 'suleiman', TEA.suleiman);
  giveWay([suleiman], me);
  makeRoom(c, [suleiman]);
  const T = TEA.tray;
  const gy = ground(T.x, T.z);

  // The bench against the barber's front; his tray on a stool at its east end, at his left hand.
  const bench = sh.props.solid([
    sh.props.part(new BoxGeometry(2.0, 0.06, 0.42), 0x7a6040, 0, HEIGHT.bench - 0.03),
    sh.props.part(new BoxGeometry(0.08, HEIGHT.bench - 0.06, 0.38), 0x5a4630, -0.9, (HEIGHT.bench - 0.06) / 2),
    sh.props.part(new BoxGeometry(0.08, HEIGHT.bench - 0.06, 0.38), 0x5a4630, 0.9, (HEIGHT.bench - 0.06) / 2),
  ]);
  bench.position.set(TEA.bench.x, ground(TEA.bench.x, TEA.bench.z), TEA.bench.z);
  bench.rotation.y = TEA.bench.yaw;
  furnish(c, bench, 'tea bench', TEA.bench.x, TEA.bench.z, 2.0, 0.42, HEIGHT.bench + 0.05);
  const table = teaTable(sh.props, TABLE);
  table.position.set(T.x, gy, T.z);
  table.scale.set(0.8, 1, 0.9);
  const plate = tray(sh.props);
  plate.position.set(T.x, gy + TABLE, T.z);
  for (const o of [table, plate]) { o.userData.stays = true; scene.add(o); }
  c.place.world.box('tea stool', T.x, T.z, 0.4, 0.36, { y1: gy + TABLE }).stays = true;
  // Two glasses drunk already today, and the third.
  const used = [teaGlass(sh.props, 'used-1', 0.08), teaGlass(sh.props, 'used-2', 0.05)];
  used.forEach((g, i) => { g.object.position.set(T.x + 0.06 + i * 0.03, gy + TABLE + 0.012, T.z - 0.09 + i * 0.13); scene.add(g.object); });
  const glassSpec = { ...teaGlass(sh.props, 'tea-glass', 0), hand: 'L' as const };
  const third = prop(scene, glassSpec, T.x - 0.08, gy + TABLE + 0.012, T.z + 0.05);
  const glassHome = third.home.clone();
  const pot = teapot(sh.props);
  // Handle toward him (west), spout away; its origin is the handle's grip, 7 cm up.
  const potHome = at(T.x + 0.02, gy + TABLE + 0.082, T.z + 0.1, Math.PI / 2);
  /** Where things on the tray are in his body's space: left of him is +x, forward +z. */
  const body = (x: number, z: number): [number, number] => [x - TEA.suleiman.x, z - TEA.suleiman.z];
  const [potL, potF] = body(T.x + 0.02, T.z + 0.1);
  const [glassL, glassF] = body(T.x - 0.08, T.z + 0.05);
  const [ownL, ownF] = body(T.x + 0.06, T.z - 0.09);
  const putPot = (): void => { pot.position.setFromMatrixPosition(potHome); pot.quaternion.setFromRotationMatrix(potHome); pot.updateMatrixWorld(true); };
  putPot();
  const pour = stream(sh.props);
  scene.add(pot, pour);

  const seat = seatPose({ x: TEA.suleiman.x, y: ground(TEA.suleiman.x, TEA.suleiman.z) + HEIGHT.bench, z: TEA.suleiman.z, yaw: TEA.suleiman.yaw, kind: 'bench' }, 'm_sit_chair_idle_relaxed_01', 0.05, ground);
  const sit = (): void => { suleiman.person.seat = { ...seat, hip: seat.hip.clone(), feet: seat.feet && { L: seat.feet.L.clone(), R: seat.feet.R.clone() } }; };
  const homes = new Homes(c.stage.camera);
  homes.add(suleiman, TEA.suleiman, () => { suleiman.home(); sit(); suleiman.person.object.visible = true; });
  sit();
  /** His left hand does the pouring, the tray being on his left; the right rests on his knee. */
  const hand = new Palm(suleiman.person, 'L');
  const L = (left: number, up: number, fwd: number, pose: 'wrap' | 'mug' = 'wrap') => mirror(round(left, up, fwd, pose));

  // The glass can be set down on his tray or on the date shop's counter across the square.
  const ledge = (id: string, prompt: string, x: number, y: () => number, z: number): Drop => ({
    id, prompt, accepts: [third.id], at: new Vector3(x, 0.9, z), stand: { x, z: z - 0.62, yaw: 0 }, reach: 1.5, where: () => at(x, y(), z),
  });
  const drops: Drop[] = [
    // From the stool's far side, across the tray from him: never in over his knees.
    { ...ledge('siwa-tea-tray', 'Put the glass back on the tray', T.x - 0.08, () => gy + TABLE + 0.012, T.z + 0.05), stand: { x: T.x + 0.6, z: T.z + 0.12, yaw: -Math.PI / 2 } },
    ledge('siwa-tea-counter', 'Leave the glass on the counter', DATES.counter.x - 0.9, () => ground(DATES.counter.x, DATES.counter.z) + HEIGHT.counter, DATES.counter.z - 0.1),
    // Walked home with it: the glass goes inside the door, for the next time he passes the barber's (the car wants both hands).
    { id: 'siwa-tea-home', prompt: 'Leave the glass inside the door', accepts: [third.id], at: new Vector3(DO.home.x, 0.9, DO.home.z - 0.2), stand: { x: DO.home.x, z: DO.home.z + 0.55, yaw: Math.PI }, reach: 1.6, where: () => at(DO.home.x - 0.2, ground(DO.home.x, DO.home.z) + 0.88, DO.home.z - 0.45), onPlaced: () => { third.object.visible = false; } },
  ];
  c.place.drops.push(...drops);

  let last: MomentStage | null = null;
  const spout = new Vector3();
  const glassAt = new Vector3();
  /** How much of a pour is going on, 0 none; the stream runs from the spout down into the glass. */
  let pouring = 0;
  const showStream = (): void => {
    pour.visible = pouring > 0 && third.object.visible;
    if (!pour.visible) return;
    pot.updateMatrixWorld(true);
    spout.set(SPOUT.x, SPOUT.y - 0.07, SPOUT.z + 0.11).applyMatrix4(pot.matrixWorld);
    third.position(glassAt);
    const drop = Math.max(0.02, spout.y - (glassAt.y + 0.06));
    pour.position.set(glassAt.x, spout.y, glassAt.z);
    pour.scale.set(1, drop, 1);
  };

  /** Lift the pot with the right hand, pour from height into the glass on the tray, put the pot back. */
  const pourOne = async (time: MomentStage['time'], amount: number): Promise<void> => {
    await time.wait(hand.go(L(potL, TABLE + 0.082, potF), 0.7));
    hand.hold(pot);
    // From height: the spout over the glass, the hand well above it.
    await time.wait(hand.go(L(glassL - 0.02, TABLE + 0.5, glassF - 0.15), 0.9));
    pouring = 1;
    s0 = fillOf(third.spec);
    await time.run(1.6, (k) => setFill(third.spec, s0 + (amount - s0) * k));
    pouring = 0;
    await time.wait(hand.go(L(potL, TABLE + 0.082, potF), 0.8));
    hand.drop();
    putPot();
    hand.free();
  };
  let s0 = 0;

  /** He takes the full glass in his hand and holds it out toward whoever is passing. */
  const holdOut = async (): Promise<void> => {
    hand.free();
    await suleiman.hands.pickUp(third, OUT);
  };

  /** Omar takes it from his hand, in passing. True once it is his. */
  const takeIt = async (s: MomentStage): Promise<boolean> => {
    if (s.player.hands.item || suleiman.hands.item !== third) return false;
    const got = await s.borrow(async (loan) => {
      // His place on the bench is a good third of a metre behind his knees: measured from it, this leaves an arm and a bit between them.
      const stand = before(suleiman, 1.4);
      if (!(await loan.walkTo({ ...TEA.take, x: stand.x, z: stand.z }, third.position(new Vector3()))) || loan.left()) return false;
      if (suleiman.hands.item !== third) return false;
      await s.player.hands.receive(suleiman.hands, 'R', GLASS_TAKE, GLASS_HELD);
      s.sound('take-glass', third.position(new Vector3()));
      s.carry(third);
      return s.player.hands.item === third;
    });
    return got === true;
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    const near = (r: number) => (): boolean => s.distance(suleiman.person.position) < r;
    if (!(await whenFree(s, near(16)))) return null;
    await s.time.until(near(7.5), 30);
    if (!near(7.5)()) return 'quiet';
    // He pours the third as Omar comes by, very sweet, and holds it out.
    suleiman.person.lookTarget = s.player.person.headPosition(new Vector3());
    await pourOne(s.time, 0.9);
    await holdOut();
    await s.say(suleiman, 'Hagg Suleiman', 'That makes three, Omar. A man leaves on three.');
    let took = false;
    const prompt = s.prompt({ id: 'take', prompt: 'Take the glass', at: () => third.position(glassAt), reach: 1.4, run: async () => { if (!took) took = await takeIt(s); } });
    const quiet = silence(s, () => suleiman.person.position, 22, 8);
    const said = await s.offer([
      { id: 'three', label: '"Then three it is."' },
      { id: 'full', label: '"La, shukran, ya Hagg, I\'m full."' },
      { id: 'half', label: '"Half a glass, without sugar."' },
    ], () => took || quiet());
    prompt();
    if (said === 'three' || took) {
      if (!took) took = await takeIt(s);
      if (took) suleiman.person.nod();
      if (!took) await setBack();
      return took ? 'three' : 'quiet';
    }
    if (said === 'full') {
      await s.say(suleiman, 'Hagg Suleiman', 'Full is full. Go with God.');
      await setBack();
      return 'full';
    }
    if (said === 'half') {
      await s.say(suleiman, 'Hagg Suleiman', 'Without sugar it is only hot water.');
      // He pours it anyway: half the glass back into the pot and the pot over it again.
      await setBack();
      setFill(third.spec, 0.45);
      await pourOne(s.time, 0.5);
      await holdOut();
      const again = s.prompt({ id: 'take', prompt: 'Take the glass', at: () => third.position(glassAt), reach: 1.4, run: async () => { if (!took) took = await takeIt(s); } });
      await s.time.until(() => took || s.distance(suleiman.person.position) > 8, 25);
      again();
      if (!took) await setBack();
      return 'half';
    }
    // Nothing said, or walked on: he sets the glass back on the tray.
    await setBack();
    return 'quiet';
  };

  /** The glass goes back on the tray from his hand, still full. */
  const setBack = async (): Promise<void> => {
    if (suleiman.hands.item !== third) return;
    await suleiman.hands.putDown(glassHome.clone());
    suleiman.person.lookTarget = null;
  };

  // ---- drinking it walking: a sip, then another, without stopping. Run from update.
  const sips = { n: 0, t: 0, up: false };
  const drinking = (dt: number): void => {
    if (me.hands.item !== third) { sips.n = 0; sips.t = 0; sips.up = false; return; }
    sips.t += dt;
    if (!sips.up && sips.t > (sips.n === 0 ? 2.2 : 4.5) && fillOf(third.spec) > 0.05) {
      sips.up = true;
      sips.t = 0;
      void me.hands.moveTo(GLASS_DRINK, { seconds: 0.55 }).catch(() => {});
    } else if (sips.up && sips.t > 1.3) {
      sips.up = false;
      sips.t = 0;
      sips.n++;
      setFill(third.spec, fillOf(third.spec) - 0.32);
      if (me.hands.item === third) void me.hands.moveTo(GLASS_HELD, { seconds: 0.5 }).catch(() => {});
    }
  };

  // ---- his own afternoon: a sip of his own glass now and then, the pot warm on the tray.
  const own = { t: 3, step: 0 };
  const idle = (dt: number): void => {
    if (suleiman.hands.item) return;
    own.t -= dt;
    if (own.t > 0) return;
    if (own.step === 0) { hand.go(L(ownL, TABLE + 0.06, ownF, 'mug'), 0.8); own.t = 1.0; own.step = 1; }
    else if (own.step === 1) { hand.go(L(0.1, 1.22, 0.2, 'mug'), 0.7); own.t = 1.4; own.step = 2; }
    else if (own.step === 2) { hand.go(L(ownL, TABLE + 0.06, ownF, 'mug'), 0.7); own.t = 0.9; own.step = 3; }
    else { hand.free(); own.t = 7 + (suleiman.person.position.x * 7) % 3; own.step = 0; }
  };
  let story0 = false;

  return {
    id: 'siwa-tea', title: 'The third glass', notice: 'An old man on the bench by the barber\'s, a tea tray at his elbow.',
    beats: ['siwa-afternoon'], at: new Vector3(TEA.bench.x, 0, TEA.bench.z + 1), radius: 11, actors: [suleiman],
    get leave() { return me.hands.item === third ? Infinity : 30; },
    endings: {
      three: { title: 'You drank a third glass of tea', text: 'You drank a third glass of Hagg Suleiman\'s tea.' },
      full: { title: 'You thanked Hagg Suleiman', text: 'You thanked him and did not take the third glass.' },
      half: { title: 'You asked for half a glass', text: 'You asked for half a glass without sugar.' },
      quiet: { title: 'You crossed the square', text: 'You crossed the square while a man was pouring tea.' },
    },
    run: async (s) => {
      last = s;
      story0 = true;
      hand.clear();
      await homes.ready(s);
      try { return await story(s); } finally {
        story0 = false;
        pouring = 0;
        if (hand.holding) { hand.drop(); putPot(); }
        hand.free();
        // Never left holding it out: back on the tray.
        if (suleiman.hands.item === third) { suleiman.hands.detach(); third.setWorld(glassHome); third.captureRest(); }
        suleiman.person.lookTarget = null;
      }
    },
    update: (dt) => {
      // Whatever his hand carries goes where the hand went last frame.
      hand.after();
      homes.update();
      if (!story0) idle(dt);
      hand.update(dt);
      drinking(dt);
      showStream();
      hideFar(c.stage.camera.position, [suleiman]);
      pot.visible = suleiman.person.object.visible;
    },
    reset: () => {
      pouring = 0;
      hand.clear();
      own.t = 3;
      own.step = 0;
      if (last && me.hands.item === third) last.carry(null);
      suleiman.hands.reset();
      recall(third, [suleiman.hands, me.hands]);
      third.setWorld(glassHome);
      third.captureRest();
      third.home.copy(glassHome);
      setFill(third.spec, 0);
      third.object.visible = true;
      putPot();
      homes.later(suleiman);
      if (!homes.sees(suleiman.person.position)) homes.now(suleiman);
    },
    dispose: () => {
      for (const d of drops) { const i = c.place.drops.indexOf(d); if (i >= 0) c.place.drops.splice(i, 1); }
      release(c);
    },
  };
};

export type { Item };
