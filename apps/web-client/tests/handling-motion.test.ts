import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Person } from '../src/character/person';
import { Handling } from '../src/play/handling';
import { Timeline } from '../src/play/timeline';
import { Walker, workSpot } from '../src/play/walker';
import { CollisionWorld } from '../src/world/collision';
import { loadPerson } from './support/body';

const DT = 1 / 60;

/** Seats, gestures, kerbs and slopes with a real body. */
describe('body motion', () => {
  let person: Person;
  let hands: Handling;
  let time: Timeline;
  const frame = (): void => { time.update(DT); hands.beforeBody(DT); person.update(DT); hands.afterBody(DT); };
  const at = (n: string): Vector3 => person.bone(n).getWorldPosition(new Vector3());

  beforeAll(async () => { person = await loadPerson('noor', 'f'); });
  const fresh = (): void => {
    time = new Timeline();
    person.ground = () => 0;
    person.seat = null;
    for (let i = 0; i < 120; i++) person.update(DT);
    person.place(0, 0, 0);
    hands = new Handling(person, time);
    hands.reset();
    for (let i = 0; i < 30; i++) frame();
  };

  it('sits with the hips and feet where the seat says, smoothly, and stands up again', () => {
    fresh();
    const hip = new Vector3(0.25, 0.55, 0.4);
    const feet = { L: new Vector3(0.36, 0.1, 0.85), R: new Vector3(0.16, 0.1, 0.85) };
    let last = at('Bip01');
    let jump = 0;
    person.seat = { hip, yaw: 0.3, feet };
    for (let i = 0; i < 90; i++) { frame(); const p = at('Bip01'); jump = Math.max(jump, p.distanceTo(last)); last = p; }
    expect(person.seated).toBe(1);
    expect(at('Bip01').distanceTo(hip)).toBeLessThan(0.01);
    expect(at('Bip01_L_Foot').distanceTo(feet.L)).toBeLessThan(0.03);
    expect(at('Bip01_R_Foot').distanceTo(feet.R)).toBeLessThan(0.03);
    expect(person.yaw).toBeCloseTo(0.3, 3);
    // Carried along with the seat, as in a moving car.
    hip.x += 0.4;
    feet.L.x += 0.4;
    feet.R.x += 0.4;
    frame();
    expect(at('Bip01').distanceTo(hip)).toBeLessThan(0.01);
    last = at('Bip01');
    // Out of the car and up.
    person.place(0.9, 0.2, 0.3 - Math.PI / 2);
    person.seat = null;
    for (let i = 0; i < 90; i++) { frame(); const p = at('Bip01'); jump = Math.max(jump, p.distanceTo(last)); last = p; }
    expect(person.seated).toBe(0);
    expect(at('Bip01').y).toBeGreaterThan(0.85);
    expect(Math.hypot(person.position.x - 0.9, person.position.z - 0.2)).toBeLessThan(1e-6);
    console.info('largest hip move in one frame while sitting and standing', jump.toFixed(3));
    // About 0.7 s each way, so no frame moves the hips more than a few centimetres.
    expect(jump).toBeLessThan(0.04);
  });

  it('nods, shakes, shrugs, waves and points, then settles back', () => {
    fresh();
    const head = (): Vector3 => person.headPosition(new Vector3());
    const still = head();
    for (const [name, run] of [['nod', () => person.nod()], ['shake', () => person.shake()], ['shrug', () => person.shrug()]] as const) {
      const seconds = run();
      expect(seconds).toBeGreaterThan(0.5);
      let moved = 0;
      for (let t = 0; t < seconds + 0.3; t += DT) { frame(); moved = Math.max(moved, head().distanceTo(still)); }
      console.info(name, 'head moved', moved.toFixed(3));
      expect(moved, name).toBeGreaterThan(0.01);
      // Small gestures, not theatre.
      expect(moved, name).toBeLessThan(0.08);
      expect(person.gesturing).toBe(false);
    }
    const shoulder = at('Bip01_R_UpperArm');
    const seconds = person.wave();
    let high = 0;
    for (let t = 0; t < seconds + 0.3; t += DT) { frame(); high = Math.max(high, at('Bip01_R_Hand').y - shoulder.y); }
    expect(high).toBeGreaterThan(0.1);
    const target = new Vector3(-3, 1.5, 3);
    const pointing = person.point(target);
    let best = -1;
    for (let t = 0; t < pointing + 0.3; t += DT) {
      frame();
      const arm = at('Bip01_R_Hand').sub(at('Bip01_R_UpperArm')).normalize();
      best = Math.max(best, arm.dot(target.clone().sub(at('Bip01_R_UpperArm')).normalize()));
    }
    console.info('wave height', high.toFixed(2), 'point alignment', best.toFixed(3));
    expect(best).toBeGreaterThan(0.95);
    // Afterwards the hand hangs by the side again.
    for (let i = 0; i < 30; i++) frame();
    expect(at('Bip01_R_Hand').y).toBeLessThan(shoulder.y - 0.35);
  });

  /** Walk forward over ground `g` and report the worst frame-to-frame jumps. */
  async function walkOver(g: (x: number, z: number) => number): Promise<{ hip: number; foot: number; sunk: number; float: number }> {
    fresh();
    person.ground = g;
    person.place(0, -1.5, 0);
    for (let i = 0; i < 20; i++) frame();
    const walker = new Walker(person, new CollisionWorld({ x0: -5, x1: 5, z0: -5, z1: 8 }));
    let hipV = 0;
    let lastHipV = 0;
    let hipJerk = 0;
    let foot = 0;
    let sunk = 0;
    let float = 0;
    let lastHip = at('Bip01').y;
    const lastFoot = { L: at('Bip01_L_Foot').y, R: at('Bip01_R_Foot').y };
    for (let i = 0; i < 60 * 4; i++) {
      walker.steer(0, i < 60 * 3 ? 1 : 0, false, DT);
      frame();
      const h = at('Bip01').y;
      hipV = (h - lastHip) / DT;
      if (i > 0) hipJerk = Math.max(hipJerk, Math.abs(hipV - lastHipV));
      lastHipV = hipV;
      lastHip = h;
      for (const s of ['L', 'R'] as const) {
        const toe = at(`Bip01_${s}_Toe0`);
        const y = at(`Bip01_${s}_Foot`).y;
        foot = Math.max(foot, Math.abs(y - lastFoot[s]));
        lastFoot[s] = y;
        const f = s === 'L' ? person.feet.left : person.feet.right;
        // Toes never sink into the ground; planted toes rest on it.
        sunk = Math.max(sunk, g(toe.x, toe.z) - toe.y);
        if (f.locked) float = Math.max(float, toe.y - g(toe.x, toe.z) - f.low);
      }
    }
    return { hip: hipJerk, foot, sunk, float };
  }

  it('steps up a kerb and down again without the body or feet jumping', async () => {
    const flat = await walkOver(() => 0);
    const up = await walkOver((_x, z) => (z > 0.5 ? 0.14 : 0));
    const down = await walkOver((_x, z) => (z > 0.5 ? 0 : 0.14));
    const slope = await walkOver((_x, z) => 0.1 * z);
    const show = (m: Record<string, number>): string => Object.entries(m).map(([k, v]) => `${k} ${v.toFixed(3)}`).join(' ');
    console.info('flat', show(flat), '\nkerb up', show(up), '\nkerb down', show(down), '\nslope', show(slope));
    for (const [name, m] of [['up', up], ['down', down], ['slope', slope]] as const) {
      // Hip speed changes no more from one frame to the next than in an ordinary walk, give or take.
      expect(m.hip, name).toBeLessThan(flat.hip + 0.35);
      expect(m.foot, name).toBeLessThan(0.045);
      expect(m.sunk, name).toBeLessThan(0.03);
      expect(m.float, name).toBeLessThan(flat.float + 0.012);
    }
  });

  it('chooses a working spot close in, to the side of the hand, and never inside furniture', () => {
    const world = new CollisionWorld({ x0: -5, x1: 5, z0: -5, z1: 5 });
    // A table whose near edge is at z = 0.3.
    world.box('table', 0, 0.7, 1.2, 0.8);
    const stand = { x: 0, z: -0.3, yaw: 0 };
    const mugOnTable = { x: -0.05, y: 0.8, z: 0.5 };
    const spot = workSpot(stand, mugOnTable, 'R', world);
    expect(world.isFree(spot.x, spot.z, 0.19)).toBe(true);
    expect(spot.z).toBeGreaterThan(stand.z);
    expect(Math.abs(spot.yaw)).toBeLessThan(0.35);
    // The hand on the right (-X) of the body works in front of the right shoulder.
    expect(mugOnTable.x - spot.x).toBeLessThan(0);
    // In the open, the stand comes right in.
    const open = workSpot({ x: 2, z: -1, yaw: 0 }, { x: 2, y: 1.0, z: -0.4 }, 'L', world);
    expect(-0.4 - open.z).toBeCloseTo(0.31, 2);
    expect(2 - open.x).toBeCloseTo(0.09, 2);
    // Round a small round table the body finds the side nearest the target, and turns to it.
    const cafe = new CollisionWorld({ x0: -5, x1: 5, z0: -5, z1: 5 });
    cafe.post('table', 0, 0, 0.42);
    const ring = { x: -0.15, y: 0.75, z: 0.18 };
    const awkward = { x: 0.36, z: 0.58, yaw: -2.4 };
    const round = workSpot(awkward, ring, 'R', cafe);
    const before = Math.hypot(ring.x - 0.36, ring.z - 0.58);
    const after = Math.hypot(ring.x - round.x, ring.z - round.z);
    console.info('round table: target', before.toFixed(2), '->', after.toFixed(2), 'm away');
    expect(cafe.isFree(round.x, round.z, 0.19)).toBe(true);
    expect(after).toBeLessThan(before - 0.05);
    // Too far, behind or off to the side: unchanged.
    expect(workSpot(stand, { x: 0, y: 1, z: 1.5 }, 'R', world)).toBe(stand);
    expect(workSpot(stand, { x: 0, y: 1, z: -1 }, 'R', world)).toBe(stand);
  });
});
