import { Vector3 } from 'three';
import { keepOutOfCrowd } from '../places/town-life';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { silence, someone } from './common';
import { Errand, face, flat, Gaze, giveWay, hideFar, Homes, walk, yawTo } from './props-kit';

/** Mo stands by the honey stall; his dad is two stalls along, looking the other way. */
const MO = { x: 38.8, z: 34.7, yaw: -0.4 };
const DAD = { x: 30.2, z: 34.6, yaw: Math.PI * 0.85 };
/** Dad's search along the stall fronts. */
const SEARCH = [{ x: 27.5, z: 34.4, yaw: Math.PI }, { x: 31.5, z: 33.2, yaw: -Math.PI / 2 }, { x: 26, z: 33.5, yaw: Math.PI * 0.8 }];
/** Where the two of them go afterwards: across the square and out east. */
const AWAY = { x: 62, z: 20 };
const BEYOND = { x: 64, z: -30 };
const STALL_VOICE = new Vector3(38.8, 1.5, 37.4);

/**
 * A small boy at the market has lost sight of his dad, who is looking two stalls away.
 * Crouching, staying, calling out, walking along with him, telling the stall keeper or
 * walking past: it always ends well, by itself if need be.
 */
export const lostChild: MomentBuilder = async (c) => {
  keepOutOfCrowd('child_b', 'town_c');
  const mo = await someone(c, 'child_b', MO);
  const dad = await someone(c, 'town_c', DAD);
  const gaze = new Gaze();
  const togetherMo = new Errand(mo);
  const togetherDad = new Errand(dad);
  const camera = c.stage.camera.position;
  const homes = new Homes(c.stage.camera);
  homes.add(mo, MO, () => { mo.home(); mo.person.object.visible = true; });
  homes.add(dad, DAD, () => { dad.home(); dad.person.object.visible = true; });
  giveWay([mo, dad], c.place.actors[0]);
  let follow: { x: number; z: number } | null = null;
  const trail = { x: 0, z: 0 };
  let run = 0;

  const story = async (s: MomentStage, token: number): Promise<string | null> => {
    const p = s.player;
    let found = false;
    mo.person.play('m_idle_look_around_01', { loop: true, fade: 0.6 });
    // Dad searches the stalls, his back mostly turned.
    void (async () => {
      for (let i = 0; token === run && !found; i++) { await walk(dad, SEARCH[i % SEARCH.length], 1.0); if (token === run && !found) await s.time.wait(2.5).catch(() => {}); }
    })();
    let soon = 40;
    let answer: string | null = null;
    let t = 0;
    void s.time.run(600, (_k, dt) => { t += dt; }).catch(() => {});
    const near = (): boolean => s.distance(mo.person.position) < 4.5;

    await s.time.until(() => s.distance(mo.person.position) < 7, 30);
    await s.time.until(() => s.quiet, 30);
    if (s.distance(mo.person.position) < 7) void s.think('That boy keeps turning round. Nobody is holding his hand.').catch(() => {});
    gaze.set(mo, p);
    const stall = s.prompt({
      id: 'stall', prompt: 'Tell the stall keeper', at: new Vector3(38.8, 1, 36.2), reach: 1.4,
      run: async () => {
        if (answer) return;
        answer = 'told';
        await s.say(p, 'Noor', 'Excuse me, this boy has lost his dad, I think.');
        s.sound('bell', STALL_VOICE);
        await s.say(STALL_VOICE, 'Rosa', 'Oh, bless him. Has anyone lost a little one? Green honey jar!');
        soon = Math.min(soon, t + 4);
      },
    });
    const quiet = silence(s, mo.person.position, 30, 10);
    const said = await s.offer([
      { id: 'crouch', label: 'Crouch down beside him' },
      { id: 'call', label: 'Call out: "Has anyone lost a boy?"' },
      { id: 'ask', label: '"Are you looking for someone?"' },
    ], () => answer !== null || quiet());
    if (said === 'call') {
      answer = 'called';
      s.sound('call', p.person.position);
      await s.say(p, 'Noor', 'Has anyone lost a boy? About this high, orange T-shirt?');
      soon = Math.min(soon, t + 2);
    } else if (said === 'crouch' || said === 'ask') {
      if (said === 'crouch') {
        void s.borrow(async (loan) => {
          if (!(await loan.walkTo({ x: mo.person.position.x + 0.9 * Math.sin(mo.person.yaw), z: mo.person.position.z + 0.9 * Math.cos(mo.person.yaw), yaw: mo.person.yaw + Math.PI }, mo.person.headPosition(new Vector3())))) return;
          p.person.play('f_crouch_in', { fade: 0.3 });
          await s.time.wait(0.9);
          p.person.play('f_crouch_idle', { loop: true, fade: 0.3 });
          await s.time.until(() => loan.left() || found, 120);
          p.person.play('f_crouch_out', { fade: 0.25 });
          await s.time.wait(0.9);
          p.person.stopActs(0.4);
        }).catch(() => { p.person.stopActs(0.3); });
        answer = 'crouched';
      } else answer = 'stayed';
      await s.time.wait(1.2);
      await s.say(mo, 'Mo', 'I can\'t find my dad. He was buying honey and then he wasn\'t.');
      const next = await s.offer([
        { id: 'walk', label: '"Shall we walk along and look?"' },
        { id: 'coat', label: '"What does he look like?"' },
      ], silence(s, mo.person.position, 14, 8));
      if (next === 'walk') {
        answer = 'walked';
        await s.say(mo, 'Mo', 'Okay. He\'s got a white shirt. And he\'s tall. Really tall.');
        mo.person.stopActs(0.4);
        follow = trail;
      } else if (next === 'coat') {
        await s.say(mo, 'Mo', 'White shirt. Tall. He laughs really loud.');
        await s.say(p, 'Noor', 'Then we\'ll hear him before we see him.');
        soon = Math.min(soon, t + 10);
      } else {
        // Saying nothing and staying is company too.
        mo.person.nod();
      }
    }
    // The search goes on until dad turns round, sooner if he was called or walked to.
    await s.time.until(() => t > soon || (follow !== null && flat(mo.person.position, dad.person.position) < 4), 120);
    found = true;
    follow = null;
    if (!answer && near()) answer = 'stayed';
    stall();
    dad.walker.cancel();
    await face(dad, mo.person.position);
    dad.person.play('m_wave_01', { upperBody: true, fade: 0.2 });
    void s.say(dad, 'Dad', 'Mo! There you are.').catch(() => {});
    gaze.set(dad, mo);
    gaze.set(mo, dad);
    mo.person.stopActs(0.3);
    void walk(mo, { x: (mo.person.position.x + dad.person.position.x) / 2, z: (mo.person.position.z + dad.person.position.z) / 2 + 0.3 }, 2.0);
    await walk(dad, { x: (mo.person.position.x + dad.person.position.x) / 2 + 0.5, z: (mo.person.position.z + dad.person.position.z) / 2 + 0.3, yaw: yawTo(dad.person.position, mo.person.position) }, 2.0);
    await face(mo, dad.person.position);
    await s.say(dad, 'Dad', 'I turned round for one second. One second!');
    if (s.distance(mo.person.position) < 8) {
      gaze.set(dad, p);
      dad.person.nod();
      await s.say(dad, 'Dad', answer ? 'Thank you. He wanders. He gets that from me.' : 'He wanders. He gets that from me.');
    }
    if (answer === 'crouched') await s.say(mo, 'Mo', 'Bye. You can get up now.');
    gaze.clear();
    togetherDad.go(BEYOND, 1.2);
    togetherMo.go({ x: BEYOND.x - 0.6, z: BEYOND.z + 0.4 }, 1.25);
    void walk(dad, AWAY, 1.2);
    await s.time.wait(2);
    return answer;
  };

  return {
    id: 'lost-child', title: 'A boy at the stalls', notice: 'A small boy stands very still by the honey stall, turning to look at every coat.',
    beats: ['afternoon'], at: () => mo.person.position, radius: 11, leave: Infinity, actors: [mo, dad],
    endings: {
      crouched: { title: 'You crouched beside a lost boy', text: 'You got down to Mo\'s height by the honey stall and kept him company until his dad came.' },
      stayed: { title: 'You stayed near a lost boy', text: 'You stood a little way from Mo at the market until his dad found him.' },
      called: { title: 'You called out across the market', text: 'You asked the whole market whose boy this was. His dad turned round.' },
      walked: { title: 'You walked a boy back to his dad', text: 'You walked along the stalls with Mo until he saw his dad.' },
      told: { title: 'You told the stall keeper', text: 'You told the woman at the honey stall. She rang her bell and called out.' },
    },
    run: async (s) => {
      await homes.ready(s);
      const token = ++run;
      try { return await story(s, token); } finally {
        // Left part way: they find each other anyway and go off together, never frozen mid-step.
        follow = null;
        gaze.clear();
        if (token === run && !togetherDad.going) { run++; mo.person.stopActs(0.3); togetherDad.go(BEYOND, 1.2); togetherMo.go({ x: BEYOND.x - 0.6, z: BEYOND.z + 0.4 }, 1.25); }
      }
    },
    update: () => {
      homes.update();
      gaze.update();
      if (follow) {
        // Half a step behind and to the side of whoever he is walking with.
        const me = c.place.actors[0].person;
        const tx = me.position.x - Math.sin(me.yaw) * 0.7 - Math.cos(me.yaw) * 0.5;
        const tz = me.position.z - Math.cos(me.yaw) * 0.7 + Math.sin(me.yaw) * 0.5;
        if (flat(trail, { x: tx, z: tz }) > 0.8 || !mo.walker.busy) { trail.x = tx; trail.z = tz; if (flat(mo.person.position, trail) > 0.5) void walk(mo, trail, 1.5); }
      }
      togetherMo.update();
      togetherDad.update();
      hideFar([mo, dad], camera);
    },
    reset: () => {
      run++;
      follow = null;
      togetherMo.stop();
      togetherDad.stop();
      gaze.clear();
      homes.later(mo);
      homes.later(dad);
    },
  };
};

