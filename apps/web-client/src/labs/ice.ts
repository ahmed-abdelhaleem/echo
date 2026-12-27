import {
  BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, SphereGeometry, Vector3,
} from 'three';
import { labCamera, type LabStart } from '../open/lab';
import { Breath, capsGeometry, iceMaterial, Snow, SnowFall, type CapPlace } from '../open/snow';
import { Trail, type Marker } from '../open/trail';
import type { Rect } from '../open/types';
import { WetGround } from '../render/wet-ground';
import { churn, labWalker, labWorld, owned, plainify } from './snow';

/**
 * Ice lab: `/?lab=ice&hour=golden|night|late`. A rink the size of Kungsträdgården's (28 x 52 m)
 * with its boards, strings of lights over it mirrored in the ice, three people going round
 * anticlockwise and scratching it, snow beyond the boards and snow falling.
 * `&fall=0` stops the snow; `&churn=20` builds and frees the ice twenty times first.
 */
const AREA: Rect = { x0: -40, x1: 40, z0: -50, z1: 50 };
const HALF_W = 14;
const HALF_L = 26;

const start: LabStart = async (c) => {
  const w = labWorld(c, { area: AREA, light: [0.03, 0.12, 0.99], night: 0.32 });
  const { scene } = w;
  const fixed = new Group();
  scene.add(fixed);
  const trail = new Trail(c.stage.renderer, c.own);
  const snow = new Snow({ stage: c.stage, own: c.own, kit: c.kit }, trail);
  await snow.ready;

  const mirror = new WetGround(c.stage.renderer, scene, 0.02, 0.5);
  mirror.far = 70;
  c.own.add({ dispose: () => mirror.target.dispose() });
  const ice = new Mesh(new PlaneGeometry(HALF_W * 2, HALF_L * 2).rotateX(-Math.PI / 2), iceMaterial({ mirror, trail, worn: 0.3 }));
  ice.position.y = 0.02;
  ice.receiveShadow = true;
  mirror.attach(ice);
  scene.add(ice);

  // Snow beyond the boards, walked on round the rink.
  const ground = new Mesh(new PlaneGeometry(90, 110, 30, 30).rotateX(-Math.PI / 2), snow.material());
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  fixed.add(ground);

  // The boards: white, waist high, a blue rail on top, a gap at each end for the gates.
  const board = new MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.4 });
  const rail = new MeshStandardMaterial({ color: 0x1f4fa0, roughness: 0.35 });
  const caps: CapPlace[] = [];
  const side = (x: number, z: number, lx: number, lz: number): void => {
    const b = new Mesh(new BoxGeometry(lx, 1.05, lz), board);
    b.position.set(x, 0.53, z);
    b.castShadow = b.receiveShadow = true;
    fixed.add(b);
    const r = new Mesh(new BoxGeometry(lx + 0.04, 0.07, lz + 0.04), rail);
    r.position.set(x, 1.08, z);
    fixed.add(r);
  };
  side(-HALF_W - 0.05, 0, 0.1, HALF_L * 2);
  side(HALF_W + 0.05, 0, 0.1, HALF_L * 2);
  for (const zs of [-1, 1]) for (const xs of [-1, 1]) side(xs * (HALF_W + 2) / 2 + xs * 1.5, zs * (HALF_L + 0.05), HALF_W - 3, 0.1);
  // Snow thrown over the boards by the ice machine: banks along their outside.
  for (const xs of [-1, 1]) caps.push({ at: { x: xs * (HALF_W + 0.9), y: -0.02, z: 0 }, w: 1.4, d: HALF_L * 2 - 2, depth: 0.35, seed: xs + 5 });

  // Strings of lights across the rink between poles, sagging; every fourth bulb lights the ice.
  const bulbs: Vector3[] = [];
  const pole = new MeshStandardMaterial({ color: 0x222326, roughness: 0.5 });
  for (let k = 0; k < 7; k++) {
    const z = -HALF_L + 4 + k * ((HALF_L * 2 - 8) / 6);
    for (const xs of [-1, 1]) {
      const p = new Mesh(new BoxGeometry(0.14, 6, 0.14), pole);
      p.position.set(xs * (HALF_W + 1.2), 3, z);
      p.castShadow = true;
      fixed.add(p);
      caps.push({ at: { x: xs * (HALF_W + 1.2), y: 6, z }, w: 0.14, d: 0.14, depth: 0.05, seed: k * 2 + xs });
    }
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      const x = -(HALF_W + 1.2) + t * (HALF_W + 1.2) * 2;
      bulbs.push(new Vector3(x, 6 - Math.sin(t * Math.PI) * 1.2, z));
      if (i % 4 === 2) w.lamps.push({ at: new Vector3(x, 6 - Math.sin(t * Math.PI) * 1.2, z), color: 0xffcf8a, power: 7, reach: 12 });
    }
  }
  const lit = w.hour !== 'golden';
  const glass = new MeshStandardMaterial({ color: 0x221a10, emissive: 0xffc77a, emissiveIntensity: lit ? 9 : 0.4 });
  const string = new InstancedMesh(new SphereGeometry(0.06, 8, 6), glass, bulbs.length);
  bulbs.forEach((b, i) => string.setMatrixAt(i, new Matrix4().makeTranslation(b.x, b.y, b.z)));
  scene.add(string);
  const capMesh = new Mesh(capsGeometry(caps), snow.material({ dirt: 0.15 }));
  capMesh.castShadow = capMesh.receiveShadow = true;
  fixed.add(capMesh);

  snow.mask(scene, [fixed], AREA);
  const fall = c.params.get('fall') === '0' ? null : new SnowFall({ stage: c.stage, own: c.own }, snow);
  if (fall) { fall.amount = lit ? 0.7 : 0.25; scene.add(fall.object); }
  const breath = new Breath({ stage: c.stage, own: c.own });
  scene.add(breath.object);
  mirror.hidden.push(breath.object, ...(fall ? [fall.object] : []));

  // Three people going round anticlockwise (seen from above) on the ice, each a little apart.
  const round = (r: number): [number, number][] => Array.from({ length: 12 }, (_, i) => {
    const a = -(i / 12) * Math.PI * 2;
    return [Math.cos(a) * (HALF_W - r), Math.sin(a) * (HALF_L - r)];
  });
  const flat = (): number => 0.02;
  const skaters = await Promise.all([
    labWalker(c, 'mara', round(3), flat, AREA),
    labWalker(c, 'teen', round(5).slice(4).concat(round(5).slice(0, 4)), flat, AREA),
    labWalker(c, 'volunteer', round(7).slice(8).concat(round(7).slice(0, 8)), flat, AREA),
  ]);
  for (const s of skaters) scene.add(s.who.person.object);
  const plain = c.params.get('plain') === '1';
  if (plain) plainify(scene, ['ice:'], [fall?.object, breath.object]);
  w.finish();
  const fly = labCamera(c, [3, 1.6, 30], [0, 0.6, 0]);
  const churned = c.params.get('churn') ? churn(c, Number(c.params.get('churn')), (own, s) => {
    const t = new Trail(c.stage.renderer, own);
    const m = new WetGround(c.stage.renderer, s, 0, 0.5);
    own.add({ dispose: () => m.target.dispose() });
    const i = owned(own, new Mesh(new PlaneGeometry(10, 10).rotateX(-Math.PI / 2), iceMaterial({ mirror: m, trail: t })));
    m.attach(i);
    t.update(new Vector3());
    s.add(i);
  }) : {};

  const foot = new Vector3();
  const ahead = new Vector3();
  let ms = 0;
  return {
    update(dt, now) {
      fly(dt);
      for (const s of skaters) s.update(dt);
      const t0 = performance.now();
      // Blades leave a scratch for as long as they are on the ice: one line under each foot.
      for (const [k, s] of skaters.entries()) {
        const p = s.who.person;
        p.forward(ahead);
        for (const sideOf of [-1, 1]) {
          foot.set(p.position.x - ahead.z * 0.12 * sideOf, 0, p.position.z + ahead.x * 0.12 * sideOf);
          trail.drag(`blade${k}${sideOf}`, foot.x, foot.z, 'blade');
        }
      }
      if (!plain) trail.update(c.stage.camera.position);
      ms = performance.now() - t0;
      snow.setQuality(c.stage.quality);
      if (!plain) mirror.tick(now);
      fall?.update(now, c.stage.camera.position);
      breath.update(dt, now, c.stage.camera.position, skaters.map((s) => s.who.person as Marker & typeof s.who.person));
      w.update(now, c.stage.camera.position, skaters[0].who.person.position);
    },
    stats: () => ({ trailMs: +ms.toFixed(3), stamps: trail.drawn, bulbs: bulbs.length, puffs: breath.alive, ...churned }),
  };
};

export default start;
