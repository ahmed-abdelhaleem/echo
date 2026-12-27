import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Person, WRIST_FLEX } from '../src/character/person';
import { palmAt } from '../src/world/build';
import { gaitOf } from '../src/play/cast';
import { loadClips, loadModel } from './support/body';

const DT = 1 / 60;

function hasNaN(person: Person): string | null {
  let bad: string | null = null;
  person.object.updateMatrixWorld(true);
  person.object.traverse((o) => {
    if (bad) return;
    for (const e of o.matrixWorld.elements) if (!Number.isFinite(e)) { bad = o.name || o.type; return; }
  });
  return bad;
}

describe('a body over time', () => {
  it('survives cutting a performance that has not started yet (fade 0)', async () => {
    const person = new Person(await loadModel('noor'), loadClips(), 'f');
    person.place(0, 0, 0);
    person.play('f_walk_stroll_01', { loop: true, upperBody: true, fade: 0.5 });
    person.stopActs(0);
    for (let i = 0; i < 30; i++) person.update(DT);
    expect(hasNaN(person)).toBeNull();
    // A cut in, held, then a cut out.
    person.play('f_walk_stroll_01', { loop: true, fade: 0 });
    for (let i = 0; i < 30; i++) person.update(DT);
    person.stopActs(0);
    for (let i = 0; i < 30; i++) person.update(DT);
    expect(hasNaN(person)).toBeNull();
  });

  it('walks older people with the slow clips, with shorter steps at the same speed', async () => {
    expect(gaitOf('elder')).toBe('slow');
    expect(gaitOf('noor')).toBe('normal');
    const model = await loadModel('noor');
    /** Distance between the feet at the widest point of the stride, walking at 0.9 m/s. */
    const stride = (gait: 'normal' | 'slow'): number => {
      const p = new Person(model, loadClips(), 'f', { gait });
      expect(p.gait).toBe(gait);
      p.place(0, 0, 0);
      const l = new Vector3();
      const r = new Vector3();
      let widest = 0;
      for (let i = 0; i < 240; i++) {
        p.speed = 0.9;
        p.position.z += 0.9 * DT;
        p.update(DT);
        if (i < 90) continue;
        p.bone('Bip01_L_Foot').getWorldPosition(l);
        p.bone('Bip01_R_Foot').getWorldPosition(r);
        widest = Math.max(widest, Math.abs(l.z - r.z));
        expect(hasNaN(p)).toBeNull();
      }
      return widest;
    };
    const normal = stride('normal');
    const slow = stride('slow');
    console.info('stride normal', normal.toFixed(3), 'slow', slow.toFixed(3));
    expect(slow).toBeLessThan(normal);
  });

  it('switches gait on the fly and keeps standing still clean', async () => {
    const p = new Person(await loadModel('noor'), loadClips(), 'f');
    p.place(0, 0, 0);
    p.gait = 'slow';
    expect(p.gait).toBe('slow');
    for (let i = 0; i < 60; i++) { p.speed = 1.1; p.position.z += 1.1 * DT; p.update(DT); }
    p.gait = 'normal';
    for (let i = 0; i < 60; i++) { p.speed = 0; p.update(DT); }
    expect(hasNaN(p)).toBeNull();
  });
});

describe('tipping the hand at the wrist', () => {
  it('leaves a palm in reach as it is, and for one just out of reach keeps the palm where it is, turned no more than WRIST_FLEX, the wrist nearer the shoulder', async () => {
    const person = new Person(await loadModel('noor'), loadClips(), 'f');
    person.place(0, 0, 0);
    for (let i = 0; i < 30; i++) person.update(DT);
    const shoulder = person.bone('Bip01_R_UpperArm').getWorldPosition(new Vector3());
    const near = palmAt(new Vector3(-0.17, 1.0, 0.3), new Vector3(0, 0, 1), new Vector3(0, -1, 0));
    const out = person.flexPalm(person.right, near, new Matrix4());
    expect(out.equals(near)).toBe(true);
    // Low on a table ahead, taken from below with the fingers up: the wrist hangs below the palm.
    const low = palmAt(new Vector3(-0.17, 0.8, 0.36), new Vector3(0, 1, 0.2), new Vector3(0, 0, 1));
    const flexed = person.flexPalm(person.right, low, new Matrix4());
    const p0 = new Vector3().setFromMatrixPosition(low);
    expect(new Vector3().setFromMatrixPosition(flexed).distanceTo(p0)).toBeLessThan(1e-6);
    const turn = new Quaternion().setFromRotationMatrix(flexed).angleTo(new Quaternion().setFromRotationMatrix(low));
    expect(turn).toBeGreaterThan(0.05);
    expect(turn).toBeLessThanOrEqual(WRIST_FLEX + 1e-6);
    const before = person.wristFor(person.right, low, new Vector3(), 0).distanceTo(shoulder);
    const after = person.wristFor(person.right, low, new Vector3()).distanceTo(shoulder);
    expect(after).toBeLessThan(before - 0.01);
    // Holding something, the hand is not tipped.
    expect(person.flexPalm(person.right, low, new Matrix4(), 0).equals(low)).toBe(true);
  });
});

