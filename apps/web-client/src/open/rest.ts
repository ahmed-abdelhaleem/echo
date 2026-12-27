import type { Object3D } from 'three';

/**
 * Stand a car still on uneven ground: its middle at the height of its four wheels and the
 * body pitched and rolled to them, as the player's car does on the move. `object` faces +Z.
 * `ground` is the place's own height function: there is no default, so a place cannot rest
 * its cars on another place's land by forgetting it.
 */
export function restOnGround(object: Object3D, x: number, z: number, yaw: number, wheelBase: number, track: number, ground: (x: number, z: number) => number): void {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const a = wheelBase / 2;
  const s = track / 2;
  // Front left, front right, rear left, rear right. Left is +X at yaw 0.
  const h = (u: number, side: number): number => ground(x + fx * u + fz * side, z + fz * u - fx * side);
  const fl = h(a, s);
  const fr = h(a, -s);
  const rl = h(-a, s);
  const rr = h(-a, -s);
  object.position.set(x, (fl + fr + rl + rr) / 4, z);
  object.rotation.set(0, 0, 0);
  object.rotateY(yaw);
  object.rotateX(-Math.atan2((fl + fr - rl - rr) / 2, a * 2));
  object.rotateZ(Math.atan2((fl + rl - fr - rr) / 2, s * 2));
}
