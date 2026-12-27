import { Bone, Matrix4, Object3D, Quaternion, Vector3 } from 'three';

/** Curl per finger in radians per joint: thumb, index, middle, ring, little. */
export type FingerPose = readonly [number, number, number, number, number];

/** One value per joint, three joints per finger, thumb first. Produced by `Hand.fit`. */
export type JointPose = readonly number[];

/** Simple solid, in an object's own space, that fingers must not enter. */
export type GripShape =
  | { kind: 'box'; min: readonly [number, number, number]; max: readonly [number, number, number] }
  | { kind: 'cylinder'; radius: number; y0: number; y1: number };

/** Distance from a point to the surface; negative inside. */
export function distanceTo(shape: GripShape, p: Vector3): number {
  if (shape.kind === 'cylinder') {
    const r = Math.hypot(p.x, p.z) - shape.radius;
    const y = Math.max(shape.y0 - p.y, p.y - shape.y1);
    return Math.min(Math.max(r, y), 0) + Math.hypot(Math.max(r, 0), Math.max(y, 0));
  }
  const d = [0, 1, 2].map((i) => { const v = p.getComponent(i); return Math.max(shape.min[i] - v, v - shape.max[i]); });
  return Math.min(Math.max(...d), 0) + Math.hypot(...d.map((x) => Math.max(x, 0)));
}

export const FINGERS = {
  relaxed: [0.05, 0.22, 0.26, 0.3, 0.34],
  open: [-0.12, 0.02, 0.0, 0.02, 0.05],
  /** Flat object pinched between thumb and fingers: phone, photo, book. */
  plate: [0.28, 0.34, 0.32, 0.32, 0.34],
  /** Fingers wrapped around a handle or a cup. */
  wrap: [0.42, 0.78, 0.85, 0.88, 0.9],
  mug: [0.4, 0.62, 0.72, 0.8, 0.85],
  point: [0.5, 0.05, 1.0, 1.1, 1.1],
} satisfies Record<string, FingerPose>;

export type FingerPoseName = keyof typeof FINGERS;

/**
 * One hand: a palm frame (what actually touches an object) and finger curls.
 *
 * Palm frame axes: +Y along the fingers, +Z out of the palm, +X = Y cross Z.
 */
export class Hand {
  /** Palm frame relative to the wrist bone. */
  readonly palm = new Matrix4();
  readonly palmInverse = new Matrix4();
  private readonly joints: { bone: Object3D; rest: Quaternion; axis: Vector3; finger: number; joint: number }[] = [];
  private readonly curl: number[] = Array.from({ length: 15 }, (_, i) => FINGERS.relaxed[Math.floor(i / 3)] * (i % 3 === 0 ? 0.8 : 1));

  constructor(readonly bone: Bone, readonly side: 'L' | 'R', find: (name: string) => Object3D | undefined) {
    const at = (n: string): Vector3 => find(n)!.getWorldPosition(new Vector3());
    const pre = `Bip01_${side}_Finger`;
    const wrist = bone.getWorldPosition(new Vector3());
    const knuckle = at(`${pre}2`);
    const y = knuckle.clone().sub(wrist).normalize();
    const across = at(`${pre}1`).sub(at(`${pre}4`)).normalize();
    // Towards the palm side of the hand; mirrored between left and right.
    const z = y.clone().cross(across).multiplyScalar(side === 'R' ? -1 : 1).normalize();
    const x = y.clone().cross(z).normalize();
    const centre = wrist.clone().lerp(knuckle, 0.78).addScaledVector(z, 0.028);
    const world = new Matrix4().makeBasis(x, y, z).setPosition(centre);
    this.palm.copy(bone.matrixWorld).invert().multiply(world);
    this.palmInverse.copy(this.palm).invert();

    const probe = new Quaternion();
    for (let f = 0; f < 5; f++) {
      const chain = [`${pre}${f}`, `${pre}${f}1`, `${pre}${f}2`].map((n) => find(n)!);
      chain.forEach((joint, j) => {
        const rest = joint.quaternion.clone();
        const tip = chain[Math.min(j + 1, 2)];
        // Try each local axis and keep the one that folds the finger into the palm.
        const best = { axis: new Vector3(0, 0, 1), score: -Infinity };
        const goal = f === 0 ? z.clone().multiplyScalar(0.6).addScaledVector(across, -0.8).normalize() : z;
        const reference = j < 2 ? tip : joint;
        const before = j < 2
          ? reference.getWorldPosition(new Vector3())
          : joint.localToWorld(new Vector3(0.03, 0, 0));
        for (const axis of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
          const ax = new Vector3(...axis);
          joint.quaternion.copy(rest).multiply(probe.setFromAxisAngle(ax, 0.3));
          joint.updateMatrixWorld(true);
          const after = j < 2 ? reference.getWorldPosition(new Vector3()) : joint.localToWorld(new Vector3(0.03, 0, 0));
          const score = after.sub(before).dot(goal);
          if (score > best.score) { best.score = score; best.axis = ax; }
        }
        joint.quaternion.copy(rest);
        joint.updateMatrixWorld(true);
        this.joints.push({ bone: joint, rest, axis: best.axis, finger: f, joint: j });
      });
    }
  }

