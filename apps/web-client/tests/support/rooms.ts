import { CollisionWorld } from '../../src/world/collision';

/** A copy of the bedroom's footprint (walls, bed, desk and the rest) as a realistic fixture. */
export function bedroomLike(): CollisionWorld {
  const [W, D, H] = [5.6, 4.6, 2.7];
  const w = new CollisionWorld({ x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 });
  w.box('wall-n', 0, -D / 2 - 0.1, W + 1, 0.2, { y1: H, camera: true });
  w.box('wall-s', 0, D / 2 + 0.1, W + 1, 0.2, { y1: H, camera: true });
  w.box('wall-w', -W / 2 - 0.1, 0, 0.2, D + 1, { y1: H, camera: true });
  w.box('wall-e', W / 2 + 0.1, 0, 0.2, D + 1, { y1: H, camera: true });
  w.box('bed', -1.74, -1.02, 2.06, 1.6, { y1: 0.62 });
  w.box('nightstand', -W / 2 + 0.23, 0.13, 0.46, 0.58, { y1: 0.7 });
  w.box('desk', 1.2, -D / 2 + 0.48, 2.02, 0.95, { y1: 0.8 });
  w.box('chair', 2.36, -0.92, 0.46, 0.5, { yaw: -2.1, y1: 0.9 });
  w.box('shelves', -0.35, D / 2 - 0.2, 1.1, 0.4, { y1: 1.56 });
  w.box('armchair', -2.05, 1.56, 0.95, 0.95, { yaw: 2.45, y1: 1.1 });
  w.post('plant', 2.44, 1.98, 0.22, 0.6);
  w.box('boxes', 0.62, D / 2 - 0.27, 0.48, 0.4, { y1: 0.6 });
  w.box('bench', -0.36, -1.02, 0.5, 1.2, { y1: 0.7 });
  return w;
}

/** Stand spots used by the bedroom's hotspots. */
export const BEDROOM_SPOTS = {
  spawn: { x: 0.7, z: 1.05 },
  photograph: { x: -2.06, z: 0.09 },
  phone: { x: 0.92, z: -1.38 + 0.28 },
  mug: { x: 1.44, z: -1.38 + 0.28 },
  bed: { x: -1.57, z: -1.02 + 0.75 + 0.36 },
  window: { x: 2.3, z: 0.45 },
  suitcase: { x: 0.26, z: -1.02 },
  exit: { x: 1.37, z: 1.82 },
};
