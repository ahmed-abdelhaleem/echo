import { Scene, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Person } from '../src/character/person';
import { Handling } from '../src/play/handling';
import { Item } from '../src/play/item';
import { Cancelled, Timeline } from '../src/play/timeline';
import { mug } from '../src/world/models';
import { loadPerson } from './support/body';

const DT = 1 / 60;

/**
 * A reset can come at any moment: in the middle of a reach, or while one person's hand is on
 * its way to take something from another. The steps under way stop with `Cancelled` (which
 * the director swallows), and the next frames run as if nothing had been held.
 */
describe('detach in the middle of handling', () => {
  let giver: Person;
  let taker: Person;
  beforeAll(async () => { [giver, taker] = await Promise.all([loadPerson('noor', 'f'), loadPerson('town_c', 'm')]); });

  const rig = (): { time: Timeline; a: Handling; b: Handling; scene: Scene; frame(): void } => {
    const time = new Timeline();
    const scene = new Scene();
    giver.place(0, 0, 0);
    taker.place(0, 0.75, Math.PI);
    scene.add(giver.object, taker.object);
    const a = new Handling(giver, time);
    const b = new Handling(taker, time);
    a.reset();
    b.reset();
    const frame = (): void => {
      time.update(DT);
      for (const [h, p] of [[a, giver], [b, taker]] as const) { h.beforeBody(DT); p.update(DT); h.afterBody(DT); }
    };
    for (let i = 0; i < 20; i++) frame();
    return { time, a, b, scene, frame };
  };

  const run = async (frame: () => void, frames: number): Promise<void> => {
    for (let i = 0; i < frames; i++) { frame(); for (let k = 0; k < 8; k++) await Promise.resolve(); }
  };

  it('stops a pick-up whose reach is still on its way, and leaves the object where it was', async () => {
    const r = rig();
    const spec = mug();
    spec.object.position.set(-0.07, 0.8, 0.4);
    spec.object.rotation.y = Math.PI;
    r.scene.add(spec.object);
    r.scene.updateMatrixWorld(true);
    const item = new Item(spec);
    const before = item.object.position.clone();
    let failed: unknown = null;
    void r.a.pickUp(item).catch((e: unknown) => { failed = e; });
    await run(r.frame, 12);
    r.a.reset();
    await run(r.frame, 90);
    expect(failed).toBeInstanceOf(Cancelled);
    expect(r.a.item).toBeNull();
    expect(r.a.holding).toBe(false);
    expect(item.held).toBe(false);
    expect(item.object.position.distanceTo(before)).toBe(0);
    // The arm that was reaching is let go of, not left pointing at the mug.
    expect(giver.arms.R.weight).toBe(0);
  });

  for (const who of ['taker', 'giver', 'both'] as const) {
    it(`survives a reset of ${who === 'both' ? 'giver and taker' : `the ${who}`} while the hand is on its way to take something`, async () => {
      const r = rig();
      const spec = mug();
      spec.object.position.set(-0.07, 0.8, 0.4);
      spec.object.rotation.y = Math.PI;
      r.scene.add(spec.object);
      r.scene.updateMatrixWorld(true);
      const item = new Item(spec);
      let picked = false;
      void r.a.pickUp(item).then(() => { picked = true; });
      for (let i = 0; i < 600 && !picked; i++) await run(r.frame, 1);
      expect(r.a.holding).toBe(true);
      let failed: unknown = null;
      let got = false;
      void r.b.receive(r.a, 'R', spec.main, spec.carry).then(() => { got = true; }, (e: unknown) => { failed = e; });
      await run(r.frame, 10);
      expect(got).toBe(false);
      if (who !== 'giver') r.b.reset();
      if (who !== 'taker') r.a.reset();
      // This used to throw on the next tick: the reach asked for a grip on an object nobody held.
      await run(r.frame, 120);
      expect(got).toBe(false);
      expect(failed).toBeInstanceOf(Cancelled);
      expect(r.b.item).toBeNull();
      expect(r.b.holding).toBe(false);
      if (who === 'taker') expect(r.a.item).toBe(item);
      for (const p of [giver, taker]) p.object.updateMatrixWorld(true);
      expect(Number.isFinite(taker.bone('Bip01_R_Hand').getWorldPosition(new Vector3()).x)).toBe(true);
    });
  }
});
