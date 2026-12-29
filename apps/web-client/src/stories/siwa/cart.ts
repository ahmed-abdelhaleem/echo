import { Vector3 } from 'three';
import type { Seat } from '../../character/person';
import { Cart, Donkey, DONKEY, type DonkeyModel } from '../../open/animals';
import { onRoad } from '../../places/siwa/plan';
import type { Actor } from '../../places/place';
import type { Loan, MomentBuilder, MomentStage } from '../../play/moment';
import { back, goneWhenUnseen, hideFar, unseen, walk } from '../shared/kit';
import { before, donkeyModel, flat, giveWay, groundOf, holdNow, Homes, makeRoom, Palm, person, prop, recall, release, round, shared, silence, stillNow, whenFree, type Muzzle } from './kit';
import { note, NOTE_ACROSS, NOTE_KEPT, NOTE_KEPT_SEATED, NOTE_OUT, NOTE_TAKE } from './props';
import { CART } from './spots';

type P = { x: number; z: number };

/** Metres from the donkey's hitch point back to the cart's axle (Cart.LENGTH), and on to the bench. */
const AXLE = 1.62 + 0.28;

/**
 * Hamza's donkey and cart, moved along a path by the story. With the model loaded it is the
 * shared Donkey and Cart; in a test without a page only the path and the seats remain.
 */
class Team {
  s = 0;
  speed = 0;
  readonly length: number;
  readonly donkey: Donkey | null;
  readonly cart: Cart | null;
  private readonly here = { x: 0, z: 0, yaw: 0 };
  constructor(model: DonkeyModel | null, private readonly path: readonly P[], private readonly ground: (x: number, z: number) => number) {
    let l = 0;
    for (let i = 1; i < path.length; i++) l += flat(path[i], path[i - 1]);
    this.length = l;
    this.donkey = model ? new Donkey(model, { seed: 11 }) : null;
    this.cart = model ? new Cart() : null;
    if (this.donkey && this.cart) {
      this.donkey.ground = ground;
      this.cart.ground = ground;
      this.put();
      this.donkey.place(this.here.x, this.here.z, this.here.yaw);
      this.cart.hitchTo(this.donkey);
    }
  }
  /** Where the donkey is along the path, and which way it faces. */
  at(s: number): { x: number; z: number; yaw: number } {
    let left = Math.max(0, Math.min(this.length, s));
    for (let i = 1; i < this.path.length; i++) {
      const a = this.path[i - 1];
      const b = this.path[i];
      const l = flat(a, b);
      if (left <= l || i === this.path.length - 1) {
        const t = Math.min(1, left / l);
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
      }
      left -= l;
    }
    return { x: this.path[0].x, z: this.path[0].z, yaw: 0 };
  }
  /** Metres along the path nearest to a point. */
  along(p: P): number {
    let best = 0;
    let bestD = Infinity;
    let run = 0;
    for (let i = 1; i < this.path.length; i++) {
      const a = this.path[i - 1];
      const b = this.path[i];
      const l = flat(a, b);
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (l * l)));
      const d = Math.hypot(a.x + (b.x - a.x) * t - p.x, a.z + (b.z - a.z) * t - p.z);
      if (d < bestD) { bestD = d; best = run + t * l; }
      run += l;
    }
    return best;
  }
  private put(): void {
    Object.assign(this.here, this.at(this.s));
    if (!this.donkey) return;
    this.donkey.position.x = this.here.x;
    this.donkey.position.z = this.here.z;
    this.donkey.yaw = this.here.yaw;
  }
  update(dt: number): void {
    this.s = Math.max(0, Math.min(this.length, this.s + this.speed * dt));
    if (this.s >= this.length) this.speed = 0;
    this.put();
    this.donkey?.update(dt);
    this.cart?.update(dt);
  }
  /** Back to the start of the path, standing. */
  reset(): void {
    this.s = 0;
    this.speed = 0;
    this.put();
    if (this.donkey) this.donkey.place(this.here.x, this.here.z, this.here.yaw);
    this.cart?.update(0);
  }
  /** Where the bench is, and its two places, written into `out` (kept, so a body seated on it follows it). */
  seat(which: 'driver' | 'passenger', out: Seat): Seat {
    if (this.cart) {
      const s = this.cart.seat(which);
      // The shared bench puts the two hips 0.48 m apart: two grown bodies there sit elbow in
      // elbow. Each is moved 9 cm out toward its own end of the bench (the cart's left is the driver's).
      const out9 = which === 'driver' ? 0.09 : -0.09;
      const lx = Math.cos(s.yaw) * out9;
      const lz = -Math.sin(s.yaw) * out9;
      out.hip.set(s.hip.x + lx, s.hip.y, s.hip.z + lz);
      out.yaw = s.yaw;
      if (out.feet && s.feet) { out.feet.L.set(s.feet.L.x + lx, s.feet.L.y, s.feet.L.z + lz); out.feet.R.set(s.feet.R.x + lx, s.feet.R.y, s.feet.R.z + lz); }
      return out;
    }
    const h = this.here;
    const fx = Math.sin(h.yaw);
    const fz = Math.cos(h.yaw);
    // The cart's left is the driver's: left of a heading (sin, cos) is (cos, -sin).
    const side = which === 'driver' ? 0.33 : -0.33;
    const x = h.x - fx * AXLE + fx * 0.5 + fz * side;
    const z = h.z - fz * AXLE + fz * 0.5 - fx * side;
    out.hip.set(x, this.ground(x, z) + 1.01, z);
    out.yaw = h.yaw;
    if (out.feet) {
      out.feet.L.set(x + fx * 0.36 + fz * 0.11, out.hip.y - 0.67, z + fz * 0.36 - fx * 0.11);
      out.feet.R.set(x + fx * 0.36 - fz * 0.11, out.hip.y - 0.67, z + fz * 0.36 + fx * 0.11);
    }
    return out;
  }
  /** Where the donkey's head is, for a date. */
  head(out: Vector3): Vector3 {
    const h = this.here;
    return out.set(h.x + Math.sin(h.yaw) * 0.95, this.ground(h.x, h.z) + 1.1, h.z + Math.cos(h.yaw) * 0.95);
  }
  get position(): { x: number; z: number; yaw: number } { return this.here; }
  dispose(): void { this.cart?.dispose(); this.donkey?.dispose(); }
}

