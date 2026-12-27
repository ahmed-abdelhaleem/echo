import { describe, expect, it } from 'vitest';
import { GroundSit, type GroundPose } from '../src/motion/ground-sit';
import { allFinite, bonePos, DT, mover } from './motion-support';

describe('GroundSit', () => {
  for (const [pose, hipUnder, headUnder] of [['cross', 0.2, 0.85], ['legs-out', 0.2, 0.85], ['lie-back', 0.16, 0.3]] as const) {
    it(`${pose}: sits down, stays down, gets up where she sat`, async () => {
      const { person } = await mover(2, 3, 0.4);
      const marks: string[] = [];
      const sit = new GroundSit(person, () => 0, (_x, _z, kind) => marks.push(kind));
      sit.sit(pose as GroundPose, 0.4);
      let t = 0;
      for (; t < 5 && sit.state === 'down'; t += DT) { sit.update(DT); person.update(DT); }
      expect(sit.state).toBe('sat');
      expect(t).toBeGreaterThan(1.2);
      expect(t).toBeLessThan(3.2);
      for (let i = 0; i < 60; i++) { sit.update(DT); person.update(DT); }
      expect(bonePos(person, 'Bip01').y).toBeLessThan(hipUnder);
      expect(bonePos(person, 'Bip01_Head').y).toBeLessThan(headUnder);
      // Nothing under the ground.
      for (const b of ['Bip01_Head', 'Bip01_L_Foot', 'Bip01_R_Foot', 'Bip01_L_Hand', 'Bip01_R_Hand']) expect(bonePos(person, b).y, b).toBeGreaterThan(0.02);
      expect(marks).toEqual(['sit']);
      sit.stand();
      for (t = 0; t < 5 && sit.busy; t += DT) { sit.update(DT); person.update(DT); }
      expect(sit.busy).toBe(false);
      expect(t).toBeLessThan(3.6);
      for (let i = 0; i < 60; i++) person.update(DT);
      expect(person.seat).toBeNull();
      expect(Math.hypot(person.position.x - 2, person.position.z - 3)).toBeLessThan(0.01);
      expect(bonePos(person, 'Bip01').y).toBeGreaterThan(person.rest.hip - 0.06);
      expect(allFinite(person)).toBe(true);
    });
  }
});
