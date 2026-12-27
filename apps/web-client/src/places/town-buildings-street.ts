import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, RepeatWrapping } from 'three';
import { painted } from '../world/models';
import { SIGN } from './street-props';
import type { TownBuild } from './town-build';
import { bike } from './town-buildings-apartments';
import { ball, Frame, rng, type Batch } from './town-buildings-kit';
import { signalAt, type Axis } from './town-lights';
import { bin } from './town-market';
import { groundAt, JUNCTIONS, SPOTS } from './town-plan';

/**
 * Everything standing on the pavements that is not a lamp: traffic lights that follow
 * town-lights.ts, street name plates, the post box, planters, bike racks and bollards.
 */

type Lens = 'red' | 'yellow' | 'green';
const LENS: Record<Lens, number> = { red: 0xff2a1a, yellow: 0xffa21a, green: 0x2aff7a };

/** One traffic signal: pole, head with three lenses facing `yaw`, a backboard. */
function signal(c: TownBuild, F: Frame, x: number, z: number, yaw: number, lenses: Record<Lens, MeshStandardMaterial>): void {
  F.cylinder('metal', x, 0, z, 0.07, 3.3, 0x2a2e31, 10, 0.06);
  F.cylinder('metal', x, 0, z, 0.12, 0.25, 0x2a2e31, 10, 0.08);
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const hx = x + fx * 0.12;
  const hz = z + fz * 0.12;
  F.box('metal', hx, 2.9, hz, 0.3, 0.92, 0.22, 0x141618, yaw);
  F.box('metal', hx - fx * 0.12, 2.9, hz - fz * 0.12, 0.5, 1.12, 0.03, 0x141618, yaw);
  // A push-button box for people waiting to cross.
  F.box('paint', x - fx * 0.08, 1.1, z - fz * 0.08, 0.14, 0.26, 0.1, 0xe6c23a, yaw);
  (['red', 'yellow', 'green'] as Lens[]).forEach((l, i) => {
    const y = 3.2 - i * 0.29;
    F.box('metal', hx + fx * 0.14, y + 0.08, hz + fz * 0.14, 0.24, 0.03, 0.12, 0x141618, yaw);
    const g = new BufferGeometry();
    const pts: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    const n = 14;
    const cx = hx + fx * 0.115;
    const cz = hz + fz * 0.115;
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      for (const [u, v] of [[0, 0], [Math.cos(a0), Math.sin(a0)], [Math.cos(a1), Math.sin(a1)]]) {
        pts.push(F.wx(cx + rx * u * 0.1, cz + rz * u * 0.1), F.y + y + v * 0.1, F.wz(cx + rx * u * 0.1, cz + rz * u * 0.1));
        nor.push(Math.sin(F.yaw + yaw), 0, Math.cos(F.yaw + yaw));
        uv.push(u, v);
      }
    }
    g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    c.fixed.add(new Mesh(g, lenses[l]));
  });
  c.world.post('signal', F.wx(x, z), F.wz(x, z), 0.14, F.y + 3.4);
}

function lightsAt(c: TownBuild, batch: Batch, j: { x: number; z: number }): void {
  const sets: Record<Axis, Record<Lens, MeshStandardMaterial>> = { x: lenses(), z: lenses() };
  const F = new Frame(batch, 0, groundAt(j.x, j.z + 5), 0, 0);
  // Traffic keeps right: eastbound in the south lane, westbound north, southbound on the west side.
  signal(c, F, j.x - 4.4, j.z + 4.2, -Math.PI / 2, sets.x);
  signal(c, F, j.x + 4.4, j.z - 4.2, Math.PI / 2, sets.x);
  signal(c, F, j.x - 4.4, j.z - 4.2, Math.PI, sets.z);
  // A far-side head for eastbound drivers, on the corner past the junction.
  signal(c, F, j.x + 4.4, j.z + 4.2, -Math.PI / 2, sets.x);
  const state: Record<Axis, Lens | null> = { x: null, z: null };
  c.ticks.push((_dt, now) => {
    for (const axis of ['x', 'z'] as const) {
      const s = signalAt(j, axis, now);
      if (s === state[axis]) continue;
      state[axis] = s;
      for (const l of ['red', 'yellow', 'green'] as Lens[]) sets[axis][l].emissiveIntensity = l === s ? 6 : 0;
    }
  });
}

