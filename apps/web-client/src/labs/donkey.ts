import { Mesh, PlaneGeometry, Scene, Vector3 } from 'three';
import { Cart, Donkey, DONKEY, loadDonkey } from '../open/animals';
import type { LabStart } from '../open/lab';
import { plainSky } from '../open/stub';

/**
 * The donkey and its cart on open sand: `/?lab=donkey&speed=1.25&cart=1&path=circle`.
 *
 * - `speed`: metres a second (0 stands, 1.25 walks, 3 trots), or `gait=idle|walk|trot`.
 * - `path`: `line` (default) or `circle` (radius `r`, 6 m).
 * - `cart=0` leaves the cart off; `harness` stays on with it.
 * - `eye=x,y,z&at=x,y,z`: camera, relative to the donkey when `follow=1` (default), so a tool can
 *   take the same picture of a moving animal from any side.
 */
const start: LabStart = async ({ stage, kit, params, own }) => {
  const scene = new Scene();
  plainSky(scene, { sky: 0x9cc2dc, sun: 0xfff1dc, reach: 14, from: [10, 16, 6] });
  const ground = new Mesh(new PlaneGeometry(400, 400).rotateX(-Math.PI / 2), await kit.surface('sand_03', { size: 2.5, color: 0xd9bf92 }));
  const uv = ground.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 400, uv.getY(i) * 400);
  ground.receiveShadow = true;
  scene.add(ground);
  own.add(ground.geometry);

  const model = await loadDonkey();
  own.add(model);
  const donkey = own.add(new Donkey(model, { seed: Number(params.get('seed') ?? 1) }));
  scene.add(donkey.object);
  const gait = params.get('gait');
  const speed = Number(params.get('speed') ?? (gait === 'trot' ? DONKEY.trot : gait === 'walk' ? DONKEY.walk : gait === 'idle' ? 0 : DONKEY.walk));
  const circle = params.get('path') === 'circle';
  const r = Number(params.get('r') ?? 6);
  donkey.place(circle ? r : 0, 0, circle ? Math.PI : 0);
  let cart: Cart | null = null;
  if (params.get('cart') !== '0') {
    cart = new Cart();
    own.add(cart);
    scene.add(cart.object);
    cart.hitchTo(donkey);
  }
  stage.show(scene, { exposure: 1, bloom: 0.2, vignette: 0.2 }, 600);

  const nums = (key: string, fallback: number[]): number[] => {
    const v = (params.get(key) ?? '').split(',').map(Number);
    return v.length === 3 && v.every(Number.isFinite) ? v : fallback;
  };
  const eye = nums('eye', [3.2, 1.4, 2.2]);
  const at = nums('at', [0, 0.75, 0]);
  const follow = params.get('follow') !== '0';
  const look = new Vector3();
  let angle = 0;
  let ms = 0;
  return {
    update(dt) {
      const t0 = performance.now();
      if (circle) {
        angle += (speed / r) * dt;
        // Anticlockwise seen from above, facing along the circle.
        donkey.position.x = Math.cos(angle) * r;
        donkey.position.z = Math.sin(angle) * r;
        donkey.yaw = Math.atan2(-Math.sin(angle), Math.cos(angle));
      } else donkey.position.z += speed * dt;
      donkey.update(dt);
      cart?.update(dt);
      ms = performance.now() - t0;
      const o = follow ? donkey.position : look.set(0, 0, 0);
      stage.camera.position.set(o.x + eye[0], eye[1], o.z + eye[2]);
      stage.camera.lookAt(look.set(o.x + at[0], at[1], o.z + at[2]));
    },
    stats: () => ({ donkeyMs: +ms.toFixed(3), speed: +donkey.speed.toFixed(2) }),
  };
};

export default start;
