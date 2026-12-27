import { Vector3 } from 'three';
import { GroundSit } from '../../motion/ground-sit';
import { seatPose } from '../../open/seat-pose';
import type { Actor } from '../../places/place';
import type { Item } from '../../play/item';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import type { Vehicle } from '../../play/vehicle';
import { hideFar, walk, type StoryContext } from '../shared/kit';
import { at, flat, groundOf, mirror, Palm, person, pickUpWith, prop, recall, release, round, shared, stillNow, yawTo, type Shared } from './kit';
import { BLANKET_HELD, blanket, fillOf, setFill, SPOUT, stream, teaGlass, teapot, tray, wrap } from './props';
import { CAMP } from './spots';

/**
 * The camp in the dunes at night: the two visitors Omar drove out, Jonas on his back under
 * the stars, Leila cold on the rug; the pot on the embers and a tray of glasses. Shared by
 * the fire's moment (`siwa-stay`) and pouring the tea, made by whichever is built first.
 */
interface Camp {
  jonas: Actor & { home: () => void };
  leila: Actor & { home: () => void };
  jonasDown: GroundSit;
  leilaDown: GroundSit;
  /** Leila's two hands round a glass; Jonas's one, propped on an elbow. */
  hands: { jonas: Palm; leilaR: Palm; leilaL: Palm };
  /** The glass each holds once served, or null. */
  glass: { jonas: Item | null; leila: Item | null };
  /** Where Leila is: on the rug, moved out of the wind, in the car. */
  leilaAt: 'rug' | 'lee' | 'car' | 'going';
  /** The blanket round her shoulders, shown once she has it. */
  shawl: ReturnType<typeof wrap>;
  users: number;
}
const CAMPS = new WeakMap<object, Promise<Camp>>();

async function camp(c: StoryContext, sh: Shared): Promise<Camp> {
  let made = CAMPS.get(c.place);
  if (!made) {
    made = (async () => {
      const ground = groundOf(c);
      const jonas = await person(c, sh, 'jonas', CAMP.jonas);
      const leila = await person(c, sh, 'leila', CAMP.leila);
      const jonasDown = new GroundSit(jonas.person, ground);
      const leilaDown = new GroundSit(leila.person, ground);
      jonasDown.sit('lie-back', yawTo(CAMP.jonas, CAMP.fire) + Math.PI);
      jonasDown.update(10);
      leilaDown.sit('cross', CAMP.leila.yaw);
      leilaDown.update(10);
      const shawl = wrap(sh.props);
      shawl.visible = false;
      leila.person.object.add(shawl);
      return {
        jonas, leila, jonasDown, leilaDown, shawl, users: 0, leilaAt: 'rug' as const,
        hands: { jonas: new Palm(jonas.person, 'R'), leilaR: new Palm(leila.person, 'R'), leilaL: new Palm(leila.person, 'L') },
        glass: { jonas: null, leila: null },
      };
    })();
    CAMPS.set(c.place, made);
  }
  const k = await made;
  k.users++;
  return k;
}

/** Everyone back where the night begins: Jonas on his back, Leila on the rug, no glasses, no blanket. */
function settle(k: Camp, car: Vehicle | null): void {
  if (k.leilaAt === 'car' && car) { if (car.drop) car.drop(k.leila); else k.leila.person.seat = null; }
  for (const a of [k.jonas, k.leila]) { a.walker.cancel(); a.hands.reset(); stillNow(a); }
  for (const p of [k.hands.jonas, k.hands.leilaR, k.hands.leilaL]) { p.clear(); p.wobble.fill(0); }
  k.glass.jonas = k.glass.leila = null;
  k.shawl.visible = false;
  k.leilaAt = 'rug';
  k.jonasDown.release();
  k.jonas.home();
  k.jonasDown.sit('lie-back', yawTo(CAMP.jonas, CAMP.fire) + Math.PI);
  k.jonasDown.update(10);
  k.leilaDown.release();
  k.leila.home();
  k.leilaDown.sit('cross', CAMP.leila.yaw);
  k.leilaDown.update(10);
}

function letGo(c: StoryContext, k: Camp): void {
  if (--k.users > 0) return;
  k.jonasDown.release();
  k.leilaDown.release();
  k.shawl.removeFromParent();
  CAMPS.delete(c.place);
}