const seated = (): Seat => ({ hip: new Vector3(), yaw: 0, feet: { L: new Vector3(), R: new Vector3() }, clip: 'm_sit_chair_idle_relaxed_01', fade: 0.6 });

/**
 * `siwa-cart`, Hamza's last fare. Night, at its start, on the Market Road kerb. Hamza, eleven,
 * with his donkey cart, in a thin galabeya. He is blowing into his hands when Omar comes along.
 */
export const cart: MomentBuilder = async (c) => {
  const sh = shared(c);
  const ground = groundOf(c);
  const scene = c.place.scene;
  const me = c.place.actors[0];
  const hamza = await person(c, sh, 'hamza', CART.hamza);
  giveWay([hamza], me);
  makeRoom(c, [hamza]);
  // His way: west along the kerb to his corner, stopping short of Matruh Road (x -63..-57) with
  // the cart still on the kerb, then round into it and north up its near side, home.
  const stop = { x: CART.corner.x + 0.6, z: CART.corner.z };
  const path: P[] = [CART.donkey, stop, { x: CART.corner.x - 2.4, z: CART.corner.z - 1.6 }, { x: CART.corner.x - 2.6, z: CART.home.z - 10 }];
  const team = new Team(await donkeyModel(sh), path, ground);
  const corner = team.along(stop);
  if (team.donkey && team.cart) { team.donkey.object.userData.stays = true; team.cart.object.userData.stays = true; scene.add(team.donkey.object, team.cart.object); }
  // The cart is solid as it goes.
  const blocker = c.place.world.box('hamza cart', CART.donkey.x + 1.9, CART.donkey.z, 1.6, 2.6, { moving: true, y1: 1.4 });
  const money = prop(scene, note(sh.props), 0, -50, 0);
  money.object.visible = false;

  const muzzle: Muzzle = {
    at: (out) => (team.speed === 0 && (!team.donkey || team.donkey.object.visible) ? team.head(out) : null),
    eat: () => {},
    look: (p) => { if (team.donkey) team.donkey.lookTarget = p; },
  };
  sh.muzzles.push(muzzle);

  const homes = new Homes(c.stage.camera);
  homes.add(hamza, CART.hamza, () => hamza.home());
  const warm = new Palm(hamza.person, 'R');
  const warmL = new Palm(hamza.person, 'L');
  const hSeat = seated();
  const mSeat = seated();
  let riding = false;
  let driving = false;
  /** The cart follows Omar on foot to the corner. */
  let beside = false;
  let gone = false;
  let clock = 0;
  let last: MomentStage | null = null;

  /** Cold: he blows into cupped hands, rubs them, tucks them under his arms. */
  const cold = (): void => {
    if (driving || hamza.walker.busy || homes.waiting(hamza)) return;
    const k = Math.floor(clock / 4) % 3;
    if (k < 2) {
      if (!warm.on || warm.arrived) {
        warm.go({ at: [0.03, 1.27, 0.2], fingers: [-0.5, 0.6, 0.3], palm: [-1, 0, 0.2], pose: 'plate' }, 0.6);
        warmL.go({ at: [-0.03, 1.27, 0.2], fingers: [0.5, 0.6, 0.3], palm: [1, 0, 0.2], pose: 'plate' }, 0.6);
      }
      warm.wobble[1] = k === 1 ? Math.sin(clock * 9) * 0.03 : 0;
      warmL.wobble[1] = k === 1 ? -Math.sin(clock * 9) * 0.03 : 0;
    } else if (warm.on) { warm.free(); warmL.free(); warm.wobble.fill(0); warmL.wobble.fill(0); }
  };

  /** Where he steps up onto the driver's side. */
  const step = (): { x: number; z: number; yaw: number } => {
    team.seat('driver', hSeat);
    const fx = Math.sin(team.position.yaw);
    const fz = Math.cos(team.position.yaw);
    return { x: hSeat.hip.x + fz * 0.6, z: hSeat.hip.z - fx * 0.6, yaw: team.position.yaw };
  };
  /** He climbs onto the driver's side and takes the reins. */
  const drive = async (): Promise<void> => {
    warm.free();
    warmL.free();
    await walk(hamza, step(), 1.2, () => false);
    driving = true;
    hamza.person.seat = hSeat;
    // The reins in both fists over his lap: seated, the body's origin is about half a metre under the hips.
    warm.go(round(0.12, 0.72, 0.36), 0.8);
    warmL.go(round(-0.12, 0.72, 0.36), 0.8);
  };
  /** Off the bench by its side, onto the kerb. */
  const off = (who: Actor, s: Seat): void => {
    const fx = Math.sin(s.yaw);
    const fz = Math.cos(s.yaw);
    // Each off his own end of the bench, a full step out so nobody stands inside the cart; and Omar never
    // into the road when the other side is the kerb.
    let side = who === hamza ? 1 : -1;
    const out = 1.2;
    const spot = (k: number): { x: number; z: number } => ({ x: s.hip.x + fz * out * k, z: s.hip.z - fx * out * k });
    if (who !== hamza && onRoad(spot(side).x, spot(side).z) && !onRoad(spot(-side).x, spot(-side).z) && c.place.world.isFree(spot(-side).x, spot(-side).z, 0.24)) side = -side;
    who.person.place(spot(side).x, spot(side).z, s.yaw + side * Math.PI / 2);
    who.person.seat = null;
  };

  /** Omar holds out the note and Hamza takes it and puts it away. */
  const hand = async (s: MomentStage, loan: Loan): Promise<boolean> => {
    if (!driving) {
      // Face him from the side away from the cart, so his way up onto the bench afterwards is not through Omar.
      const up = step();
      const dx = hamza.person.position.x - up.x;
      const dz = hamza.person.position.z - up.z;
      const d = Math.hypot(dx, dz);
      const far = { x: hamza.person.position.x + (dx / d) * 0.9, z: hamza.person.position.z + (dz / d) * 0.9, yaw: Math.atan2(-dx, -dz) };
      const stand = d > 0.2 && hamza.walker.world.isFree(far.x, far.z, 0.24) ? far : before(hamza, 0.9);
      if (!(await loan.walkTo(stand, hamza.person.position)) || loan.left()) return false;
    }
    // Side by side on the bench it goes across to the hand next to him, which lets go of the rein for it.
    if (driving) warm.free();
    await holdNow(me, money, driving ? NOTE_ACROSS : NOTE_OUT);
    s.sound('coin', money.position(new Vector3()));
    await hamza.hands.receive(me.hands, 'R', NOTE_TAKE, driving ? NOTE_KEPT_SEATED : NOTE_KEPT);
    return hamza.hands.item === money;
  };
  const pay = async (s: MomentStage, on: Loan | null = null): Promise<boolean> => {
    const got = on ? await hand(s, on) : await s.borrow((loan) => hand(s, loan));
    // Into his pocket.
    if (hamza.hands.item === money) { hamza.hands.detach(); money.object.visible = false; }
    if (me.hands.item === money) { me.hands.detach(); money.object.visible = false; }
    if (driving) warm.go(round(0.12, 0.72, 0.36), 0.8);
    return got === true;
  };

  /** After the fare he drives on home, up his own street, out of sight. */
  const home = async (): Promise<void> => {
    if (!driving) await drive();
    team.speed = DONKEY.walk;
    gone = true;
  };

  const story = async (s: MomentStage): Promise<string | null> => {
    const near = (r: number) => (): boolean => s.distance(hamza.person.position) < r;
    if (!(await whenFree(s, near(16)))) return null;
    await s.time.until(near(8), 40);
    if (!near(8)()) return null;
    hamza.person.lookTarget = me.person.headPosition(new Vector3());
    hamza.person.wave('R');
    await s.say(hamza, 'Hamza', 'Omar! Thirty pounds to your door. I\'m cold anyway.');
    const quiet = silence(s, () => hamza.person.position, 22, 9);
    const said = await s.offer([
      { id: 'ride', label: '"Go on then. To your street, not mine."' },
      { id: 'pay', label: '"Take this and go home. No ride."' },
      { id: 'walk', label: '"I\'ll walk with you as far as the corner."' },
    ], () => quiet());

    if (said === 'ride') {
      await drive();
      let whole = false;
      const rode = await s.borrow(async (loan) => {
        team.seat('passenger', mSeat);
        const fx = Math.sin(mSeat.yaw);
        const fz = Math.cos(mSeat.yaw);
        if (!(await loan.walkTo({ x: mSeat.hip.x - fz * 0.7, z: mSeat.hip.z + fx * 0.7, yaw: mSeat.yaw }, mSeat.hip)) || loan.left()) return false;
        riding = true;
        me.person.seat = mSeat;
        hamza.person.lookTarget = null;
        await s.time.wait(0.8);
        // At the donkey's walk to his corner, the stars over the road. E, or walking on, gets off.
        team.speed = DONKEY.walk;
        const seconds = (corner - team.s) / DONKEY.walk;
        const key = await loan.keys([{ key: 'E', label: 'Get off' }], seconds + 0.3);
        whole = !key && team.s >= corner - 0.3;
        team.speed = 0;
        // Paid from the bench, before he climbs down: from the road it is out of both their reach.
        await pay(s, loan);
        off(me, mSeat);
        riding = false;
        return true;
      });
      if (!rode) { riding = false; if (me.person.seat === mSeat) off(me, mSeat); await home(); return 'quiet'; }
      await s.time.wait(0.7);
      hamza.person.lookTarget = me.person.headPosition(new Vector3());
      hamza.person.nod();
      await s.time.wait(1.2);
      hamza.person.lookTarget = null;
      await home();
      return whole ? 'rode' : 'part';
    }

    if (said === 'pay') {
      await pay(s);
      hamza.person.lookTarget = me.person.headPosition(new Vector3());
      hamza.person.nod();
      await s.time.wait(1);
      hamza.person.lookTarget = null;
      await home();
      return 'paid';
    }

    if (said === 'walk') {
      await drive();
      beside = true;
      // At the corner together: the cart near enough to it (it keeps a little ahead of him), and he by it.
      const there = (): boolean => (team.s >= corner - 0.4 || (team.s >= corner - 3 && flat(me.person.position, CART.corner) < 4)) && flat(me.person.position, team.position) < 7;
      // Omar stays where he is: after a while Hamza lifts a hand and drives on home alone.
      const best = { s: team.s, at: clock };
      await s.time.until(() => {
        if (team.s > best.s + 0.5) { best.s = team.s; best.at = clock; }
        return there() || clock - best.at > 35;
      }, 600);
      beside = false;
      team.speed = 0;
      if (!there()) {
        hamza.person.wave('R');
        await home();
        return 'quiet';
      }
      hamza.person.lookTarget = me.person.headPosition(new Vector3());
      hamza.person.wave('R');
      await s.time.wait(1.5);
      hamza.person.lookTarget = null;
      await home();
      return 'walked';
    }

    // Nothing said: he shrugs, and goes back to warming his hands.
    hamza.person.shrug();
    hamza.person.lookTarget = null;
    return 'quiet';
  };

  return {
    id: 'siwa-cart', title: 'Hamza\'s last fare', notice: 'A boy with a donkey cart on the Market Road kerb.',
    beats: ['siwa-night'], at: () => new Vector3(team.position.x, 0, team.position.z), radius: 12, actors: [hamza],
    get leave() { return riding ? Infinity : 30; },
    endings: {
      rode: { title: 'You rode Hamza\'s cart to his own street', text: 'You rode Hamza\'s cart to his own street.' },
      part: { title: 'You rode part of the way on Hamza\'s cart', text: 'You rode part of the way on Hamza\'s cart.' },
      paid: { title: 'You paid Hamza without riding', text: 'You paid Hamza without riding.' },
      walked: { title: 'You walked Hamza to his corner', text: 'You walked Hamza to his corner.' },
      quiet: { title: 'You passed a boy and his cart', text: 'You passed a boy and his cart on Market Road.' },
    },
    run: async (s) => {
      last = s;
      await homes.ready(s);
      try { return await story(s); } finally {
        hamza.person.lookTarget = null;
        if (riding || me.person.seat === mSeat) { team.speed = 0; off(me, mSeat); riding = false; }
        beside = false;
      }
    },
    update: (dt) => {
      clock += dt;
      warm.after();
      homes.update();
      cold();
      if (beside) {
        // At Omar's own speed, Omar beside the bench and the donkey's head ahead: it trots when he hurries.
        const want = team.along(me.person.position) + 2.4;
        team.speed = Math.max(0, Math.min(3.4, (want - team.s) * 1.6 + me.person.speed * 0.6));
        if (team.s >= corner) team.speed = 0;
      }
      team.update(dt);
      if (driving) team.seat('driver', hSeat);
      if (riding) team.seat('passenger', mSeat);
      blocker.x = team.cart ? team.cart.object.position.x : team.position.x;
      blocker.z = team.cart ? team.cart.object.position.z : team.position.z;
      blocker.yaw = team.position.yaw;
      warm.update(dt);
      warmL.update(dt);
      // Gone up his street: out of the picture once nobody sees.
      if (gone && team.s >= team.length - 0.5) {
        if (goneWhenUnseen(c.stage.camera, hamza) && team.donkey && team.cart) { team.donkey.object.visible = false; team.cart.object.visible = false; }
      }
      if (team.donkey && team.cart && !gone) {
        const far = unseen(c.stage.camera, team.donkey.position, 70) && c.stage.camera.position.distanceTo(team.donkey.position) > 70;
        team.donkey.object.visible = !far;
        team.cart.object.visible = !far;
      }
      hideFar(c.stage.camera.position, [hamza]);
    },
    reset: () => {
      if (last && me.hands.item === money) last.carry(null);
      if (me.person.seat === mSeat) off(me, mSeat);
      riding = false;
      beside = false;
      warm.clear();
      warmL.clear();
      recall(money, [hamza.hands, me.hands]);
      money.object.visible = false;
      // The cart goes back to the kerb only when nobody sees it go.
      const seen = team.donkey ? !unseen(c.stage.camera, team.donkey.position) : false;
      if (!seen) {
        if (hamza.person.seat === hSeat) hamza.person.seat = null;
        driving = false;
        gone = false;
        team.reset();
        if (team.donkey && team.cart) { team.donkey.object.visible = true; team.cart.object.visible = true; }
        back(hamza);
        hamza.home();
        stillNow(hamza);
      } else {
        team.speed = 0;
      }
      hamza.hands.reset();
      if (!driving) homes.later(hamza);
    },
    dispose: () => {
      const i = sh.muzzles.indexOf(muzzle);
      if (i >= 0) sh.muzzles.splice(i, 1);
      team.dispose();
      release(c);
    },
  };
};