  /** Ease toward a finger pose. */
  approach(pose: FingerPose | JointPose, amount: number): void {
    const whole = pose.length === 5;
    for (let i = 0; i < 15; i++) {
      const goal = whole ? pose[Math.floor(i / 3)] * (i % 3 === 0 ? 0.8 : 1) : pose[i];
      this.curl[i] += (goal - this.curl[i]) * amount;
    }
  }

  /**
   * Close the fingers around a solid until each one touches it, starting from an open
   * hand. `grip` is the palm frame in the object's space.
   */
  fit(grip: Matrix4, shape: GripShape, pose: FingerPose): JointPose {
    const saved = this.joints.map((j) => j.bone.quaternion.clone());
    const out: number[] = [];
    const inverse = new Matrix4();
    const p = new Vector3();
    const q = new Vector3();
    for (let f = 0; f < 5; f++) {
      const chain = this.joints.filter((j) => j.finger === f);
      const curl = [0, 0, 0];
      const pad = f === 0 ? 0.0095 : 0.0078;
      /** Closest the finger gets to the solid with the current curls. */
      const gap = (): number => {
        chain.forEach((j, i) => j.bone.quaternion.copy(j.rest).multiply(this.bend.setFromAxisAngle(j.axis, curl[i])));
        this.bone.updateMatrixWorld(true);
        inverse.multiplyMatrices(this.bone.matrixWorld, this.palm).invert().premultiply(grip);
        const points = chain.map((j) => j.bone.getWorldPosition(new Vector3()));
        points.push(chain[2].bone.localToWorld(new Vector3(chain[2].bone.children[0]?.position.length() || 0.021, 0, 0)));
        let best = Infinity;
        // The first joint sits inside the palm, so only the free part of the finger counts.
        for (let i = 0; i < 3; i++) for (const t of i === 0 ? [0.6, 1] : [0.5, 1]) {
          p.copy(points[i]).lerp(q.copy(points[i + 1]), t).applyMatrix4(inverse);
          best = Math.min(best, distanceTo(shape, p) - pad);
        }
        return best;
      };
      const limit = Math.max(pose[f] * 1.7, 0.5);
      // Open until clear, then close every joint together until something touches.
      let c = 0;
      curl.fill(c);
      while (gap() < 0 && c > -0.6) curl.fill(c -= 0.04);
      while (c < limit) { curl.fill(c + 0.03); if (gap() < 0) break; c += 0.03; }
      curl.fill(c);
      // The outer joints keep folding around the edge.
      for (const i of [1, 2]) {
        while (curl[i] < limit * 1.25) { curl[i] += 0.04; if (gap() < 0) { curl[i] -= 0.04; break; } }
      }
      out.push(...curl);
    }
    this.joints.forEach((j, i) => j.bone.quaternion.copy(saved[i]));
    this.bone.updateMatrixWorld(true);
    return out;
  }

  private readonly bend = new Quaternion();
  private readonly posed = new Quaternion();

  /** Blend the finger pose over whatever the clip did. */
  apply(weight: number): void {
    if (weight <= 0.001) return;
    for (const j of this.joints) {
      this.posed.copy(j.rest).multiply(this.bend.setFromAxisAngle(j.axis, this.curl[j.finger * 3 + j.joint]));
      j.bone.quaternion.slerp(this.posed, weight);
    }
    this.bone.updateMatrixWorld(true);
  }

  palmWorld(out: Matrix4): Matrix4 {
    return out.multiplyMatrices(this.bone.matrixWorld, this.palm);
  }
}
