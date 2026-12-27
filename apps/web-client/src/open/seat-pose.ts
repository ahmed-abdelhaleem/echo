import { Vector3 } from 'three';
import type { Seat as Pose } from '../character/person';

/** What is sat on: it decides how far back the pelvis goes. */
export type SeatKind = 'bench' | 'chair' | 'piano' | 'step';

/** How far back on the seat the pelvis sits, so the back meets the backrest. */
const DEPTH: Record<SeatKind, number> = { bench: 0.17, chair: -0.02, piano: 0.02, step: 0.04 };
/** Pelvis above the seat surface. */
const HIP = 0.1;

/** Where to stand before sitting on a seat, and after getting up: just in front of it. */
export function standFor(s: { x: number; z: number; yaw: number }, out = { x: 0, z: 0, yaw: 0 }, gap = 0.5): { x: number; z: number; yaw: number } {
  out.x = s.x + Math.sin(s.yaw) * gap;
  out.z = s.z + Math.cos(s.yaw) * gap;
  out.yaw = s.yaw;
  return out;
}

/**
 * A seated pose that fits the furniture: pelvis back against the backrest, feet flat on
 * the ground a hip's width apart and far enough forward that the shins stay vertical.
 * `ground` is the height of the place's own ground: the feet rest on it, so there is no default.
 */
export function seatPose(s: { x: number; y: number; z: number; yaw: number; kind: SeatKind }, clip: string, fade: number, ground: (x: number, z: number) => number): Pose {
  const fx = Math.sin(s.yaw);
  const fz = Math.cos(s.yaw);
  const back = DEPTH[s.kind];
  // Side +1 is the sitter's left; shins near upright, about a thigh's length ahead of the hip.
  const foot = (side: number): Vector3 => {
    const x = s.x + fx * (0.44 - back) + fz * side * 0.12;
    const z = s.z + fz * (0.44 - back) - fx * side * 0.12;
    return new Vector3(x, ground(x, z) + 0.085, z);
  };
  return { hip: new Vector3(s.x - fx * back, s.y + HIP, s.z - fz * back), yaw: s.yaw, clip, fade, feet: { L: foot(1), R: foot(-1) } };
}
