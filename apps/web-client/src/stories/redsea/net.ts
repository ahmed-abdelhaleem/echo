import { BoxGeometry, CylinderGeometry, Matrix4, SphereGeometry, Vector3, type Mesh } from 'three';
import { FINGERS } from '../../character/hands';
import type { Actor } from '../../places/place';
import type { Props, Part } from '../shared/kit';

/** Above the seat's top, where the knees are: the net's fold lies there. */
const KNEE_UP = 0.13;
/** Forward of the seat's middle, where the knees are. */
const KNEE_OUT = 0.42;

/**
 * A fishing net being mended: a soft fold over the knees of whoever sits with it, a fall of mesh
 * from the knees to the ground and the rest in low heaps in front, floats along its head rope.
 * Its origin is at the knees, +Z away from the body; `knee` is how high that is off the ground.
 */
export function net(p: Props, length = 1.4, knee = 0.51): Mesh {
  const parts: Part[] = [];
  const green = 0x3f6a52;
  const dark = 0x31573f;
  // The fold over the knees: a rolled bundle and the flat mesh either side of it.
  const roll = new CylinderGeometry(0.045, 0.05, 0.5, 8);
  roll.scale(1, 1, 0.6);
  parts.push(p.part(roll, green, 0, 0.025, -0.02, 0, 0, Math.PI / 2));
  parts.push(p.part(new BoxGeometry(0.46, 0.012, 0.26), dark, 0.02, 0.012, -0.06, 0.06, 0.08));
  // The fall to the ground: a gathered bundle of mesh from the fold down between the feet.
  for (const [x, out, r] of [[-0.05, 0.12, 0.03], [0.07, 0.2, 0.024]] as const) {
    const drop = knee - 0.03;
    const len = Math.hypot(out, drop);
    parts.push(p.part(new CylinderGeometry(r, r * 1.4, len, 6), x < 0 ? green : dark, x, -drop / 2, 0.05 + out / 2, -Math.atan2(out, drop)));
  }
  // The heaps: low, soft mounds from the feet outward, and a float now and then on top.
  const heaps = Math.max(2, Math.round(length / 0.45));
  for (let i = 0; i < heaps; i++) {
    const r = 0.17 + (i % 2) * 0.04;
    const dome = new SphereGeometry(r, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    dome.scale(1.3, 0.38, 1);
    const z = 0.22 + i * (length / heaps) * 0.8;
    parts.push(p.part(dome, i % 2 ? dark : green, (i % 2 ? 0.1 : -0.06), -knee, z, 0, i * 0.7));
    parts.push(p.part(new CylinderGeometry(0.03, 0.03, 0.06, 8), 0xe87a2a, 0.16 - (i % 2) * 0.24, -knee + r * 0.3, z - 0.04, 0, 0, Math.PI / 2));
  }
  return p.solid(parts);
}

/** Lay a net made by `net` over the knees of whoever sits on `seat` (a SeatSpot: its `y` is the seat's top). */
export function layNet(m: Mesh, seat: { x: number; y: number; z: number; yaw: number }): void {
  m.position.set(seat.x + Math.sin(seat.yaw) * KNEE_OUT, seat.y + KNEE_UP, seat.z + Math.cos(seat.yaw) * KNEE_OUT);
  m.rotation.set(0, seat.yaw, 0);
  m.updateMatrixWorld(true);
}
/** The knee height for `net` over a seat whose top is at `seatY`, on ground at `groundY`. */
export const kneeOver = (seatY: number, groundY: number): number => seatY + KNEE_UP - groundY;

/**
 * Hands at work on a net in the lap: the left holds the mesh, the right loops the netting
 * needle through and pulls, over and over. Only while the body is seated; `stop` hands the
 * arms back to the body over a moment.
 */
export function mending(a: Actor): { update(dt: number): void; stop(): void; start(): void } {
  let t = 0;
  let w = 0;
  let on = true;
  const at = new Vector3();
  const along = new Vector3();
  const palm = new Vector3();
  const x = new Vector3();
  const m = new Matrix4();
  const put = (side: 'L' | 'R', right: number, up: number, fwd: number, weight: number): void => {
    const seat = a.person.seat!;
    const s = Math.sin(seat.yaw);
    const c = Math.cos(seat.yaw);
    at.set(seat.hip.x - c * right + s * fwd, seat.hip.y + up, seat.hip.z + s * right + c * fwd);
    // Fingers forward and a little in, palm down onto the net.
    along.set(s + c * (side === 'L' ? -0.4 : 0.4), -0.25, c - s * (side === 'L' ? -0.4 : 0.4)).normalize();
    palm.set(0, -1, 0).addScaledVector(along, 0.25).normalize();
    const z = palm.addScaledVector(along, -palm.dot(along)).normalize();
    x.crossVectors(along, z);
    m.makeBasis(x, along, z).setPosition(at);
    const arm = a.person.arms[side];
    arm.palm.copy(m);
    arm.weight = weight;
    arm.fingerWeight = weight;
    arm.fingers = side === 'L' ? FINGERS.plate : FINGERS.wrap;
  };
  return {
    update(dt) {
      const sat = !!a.person.seat && a.person.seated > 0.9;
      w = Math.max(0, Math.min(1, w + (on && sat ? dt : -dt) / 0.6));
      if (w <= 0) {
        if (a.person.arms.L.weight > 0 && !a.hands.item) { a.person.arms.L.weight = 0; a.person.arms.R.weight = 0; a.person.arms.L.fingerWeight = 0; a.person.arms.R.fingerWeight = 0; }
        return;
      }
      if (!a.person.seat) return;
      t += dt;
      // One knot every 2.4 s: through (forward and down), pull (back and up), pause.
      const k = (t % 2.4) / 2.4;
      const loop = Math.sin(k * Math.PI * 2);
      const pull = k > 0.55 && k < 0.8 ? Math.sin(((k - 0.55) / 0.25) * Math.PI) : 0;
      const e = w * w * (3 - 2 * w);
      put('L', -0.1, 0.1, 0.4, e);
      put('R', 0.1 + 0.03 * loop, 0.1 + 0.04 * Math.cos(k * Math.PI * 2) + pull * 0.12, 0.42 + 0.05 * loop - pull * 0.08, e);
    },
    stop() { on = false; },
    start() { on = true; },
  };
}
