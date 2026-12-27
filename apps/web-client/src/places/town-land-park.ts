import {
  BackSide, BufferGeometry, CylinderGeometry, Float32BufferAttribute, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, RingGeometry, Vector3, type Group,
} from 'three';
import { at, slab } from '../world/kit';
import { painted, seeded } from '../world/models';
import type { TownBuild } from './town-build';
import { patch } from './town-land-ground';
import { BLOCKS, KERB, landHeight, type Point } from './town-plan';

/** The park's layout, shared with the grass map so blades keep off paths, pond and pitch lines. */
export const PARK = {
  pond: { x: -40, z: 29.7, r: 4.4 },
  bandstand: { x: -28, z: 36.8, r: 5.2 },
  /** The pitch's goal line runs along z, the touchline along x; the goal faces north. */
  pitch: { x0: -22, x1: -4.5, z0: 12, z1: 30, goal: -14 },
  paths: [
    [{ x: -30, z: 42 }, { x: -29.4, z: 40.6 }],
    [{ x: -54.5, z: 26 }, { x: -47, z: 25.2 }, { x: -40, z: 23.3 }, { x: -33.5, z: 24.4 }, { x: -29.5, z: 28 }, { x: -28.4, z: 31.8 }],
    [{ x: -28, z: 10 }, { x: -27.4, z: 16 }, { x: -25.5, z: 21.2 }, { x: -27.6, z: 26.5 }],
    [{ x: -2.5, z: 37 }, { x: -12, z: 37.4 }, { x: -18, z: 36.6 }, { x: -23, z: 36 }],
    [{ x: -54.5, z: 11 }, { x: -49.5, z: 16 }, { x: -45.5, z: 22.5 }],
    [{ x: -54.5, z: 39 }, { x: -46, z: 36.4 }, { x: -36, z: 37.2 }, { x: -33, z: 37 }],
  ] as Point[][],
  pathWidth: 2.2,
};

/** Distance from a point to the nearest park path's middle line. */
export function pathDistance(x: number, z: number): number {
  let best = Infinity;
  for (const line of PARK.paths) for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const k = Math.min(Math.max(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0), 1);
    best = Math.min(best, Math.hypot(x - a.x - dx * k, z - a.z - dz * k));
  }
  return best;
}

/** How much grass grows at a point of the park, 0 to 1. */
export function parkGrass(x: number, z: number): number {
  const p = BLOCKS.park;
  if (x < p.x0 + 0.3 || x > p.x1 - 0.3 || z < p.z0 + 0.3 || z > p.z1 - 0.3) return 0;
  if (pathDistance(x, z) < PARK.pathWidth / 2 + 0.15) return 0;
  if (Math.hypot(x - PARK.pond.x, z - PARK.pond.z) < PARK.pond.r + 0.3) return 0;
  if (Math.hypot(x - PARK.bandstand.x, z - PARK.bandstand.z) < PARK.bandstand.r + 0.2) return 0;
  const t = PARK.pitch;
  // The pitch is mown short.
  if (x > t.x0 && x < t.x1 + 1 && z > t.z0 - 1 && z < t.z1) return 0.45;
  return 0.75;
}

