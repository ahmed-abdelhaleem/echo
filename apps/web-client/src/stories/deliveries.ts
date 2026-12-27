import { Matrix4, Vector3 } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import { groundAt, SPOTS } from '../places/town-plan';
import type { Actor } from '../places/place';
import type { MomentBuilder, MomentStage } from '../play/moment';
import type { Vehicle } from '../play/vehicle';
import { silence, someone, whenFree } from './common';
import {
  apple as appleSpec, before, crate, CRATE_GRIP, CRATE_HELD, Errand, flat, Gaze, giveWay, hideFar, holdNow, Homes, pickUpWith, pocket, prop, recall, ROLL_HELD, ROLL_TAKE,
  stand as standMesh, STAND_TOP, walk, yawTo,
} from './props-kit';

/** Dev keeps the Green Gate Farm stall; his boxes wait on a trestle on the pavement behind it, him on its far side. */
const TRESTLE = { x: 30.4, z: 42.4 };
const DEV = { x: 31.7, z: 42.9, yaw: -Math.PI / 2 };
const AT_TRESTLE = { x: 31.2, z: 42.4, yaw: -Math.PI / 2 };
/** Where the story is met: the near side of the trestle, by the promenade. */
const MEET = { x: 29.2, z: 43.4 };
/** Lena at the fuel kiosk is only a voice through the window; the box goes on the ice chest by the door. */
const CHEST = { x: -89.6, y: 1.0, z: 35.6, stand: { x: -89.6, z: 34.75, yaw: 0 } };
const LENA = new Vector3(-90.4, 1.6, 32.2);
/** Walter at the lighthouse cottages, and Ted at the farm gate in the west, each with a stand by them. */
const WALTER = { x: 180.2, z: 60.4, yaw: -2.6 };
const TED = { x: SPOTS.westGate.x + 1.3, z: SPOTS.westGate.z - 0.8, yaw: Math.PI / 2 };

type StopId = 'kiosk' | 'walter' | 'ted';
interface Stop {
  id: StopId;
  name: string;
  /** Where the player meets them. */
  at: { x: number; z: number };
  who: Actor | null;
  /** Where a box can be left for them, and where to stand to do it. */
  shelf: { x: number; y: number; z: number; stand: { x: number; z: number; yaw: number } };
  done: boolean;
  greeted: boolean;
}

type Where = 'stall' | 'hand' | 'boot' | 'basket' | 'moving' | 'given' | 'left';

const LINES: Record<StopId, { greet: string; seated?: string; from: string; leave: string; stay: string[]; plain: string }> = {
  kiosk: {
    greet: 'If that\'s Dev\'s box, just leave it on the chest outside. Thanks.',
    seated: 'Is that Dev\'s? Leave it on the chest outside, would you.',
    from: 'I know. Thanks.',
    leave: 'Ta.',
    stay: ['No, no. Outside\'s fine. Thank you.'],
    plain: 'Ta.',
  },
  walter: {
    greet: 'Is that for me? Dev\'s a good lad. Come here, come here.',
    from: 'From Dev, I know. Best leeks on this coast. Don\'t tell him I said so.',
    leave: 'Oh. Right you are. Thanks, love.',
    stay: ['Got a minute? Lovely. My father kept that lamp forty years, you know.', 'I just check it now. And talk to whoever comes by. Mostly gulls.', 'Go on, then. Thank you for coming all this way.'],
    plain: 'Thank you, love. All the way out here, too.',
  },
  ted: {
    greet: 'Dev\'s van again, is it? He\'ll have kicked it. Doesn\'t help.',
    from: 'From Dev. I\'d guessed. Seeds, twine... and a note. Soft lad.',
    leave: 'On the stand, that\'s grand. Wait a moment, though.',
    stay: ['A minute? Lean on the gate if you like. Not much to see. That\'s the good of it.', 'Dev\'s mother used to bring these. Now he does. I just open them.'],
    plain: 'Ta. He never says it\'s from him. He doesn\'t need to.',
  },
};

