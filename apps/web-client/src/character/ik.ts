import { Bone, Object3D, Quaternion, Vector3 } from 'three';
import { clamp } from './clips';

const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const u = new Vector3();
const v = new Vector3();
const n = new Vector3();
const d = new Vector3();
const q = new Quaternion();
const p = new Quaternion();

/** Apply a world-space rotation to a bone and refresh everything below it. */
export function rotateWorld(bone: Object3D, delta: Quaternion): void {
  bone.parent!.getWorldQuaternion(p);
  bone.quaternion.premultiply(p).premultiply(delta).premultiply(p.invert()).normalize();
  bone.updateMatrixWorld(true);
}

export function setWorldQuaternion(bone: Object3D, world: Quaternion): void {
  bone.parent!.getWorldQuaternion(p);
  bone.quaternion.copy(world).premultiply(p.invert()).normalize();
  bone.updateMatrixWorld(true);
}

/**
 * Analytic two-bone solve. `pole` is a world direction the middle joint should lean
 * toward. Returns the distance between the end joint and the target afterwards.
 */
export function solveTwoBone(root: Bone, mid: Bone, end: Bone, target: Vector3, pole: Vector3): number {
  root.getWorldPosition(a);
  mid.getWorldPosition(b);
  end.getWorldPosition(c);
  const upper = a.distanceTo(b);
  const lower = b.distanceTo(c);
  d.subVectors(target, a);
  // Never fully straighten: a locked elbow or knee pops visibly.
  const dist = clamp(d.length(), Math.abs(upper - lower) + 0.01, (upper + lower) * 0.997);
  d.normalize();
  // Where the middle joint belongs, on the pole side of the root-target line.
  const along = (upper * upper - lower * lower + dist * dist) / (2 * dist);
  const height = Math.sqrt(Math.max(upper * upper - along * along, 0));
  n.copy(pole).addScaledVector(d, -pole.dot(d));
  if (n.lengthSq() < 1e-6) n.set(0, 0, 1).addScaledVector(d, -d.z);
  n.normalize();
  v.copy(a).addScaledVector(d, along).addScaledVector(n, height);
  q.setFromUnitVectors(u.subVectors(b, a).normalize(), v.sub(a).normalize());
  rotateWorld(root, q);
  mid.getWorldPosition(b);
  end.getWorldPosition(c);
  u.subVectors(c, b).normalize();
  v.copy(a).addScaledVector(d, dist).sub(b).normalize();
  q.setFromUnitVectors(u, v);
  rotateWorld(mid, q);
  return end.getWorldPosition(c).distanceTo(target);
}
