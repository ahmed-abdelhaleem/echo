import { Scene, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Person } from '../src/character/person';
import { Handling, type HandlingReport } from '../src/play/handling';
import { Item } from '../src/play/item';
import { Timeline } from '../src/play/timeline';
import { Walker } from '../src/play/walker';
import { CollisionWorld } from '../src/world/collision';
import { palmAt } from '../src/world/build';
import { mug } from '../src/world/models';
import { loadPerson } from './support/body';

const DT = 1 / 60;

interface Rig { person: Person; time: Timeline; hands: Handling; scene: Scene; walker?: Walker }

function hasNaN(person: Person): string | null {
  let bad: string | null = null;
  person.object.traverse((o) => {
    if (bad) return;
    const e = o.matrixWorld.elements;
    for (let i = 0; i < 16; i++) if (!Number.isFinite(e[i])) { bad = o.name || o.type; return; }
  });
  return bad;
}

function frame(r: Rig): void {
  r.time.update(DT);
  r.walker?.follow(DT);
  r.hands.beforeBody(DT);
  r.person.update(DT);
  r.hands.afterBody(DT);
}

/** Step frames until a promise settles; returns its value. */
async function settle<T>(r: Rig, p: Promise<T>, limit = 60 * 12, each?: () => void): Promise<T> {
  let done = false;
  let value: T | undefined;
  let error: unknown = null;
  p.then((v) => { done = true; value = v; }, (e: unknown) => { done = true; error = e; });
  for (let i = 0; i < limit && !done; i++) {
    frame(r);
    each?.();
    // Let promise continuations queued by the timeline run, like the browser does between frames.
    for (let k = 0; k < 8; k++) await Promise.resolve();
  }
  if (error) throw error;
  if (!done) throw new Error('never settled');
  return value as T;
}

