import { BufferGeometry, Float32BufferAttribute, Frustum, Matrix4, Mesh, Sphere, Vector3, type Camera, type Object3D } from 'three';
import type { Person } from '../../character/person';
import { SkateMotion } from '../../motion/skate';
import type { Ice, Marks } from '../../motion/types';
import type { OpenBuild } from '../../open/build';
import type { Garment } from '../../open/clothing';
import { Wardrobe } from '../../open/clothing';
import { iceMaterial } from '../../open/snow';
import type { Trail } from '../../open/trail';
import { Walker } from '../../play/walker';
import type { CastName } from '../place';
import { CollisionWorld } from '../../world/collision';
import { Frame, rng, type Batch } from './batch';
import { INK } from './materials';
import { spruce } from './spruce';
import { ICE, RINK, RINK_GATE, RINK_MATS, SPOTS, ground } from './plan';
import { BARREL_LAMP } from './fires';

/**
 * Kungsträdgården's rink (design 3.2, 3.5): 28 x 52 m of ice inside white boards with a red top
 * rail, a gap in the east boards onto rubber mats, the hire hut with its window over the mats,
 * a bench to lace on, the kiosk with hot chocolate, fire barrels, and strings of bulbs across
 * the whole rink from eight masts. People skate round it anticlockwise, a few unsure ones close
 * to the boards; they are only alive while somebody is near enough to see them.
 */

const BOARD_H = 1.1;
const ICE_Y = 0.02;

export interface Rink {
  ice: Ice;
  /** The ice mesh, for the stories (the trail marks on it). */
  surface: Mesh;
  skaters: Skaters;
}

/** The rink's surface: one quad grid over the ice, uv in metres. */
function iceGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  const y = ground(0, (ICE.z0 + ICE.z1) / 2) + ICE_Y;
  const pos = [ICE.x0, y, ICE.z0, ICE.x0, y, ICE.z1, ICE.x1, y, ICE.z0, ICE.x1, y, ICE.z0, ICE.x0, y, ICE.z1, ICE.x1, y, ICE.z1];
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 1, 0]).flat(), 3));
  g.setAttribute('uv', new Float32BufferAttribute([ICE.x0, ICE.z0, ICE.x0, ICE.z1, ICE.x1, ICE.z0, ICE.x1, ICE.z0, ICE.x0, ICE.z1, ICE.x1, ICE.z1], 2));
  return g;
}

