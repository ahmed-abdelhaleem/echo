import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Person, type PersonModel } from '../src/character/person';
import { frameStep } from '../src/open/lab';
import { loadClips, loadModel } from './support/body';

const DT = 1 / 60;
const h = new Vector3();
const l = new Vector3();
const r = new Vector3();

/** Hips from the midpoint of the ankles, across the ground. */
const gap = (p: Person): number => {
  p.object.updateMatrixWorld(true);
  p.bone('Bip01').getWorldPosition(h);
  p.bone('Bip01_L_Foot').getWorldPosition(l);
  p.bone('Bip01_R_Foot').getWorldPosition(r);
  return Math.hypot(h.x - (l.x + r.x) / 2, h.z - (l.z + r.z) / 2);
};

/**
 * The clothing lab's line-ups leaned, lay in the air with the legs trailing and drifted metres
 * from their spots whenever the page was not the first one a browser opened. The lab's first
 * frame was stepped by -0.5 s: the frame had begun before the clock it was measured against was
 * read. A body's springs are exponentials of the step, so one backward step threw the hips 4 to
 * 7 m from the feet and they stayed there.
 */
describe('a body and time', () => {
  let models: Record<'f' | 'm', PersonModel>;
  beforeAll(async () => { models = { f: await loadModel('town_b'), m: await loadModel('town_c') }; });

  for (const style of ['f', 'm'] as const) {
    for (const bad of [-0.515, -1 / 60, NaN]) {
      it(`${style}: a step of ${bad} s leaves the body standing over its feet, where it was put`, () => {
        const p = new Person(models[style], loadClips(), style);
        p.place(-2.98, 0, Math.PI);
        p.update(bad);
        let worst = 0;
        for (let i = 0; i < 45; i++) { p.update(DT); worst = Math.max(worst, gap(p)); }
        expect(worst).toBeLessThan(0.12);
        expect(p.feet.sunk).toBeLessThan(0.01);
        expect(Math.abs(p.bone('Bip01').getWorldPosition(h).x + 2.98)).toBeLessThan(0.08);
        expect(Math.abs(h.z)).toBeLessThan(0.08);
        // As the same body does when time only ever went forward.
        const q = new Person(models[style], loadClips(), style);
        q.place(-2.98, 0, Math.PI);
        q.update(0);
        for (let i = 0; i < 45; i++) q.update(DT);
        expect(q.bone('Bip01').getWorldPosition(l).distanceTo(h)).toBeLessThan(1e-9);
      });
    }

    it(`${style}: a backward step in the middle of a walk moves nothing`, () => {
      const p = new Person(models[style], loadClips(), style);
      p.place(0, 0, 0);
      p.speed = 1.3;
      for (let i = 0; i < 90; i++) { p.position.z += p.speed * DT; p.update(DT); }
      p.update(-0.4);
      let worst = 0;
      for (let i = 0; i < 90; i++) { p.position.z += p.speed * DT; p.update(DT); worst = Math.max(worst, gap(p)); }
      expect(worst).toBeLessThan(0.45);
    });
  }
});

describe('the step a lab takes for a frame', () => {
  it('is nothing on the first frame, whatever the clocks say', () => {
    expect(frameStep(1000, null)).toBe(0);
    expect(frameStep(-515, null)).toBe(0);
  });
  it('never goes back in time', () => {
    expect(frameStep(1000, 1515)).toBe(0);
  });
  it('is the time between frames, and a short step after a stall', () => {
    expect(frameStep(1016, 1000)).toBeCloseTo(0.016, 9);
    expect(frameStep(9000, 1000)).toBe(1 / 15);
  });
});
