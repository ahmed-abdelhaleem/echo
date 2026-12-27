import { DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Quaternion, RingGeometry, SphereGeometry, Vector3 } from 'three';
import { FINGERS } from '../character/hands';
import { SEA } from '../places/town-land-ground';
import { groundAt } from '../places/town-plan';
import { log } from '../review/events';
import { grip, Item } from '../play/item';
import type { Loan, Moment, MomentStage } from '../play/moment';
import type { StoryContext } from './common';
import { bump, ease, swing, type Swing } from './do-body';
import { keys } from './do-keys';

const SIDES = ['L', 'R'] as const;

const G = 9.81;
/** Where the swing lets go best: the arm sweeping past the hip, flat. */
export const SWEET = 0.6;

/** `spin` 0..1: a stone let go cleanly spins flat and keeps skipping. */
export interface Flight { x: number; y: number; z: number; vx: number; vy: number; vz: number; spin: number; skips: number; sunk: boolean }

/**
 * How a stone leaves the hand. `power` 0..1 comes from how far the arm was drawn back,
 * `at` 0..1 is where in the forward swing it was let go. Early goes steeply down and off
 * to the right; late goes up and to the left, as a side-arm throw does.
 */
export function launch(power: number, at: number, yaw: number): { vx: number; vy: number; vz: number; spin: number } {
  const err = at - SWEET;
  const pow = Math.min(Math.max(power, 0), 1);
  const speed = 7 + 9 * pow * (1 - Math.min(Math.abs(err) * 1.6, 0.65));
  const elev = 0.04 + err * 1.5;
  const turn = yaw + err * 1.1;
  const h = speed * Math.cos(elev);
  const spin = (0.4 + 0.6 * pow) * Math.max(0, 1 - Math.abs(err) / 0.24);
  return { vx: Math.sin(turn) * h, vy: speed * Math.sin(elev), vz: Math.cos(turn) * h, spin };
}

/**
 * One step of a stone in the air or on the water. Touching the water flat and fast it
 * skips, losing more the steeper it comes in; otherwise it sinks. Returns 'skip' or
 * 'sink' when that happened in this step.
 */
export function fly(f: Flight, dt: number, water = SEA): 'skip' | 'sink' | null {
  if (f.sunk) return null;
  f.vy -= G * dt;
  f.x += f.vx * dt;
  f.y += f.vy * dt;
  f.z += f.vz * dt;
  if (f.y > water) return null;
  f.y = water;
  const h = Math.hypot(f.vx, f.vz);
  const angle = Math.atan2(-f.vy, h);
  const up = -f.vy * (0.5 + 0.3 * f.spin - 0.45 * angle);
  if (h < 2 || angle > 0.5 + 0.15 * f.spin || up < 0.3) { f.sunk = true; return 'sink'; }
  const keep = 0.82 + 0.12 * f.spin - 0.5 * angle;
  f.vx *= keep;
  f.vz *= keep;
  f.vy = up;
  f.skips++;
  return 'skip';
}

/** Skips a throw makes, for tests and for knowing what was seen. */
export function skipsOf(power: number, at: number, height: number): number {
  const v = launch(power, at, 0);
  const f: Flight = { x: 0, y: SEA + height, z: 0, ...v, skips: 0, sunk: false };
  for (let i = 0; i < 4000 && !f.sunk; i++) fly(f, 1 / 120);
  return f.skips;
}

const WORDS = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
/** What Noor thinks after a throw, rarely: counting under her breath, correcting herself. */
export function countLine(skips: number, best: number, throws: number): string | null {
  if (skips >= 5 && skips > best) return `${WORDS[skips - 1]}. No. ${WORDS[Math.min(skips, 10)]}.`;
  if (throws === 1 && skips === 0) return 'Plunk.';
  if (skips >= 3 && throws === 1) return `${WORDS[skips]}. Not bad.`;
  return null;
}