export function buildRink(b: OpenBuild, batch: Batch, trail: Trail): Rink {
  const { own, scene } = b;
  const iceY = ground(0, (ICE.z0 + ICE.z1) / 2) + ICE_Y;
  const surface = new Mesh(own.add(iceGeometry()), own.add(iceMaterial({ trail, worn: 0.45, clear: 0x55687a, milky: 0xc4d0dc })));
  surface.receiveShadow = true;
  surface.name = 'sth rink ice';
  scene.add(surface);

  const F = new Frame(batch, 0, 0, 0, 0);
  // ---- the boards: white panels, a red rail, rounded corners, advertising panels in places.
  const y0 = ground(0, -168);
  const corner = 5;
  const outline: [number, number][] = [];
  const arc = (cx: number, cz: number, a0: number): void => {
    for (let k = 0; k <= 6; k++) {
      const a = a0 + (k / 6) * (Math.PI / 2);
      outline.push([cx + Math.cos(a) * corner, cz + Math.sin(a) * corner]);
    }
  };
  arc(RINK.x1 - corner, RINK.z1 - corner, 0);
  arc(RINK.x0 + corner, RINK.z1 - corner, Math.PI / 2);
  arc(RINK.x0 + corner, RINK.z0 + corner, Math.PI);
  arc(RINK.x1 - corner, RINK.z0 + corner, Math.PI * 1.5);
  const gate = { z0: RINK_GATE.z - 1.2, z1: RINK_GATE.z + 1.2 };
  const r = rng(808);
  for (let i = 0; i < outline.length; i++) {
    const [ax, az] = outline[i];
    const [bx, bz] = outline[(i + 1) % outline.length];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / 2.4));
    for (let k = 0; k < n; k++) {
      const x0 = ax + ((bx - ax) * k) / n;
      const z0 = az + ((bz - az) * k) / n;
      const x1 = ax + ((bx - ax) * (k + 1)) / n;
      const z1 = az + ((bz - az) * (k + 1)) / n;
      const mx = (x0 + x1) / 2;
      const mz = (z0 + z1) / 2;
      if (mx > RINK.x1 - 0.3 && mz > gate.z0 && mz < gate.z1) continue;
      const seg = Math.hypot(x1 - x0, z1 - z0) + 0.02;
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      F.box('paint', mx, y0 + BOARD_H / 2, mz, 0.08, BOARD_H, seg, 0xeef0f0, yaw);
      F.box('paint', mx, y0 + BOARD_H + 0.03, mz, 0.16, 0.06, seg, 0xb8282a, yaw);
      F.box('snow', mx, y0 + BOARD_H + 0.075, mz, 0.12, 0.03, seg, 0xffffff, yaw);
      F.box('paint', mx, y0 + 0.1, mz, 0.1, 0.2, seg, 0xf2d24a, yaw);
      if (r() < 0.3 && seg > 2) {
        // A sponsor's panel outside: plain colour blocks, no words.
        const nx = Math.cos(yaw);
        const nz = -Math.sin(yaw);
        const side = (mx * nx + (mz + 168) * nz) > 0 ? 1 : -1;
        F.box('paint', mx + nx * 0.05 * side, y0 + 0.6, mz + nz * 0.05 * side, 0.01, 0.5, seg * 0.8, [0x2b5d8a, 0xe2b13c, 0x3f5a3a, 0xc8372d][Math.floor(r() * 4)], yaw);
      }
      b.world.box(`board-${i}-${k}`, mx, mz, Math.abs(Math.sin(yaw)) * seg + 0.15, Math.abs(Math.cos(yaw)) * seg + 0.15, { y1: 1.2 });
    }
  }
  // Gate posts.
  for (const z of [gate.z0, gate.z1]) F.box('paint', RINK.x1, y0 + 0.7, z, 0.14, 1.4, 0.14, 0xb8282a);

  // ---- duckboards from the gate to the hire hut: dark wooden slats across the way, on runners.
  const mz = (RINK_MATS.z0 + RINK_MATS.z1) / 2;
  const md = RINK_MATS.z1 - RINK_MATS.z0;
  for (const dz of [-md / 2 + 0.3, 0, md / 2 - 0.3]) F.box('goods', (RINK_MATS.x0 + RINK_MATS.x1) / 2, y0 + 0.02, mz + dz, RINK_MATS.x1 - RINK_MATS.x0, 0.04, 0.08, 0x1e150e);
  F.batch.small(64, () => {
    for (let x = RINK_MATS.x0 + 0.09; x < RINK_MATS.x1 - 0.05; x += 0.17) F.box('goods', x, y0 + 0.05, mz, 0.13, 0.03, md - 0.06, r() < 0.5 ? 0x3a271a : 0x2e1f15);
  });

  // ---- the hire hut: a wooden room seen through its open hatch toward the mats (west), shelves
  // of skates in pairs inside, the counter, and pairs hung by their laces under the sign.
  const hx = SPOTS.hireWindow.x + 2.2;
  const hz = SPOTS.hireWindow.z;
  const H = new Frame(batch, hx, ground(hx, hz), hz, -Math.PI / 2);
  const green = 0x2f4a3b;
  // Walls with the hatch cut out of the front, a plank floor, a panelled inside.
  H.box('paint', 0, 1.4, -2.05, 6, 2.8, 0.1, green);
  for (const sx of [-1, 1]) H.box('paint', sx * 2.95, 1.4, 0, 0.1, 2.8, 4.2, green);
  H.box('paint', 0, 0.5, 2.05, 6, 1.0, 0.1, green);
  H.box('paint', 0, 2.5, 2.05, 6, 0.6, 0.1, green);
  for (const sx of [-1, 1]) H.box('paint', sx * 2.1, 1.6, 2.05, 1.8, 1.2, 0.1, green);
  H.box('wood', 0, 0.03, 0, 5.8, 0.06, 4.0, 0x4a3324);
  H.box('wood', 0, 1.4, -1.99, 5.8, 2.7, 0.02, 0x7a5636);
  for (const sx of [-1, 1]) H.box('wood', sx * 2.89, 1.4, 0, 0.02, 2.7, 4.0, 0x7a5636);
  H.box('glow', 0, 2.72, 0, 3.6, 0.04, 2.6, 0xffc88a);
  // Trim round the hatch.
  H.box('paint', 0, 2.22, 2.12, 2.7, 0.06, 0.06, 0xe8dcc0);
  for (const sx of [-1, 1]) H.box('paint', sx * 1.22, 1.6, 2.12, 0.06, 1.2, 0.06, 0xe8dcc0);
  H.box('goods', 0, 0.98, 2.2, 2.6, 0.06, 0.55, 0x6b4a32);
  // The sign board over the hatch: dark green with a cream line, not a white sheet under the lamp.
  H.box('paint', 0, 2.55, 2.35, 3.2, 0.5, 0.06, 0x24382e);
  H.box('paint', 0, 2.55, 2.385, 2.9, 0.06, 0.02, 0xe8dcc0);
  // A row of bulbs along the eaves, and the awning's snow.
  for (let i = 0; i < 13; i++) H.box('glow', -3 + i * 0.5, 2.74, 2.62, 0.07, 0.09, 0.07, i % 4 === 0 ? 0xfff0d0 : 0xffc070);
  H.quad('roof', [-3.3, 2.8, 2.6], [3.3, 2.8, 2.6], [3.3, 3.6, 0], [-3.3, 3.6, 0], INK.roof);
  H.quad('roof', [3.3, 2.8, -2.6], [-3.3, 2.8, -2.6], [-3.3, 3.6, 0], [3.3, 3.6, 0], INK.roof);
  H.quad('snow', [-3.25, 2.86, 2.5], [3.25, 2.86, 2.5], [3.25, 3.66, 0], [-3.25, 3.66, 0], 0xffffff);
  H.quad('snow', [3.25, 2.86, -2.5], [-3.25, 2.86, -2.5], [-3.25, 3.66, 0], [3.25, 3.66, 0], 0xffffff);
  for (const sx of [-1, 1]) H.tri('paint', [sx * 3, 2.8, sx > 0 ? 2.1 : -2.1], [sx * 3, 2.8, sx > 0 ? -2.1 : 2.1], [sx * 3, 3.6, 0], green);
  /** A hire skate standing on (x, y, z) of the hut, toe toward +z turned by `turn`: boot, tongue, laces, steel blade. */
  const skate = (x: number, y: number, z: number, turn: number, boot: number): void => {
    const c = Math.cos(turn);
    const sn = Math.sin(turn);
    const at = (lz: number): [number, number] => [x + sn * lz, z + c * lz];
    const [bx2, bz2] = at(-0.03);
    const [fx, fz] = at(0.05);
    H.box('goods', bx2, y + 0.2, bz2, 0.08, 0.2, 0.11, boot, turn);
    H.box('goods', fx, y + 0.09, fz, 0.08, 0.075, 0.22, boot, turn);
    H.box('goods', fx, y + 0.13, fz, 0.05, 0.02, 0.14, 0xe8e0d0, turn);
    H.box('iron', fx, y + 0.025, fz, 0.012, 0.045, 0.29, 0xc8ccd0, turn);
  };
  H.batch.small(40, () => {
    // Shelves on the back wall and both ends, pairs of skates in rows by size, a size card on each shelf's edge.
    for (const y of [0.55, 1.05, 1.55, 2.05]) {
      H.box('wood', 0, y, -1.8, 5.6, 0.04, 0.36, 0x5a3e28);
      for (let x = -2.6; x < 2.6; x += 0.3) { skate(x - 0.05, y + 0.02, -1.78, 0, r() < 0.2 ? 0xe8e4dc : 0x18181a); skate(x + 0.05, y + 0.02, -1.78, 0, r() < 0.2 ? 0xe8e4dc : 0x18181a); }
      for (let x = -2.4; x < 2.6; x += 1.2) H.box('paint', x, y - 0.03, -1.615, 0.12, 0.06, 0.01, 0xf2ead8);
      for (const sx of [-1, 1]) {
        H.box('wood', sx * 2.72, y, 0, 0.36, 0.04, 3.4, 0x5a3e28);
        for (let z = -1.4; z < 1.5; z += 0.32) { skate(sx * 2.7, y + 0.02, z - 0.05, sx * -Math.PI / 2, 0x18181a); skate(sx * 2.7, y + 0.02, z + 0.05, sx * -Math.PI / 2, 0x18181a); }
      }
    }
    // A pair waiting on the counter, a till, a box of guards; a bench and a sharpening wheel inside.
    skate(-0.35, 1.01, 2.1, Math.PI / 2, 0x18181a);
    skate(-0.35, 1.01, 2.25, Math.PI / 2, 0x18181a);
    H.box('goods', 0.6, 1.08, 2.15, 0.3, 0.14, 0.24, 0x2b2b2e);
    H.box('goods', 0.95, 1.05, 2.2, 0.24, 0.08, 0.18, 0xc8372d);
    H.box('wood', 1.6, 0.45, 0.2, 1.6, 0.06, 0.4, 0x5a3e28);
    H.cylinder('iron', -1.8, 0.8, 0.4, 0.18, 0.05, 0x8a8c90, 12);
    H.box('iron', -1.8, 0.4, 0.4, 0.3, 0.8, 0.3, 0x3a3c3e);
    // Outside, under the board, pairs hung by their laces from a rail.
    H.box('iron', 0, 2.24, 2.3, 2.5, 0.03, 0.03, 0x2a2b2d);
    for (let i = 0; i < 7; i++) {
      const x = -1.05 + i * 0.35;
      const boot = i % 3 ? 0x18181a : 0xe8e4dc;
      for (const o of [-0.05, 0.05]) {
        H.box('goods', x + o, 2.12, 2.3, 0.006, 0.2, 0.006, 0xd8d0c0);
        H.box('goods', x + o, 1.93, 2.3, 0.07, 0.18, 0.1, boot);
        H.box('goods', x + o, 1.81, 2.36, 0.07, 0.07, 0.2, boot);
        H.box('iron', x + o, 1.76, 2.36, 0.012, 0.04, 0.27, 0xc8ccd0);
      }
    }
  });
  b.lamps.push({ at: new Vector3(hx, ground(hx, hz) + 2.4, hz), color: 0xffd09a, power: 3, reach: 4, glow: false });
  b.world.box('hire-hut', hx, hz, 4.2, 6, { y1: ground(hx, hz) + 3, camera: true });
  b.lamps.push({ at: new Vector3(SPOTS.hireWindow.x - 0.6, ground(hx, hz) + 2.3, hz), color: 0xffc88a, power: 3.4, reach: 8 });
  // The lacing bench.
  const bx = SPOTS.hireBench.x;
  const bz = SPOTS.hireBench.z;
  const by = ground(bx, bz);
  F.box('wood', bx, by + 0.45, bz, 0.45, 0.06, 2.0, 0x5a3e2a);
  for (const dz of [-0.8, 0.8]) F.box('iron', bx, by + 0.22, bz + dz, 0.42, 0.44, 0.06, INK.iron);
  b.world.box('hire-bench', bx, bz, 0.5, 2.0, { y1: 0.5 });

  // ---- the kiosk, open on its south side.
  const K = new Frame(batch, SPOTS.kiosk.x + 1.6, ground(SPOTS.kiosk.x, SPOTS.kiosk.z), SPOTS.kiosk.z, -Math.PI / 2);
  K.box('paint', 0, 1.3, 0, 3.4, 2.6, 2.6, 0x8e2a22, 0, 1);
  // The hatch: a warm room seen in depth behind it, not a bare glowing sheet.
  K.face('glass', -1.3, 1.0, 1.3, 2.1, 1.31, [0.52, 2.6 / 4, 1.1 / 4], false, [[0, 0], [2.6, 0], [2.6, 1.1], [0, 1.1]]);
  K.box('paint', 0, 2.3, 1.34, 3.0, 0.34, 0.05, 0x24382e);
  K.box('paint', 0, 2.3, 1.37, 2.7, 0.05, 0.02, 0xe8dcc0);
  for (let i = 0; i < 8; i++) K.box('glow', -1.6 + i * 0.46, 2.56, 1.82, 0.07, 0.09, 0.07, i % 3 === 0 ? 0xfff0d0 : 0xffc070);
  K.box('wood', 0, 1.02, 1.5, 3.2, 0.06, 0.4, 0x6b4a32);
  K.box('paint', 0, 2.75, 1.0, 3.8, 0.3, 1.6, INK.roof);
  K.box('snow', 0, 2.92, 1.0, 3.7, 0.06, 1.5, 0xffffff);
  K.batch.small(40, () => { for (let i = 0; i < 8; i++) K.cylinder('goods', -1.2 + i * 0.3, 1.05, 1.45, 0.045, 0.1, i % 2 ? 0xf2f2f2 : 0xc8372d, 6); });
  b.world.box('kiosk', SPOTS.kiosk.x + 1.6, SPOTS.kiosk.z, 2.6, 3.4, { y1: ground(SPOTS.kiosk.x, SPOTS.kiosk.z) + 3, camera: true });
  b.lamps.push({ at: new Vector3(SPOTS.kiosk.x - 0.4, ground(SPOTS.kiosk.x, SPOTS.kiosk.z) + 2.2, SPOTS.kiosk.z), color: 0xffb46b, power: 4, reach: 7 });

  // ---- fire barrels by the rink.
  for (const p of [SPOTS.rinkBarrel, SPOTS.rinkEdgeBarrel]) {
    const gy = ground(p.x, p.z);
    F.cylinder('iron', p.x, gy, p.z, 0.32, 0.9, 0x2b2522, 10);
    F.cylinder('glow', p.x, gy + 0.6, p.z, 0.28, 0.3, 0xff7a2a, 10);
    b.lamps.push({ at: new Vector3(p.x, gy + BARREL_LAMP.over, p.z), color: BARREL_LAMP.color, power: BARREL_LAMP.power, reach: BARREL_LAMP.reach });
    b.world.post(`rink-barrel-${p.x}`, p.x, p.z, 0.4, 1);
  }

  // ---- masts and strings of bulbs over the ice, crossing from side to side.
  const masts: [number, number][] = [];
  for (const z of [-190, -177, -164, -151]) { masts.push([RINK.x0 - 0.8, z]); masts.push([RINK.x1 + 0.8, z]); }
  for (const [x, z] of masts) {
    const gy = ground(x, z);
    F.cylinder('iron', x, gy, z, 0.08, 7.2, 0x2a2b2d, 6, 0.06);
    b.world.post(`mast-${x}-${z}`, x, z, 0.12, 7);
  }
  const strand = (ax: number, az: number, bx2: number, bz2: number): void => {
    const len = Math.hypot(bx2 - ax, bz2 - az);
    const n = Math.floor(len / 0.8);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const sag = Math.sin(t * Math.PI) * 1.4;
      F.box('glow', ax + (bx2 - ax) * t, y0 + 7.1 - sag, az + (bz2 - az) * t, 0.08, 0.1, 0.08, i % 5 === 0 ? 0xfff0d0 : 0xffc070);
    }
  };
  for (const z of [-190, -177, -164, -151]) strand(RINK.x0 - 0.8, z, RINK.x1 + 0.8, z);
  for (let k = 0; k < 3; k++) {
    const za = [-190, -177, -164, -151][k];
    const zb = [-190, -177, -164, -151][k + 1];
    strand(RINK.x0 - 0.8, za, RINK.x1 + 0.8, zb);
    strand(RINK.x1 + 0.8, za, RINK.x0 - 0.8, zb);
  }
  // The strings light the ice as a handful of lamps over it.
  for (const z of [-184, -168, -152]) for (const x of [-7, 7]) b.lamps.push({ at: new Vector3(x, y0 + 6, z), color: 0xffd09a, power: 6, reach: 13, glow: false });

  // ---- lit spruces in tubs round the rink: by the gate, the kiosk, and at the corners toward the water.
  const tr = rng(4141);
  for (const [x, z, h] of [[16.4, -163.2, 3.4], [16.4, -172.8, 3.0], [22.5, -146.2, 3.8], [-13.2, -142.8, 4.2], [13.2, -142.8, 4.4], [-13.2, -193.2, 3.6], [13.2, -193.2, 3.6]] as const) {
    const gy = ground(x, z);
    F.cylinder('wood', x, gy, z, 0.42, 0.5, 0x4a3324, 8, 0.36);
    F.cylinder('snow', x, gy + 0.5, z, 0.38, 0.05, 0xffffff, 8, 0.34);
    F.cylinder('wood', x, gy + 0.5, z, 0.07, 0.5, 0x3a2a1e, 5, 0.06);
    spruce(F, x, gy + 0.5, z, { h, seed: 4141 + Math.round(x * 7 + z * 3), bulbs: Math.round(h * 34), star: true, snow: 1, spread: 0.34 });
    void tr;
    b.world.post(`rink-spruce-${x}-${z}`, x, z, 0.5, gy + 2.5);
  }
  b.lamps.push({ at: new Vector3(16.9, y0 + 2.2, -168), color: 0xffc070, power: 3, reach: 7, glow: false });

  const ice: Ice = {
    onIce: (x, z) => x > ICE.x0 && x < ICE.x1 && z > ICE.z0 && z < ICE.z1,
    height: () => iceY,
    boards: b.world,
    onMat: (x, z) => x > RINK_MATS.x0 && x < RINK_MATS.x1 && z > RINK_MATS.z0 && z < RINK_MATS.z1,
  };
  return { ice, surface, skaters: new Skaters(b, ice) };
}

