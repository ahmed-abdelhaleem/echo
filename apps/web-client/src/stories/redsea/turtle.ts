import { Group, SphereGeometry, Vector3, type Mesh } from 'three';
import type { Seat } from '../../character/person';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { quiet, whenFree, Gaze } from '../shared/kit';
import { clip, flat, giveRoom, groundOf, Homes, noodle, passedBy, person, release, shared, still, walk, yawTo, type Person } from './kit';
import { SPOTS } from './spots';
import { TURTLE as T } from './words';

/** Deeper than this a nine-year-old floats on his noodle instead of walking on the sand. */
const FLOATS = -1.0;

/**
 * A child in the water who walks where it is shallow and floats on his noodle where it is not,
 * moved by hand toward a goal at a given pace: chest over the noodle, legs trailing, a small kick.
 */
class Paddler {
  goal: { x: number; z: number } | null = null;
  pace = 1;
  private readonly seat: Seat = { hip: new Vector3(), yaw: 0, carried: true, tilt: { pitch: 0.95, roll: 0 }, fade: 0.5 };
  private t = 0;
  private since = 1;
  constructor(private readonly a: Person, private readonly ground: (x: number, z: number) => number) {}
  get floating(): boolean { return this.a.manual === true; }
  stop(): void { this.goal = null; this.a.walker.cancel(); }
  update(dt: number): void {
    const p = this.a.person;
    const deep = this.ground(p.position.x, p.position.z) < FLOATS;
    this.t += dt;
    if (deep && !this.a.manual) {
      this.a.walker.cancel();
      this.a.manual = true;
      p.seat = this.seat;
    } else if (!deep && this.a.manual) {
      this.a.manual = false;
      p.seat = null;
      p.place(p.position.x, p.position.z, p.yaw);
    }
    if (this.a.manual) {
      // Floating: drift toward the goal at the asked pace, turning as he goes.
      if (this.goal) {
        const dx = this.goal.x - p.position.x;
        const dz = this.goal.z - p.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.2) {
          const step = Math.min(d, this.pace * dt);
          p.position.x += (dx / d) * step;
          p.position.z += (dz / d) * step;
          const want = Math.atan2(dx, dz);
          let turn = want - p.yaw;
          turn = Math.atan2(Math.sin(turn), Math.cos(turn));
          p.yaw += Math.max(-2 * dt, Math.min(2 * dt, turn));
        }
      }
      this.seat.yaw = p.yaw;
      this.seat.hip.set(p.position.x, -0.22 + Math.sin(this.t * 1.7) * 0.03, p.position.z);
      this.seat.tilt!.roll = Math.sin(this.t * 3.1) * 0.06;
      p.position.y = this.seat.hip.y;
      return;
    }
    // Wading: the walker, a fresh goal a few times a second.
    this.since += dt;
    if (this.goal && this.since > 0.3 && flat(p.position, this.goal) > 0.4) {
      this.since = 0;
      void this.a.walker.goTo(this.goal.x, this.goal.z, null, this.pace);
    }
  }
  release(): void {
    this.goal = null;
    this.a.manual = false;
    this.a.person.seat = null;
  }
}

/**
 * The way from `a` to `b`, round `her` if she stands in it: a point beside her, on his side of
 * the line, until he is past her.
 */
function around(a: { x: number; z: number }, b: { x: number; z: number }, her: { x: number; z: number }, clear = 1.3): { x: number; z: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dz);
  if (l < 0.5) return b;
  const t = ((her.x - a.x) * dx + (her.z - a.z) * dz) / (l * l);
  if (t < 0 || t > 1) return b;
  const px = a.x + dx * t - her.x;
  const pz = a.z + dz * t - her.z;
  const off = Math.hypot(px, pz);
  if (off > clear) return b;
  // Out to her side the line already passes (or either, if it goes through her), a step past her.
  const nx = off > 0.05 ? px / off : -dz / l;
  const nz = off > 0.05 ? pz / off : dx / l;
  return { x: her.x + nx * clear * 1.25 - (dx / l) * 0.3, z: her.z + nz * clear * 1.25 - (dz / l) * 0.3 };
}

/**
 * Design 1.3, `sea-turtle`. Adam, about nine, chest-deep in the lagoon with a pool noodle, wants
 * to be taken out to where the turtle comes up; his sister Nour, who cannot swim, calls him back
 * from the waterline. Replies work in the water. Out to the marker float (he keeps her pace,
 * walking where he can stand and floating on the noodle where he cannot, and looks under at the
 * float); a clam on a coral head that shuts when he waves; or back to his sister.
 */