const toyotaOf = (c: StoryContext): Vehicle | null => c.place.vehicles?.find((v) => v.id === 'toyota') ?? null;

/**
 * `siwa-stay`, The cold side of the fire. Night, the camp. Nobody wants to leave; the question
 * is only how Leila gets warm. She says it quietly, so Jonas will not hear.
 */
export const stay: MomentBuilder = async (c) => {
  const sh = shared(c);
  const k = await camp(c, sh);
  const ground = groundOf(c);
  const scene = c.place.scene;
  const me = c.place.actors[0];
  const { jonas, leila } = k;
  // The blanket, folded in the pick-up's bed at the tailgate.
  const bedY = (): number => ground(CAMP.bed.x, CAMP.bed.z) + 0.92;
  const folded = prop(scene, blanket(sh.props), CAMP.bed.x + 0.3, bedY(), CAMP.bed.z, Math.PI / 2);
  const inBed = folded.home.clone();
  const log = seatPose({ x: CAMP.log.x, y: ground(CAMP.log.x, CAMP.log.z) + CAMP.log.top, z: CAMP.log.z, yaw: CAMP.log.yaw, kind: 'bench' }, 'f_sit_chair_idle_relaxed_01', 0.8, ground);
  let last: MomentStage | null = null;
  const leilaHead = (): Vector3 => leila.person.headPosition(new Vector3());

  /** She gets up off the rug the way people do, then walks. */
  const up = async (s: MomentStage): Promise<void> => {
    k.leilaAt = 'going';
    k.leilaDown.stand();
    await s.time.until(() => k.leilaDown.state === 'off', 6);
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    const near = (r: number) => (): boolean => s.distance(leila.person.position) < r;
    await s.time.until(near(7), 60);
    if (!near(7)()) return null;
    const pouredBefore = sh.poured;
    leila.person.lookTarget = me.person.headPosition(new Vector3());
    await s.say(leila, 'Leila', 'I can\'t feel my feet. Don\'t tell him, he\'s waited all year for this sky.');
    leila.person.lookTarget = null;
    let waited = 0;
    const said = await s.offer([
      { id: 'blanket', label: '"I\'ll get the blanket from the car."' },
      { id: 'car', label: '"Wait in the car with the heater on. The windscreen has the same sky."' },
      { id: 'lee', label: '"Sit here, with your back to the car. It keeps the wind off, and the smoke goes the other way."' },
    ], (t) => { waited = t; return sh.poured > pouredBefore || waited > 30 || s.distance(leila.person.position) > 12; });

    if (said === 'blanket') {
      // Eleven metres to the tailgate and back; she wraps up where she sits.
      let got = false;
      const take = s.prompt({ id: 'blanket', prompt: 'Take the blanket', at: () => folded.position(new Vector3()), reach: 1.6, run: async () => { if (!got && !me.hands.item) got = !!(await s.borrow((loan) => pickUpWith(s, loan, folded, yawTo(CAMP.bed, folded.position(new Vector3())), 0.6))); } });
      s.mark(() => folded.position(new Vector3()));
      await s.time.until(() => got, 600);
      take();
      s.mark(null);
      if (!got) return null;
      let given = false;
      const give = s.prompt({
        id: 'wrap', prompt: 'Put the blanket round Leila', at: () => leilaHead().setY(leila.person.position.y + 0.8), reach: 1.7,
        run: async () => {
          if (given || me.hands.item !== folded) return;
          await s.borrow(async (loan) => {
            // Where she sits on the rug and the way she faces there (the body's own yaw lags while seated).
            const p = leila.person.position;
            const yaw = CAMP.leila.yaw;
            // Behind her shoulder, clear of her, to lay it over her back.
            const stand = { x: p.x - Math.sin(yaw) * 0.78 - Math.cos(yaw) * 0.3, z: p.z - Math.cos(yaw) * 0.78 + Math.sin(yaw) * 0.3, yaw };
            if (!(await loan.walkTo(stand, p)) || loan.left()) return;
            await me.hands.moveTo({ ...BLANKET_HELD, up: -0.62, forward: 0.42 }, { seconds: 0.8 });
            me.hands.detach();
            folded.object.visible = false;
            s.carry(null);
            k.shawl.visible = true;
            k.shawl.position.set(0, 1.2, 0);
            s.sound('cloth', p);
            given = true;
          });
        },
      });
      await s.time.until(() => given || me.hands.item !== folded, 600);
      give();
      if (!given) return null;
      leila.person.lookTarget = me.person.headPosition(new Vector3());
      leila.person.nod();
      await s.time.wait(1.4);
      leila.person.lookTarget = null;
      return 'blanket';
    }

    if (said === 'car') {
      const car = toyotaOf(c);
      await up(s);
      if (car) {
        const door = car.door('passenger');
        await walk(leila, door, 1.1, () => false);
        await car.enter(leila, 'passenger');
        k.leilaAt = 'car';
        // The cab light goes out; her face at the glass, looking up.
        leila.person.lookTarget = new Vector3(car.position.x + Math.sin(car.yaw) * 20, 25, car.position.z + Math.cos(car.yaw) * 20);
      } else {
        k.leilaAt = 'car';
      }
      return 'car';
    }

    if (said === 'lee') {
      await up(s);
      await walk(leila, { x: CAMP.log.x, z: CAMP.log.z - 0.55, yaw: CAMP.log.yaw }, 1.0, () => false);
      leila.person.seat = { ...log, hip: log.hip.clone(), feet: log.feet && { L: log.feet.L.clone(), R: log.feet.R.clone() } };
      k.leilaAt = 'lee';
      leila.person.lookTarget = new Vector3(CAMP.fire.x, 0.5, CAMP.fire.z);
      return 'lee';
    }

    // Nothing said about it: the tea gets poured.
    return 'quiet';
  };

  return {
    id: 'siwa-stay', title: 'The cold side of the fire', notice: 'Two visitors at the fire; one of them is cold.',
    beats: ['siwa-night'], at: new Vector3(CAMP.fire.x, 0, CAMP.fire.z), radius: 10, actors: [jonas, leila],
    get leave() { return me.hands.item === folded ? 40 : 25; },
    endings: {
      blanket: { title: 'You fetched a blanket for a cold guest', text: 'You fetched a blanket for a cold guest.' },
      car: { title: 'You offered a cold guest the car', text: 'You offered a cold guest the car and its heater.' },
      lee: { title: 'You moved a cold guest out of the wind', text: 'You moved a cold guest out of the wind.' },
      quiet: { title: 'You poured tea and said nothing about the cold', text: 'You poured tea and said nothing about the cold.' },
    },
    run: async (s) => {
      last = s;
      try { return await story(s); } finally {
        if (k.leilaAt === 'going') {
          // Stopped on her way: she sits down again where she stands.
          leila.walker.cancel();
          k.leilaDown.sit('cross', leila.person.yaw);
          k.leilaAt = 'rug';
        }
        if (me.hands.item === folded) { me.hands.detach(); s.carry(null); folded.setWorld(inBed); folded.captureRest(); }
      }
    },
    update: (dt) => {
      for (const p of [k.hands.jonas, k.hands.leilaR, k.hands.leilaL]) p.after();
      if (k.leilaAt === 'rug' || k.leilaAt === 'going') k.leilaDown.update(dt);
      k.jonasDown.update(dt);
      // Glasses in their hands: after the ground-sitting has placed the arms, so the hands win.
      for (const p of [k.hands.jonas, k.hands.leilaR, k.hands.leilaL]) p.update(dt);
      hideFar(c.stage.camera.position, [jonas, leila]);
    },
    reset: () => {
      if (last && me.hands.item === folded) last.carry(null);
      recall(folded, [me.hands]);
      folded.setWorld(inBed);
      folded.captureRest();
      folded.home.copy(folded.rest);
      folded.object.visible = true;
      settle(k, toyotaOf(c));
    },
    dispose: () => { letGo(c, k); release(c); },
  };
};