/** Who skates in each stretch: a few at noon, the rink at its fullest from dusk on (design 3.5 asks for twelve with Alva and her friends). */
const SKATERS: Record<string, number> = { 'sth-day': 4, 'sth-blue': 7, 'sth-night': 7 };
const BODIES: readonly CastName[] = ['teen', 'town_a', 'town_b', 'child_a', 'mara', 'passerby', 'town_c', 'child_b', 'tourist'] as CastName[];
// No mittens on the skaters: two more skinned pieces each, and the bridge's view of a full rink is where the frame is tightest.
const WEAR: readonly Garment[][] = [
  ['puffer', 'bobble-beanie', 'skates'], ['coat', 'scarf', 'beanie', 'skates'], ['puffer', 'scarf', 'skates'],
  ['puffer', 'helmet', 'skates'], ['coat', 'scarf', 'bobble-beanie', 'skates'],
];

/** What the camera can see, with room to spare: for hiding people the renderer would draw behind it. */
export class Cull {
  private readonly frustum = new Frustum();
  private readonly m = new Matrix4();
  private readonly ball = new Sphere(new Vector3(), 3);
  update(camera: Camera, margin: number): void {
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.ball.radius = margin;
  }
  sees(p: { x: number; y: number; z: number }): boolean {
    this.ball.center.set(p.x, p.y + 0.9, p.z);
    return this.frustum.intersectsSphere(this.ball);
  }
}

