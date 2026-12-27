import { Matrix4, Vector3 } from 'three';
import { GroundSit } from '../../motion/ground-sit';
import type { Actor } from '../../places/place';
import type { MomentBuilder, MomentStage } from '../../play/moment';
import { hideFar } from '../shared/kit';
import { Errand, flat, giveWay, groundOf, Homes, makeRoom, Palm, person, release, round, shared, silence, stillNow, whenFree, yawTo } from './kit';
import { saltStack, saw } from './props';
import { SALT } from './spots';

type Step = { x: number; z: number };

/**
 * Someone lying on the brine of a salt pool, who can get out over the edge, walk round to
 * another pool and slide in again. The body is the ground-sitting motion lying back, with the
 * "ground" the water's surface, bobbing; getting out, the surface she lies on rises to the rim
 * as she pulls herself up, then she stands up the usual way.
 */
class Floater {
  /** The height she lies at: the water, or the rim while she climbs. */
  private h: number;
  private clock = 0;
  readonly body: GroundSit;
  private state: 'float' | 'glide' | 'climb' | 'stand' | 'walk' | 'lie' | 'slide' = 'float';
  private glideTo: { x: number; z: number; then: Floater['state']; pace: number } | null = null;
  private ramp = { from: 0, to: 0, t: 0, len: 1 };
  private route: Step[] = [];
  private into: { rim: Step; water: Step; at: Step } | null = null;
  private yaw = 0;

  constructor(readonly a: Actor, private readonly water: number, private readonly rim: (x: number, z: number) => number) {
    this.h = water;
    this.body = new GroundSit(a.person, () => this.h + Math.sin(this.clock * 1.1) * 0.012);
  }

  get floating(): boolean { return this.state === 'float'; }
  get busy(): boolean { return this.state !== 'float'; }

  /** Lying on the water at a point, at once (for building and resets). */
  lieAt(x: number, z: number, yaw: number): void {
    this.state = 'float';
    this.glideTo = null;
    this.route = [];
    this.into = null;
    this.h = this.water;
    this.layDown(x, z, yaw);
  }

  private layDown(x: number, z: number, yaw: number): void {
    this.yaw = yaw;
    this.body.release();
    this.a.person.place(x, z, yaw);
    this.body.sit('lie-back', yaw);
    this.body.update(10);
  }

  /**
   * Out over the near edge at `out` (her head toward it), round by `route` on foot, and into
   * the water again from `rim` (a spot on the edge, facing the water), to lie at `at`.
   */
  move(out: { water: Step; rim: Step }, route: Step[], into: { rim: Step; water: Step; at: Step }): void {
    if (this.state !== 'float') return;
    this.route = [...route];
    this.into = into;
    const p = this.a.person.position;
    // Feet first away from the edge: she lies facing away from where she gets out.
    this.yaw = yawTo(out.water, p);
    this.state = 'glide';
    this.glideTo = { x: out.water.x, z: out.water.z, then: 'climb', pace: 0.45 };
    this.ramp = { from: this.water, to: this.rim(out.rim.x, out.rim.z), t: 0, len: 1.4 };
    this.outRim = out.rim;
  }
  private outRim: Step = { x: 0, z: 0 };

  update(dt: number): void {
    this.clock += dt;
    const p = this.a.person.position;
    if (this.state === 'glide' && this.glideTo) {
      const g = this.glideTo;
      const d = flat(p, g);
      const step = Math.min(d, g.pace * dt);
      if (d > 0.02) this.layDown(p.x + ((g.x - p.x) / d) * step, p.z + ((g.z - p.z) / d) * step, this.yaw);
      if (d <= 0.05) { this.glideTo = null; this.state = g.then; this.ramp.t = 0; }
    } else if (this.state === 'climb') {
      // Pulls herself up onto the edge, still lying back: the surface under her rises to the rim.
      const r = this.ramp;
      r.t = Math.min(r.t + dt / r.len, 1);
      this.h = r.from + (r.to - r.from) * r.t;
      const k = Math.min(dt / r.len, 1);
      this.layDown(p.x + (this.outRim.x - p.x) * k * 2, p.z + (this.outRim.z - p.z) * k * 2, this.yaw);
      if (r.t >= 1) { this.state = 'stand'; this.body.stand(); }
    } else if (this.state === 'stand') {
      if (this.body.state === 'off') { this.h = this.water; this.state = 'walk'; }
    } else if (this.state === 'walk') {
      const next = this.route[0] ?? this.into?.rim;
      if (!next) { this.state = 'float'; return; }
      if (flat(p, next) < 0.35 && !this.a.walker.busy) {
        if (this.route.length) this.route.shift();
        else if (this.into) {
          // At the edge facing the water: lies back on the rim, then slides in feet first.
          this.h = this.rim(next.x, next.z);
          this.a.person.place(next.x, next.z, yawTo(next, this.into.water));
          this.yaw = this.a.person.yaw;
          this.body.sit('lie-back', this.yaw);
          this.state = 'lie';
        }
        return;
      }
      if (!this.a.walker.busy) void this.a.walker.goTo(next.x, next.z, null, 1.15);
    } else if (this.state === 'lie') {
      if (this.body.state === 'sat' && this.into) {
        this.state = 'slide';
        this.ramp = { from: this.h, to: this.water, t: 0, len: 1.6 };
      }
    } else if (this.state === 'slide' && this.into) {
      const r = this.ramp;
      r.t = Math.min(r.t + dt / r.len, 1);
      this.h = r.from + (r.to - r.from) * r.t;
      const w = this.into.water;
      const k = Math.min(dt / Math.max(r.len * (1 - r.t) + dt, dt), 1);
      this.layDown(p.x + (w.x - p.x) * k, p.z + (w.z - p.z) * k, this.yaw);
      if (r.t >= 1) {
        this.state = 'glide';
        this.glideTo = { x: this.into.at.x, z: this.into.at.z, then: 'float', pace: 0.35 };
        this.into = null;
      }
    }
    if (this.state !== 'walk') this.body.update(dt);
  }