/** The pile of flat stones by the slipway, and where to stand to throw over the gap. */
/** Somebody's collection of flat stones left on top of the slipway bollard (its top 0.74 m up). */
const PILE = { x: -92.5, z: 62.3, y: 0.74 };
const THROW = { x: -96, z: 61.8, yaw: 0 };
/** Where the cairn stands on the bollard top: toward the quay, where people come to take one. */
const STACK = { x: PILE.x + 0.01, z: PILE.z - 0.1 };
/** The cairn, bottom up: offset x, height of the centre, offset z, then width and depth scale. */
const CAIRN: [number, number, number, number, number][] = [
  [-0.05, 0.012, 0.015, 1.2, 0.9], [0.045, 0.012, 0.0, 1.25, 0.85], [0.0, 0.012, 0.045, 1.0, 0.9],
  [0.0, 0.038, 0.0, 1.35, 1.05], [0.005, 0.064, 0.0, 1.15, 0.95], [-0.003, 0.088, 0.004, 1.05, 0.9],
  [0.004, 0.112, -0.003, 0.9, 0.85],
];
/** Height of the stone to take above the bollard top, resting on the cairn. */
const CAIRN_TOP = 0.136;
/**
 * Where to stand to take one: at the edge of the quay, as close as it lets anyone come, with
 * the cairn just right of ahead so the right hand comes down to it without crossing the body.
 */
const TAKE = { x: PILE.x + 0.14, z: PILE.z - 0.42, yaw: 0 };
const SPOT = new Vector3(-95.3, 0, 61.4);

/** Rings spreading on the water where a stone touched. Pooled; hidden when done. */
class Rings {
  readonly group = new Group();
  private readonly list: { mesh: Mesh; mat: MeshBasicMaterial; age: number; size: number }[] = [];
  constructor(n: number) {
    const geo = new RingGeometry(0.86, 1, 40, 1);
    geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < n; i++) {
      const mat = new MeshBasicMaterial({ color: 0xe8f0f4, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide });
      const mesh = new Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 2;
      this.group.add(mesh);
      this.list.push({ mesh, mat, age: 9, size: 1 });
    }
  }
  add(x: number, z: number, size: number): void {
    let r = this.list[0];
    for (const l of this.list) if (l.age > r.age) r = l;
    r.age = 0;
    r.size = size;
    r.mesh.position.set(x, SEA + 0.03, z);
    r.mesh.visible = true;
  }
  update(dt: number): void {
    for (const r of this.list) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const k = r.age / 2.2;
      if (k >= 1) { r.mesh.visible = false; continue; }
      r.mesh.scale.setScalar(0.1 + r.size * Math.sqrt(k) * 1.6);
      r.mat.opacity = 0.85 * (1 - k) * (1 - k);
    }
  }
}

const UP = new Vector3(0, 1, 0);
const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();
const q1 = new Quaternion();
const hp = new Vector3();

/** The end of a throw, held at `k` of the pose it reached (1 the full follow-through, 0 standing). */
const end = { hips: 0, drop: 0, lean: 0, L: { up: 0, forward: 0, right: 0, toe: 0 }, R: { up: 0, forward: 0, right: 0, toe: 0 }, arm: 0, set: false };
function settle(body: Swing, k: number): void {
  if (!end.set) {
    end.set = true;
    end.hips = body.hips; end.drop = body.drop; end.lean = body.lean; end.arm = body.balance.weight;
    Object.assign(end.L, body.legs.L);
    Object.assign(end.R, body.legs.R);
  }
  body.hips = end.hips * k; body.drop = end.drop * k; body.lean = end.lean * k; body.balance.weight = end.arm * k;
  for (const side of SIDES) {
    const l = body.legs[side];
    const e = end[side];
    l.up = e.up * k; l.forward = e.forward * k; l.right = e.right * k; l.toe = e.toe * k;
  }
  if (k <= 0) end.set = false;
}

