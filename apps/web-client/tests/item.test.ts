import { Group, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { grip, holdMatrix, Item, type HoldPose } from '../src/play/item';
import { mug } from '../src/world/models';

const axis = (m: Matrix4, i: 0 | 1 | 2): Vector3 => new Vector3().setFromMatrixColumn(m, i);

describe('grip', () => {
  it('builds a right-handed orthonormal palm frame: +Y along the fingers, +Z out of the palm', () => {
    const g = grip([0.1, 0.2, 0.3], [0, 2, 0], [0.3, 0.1, 1], 'plate');
    const x = axis(g.matrix, 0);
    const y = axis(g.matrix, 1);
    const z = axis(g.matrix, 2);
    expect(y.toArray()).toEqual([0, 1, 0]);
    for (const v of [x, y, z]) expect(v.length()).toBeCloseTo(1, 10);
    expect(x.dot(y)).toBeCloseTo(0, 10);
    expect(y.dot(z)).toBeCloseTo(0, 10);
    expect(new Vector3().crossVectors(x, y).dot(z)).toBeCloseTo(1, 10);
    // The palm direction is kept as far as it can be while staying square to the fingers.
    expect(z.dot(new Vector3(0.3, 0, 1).normalize())).toBeCloseTo(1, 10);
    expect(new Vector3().setFromMatrixPosition(g.matrix).toArray()).toEqual([0.1, 0.2, 0.3]);
    expect(g.matrix.determinant()).toBeCloseTo(1, 10);
  });

  it('approaches from the palm side by default, or from the given direction', () => {
    expect(grip([0, 0, 0], [0, 1, 0], [0, 0, 1], 'wrap').approach.toArray()).toEqual([-0, -0, -1]);
    const a = grip([0, 0, 0], [0, 1, 0], [0, 0, 1], 'wrap', [3, 0, 4]).approach;
    expect(a.x).toBeCloseTo(0.6);
    expect(a.z).toBeCloseTo(0.8);
  });
});

describe('holdMatrix', () => {
  const pose: HoldPose = { right: 0.1, up: -0.05, forward: 0.35, pitch: 0 };

  for (const yaw of [0, 0.7, Math.PI / 2, -2.2, Math.PI]) {
    it(`puts the object ahead and to the right, +Z toward the holder, at yaw ${yaw.toFixed(2)}`, () => {
      const chest = new Vector3(1, 1.3, -2);
      const m = holdMatrix(pose, chest, yaw, new Matrix4());
      const forward = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      const right = new Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
      const p = new Vector3().setFromMatrixPosition(m).sub(chest);
      expect(p.dot(forward)).toBeCloseTo(0.35, 10);
      expect(p.dot(right)).toBeCloseTo(0.1, 10);
      expect(p.y).toBeCloseTo(-0.05, 10);
      expect(axis(m, 2).dot(forward)).toBeCloseTo(-1, 10);
      expect(axis(m, 1).y).toBeCloseTo(1, 10);
      expect(m.determinant()).toBeCloseTo(1, 10);
    });
  }

  it('pitches the top of the object toward the holder for a positive pitch', () => {
    const m = holdMatrix({ ...pose, pitch: 0.4 }, new Vector3(0, 1.3, 0), 0, new Matrix4());
    // Holder is at -Z from the object; the top (+Y) leans that way.
    expect(axis(m, 1).z).toBeLessThan(0);
    expect(axis(m, 1).y).toBeCloseTo(Math.cos(0.4), 10);
  });
});

describe('Item', () => {
  it('records rest and home, and setWorld honours a transformed parent', () => {
    const parent = new Group();
    parent.position.set(1, 0.5, -1);
    parent.rotation.y = 0.8;
    parent.scale.setScalar(1);
    const spec = mug();
    spec.object.position.set(0.1, 0.75, 0.2);
    parent.add(spec.object);
    parent.updateMatrixWorld(true);
    const item = new Item(spec);
    expect(item.rest.equals(spec.object.matrixWorld)).toBe(true);
    expect(item.home.equals(item.rest)).toBe(true);
    const want = new Matrix4().compose(new Vector3(2, 0.9, 0.3), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 2), new Vector3(1, 1, 1));
    item.setWorld(want);
    const got = item.object.matrixWorld.elements;
    want.elements.forEach((v, i) => expect(got[i]).toBeCloseTo(v, 6));
    expect(item.position(new Vector3()).toArray().map((v) => +v.toFixed(6))).toEqual([2, 0.9, 0.3]);
    // Home stays where it was found even after the item moves and is re-rested.
    item.captureRest();
    expect(item.rest.equals(item.home)).toBe(false);
  });

  it('works for an object without a parent', () => {
    const o = new Object3D();
    const item = new Item({ id: 'x', object: o, main: grip([0, 0, 0], [0, 1, 0], [0, 0, 1], 'plate'), inspect: { right: 0, up: 0, forward: 0.3, pitch: 0 }, carry: { right: 0, up: 0, forward: 0.3, pitch: 0 } });
    item.setWorld(new Matrix4().makeTranslation(1, 2, 3));
    expect(o.position.toArray()).toEqual([1, 2, 3]);
  });
});

describe('pull out of home', () => {
  const spec = (o: Object3D) => ({ id: 'b', object: o, main: grip([0, 0, 0], [0, 1, 0], [1, 0, 0], 'plate'), inspect: { right: 0, up: 0, forward: 0.3, pitch: 0 }, carry: { right: 0, up: 0, forward: 0.3, pitch: 0 }, pull: new Vector3(-0.15, 0, 0) });

  it('is the home-space pull turned into the world, only at home', () => {
    const o = new Object3D();
    o.position.set(2, 1, 0);
    o.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    const item = new Item(spec(o));
    const out = item.pullAt(item.home, new Vector3());
    expect(out).not.toBeNull();
    // Local -X turned a quarter about +Y is world +Z.
    expect(out!.x).toBeCloseTo(0, 6);
    expect(out!.z).toBeCloseTo(0.15, 6);
    expect(out!.length()).toBeCloseTo(0.15, 6);
    expect(item.pullAt(new Matrix4().makeTranslation(2.5, 1, 0), new Vector3())).toBeNull();
  });

  it('is null for things without one', () => {
    const o = new Object3D();
    const item = new Item({ ...spec(o), pull: undefined });
    expect(item.pullAt(item.home, new Vector3())).toBeNull();
  });
});
