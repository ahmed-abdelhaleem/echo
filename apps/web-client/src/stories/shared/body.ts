import { Quaternion, Vector3 } from 'three';
import { rotateWorld, setWorldQuaternion, solveTwoBone } from '../../character/ik';
import type { Person } from '../../character/person';

const SIDES = ['L', 'R'] as const;

/**
 * A few things a throw or a kick needs from the body that walking and reaching do not give:
 * hips that lead the chest, one leg swung free of the ground, the other arm out for balance.
 * Applied after the person's own update, for as long as an activity holds the body.
 */
export interface Swing {
  /** Hips turned ahead of the chest about the vertical, radians (positive turns them left). The chest stays put. */
  hips: number;
  /** Added to the bend the hands ask for: forward lean (radians) and knees giving (metres). */
  lean: number;
  drop: number;
  /** How much of the hands' own bend to keep, 0..1: a hand held low on purpose need not bend the knees. */
  keep: number;
  /** Each foot moved off where it was planted, in the body's frame (metres); `toe` points it down (radians). */
  legs: { L: Leg; R: Leg };
  /** An arm lifted out to the side for balance, 0..1 (about 55 degrees at 1). */
  balance: { side: 'L' | 'R'; weight: number };
  /** Hand the body back as it was. */
  release(): void;
}

export interface Leg { right: number; up: number; forward: number; toe: number }

const UP = new Vector3(0, 1, 0);
const F = new Vector3();
const R = new Vector3();
const q = new Quaternion();
const pole = new Vector3();
const goal = new Vector3();
const feet = { L: { at: new Vector3(), turn: new Quaternion() }, R: { at: new Vector3(), turn: new Quaternion() } };

const moved = (l: Leg): boolean => Math.abs(l.right) + Math.abs(l.up) + Math.abs(l.forward) + Math.abs(l.toe) > 1e-4;

/** Smooth 0..1..0 bump between a and b, peaking at the middle. */
export function bump(t: number, a: number, b: number): number {
  if (t <= a || t >= b) return 0;
  const k = Math.sin(((t - a) / (b - a)) * Math.PI);
  return k * k;
}

/** Ease 0..1 over [a, b]. */
export function ease(t: number, a: number, b: number): number {
  const k = Math.min(Math.max((t - a) / (b - a), 0), 1);
  return k * k * (3 - 2 * k);
}

/** Take hold of a body's hips, one leg and one arm until `release`. Nothing is allocated per frame. */
export function swing(person: Person): Swing {
  const s: Swing = {
    hips: 0,
    lean: 0,
    drop: 0,
    keep: 1,
    legs: { L: { right: 0, up: 0, forward: 0, toe: 0 }, R: { right: 0, up: 0, forward: 0, toe: 0 } },
    balance: { side: 'L', weight: 0 },
    release: () => {
      // Back to the person's own update: the next frame rewrites every bone from the clips.
      if ((person as { update: unknown }).update === wrapped) delete (person as { update?: unknown }).update;
    },
  };
  const own = Object.getPrototypeOf(person).update as (dt: number) => void;
  const bones = {
    spine: person.bone('Bip01_Spine'),
    chest: person.bone('Bip01_Spine1'),
    L: { thigh: person.bone('Bip01_L_Thigh'), calf: person.bone('Bip01_L_Calf'), foot: person.bone('Bip01_L_Foot'), arm: person.bone('Bip01_L_UpperArm') },
    R: { thigh: person.bone('Bip01_R_Thigh'), calf: person.bone('Bip01_R_Calf'), foot: person.bone('Bip01_R_Foot'), arm: person.bone('Bip01_R_UpperArm') },
  };
  const after = (): void => {
    if (Math.abs(s.hips) < 1e-3 && !moved(s.legs.L) && !moved(s.legs.R) && s.balance.weight < 1e-3) return;
    if (person.seat) return;
    F.set(Math.sin(person.yaw), 0, Math.cos(person.yaw));
    R.set(-F.z, 0, F.x);
    for (const side of SIDES) {
      bones[side].foot.getWorldPosition(feet[side].at);
      bones[side].foot.getWorldQuaternion(feet[side].turn);
    }
    if (Math.abs(s.hips) >= 1e-3) {
      // The pelvis turns and the chest turns back: hips lead, shoulders follow.
      rotateWorld(bones.spine, q.setFromAxisAngle(UP, s.hips));
      rotateWorld(bones.chest, q.setFromAxisAngle(UP, -s.hips));
    }
    for (const side of SIDES) {
      const b = bones[side];
      const leg = s.legs[side];
      goal.copy(feet[side].at).addScaledVector(R, leg.right).addScaledVector(UP, leg.up).addScaledVector(F, leg.forward);
      // Knees forward and a little out, as standing knees go.
      pole.copy(F).addScaledVector(R, side === 'L' ? 0.15 : -0.15).normalize();
      solveTwoBone(b.thigh, b.calf, b.foot, goal, pole);
      setWorldQuaternion(b.foot, feet[side].turn);
      if (leg.toe !== 0) rotateWorld(b.foot, q.setFromAxisAngle(R, -leg.toe));
    }
    const arm = s.balance;
    if (arm.weight > 1e-3) rotateWorld(bones[arm.side].arm, q.setFromAxisAngle(F, (arm.side === 'L' ? -1 : 1) * 0.95 * arm.weight));
  };
  const wrapped = (dt: number): void => {
    person.lean = person.lean * s.keep + s.lean;
    person.drop = person.drop * s.keep + s.drop;
    own.call(person, dt);
    after();
  };
  (person as { update: (dt: number) => void }).update = wrapped;
  return s;
}
