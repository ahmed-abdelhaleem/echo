import { Euler, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import type { FingerPoseName, GripShape } from '../character/hands';

/** Where a palm goes on an object, in the object's own space. */
export interface Grip {
  matrix: Matrix4;
  fingers: FingerPoseName;
  /** Direction the hand arrives from, in object space. */
  approach: Vector3;
}

/** Placement relative to the chest: right, up, forward in metres, then rotation. */
export interface HoldPose {
  right: number;
  up: number;
  forward: number;
  /** Rotation applied to the object after it has been turned to face its holder. */
  pitch: number;
  yaw?: number;
  roll?: number;
}

export interface ItemSpec {
  id: string;
  object: Object3D;
  main: Grip;
  /** Which hand picks it up. */
  hand?: 'L' | 'R';
  second?: Grip;
  inspect: HoldPose;
  carry: HoldPose;
  /** How strongly weight slows the carrier, 1 = weightless. */
  burden?: number;
  liftHeight?: number;
  /** Rough solid the fingers close around instead of using a fixed hand pose. */
  shape?: GripShape;
  /** Field of view for the close look; smaller shows small print larger. */
  zoom?: number;
  /**
   * The shoulder the close look is taken over, right by default. Left for something the right
   * hand holds from above or from its own side, where the forearm would hide it from the right.
   */
  over?: 'L' | 'R';
  /**
   * The way it slides out of its home, in its own space at home, metres: a book drawn out of a
   * shelf. Taken from home, it first moves straight along this, not turning, then on to the
   * hand's pose; put back home, the same in reverse. Elsewhere it is not used.
   */
  pull?: Vector3;
}

/**
 * Build a grip. `along` is where the fingers point and `palm` is where the palm
 * faces, both in object space.
 */
export function grip(at: [number, number, number], along: [number, number, number], palm: [number, number, number], fingers: FingerPoseName, approach?: [number, number, number]): Grip {
  const y = new Vector3(...along).normalize();
  const z = new Vector3(...palm);
  z.addScaledVector(y, -z.dot(y)).normalize();
  const x = new Vector3().crossVectors(y, z);
  return {
    matrix: new Matrix4().makeBasis(x, y, z).setPosition(...at),
    fingers,
    approach: new Vector3(...(approach ?? [-palm[0], -palm[1], -palm[2]])).normalize(),
  };
}

export class Item {
  readonly rest = new Matrix4();
  readonly home = new Matrix4();
  held = false;

  constructor(readonly spec: ItemSpec) {
    this.captureRest();
    this.home.copy(this.rest);
  }

  get id(): string { return this.spec.id; }
  get object(): Object3D { return this.spec.object; }

  captureRest(): void {
    this.object.updateWorldMatrix(true, false);
    this.rest.copy(this.object.matrixWorld);
  }

  setWorld(m: Matrix4): void {
    const parent = this.object.parent;
    local.copy(m);
    if (parent) local.premultiply(inverse.copy(parent.matrixWorld).invert());
    local.decompose(this.object.position, this.object.quaternion, this.object.scale);
    this.object.updateMatrixWorld(true);
  }

  position(out: Vector3): Vector3 { return out.setFromMatrixPosition(this.object.matrixWorld); }

  /**
   * The straight pull out of home in world space, written to `out`, when `at` is home (within
   * a centimetre); null when there is no pull or `at` is somewhere else.
   */
  pullAt(at: Matrix4, out: Vector3): Vector3 | null {
    const pull = this.spec.pull;
    if (!pull) return null;
    p.setFromMatrixPosition(at);
    if (p.distanceTo(out.setFromMatrixPosition(this.home)) > 0.01) return null;
    return out.copy(pull).transformDirection(this.home).multiplyScalar(pull.length());
  }
}

const local = new Matrix4();
const inverse = new Matrix4();

const e = new Euler();
const q = new Quaternion();
const yawQ = new Quaternion();
const p = new Vector3();
const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);

/** World matrix for an object held at `pose` by someone at `chest` facing `yaw`. */
export function holdMatrix(pose: HoldPose, chest: Vector3, yaw: number, out: Matrix4): Matrix4 {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  p.set(chest.x - c * pose.right + s * pose.forward, chest.y + pose.up, chest.z + s * pose.right + c * pose.forward);
  yawQ.setFromAxisAngle(UP, yaw + Math.PI + (pose.yaw ?? 0));
  q.setFromEuler(e.set(pose.pitch, 0, pose.roll ?? 0, 'YXZ')).premultiply(yawQ);
  return out.compose(p, q, ONE);
}