interface Skater { person: Person; motion: SkateMotion; lane: number; speed: number; on: boolean; unsure: boolean; owed: number }

/**
 * The people on the ice. Each has a lane (a distance in from the boards) and goes round it
 * anticlockwise seen from above, steering toward a point a little ahead on its lane. Only
 * those wanted by the stretch are on; all of them sleep while nobody is within 90 m.
 */
export class Skaters {
  private list: Skater[] = [];
  private frame = 0;
  private wanted = 0;
  private ready: Promise<void> | null = null;
  private readonly world: CollisionWorld;
  private readonly ice: Ice;

  constructor(private readonly b: OpenBuild, ice: Ice) {
    // Skaters keep to the boards only; they never meet the town's blockers.
    this.world = new CollisionWorld({ x0: RINK.x0 - 2, x1: RINK.x1 + 2, z0: RINK.z0 - 2, z1: RINK.z1 + 2 });
    this.ice = { ...ice, boards: { resolve: (p, r) => { p.x = Math.min(Math.max(p.x, ICE.x0 + r), ICE.x1 - r); p.z = Math.min(Math.max(p.z, ICE.z0 + r), ICE.z1 - r); } } };
  }

  /** Make them (once), dressed for the cold. */
  load(marks: Marks): Promise<void> {
    this.ready ??= (async () => {
      const wardrobe = new Wardrobe(this.b.kit, this.b.own);
      const r = rng(5512);
      const most = Math.max(...Object.values(SKATERS));
      for (let i = 0; i < Math.min(most, BODIES.length); i++) {
        const person = await this.b.cast.person(BODIES[i]);
        person.ground = () => this.ice.height?.(0, 0) ?? 0;
        const walker = new Walker(person, this.world);
        let lift = 0;
        try {
          const d = await wardrobe.dress(person, { wear: WEAR[i % WEAR.length], colour: { puffer: [0xc8372d, 0x23395a, 0x2f4a3b, 0xe8e0d0, 0x3a3a3a][i % 5], coat: [0x3a2a24, 0x23395a, 0x6b2e22, 0x4a4a4e][i % 4], scarf: [0xe2b13c, 0xc8372d, 0xe8e0d0, 0x2b5d8a][i % 4], beanie: [0x2b5d8a, 0xc8372d, 0x3f5a3a][i % 3], 'bobble-beanie': [0xe8e0d0, 0xe2b13c, 0x8a2a3a][i % 3], mittens: [0x1a1a1a, 0xc8372d, 0x2b5d8a][i % 3], helmet: [0x2b5d8a, 0xc8372d][i % 2] } });
          lift = d.lift;
        } catch { /* clothes are another builder's; a bare skater still skates */ }
        const motion = new SkateMotion({ person, walker }, this.ice, { blade: lift, marks });
        person.object.visible = false;
        person.object.traverse((o) => { if ((o as Mesh).isMesh) (o as Mesh).castShadow = false; });
        this.b.scene.add(person.object);
        this.list.push({ person, motion, lane: 1.6 + r() * 7.5, speed: 0, on: false, unsure: i === 3 || i === 6, owed: 0 });
      }
    })();
    return this.ready;
  }

