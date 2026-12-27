import { Bone, Euler, Group, Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import { lazyAngles } from '../src/character/person';

/** A bone's angles are worked out when read; they must read and write exactly as three's own. */
describe('a bone whose angles are worked out when read', () => {
  const pair = (): { plain: Bone; lazy: Bone } => {
    const plain = new Bone();
    const lazy = new Bone();
    new Group().add(plain, lazy);
    lazyAngles(lazy);
    return { plain, lazy };
  };
  const turns = [new Quaternion().setFromEuler(new Euler(0.3, -0.7, 1.1)), new Quaternion().setFromEuler(new Euler(-1.2, 0.4, 0.2)), new Quaternion().setFromEuler(new Euler(0.05, 2.9, -0.6))];

  it('reads the same angles as an ordinary bone after any turn of the quaternion', () => {
    const { plain, lazy } = pair();
    for (const t of turns) {
      for (const b of [plain, lazy]) { b.quaternion.set(t.x, t.y, t.z, t.w); b.quaternion.premultiply(turns[0]).normalize(); }
      expect(lazy.quaternion.toArray()).toEqual(plain.quaternion.toArray());
      expect([lazy.rotation.x, lazy.rotation.y, lazy.rotation.z]).toEqual([plain.rotation.x, plain.rotation.y, plain.rotation.z]);
    }
  });

  it('nudging one angle turns the quaternion exactly as it does on an ordinary bone', () => {
    const { plain, lazy } = pair();
    for (const b of [plain, lazy]) { b.quaternion.copy(turns[1]); b.rotation.z += 0.16; b.rotateX(0.2); b.rotation.x -= 0.05; }
    expect(lazy.quaternion.toArray()).toEqual(plain.quaternion.toArray());
    expect([lazy.rotation.x, lazy.rotation.y, lazy.rotation.z]).toEqual([plain.rotation.x, plain.rotation.y, plain.rotation.z]);
  });

  it('setting all the angles at once wins over an earlier turn of the quaternion', () => {
    const { plain, lazy } = pair();
    for (const b of [plain, lazy]) { b.quaternion.copy(turns[2]); b.rotation.set(0.1, 0.2, 0.3); b.updateMatrix(); }
    expect(lazy.quaternion.toArray()).toEqual(plain.quaternion.toArray());
    expect(lazy.rotation.y).toBe(plain.rotation.y);
    expect(lazy.matrix.toArray()).toEqual(plain.matrix.toArray());
  });
});