  /** Give the body back, standing. */
  release(): void { this.body.release(); this.state = 'float'; this.glideTo = null; this.route = []; this.into = null; }
}

/**
 * `siwa-sign`, The sign at the pool. Afternoon, the salt works. The board by the third pool says,
 * in Arabic only, no swimming, work area. A visitor floats in the third pool anyway, where the
 * crew is cutting; her friend on the edge asks Omar what it says.
 */
export const sign: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const scene = c.place.scene;
  const me = c.place.actors[0];
  const floater = await person(c, sh, 'floater', SALT.floater);
  const friend = await person(c, sh, 'friend', SALT.friend);
  const saleh = await person(c, sh, 'saleh', SALT.saleh);
  const people = [floater, friend, saleh];
  giveWay([friend, saleh], me);
  makeRoom(c, [friend, saleh]);
  const water = SALT.level - 0.1;
  const float = new Floater(floater, water, (x, z) => ground(x, z));
  float.lieAt(SALT.floater.x, SALT.floater.z, SALT.floater.yaw);

  // The board itself is the place's (its props put up the no-swimming sign at the third pool).
  // Saleh's saw and the blocks the crew has cut today, on the edge behind him.
  const blade = saw(sh.props);
  const blocks = saltStack(sh.props, 8);
  blocks.position.set(SALT.saleh.x + 2.2, ground(SALT.saleh.x + 2.2, SALT.saleh.z + 1.3), SALT.saleh.z + 1.3);
  for (const o of [blade, blocks]) { o.userData.stays = true; scene.add(o); }

  const homes = new Homes(c.stage.camera);
  homes.add(friend, SALT.friend, () => friend.home());
  homes.add(saleh, SALT.saleh, () => saleh.home());
  const pull = new Palm(saleh.person, 'R');
  const guide = new Palm(saleh.person, 'L');
  const friendGoes = new Errand(friend);
  const salehGoes = new Errand(saleh);
  let clock = 0;
  /** Seconds until she moves to the open pool after "a minute", or -1. */
  let minute = -1;
  const palmAt = new Matrix4();
  const hand = new Vector3();
  const grip = new Vector3();
  blade.rotation.order = 'YXZ';
  /** She is back in the third pool as the afternoon begins, but nobody sees her put there. */
  let refloat = false;

  /** Saleh cuts along the edge: both hands on the long handle, the stroke up and down. */
  const cut = (): void => {
    const busy = saleh.walker.busy || homes.waiting(saleh);
    if (!busy) {
      if (!pull.on) { pull.go(round(0.04, 1.02, 0.4), 0.6); guide.go(round(-0.02, 0.8, 0.47), 0.6); }
      // A stroke a second and a half: down hard into the crust, drawn back up.
      const k = Math.sin(clock * 4.2);
      pull.wobble[1] = k * 0.13;
      guide.wobble[1] = k * 0.13;
      pull.wobble[2] = -k * 0.04;
      guide.wobble[2] = -k * 0.04;
    } else if (pull.on) { pull.free(); guide.free(); }
    // The saw goes where his hand is: at work its blade bites into the crust ahead of him, the
    // handle leaning back to his hands; walking, it is carried upright.
    saleh.person.right.palmWorld(palmAt);
    hand.setFromMatrixPosition(palmAt);
    blade.rotation.set(busy ? 0.1 : -0.32, saleh.person.yaw, 0);
    grip.set(0, 1.16, 0).applyEuler(blade.rotation);
    blade.position.set(hand.x - grip.x, hand.y - grip.y, hand.z - grip.z);
  };

  /** Both of them go round to the second pool: she gets out and in again, her friend walks the edge. */
  const goToSecond = (): void => {
    const x = floater.person.position.x;
    const z1 = SALT.third.z1;
    float.move(
      { water: { x, z: z1 - 0.7 }, rim: { x, z: z1 + 0.45 } },
      [{ x: SALT.third.x1 + 1.2, z: z1 + 0.6 }, { x: SALT.third.x1 + 1.2, z: SALT.second.z1 + 1 }],
      { rim: { x: SALT.floater2.x, z: SALT.second.z1 + 0.45 }, water: { x: SALT.floater2.x, z: SALT.second.z1 - 0.8 }, at: SALT.floater2 },
    );
    friendGoes.go({ x: SALT.third.x1 + 1.6, z: SALT.friend.z }, 1.1, () => friendGoes.go({ x: SALT.third.x1 + 1.6, z: SALT.second.z1 + 1.2 }, 1.1, () => friendGoes.go(SALT.friend2, 1.1)));
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    const near = (r: number) => (): boolean => s.distance(friend.person.position) < r;
    if (!(await whenFree(s, near(16)))) return null;
    // Already going on: she calls to her friend in the water, who waves a hand from it.
    friend.person.lookTarget = floater.person.headPosition(new Vector3());
    await s.time.until(near(7), 40);
    if (!near(7)()) return null;
    friend.person.lookTarget = me.person.headPosition(new Vector3());
    friend.person.point(new Vector3(SALT.board.x, 1.6, SALT.board.z));
    await s.say(friend, 'Visitor', 'Does that say closed?');
    const quiet = silence(s, () => friend.person.position, 24, 9);
    const said = await s.offer([
      { id: 'read', label: '"It says no swimming in this one, it\'s where they work. The second pool is yours."' },
      { id: 'saleh', label: '"Ask Amm Saleh. It\'s his cut."' },
      { id: 'minute', label: '"Float here for a minute, then we move. I\'ll tell Amm Saleh."' },
    ], () => quiet());
    if (said === 'read') {
      friend.person.nod();
      friend.person.lookTarget = floater.person.headPosition(new Vector3());
      await s.time.wait(1);
      goToSecond();
      return 'read';
    }
    if (said === 'saleh') {
      friend.person.lookTarget = saleh.person.headPosition(new Vector3());
      saleh.person.lookTarget = friend.person.headPosition(new Vector3());
      await s.time.wait(0.8);
      await s.say(saleh, 'Amm Saleh', 'The second, the second. Here she\'s in front of my saw.');
      saleh.person.lookTarget = null;
      goToSecond();
      return 'saleh';
    }
    if (said === 'minute') {
      // He lifts a hand to Omar and takes his saw to the far end of the cut.
      saleh.person.lookTarget = me.person.headPosition(new Vector3());
      saleh.person.wave('L');
      await s.time.wait(1.6);
      saleh.person.lookTarget = null;
      salehGoes.go(SALT.salehFar, 0.9);
      minute = 60;
      friend.person.lookTarget = floater.person.headPosition(new Vector3());
      return 'minute';
    }
    // Nothing said: she shrugs, and goes back to watching her friend float.
    friend.person.shrug();
    friend.person.lookTarget = floater.person.headPosition(new Vector3());
    return 'quiet';
  };

  return {
    id: 'siwa-sign', title: 'The sign at the pool', notice: 'A visitor floating in the pool where the crew is cutting salt.',
    beats: ['siwa-afternoon'], at: new Vector3(SALT.friend.x, 0, SALT.friend.z), radius: 13, actors: people,
    endings: {
      read: { title: 'You read the sign for the visitors', text: 'You read the sign for the visitors and showed them the open pool.' },
      saleh: { title: 'You sent the visitors to the foreman', text: 'You sent the visitors to the man whose work it was.' },
      minute: { title: 'You let her float a minute', text: 'You let her float a minute and told the foreman.' },
      quiet: { title: 'You passed the pools', text: 'You passed the pools while visitors were floating.' },
    },
    run: async (s) => {
      await homes.ready(s);
      try { return await story(s); } finally {
        saleh.person.lookTarget = null;
      }
    },
    update: (dt) => {
      clock += dt;
      homes.update();
      friendGoes.update();
      salehGoes.update();
      if (minute > 0) { minute -= dt; if (minute <= 0) { minute = -1; goToSecond(); } }
      if (refloat && !homes.sees(floater.person.position)) { floater.walker.cancel(); float.lieAt(SALT.floater.x, SALT.floater.z, SALT.floater.yaw); refloat = false; }
      float.update(dt);
      pull.update(dt);
      guide.update(dt);
      cut();
      hideFar(c.stage.camera.position, people);
    },
    reset: () => {
      minute = -1;
      friendGoes.stop();
      salehGoes.stop();
      pull.clear();
      guide.clear();
      for (const a of [friend, saleh]) { a.hands.reset(); stillNow(a); homes.later(a); }
      // She is in the water: back to her spot only when nobody sees.
      floater.hands.reset();
      refloat = true;
      if (!homes.sees(floater.person.position)) { float.lieAt(SALT.floater.x, SALT.floater.z, SALT.floater.yaw); refloat = false; }
    },
    dispose: () => { float.release(); release(c); },
  };
};