/** Skipping stones from the top of the slipway. Always possible, never counted on screen. */
export function stones(c: StoryContext): Moment {
  const scene = c.place.scene;
  const ground = PILE.y;
  // The pile: grey flattened pebbles in one draw, stacked into a small cairn on the near side of
  // the bollard top by whoever collects them. Stacked, the top one is at a standing reach.
  const rock = new MeshStandardMaterial({ color: 0x8c8a84, roughness: 0.85 });
  const pebble = new SphereGeometry(0.05, 9, 6);
  const pile = new InstancedMesh(pebble, rock, CAIRN.length);
  const o = new Object3D();
  CAIRN.forEach(([dx, y, dz, sx, sz], i) => {
    o.position.set(STACK.x + dx, ground + y, STACK.z + dz);
    o.rotation.set(0.12 * Math.sin(i), i * 2.4, 0.1 * Math.cos(i * 1.7));
    o.scale.set(sx, 0.36, sz);
    o.updateMatrix();
    pile.setMatrixAt(i, o.matrix);
  });
  pile.castShadow = true;
  scene.add(pile);
  // The stone to take: one flat stone on top, always back there for the next throw.
  const flat = new Mesh(pebble, new MeshStandardMaterial({ color: 0x7a7c80, roughness: 0.6 }));
  flat.scale.set(0.75, 0.26, 0.85);
  flat.castShadow = true;
  const stone = new Group();
  stone.name = 'flat-stone';
  stone.add(flat);
  const top = new Matrix4().makeTranslation(STACK.x, ground + CAIRN_TOP, STACK.z);
  stone.applyMatrix4(top);
  scene.add(stone);
  const item = new Item({
    id: 'flat-stone', object: stone, hand: 'R', liftHeight: 0.05,
    shape: { kind: 'box', min: [-0.038, -0.013, -0.042], max: [0.038, 0.013, 0.042] },
    main: grip([0, 0.02, 0], [0, 0, 1], [0, -1, 0], 'plate', [0, 1, 0.2]),
    // Held by the hip but not so low that the knees have to give for it.
    inspect: { right: 0.2, up: -0.3, forward: 0.25, pitch: 0 },
    carry: { right: 0.2, up: -0.3, forward: 0.25, pitch: 0 },
  });
  const rings = new Rings(12);
  scene.add(rings.group);
  const flight: Flight = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, skips: 0, sunk: true };
  let sinking = 0;
  let best = 0;
  let throws = 0;
  let stage: MomentStage | null = null;
  const back = (): void => {
    stone.visible = true;
    item.setWorld(top);
    item.captureRest();
  };

  /** Draw back, swing, let go. The arm is driven directly; the body turns with it. */
  async function throwIt(s: MomentStage, loan: Loan, body: Swing): Promise<boolean> {
    const p = s.player.person;
    const arm = p.arms.R;
    const base = THROW.yaw;
    end.set = false;
    keys.flush();
    const k = await loan.keys([{ key: 'E', label: 'Hold to draw back, let go to throw' }], 30);
    if (k !== 'E') return false;
    s.player.hands.detach();
    // The stone is held low on purpose: the knees give only a little for it.
    body.keep = 0.25;
    const from = arm.palm.clone();
    let wound = 0;
    let t = 0;
    // Where the hand is on the arc, radians from straight out to the right; positive is forward.
    const hand = (phi: number, yaw: number, out: Matrix4): Matrix4 => {
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      // Side-arm: the hand swings round at hip height, a little out from the shoulder.
      const r = 0.2 + Math.cos(phi) * 0.46;
      const f = Math.sin(phi) * 0.46;
      hp.set(p.position.x - cos * r + sin * f, p.position.y + 1.0 + Math.sin(phi) * 0.04, p.position.z + sin * r + cos * f);
      // Fingers point out along the arm, the palm faces the way the hand travels, tipped down.
      v2.set(-cos * Math.cos(phi) + sin * Math.sin(phi), 0, sin * Math.cos(phi) + cos * Math.sin(phi));
      v3.set(cos * Math.sin(phi) + sin * Math.cos(phi), -0.35, -sin * Math.sin(phi) + cos * Math.cos(phi));
      const y = v2.normalize();
      const z = v3.addScaledVector(y, -v3.dot(y)).normalize();
      return out.makeBasis(v1.crossVectors(y, z), y, z).setPosition(hp);
    };
    const stoneFrom = (palm: Matrix4): void => {
      // The stone rests between thumb and fingers, flat.
      v1.setFromMatrixPosition(palm);
      v2.setFromMatrixColumn(palm, 1);
      v3.setFromMatrixColumn(palm, 2);
      stone.position.copy(v1).addScaledVector(v2, 0.075).addScaledVector(v3, 0.03);
      stone.quaternion.setFromAxisAngle(UP, p.yaw);
    };
    const WIND = -1.75;
    const goal = new Matrix4();
    // Draw back while the key is held: the body coils to the right, the arm goes behind.
    while (keys.held('KeyE') || t < 0.25) {
      await s.time.run(1 / 60, (_k, dt) => { t += dt; });
      wound = Math.min(t / 0.6, 1);
      const e = wound * wound * (3 - 2 * wound);
      p.yaw = base - 0.75 * e;
      // Coiled: knees give, the hips stay squarer than the shoulders, the front heel comes up.
      body.hips = 0.35 * e;
      body.drop = 0.02 * e;
      body.lean = 0.1 * e;
      body.legs.L.up = 0.03 * e;
      body.legs.L.toe = 0.25 * e;
      hand(-0.2 + (WIND + 0.2) * e, p.yaw, goal);
      if (t < 0.3) {
        // From wherever the hand rested, onto the arc.
        const k2 = t / 0.3;
        v1.setFromMatrixPosition(from).lerp(v2.setFromMatrixPosition(goal), k2);
        q1.setFromRotationMatrix(from).slerp(new Quaternion().setFromRotationMatrix(goal), k2);
        arm.palm.compose(v1, q1, v3.set(1, 1, 1));
      } else arm.palm.copy(goal);
      arm.weight = 1;
      arm.fingers = FINGERS.plate;
      arm.fingerWeight = 1;
      stoneFrom(arm.palm);
      if (t > 4) break;
    }
    keys.flush();
    // The swing: fast, accelerating, the body unwinding through it. E again lets go.
    const yaw0 = p.yaw;
    const phi0 = -0.2 + (WIND + 0.2) * (wound * wound * (3 - 2 * wound));
    let at = -1;
    let u = 0;
    const SWING = 0.34;
    while (u < 1) {
      await s.time.run(1 / 60, (_k, dt) => { u = Math.min(u + dt / SWING, 1); });
      const e = u * u * (3 - 2 * u);
      p.yaw = yaw0 + (base + 0.35 - yaw0) * e;
      // The hips fire first, the front foot strides toward the water, the back leg comes through after the stone.
      body.hips = 0.35 - 0.7 * ease(u, 0, 0.5);
      body.drop = 0.02 + 0.03 * bump(u, 0, 1);
      body.lean = 0.1 + 0.1 * ease(u, 0.2, 0.7);
      body.legs.L.forward = 0.26 * ease(u, 0, 0.45);
      body.legs.L.right = -0.06 * ease(u, 0, 0.45);
      body.legs.L.up = 0.03 * (1 - ease(u, 0, 0.3)) + 0.07 * bump(u, 0, 0.45);
      body.legs.L.toe = 0.25 * (1 - ease(u, 0.25, 0.45));
      body.legs.R.up = 0.1 * ease(u, 0.45, 1);
      body.legs.R.forward = 0.14 * ease(u, 0.5, 1);
      body.legs.R.toe = 0.7 * ease(u, 0.4, 0.9);
      body.balance.weight = 0.7 * ease(u, 0, 0.6);
      hand(phi0 + (1.25 - phi0) * e, p.yaw, arm.palm);
      if (at < 0 && (keys.pressed('KeyE') || u >= SWEET + 0.1)) {
        // Not pressed again: the hand opens by itself a little late, a fair throw.
        at = u < SWEET + 0.1 ? u : SWEET + 0.1 + Math.sin(throws * 7.1) * 0.04;
        stoneFrom(arm.palm);
        const v = launch(0.35 + 0.65 * wound, at, base);
        Object.assign(flight, { x: stone.position.x, y: stone.position.y, z: stone.position.z, ...v, skips: 0, sunk: false });
        arm.fingers = FINGERS.open;
        stage = s;
        s.sound('cloth', p.position);
      } else if (at < 0) stoneFrom(arm.palm);
    }
    throws++;
    // Follow through, then the arm comes back down by itself and she settles back on both feet.
    await s.time.wait(0.35);
    await s.time.run(0.5, (k2) => { arm.weight = 1 - k2 * k2 * (3 - 2 * k2); settle(body, 1 - 0.5 * ease(k2, 0, 1)); });
    arm.fingers = FINGERS.relaxed;
    arm.fingerWeight = 0;
    const yaw1 = p.yaw;
    await s.time.run(0.45, (k2) => { p.yaw = yaw1 + (base - yaw1) * k2; settle(body, 0.5 - 0.5 * ease(k2, 0, 1)); });
    settle(body, 0);
    body.keep = 1;
    // Watch it go.
    await s.time.until(() => flight.sunk, 6);
    await s.time.wait(0.6);
    const line = countLine(flight.skips, best, throws);
    log('stone', { skips: flight.skips, at: +at.toFixed(3), power: +wound.toFixed(2) });
    best = Math.max(best, flight.skips);
    if (line) void s.think(line).catch(() => {});
    return true;
  }

  async function session(s: MomentStage, loan: Loan): Promise<void> {
    const p = s.player;
    // Behind her right shoulder and a little above: her, the gap in the railing, and the water the stone runs over.
    // From her right and a little behind: the whole swing side-on, and the water the stone runs over.
    const view = { position: new Vector3(THROW.x - 2.6, groundAt(THROW.x, THROW.z) + 1.2, THROW.z - 1.4), target: new Vector3(THROW.x + 0.5, groundAt(THROW.x, THROW.z) + 0.8, THROW.z + 1.6), fov: 50 };
    const body = swing(p.person);
    try {
      for (;;) {
        // Take a stone from the top of the bollard: stand close beside it, reach, and up.
        back();
        if (!(await loan.walkTo(TAKE, item.position(v1)))) return;
        if (loan.left()) return;
        const got = await p.hands.pickUp(item, item.spec.inspect);
        if (p.hands.item !== item || got.contactError > 0.05) return;
        if (!(await loan.walkTo(THROW, SPOT))) return;
        loan.view(view, 1.4);
        if (!(await throwIt(s, loan, body))) return;
        stone.visible = false;
        const k = await loan.keys([{ key: 'E', label: 'Another stone' }], 12);
        if (k !== 'E') return;
        loan.view(null, 1);
      }
    } finally {
      body.keep = 1;
      body.release();
      end.set = false;
      const a = p.person.arms.R;
      if (p.hands.item === item) p.hands.detach();
      a.weight = 0;
      a.fingerWeight = 0;
      a.fingers = FINGERS.relaxed;
      if (flight.sunk) back();
      loan.view(null);
    }
  }

  return {
    id: 'do-stones', title: 'Flat stones', notice: 'A little pile of flat stones at the top of the slipway.', beats: ['afternoon', 'evening', 'late'],
    at: SPOT, radius: 6, leave: 14, repeat: true, actors: [], endings: {},
    update: (dt) => {
      rings.update(dt);
      if (flight.sunk && sinking <= 0) return;
      if (flight.sunk) { sinking -= dt; stone.position.y -= dt * 0.4; if (sinking <= 0) { stone.visible = false; back(); } return; }
      // Small fixed steps, so a skip is never stepped over.
      for (let n = Math.ceil(dt / (1 / 120)), i = 0; i < n; i++) {
        const hit = fly(flight, dt / n);
        if (hit === 'skip') { rings.add(flight.x, flight.z, 0.5 + Math.hypot(flight.vx, flight.vz) * 0.05); stage?.sound('stone-skip', v1.set(flight.x, SEA, flight.z)); }
        if (hit === 'sink') { rings.add(flight.x, flight.z, 0.9); stage?.sound('splash', v1.set(flight.x, SEA, flight.z)); sinking = 0.8; break; }
      }
      stone.position.set(flight.x, flight.y, flight.z);
      stone.rotateY(dt * 30);
    },
    run: async (s) => {
      let go = false;
      const off = s.prompt({ id: 'stone', prompt: 'Pick up a flat stone', at: () => item.position(v1), reach: 1.7, run: () => { go = true; } });
      await s.time.until(() => go || s.distance(SPOT) > 8, 1e9);
      off();
      if (!go) return null;
      await s.borrow((loan) => session(s, loan));
      return null;
    },
    reset: () => {
      flight.sunk = true;
      sinking = 0;
      back();
    },
  };
}