describe('handling with a real body', () => {
  let person: Person;
  beforeAll(async () => { person = await loadPerson('noor', 'f'); });

  for (const height of [0.45, 0.75, 1.1]) {
    it(`picks up, holds and puts down a mug at ${height} m`, async () => {
      const scene = new Scene();
      const time = new Timeline();
      person.place(0, 0, 0);
      const hands = new Handling(person, time);
      hands.reset();
      // On open floor, so the body may take a half step in when the mug is further than a
      // working distance; the walker takes it, as in the game.
      const walker = new Walker(person, new CollisionWorld({ x0: -5, x1: 5, z0: -5, z1: 5 }));
      const r: Rig = { person, time, hands, scene, walker };
      scene.add(person.object);
      const spec = mug();
      // A stand left a little far: 0.43 m ahead and a little to the right. Right is -X at yaw 0.
      spec.object.position.set(-0.07, height, 0.43);
      // Object +Z faces its holder, who stands at the origin facing +Z.
      spec.object.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI + 0.1);
      scene.add(spec.object);
      const item = new Item(spec);
      for (let i = 0; i < 30; i++) frame(r);
      let nan: string | null = null;
      const watch = (): void => { nan ??= hasNaN(person) ?? (Number.isFinite(item.object.matrixWorld.elements[12]) ? null : 'item'); };
      const report: HandlingReport = await settle(r, hands.pickUp(item), undefined, watch);
      expect(hands.holding).toBe(true);
      // Hold still for two seconds, then turn on the spot while holding.
      for (let i = 0; i < 120; i++) { frame(r); watch(); }
      const home = item.rest.clone();
      await settle(r, hands.putDown(home), undefined, watch);
      for (let i = 0; i < 40; i++) { frame(r); watch(); }
      const at = new Vector3().setFromMatrixPosition(item.object.matrixWorld);
      const rounded = Object.fromEntries(Object.entries(report).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(5) : v]));
      console.info(`height ${height}`, JSON.stringify(rounded), 'lean', person.lean.toFixed(3));
      expect(nan).toBeNull();
      expect(report.movedBeforeContact).toBeLessThan(0.001);
      expect(report.contactError).toBeLessThan(0.02);
      expect(report.holdError).toBeLessThan(0.02);
      expect(report.releaseError).toBeLessThan(0.005);
      expect(report.peakSpeed).toBeLessThan(2.5);
      expect(at.distanceTo(new Vector3().setFromMatrixPosition(home))).toBeLessThan(0.005);
      expect(hands.item).toBeNull();
      expect(item.held).toBe(false);
    });
  }

  /** Walks a few legs (start, stop, turn, hurry) and returns the slip of every planted-foot frame. */
  async function walkSlips(): Promise<{ slips: number[]; nan: string | null }> {
    const time = new Timeline();
    const hands = new Handling(person, time);
    hands.reset();
    person.place(0, -2, 0);
    const world = new CollisionWorld({ x0: -5, x1: 5, z0: -5, z1: 5 });
    const walker = new Walker(person, world);
    const r: Rig = { person, time, hands, scene: new Scene() };
    const slips: number[] = [];
    let nan: string | null = null;
    // place() does not clear the slip probe, so the first frames measure the teleport.
    for (let i = 0; i < 3; i++) frame(r);
    for (const [x, z, pace] of [[0, 2.5, 1.5], [-2, 1, 1.5], [1.5, -2, 2.35]] as const) {
      await settle(r, walker.goTo(x, z, null, pace), 60 * 15, () => {
        walker.follow(DT);
        for (const f of [person.feet.left, person.feet.right]) if (f.locked) slips.push(f.slip);
        nan ??= hasNaN(person);
      });
      expect(Math.hypot(person.position.x - x, person.position.z - z)).toBeLessThan(0.04);
    }
    return { slips, nan };
  }

  /** Reach for a point ahead and hold there until the body settles. */
  async function reachFor(y: number, z: number): Promise<{ hips: number; behind: number }> {
    const time = new Timeline();
    person.place(0, 0, 0);
    const hands = new Handling(person, time);
    hands.reset();
    const r: Rig = { person, time, hands, scene: new Scene() };
    r.scene.add(person.object);
    for (let i = 0; i < 60; i++) frame(r);
    const stood = person.bone('Bip01').getWorldPosition(new Vector3()).y;
    const palm = palmAt(new Vector3(-0.12, y, z), new Vector3(0, 0, 1), new Vector3(0, -1, 0));
    await settle(r, hands.reach('R', () => palm, new Vector3(0, 1, 0), 'plate'));
    for (let i = 0; i < 90; i++) frame(r);
    const hips = stood - person.bone('Bip01').getWorldPosition(new Vector3()).y;
    const chest = person.bone('Bip01_Spine2').getWorldPosition(new Vector3());
    const free = person.bone('Bip01_L_Hand').getWorldPosition(new Vector3());
    await settle(r, hands.letGo('R', new Vector3(0, 1, 0)));
    return { hips, behind: chest.z - free.z };
  }

  it('bows toward things far across a counter and squats for low ones', async () => {
    const across = await reachFor(0.95, 0.68);
    const low = await reachFor(0.4, 0.42);
    console.info('hips sink', across.hips.toFixed(3), low.hips.toFixed(3), 'free hand behind chest', across.behind.toFixed(3), low.behind.toFixed(3));
    expect(across.hips).toBeLessThan(0.12);
    expect(low.hips).toBeGreaterThan(0.2);
  });

  it('never lets the free hand trail behind a bent back', async () => {
    for (const [y, z] of [[0.95, 0.68], [0.7, 0.5], [0.4, 0.42]]) expect((await reachFor(y, z)).behind).toBeLessThan(0.2);
  });

  it('leaves an object alone when the hand cannot get there', async () => {
    const scene = new Scene();
    const time = new Timeline();
    person.place(0, 0, 0);
    const hands = new Handling(person, time);
    hands.reset();
    const r: Rig = { person, time, hands, scene };
    const spec = mug();
    spec.object.position.set(-0.07, 0.75, 1.9);
    scene.add(person.object, spec.object);
    const item = new Item(spec);
    const before = item.object.position.clone();
    const report = await settle(r, hands.pickUp(item));
    expect(report.contactError).toBeGreaterThan(0.03);
    expect(hands.item).toBeNull();
    expect(item.held).toBe(false);
    expect(item.object.position.distanceTo(before)).toBe(0);
    expect(person.arms.R.weight).toBe(0);
  });

  it('lands both feet under the body after a short tap or a sudden stop', async () => {
    const time = new Timeline();
    const hands = new Handling(person, time);
    hands.reset();
    const r: Rig = { person, time, hands, scene: new Scene() };
    const walker = new Walker(person, new CollisionWorld({ x0: -6, x1: 6, z0: -6, z1: 6 }));
    // Straight ahead, then sideways and backward taps, which turn the body on the spot.
    const runs = [...[6, 12, 20, 45, 70].map((held) => [held, 0, 1] as const), [12, 1, 0] as const, [12, -1, 0] as const, [12, 0, -1] as const, [30, 0, -1] as const];
    for (const [held, dx, dz] of runs) {
      person.place(0, 0, 0);
      for (let i = 0; i < 40; i++) frame(r);
      const hips = person.bone('Bip01');
      const rest = hips.getWorldPosition(new Vector3()).y;
      let lowest = rest;
      let twist = 0;
      let sank = 0;
      for (let i = 0; i < held + 90; i++) {
        walker.steer(i < held ? dx : 0, i < held ? dz : 0, false, DT);
        frame(r);
        lowest = Math.min(lowest, hips.getWorldPosition(new Vector3()).y);
        // A foot on the floor turns by stepping, never by screwing round on the spot.
        for (const f of [person.feet.left, person.feet.right]) if (f.locked) twist = Math.max(twist, Math.abs(f.yaw));
        sank = Math.max(sank, person.feet.sunk);
      }
      // The hips never slump to hold a foot left behind, and feet never twist on the spot.
      // The walk itself carries the hips a few centimetres lower than standing.
      const name = `held ${held} toward ${dx},${dz}`;
      expect(rest - lowest, name).toBeLessThan(0.07);
      expect(sank, name).toBeLessThan(0.045);
      expect(twist, name).toBeLessThan(0.6);
      for (const f of [person.feet.left, person.feet.right]) {
        expect(f.locked, name).toBe(true);
        expect(f.offset.length(), name).toBeLessThan(0.09);
      }
    }
  });

  it('keeps planted feet still while walking, turning and hurrying', async () => {
    const { slips, nan } = await walkSlips();
    const sorted = [...slips].sort((a, b) => a - b);
    expect(nan).toBeNull();
    expect(slips.length).toBeGreaterThan(300);
    expect(sorted[Math.floor(sorted.length * 0.98)]).toBeLessThan(0.001);
    expect(sorted[sorted.length - 1]).toBeLessThan(0.006);
  });
});
