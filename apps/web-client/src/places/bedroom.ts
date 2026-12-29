import {
  Color, CylinderGeometry, DoubleSide, Euler, Group, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, PointLight, Quaternion, Scene, SpotLight, Vector3, type Texture,
} from 'three';
import { smooth } from '../character/clips';
import { grip, Item } from '../play/item';
import { rainGlass } from '../render/rain-glass';
import { actor, curtain, door, floor, freeze, palmAt, pose, surfaceY, wall, windowFrame } from '../world/build';
import { drape } from '../world/cloth';
import { CollisionWorld } from '../world/collision';
import { at, plain, slab } from '../world/kit';
import { portrait } from '../world/portrait';
import { cord, mug as makeMug, painted, phone as makePhone, photograph as makePhotograph, pillow, rod, seeded } from '../world/models';
import { BEDROOM } from '../story/text';
import type { Hotspot, Place, PlaceBuilder } from './place';

/**
 * The phone once the message is no longer waiting: answered either way, or left for now.
 * (These belong with BEDROOM.spots in story/text.ts; kept here until they move.)
 */
const PHONE_AFTER = {
  honest: { prompt: 'Look at the phone again', line: 'The honest answer sits under the question now. Sent.' },
  fine: { prompt: 'Look at the phone again', line: '“I’m fine” sits under the question now. Sent.' },
  open: { prompt: 'Look at the phone again', line: 'The question is still there. Nothing has been sent, and it can wait until morning.' },
};

const [W, D, H] = [5.6, 4.6, 2.7];