  begin(beat: string): void {
    this.wanted = SKATERS[beat] ?? 0;
    const r = rng(beat.length * 31 + 7);
    this.list.forEach((s, i) => {
      s.motion.release();
      s.on = i < this.wanted;
      s.person.object.visible = false;
      if (!s.on) return;
      const t = r() * Math.PI * 2;
      const [x, z] = this.onLane(s.lane, t);
      s.person.place(x, z, t + Math.PI);
      s.person.update(1 / 60);
      s.motion.begin();
      s.motion.sure = s.unsure ? 0.1 : 1;
    });
  }

  /** A point on a skater's lane: a rounded rectangle `lane` in from the boards, by angle about the middle. */
  private onLane(lane: number, a: number): [number, number] {
    const cx = (ICE.x0 + ICE.x1) / 2;
    const cz = (ICE.z0 + ICE.z1) / 2;
    const hx = (ICE.x1 - ICE.x0) / 2 - lane;
    const hz = (ICE.z1 - ICE.z0) / 2 - lane;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const k = 1 / Math.max(Math.abs(c) / hx, Math.abs(s) / hz);
    return [cx + c * Math.min(k, Math.hypot(hx, hz)), cz + s * Math.min(k, Math.hypot(hx, hz))];
  }

  update(dt: number, camera: Camera | Object3D, players: readonly { x: number; z: number }[], cull: Cull | null = null): void {
    const cam = camera.position;
    const near = Math.hypot(cam.x, cam.z + 168) < 75;
    const cx = (ICE.x0 + ICE.x1) / 2;
    const cz = (ICE.z0 + ICE.z1) / 2;
    this.frame++;
    for (const [i, s] of this.list.entries()) {
      if (!s.on) continue;
      s.person.object.visible = near;
      if (!near) continue;
      const p = s.motion.spot;
      // Out of the picture: she skates on, unseen and undrawn.
      if (cull && !cull.sees(s.person.position)) s.person.object.visible = false;
      // Past 30 m from the eye a skater moves every second frame, half of them on each: the
      // stride is the same, the cost half.
      s.owed += dt;
      if (Math.hypot(p.x - cam.x, p.z - cam.z) > 30 && (this.frame + i) % 2 === 1) continue;
      const step = Math.min(s.owed, 0.1);
      s.owed = 0;
      // Anticlockwise seen from above (+x east, +z south): the angle about the middle goes down.
      const a = Math.atan2(p.z - cz, p.x - cx) - 0.35;
      const [tx, tz] = this.onLane(s.lane, a);
      let dx = tx - p.x;
      let dz = tz - p.z;
      const l0 = Math.hypot(dx, dz) || 1;
      dx /= l0;
      dz /= l0;
      // Give the player (and whoever a story has on the ice) room: look ahead along the heading,
      // swerve to pass wide of anyone in the way, and plough to a stop when that is not enough.
      // A soft push away within three metres was all there was, and a skater at speed still ran
      // into Saga while she stood talking to Alva.
      const hx = Math.sin(s.motion.heading);
      const hz = Math.cos(s.motion.heading);
      const reach = 2.5 + s.motion.speed * 1.8;
      let brake = false;
      const clear = (q: { x: number; z: number }): void => {
        const ox = q.x - p.x;
        const oz = q.z - p.z;
        const d = Math.hypot(ox, oz);
        if (d < 0.01) return;
        if (d < 3.2) { dx -= (ox / d) * (3.2 - d) * 0.8; dz -= (oz / d) * (3.2 - d) * 0.8; }
        const ahead = ox * hx + oz * hz;
        const side = ox * hz - oz * hx;
        if (ahead < -0.3 || ahead > reach || Math.abs(side) > 2.4) return;
        // Pass on the side away from them, harder the nearer and the more in line.
        const k = (2.4 - Math.abs(side)) * (1.4 - ahead / reach);
        const away = side >= 0 ? -1 : 1;
        dx += hz * away * k;
        dz -= hx * away * k;
        if (ahead < 1.2 + s.motion.speed * 0.7 && Math.abs(side) < 1.3) brake = true;
      };
      for (const q of players) clear(q);
      for (const f of this.kept.values()) for (const q of f()) clear(q);
      const l = Math.hypot(dx, dz) || 1;
      if (brake && s.motion.speed > 0.6) s.motion.steer(-hx, -hz, false, step);
      else s.motion.steer(dx / l, dz / l, false, step);
      s.person.update(step);
    }
  }

  /** Others on the ice the skaters keep clear of, by story id (Alva and her friends). */
  private readonly kept = new Map<string, () => readonly { x: number; z: number }[]>();
  /** A story's people on the ice, for the skaters to give room to; null to forget them. */
  keep(id: string, who: (() => readonly { x: number; z: number }[]) | null): void {
    if (who) this.kept.set(id, who); else this.kept.delete(id);
  }

  /** Everyone on the ice now, for the player's collisions. */
  around(): { x: number; z: number }[] {
    return this.list.filter((s) => s.on).map((s) => ({ x: s.motion.spot.x, z: s.motion.spot.z }));
  }
}

export { BOARD_H };