/**
 * Dev's van will not start, and three boxes from the Green Gate Farm stall are promised
 * across the town: to the fuel kiosk, to Walter by the lighthouse and to Ted at the farm
 * gate in the west. They go in the car's boot, the bicycle's basket (one at a time) or by
 * hand. Each person takes theirs differently, and how to hand it over is up to the player.
 * Any number may be left; nothing waits on it.
 */
export const deliveries: MomentBuilder = async (c) => {
  keepOutOfCrowd('cyclist', 'fisher', 'town_a');
  const dev = await someone(c, 'cyclist', DEV);
  const walter = await someone(c, 'fisher', WALTER);
  const ted = await someone(c, 'town_a', TED);
  const me = c.place.actors[0];
  const car = c.place.vehicles?.find((v) => v.kind !== 'bike') ?? null;
  const bike = c.place.vehicles?.find((v) => v.kind === 'bike') ?? null;
  const scene = c.place.scene;
  const camera = c.stage.camera.position;
  const gaze = new Gaze();
  const errands = new Map<Actor, Errand>([[dev, new Errand(dev)], [walter, new Errand(walter)], [ted, new Errand(ted)]]);
  giveWay([dev, walter, ted], me);
  const homes = new Homes(c.stage.camera);
  for (const [a, spot] of [[dev, DEV], [walter, WALTER], [ted, TED]] as const) homes.add(a, spot, () => { a.home(); a.person.object.visible = true; });

  // The trestle, and a stand by Walter's door and Ted's gate.
  const shelf = (x: number, z: number, yaw: number, wide = 1): { x: number; y: number; z: number } => {
    const m = standMesh();
    m.scale.x = wide;
    m.position.set(x, groundAt(x, z), z);
    m.rotation.y = yaw;
    scene.add(m);
    c.place.world.box('stand', x, z, 0.7 * wide, 0.5, { yaw, y1: m.position.y + 0.9 });
    return { x, y: m.position.y + STAND_TOP, z };
  };
  const table = shelf(TRESTLE.x, TRESTLE.z, Math.PI / 2, 1.6);
  const atWalter = shelf(WALTER.x + 0.9, WALTER.z - 0.6, WALTER.yaw);
  const atTed = shelf(TED.x - 0.3, TED.z + 1.3, TED.yaw);
  const STOPS: Stop[] = [
    { id: 'kiosk', name: 'Lena', at: CHEST, who: null, shelf: CHEST, done: false, greeted: false },
    { id: 'walter', name: 'Walter', at: WALTER, who: walter, shelf: { ...atWalter, stand: { x: atWalter.x - 0.75, z: atWalter.z - 0.1, yaw: Math.PI / 2 } }, done: false, greeted: false },
    { id: 'ted', name: 'Ted', at: TED, who: ted, shelf: { ...atTed, stand: { x: atTed.x + 0.85, z: atTed.z, yaw: -Math.PI / 2 } }, done: false, greeted: false },
  ];
  const boxes = [-0.36, 0, 0.36].map((dz, i) => ({ item: prop(scene, crate(`box-${i}`), table.x, table.y, table.z + dz, 0), where: 'stall' as Where }));
  const fruit = prop(scene, appleSpec(), TED.x, -50, TED.z);
  fruit.object.visible = false;

  const v = new Vector3();
  const m4 = new Matrix4();
  /** One point per prompt, so none overwrites another's. */
  const pt = { back: new Vector3(), take: new Vector3(), boot: new Vector3(), basket: new Vector3(), unboot: new Vector3(), unbasket: new Vector3(), set: new Vector3() };
  const nowhere = new Vector3(0, -50, -5000);
  const focus = new Vector3(MEET.x, 0, MEET.z);
  let accepted = false;
  let last: MomentStage | null = null;

  const holding = (): (typeof boxes)[number] | undefined => boxes.find((b) => me.hands.item === b.item);
  const inBoot = (): (typeof boxes)[number] | undefined => boxes.find((b) => b.where === 'boot');
  const inBasket = (): (typeof boxes)[number] | undefined => boxes.find((b) => b.where === 'basket');
  const onStall = (): (typeof boxes)[number] | undefined => boxes.find((b) => b.where === 'stall');
  const out = (): boolean => boxes.some((b) => b.where === 'hand' || b.where === 'boot' || b.where === 'basket' || b.where === 'moving');
  const given = (): number => STOPS.filter((s) => s.done).length;
  const still = (x: Vehicle | null): boolean => !!x && Math.abs(x.speed) < 0.5;

  /** Behind the car's boot, and the point the box goes in at. */
  const boot = (x: Vehicle, back = 2.35, up = 0.8): Vector3 => v.set(x.position.x - Math.sin(x.yaw) * back, x.position.y + up, x.position.z - Math.cos(x.yaw) * back);
  const bootStand = (x: Vehicle): { x: number; z: number; yaw: number } => { const p = boot(x, 3.2); return { x: p.x, z: p.z, yaw: x.yaw }; };
  const bootAt = (x: Vehicle): Matrix4 => m4.makeRotationY(x.yaw + Math.PI / 2).setPosition(boot(x));
  /** The bicycle's front basket. */
  const basketAt = (b: Vehicle): Matrix4 => { b.object.updateMatrixWorld(true); return m4.makeTranslation(0, 0.79, 0.6).premultiply(b.object.matrixWorld); };
  const basketStand = (b: Vehicle): { x: number; z: number; yaw: number } => ({ x: b.position.x + Math.sin(b.yaw) * 1.25, z: b.position.z + Math.cos(b.yaw) * 1.25, yaw: b.yaw + Math.PI });

  /** A box into the boot or the basket from the player's hands. */
  const stow = async (s: MomentStage, into: 'boot' | 'basket'): Promise<void> => {
    const x = into === 'boot' ? car : bike;
    const b = holding();
    if (!x || !b) return;
    await s.borrow(async (loan) => {
      if (!(await loan.walkTo(into === 'boot' ? bootStand(x) : basketStand(x), into === 'boot' ? boot(x).clone() : x.position.clone())) || loan.left() || me.hands.item !== b.item) return;
      await me.hands.putDown((into === 'boot' ? bootAt(x) : basketAt(x)).clone());
      s.carry(null);
      b.where = into;
      if (into === 'boot') b.item.object.visible = false;
    });
  };
  /** A box out of the boot or the basket into the player's hands. */
  const unstow = async (s: MomentStage, from: 'boot' | 'basket'): Promise<void> => {
    const x = from === 'boot' ? car : bike;
    const b = from === 'boot' ? inBoot() : inBasket();
    if (!x || !b || me.hands.item) return;
    await s.borrow(async (loan) => {
      if (!(await loan.walkTo(from === 'boot' ? bootStand(x) : basketStand(x), from === 'boot' ? boot(x).clone() : x.position.clone())) || loan.left() || me.hands.item) return;
      b.item.setWorld(from === 'boot' ? bootAt(x) : basketAt(x));
      b.item.captureRest();
      b.item.object.visible = true;
      await me.hands.pickUp(b.item, CRATE_HELD);
      if (me.hands.item === b.item) { b.where = 'hand'; s.carry(b.item); } else if (from === 'boot') b.item.object.visible = false;
    });
  };

  /** Dev loads what is on the trestle into a car or bicycle pulled up near by. */
  let loading = false;
  const load = async (s: MomentStage, x: Vehicle, into: 'boot' | 'basket'): Promise<void> => {
    loading = true;
    const go = errands.get(dev)!;
    const parked = x.position.clone();
    try {
      for (const b of boxes) {
        if (b.where !== 'stall' || (into === 'basket' && inBasket())) continue;
        await walk(dev, { ...AT_TRESTLE, yaw: yawTo(AT_TRESTLE, b.item.position(v)) }, 1.3);
        await dev.hands.pickUp(b.item, CRATE_HELD);
        if (dev.hands.item !== b.item) break;
        b.where = 'moving';
        await walk(dev, into === 'boot' ? bootStand(x) : basketStand(x), 1.3);
        // Gone in the meantime: back on the trestle it goes.
        if (flat(x.position, parked) > 1.5 || flat(dev.person.position, x.position) > 4) {
          await walk(dev, AT_TRESTLE, 1.3);
          await dev.hands.putDown(b.item.home.clone());
          b.where = 'stall';
          break;
        }
        await dev.hands.putDown((into === 'boot' ? bootAt(x) : basketAt(x)).clone());
        b.where = into;
        if (into === 'boot') { b.item.object.visible = false; s.sound('thud', x.position); }
        if (into === 'basket') break;
      }
    } finally {
      if (dev.hands.item) { recall(dev.hands.item, [dev.hands]); for (const b of boxes) if (b.where === 'moving') b.where = 'stall'; }
      dev.hands.reset();
      go.go(DEV, 1.2);
      loading = false;
    }
  };

  /** The other person takes the box from the boot or the basket while the player stays sitting. */
  const fetch = async (s: MomentStage, st: Stop, x: Vehicle): Promise<boolean> => {
    const who = st.who!;
    const b = x.kind === 'bike' ? inBasket() : inBoot();
    if (!b) return false;
    b.where = 'moving';
    await walk(who, x.kind === 'bike' ? basketStand(x) : bootStand(x), 1.1);
    if (flat(who.person.position, x.position) > 4.5) { b.where = x.kind === 'bike' ? 'basket' : 'boot'; return false; }
    if (x.kind === 'bike') await who.hands.pickUp(b.item, CRATE_HELD);
    else await holdNow(who, b.item, CRATE_HELD);
    if (who.hands.item !== b.item) { b.where = x.kind === 'bike' ? 'basket' : 'boot'; b.item.object.visible = x.kind === 'bike'; return false; }
    s.sound('thud', x.position);
    b.where = 'given';
    return true;
  };

  /** Hand it over in person, or leave it on their stand or the chest. */
  const handOver = async (s: MomentStage, st: Stop, how: 'from' | 'leave' | 'stay' | 'plain'): Promise<boolean> => {
    const b = holding();
    if (b) {
      const onShelf = !st.who || how === 'leave';
      const ok = await s.borrow(async (loan) => {
        const top = new Vector3(st.shelf.x, st.shelf.y, st.shelf.z);
        const to = onShelf ? me.walker.workSpot(st.shelf.stand, top, 'R') : before(st.who!, 0.8);
        if (!(await loan.walkTo(to, onShelf ? new Vector3(st.shelf.x, st.shelf.y, st.shelf.z) : st.who!.person.headPosition(v))) || loan.left() || me.hands.item !== b.item) return false;
        if (onShelf) await me.hands.putDown(new Matrix4().makeRotationY(st.shelf.stand.yaw + Math.PI / 2).setPosition(st.shelf.x, st.shelf.y, st.shelf.z));
        else {
          await me.hands.moveTo({ right: 0.12, up: -0.3, forward: 0.42, pitch: 0, yaw: Math.PI / 2 }, { seconds: 0.6 });
          await st.who!.hands.receive(me.hands, 'R', CRATE_GRIP, CRATE_HELD);
        }
        s.carry(null);
        return me.hands.item !== b.item;
      });
      if (!ok) return false;
      b.where = 'given';
    } else {
      // Sitting in the car or on the bike: they come over and take it.
      const x = s.car;
      if (!x || !st.who || !(await fetch(s, st, x))) return false;
    }
    st.done = true;
    return true;
  };

  /** Whoever took it puts it on their stand, from where they are. */
  const shelve = async (st: Stop): Promise<void> => {
    const who = st.who;
    const b = boxes.find((x) => who && who.hands.item === x.item);
    if (!who || !b) return;
    await walk(who, { ...st.shelf.stand, yaw: st.shelf.stand.yaw }, 1);
    await who.hands.putDown(new Matrix4().makeRotationY(st.shelf.stand.yaw + Math.PI / 2).setPosition(st.shelf.x, st.shelf.y, st.shelf.z));
    if (who.hands.item) recall(who.hands.item, [who.hands]);
    void walk(who, st.id === 'walter' ? WALTER : TED, 1);
  };

  /** Ted holds out an apple; it can be taken, or it goes back in his pocket. */
  const offerApple = async (s: MomentStage): Promise<void> => {
    if (s.car) { await s.say(ted, 'Ted', 'I\'d give you an apple, but you\'re off. Next time.'); return; }
    await walk(ted, { ...TED, yaw: yawTo(TED, s.player.person.position) }, 1);
    await holdNow(ted, fruit, { right: 0.08, up: -0.12, forward: 0.42, pitch: 0 });
    await s.say(ted, 'Ted', 'Have an apple for the road. Last of the store, still good.');
    let took = false;
    const give = s.prompt({
      id: 'apple', prompt: 'Take the apple', at: () => fruit.position(v), reach: 1.6,
      run: async () => {
        if (took) return;
        took = true;
        await s.borrow(async (loan) => {
          if (!(await loan.walkTo(before(ted, 0.8), fruit.position(v).clone())) || loan.left() || me.hands.item) { took = false; return; }
          await me.hands.receive(ted.hands, 'R', ROLL_TAKE, ROLL_HELD);
          s.carry(fruit);
        });
      },
    });
    await s.time.until(() => (took && me.hands.item === fruit) || s.distance(ted.person.position) > 8, 15);
    give();
    if (me.hands.item === fruit) {
      await s.time.wait(2.5);
      await pocket(me, fruit);
      s.carry(null);
      void s.think('An apple for later.').catch(() => {});
    } else if (ted.hands.item === fruit) await pocket(ted, fruit);
    ted.hands.reset();
  };

  /** Coming up to one of them with a box: they say their piece, and the player chooses how to give it. */
  const meet = async (s: MomentStage, st: Stop): Promise<void> => {
    focus.set(st.at.x, 0, st.at.z);
    const voice = st.who ?? LENA;
    if (st.who) gaze.set(st.who, s.player);
    if (st.id === 'kiosk' && s.car) {
      if (!st.greeted) await s.say(LENA, 'Lena', LINES.kiosk.seated!);
      st.greeted = true;
      await s.time.until(() => !s.car || flat(s.player.person.position, CHEST) > 20, 30);
      if (s.car || !holding()) return;
    }
    if (!st.greeted) { st.greeted = true; await s.say(voice, st.name, LINES[st.id].greet); }
    const quiet = silence(s, () => focus, 25, st.who ? 12 : 10);
    const said = await s.offer([
      { id: 'from', label: '"It\'s from Dev, at the market."' },
      { id: 'leave', label: st.id === 'kiosk' ? 'Leave it on the chest' : 'Leave it on the stand' },
      { id: 'stay', label: st.id === 'kiosk' ? '"Shall I bring it in?"' : '"Have you got a minute?"' },
    ], () => st.done || quiet() || (!holding() && !(s.car && still(s.car) && (inBoot() || inBasket()))));
    if (!said || st.done) return;
    const how = said as 'from' | 'leave' | 'stay';
    if (!(await handOver(s, st, how))) return;
    await react(s, st, how);
  };

  const react = async (s: MomentStage, st: Stop, how: 'from' | 'leave' | 'stay' | 'plain'): Promise<void> => {
    const voice = st.who ?? LENA;
    const lines = how === 'stay' ? LINES[st.id].stay : [LINES[st.id][how]];
    // They put it on their stand while they talk.
    const shelving = shelve(st).catch(() => {});
    for (const line of lines) await s.say(voice, st.name, line);
    await shelving;
    if (st.who && how !== 'leave') st.who.person.nod();
    if (st.id === 'ted') await offerApple(s);
    if (st.who) gaze.set(st.who, null);
  };

  return {
    id: 'deliveries', title: 'Three boxes', notice: 'Behind the Green Gate Farm stall a man stands by three boxes, car keys in his fist.',
    beats: ['afternoon'], at: () => focus, radius: 11, actors: [dev, walter, ted],
    // Once the boxes are taken on, they can go anywhere in town and come back.
    get leave() { return accepted ? Infinity : 30; },
    endings: {
      three: { title: 'You took Dev\'s three boxes out', text: 'Dev\'s van would not start, so you took his boxes to the kiosk, to Walter and to Ted at the farm gate.' },
      two: { title: 'You took two of Dev\'s boxes', text: 'Dev\'s van would not start. You took two of his boxes out, and he kept the last one for another day.' },
      one: { title: 'You took one of Dev\'s boxes', text: 'Dev\'s van would not start. You took one of his boxes out, and he kept the others for another day.' },
      none: { title: 'You meant to take Dev\'s boxes', text: 'You said you would take Dev\'s boxes out, and the afternoon went another way.' },
      no: { title: 'You told Dev not today', text: 'Dev\'s van would not start. You told him you couldn\'t take his boxes today.' },
    },
    run: async (s) => {
      last = s;
      await homes.ready(s);
      const p = s.player;
      accepted = false;
      focus.set(MEET.x, 0, MEET.z);
      const close = (): boolean => s.distance(dev.person.position) < (s.car ? (still(s.car) ? 14 : 0) : 8);
      if (!(await s.time.until(close, 90).then(close))) return null;
      // Somebody else's story comes first; Dev is still by the van when the player comes back.
      if (!(await whenFree(s, () => dev.person.position, 14, 60))) return null;
      gaze.set(dev, p);
      await s.say(dev, 'Dev', 'Van won\'t start. Again. And I promised three people their boxes today.');
      await s.say(dev, 'Dev', 'You\'re not going past the fuel kiosk? Or the lighthouse? Or our gate out west?');
      let said: string | null = null;
      for (let ask = 0; ask < 2; ask++) {
        said = await s.offer([
          { id: 'yes', label: '"I can take them."' },
          { id: 'no', label: '"Sorry, not today."' },
          ...(ask === 0 ? [{ id: 'who', label: '"Who are they for?"' }] : []),
        ], silence(s, dev.person.position, 18, 10));
        if (said !== 'who') break;
        await s.say(dev, 'Dev', 'Lena at the kiosk. She won\'t want a chat. Walter will. He always does.');
        await s.say(dev, 'Dev', 'And my grandad, Ted, at our gate. He\'ll try to feed you.');
      }
      if (said === 'no') {
        await s.say(dev, 'Dev', 'No bother. They\'ll keep. Enjoy the sun.');
        gaze.clear();
        return 'no';
      }
      if (said !== 'yes') {
        await s.say(dev, 'Dev', 'Never mind. I\'ll get the van going. Or kick it.').catch(() => {});
        gaze.clear();
        return null;
      }
      accepted = true;
      await s.say(dev, 'Dev', 'Brilliant. Car, bike, arms, whatever suits. No rush at all.');
      gaze.clear();

      const elsewhere = (): boolean => flat(p.person.position, TRESTLE) < 2.8 || STOPS.some((st) => !st.done && flat(p.person.position, st.who ? st.who.person.position : st.shelf) < 3)
        || (!!car && flat(p.person.position, boot(car)) < 2.2) || (!!bike && flat(p.person.position, bike.position) < 2.2);
      const off: (() => void)[] = [
        s.prompt({ id: 'take', prompt: 'Take a box', reach: 1.6, at: () => (onStall() && !me.hands.item && !s.car && !loading ? onStall()!.item.position(pt.take) : nowhere), run: async () => { const b = onStall(); if (b && !me.hands.item && !loading && (await s.borrow((loan) => pickUpWith(s, loan, b.item)))) b.where = 'hand'; } }),
        s.prompt({ id: 'boot', prompt: 'Put the box in the boot', reach: 1.8, at: () => (car && holding() && !s.car ? pt.boot.copy(boot(car)) : nowhere), run: () => stow(s, 'boot') }),
        s.prompt({ id: 'basket', prompt: 'Put the box in the basket', reach: 1.6, at: () => (bike && holding() && !inBasket() && !s.car ? pt.basket.setFromMatrixPosition(basketAt(bike)) : nowhere), run: () => stow(s, 'basket') }),
        s.prompt({ id: 'unboot', prompt: 'Take a box from the boot', reach: 1.8, at: () => (car && inBoot() && !me.hands.item && !s.car ? pt.unboot.copy(boot(car)) : nowhere), run: () => unstow(s, 'boot') }),
        s.prompt({ id: 'unbasket', prompt: 'Take the box from the basket', reach: 1.6, at: () => (bike && inBasket() && !me.hands.item && !s.car ? inBasket()!.item.position(pt.unbasket) : nowhere), run: () => unstow(s, 'basket') }),
        s.prompt({ id: 'back', prompt: 'Put the box back on the trestle', reach: 1.8, at: () => (holding() && !loading ? pt.back.set(TRESTLE.x, table.y, TRESTLE.z) : nowhere), run: async () => {
          const b = holding();
          if (!b) return;
          const ok = await s.borrow(async (loan) => {
            const at = b.item.home.clone();
            const spot = new Vector3().setFromMatrixPosition(at);
            if (!(await loan.walkTo(me.walker.workSpot({ x: spot.x - 0.75, z: spot.z, yaw: Math.PI / 2 }, spot, 'R'), spot)) || loan.left() || me.hands.item !== b.item) return false;
            await me.hands.putDown(at);
            s.carry(null);
            return me.hands.item !== b.item;
          });
          if (!ok) return;
          b.where = 'stall';
          gaze.set(dev, p);
          await s.say(dev, 'Dev', 'No bother. I\'ll take that one myself tomorrow.');
          gaze.clear();
        } }),
        s.prompt({ id: 'set', prompt: 'Put the box down', reach: 1.2,
          at: () => (holding() && !elsewhere() ? pt.set.set(p.person.position.x + Math.sin(p.person.yaw) * 0.5, 0, p.person.position.z + Math.cos(p.person.yaw) * 0.5) : nowhere),
          run: async () => {
            const b = holding();
            if (!b) return;
            await s.borrow(async () => {
              const yaw = p.person.yaw;
              const x = p.person.position.x + Math.sin(yaw) * 0.45;
              const z = p.person.position.z + Math.cos(yaw) * 0.45;
              await me.hands.putDown(new Matrix4().makeRotationY(yaw + Math.PI / 2).setPosition(x, groundAt(x, z), z));
              s.carry(null);
              if (me.hands.item !== b.item) b.where = 'left';
            });
          } }),
      ];
      for (const st of STOPS) {
        const here = new Vector3(st.shelf.x, st.shelf.y, st.shelf.z);
        off.push(s.prompt({
          id: `give-${st.id}`, prompt: st.who ? `Hand ${st.name} the box` : 'Leave it on the chest', reach: st.who ? 2 : 1.8,
          at: () => (!st.done && holding() ? (st.who ? st.who.person.position : here) : nowhere),
          run: async () => { if (!st.done && (await handOver(s, st, 'plain'))) await react(s, st, 'plain'); },
        }));
      }

      // Going about the town with the boxes: each stop is met as the player comes by.
      let meeting: Promise<void> | null = null;
      let away = 0;
      let devAsked = false;
      let result: string | null = null;
      try {
        while (!result) {
          await s.time.wait(0.25);
          if (!holding()) for (const b of boxes) if (b.where === 'hand') b.where = 'left';
          if (holding()) holding()!.where = 'hand';
          // Pulled up by the stall: Dev loads the car's boot, or one box into the basket.
          if (!loading && onStall() && s.car && still(s.car) && flat(s.car.position, DEV) < 14) {
            const x = s.car;
            const into = x.kind === 'bike' ? 'basket' : 'boot';
            if (into === 'boot' || !inBasket()) {
              gaze.set(dev, p);
              await s.say(dev, 'Dev', into === 'boot' ? 'Perfect. Pop the boot, I\'ll load them.' : 'One fits in that basket. Come back for the others, or don\'t.');
              gaze.clear();
              void load(s, x, into).catch(() => {});
            }
          }
          if (!meeting) {
            for (const st of STOPS) {
              if (st.done) continue;
              const seated = !!s.car && still(s.car) && (s.car.kind === 'bike' ? !!inBasket() : !!inBoot());
              const reach = s.car ? 16 : 7;
              const at = st.who ? st.who.person.position : st.shelf;
              if ((holding() || seated) && flat(p.person.position, at) < reach) { meeting = meet(s, st).catch(() => {}).finally(() => { meeting = null; }); break; }
            }
          }
          if (given() === 3 && !meeting) { result = 'three'; break; }
          // Back at the stall with nothing in hand: it can be left there, and Dev does not mind.
          const nearDev = s.distance(dev.person.position) < 6 && !holding() && !loading && !meeting && !dev.hands.item && !boxes.some((b) => b.where === 'moving');
          if (nearDev && !devAsked && (given() > 0 || boxes.some((b) => b.where !== 'stall'))) {
            devAsked = true;
            focus.set(MEET.x, 0, MEET.z);
            const done = await s.offer([{ id: 'done', label: '"That\'s all I can do today."' }], silence(s, new Vector3(DEV.x, 0, DEV.z), 15, 7));
            if (done === 'done') {
              gaze.set(dev, p);
              await s.say(dev, 'Dev', given() ? 'That\'s plenty. The rest can wait for my van. Thank you.' : 'No bother at all. Thanks for trying.');
              gaze.clear();
              result = ['none', 'one', 'two', 'three'][given()];
              break;
            }
          }
          if (s.distance(dev.person.position) > 10) devAsked = false;
          // Far from everything, with no box along: the afternoon went on, and that is fine too.
          const far = !out() && s.distance(dev.person.position) > 120 && STOPS.every((st) => st.done || flat(p.person.position, st.who ? st.who.person.position : st.shelf) > 40);
          away = far ? away + 0.25 : 0;
          if (away > 90) { result = ['none', 'one', 'two', 'three'][given()]; break; }
        }
        if (meeting) await meeting;
      } finally {
        for (const o of off) o();
        // Nothing left half way between hands: Dev's goes back on the trestle.
        if (dev.hands.item) { recall(dev.hands.item, [dev.hands]); dev.hands.reset(); }
        for (const b of boxes) if (b.where === 'moving' && !walter.hands.item && !ted.hands.item) b.where = 'stall';
      }
      return result;
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      for (const e of errands.values()) e.update();
      // A box in the basket rides along with the bicycle.
      if (bike) for (const b of boxes) if (b.where === 'basket') { b.item.setWorld(basketAt(bike)); b.item.object.updateMatrixWorld(true); }
      hideFar([dev, walter, ted], camera);
      void dt;
    },
    reset: () => {
      accepted = false;
      gaze.clear();
      for (const e of errands.values()) e.stop();
      const hands = [dev.hands, walter.hands, ted.hands, me.hands];
      if (last && (boxes.some((b) => me.hands.item === b.item) || me.hands.item === fruit)) last.carry(null);
      for (const b of boxes) { recall(b.item, hands); b.item.object.visible = true; b.where = 'stall'; }
      recall(fruit, hands);
      fruit.object.visible = false;
      for (const st of STOPS) { st.done = false; st.greeted = false; }
      for (const a of [dev, walter, ted]) { a.hands.reset(); homes.later(a); }
      focus.set(MEET.x, 0, MEET.z);
    },
  };
};