export const buildBedroom: PlaceBuilder = async ({ kit, cast, time, stage }) => {
  const scene = new Scene();
  scene.background = new Color(0x05070c);
  const fixed = new Group();
  scene.add(fixed);
  const world = new CollisionWorld({ x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 });

  const [boards, plaster, oak, linen, sheet, wool, teddy] = await Promise.all([
    kit.surface('wood_floor_worn', { size: 1.6, color: 0xb9a08c }),
    kit.surface('painted_plaster_wall', { size: 2.2, color: 0xa9b5ae, grey: true, normal: 0.7 }),
    kit.surface('oak_veneer_01', { size: 1.1, color: 0xc9a27c }),
    kit.surface('rough_linen', { size: 0.5, color: 0xd9d2c4, grey: true }),
    kit.surface('rough_linen', { size: 0.4, color: 0xe8e4dc, grey: true, normal: 0.5 }),
    kit.surface('poly_wool_herringbone', { size: 0.45, color: 0xa4553c, grey: true }),
    kit.surface('curly_teddy_natural', { size: 0.7, color: 0xc9b8a0 }),
  ]);
  const trim = plain(0xcfc9bd, 0.55);
  const ceiling = plain(0xc4c2ba, 0.95);

  // Shell. Each wall faces into the room and has real holes, so light shapes itself.
  fixed.add(floor(W + 0.4, D + 0.4, boards));
  const top = floor(W + 0.4, D + 0.4, ceiling);
  top.position.y = H + 0.1;
  fixed.add(top);
  const WIN = { z: 0.45, y: 0.88, w: 1.7, h: 1.4 };
  const DOOR = { x: 1.35, w: 0.88, h: 2.06 };
  fixed.add(at(wall(W + 0.28, H, [], plaster), 0, 0, -D / 2, 0));
  fixed.add(at(wall(W + 0.28, H, [{ x: -DOOR.x, y: 0, w: DOOR.w, h: DOOR.h }], plaster), 0, 0, D / 2, Math.PI));
  fixed.add(at(wall(D, H, [], plaster), -W / 2, 0, 0, Math.PI / 2));
  fixed.add(at(wall(D, H, [{ x: WIN.z, y: WIN.y, w: WIN.w, h: WIN.h }], plaster, 0.24), W / 2, 0, 0, -Math.PI / 2));
  for (const [len, x, z, yaw] of [[W, 0, -D / 2, 0], [D, -W / 2, 0, Math.PI / 2], [D, W / 2, 0, -Math.PI / 2], [3.65, -0.975, D / 2, Math.PI], [0.95, 2.3, D / 2, Math.PI]]) {
    const s = slab(len, 0.12, 0.016, trim, 0.004);
    s.geometry.translate(0, 0.06, 0.008);
    fixed.add(at(s, x, 0, z, yaw));
  }
  world.box('wall-n', 0, -D / 2 - 0.1, W + 1, 0.2, { y1: H, camera: true });
  world.box('wall-s', 0, D / 2 + 0.1, W + 1, 0.2, { y1: H, camera: true });
  world.box('wall-w', -W / 2 - 0.1, 0, 0.2, D + 1, { y1: H, camera: true });
  world.box('wall-e', W / 2 + 0.1, 0, 0.2, D + 1, { y1: H, camera: true });
  world.box('ceiling', 0, 0, W + 1, D + 1, { y0: H - 0.05, y1: H + 0.2, camera: true }).enabled = true;
  // The ceiling only stops the camera, never the body.
  const lid = world.blockers.pop()!;
  const ceilingCast = world.castCamera.bind(world);
  world.castCamera = (ox, oy, oz, dx, dy, dz, max, pad) => {
    const d = ceilingCast(ox, oy, oz, dx, dy, dz, max, pad);
    return dy > 1e-4 ? Math.min(d, Math.max(0, (lid.y0 - pad - oy) / dy)) : d;
  };

  // Window with rain running down it.
  const glass = rainGlass({ size: [WIN.w, WIN.h], sky: 0x060d1e, horizon: 0x1c2f52, lights: [0xffa552, 0x8fbcff], brightness: 1.5 });
  const pane = new Mesh(new PlaneGeometry(WIN.w, WIN.h), glass);
  const winAt = new Vector3(W / 2, WIN.y + WIN.h / 2, WIN.z);
  scene.add(at(pane, winAt.x + 0.1, winAt.y, winAt.z, -Math.PI / 2));
  fixed.add(at(windowFrame(WIN.w, WIN.h, trim, { columns: 2, rows: [WIN.h / 2 - 0.42] }), winAt.x + 0.08, winAt.y, winAt.z, -Math.PI / 2));
  fixed.add(at(slab(0.26, 0.035, WIN.w + 0.16, trim), W / 2 + 0.02, WIN.y - 0.018, WIN.z));
  const brass = plain(0x8d744a, 0.35, 1);
  const pole = rod(0.011, WIN.w + 0.9, brass);
  pole.rotation.x = Math.PI / 2;
  fixed.add(at(pole, W / 2 - 0.09, WIN.y + WIN.h + 0.16, WIN.z));
  for (const side of [-1, 1]) {
    const c = curtain(0.42, WIN.y + WIN.h + 0.12, 5, linen, side * 2 + 3);
    fixed.add(at(c, W / 2 - 0.09, WIN.y + WIN.h + 0.15, WIN.z + side * (WIN.w / 2 + 0.17), -Math.PI / 2));
  }
  // Curtains and radiator stand off the wall; neither the body nor the camera goes inside them.
  world.box('curtains', W / 2 - 0.09, WIN.z, 0.18, WIN.w + 0.95, { y1: H, camera: true });
  // Radiator under the sill.
  const iron = plain(0xb9b6ac, 0.5, 0.1);
  for (let i = 0; i < 13; i++) fixed.add(at(slab(0.075, 0.56, 0.062, iron, 0.02), W / 2 - 0.085, 0.4, WIN.z - 0.48 + i * 0.08));
  for (const y of [0.17, 0.62]) { const pipe = rod(0.016, 1.1, iron); pipe.rotation.x = Math.PI / 2; fixed.add(at(pipe, W / 2 - 0.085, y, WIN.z)); }

  const way = door(DOOR.w, DOOR.h, trim, trim);
  way.group.position.set(DOOR.x, 0, D / 2);
  way.group.rotation.y = Math.PI;
  scene.add(way.group);
  // A dim hallway behind the door, so opening it shows somewhere to go.
  const hall = new Group();
  hall.add(at(floor(1.6, 1.6, boards), 0, 0, 0.94), at(wall(1.6, 2.4, [], plaster), 0, 0, 1.7, Math.PI));
  hall.add(at(wall(1.6, 2.4, [], plaster), -0.8, 0, 0.94, Math.PI / 2), at(wall(1.6, 2.4, [], plaster), 0.8, 0, 0.94, -Math.PI / 2));
  fixed.add(at(hall, DOOR.x, 0, D / 2));

  // Bed.
  const BED = { x0: -W / 2 + 0.06, x1: -0.72, z: -1.02, w: 1.5 };
  const bedX = (BED.x0 + BED.x1) / 2;
  const bedL = BED.x1 - BED.x0;
  fixed.add(at(slab(bedL, 0.09, BED.w + 0.06, oak, 0.012), bedX, 0.25, BED.z));
  fixed.add(at(slab(0.05, 0.78, BED.w + 0.12, oak, 0.014), BED.x0 - 0.012, 0.6, BED.z));
  for (const sx of [BED.x0 + 0.1, BED.x1 - 0.1]) for (const sz of [-1, 1]) fixed.add(at(slab(0.06, 0.22, 0.06, oak), sx, 0.11, BED.z + sz * (BED.w / 2 - 0.08)));
  fixed.add(at(slab(bedL - 0.06, 0.2, BED.w, sheet, 0.06), bedX, 0.39, BED.z));
  const mattress = { x0: BED.x0 + 0.03, x1: BED.x1 - 0.03, y1: 0.49, z0: BED.z - BED.w / 2, z1: BED.z + BED.w / 2 };
  // The far side is untouched; the near side is thrown back and still rumpled.
  const cover = drape({
    width: 1.7, depth: 2.25, nx: 62, nz: 82, seed: 9, steps: 210, thickness: 0.024, friction: 0.55,
    solids: [mattress],
    start: (u, v) => {
      // v runs from the wall side to the open side. The open side starts bunched up and folded back.
      const thrown = smooth((v - 0.42) / 0.5);
      const from = BED.x0 + 0.5 + thrown * 0.55;
      const x = from + u * (BED.x1 + 0.16 - from);
      const wave = Math.sin(u * 34 + v * 6) * 0.045 * thrown + Math.sin(u * 13 + v * 9) * 0.035 * thrown;
      return [x, 0.6 + wave + thrown * 0.12 * (1 - u), BED.z - 1.05 + v * 2.05 + Math.sin(u * 9) * 0.05 * thrown];
    },
  }, wool);
  // A sleepless night: ridges radiating from where someone lay, only on the open side.
  {
    const p = cover.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const on = smooth((p.getY(i) - 0.46) / 0.05) * smooth((z - (BED.z - 0.12)) / 0.3) * smooth((BED.z + BED.w / 2 + 0.02 - z) / 0.12);
      if (on <= 0) continue;
      const dx = x + 1.55;
      const dz = z - (BED.z + 0.36);
      const turn = Math.atan2(dz, dx);
      const r = Math.hypot(dx, dz * 1.3);
      const ridge = (k: number, o: number): number => Math.pow(1 - Math.abs(Math.sin(turn * k + o + r * 2.2)), 2.6);
      const folds = ridge(4, 0.6) * 0.05 + ridge(7.3, 2.1) * 0.026 + ridge(11, 4) * 0.012;
      const hollow = -0.02 * Math.exp(-(dx * dx) / 0.16 - (dz * dz) / 0.05);
      p.setY(i, p.getY(i) + on * (folds * smooth(r / 0.28) + hollow + 0.012));
    }
    cover.geometry.computeVertexNormals();
  }
  scene.add(cover);
  const cushion = (z: number, tilt: number, turn: number, squash = 1): void => {
    const p = pillow(0.46, 0.15 * squash, 0.66, sheet);
    p.position.set(BED.x0 + 0.34, 0.565, z);
    p.rotation.set(0, turn, tilt);
    fixed.add(p);
  };
  cushion(BED.z - 0.37, 0.24, 0.02);
  cushion(BED.z + 0.36, 0.12, -0.16, 0.8);
  world.box('bed', bedX, BED.z, bedL + 0.04, BED.w + 0.1, { y1: 0.62 });

  // Bedside.
  const table = await kit.put(fixed, 'ClassicNightstand_01', -W / 2 + 0.235, 0, 0.13, Math.PI / 2);
  world.box('nightstand', -W / 2 + 0.23, 0.13, 0.46, 0.58, { y1: 0.7 });
  const tableY = surfaceY(table, -W / 2 + 0.25, 0.13);
  const shadeMaterial = new MeshStandardMaterial({ color: 0xe9d2ac, emissive: 0xff9c4a, emissiveIntensity: 1.5, side: DoubleSide, roughness: 0.9 });
  const lampAt = new Vector3(-W / 2 + 0.17, tableY, 0.29);
  const base = new Mesh(new CylinderGeometry(0.055, 0.062, 0.018, 32), brass);
  const stem = rod(0.008, 0.26, brass);
  const shade = new Mesh(new CylinderGeometry(0.075, 0.118, 0.17, 40, 1, true), shadeMaterial);
  base.castShadow = true;
  shade.castShadow = false;
  base.position.set(lampAt.x, lampAt.y + 0.009, lampAt.z);
  fixed.add(at(stem, lampAt.x, lampAt.y + 0.14, lampAt.z), base);
  scene.add(at(shade, lampAt.x, lampAt.y + 0.31, lampAt.z));
  const bedside = new SpotLight(0xffb070, 13, 6, 1.25, 0.9, 1.6);
  bedside.position.set(lampAt.x + 0.02, lampAt.y + 0.33, lampAt.z);
  bedside.target.position.set(lampAt.x + 0.6, 0, lampAt.z - 0.02);
  const glow = new PointLight(0xffa860, 2.6, 6, 1.7);
  glow.position.set(lampAt.x + 0.03, lampAt.y + 0.46, lampAt.z);
  scene.add(bedside, bedside.target, glow);

  // Desk.
  const desk = await kit.put(fixed, 'metal_office_desk', 1.2, 0, -D / 2 + 0.49);
  const DX = 1.2;
  const deskFront = -D / 2 + 0.49 + 0.46;
  // Worn paint: a glossier top mirrors the lamp as a burnt-out spot next to whatever is on it.
  desk.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const m = (mesh.material as MeshStandardMaterial).clone();
    m.roughnessMap = null;
    m.roughness = 0.62;
    mesh.material = m;
  });
  world.box('desk', DX, -D / 2 + 0.48, 2.02, 0.95, { y1: 0.8 });
  const deskY = surfaceY(desk, 1.0, deskFront - 0.16);
  const lamp = await kit.put(fixed, 'desk_lamp_arm_01', 0.52, deskY, -D / 2 + 0.36, 0.5);
  lamp.position.y = deskY - 0.0;
  const chair = await kit.put(fixed, 'painted_wooden_chair_01', 2.36, 0, -0.92, -2.1);
  world.box('chair', chair.position.x, chair.position.z, 0.46, 0.5, { yaw: -2.1, y1: 0.9 });
  // Closed laptop, a pencil and a stack of books at the back of the desk.
  const shell = plain(0x8f959c, 0.36, 0.85);
  fixed.add(at(slab(0.31, 0.014, 0.215, shell, 0.006), 1.28, deskY + 0.008, -D / 2 + 0.42, 0.12));
  const pencil = rod(0.0036, 0.17, plain(0xc28b3a, 0.5));
  pencil.rotation.set(0, 0.5, Math.PI / 2);
  fixed.add(at(pencil, 1.27, deskY + 0.004, deskFront - 0.13, 0.5));
  pencil.rotation.z = Math.PI / 2;
  const paper = plain(0xe6dfcf, 0.9);
  const covers = [0x7a3b32, 0x2f4a5a, 0xb48a4a, 0x56644c, 0x3b3340, 0xa66a4a];
  const volume = (x: number, y: number, z: number, w: number, h: number, d: number, yaw: number, i: number): void => {
    const g = new Group();
    const m = plain(covers[i % covers.length], 0.75);
    g.add(at(slab(w, 0.003, d, m, 0.001), 0, 0.0015, 0), at(slab(w, 0.003, d, m, 0.001), 0, h - 0.0015, 0), at(slab(0.004, h, d, m, 0.001), -w / 2 + 0.002, h / 2, 0));
    g.add(at(slab(w - 0.008, h - 0.006, d - 0.008, paper, 0.001), 0.001, h / 2, 0));
    fixed.add(at(g, x, y, z, yaw));
  };
  let stackY = deskY;
  for (const [i, [w, h, d]] of [[0.17, 0.034, 0.24], [0.16, 0.026, 0.23], [0.14, 0.03, 0.2], [0.13, 0.019, 0.19]].entries()) {
    volume(1.88, stackY, -D / 2 + 0.36, w, h, d, 0.2 - i * 0.13, i);
    stackY += h;
  }
  const bulb = new SpotLight(0xffc489, 12, 5, 0.95, 0.9, 1.7);
  bulb.position.set(0.72, deskY + 0.62, -D / 2 + 0.5);
  bulb.target.position.set(1.1, deskY, deskFront - 0.2);
  scene.add(bulb, bulb.target);

  // Shelves, chair and the odds and ends of a half-finished move.
  const shelves = await kit.put(fixed, 'wooden_display_shelves_01', -0.35, 0, D / 2 - 0.21, Math.PI / 2);
  world.box('shelves', -0.35, D / 2 - 0.2, 1.1, 0.4, { y1: 1.56 });
  for (const [shelf, n, seed] of [[0.62, 9, 2], [1.02, 6, 5], [1.4, 4, 8]]) {
    const r = seeded(seed);
    const y = surfaceY(shelves, -0.35, D / 2 - 0.24, shelf + 0.3);
    let x = -0.35 - 0.49;
    for (let i = 0; i < n * 3; i++) {
      // Three bays; leave gaps where books have already been packed.
      if (i % n === 0) x = -0.35 - 0.49 + Math.floor(i / n) * 0.335 + (r() > 0.5 ? 0.06 : 0.01);
      if (Math.floor(i / n) === seed % 3) continue;
      if (x > -0.35 - 0.49 + Math.floor(i / n) * 0.335 + 0.25) continue;
      const thick = 0.022 + r() * 0.026;
      const tall = 0.18 + r() * 0.06;
      const b = at(slab(thick, tall, 0.15, plain(covers[Math.floor(r() * 6)], 0.75), 0.003), x + thick / 2, y + tall / 2, D / 2 - 0.22);
      if (i % n === n - 1) { b.rotation.z = -0.22; b.position.x += 0.03; }
      fixed.add(b);
      x += thick + 0.002;
    }
  }
  await kit.put(fixed, 'mid_century_lounge_chair', -2.02, 0, 1.52, 2.45);
  world.box('armchair', -2.05, 1.56, 0.95, 0.95, { yaw: 2.45, y1: 1.1 });
  await kit.put(fixed, 'throw_pillows_01', -2.12, 0.42, 1.6, 2.45, { parts: /pillow02/, scale: 0.8 });
  await kit.put(fixed, 'potted_plant_02', 2.44, 0, 1.98, 0.6, { scale: 0.82 });
  world.post('plant', 2.44, 1.98, 0.22, 0.6);
  await kit.put(fixed, 'hanging_picture_frame_01', -W / 2 + 0.002, 1.62, BED.z - 0.28, Math.PI / 2);
  await kit.put(fixed, 'hanging_picture_frame_02', -W / 2 + 0.002, 1.7, BED.z + 0.46, Math.PI / 2, { scale: 0.8 });
  // Two quiet prints: a shoreline and a study of one leaf.
  const shore = painted(360, 520, (c) => {
    for (const [y, h, f] of [[0, 210, '#c9b79a'], [210, 60, '#a7a79a'], [270, 90, '#5d7580'], [360, 60, '#48606c'], [420, 100, '#b59a75']] as const) { c.fillStyle = f; c.fillRect(0, y, 360, h + 2); }
    c.fillStyle = '#e8cf9f';
    c.beginPath();
    c.arc(248, 172, 34, 0, 7);
    c.fill();
  });
  const leaf = painted(520, 360, (c) => {
    c.fillStyle = '#e6dcc8';
    c.fillRect(0, 0, 520, 360);
    c.strokeStyle = '#4e5f49';
    c.fillStyle = '#7f9172';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(90, 300);
    c.bezierCurveTo(150, 90, 330, 40, 440, 60);
    c.bezierCurveTo(420, 200, 270, 300, 90, 300);
    c.fill();
    c.stroke();
    for (let i = 0; i < 7; i++) { c.beginPath(); c.moveTo(130 + i * 42, 268 - i * 30); c.lineTo(180 + i * 38, 210 - i * 24 + (i % 2) * 40); c.stroke(); }
  });
  const art = (t: Texture, w: number, h: number, y: number, z: number): void => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: t, roughness: 0.7, envMapIntensity: 0.3 }));
    m.receiveShadow = true;
    fixed.add(at(m, -W / 2 + 0.021, y, z, Math.PI / 2));
  };
  art(shore, 0.5, 0.74, 1.62, BED.z - 0.28);
  art(leaf, 0.44, 0.3, 1.7, BED.z + 0.46);
  const rug = slab(2.3, 0.022, 1.55, teddy, 0.01);
  fixed.add(at(rug, 0.95, 0.011, 0.55, 0.04));
  const card = plain(0xa07c55, 0.9);
  const random = seeded(4);
  const box = (x: number, z: number, y: number, w: number, h: number, d: number, yaw: number): void => {
    const b = at(slab(w, h, d, card, 0.004), x, y + h / 2, z, yaw);
    b.add(at(slab(0.05, 0.002, d + 0.002, plain(0xc9b083, 0.5)), 0, h / 2 + 0.0008, 0));
    fixed.add(b);
  };
  box(0.62, D / 2 - 0.28, 0, 0.46, 0.34, 0.36, 0.05 + random() * 0.05);
  box(0.6, D / 2 - 0.27, 0.34, 0.38, 0.26, 0.3, -0.12);
  world.box('boxes', 0.62, D / 2 - 0.27, 0.48, 0.4, { y1: 0.6 });

  // Bench with the open suitcase.
  const BENCH = { x: -0.36, z: -1.02 };
  const bench = await kit.put(fixed, 'painted_wooden_bench', BENCH.x, 0, BENCH.z, Math.PI / 2);
  const benchY = surfaceY(bench, BENCH.x, BENCH.z);
  const luggage = await kit.model('vintage_suitcase', /suitcase_01/);
  luggage.traverse((o) => { if (/_top|_clasp/.test(o.name)) o.rotation.x += 1.85; });
  const caseGroup = new Group();
  luggage.position.x = -0.455;
  const tipped = new Group();
  tipped.rotation.x = -Math.PI / 2;
  tipped.position.y = 0.13;
  tipped.add(luggage);
  caseGroup.add(tipped);
  fixed.add(at(caseGroup, BENCH.x - 0.2, benchY, BENCH.z, -Math.PI / 2));
  world.box('bench', BENCH.x, BENCH.z, 0.5, 1.2, { y1: 0.7 });
  const inside = benchY + 0.03;
  const cloths: [number, number, number, number, number, number][] = [[0.05, 0.2, 0.05, 0.4, 0.26, 0x4a5f73], [0.05, -0.17, 0.045, 0.38, 0.27, 0x8b8474], [0.05, 0.2, 0.04, 0.34, 0.24, 0xa86f55]];
  let pile = inside;
  for (const [i, [x, z, h, w, d, color]] of cloths.entries()) {
    const m = await kit.surface('rough_linen', { size: 0.35, color, grey: true });
    const y = i === 1 ? inside : pile;
    fixed.add(at(slab(w, h, d, m, 0.018), BENCH.x + x, y + h / 2, BENCH.z + z, (i - 1) * 0.05));
    if (i !== 1) pile = y + h;
  }
  const clothY = inside + 0.045;

  // The street light outside, thrown through the glass onto the floor.
  const outside = new SpotLight(0x86aef5, 130, 14, 0.42, 0.5, 1.8);
  outside.position.set(W / 2 + 4.4, 4.4, WIN.z + 1.1);
  outside.target.position.set(0.4, 0.1, 0.1);
  scene.add(outside, outside.target);
  for (const l of [outside, bedside, bulb]) {
    l.castShadow = true;
    l.shadow.mapSize.setScalar(l === outside ? 2048 : 1024);
    l.shadow.camera.near = l === outside ? 2 : 0.08;
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.02;
    l.shadow.radius = l === outside ? 4 : 6;
  }

  // Things Noor can hold.
  const photoSpec = await makePhotograph(kit, portrait(stage.renderer, await cast.person('noor')));
  const phone = makePhone();
  phone.show({ from: 'Maya', message: BEDROOM.message, time: '23:41' });
  // On its stand the phone is taken by the top edge, fingers over the back and the palm above
  // it, so the hand comes down to it from a standing height rather than from below the desk.
  phone.main = grip([0, 0.083, -0.012], [0, -0.35, -1], [0, -1, 0], 'plate', [0, 1, 0.6]);
  // Held from above, the phone is read past the left shoulder: from the right the forearm covers it.
  phone.over = 'L';
  const mugSpec = makeMug();
  const photoAt = pose(-W / 2 + 0.41, tableY, 0.02, new Quaternion().setFromEuler(new Euler(0, Math.PI / 2 - 0.12, 0)));
  // The phone leans on a stand near the front edge, so its edge is free for fingers without leaning over the desk.
  const phoneAt = pose(1.02, deskY + 0.085, deskFront - 0.08, new Quaternion().setFromEuler(new Euler(-0.45, 0, 0)));
  const mugAt = pose(1.56, deskY, deskFront - 0.17, new Quaternion().setFromEuler(new Euler(0, 0.1, 0)));
  const stand = plain(0x2a2c30, 0.4, 0.6);
  const rest = at(slab(0.05, 0.008, 0.07, stand, 0.003), 1.02, deskY + 0.004, deskFront - 0.11);
  const prop = at(slab(0.02, 0.09, 0.006, stand, 0.002), 1.02, deskY + 0.045, deskFront - 0.105);
  prop.rotation.x = -0.45;
  fixed.add(rest, prop);
  fixed.add(cord([[1.02, deskY + 0.006, deskFront - 0.14], [0.98, deskY + 0.004, deskFront - 0.4], [0.9, deskY + 0.004, deskFront - 0.6], [0.86, deskY + 0.004, -D / 2 + 0.03]], 0.0022, 0x1b1c1f));
  const items = new Map<string, Item>();
  for (const [spec, m] of [[photoSpec, photoAt], [phone, phoneAt], [mugSpec, mugAt]] as const) {
    m.decompose(spec.object.position, spec.object.quaternion, spec.object.scale);
    scene.add(spec.object);
    items.set(spec.id, new Item(spec));
  }

  freeze(fixed);

  const noor = actor('noor', await cast.person('noor'), world, time);
  const t = BEDROOM.spots;
  const grabX = -1.45;
  const glassHand = new Vector3(W / 2 + 0.085, 1.36, WIN.z - 0.2);

  const spot = (id: keyof typeof t, h: Omit<Hotspot, 'id' | 'prompt' | 'line' | 'enabled'>): Hotspot => ({ id, prompt: t[id].prompt, line: t[id].line, enabled: true, ...h });
  const centre = (m: Matrix4, up: number): Vector3 => new Vector3().setFromMatrixPosition(m).add(new Vector3(0, up, 0));
  const phoneSpot = spot('phone', { at: centre(phoneAt, 0.02), stand: { x: 0.92, z: deskFront + 0.28, yaw: Math.PI }, item: items.get('phone') });
  /** Once the message has been answered, or left, the phone is no longer waiting. */
  const settle = (after: keyof typeof PHONE_AFTER): void => { phoneSpot.prompt = PHONE_AFTER[after].prompt; phoneSpot.line = PHONE_AFTER[after].line; };
  const hotspots: Hotspot[] = [
    spot('photograph', { at: centre(photoAt, 0.13), stand: { x: -W / 2 + 0.74, z: 0.05, yaw: -Math.PI / 2 }, item: items.get('photograph') }),
    phoneSpot,
    spot('mug', { at: centre(mugAt, 0.05), stand: { x: 1.44, z: deskFront + 0.28, yaw: Math.PI }, item: items.get('mug') }),
    // Only looked at: nothing on an unmade bed is worth bending down to touch.
    spot('bed', {
      at: new Vector3(-1.5, 0.6, BED.z + 0.35), stand: { x: grabX - 0.12, z: BED.z + BED.w / 2 + 0.36, yaw: Math.PI },
      shot: { position: new Vector3(grabX + 0.72, 1.62, BED.z + BED.w / 2 + 0.62), target: new Vector3(grabX - 0.05, 0.68, BED.z + 0.36), fov: 48 },
    }),
    spot('window', {
      at: new Vector3(W / 2, 1.5, WIN.z), stand: { x: W / 2 - 0.5, z: WIN.z, yaw: Math.PI / 2 },
      touch: { side: 'L', palm: () => palmAt(glassHand, new Vector3(0, 1, -0.12), new Vector3(1, 0, 0)), approach: new Vector3(-1, 0, 0), fingers: 'open', seconds: 3.2, sound: 'glass' },
      shot: { position: new Vector3(W / 2 - 1.62, 1.72, WIN.z + 0.92), target: new Vector3(W / 2 - 0.12, 1.42, WIN.z - 0.12), fov: 46 },
    }),
    spot('suitcase', { at: new Vector3(BENCH.x, benchY + 0.16, BENCH.z), stand: { x: BENCH.x + 0.62, z: BENCH.z, yaw: -Math.PI / 2 }, reach: 1.3 }),
  ];
  const inCase = (item: Item): Matrix4 => item.id === 'photograph'
    ? pose(BENCH.x + 0.12, clothY + 0.018, BENCH.z - 0.17, new Quaternion().setFromEuler(new Euler(-Math.PI / 2 + 0.06, 0, 0)).premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)))
    : pose(BENCH.x + 0.13, pile + 0.0, BENCH.z + 0.2, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2 + 0.2));

  const place: Place = {
    id: 'bedroom', scene, world, playerName: 'noor',
    look: { exposure: 1.9, bloom: 0.5, vignette: 0.4, saturation: 0.12, contrast: 0.1 },
    bounce: { min: [-W / 2, 0, -D / 2], max: [W / 2, H, D / 2], probes: [9, 5, 8], bounces: 2, eye: [0.3, 1.4, 0.2], intensity: 1.35 },
    spawn: { x: 0.7, z: 1.05, yaw: -2.2 },
    view: { yaw: -2.0, pitch: 0.2 },
    opening: { from: new Vector3(2.35, 1.9, 1.75), to: new Vector3(1.9, 1.62, 1.5), target: new Vector3(-0.9, 0.75, -0.8), fov: 52 },
    surface: () => 'wood',
    hotspots,
    drops: [{
      id: 'pack', prompt: 'Pack it in the suitcase', accepts: ['photograph', 'mug'], at: new Vector3(BENCH.x, benchY + 0.16, BENCH.z),
      stand: { x: BENCH.x + 0.58, z: BENCH.z, yaw: -Math.PI / 2 }, where: inCase, reach: 1.3,
    }],
    exit: {
      id: 'exit', prompt: BEDROOM.next, line: '', at: new Vector3(DOOR.x, 1.1, D / 2), enabled: true,
      stand: { x: DOOR.x + 0.02, z: D / 2 - 0.48, yaw: 0 },
      act: async (s) => {
        // The handle sits on the left as Noor faces the door.
        const knob = way.group.localToWorld(new Vector3());
        const grip = (): Matrix4 => {
          way.leaf.updateWorldMatrix(true, false);
          const p = way.leaf.localToWorld(new Vector3(DOOR.w - 0.12, 1.052, 0.082));
          const along = new Vector3(1, 0, 0).transformDirection(way.leaf.matrixWorld);
          const face = new Vector3(0, 0, -1).transformDirection(way.leaf.matrixWorld);
          return palmAt(p, along, face);
        };
        const side = noor.person.position.x < way.leaf.localToWorld(knob.set(DOOR.w - 0.12, 1, 0)).x ? 'L' : 'R';
        await s.player.hands.reach(side, grip, new Vector3(0, 0, -1), 'wrap', { seconds: 0.75 });
        s.sound('door');
        await time.run(1.0, (k) => {
          way.open(-1.25 * k * k * (3 - 2 * k));
          s.player.person.arms[side].palm.copy(grip());
        });
        await s.player.hands.letGo(side, new Vector3(0, 0, -1), 0.4);
      },
    },
    actors: [noor],
    unanswered: async () => { settle('open'); },
    beforeChoice: async (s) => {
      phone.show({ from: 'Maya', message: BEDROOM.message, time: '23:41', typing: true });
      s.sound('tap');
    },
    outcomes: [
      async (s) => {
        // Honest: the thumb types, the message goes, the shoulders drop.
        settle('honest');
        const words = 'No. Not really. But I want to tell you.';
        await time.run(2.1, (k) => phone.show({ from: 'Maya', message: BEDROOM.message, time: '23:41', reply: words.slice(0, Math.max(1, Math.round(k * words.length))) }));
        s.sound('sent');
        await time.run(1.2, (k) => { glow.intensity = 2.6 + 1.6 * k; shadeMaterial.emissiveIntensity = 1.5 + 0.8 * k; });
      },
      async (s) => {
        settle('fine');
        await time.run(0.7, (k) => phone.show({ from: 'Maya', message: BEDROOM.message, time: '23:41', reply: "I'm fine.".slice(0, Math.max(1, Math.round(k * 9))) }));
        s.sound('sent');
        await time.wait(0.8);
        await time.run(1.6, (k) => { phone.screen.emissiveIntensity = 1.1 * (1 - k * 0.92); glow.intensity = 2.6 * (1 - 0.6 * k); shadeMaterial.emissiveIntensity = 1.5 * (1 - 0.45 * k); });
      },
    ],
    baking: (on) => { glass.uniforms.gain.value = on ? 15 : 1.5; },
    update: (_dt, now) => {
      glass.uniforms.time.value = now;
    },
    reset: () => {
      noor.hands.reset();
      noor.walker.cancel();
      noor.person.place(place.spawn.x, place.spawn.z, place.spawn.yaw);
      for (const item of items.values()) { item.setWorld(item.home); item.captureRest(); item.held = false; }
      phone.show({ from: 'Maya', message: BEDROOM.message, time: '23:41' });
      phone.screen.emissiveIntensity = 1.1;
      glow.intensity = 2.6;
      shadeMaterial.emissiveIntensity = 1.5;
      way.open(0);
      phoneSpot.prompt = t.phone.prompt;
      phoneSpot.line = t.phone.line;
    },
  };
  scene.add(noor.person.object);
  place.reset();
  return place;
};