function lenses(): Record<Lens, MeshStandardMaterial> {
  const make = (l: Lens): MeshStandardMaterial => {
    const m = new MeshStandardMaterial({ color: new Color(LENS[l]).multiplyScalar(0.12), emissive: LENS[l], emissiveIntensity: 0, roughness: 0.25 });
    m.name = `lens-${l}`;
    return m;
  };
  return { red: make('red'), yellow: make('yellow'), green: make('green') };
}

const NAMES = ['High Street', 'West Street', 'Ferry Street', 'Mill Lane', 'Quay Road', 'Chapel Passage', 'Market Square', 'Orchard Hill'];

/** All street names on one canvas, so every plate in town shares one material. */
function plates(): MeshStandardMaterial {
  const t = painted(1024, 64 * NAMES.length, (g) => {
    NAMES.forEach((n, i) => {
      const y = i * 64;
      g.fillStyle = '#f6f3ea';
      g.fillRect(0, y, 1024, 64);
      g.strokeStyle = '#1a1a1a';
      g.lineWidth = 6;
      g.strokeRect(8, y + 6, 1008, 52);
      g.fillStyle = '#1a1a1a';
      g.font = `700 40px ${SIGN}`;
      g.textAlign = 'center';
      g.fillText(n.toUpperCase(), 512, y + 47);
    });
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  const m = new MeshStandardMaterial({ map: t, roughness: 0.45, envMapIntensity: 0.6 });
  m.name = 'street-plates';
  return m;
}

/** A street name plate on two short posts, readable from both sides, facing `yaw`. */
function namePlate(c: TownBuild, F: Frame, material: MeshStandardMaterial, name: string, x: number, z: number, yaw: number): void {
  const row = NAMES.indexOf(name);
  const w = 1.3;
  const h = 0.22;
  const y = 1.05;
  const v0 = 1 - (row + 1) / NAMES.length;
  const v1 = 1 - row / NAMES.length;
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const pts: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  for (const side of [1, -1]) {
    const o = 0.012 * side;
    const corner = (u: number, v: number): void => {
      const lx = x + rx * (u - 0.5) * w * side + fx * o;
      const lz = z + rz * (u - 0.5) * w * side + fz * o;
      pts.push(F.wx(lx, lz), F.y + y + (v - 0.5) * h, F.wz(lx, lz));
      nor.push(Math.sin(F.yaw + yaw) * side, 0, Math.cos(F.yaw + yaw) * side);
      uv.push(u, v0 + (v1 - v0) * v);
    };
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) corner(u, v);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pts, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  c.fixed.add(new Mesh(g, material));
  F.box('metal', x, y, z, w + 0.06, h + 0.06, 0.02, 0x1a1a1a, yaw);
  for (const s of [-0.62, 0.62]) {
    F.box('metal', x + rx * s, (y + 0.1) / 2, z + rz * s, 0.05, y + 0.1, 0.05, 0x1a1a1a, yaw);
    c.world.post('plate post', F.wx(x + rx * s, z + rz * s), F.wz(x + rx * s, z + rz * s), 0.05, F.y + 1.2);
  }
}

/** A red pillar box, its slot facing `yaw`. */
function postBox(c: TownBuild, F: Frame, x: number, z: number, yaw: number): void {
  F.cylinder('paint', x, 0, z, 0.26, 0.12, 0x1a1a1a, 14, 0.25);
  F.cylinder('paint', x, 0.12, z, 0.24, 1.25, 0xb81c1c, 14);
  F.cylinder('paint', x, 1.37, z, 0.27, 0.06, 0xb81c1c, 14);
  ball(F, 'paint', x, 1.43, z, 0.24, 0xb81c1c, 0.55, 14, 3);
  F.box('dark', x + Math.sin(yaw) * 0.23, 1.15, z + Math.cos(yaw) * 0.23, 0.22, 0.035, 0.04, 0x111111, yaw);
  F.box('paint', x + Math.sin(yaw) * 0.235, 0.85, z + Math.cos(yaw) * 0.235, 0.16, 0.2, 0.02, 0xf4f0e6, yaw);
  c.world.post('post box', F.wx(x, z), F.wz(x, z), 0.28, F.y + 1.6);
}

function planter(c: TownBuild, F: Frame, x: number, z: number, r: () => number): void {
  F.box('stone', x, 0.3, z, 1.4, 0.6, 0.6, 0xbdb5a6, 0, 1);
  F.box('stone', x, 0.62, z, 1.5, 0.05, 0.7, 0xd6cfc2, 0, 0);
  const tones = [0xd84a6a, 0xf0d040, 0xf4f0f0, 0x9a5ad0];
  for (let k = 0; k < 6; k++) ball(F, 'leaf', x - 0.5 + k * 0.2, 0.75, z + (r() - 0.5) * 0.25, 0.16 + r() * 0.06, new Color(0x3f6a2f).multiplyScalar(0.8 + r() * 0.4), 0.8, 6, 3);
  for (let k = 0; k < 10; k++) ball(F, 'canvas', x - 0.6 + r() * 1.2, 0.86 + r() * 0.1, z + (r() - 0.5) * 0.4, 0.045, tones[k % tones.length], 1, 5, 2);
  c.world.box('planter', F.wx(x, z), F.wz(x, z), 1.5, 0.7, { y1: F.y + 0.65 });
}

/** Sheffield stands in a row along x, a bike locked to most, parked parallel to the kerb. */
function bikeRack(c: TownBuild, F: Frame, x: number, z: number, n: number, r: () => number): void {
  for (let i = 0; i < n; i++) {
    const bx = x + i * 2.0;
    F.box('metal', bx, 0.8, z, 0.75, 0.05, 0.05, 0x55595c, 0);
    for (const s of [-0.35, 0.35]) F.box('metal', bx + s, 0.4, z, 0.05, 0.8, 0.05, 0x55595c, 0);
    if (r() < 0.75) bike(F, bx, z + 0.18, 0, [0x2a4a6a, 0x8a2a2a, 0x2a2a2a, 0x5a7a4a, 0xd8d0c0][Math.floor(r() * 5)]);
  }
  c.world.box('bike rack', x + (n - 1), z + 0.1, (n - 1) * 2 + 1.6, 0.6, { y1: F.y + 1.1 });
}

export function streetFurniture(c: TownBuild, batch: Batch): void {
  const r = rng(505);
  for (const j of JUNCTIONS) if (j.lights) lightsAt(c, batch, j);
  const mat = plates();
  const F = new Frame(batch, 0, groundAt(0, 0), 0, 0);
  const at = (x: number, z: number): Frame => new Frame(batch, 0, groundAt(x, z), 0, 0);
  // Name plates on the corners, facing the street they name.
  // Plates stand at the back of the pavement near each corner, parallel to the street they name.
  const signs: [string, number, number, number][] = [
    ['High Street', -52.4, -2.25, 0], ['West Street', -54.35, -4.2, -Math.PI / 2], ['High Street', 52.4, -2.25, 0], ['Ferry Street', 54.35, -4.2, Math.PI / 2],
    ['Mill Lane', -52.4, -36.35, Math.PI], ['West Street', -54.35, -34.4, -Math.PI / 2], ['Mill Lane', 52.4, -36.35, Math.PI], ['Ferry Street', 54.35, -34.4, Math.PI / 2],
    ['Quay Road', -67.6, 41.75, 0], ['West Street', -66.25, 39.9, Math.PI / 2], ['Quay Road', 67.6, 41.75, 0], ['Ferry Street', 66.25, 39.9, -Math.PI / 2],
    ['Chapel Passage', -1.2, -2.25, 0], ['Market Square', 3.6, 10.9, Math.PI], ['Orchard Hill', -97, -36.4, Math.PI], ['Mill Lane', -95, -48.4, 0],
  ];
  for (const [name, x, z, yaw] of signs) namePlate(c, at(x, z), mat, name, x, z, yaw);
  postBox(c, at(22.8, 0.05), 22.8, 0.05, 0);
  // Planters and bins along High Street, clear of the doors and stands.
  for (const x of [-47, -36, -11, 7, 16.5, 31.5, 50.5]) planter(c, at(x, 0.05), x, 0.05, r);
  for (const x of [-42, -4, 35.5]) bin(c, at(x, 0.1), x, 0.1);
  for (const x of [-30, 12, 44]) bin(c, at(x, 11.0), x, 11.0);
  bikeRack(c, at(-15, 8.1), -16, 8.1, 3, r);
  bikeRack(c, at(-50, 8.1), -51, 8.1, 2, r);
  bikeRack(c, at(-12, 44), -13, 44.0, 3, r);
  bikeRack(c, at(36, 44), 36, 44.0, 2, r);
  // Bollards across both ends of Chapel Passage.
  for (const z of [-2.8, -35.8]) for (const x of [-1.8, 0, 1.8]) {
    const P = at(x, z);
    P.cylinder('metal', x, -0.05, z, 0.1, 0.95, 0x22262a, 8, 0.09);
    P.box('chrome', x, 0.72, z, 0.21, 0.04, 0.21, 0xb8a060, Math.PI / 8);
    c.world.post('bollard', x, z, 0.12, P.y + 1);
  }
  void F;
  void SPOTS;
}