export const outToTheTurtle: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const adam = await person(c, 'child_b', SPOTS.adam);
  const nour = await person(c, 'town_b', SPOTS.nour);
  giveRoom(c, [adam, nour]);
  const homes = new Homes(c.stage.camera);
  const paddle = new Paddler(adam, ground);
  homes.add(adam, SPOTS.adam, () => { paddle.release(); adam.home(); });
  homes.add(nour, SPOTS.nour, () => nour.home());
  const gaze = new Gaze();
  const ring = noodle(sh.props);
  c.place.scene.add(ring);

  // A small coral head with a giant clam in its top, at the plan's spot: its two lips close when a hand waves over it.
  const p = sh.props;
  const head = new Group();
  const rock = new SphereGeometry(0.42, 9, 7);
  rock.scale(1.2, 0.6, 1);
  head.add(p.solid([p.part(rock, 0x8a8268, 0, 0.1)]));
  const lip = (side: number): Mesh => {
    const g = new SphereGeometry(0.11, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(1.3, 0.5, 0.7);
    const m = p.solid([p.part(g, 0x6a4a8a, 0, 0, 0)]);
    m.position.set(0, 0.34, side * 0.035);
    return m;
  };
  const lips = [lip(1), lip(-1)];
  const mantle = p.solid([p.part(new SphereGeometry(0.1, 10, 6), 0x2aa6a0, 0, 0, 0)]);
  mantle.scale.set(1.2, 0.25, 0.5);
  mantle.position.set(0, 0.36, 0);
  head.add(...lips, mantle);
  head.position.set(SPOTS.clam.x, ground(SPOTS.clam.x, SPOTS.clam.z), SPOTS.clam.z);
  c.place.scene.add(head);
  // Nobody walks through it.
  c.place.world.post('clam head', SPOTS.clam.x, SPOTS.clam.z, 0.55, 1, { camera: false });
  let shut = 0;

  const where = new Vector3(SPOTS.adam.x, 0, SPOTS.adam.z);
  const chest = new Vector3();
  let playing = 0;
  let turns = 0;
  let going: 'float' | 'clam' | 'sister' | 'home' | null = null;
  const me = c.place.actors[0];

  /**
   * Out with her: beside her at her pace, a little to her side, on whichever side he already is,
   * so that when she turns round he does not cut through her to get back to the other.
   */
  let side = 1;
  const beside = (): { x: number; z: number } => {
    const q = me.person;
    const at = (k: number): { x: number; z: number } => ({ x: q.position.x - Math.sin(q.yaw) * 0.3 - Math.cos(q.yaw) * 1.0 * k, z: q.position.z - Math.cos(q.yaw) * 0.3 + Math.sin(q.yaw) * 1.0 * k });
    if (flat(adam.person.position, at(-side)) + 0.8 < flat(adam.person.position, at(side))) side = -side;
    return at(side);
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    const passed = passedBy(s, () => adam.person.position, 9, 16);
    if (!(await whenFree(s, () => adam.person.position, 19))) return 'silence';
    gaze.set(adam, s.player);
    adam.person.wave('R');
    await s.say(adam, 'Adam', T.adam);
    gaze.set(nour, adam);
    nour.person.play(clip(nour, 'talk'), { upperBody: true, fade: 0.3 });
    await s.say(nour, 'Nour', T.nour);
    // Swimming on is an answer too: well away from where she was asked, and further from him.
    const asked = s.player.person.position.clone();
    const was = s.distance(adam.person.position);
    const swamOn = (): boolean => flat(s.player.person.position, asked) > 9 && s.distance(adam.person.position) > was + 4;
    const said = await s.offer([
      { id: 'float', label: `"${T.replies.float}"` },
      { id: 'clam', label: `"${T.replies.clam}"` },
      { id: 'sister', label: `"${T.replies.sister}"` },
    ], () => passed() || swamOn());
    if (said === 'float') {
      going = 'float';
      // To the float and back: beside her as long as she goes out or comes back; on by himself if she swims on past it.
      let atFloat = false;
      const startX = me.person.position.x;
      // She has to set off: if she has not gone out at all after a while, he lets it be.
      const off = (): boolean => me.person.position.x > startX + 4 || s.distance(where) > 20;
      await s.time.until(off, 40);
      if (!off()) {
        going = 'home';
        quiet(s.say(adam, 'Adam', T.later));
        return null;
      }
      await s.time.until(() => {
        if (!atFloat && flat(adam.person.position, SPOTS.float) < 2.5) atFloat = true;
        return atFloat || s.distance(where) > 40;
      }, 240);
      if (atFloat) {
        adam.person.lookTarget = new Vector3(SPOTS.float.x + 2, -1.5, SPOTS.float.z);
        quiet(s.say(adam, 'Adam', T.atFloat));
        await s.time.wait(3);
        adam.person.lookTarget = null;
      }
      // She turns back: he comes with her. She swims on: he goes back over the sand by himself.
      await s.time.until(() => me.person.position.x < SPOTS.float.x - 4 || me.person.position.x > SPOTS.float.x + 7, 60);
      // Either way he is done: back to his spot, by himself over the sand.
      going = 'home';
      return 'float';
    }
    if (said === 'clam') {
      going = 'clam';
      await s.time.until(() => flat(adam.person.position, SPOTS.clam) < 1.4, 20);
      adam.person.lookTarget = head.position.clone().setY(head.position.y + 0.3);
      adam.person.wave('R');
      await s.time.wait(0.8);
      shut = 1;
      s.sound('clam', head.position);
      await s.time.wait(0.6);
      quiet(s.say(adam, 'Adam', T.shut));
      await s.time.wait(2.5);
      adam.person.lookTarget = null;
      going = 'home';
      return 'clam';
    }
    if (said === 'sister') {
      going = 'sister';
      await s.time.until(() => flat(adam.person.position, SPOTS.nour) < 3, 30);
      gaze.set(nour, s.player);
      nour.person.wave('R');
      return 'sister';
    }
    return 'silence';
  };

  return {
    id: 'sea-turtle', title: T.title, notice: T.notice, beats: ['sea-afternoon'],
    at: () => adam.person.position, radius: 13, leave: 60, actors: [adam, nour], endings: T.endings,
    run: async (s) => {
      await homes.ready(s);
      try { return await story(s); } finally { gaze.clear(); }
    },
    update: (dt) => {
      homes.update();
      gaze.update();
      playing += dt;
      // Where he is going and at what pace: hers when with her, his own otherwise.
      const q = me.person;
      if (going === 'float') { paddle.goal = beside(); paddle.pace = Math.min(Math.max(q.speed * 1.05 + Math.max(0, flat(adam.person.position, paddle.goal) - 1) * 0.6, 0.5), 1.8); }
      else if (going === 'clam') { paddle.goal = { x: SPOTS.clam.x - 0.9, z: SPOTS.clam.z }; paddle.pace = 0.8; }
      else if (going === 'sister') { paddle.goal = around(adam.person.position, { x: SPOTS.nour.x + 1.4, z: SPOTS.nour.z }, q.position); paddle.pace = 0.9; }
      else if (going === 'home') { paddle.goal = around(adam.person.position, { x: SPOTS.adam.x, z: SPOTS.adam.z }, q.position); paddle.pace = 0.8; }
      else {
        // Before anyone comes: small turns on the spot, looking down for fish, a splash now and then.
        paddle.goal = null;
        if (playing > 6 && !adam.walker.busy && !adam.manual && flat(q.position, SPOTS.adam) < 60) {
          playing = 0;
          const side = (turns++ % 2) * 2 - 1;
          void walk(c, adam, { x: SPOTS.adam.x + side * 0.6, z: SPOTS.adam.z + side * 0.4, yaw: yawTo(SPOTS.adam, side > 0 ? SPOTS.float : SPOTS.nour) }, 0.6);
        }
      }
      paddle.update(dt);
      // The noodle round his chest, open behind him; under his chest when he floats.
      adam.person.bone('Bip01_Spine1').getWorldPosition(chest);
      // Afloat, the bone read here is still the standing pose (the carriage lays him forward only as the body is
      // drawn), which put the noodle in the air over his head: it lies on the water under his chest instead.
      if (adam.manual) { const q2 = adam.person; ring.position.set(q2.position.x + Math.sin(q2.yaw) * 0.24, 0.0, q2.position.z + Math.cos(q2.yaw) * 0.24); }
      else ring.position.set(chest.x, Math.max(chest.y - 0.12, -0.05), chest.z);
      ring.rotation.set(0, adam.person.yaw, 0);
      ring.visible = adam.person.object.visible;
      // The clam opens again slowly.
      if (shut > 0) shut = Math.max(0, shut - dt * 0.12);
      const k = Math.min(shut * 3, 1);
      lips[0].rotation.x = -0.9 * (1 - k);
      lips[1].rotation.x = 0.9 * (1 - k) + Math.PI;
      lips[1].rotation.y = Math.PI;
      mantle.visible = k < 0.6;
      // Nour keeps her eyes on him.
      if (!nour.person.gesturing) nour.person.lookTarget = chest;
    },
    reset: () => {
      gaze.clear();
      going = null;
      shut = 0;
      paddle.release();
      still(adam);
      adam.person.lookTarget = null;
      nour.person.lookTarget = null;
      homes.later(adam);
      homes.later(nour);
    },
    dispose: () => release(c),
  };
};
