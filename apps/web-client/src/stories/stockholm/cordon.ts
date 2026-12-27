import { Group, Mesh, Vector3 } from 'three';
import type { Actor, CrowdApi } from '../../places/place';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import type { Blocker } from '../../world/collision';
import { crowdGivesWay, Gaze, goneWhenUnseen, quiet, silence, whenFree } from '../shared/kit';
import { Along, ball, barrierPost, box, Errand, flat, giveWay, groundOf, Homes, palmOff, palmOn, propsOf, yawTo, ease, dressedSomeone, lend, hideUnseen } from './kit';
import { DESIGN } from './spots';
import { CORDON as W } from './words';

/*
 * sth-cordon, design 3.3.1. Köpmangatan (z -10, fronts at z -12 and -8) is taped off between
 * x 30 and x 36 while a crew on ropes clears the roof of the north front; lumps of snow come
 * down inside the tape. Bertil, with his shopping, waits at the west tape: the next lane south
 * is icy. He asks to be let under.
 */

const LANE_Z = (DESIGN.cordon.z);
const TAPE_W = 30;
const TAPE_E = 36;
/** Where Bertil waits, west of the tape, half turned to the roof. */
const START = { x: 28.7, z: LANE_Z - 0.3, yaw: Math.PI / 2 };
/** Through, and on toward Österlånggatan. */
const THROUGH = { x: 40.5, z: LANE_Z };
const BEYOND = [{ x: 44.5, z: LANE_Z }, { x: 45, z: -30 }];
/** The long way: back to the square, south, the lane at z 6, Österlånggatan, and up to the far end of the tape. */
const ROUND = [{ x: 21, z: -9 }, { x: 20.5, z: 6 }, { x: 44.5, z: 6 }, { x: 44.5, z: LANE_Z }];
/**
 * He waits at whichever end of the tape Saga comes to (from home it is the east end, from the
 * square the west): everything above is written for the west end and mirrored about the middle
 * of the taped stretch for the east one, where he is on his way to the square instead.
 */
const MID = (TAPE_W + TAPE_E) / 2;
const BEYOND_EAST = [{ x: 21.5, z: LANE_Z }, { x: 19, z: -30 }];
/** The eaves of the north front: where the crew works, and the lumps start from. */
const EAVES = 14.5;

/** A cordon's tape from post to post, sagging, that a hand can lift in the middle. */
class Tape {
  readonly group = new Group();
  private readonly a = new Mesh();
  private readonly b = new Mesh();
  readonly mid = new Vector3();
  /** Where a hand holds it up, or null for slack. */
  held: Vector3 | null = null;
  readonly from: Vector3;
  readonly to: Vector3;
  constructor(from: Vector3, to: Vector3, mesh: () => Mesh) {
    this.from = from.clone();
    this.to = to.clone();
    this.a = mesh();
    this.b = mesh();
    this.group.add(this.a, this.b);
    this.update();
  }
  private span(m: Mesh, p: Vector3, q: Vector3): void {
    m.position.copy(p).add(q).multiplyScalar(0.5);
    m.scale.set(1, 1, Math.max(p.distanceTo(q), 0.01));
    m.lookAt(q);
  }
  update(): void {
    if (this.held) this.mid.copy(this.held);
    else this.mid.copy(this.from).add(this.to).multiplyScalar(0.5).setY((this.from.y + this.to.y) / 2 - 0.06);
    this.span(this.a, this.from, this.mid);
    this.span(this.b, this.mid, this.to);
  }
}