/**
 * Pouring tea at the camp, at night: E takes the pot from the embers and Omar sits down by the
 * tray; holding E pours from height into a glass, the stream following the hand. One glass for
 * each of them at the fire, carried over; each says a line as it is handed over. Then the pot
 * goes back on the embers.
 */
export const pourTea: MomentBuilder = async (c) => {
  const sh = shared(c);
  const k = await camp(c, sh);
  const ground = groundOf(c);
  const scene = c.place.scene;
  const me = c.place.actors[0];
  const gy = ground(CAMP.tray.x, CAMP.tray.z);
  const plate = tray(sh.props);
  plate.position.set(CAMP.tray.x, gy, CAMP.tray.z);
  plate.userData.stays = true;
  scene.add(plate);
  const spots = [{ x: CAMP.tray.x - 0.07, z: CAMP.tray.z + 0.05 }, { x: CAMP.tray.x + 0.07, z: CAMP.tray.z - 0.05 }];
  const glasses = spots.map((p, i) => prop(scene, teaGlass(sh.props, `camp-glass-${i}`, 0), p.x, gy + 0.012, p.z));
  const homes = glasses.map((g) => g.home.clone());
  const pot = teapot(sh.props);
  const potHome = at(CAMP.pot.x, ground(CAMP.pot.x, CAMP.pot.z) + 0.16 + 0.07, CAMP.pot.z, yawTo(CAMP.pot, CAMP.tray));
  const pour = stream(sh.props);
  pot.userData.stays = true;
  pour.userData.stays = true;
  scene.add(pot, pour);
  const putPot = (): void => { pot.position.setFromMatrixPosition(potHome); pot.quaternion.setFromRotationMatrix(potHome); pot.updateMatrixWorld(true); };
  putPot();
  const hand = new Palm(me.person, 'R');
  const down = new GroundSit(me.person, ground);
  let pouring: Item | null = null;
  let sitting = false;
  let last: MomentStage | null = null;
  const spout = new Vector3();
  const into = new Vector3();
  const potAt = new Vector3(CAMP.pot.x, 0, CAMP.pot.z);
  const lines: Record<'jonas' | 'leila', [string, string]> = { jonas: ['Jonas', 'It\'s sweeter than the sky.'], leila: ['Leila', 'Both hands. Thank you.'] };

  /** A point on the sand in the body's own space, for the seated hand. */
  const body = (x: number, z: number, of: Actor['person'] = me.person): [number, number] => {
    const p = of.position;
    const s = Math.sin(of.yaw);
    const co = Math.cos(of.yaw);
    const dx = x - p.x;
    const dz = z - p.z;
    // right = (-cos, sin), forward = (sin, cos)
    return [-co * dx + s * dz, s * dx + co * dz];
  };

  /** Where to stand to hand Jonas something: at his right side by his chest, facing him, never on his legs. */
  const besideJonas = (): { x: number; z: number; yaw: number } => {
    const p = k.jonas.person.position;
    const yaw = k.jonas.person.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const chest = { x: p.x - fx * 0.3, z: p.z - fz * 0.3 };
    const at = { x: chest.x - fz * 0.82, z: chest.z + fx * 0.82 };
    return { ...at, yaw: yawTo(at, chest) };
  };
  // A man lying on his back is not walked over: his length on the rug is solid while he lies there.
  const lying = c.place.world.box('jonas lying', CAMP.jonas.x, CAMP.jonas.z, 0.56, 1.8, { yaw: yawTo(CAMP.jonas, CAMP.fire) + Math.PI, y1: 0.5 });
  lying.stays = true;
  lying.enabled = false;

  /** Sat by the tray with the pot: pour each empty glass, E held. */
  const pourAll = async (s: MomentStage): Promise<void> => {
    await s.borrow(async (loan) => {
      if (!(await loan.walkTo(CAMP.pourer, potAt)) || loan.left()) return;
      down.sit('cross', CAMP.pourer.yaw);
      sitting = true;
      await s.time.until(() => down.state === 'sat' || loan.left(), 3);
      const [pr, pf] = body(CAMP.pot.x, CAMP.pot.z);
      const potY = potHome.elements[13] - me.person.position.y;
      await s.time.wait(hand.go(round(pr, potY, pf), 0.7));
      hand.hold(pot);
      // Each glass in turn until it is full; let go of E and it waits for the next hold.
      for (let i = 0; i < glasses.length;) {
        const g = glasses[i];
        if (loan.left()) break;
        if (fillOf(g.spec) >= 0.85) { i++; continue; }
        const gp = g.position(new Vector3());
        const [gr, gf] = body(gp.x, gp.z);
        const low = gp.y - me.person.position.y + 0.2;
        await s.time.wait(hand.go(round(gr - 0.02, low, gf - 0.16), 0.6));
        // E held pours, the hand rising as it does; let go and it stops.
        const key = await loan.keys([{ key: 'E', label: 'Hold to pour' }], 60);
        if (key !== 'E') break;
        pouring = g;
        hand.go(round(gr - 0.02, low + 0.38, gf - 0.16), 0.9);
        s.sound('tea-pour', gp);
        // About two seconds a glass while E is held (without a keyboard, as long as it takes).
        let enough = false;
        while (!enough) {
          await s.time.run(1 / 30, (_k, dt) => {
            const held = sh.keys ? sh.keys.held('KeyE') : true;
            if (held) setFill(g.spec, fillOf(g.spec) + dt * 0.42);
            enough = !held || fillOf(g.spec) >= 0.85 || loan.left();
          });
        }
        pouring = null;
        hand.go(round(gr - 0.02, low, gf - 0.16), 0.5);
      }
      // The pot back on the embers.
      await s.time.wait(hand.go(round(pr, potY, pf), 0.7));
      hand.drop();
      putPot();
      hand.free();
      sh.poured += glasses.filter((g) => fillOf(g.spec) > 0.5).length;
      down.stand();
      await s.time.until(() => down.state === 'off', 5);
      sitting = false;
    });
    if (hand.holding) { hand.drop(); putPot(); }
    hand.free();
    if (down.busy) down.release();
    sitting = false;
  };

  /** Carry a full glass to one of them; they take it, one hand or two, and say their line. */
  const serve = async (s: MomentStage, g: Item, who: 'jonas' | 'leila'): Promise<boolean> => {
    const guest = who === 'jonas' ? k.jonas : k.leila;
    if (k.glass[who] || (who === 'leila' && k.leilaAt === 'car')) return false;
    const done = await s.borrow(async (loan) => {
      const p = guest.person.position;
      const yaw = guest.person.yaw;
      const stand = who === 'jonas' ? besideJonas() : { x: p.x + Math.sin(yaw) * 0.75, z: p.z + Math.cos(yaw) * 0.75, yaw: yaw + Math.PI };
      if (!(await loan.walkTo(stand, p)) || loan.left()) return false;
      // Down to where they can reach it: they are on the ground.
      await me.hands.moveTo({ right: 0.1, up: -0.62, forward: 0.48, pitch: 0, yaw: -0.4 }, { seconds: 0.8 });
      // They reach up for it: Jonas with one hand from where he lies, Leila with both.
      const gp = g.position(new Vector3());
      const f = Math.min(flat(gp, p), 0.5);
      const h = gp.y - p.y + 0.05;
      // Jonas lies along his own heading, so the glass comes to his side: where it really is, in his body's frame.
      const [jr, jf] = body(gp.x, gp.z, guest.person);
      const jd = Math.max(Math.hypot(jr, jf), 0.01);
      const jk = Math.min(1, 0.55 / jd);
      if (who === 'jonas') k.hands.jonas.go(round(jr * jk, h, jf * jk, 'mug'), 0.7);
      else { k.hands.leilaR.go(round(0.05, h, f, 'mug'), 0.7); k.hands.leilaL.go(mirror(round(0.05, h - 0.02, f, 'mug')), 0.7); }
      await s.time.wait(0.75);
      me.hands.detach();
      s.carry(null);
      (who === 'jonas' ? k.hands.jonas : k.hands.leilaR).hold(g.object);
      k.glass[who] = g;
      s.sound('take-glass', gp);
      return true;
    });
    if (!done) return false;
    const [name, line] = lines[who];
    guest.person.lookTarget = me.person.headPosition(new Vector3());
    await s.say(guest, name, line);
    guest.person.lookTarget = null;
    // Held close to drink: to the chest, a sip now and then (update).
    return true;
  };

  const run = async (s: MomentStage): Promise<string | null> => {
    last = s;
    if (s.car) return null;
    let go = false;
    const full = (): Item[] => glasses.filter((g) => fillOf(g.spec) > 0.5 && g !== k.glass.jonas && g !== k.glass.leila);
    if (full().length === 0) {
      // Pouring wants both hands free: with the blanket or a glass in hand the pot is not offered.
      await s.time.until(() => !me.hands.item || s.distance(potAt) > 4, 1e9);
      if (me.hands.item) return null;
      const off = s.prompt({ id: 'pot', prompt: 'Take the pot', at: () => pot.position.clone(), reach: 1.7, run: () => { if (!me.hands.item) go = true; } });
      await s.time.until(() => go || !!me.hands.item || s.distance(potAt) > 4, 1e9);
      off();
      if (!go) return null;
      await pourAll(s);
    }
    // Each full glass to whoever has none yet, carried over.
    while (full().length && (!k.glass.jonas || (!k.glass.leila && k.leilaAt !== 'car'))) {
      const g = full()[0];
      let took = false;
      // Hands full (the blanket): the glasses wait.
      await s.time.until(() => !me.hands.item || s.distance(potAt) > 11, 1e9);
      if (me.hands.item) return null;
      const off = s.prompt({ id: 'glass', prompt: 'Take a glass', at: () => g.position(new Vector3()), reach: 1.6, run: async () => { if (!me.hands.item) took = !!(await s.borrow((loan) => pickUpWith(s, loan, g, yawTo(CAMP.pourer, g.position(new Vector3())), 0.5))); } });
      await s.time.until(() => took || s.distance(potAt) > 11 || (!!me.hands.item && me.hands.item !== g), 1e9);
      off();
      if (!took) return null;
      let gave = false;
      let giving = false;
      const give = (who: 'jonas' | 'leila') => async (): Promise<void> => {
        if (giving) return;
        giving = true;
        gave = await serve(s, g, who);
        giving = false;
      };
      const offs: (() => void)[] = [];
      if (!k.glass.jonas) offs.push(s.prompt({ id: 'jonas', prompt: 'Give Jonas the glass', at: () => k.jonas.person.headPosition(new Vector3()), reach: 1.8, run: give('jonas') }));
      if (!k.glass.leila && k.leilaAt !== 'car') offs.push(s.prompt({ id: 'leila', prompt: 'Give Leila the glass', at: () => k.leila.person.headPosition(new Vector3()), reach: 1.8, run: give('leila') }));
      await s.time.until(() => gave || (!giving && me.hands.item !== g), 1e9);
      for (const o of offs) o();
      if (!gave) return null;
    }
    return null;
  };

  return {
    id: 'siwa-do-tea', title: 'Pour the tea', notice: 'A pot on the embers and glasses on a tray.',
    beats: ['siwa-night'], at: potAt, radius: 2.4, leave: 14, repeat: true, actors: [], endings: {},
    run,
    update: (dt) => {
      lying.enabled = k.jonas.person.object.visible && k.jonasDown.state !== 'off';
      if (sitting) down.update(dt);
      hand.after();
      hand.update(dt);
      // The stream from the spout down into the glass being poured.
      pour.visible = !!pouring;
      if (pouring) {
        pot.updateMatrixWorld(true);
        spout.set(SPOUT.x, SPOUT.y - 0.07, SPOUT.z + 0.11).applyMatrix4(pot.matrixWorld);
        pouring.position(into);
        pour.position.set(into.x, spout.y, into.z);
        pour.scale.set(1, Math.max(0.02, spout.y - into.y - 0.06), 1);
      }
    },
    reset: () => {
      if (last && glasses.some((g) => me.hands.item === g)) last.carry(null);
      recall(glasses[0], [me.hands]);
      recall(glasses[1], [me.hands]);
      if (down.busy) down.release();
      sitting = false;
      hand.clear();
      putPot();
      pouring = null;
      for (const p of [k.hands.jonas, k.hands.leilaR, k.hands.leilaL]) { p.drop(); p.clear(); }
      k.glass.jonas = k.glass.leila = null;
      glasses.forEach((g, i) => { g.setWorld(homes[i]); g.captureRest(); g.home.copy(g.rest); setFill(g.spec, 0); g.object.visible = true; });
    },
    dispose: () => { const bi = c.place.world.blockers.indexOf(lying); if (bi >= 0) c.place.world.blockers.splice(bi, 1); letGo(c, k); release(c); },
  };
};
