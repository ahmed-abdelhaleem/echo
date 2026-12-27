import { Bone, Group, Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { rotateWorld, setWorldQuaternion, solveTwoBone } from '../src/character/ik';
import { loadPerson } from './support/body';

/** A shoulder-elbow-wrist chain with 0.3 m and 0.25 m segments, hanging down, under a turned parent. */
function chain(): { root: Bone; mid: Bone; end: Bone; at: (b: Bone) => Vector3 } {
  const parent = new Group();
  parent.position.set(0.2, 1.4, -0.1);
  parent.rotation.set(0.2, 0.7, -0.1);
  const root = new Bone();
  const mid = new Bone();
  const end = new Bone();
  mid.position.set(0, -0.3, 0);
  end.position.set(0, -0.25, 0);
  parent.add(root);
  root.add(mid);
  mid.add(end);
  parent.updateMatrixWorld(true);
  return { root, mid, end, at: (b) => b.getWorldPosition(new Vector3()) };
}

const finite = (v: Vector3): boolean => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

describe('solveTwoBone', () => {
  it('reaches reachable targets and keeps bone lengths', () => {
    const pole = new Vector3(0, -1, -0.3).normalize();
    for (let i = 0; i < 200; i++) {
      const { root, mid, end, at } = chain();
      const shoulder = at(root);
      // Spread targets through the reachable shell (between 0.07 and 0.53 m).
      const dir = new Vector3(Math.sin(i * 1.7), Math.cos(i * 2.3), Math.sin(i * 0.9 + 1)).normalize();
      const r = 0.08 + ((i * 0.37) % 1) * 0.44;
      const target = shoulder.clone().addScaledVector(dir, r);
      const error = solveTwoBone(root, mid, end, target, pole);
      expect(error).toBeLessThan(1e-3);
      expect(at(end).distanceTo(target)).toBeLessThan(1e-3);
      expect(at(root).distanceTo(at(mid))).toBeCloseTo(0.3, 4);
      expect(at(mid).distanceTo(at(end))).toBeCloseTo(0.25, 4);
    }
  });

  it('bends the middle joint toward the pole', () => {
    const { root, mid, end, at } = chain();
    const target = at(root).add(new Vector3(0, 0, 0.4));
    solveTwoBone(root, mid, end, target, new Vector3(0, -1, 0));
    expect(at(mid).y).toBeLessThan(at(root).y);
    const other = chain();
    solveTwoBone(other.root, other.mid, other.end, target, new Vector3(0, 1, 0));
    expect(other.at(other.mid).y).toBeGreaterThan(other.at(other.root).y);
  });

  it('clamps unreachable targets: points at them, never fully straight, no NaN', () => {
    for (const reach of [0.6, 1, 10, 1e6]) {
      const { root, mid, end, at } = chain();
      const target = at(root).add(new Vector3(reach, 0.1, 0));
      const error = solveTwoBone(root, mid, end, target, new Vector3(0, -1, 0));
      expect(Number.isFinite(error)).toBe(true);
      const span = at(root).distanceTo(at(end));
      expect(span).toBeLessThan(0.55);
      expect(span).toBeGreaterThan(0.54);
      const toward = target.clone().sub(at(root)).normalize();
      const got = at(end).sub(at(root)).normalize();
      expect(got.dot(toward)).toBeGreaterThan(0.999);
    }
  });

  it('survives degenerate input: target on the shoulder, pole along the limb, zero pole', () => {
    const cases: [Vector3 | null, Vector3][] = [
      [null, new Vector3(0, -1, 0)],
      [new Vector3(0, -0.4, 0), new Vector3(0, -1, 0)],
      [new Vector3(0.3, 0, 0), new Vector3(0, 0, 0)],
    ];
    for (const [offset, pole] of cases) {
      const { root, mid, end, at } = chain();
      const target = offset ? at(root).add(offset) : at(root);
      const error = solveTwoBone(root, mid, end, target, pole);
      expect(Number.isFinite(error)).toBe(true);
      for (const b of [root, mid, end]) expect(finite(at(b))).toBe(true);
    }
  });

  it('rotateWorld and setWorldQuaternion act in world space under a rotated parent', () => {
    const { root, mid } = chain();
    const want = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.6);
    setWorldQuaternion(mid, want);
    expect(mid.getWorldQuaternion(new Quaternion()).angleTo(want)).toBeLessThan(1e-5);
    const before = root.getWorldQuaternion(new Quaternion());
    const delta = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.4);
    rotateWorld(root, delta);
    expect(root.getWorldQuaternion(new Quaternion()).angleTo(before.premultiply(delta))).toBeLessThan(1e-5);
  });

  it('places a real arm palm on targets around the body', async () => {
    const person = await loadPerson();
    person.place(0, 0, 0);
    person.update(1 / 60);
    const arm = person.arms.R;
    arm.weight = 1;
    let worst = 0;
    for (const [x, y, z] of [[-0.2, 1.1, 0.35], [-0.1, 1.3, 0.3], [-0.25, 1.0, 0.25], [0, 1.4, 0.25]]) {
      // Fingers forward, palm down.
      arm.palm.makeRotationX(Math.PI / 2).setPosition(x, y, z);
      for (let i = 0; i < 3; i++) person.update(1 / 60);
      const palm = new Vector3().setFromMatrixPosition(person.right.palmWorld(new Matrix4()));
      worst = Math.max(worst, palm.distanceTo(new Vector3(x, y, z)));
    }
    arm.weight = 0;
    expect(worst).toBeLessThan(0.002);
  });
});