/** Lawns, paths, the pond with its reeds, and the corner of a football pitch with one goal. */
export function park(c: TownBuild, m: { lawn: MeshStandardMaterial; gravel: MeshStandardMaterial; stone: MeshStandardMaterial; paint: MeshStandardMaterial; water: MeshStandardMaterial }): void {
  const { fixed, world, scene } = c;
  const p = BLOCKS.park;
  const y0 = (x: number, z: number): number => landHeight(x, z) + KERB;
  const lawn = new Mesh(patch(p.x0, p.z0, p.x1, p.z1, 1.5, undefined, y0), m.lawn);
  lawn.receiveShadow = true;
  lawn.name = 'park lawn';
  scene.add(lawn);

  // Gravel paths and the bandstand's apron, a hair above the lawn.
  for (const line of PARK.paths) fixed.add(ribbon(line, PARK.pathWidth, KERB + 0.012, m.gravel));
  const apron = new Mesh(new RingGeometry(0, PARK.bandstand.r, 40).rotateX(-Math.PI / 2), m.gravel);
  apron.position.set(PARK.bandstand.x, KERB + 0.014, PARK.bandstand.z);
  uvFromWorld(apron);
  fixed.add(apron);

  // The pond: a low stone kerb round dark still water, lily pads and reeds.
  const { x: px, z: pz, r: pr } = PARK.pond;
  const rim = new Mesh(new CylinderGeometry(pr + 0.18, pr + 0.22, 0.34, 48, 1, true), m.stone);
  fixed.add(at(rim, px, KERB + 0.07, pz));
  const inward = m.stone.clone();
  inward.side = BackSide;
  const rimIn = new Mesh(new CylinderGeometry(pr - 0.18, pr - 0.18, 0.5, 48, 1, true), inward);
  fixed.add(at(rimIn, px, KERB, pz));
  const cap = new Mesh(new RingGeometry(pr - 0.18, pr + 0.18, 48).rotateX(-Math.PI / 2), m.stone);
  fixed.add(at(cap, px, KERB + 0.24, pz));
  const water = new Mesh(new RingGeometry(0, pr - 0.17, 48).rotateX(-Math.PI / 2), m.water);
  fixed.add(at(water, px, KERB + 0.1, pz));
  for (const k of [cap, water]) uvFromWorld(k);
  world.post('pond', px, pz, pr + 0.2, 0.4);
  const pads = new MeshStandardMaterial({ name: 'lily pads', color: 0x46602c, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -1 });
  const r = seeded(4);
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    const d = 1.2 + r() * (pr - 2);
    const pad = new Mesh(new RingGeometry(0, 0.22 + r() * 0.14, 12, 1, 0.3, Math.PI * 2 - 0.4).rotateX(-Math.PI / 2), pads);
    pad.rotation.y = r() * 6;
    fixed.add(at(pad, px + Math.cos(a) * d, KERB + 0.104, pz + Math.sin(a) * d));
  }
  reeds(scene, px, pz, pr);

  // The pitch: chalk lines on the grass, one goal with a net, a corner flag.
  const t = PARK.pitch;
  const lines: [number, number, number, number][] = [
    [t.x0, t.z1, t.x1, t.z1], [t.x1, t.z0, t.x1, t.z1],
    [t.goal - 6, t.z1 - 8, t.goal + 6, t.z1 - 8], [t.goal - 6, t.z1 - 8, t.goal - 6, t.z1], [t.goal + 6, t.z1 - 8, t.goal + 6, t.z1],
    [t.goal - 3, t.z1 - 2.6, t.goal + 3, t.z1 - 2.6], [t.goal - 3, t.z1 - 2.6, t.goal - 3, t.z1], [t.goal + 3, t.z1 - 2.6, t.goal + 3, t.z1],
  ];
  const arc: Point[] = [];
  for (let a = -0.92; a <= 0.921; a += 0.092) arc.push({ x: t.goal + Math.sin(a) * 3.6, z: t.z1 - 6.3 - Math.cos(a) * 3.6 });
  for (const [ax, az, bx, bz] of lines) fixed.add(ribbon([{ x: ax, z: az }, { x: bx, z: bz }], 0.1, KERB + 0.02, m.paint));
  fixed.add(ribbon(arc, 0.1, KERB + 0.02, m.paint));
  const corner: Point[] = [];
  for (let a = 0; a <= Math.PI / 2 + 0.01; a += Math.PI / 12) corner.push({ x: t.x1 - Math.sin(a) * 0.9, z: t.z1 - Math.cos(a) * 0.9 });
  fixed.add(ribbon(corner, 0.1, KERB + 0.02, m.paint));
  const spot = new Mesh(new RingGeometry(0, 0.12, 10).rotateX(-Math.PI / 2), m.paint);
  fixed.add(at(spot, t.goal, KERB + 0.02, t.z1 - 6.3));
  goal(fixed, world, t.goal, t.z1);
  const flag = new Mesh(new CylinderGeometry(0.02, 0.02, 1.5, 6), new MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.5 }));
  fixed.add(at(flag, t.x1, KERB + 0.75, t.z1));
  fixed.add(at(slab(0.32, 0.22, 0.01, new MeshStandardMaterial({ color: 0xe0b33a, roughness: 0.7, side: 2 }), 0.002), t.x1 + 0.16, KERB + 1.36, t.z1));
}

/** A strip of a given width along a polyline, flat at one height, UVs in metres. */
export function ribbon(line: Point[], width: number, y: number, material: MeshStandardMaterial): Mesh {
  const pos: number[] = [];
  const half = width / 2;
  const side = (i: number): Point => {
    const a = line[Math.max(i - 1, 0)];
    const b = line[Math.min(i + 1, line.length - 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    return { x: (b.z - a.z) / l, z: -(b.x - a.x) / l };
  };
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const [na, nb] = [side(i - 1), side(i)];
    const p = [[a.x + na.x * half, a.z + na.z * half], [a.x - na.x * half, a.z - na.z * half], [b.x - nb.x * half, b.z - nb.z * half], [b.x + nb.x * half, b.z + nb.z * half]];
    for (const k of [0, 2, 1, 0, 3, 2]) pos.push(p[k][0], y, p[k][1]);
  }
  // Round the ends and joints with a little disc, so wide paths meet without notches.
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new Float32BufferAttribute(pos.flatMap((v, i) => (i % 3 === 1 ? [] : [v])), 2));
  fixUp(g);
  const mesh = new Mesh(g, material);
  mesh.receiveShadow = true;
  mesh.name = 'ribbon';
  if (width > 1) for (const p of line) {
    const disc = new Mesh(new RingGeometry(0, half, 16).rotateX(-Math.PI / 2), material);
    disc.position.set(p.x, y - 0.001, p.z);
    uvFromWorld(disc);
    mesh.add(disc);
  }
  return mesh;
}