export const cordon: MomentBuilder = async (c) => {
  const ground = groundOf(c);
  const p = propsOf(c);
  const me = c.place.actors[0];
  const scene = c.place.scene;
  const y0 = ground(DESIGN.cordon.x, LANE_Z);
  const bertil = await dressedSomeone(c, 'bertil', START);
  bertil.person.ground = ground;
  const crowd = (c.place as { open?: { crowd: CrowdApi | null } }).open?.crowd ?? null;
  if (crowd) { crowdGivesWay([bertil], crowd); }
  giveWay([bertil], me);

  // His shopping, hanging from his left hand by its handles.
  // It hangs plumb under the hand however the arm swings: a bag on two handles, not a box on the wrist.
  const bag = p.solid([
    p.part(box(0.3, 0.3, 0.13), 0x2f5a3a, 0, -0.29), p.part(box(0.26, 0.05, 0.11), 0xd8c49a, 0, -0.13),
    p.part(box(0.015, 0.14, 0.015), 0x24452c, -0.07, -0.07), p.part(box(0.015, 0.14, 0.015), 0x24452c, 0.07, -0.07),
  ]);
  scene.add(bag);
  const bagHand = bertil.person.bone('Bip01_L_Hand');
  const bagAt = new Vector3();
  const hang = (): void => {
    bagHand.getWorldPosition(bagAt);
    bag.position.set(bagAt.x, bagAt.y - 0.03, bagAt.z);
    bag.rotation.y = bertil.person.yaw + Math.PI / 2;
    bag.visible = bertil.person.object.visible;
  };

  // Two tapes across the lane, each between two weighted posts.
  const tapeMesh = (): Mesh => p.solid([p.part(box(0.05, 0.004, 1), 0xd8282a, 0, 0, 0), p.part(box(0.05, 0.0042, 0.25), 0xf2f2f2, 0, 0, 0)]);
  const tapes = [TAPE_W, TAPE_E].map((x) => {
    const n = new Vector3(x, ground(x, LANE_Z - 1.75) + 0.95, LANE_Z - 1.75);
    const s = new Vector3(x, ground(x, LANE_Z + 1.75) + 0.95, LANE_Z + 1.75);
    for (const at of [n, s]) {
      const post = barrierPost(p);
      post.position.set(at.x, at.y - 0.95, at.z);
      scene.add(post);
    }
    const t = new Tape(n, s, tapeMesh);
    scene.add(t.group);
    return t;
  });
  // Nobody walks into the taped stretch; it opens for whoever is let through.
  const shut: Blocker = c.place.world.box('sth-cordon', (TAPE_W + TAPE_E) / 2, LANE_Z, TAPE_E - TAPE_W, 4, { y1: y0 + 1 });

  // A rope down the front from the eaves, and the lumps that come down inside the tape.
  const rope = p.solid([p.part(box(0.025, EAVES - 2.4, 0.025), 0xc8b070, 0, (EAVES - 2.4) / 2)]);
  rope.position.set(34.6, y0 + 2.4, LANE_Z - 1.85);
  scene.add(rope);
  const lumps = Array.from({ length: 3 }, () => { const m = p.solid([p.part(ball(0.16, 8, 6), 0xeef2f6, 0, 0)]); m.visible = false; scene.add(m); return { m, v: 0, x: 0 }; });
  const pile = p.solid([p.part(ball(0.6, 10, 6), 0xe6ecf0, 0, 0)]);
  pile.scale.set(1.6, 0.35, 0.8);
  pile.position.set(33, y0, LANE_Z - 1.35);
  scene.add(pile);

  /** Which end he waits at: false the west (as written), true the east. Chosen while he is out of sight. */
  let east = false;
  const mx = (x: number): number => (east ? 2 * MID - x : x);
  const my = (yaw: number): number => (east ? -yaw : yaw);
  const pt = <T extends { x: number; z: number }>(q: T): T => ({ ...q, x: mx(q.x) });
  const start = (): { x: number; z: number; yaw: number } => ({ x: mx(START.x), z: START.z, yaw: my(START.yaw) });
  const beyond = (): { x: number; z: number }[] => (east ? BEYOND_EAST : BEYOND);
  const round = (): { x: number; z: number }[] => ROUND.map(pt);
  const first = (): Tape => tapes[east ? 1 : 0];
  const second = (): Tape => tapes[east ? 0 : 1];
  /** How far he is along the lane in his own direction, from the middle of the taped stretch. */
  const along0 = (x: number): number => (east ? MID - x : x - MID);

  const gaze = new Gaze();
  const along = new Along(bertil, () => me);
  const errand = new Errand(bertil);
  const homes = new Homes(c.stage.camera);
  const put = (): void => {
    const at = start();
    bertil.home();
    bertil.person.place(at.x, at.z, at.yaw);
    bertil.person.object.visible = true;
    bertil.person.play('m_hold_bag_idle', { upperBody: true, loop: true, fade: 0.2 });
  };
  const setHome = (): void => homes.add(bertil, start(), put);
  setHome();
  bertil.person.play('m_hold_bag_idle', { upperBody: true, loop: true, fade: 0.2 });
  const roof = new Vector3(33, y0 + EAVES, LANE_Z - 1.9);

  let falling = true;
  let clock = 0;
  let n = 0;
  /** Someone's hand on a tape: whose, which tape, and how far it has come. */
  let lifting: { who: Actor; tape: Tape; w: number; on: boolean } | null = null;
  /** His left wrist up to read the watch, 0..1. */
  let watch = 0;
  let watching = false;
  /** Talking about roofs on the way round: the next line and when. */
  let talk: { s: MomentStage; next: number; i: number } | null = null;
  let last: MomentStage | null = null;
  /** A story is running: he keeps the end he is at. */
  let busy = false;
  const v = new Vector3();
  const f = new Vector3();
  const u = new Vector3();

  /** A lump of snow off the eaves every few seconds while the crew works; the same ones every time. */
  const drop = (dt: number): void => {
    clock -= dt;
    if (falling && clock <= 0) {
      const l = lumps[n % lumps.length];
      l.x = 31 + ((n * 2.3) % 4.2);
      l.v = 0;
      l.m.position.set(l.x, y0 + EAVES, LANE_Z - 1.7);
      l.m.visible = true;
      n++;
      clock = 3.5 + ((n * 1.7) % 3);
    }
    for (const l of lumps) {
      if (!l.m.visible) continue;
      l.v += 9.8 * dt;
      l.m.position.y -= l.v * dt;
      if (l.m.position.y < y0 + 0.1) { l.m.visible = false; pile.scale.x = Math.min(2.4, pile.scale.x + 0.02); }
    }
  };

  /** Hold a tape up at shoulder height in someone's hand, or let it down. */
  const hand = (dt: number): void => {
    if (!lifting) { for (const t of tapes) { t.held = null; t.update(); } return; }
    const l = lifting;
    l.w = ease(l.w, l.on, dt, 2.2);
    const pp = l.who.person;
    const t = l.tape;
    // The hand meets the tape where it hangs beside the right hip, then carries it up to the
    // shoulder. Always measured from the tape's own posts, never from where it was held last.
    const shoulder = (l.who === me ? 1.42 : 1.38) + ground(pp.position.x, pp.position.z);
    const rz = pp.position.z + Math.sin(pp.yaw) * 0.14;
    const z = Math.min(Math.max(rz, t.from.z + 0.3), t.to.z - 0.3);
    const k = (z - t.from.z) / (t.to.z - t.from.z);
    const slack = t.from.y + (t.to.y - t.from.y) * k - 0.06 * Math.sin(k * Math.PI);
    v.set(t.from.x, slack + (shoulder - slack) * Math.max(0, (l.w - 0.4) / 0.6), z);
    t.held = l.w > 0.4 ? v : null;
    t.update();
    palmOn(pp, 'R', v, f.set(0, 0, 1).applyAxisAngle(u.set(0, 1, 0), pp.yaw + Math.PI / 2), u.set(0, -1, 0), 'wrap', Math.min(1, l.w * 1.6));
    if (!l.on && l.w === 0) { palmOn(pp, 'R', v, f, u, 'relaxed', 0); lifting = null; }
  };

  /** Bertil through the tape: someone holds the first one; he lifts the second himself. */
  const through = async (s: MomentStage, held: boolean): Promise<void> => {
    gaze.set(bertil, null);
    shut.enabled = false;
    if (!held) {
      await bertil.walker.goTo(mx(TAPE_W - 0.55), LANE_Z + 0.4, my(Math.PI / 2), 1.0);
      lifting = { who: bertil, tape: first(), w: 0, on: true };
      await s.time.wait(0.9);
    }
    // Under it with a little stoop: the tape is the reason.
    bertil.person.lean = 0.12;
    await bertil.walker.goTo(mx(TAPE_W + 1.2), LANE_Z + 0.2, null, 1.0);
    bertil.person.lean = 0;
    if (lifting && lifting.who === bertil) lifting.on = false;
    await s.time.until(() => !lifting || lifting.who !== bertil, 2);
    await bertil.walker.goTo(mx(TAPE_E - 0.6), LANE_Z + 0.2, my(Math.PI / 2), 1.1);
    // Her hand is off the first tape before his goes to the second: one hand on a tape at a time.
    await s.time.until(() => !lifting, 2);
    if (lifting) { palmOff(lifting.who.person, 'R'); lifting = null; }
    lifting = { who: bertil, tape: second(), w: 0, on: true };
    await s.time.wait(0.8);
    bertil.person.lean = 0.12;
    await bertil.walker.goTo(mx(TAPE_E + 1.2), LANE_Z, null, 1.0);
    bertil.person.lean = 0;
    lifting.on = false;
    shut.enabled = true;
    errand.go([pt(THROUGH), ...beyond()], 1.1);
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    // He has been waiting a while already, looking up at the roof.
    await s.time.until(() => s.distance(bertil.person.position) < 11.5, 600);
    if (!(await whenFree(s, () => bertil.person.position, 14))) return null;
    gaze.set(bertil, me);
    const asking = s.say(bertil, W.name, W.ask);
    quiet(asking);
    const said = await s.offer([
      { id: 'round', label: `"${W.replies.round}"` },
      { id: 'roof', label: `"${W.replies.roof}"` },
      { id: 'lift', label: `"${W.replies.lift}"` },
    ], silence(s, () => bertil.person.position, 16, 11));
    // Walking round, or to the tape, starts at once; anything said waits for him to finish his line.
    if (said !== 'round' && said !== 'lift') await asking.catch(() => {});

    if (said === 'roof') {
      // She has called up: both look up at the eaves until the answer comes.
      gaze.set(bertil, roof);
      s.gaze(roof);
      falling = false;
      await s.time.wait(2.2);
      await s.say(roof, W.crew, W.roofAnswer);
      s.gaze(null);
      await through(s, false);
      return 'roof';
    }
    if (said === 'lift') {
      let going: Promise<void> | null = null;
      await lend(c, s, async (loan) => {
        const t = first();
        if (!(await loan.walkTo({ x: mx(TAPE_W - 0.45), z: LANE_Z - 0.7, yaw: my(Math.PI / 2) }, t.mid)) || loan.left()) return;
        lifting = { who: me, tape: t, w: 0, on: true };
        await s.time.wait(0.7);
        // He finishes what he was saying before he goes under.
        await asking.catch(() => {});
        // He goes under while her hand holds it; the crew sees him from above.
        going = through(s, true);
        await s.time.wait(1.2);
        falling = false;
        void s.say(roof, W.crew, W.roofCaught).catch(() => {});
        await s.time.until(() => along0(bertil.person.position.x) > TAPE_W + 1 - MID || loan.left(), 8);
        if (lifting?.who === me) lifting.on = false;
        await s.time.until(() => !lifting || lifting.who !== me, 1.5);
      });
      // She is hers again as soon as the tape is down; he goes on to the second tape by himself.
      if (going) await going;
      else { await asking.catch(() => {}); await through(s, false); }
      return 'lift';
    }
    if (said === 'round') {
      gaze.set(bertil, null);
      along.start(-1);
      void asking.then(() => { if (along.on) talk = { s, next: 3, i: 0 }; }, () => {});
      const way = round();
      const far = flat(bertil.person.position, way[way.length - 1]);
      // Round with her, at her pace, as far as she goes; at the far end of the tape he says thanks.
      let still = 0;
      let away = 0;
      const arrived = (): boolean => along0(bertil.person.position.x) > 41 - MID && Math.abs(bertil.person.position.z - LANE_Z) < 6;
      quiet(s.time.run(1e9, (_k, dt) => {
        still = me.person.speed < 0.1 ? still + dt : 0;
        away = s.distance(bertil.person.position) > 12 ? away + dt : 0;
      }));
      await s.time.until(() => arrived() || still > 40 || away > 3, 1e9);
      talk = null;
      along.stop();
      const there = arrived();
      const share = 1 - flat(bertil.person.position, way[way.length - 1]) / Math.max(far, 1);
      gaze.set(bertil, me);
      if (there) await s.say(bertil, W.name, W.thanks);
      else if (s.distance(bertil.person.position) < 14) await s.say(bertil, W.name, W.goOn);
      gaze.set(bertil, null);
      errand.go(there ? beyond() : [...way.filter((r) => along0(r.x) > along0(bertil.person.position.x) - 1), ...beyond()], 1.0);
      return there || share > 0.6 ? 'round' : 'roundPart';
    }
    // Walked on, or let it be: his watch, then the roof.
    gaze.set(bertil, null);
    watching = true;
    await s.time.wait(2.2).catch(() => {});
    watching = false;
    gaze.set(bertil, roof);
    return 'silence';
  };

  return {
    id: 'sth-cordon', title: W.title, notice: W.notice, beats: ['sth-day'],
    at: new Vector3(MID, y0, LANE_Z), radius: 13,
    // Walking round together goes as far as she goes.
    get leave() { return along.on ? Infinity : 30; },
    actors: [bertil],
    endings: W.endings,
    run: async (s) => {
      last = s;
      busy = true;
      await homes.ready(s);
      try { return await story(s); } finally {
        busy = false;
        along.stop();
        talk = null;
        if (lifting?.who === me) { palmOn(me.person, 'R', v, f, u, 'relaxed', 0); lifting = null; }
        gaze.clear();
        shut.enabled = true;
      }
    },
    update: (dt) => {
      homes.update();
      errand.update();
      along.update(dt);
      gaze.update();
      drop(dt);
      hand(dt);
      // The watch on his right wrist, brought up to be read.
      watch = ease(watch, watching, dt, 2.5);
      if (watch > 0) {
        const bp = bertil.person;
        const fx = Math.sin(bp.yaw);
        const fz = Math.cos(bp.yaw);
        v.set(bp.position.x + fx * 0.3 + fz * 0.05, bp.position.y + 1.12, bp.position.z + fz * 0.3 - fx * 0.05);
        palmOn(bp, 'R', v, f.set(-fz, 0.2, fx), u.set(0, -1, 0).addScaledVector(f.set(fx, 0, fz), -0.4), 'relaxed', watch);
        bp.lookTarget = watch > 0.5 ? v : bp.lookTarget;
      }
      if (talk && talk.s === last) {
        talk.next -= dt;
        if (talk.next <= 0 && me.person.speed > 0.3 && flat(bertil.person.position, me.person.position) < 3) {
          talk.next = 7;
          quiet(talk.s.say(bertil, W.name, W.roofs[talk.i++ % W.roofs.length]));
        }
      }
      if (errand.going && flat(bertil.person.position, beyond()[beyond().length - 1]) < 3) goneWhenUnseen(c.stage.camera, bertil);
      // Which end he waits at follows the side Saga is on, decided only while the story is not
      // running, he is at home and she is too far round the corner to see him change ends.
      if (!busy && !errand.going && homes.idle && flat(me.person.position, { x: MID, z: LANE_Z }) > 22) {
        const want = me.person.position.x > MID;
        if (want !== east) { east = want; setHome(); put(); }
      }
      hideUnseen(c.stage.camera, [bertil]);
      hang();
    },
    reset: () => {
      along.stop();
      errand.stop();
      talk = null;
      falling = true;
      clock = 0;
      n = 0;
      watching = false;
      watch = 0;
      lifting = null;
      for (const l of lumps) l.m.visible = false;
      pile.scale.set(1.6, 0.35, 0.8);
      shut.enabled = true;
      busy = false;
      palmOn(bertil.person, 'R', v, f, u, 'relaxed', 0);
      palmOn(me.person, 'R', v, f, u, 'relaxed', 0);
      gaze.clear();
      bertil.person.lean = 0;
      for (const t of tapes) { t.held = null; t.update(); }
      homes.later(bertil);
    },
  };
};

export const BERTIL_START = START;
export const CORDON_SPOTS = { start: START, tapes: [TAPE_W, TAPE_E], lane: LANE_Z, round: ROUND, yaw: yawTo(START, THROUGH) };
