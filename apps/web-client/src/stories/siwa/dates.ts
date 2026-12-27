import { Vector3 } from 'three';
import type { Actor, Drop } from '../../places/place';
import type { Item } from '../../play/item';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { back, face, goneWhenUnseen, hideFar, isGone, walk } from '../shared/kit';
import { at, Errand, flat, flatOn, furnish, giveWay, groundOf, Homes, makeRoom, Palm, person, pickUpWith, prop, recall, release, shared, silence, stillNow, whenFree, yawTo } from './kit';
import { counter, DATE_BOX_HELD, DATE_BOX_TAKE, dateBox, dateStack, shelf } from './props';
import { DATES, DO, E, HEIGHT, W, WORDS } from './spots';

/** Held across the counter, over its middle, ready to be taken. */
const ACROSS = { right: 0.1, up: -0.36, forward: 0.62, pitch: 0, yaw: Math.PI / 2 };

/**
 * `siwa-dates`, The last box. Morning, the date shop on the square. Omar asked yesterday for a
 * box of the soft dates for Geddi's guests; one is left, and two others need it. Mansour puts
 * it on the counter in front of him and only says who else asked.
 */
export const dates: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const scene = c.place.scene;
  const mansour = await person(c, sh, 'mansour', DATES.mansour);
  const dina = await person(c, sh, 'dina', DATES.dina);
  const abdel = await person(c, sh, 'abdelrahman', DATES.abdelrahman);
  const people = [mansour, dina, abdel];
  const me = c.place.actors[0];
  giveWay(people, me);
  makeRoom(c, people);

  // The shop: a counter at hand height, a shelf behind with the boxes that are left.
  const k = DATES.counter;
  const y0 = ground(k.x, k.z);
  // The counter runs north-south (its length along z); Mansour works on its east side.
  const bench = counter(sh.props, k.length, k.depth, HEIGHT.counter);
  bench.position.set(k.x, y0, k.z);
  bench.rotation.y = Math.PI / 2;
  furnish(c, bench, 'date counter', k.x, k.z, k.depth, k.length, y0 + HEIGHT.counter);
  const sy = ground(DATES.shelf.x, DATES.shelf.z);
  const rack = shelf(sh.props, 1.4, HEIGHT.shelf);
  rack.position.set(DATES.shelf.x + 0.1, sy, DATES.shelf.z);
  rack.rotation.y = Math.PI / 2;
  furnish(c, rack, 'date shelf', DATES.shelf.x + 0.1, DATES.shelf.z, 0.3, 1.4, sy + HEIGHT.shelf);
  // What is left of the morning's boxes, stacked at the counter's south end.
  const empties = dateStack(sh.props, 3, 0xc9b48a);
  empties.position.set(k.x + 0.05, y0 + HEIGHT.counter, k.z + 0.85);
  empties.rotation.y = Math.PI / 2 + 0.15;
  empties.userData.stays = true;
  scene.add(empties);
  const shelfHome = at(DATES.shelf.x, sy + HEIGHT.shelf, DATES.shelf.z + 0.25, Math.PI / 2);
  const box = prop(scene, dateBox(sh.props), DATES.shelf.x, sy + HEIGHT.shelf, DATES.shelf.z + 0.25, Math.PI / 2);
  const onCounter = at(DATES.box.x, y0 + HEIGHT.counter, DATES.box.z, Math.PI / 2);
  /** Where he works the counter, and where he reaches the shelf. */
  const AT_COUNTER = { x: k.x + 0.56, z: k.z, yaw: W };
  const AT_SHELF = { x: DATES.shelf.x - 0.52, z: DATES.shelf.z + 0.25, yaw: E };

  const homes = new Homes(c.stage.camera);
  homes.add(mansour, DATES.mansour, () => { mansour.home(); mansour.person.object.visible = true; });
  homes.add(dina, DATES.dina, () => { dina.home(); dina.person.object.visible = true; });
  homes.add(abdel, DATES.abdelrahman, () => { abdel.home(); abdel.person.object.visible = true; });
  const dinaGoes = new Errand(dina);
  const abdelGoes = new Errand(abdel);
  /** Gone on their way: out of the square once they are clear of the shop and nobody sees them. */
  const away = new Set<Actor>();
  /** Off along Market Road, with the box or without it. */
  const leave = (a: Actor): void => {
    if (a === dina) dinaGoes.go(DATES.dinaAway, 1.2);
    else abdelGoes.go(DATES.abdelAway, 1.25);
    away.add(a);
  };
  /** The one who has the box walks off with it: the story is over once they are out of sight, or on their way a while. */
  const seenOff = async (s: MomentStage, a: Actor): Promise<void> => {
    await s.time.until(() => isGone(a) || !a.person.object.visible, 16);
  };
  const wipe = new Palm(mansour.person, 'R');
  const steady = new Palm(mansour.person, 'L');

  // Once Omar carries it, the box goes in at home, or onto Geddi's trestle in the garden.
  const drops: Drop[] = [
    { id: 'siwa-dates-home', prompt: 'Put the box inside the door', accepts: [box.id], at: new Vector3(DO.home.x, 0.9, DO.home.z - 0.2), stand: { x: DO.home.x, z: DO.home.z + 0.55, yaw: Math.PI }, reach: 1.6, where: () => at(DO.home.x + 0.25, ground(DO.home.x, DO.home.z) + 0.88, DO.home.z - 0.45, 0), onPlaced: () => { box.object.visible = false; } },
    { id: 'siwa-dates-trestle', prompt: 'Leave the box on Geddi\'s trestle', accepts: [box.id], at: new Vector3(WORDS.trestle.x - 0.7, 0.9, WORDS.trestle.z), stand: { x: WORDS.trestle.x - 0.7, z: WORDS.trestle.z - 0.85, yaw: 0 }, reach: 1.6, where: () => at(WORDS.trestle.x - 0.7, ground(WORDS.trestle.x, WORDS.trestle.z) + HEIGHT.trestle, WORDS.trestle.z - 0.1, 0) },
  ];
  c.place.drops.push(...drops);

  let last: MomentStage | null = null;
  /** The shopkeeper's own day: wiping the counter, squaring the stack, looking out. Paused while the story has him. */
  let busy = false;
  let work = { what: 0, t: 2 };
  const shopwork = (dt: number): void => {
    if (busy || homes.waiting(mansour)) return;
    work.t -= dt;
    const t = work.t;
    if (work.what === 0) {
      // A cloth's sweep along the counter, the other hand resting on its edge.
      wipe.wobble[0] = Math.sin(t * 2.6) * 0.16;
      if (t <= 0) { work = { what: 1, t: 3.4 }; wipe.free(); steady.free(); void mansour.walker.goTo(AT_SHELF.x, AT_SHELF.z + 0.4, AT_SHELF.yaw, 0.7); }
    } else if (work.what === 1) {
      // Squares the boxes on the shelf behind him with both hands.
      if (t < 2.4 && !wipe.on) { wipe.go(flatOn(0.12, HEIGHT.shelf + 0.08, 0.5, 'plate'), 0.6); steady.go(flatOn(-0.18, HEIGHT.shelf + 0.08, 0.5, 'plate'), 0.6); }
      wipe.wobble[2] = Math.sin(t * 3) * 0.02;
      if (t <= 0) { work = { what: 2, t: 4 }; wipe.free(); steady.free(); void mansour.walker.goTo(AT_COUNTER.x, AT_COUNTER.z, AT_COUNTER.yaw, 0.7); }
    } else if (t <= 0) {
      work = { what: 0, t: 5 };
      wipe.go(flatOn(0.05, HEIGHT.counter + 0.015, 0.42, 'open'), 0.7);
      steady.go(flatOn(-0.3, HEIGHT.counter + 0.02, 0.3, 'relaxed'), 0.7);
    }
  };
  const tidy = (): void => { wipe.free(); steady.free(); wipe.wobble.fill(0); };

  /** Somebody takes the box over the counter from Mansour: a step up, then hand to hand. */
  const handOver = async (s: MomentStage, to: Actor, stand: { x: number; z: number }): Promise<boolean> => {
    if (mansour.hands.item !== box) {
      await walk(mansour, AT_COUNTER, 0.9, () => false);
      await mansour.hands.pickUp(box, ACROSS);
      if (mansour.hands.item !== box) return false;
    }
    await walk(to, { x: stand.x, z: stand.z, yaw: yawTo(stand, mansour.person.position) }, 1.1, () => false);
    await face(mansour, to.person.position);
    await mansour.hands.moveTo(ACROSS, { seconds: 0.5 });
    await to.hands.receive(mansour.hands, 'R', DATE_BOX_TAKE, DATE_BOX_HELD);
    s.sound('take-luggage', box.position(new Vector3()));
    return to.hands.item === box;
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    const near = (r: number) => (): boolean => s.distance(mansour.person.position) < r;
    if (!(await whenFree(s, near(16)))) return null;
    // Already going on as he comes: the other two ask after the same box.
    busy = false;
    dina.person.lookTarget = mansour.person.headPosition(new Vector3());
    await s.say(dina, 'Dina', 'Only one box left? It\'s for my father. He\'s in hospital in Cairo.');
    abdel.person.play('m_gestic_talk_neutral_02', { upperBody: true, fade: 0.4 });
    // He says his piece while Mansour is already reaching for the box: nobody is kept standing for it.
    const asked = s.say(abdel, 'Ustaz Abdelrahman', 'And my Alexandria order is one box short, Amm Mansour.').then(() => abdel.person.stopActs(0.5), () => {});
    // Within calling distance of the shop front (a player who stops to listen is about this far).
    await s.time.until(near(9), 40);
    // He walked on by: the box waits on the shelf for him, the two go on asking.
    if (!near(9)()) return 'quiet';
    busy = true;
    tidy();
    // He takes the box down off the shelf and puts it on the counter in front of Omar.
    await walk(mansour, AT_SHELF, 0.8, () => false);
    await mansour.hands.pickUp(box, { right: 0.15, up: -0.28, forward: 0.3, pitch: 0, yaw: Math.PI / 2 });
    await walk(mansour, AT_COUNTER, 0.8, () => false);
    if (mansour.hands.item === box) {
      await mansour.hands.putDown(onCounter);
      box.home.copy(onCounter);
    }
    s.sound('put-luggage', box.position(new Vector3()));
    await asked;
    mansour.person.lookTarget = s.player.person.headPosition(new Vector3());
    await s.say(mansour, 'Mansour', 'It\'s yours, Omar, you asked first. I\'m only telling you who else asked.');
    let took = false;
    const take = s.prompt({
      id: 'take', prompt: 'Take the box', at: () => box.position(new Vector3()), reach: 1.5,
      run: async () => {
        if (took || s.player.hands.item) return;
        took = !!(await s.borrow((loan) => pickUpWith(s, loan, box, E)));
      },
    });
    const quiet = silence(s, () => mansour.person.position, 26, 9);
    const said = await s.offer([
      { id: 'mine', label: '"Then it\'s Geddi\'s. Shukran, ya Amm."' },
      { id: 'dina', label: '"Give it to her. I\'ll ask in Geddi\'s garden for more."' },
      { id: 'order', label: '"The order feeds his week. Give it to Ustaz Abdelrahman."' },
    ], () => took || quiet());
    take();
    if (said === 'mine' || took) {
      if (!took) took = !!(await s.borrow((loan) => pickUpWith(s, loan, box, E)));
      mansour.person.nod();
      // Not in hand (he walked off as he said it): it waits on the counter for him.
      if (!took) {
        const later = s.prompt({ id: 'take', prompt: 'Take the box', at: () => box.position(new Vector3()), reach: 1.5, run: async () => { if (!took) took = !!(await s.borrow((loan) => pickUpWith(s, loan, box, E))); } });
        await s.time.until(() => took || s.distance(mansour.person.position) > 12, 120);
        later();
      }
      if (!took) return 'quiet';
      // Dina lets it go with a nod and goes; Abdelrahman says his word, then goes too.
      dina.person.nod();
      leave(dina);
      abdel.person.lookTarget = me.person.headPosition(new Vector3());
      try { await s.say(abdel, 'Ustaz Abdelrahman', 'Maalesh. Next time.'); } finally { abdel.person.lookTarget = null; leave(abdel); }
      // Where it goes: the two drops that take it (Geddi's trestle in the garden, inside the door at home).
      if (me.hands.item === box) await s.think('Geddi\'s dates. On his trestle in the garden, or inside our door on the way.');
      return 'took';
    }
    if (said === 'dina') {
      if (await handOver(s, dina, DATES.dinaTakes)) {
        mansour.person.lookTarget = null;
        await face(dina, s.player.person.position);
        dina.person.lookTarget = me.person.headPosition(new Vector3());
        await s.say(dina, 'Dina', 'Thank you. He\'ll ask where they\'re from.');
        dina.person.lookTarget = null;
        // The order stays a box short: he lifts his shoulders, and goes his way.
        abdel.person.shrug();
        leave(dina);
        await s.time.wait(1.2);
        leave(abdel);
        await seenOff(s, dina);
      }
      return 'dina';
    }
    if (said === 'order') {
      if (await handOver(s, abdel, DATES.abdelTakes)) {
        mansour.person.lookTarget = null;
        await face(abdel, s.player.person.position);
        abdel.person.lookTarget = me.person.headPosition(new Vector3());
        await s.say(abdel, 'Ustaz Abdelrahman', 'I\'ll send you the first box of the next picking.');
        abdel.person.lookTarget = null;
        // Dina looks at the empty shelf a moment, then goes to try somewhere else.
        dina.person.lookTarget = new Vector3(DATES.shelf.x, ground(DATES.shelf.x, DATES.shelf.z) + HEIGHT.shelf, DATES.shelf.z);
        leave(abdel);
        await s.time.wait(1.4);
        dina.person.lookTarget = null;
        leave(dina);
        await seenOff(s, abdel);
      }
      return 'order';
    }
    // Nothing said: the box stays on the counter until the stretch ends. He goes back to his work.
    mansour.person.lookTarget = null;
    mansour.person.shrug();
    // The other two do not wait all morning on a box that is somebody else's.
    leave(dina);
    leave(abdel);
    return 'quiet';
  };

  return {
    id: 'siwa-dates', title: 'The last box', notice: 'Three people at the date shop counter, and one box between them.',
    beats: ['siwa-morning'], at: new Vector3(DATES.counter.x - 1, 0, DATES.counter.z), radius: 12, actors: people,
    // The box leaves with whoever it was given to (Dina, Abdelrahman) or with Omar: that is the point.
    carriedOff: ['date-box'],
    // Carried away, the box goes with him.
    get leave() { return me.hands.item === box ? Infinity : 30; },
    endings: {
      took: { title: 'You took the box you had asked for', text: 'You took the box you had asked for.' },
      dina: { title: 'You gave your box of dates to a visitor', text: 'You gave your box of dates to a visitor for her father.' },
      order: { title: 'You gave your box of dates to complete an order', text: 'You gave your box of dates to complete a shop\'s order.' },
      quiet: { title: 'You passed the date shop', text: 'You passed the date shop while a box was waiting.' },
    },
    run: async (s) => {
      last = s;
      await homes.ready(s);
      try { return await story(s); } finally {
        busy = false;
        for (const a of people) a.person.lookTarget = null;
        // Mansour never stands holding it: back on the counter, where it waits.
        if (mansour.hands.item === box) { mansour.hands.detach(); box.setWorld(onCounter); box.captureRest(); }
      }
    },
    update: (dt) => {
      homes.update();
      shopwork(dt);
      dinaGoes.update();
      abdelGoes.update();
      wipe.update(dt);
      steady.update(dt);
      for (const a of away) if (flat(a.person.position, DATES.counter) > 9) goneWhenUnseen(c.stage.camera, a);
      hideFar(c.stage.camera.position, people);
    },
    reset: () => {
      busy = false;
      work = { what: 0, t: 2 };
      dinaGoes.stop();
      abdelGoes.stop();
      away.clear();
      wipe.clear();
      steady.clear();
      if (last && me.hands.item === box) last.carry(null);
      for (const a of people) { a.hands.reset(); stillNow(a); back(a); }
      recall(box, [mansour.hands, dina.hands, abdel.hands, me.hands]);
      // Back on the shelf for the morning.
      box.setWorld(shelfHome);
      box.captureRest();
      box.home.copy(box.rest);
      box.object.visible = true;
      for (const a of people) homes.later(a);
    },
    dispose: () => {
      for (const d of drops) { const i = c.place.drops.indexOf(d); if (i >= 0) c.place.drops.splice(i, 1); }
      release(c);
    },
  };
};

export type { Item };
