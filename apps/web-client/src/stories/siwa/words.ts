import { CylinderGeometry, Matrix4, Vector3 } from 'three';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { hideFar } from '../shared/kit';
import { aside, flatOn, furnish, giveWay, groundOf, Homes, makeRoom, Palm, person, release, round, shared, silence, stillNow, whenFree, yawTo } from './kit';
import { plait, rope, trestle } from './props';
import { HEIGHT, WORDS } from './spots';

/**
 * `siwa-words`, Grandfather is listening. The garden trestle, morning and afternoon. Geddi
 * stands twisting palm-fibre rope off a post at the trestle's end; Yahya, fourteen, plaits a
 * mat beside him. They are already at it when Omar comes through the palms. Omar can take the
 * rope's end and keep it taut while they talk: that is the working beside them.
 */
export const words: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const scene = c.place.scene;
  const me = c.place.actors[0];
  const geddi = await person(c, sh, 'geddi', WORDS.geddi);
  const yahya = await person(c, sh, 'yahya', WORDS.yahya);
  const people = [geddi, yahya];
  giveWay(people, me);
  makeRoom(c, people);

  // The trestle, the rope coming off a post at its west end, and Yahya's half-done mat.
  const T = WORDS.trestle;
  const y0 = ground(T.x, T.z);
  const table = trestle(sh.props, T.length, T.depth, HEIGHT.trestle);
  table.position.set(T.x, y0, T.z);
  furnish(c, table, 'garden trestle', T.x, T.z, T.length, T.depth, y0 + HEIGHT.trestle);
  const { coil, strand } = rope(sh.props, 1);
  coil.position.set(T.x - 0.75, y0 + HEIGHT.trestle, T.z - 0.12);
  const mat = plait(sh.props);
  mat.position.set(WORDS.yahya.x, y0 + HEIGHT.trestle, T.z + 0.12);
  mat.rotation.y = Math.PI;
  // The post the rope is made fast to: a palm-rib stake, the strand tied at hand height.
  const post = sh.props.solid([sh.props.part(new CylinderGeometry(0.035, 0.045, 1.1, 6), 0x6b5236, 0, 0.55)]);
  post.position.set(WORDS.post.x, ground(WORDS.post.x, WORDS.post.z), WORDS.post.z);
  for (const o of [coil, mat, post, strand]) { o.userData.stays = true; scene.add(o); }
  const tie = new Vector3(WORDS.post.x, ground(WORDS.post.x, WORDS.post.z) + 1.0, WORDS.post.z);

  const homes = new Homes(c.stage.camera);
  homes.add(geddi, WORDS.geddi, () => { geddi.home(); });
  homes.add(yahya, WORDS.yahya, () => { yahya.home(); });
  // Geddi: the left hand holds the strand, the right rolls it, both at the trestle's height.
  const hold = new Palm(geddi.person, 'L');
  const roll = new Palm(geddi.person, 'R');
  // Yahya: both hands flat in the mat, crossing a strip over and under.
  const over = new Palm(yahya.person, 'R');
  const under = new Palm(yahya.person, 'L');
  // Omar's own hand on the rope's end, while he keeps it taut for them.
  const mine = new Palm(me.person, 'R');
  let helping = false;
  /** How hard each works right now, 0 still to 1 busy: they slow while they listen. */
  const pace = { geddi: 1, yahya: 1 };
  let clock = 0;

  const work = (): void => {
    if (!homes.waiting(geddi) && !geddi.walker.busy) {
      if (!hold.on) { hold.go(round(-0.08, 1.02, 0.44), 0.6); roll.go(round(0.16, 1.0, 0.42), 0.6); }
      const k = pace.geddi;
      // Rolling the strand away from him and back: a twist is a push along it.
      roll.wobble[0] = Math.sin(clock * 3.4) * 0.05 * k;
      roll.wobble[2] = Math.cos(clock * 3.4) * 0.035 * k;
      hold.wobble[2] = Math.sin(clock * 0.7) * 0.01;
    }
    if (!homes.waiting(yahya) && !yahya.walker.busy) {
      if (!over.on) { over.go(flatOn(0.08, HEIGHT.trestle + 0.03, 0.4, 'plate'), 0.6); under.go(flatOn(-0.12, HEIGHT.trestle + 0.025, 0.38, 'relaxed'), 0.6); }
      const k = pace.yahya;
      over.wobble[0] = Math.sin(clock * 2.2) * 0.07 * k;
      over.wobble[1] = Math.max(0, Math.sin(clock * 4.4)) * 0.03 * k;
      under.wobble[2] = Math.sin(clock * 2.2 + 1) * 0.02 * k;
    }
  };

  /** The strand runs from the post to whoever has its end: Geddi's left hand, or Omar's. */
  const end = new Vector3();
  const palmAt = new Matrix4();
  const lay = (): void => {
    const hand = helping ? me.person.right : geddi.person.left;
    end.setFromMatrixPosition(hand.palmWorld(palmAt));
    const d = end.distanceTo(tie);
    strand.position.copy(tie);
    strand.scale.set(Math.max(0.05, d), 1, 1);
    strand.rotation.set(0, -Math.atan2(end.z - tie.z, end.x - tie.x), Math.asin(Math.max(-1, Math.min(1, (end.y - tie.y) / Math.max(d, 0.01)))));
  };

  /** Omar takes the rope's end from Geddi and keeps it taut, standing at the trestle; he lets go when he moves. */
  const help = async (s: MomentStage): Promise<void> => {
    if (helping || s.player.hands.item) return;
    await s.borrow(async (loan) => {
      // On the trestle's near side, clear of Geddi behind it, facing back along the strand to the post.
      const at = { x: WORDS.post.x + 1.3, z: WORDS.trestle.z - WORDS.trestle.depth / 2 - 0.45 };
      const stand = { ...at, yaw: yawTo(at, WORDS.post) };
      if (!(await loan.walkTo(stand, tie)) || loan.left()) return;
      helping = true;
      mine.go(round(0.12, 1.0, 0.42), 0.5);
      // Geddi lets the strand go into Omar's hand and rolls fibre under both palms on the trestle top.
      hold.go(flatOn(-0.13, HEIGHT.trestle + 0.03, 0.46, 'relaxed'), 0.5);
      roll.go(flatOn(0.13, HEIGHT.trestle + 0.035, 0.46, 'plate'), 0.5);
      geddi.person.lookTarget = me.person.headPosition(new Vector3());
      await s.time.until(() => loan.left(), 600);
    });
    helping = false;
    mine.free();
    geddi.person.lookTarget = null;
    // The strand back in his own left hand.
    hold.go(round(-0.08, 1.02, 0.44), 0.6);
    roll.go(round(0.16, 1.0, 0.42), 0.6);
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    const near = (r: number) => (): boolean => s.distance(geddi.person.position) < r;
    if (!(await whenFree(s, near(16)))) return null;
    // A rope end is there to take for as long as this goes on.
    const take = s.prompt({ id: 'rope', prompt: 'Hold the rope end', at: () => end, reach: 1.6, run: () => aside(help(s)) });
    try {
      // Already going on: Geddi has been teaching the twist.
      yahya.person.lookTarget = geddi.person.headPosition(new Vector3());
      await s.time.until(near(6), 40);
      if (!near(6)()) return null;
      yahya.person.lookTarget = me.person.headPosition(new Vector3());
      yahya.person.shrug();
      await s.say(yahya, 'Yahya', 'Siwi is for grandparents. School is Arabic, the phone is Arabic, the tourists want English.');
      yahya.person.lookTarget = geddi.person.headPosition(new Vector3());
      // Geddi does not look up; his hands slow a little. He is listening.
      pace.geddi = 0.5;
      const quiet = silence(s, () => geddi.person.position, 24, 9);
      const said = await s.offer([
        { id: 'three', label: '"Then learn all three. Geddi only had two."' },
        { id: 'right', label: '"He\'s not wrong, Geddi."' },
        { id: 'jackal', label: '"Geddi, tell him the one about the jackal."' },
      ], () => quiet());
      pace.geddi = 1;
      if (said === 'three') {
        yahya.person.lookTarget = me.person.headPosition(new Vector3());
        await s.say(yahya, 'Yahya', 'Three is a lot of homework.');
        yahya.person.lookTarget = null;
        return 'three';
      }
      if (said === 'right') {
        geddi.person.nod();
        await s.say(geddi, 'Geddi', 'He is not wrong.');
        // He goes on twisting.
        return 'right';
      }
      if (said === 'jackal') {
        // A story in Siwi, low. Not subtitled: only the one word.
        geddi.person.lookTarget = yahya.person.headPosition(new Vector3());
        pace.geddi = 0.35;
        pace.yahya = 0.6;
        s.sound('murmur', geddi.person.headPosition(new Vector3()));
        await s.say(geddi, 'Geddi', '... azidi ...');
        await s.time.wait(4);
        s.sound('murmur', geddi.person.headPosition(new Vector3()));
        return 'jackal';
      }
      // Nothing said: they talk on between themselves about words.
      yahya.person.lookTarget = geddi.person.headPosition(new Vector3());
      return 'quiet';
    } finally {
      take();
    }
  };

  return {
    id: 'siwa-words', title: 'Grandfather is listening', notice: 'Geddi twisting rope at the trestle, and Yahya plaiting beside him.',
    beats: ['siwa-morning', 'siwa-afternoon'], at: new Vector3(T.x, 0, T.z), radius: 12, actors: people,
    endings: {
      three: { title: 'You told Yahya to learn all three', text: 'You told Yahya to learn all three.' },
      right: { title: 'You said Yahya was not wrong', text: 'You said Yahya was not wrong.' },
      jackal: { title: 'You asked for the story about the jackal', text: 'You asked your grandfather for the story about the jackal.' },
      quiet: { title: 'You worked beside them', text: 'You worked beside them while they talked about words.' },
    },
    run: async (s) => {
      await homes.ready(s);
      try { return await story(s); } finally {
        for (const a of people) a.person.lookTarget = null;
        pace.geddi = 1;
        pace.yahya = 1;
      }
    },
    update: (dt) => {
      clock += dt;
      hold.after();
      roll.after();
      homes.update();
      work();
      hold.update(dt);
      roll.update(dt);
      over.update(dt);
      under.update(dt);
      mine.update(dt);
      if (strand.visible) lay();
      hideFar(c.stage.camera.position, people);
    },
    reset: () => {
      helping = false;
      for (const p of [hold, roll, over, under, mine]) { p.clear(); p.wobble.fill(0); }
      pace.geddi = 1;
      pace.yahya = 1;
      for (const a of people) { a.hands.reset(); stillNow(a); homes.later(a); }
    },
    dispose: () => release(c),
  };
};