/** Make every triangle face up, whichever way the line turned. */
function fixUp(g: BufferGeometry): void {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i += 3) {
    const ax = p.getX(i), az = p.getZ(i);
    const cross = (p.getX(i + 1) - ax) * (p.getZ(i + 2) - az) - (p.getZ(i + 1) - az) * (p.getX(i + 2) - ax);
    if (cross > 0) {
      const [x, y, z] = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)];
      p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
      p.setXYZ(i + 2, x, y, z);
    }
  }
  const pos = p.array as Float32Array;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, pos[i * 3], pos[i * 3 + 2]);
}

/** Planar UVs from world x and z, once the mesh is placed. */
function uvFromWorld(m: Mesh): void {
  m.updateMatrix();
  const p = m.geometry.attributes.position;
  const v = new Vector3();
  const uv: number[] = [];
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrix); uv.push(v.x, v.z); }
  m.geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
}

/** Reeds standing in the shallows round the pond: tall dark blades in clumps, nodding a little. */
function reeds(scene: TownBuild['scene'], px: number, pz: number, pr: number): void {
  const r = seeded(9);
  const blade = new CylinderGeometry(0.004, 0.012, 1, 3, 1);
  blade.translate(0, 0.5, 0);
  const n = 260;
  const mesh = new InstancedMesh(blade, new MeshStandardMaterial({ name: 'reeds', color: 0x6b7a3e, roughness: 0.8 }), n);
  const m = new Matrix4();
  const q = new Quaternion();
  const clumps = Array.from({ length: 9 }, () => ({ a: r() * Math.PI * 2 }));
  for (let i = 0; i < n; i++) {
    const c = clumps[i % clumps.length];
    const a = c.a + (r() - 0.5) * 0.35;
    const d = pr - 0.45 - r() * 0.7;
    const tall = 0.8 + r() * 0.7;
    q.setFromAxisAngle(new Vector3(r() - 0.5, 0, r() - 0.5).normalize(), r() * 0.25);
    m.compose(new Vector3(px + Math.cos(a) * d, KERB + 0.08, pz + Math.sin(a) * d), q, new Vector3(1, tall, 1));
    mesh.setMatrixAt(i, m);
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'reeds';
  scene.add(mesh);
}

/** A goal on the line, facing up the pitch, with a net hung behind. */
function goal(fixed: Group, world: TownBuild['world'], x: number, z: number): void {
  const white = new MeshStandardMaterial({ name: 'goal posts', color: 0xf2f0ea, roughness: 0.4 });
  const W = 5;
  const H = 2;
  const D = 1.4;
  for (const s of [-1, 1]) {
    fixed.add(at(slab(0.1, H, 0.1, white, 0.04), x + (s * W) / 2, KERB + H / 2, z));
    fixed.add(at(slab(0.04, 0.04, D, white, 0.015), x + (s * W) / 2, KERB + 0.02, z + D / 2));
    const back = slab(0.04, Math.hypot(H, D), 0.04, white, 0.015);
    back.rotation.x = -Math.atan2(D, H);
    fixed.add(at(back, x + (s * W) / 2, KERB + H / 2, z + D / 2));
    world.post('goal post', x + (s * W) / 2, z, 0.08, 2);
  }
  fixed.add(at(slab(W + 0.1, 0.1, 0.1, white, 0.04), x, KERB + H, z));
  const net = new MeshStandardMaterial({
    name: 'net', color: 0xeeeeee, roughness: 0.8, side: 2, alphaTest: 0.5,
    alphaMap: painted(64, 64, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 64, 64); c.strokeStyle = '#fff'; c.lineWidth = 3; c.strokeRect(0, 0, 64, 64); }),
  });
  net.alphaMap!.colorSpace = '';
  net.alphaMap!.wrapS = net.alphaMap!.wrapT = 1000;
  net.alphaMap!.repeat.set(8, 8);
  const back = new Mesh(new BufferGeometry(), net);
  const pos: number[] = [];
  const quad = (a: number[], b: number[], cc: number[], d: number[]): void => { pos.push(...a, ...b, ...cc, ...a, ...cc, ...d); };
  const L = x - W / 2;
  const R = x + W / 2;
  quad([L, H, z], [R, H, z], [R, 0, z + D], [L, 0, z + D]);
  quad([L, H, z], [L, 0, z + D], [L, 0, z], [L, 0, z]);
  quad([R, H, z], [R, 0, z], [R, 0, z + D], [R, 0, z + D]);
  back.geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  const uv: number[] = [];
  for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] + pos[i + 2], pos[i + 1]);
  back.geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  back.geometry.computeVertexNormals();
  back.position.y = KERB;
  fixed.add(back);
  world.box('goal net', x, z + D / 2, W, D, { y1: H });
}
