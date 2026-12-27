import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, IcosahedronGeometry, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh,
  MeshStandardMaterial, PlaneGeometry, Quaternion, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { at, slab } from '../world/kit';
import { painted, seeded } from '../world/models';
import type { TownBuild } from './town-build';
import { BUILT, grassGrowth, noise2, roadDistance, terrainHeight } from './town-land-ground';
import { centreLine, EXIT_TRACK, nearestOnRoad, ROADS, shoreDistance, SPOTS, TOWN, type Point } from './town-plan';

export interface EdgeMaterials { stone: MeshStandardMaterial; wood: MeshStandardMaterial; iron: MeshStandardMaterial; steel: MeshStandardMaterial; white: MeshStandardMaterial }

/** The wall stands this far outside the edge, so a body stops against its inner face, not short of it. */
const WALL_OUT = 0.04;
/** Half its width at the foot and at the top, and its height. */
const FOOT = 0.34;
const TOP = 0.22;
const HIGH = 1.15;
/** Width of the gap the field gate closes, at the end of the farm track. */
const GATE = 3.6;

const m4 = new Matrix4();
const q = new Quaternion();
const v3 = new Vector3();
const s3 = new Vector3();
const UP = new Vector3(0, 1, 0);

/**
 * What lies along the edge of the map and out along the coast road: a dry-stone wall round the
 * land at the edge with a closed gate where the farm track leaves, the lay-by on the west road,
 * a fire pit above the beach, a farm gate with a letter box, telegraph poles and wild flowers.
 */
export async function edges(c: TownBuild, m: EdgeMaterials): Promise<void> {
  const gate = EXIT_TRACK[EXIT_TRACK.length - 1];
  for (const run of edgeRuns(gate)) wall(c, m.stone, run, 70);
  closedGate(c, m, TOWN.x0 - WALL_OUT, gate.z, 0);
  deadEndSign(c, m);
  await layBy(c, m);
  firePit(c, m);
  farmGate(c, m);
  telegraphPoles(c, m);
  wildFlowers(c);
}

/**
 * Lines a little outside the edge of the map wherever it crosses land, west to north to east,
 * broken where the farm track's gate stands. Exported for tests.
 */
export function edgeRuns(gate: Point = EXIT_TRACK[EXIT_TRACK.length - 1]): Point[][] {
  const { x0, x1, z0 } = TOWN;
  const step = 1.5;
  const path: Point[] = [];
  for (let z = 90; z > z0; z -= step) path.push({ x: x0 - WALL_OUT, z });
  for (let x = x0; x < x1; x += step) path.push({ x, z: z0 - WALL_OUT });
  for (let z = z0; z < -100; z += step) path.push({ x: x1 + WALL_OUT, z });
  const runs: Point[][] = [];
  let run: Point[] = [];
  for (const p of path) {
    const dry = shoreDistance(p.x, p.z) > 0.8;
    const open = Math.abs(p.x - gate.x) < 2 && Math.abs(p.z - gate.z) < GATE / 2;
    if (dry && !open) run.push(p);
    else if (run.length) { if (run.length > 1) runs.push(run); run = []; }
  }
  if (run.length > 1) runs.push(run);
  return runs;
}

/**
 * A dry-stone wall along a line of points: battered sides, an uneven top, and a coping of
 * rounded stones laid along it. Split into pieces the town's tiles merge with what stands near.
 */
function wall(c: TownBuild, stone: MeshStandardMaterial, line: Point[], piece: number): void {
  const r = seeded(Math.round(line[0].x * 7 + line[0].z * 13));
  const rock = new IcosahedronGeometry(1, 0);
  for (let s = 0; s < line.length - 1; s += piece) {
    const pos: number[] = [];
    const uv: number[] = [];
    const tops: BufferGeometry[] = [];
    let along = 0;
    for (let i = s; i < Math.min(s + piece, line.length - 1); i++) {
      const a = line[i];
      const b = line[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const nx = (b.z - a.z) / len;
      const nz = -(b.x - a.x) / len;
      const ya = terrainHeight(a.x, a.z) - 0.2;
      const yb = terrainHeight(b.x, b.z) - 0.2;
      const ha = HIGH + 0.2 + noise2(a.x * 0.4, a.z * 0.4) * 0.12;
      const hb = HIGH + 0.2 + noise2(b.x * 0.4, b.z * 0.4) * 0.12;
      // Outer face, top, inner face: each a quad from a to b.
      const faces: [number, number, number, number][] = [[FOOT, 0, TOP, 1], [TOP, 1, -TOP, 1], [-TOP, 1, -FOOT, 0]];
      for (const [w0, h0, w1, h1] of faces) {
        const p = (pt: Point, y: number, h: number, w: number, k: number): number[] => [pt.x + nx * w, y + h * k, pt.z + nz * w];
        const A0 = p(a, ya, ha, w0, h0);
        const A1 = p(a, ya, ha, w1, h1);
        const B0 = p(b, yb, hb, w0, h0);
        const B1 = p(b, yb, hb, w1, h1);
        const v0 = (h0 * ha + w0) / 1.1;
        const v1 = (h1 * ha + w1) / 1.1;
        // Wound so the faces look outward, away from the wall's middle.
        pos.push(...A0, ...B1, ...B0, ...A0, ...A1, ...B1);
        const u0 = along / 1.1;
        const u1 = (along + len) / 1.1;
        uv.push(u0, v0, u1, v1, u1, v0, u0, v0, u0, v1, u1, v1);
      }
      // Coping: a row of rounded stones on edge along the top, part of the same piece.
      for (let k = 0; k < len; k += 0.42) {
        const t = k / len;
        const y = ya + (yb - ya) * t + ha + (hb - ha) * t;
        const size = 0.2 + r() * 0.08;
        v3.set(a.x + (b.x - a.x) * t + (r() - 0.5) * 0.06, y - 0.02, a.z + (b.z - a.z) * t + (r() - 0.5) * 0.06);
        q.setFromAxisAngle(UP, Math.atan2(nx, nz) + (r() - 0.5) * 0.5);
        tops.push(rock.clone().applyMatrix4(m4.compose(v3, q, s3.set(size * 0.8, size * 1.3, size * 1.6))));
      }
      along += len;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const mesh = new Mesh(mergeGeometries([g, ...tops])!, stone);
    mesh.name = 'edge wall';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    c.fixed.add(mesh);
  }
}

/** Two stone gate posts and a five-bar timber gate between them, shut. `yaw` is the way the gate spans. */
function closedGate(c: TownBuild, m: EdgeMaterials, x: number, z: number, yaw: number, width = GATE): void {
  const y = terrainHeight(x, z);
  const sx = Math.sin(yaw);
  const sz = Math.cos(yaw);
  for (const s of [-1, 1]) {
    const px = x + sx * s * (width / 2 + 0.25);
    const pz = z + sz * s * (width / 2 + 0.25);
    c.fixed.add(at(slab(0.5, 1.55, 0.5, m.stone, 0.05), px, terrainHeight(px, pz) + 0.62, pz, yaw));
    c.fixed.add(at(slab(0.58, 0.1, 0.58, m.stone, 0.03), px, terrainHeight(px, pz) + 1.43, pz, yaw));
  }
  // Rails and a brace, painted wood gone silver.
  const span = width - 0.1;
  const gx = (u: number): number => x + sx * (u - span / 2);
  const gz = (u: number): number => z + sz * (u - span / 2);
  for (let k = 0; k < 5; k++) c.fixed.add(at(slab(0.06, 0.09, span, m.white, 0.01), x, y + 0.28 + k * 0.22, z, yaw));
  for (const u of [0.08, span / 2, span - 0.08]) c.fixed.add(at(slab(0.08, 1.08, 0.1, m.white, 0.01), gx(u), y + 0.68, gz(u), yaw));
  const brace = slab(0.05, 0.08, Math.hypot(span - 0.2, 0.86), m.white, 0.01);
  brace.rotation.set(Math.atan2(0.86, span - 0.2), yaw, 0, 'YXZ');
  c.fixed.add(at(brace, x, y + 0.72, z));
  c.world.box('field gate', x, z, 0.3, width + 1, { yaw, y1: y + 1.4 });
}

/** A square blue sign with a white post and a red bar: the road goes no further. */
function deadEndSign(c: TownBuild, m: EdgeMaterials): void {
  const face = new MeshStandardMaterial({
    name: 'dead end sign', roughness: 0.5, map: painted(128, 128, (g) => {
      g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#1f4f9a'; g.fillRect(6, 6, 116, 116);
      g.fillStyle = '#f2f2ee'; g.fillRect(54, 40, 20, 74);
      g.fillStyle = '#c4302a'; g.fillRect(26, 24, 76, 18);
    }),
  });
  const a = EXIT_TRACK[0];
  const b = EXIT_TRACK[1];
  const yaw = Math.atan2(a.x - b.x, a.z - b.z);
  // At the track's mouth, to its north side, facing the road.
  const x = a.x - 1.2;
  const z = a.z - 2.6;
  const y = terrainHeight(x, z);
  c.fixed.add(at(slab(0.07, 2.2, 0.07, m.steel, 0.01), x, y + 1.1, z));
  const plate = new Mesh(new PlaneGeometry(0.6, 0.6), face);
  c.fixed.add(at(plate, x + Math.sin(yaw) * 0.05, y + 1.95, z + Math.cos(yaw) * 0.05, yaw));
  const back = slab(0.6, 0.6, 0.02, m.steel, 0.005);
  c.fixed.add(at(back, x, y + 1.95, z, yaw));
  c.world.post('sign post', x, z, 0.06, 2.3);
}

/** The pull-in on the west road: room for two cars, a bench looking down over the fields to the bay, a bin and a sign. */
async function layBy(c: TownBuild, m: EdgeMaterials): Promise<void> {
  const { x, z } = SPOTS.layBy;
  // Back from the pull-in, clear of anyone pacing beside a parked car.
  const bx = x - 5.2;
  const bz = z + 2.5;
  await c.kit.put(c.fixed, 'painted_wooden_bench', bx, terrainHeight(bx, bz) + 0.01, bz, -0.45, { name: 'lay-by bench' });
  c.world.box('lay-by bench', bx, bz, 1.3, 0.6, { yaw: -0.45, y1: terrainHeight(bx, bz) + 0.9 });
  const ix = bx - 0.2;
  const iz = bz + 1.8;
  const iy = terrainHeight(ix, iz);
  const bin = new Mesh(new CylinderGeometry(0.24, 0.22, 0.8, 10), m.iron);
  c.fixed.add(at(bin, ix, iy + 0.4, iz));
  c.world.post('lay-by bin', ix, iz, 0.26, iy + 0.85);
  // A blue P on a post at the near end, as lay-bys have.
  const face = new MeshStandardMaterial({
    name: 'lay-by sign', roughness: 0.5, map: painted(128, 128, (g) => {
      g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, 128, 128);
      g.fillStyle = '#1f4f9a'; g.fillRect(6, 6, 116, 116);
      g.fillStyle = '#f2f2ee'; g.font = 'bold 92px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', 64, 70);
    }),
  });
  const sx = x + 1.2;
  const sz = z + 8.2;
  const sy = terrainHeight(sx, sz);
  c.fixed.add(at(slab(0.07, 2.1, 0.07, m.steel, 0.01), sx, sy + 1.05, sz));
  // Read by drivers coming south: the face looks north, up the road.
  c.fixed.add(at(new Mesh(new PlaneGeometry(0.5, 0.5), face), sx, sy + 1.85, sz - 0.05, Math.PI));
  c.fixed.add(at(slab(0.5, 0.5, 0.02, m.steel, 0.005), sx, sy + 1.85, sz));
  c.world.post('lay-by sign', sx, sz, 0.06, sy + 2.2);
}

/**
 * A ring of stones with an old bed of ash and the ends of burnt sticks in it, centred on the
 * stand. Whoever sits round it brings their own logs (the fire story lays them at 1.75 m).
 */
function firePit(c: TownBuild, m: EdgeMaterials): void {
  const { x: fx, z: fz } = SPOTS.firePit;
  const y = terrainHeight(fx, fz);
  const r = seeded(31);
  const ring: BufferGeometry[] = [];
  const rock = new IcosahedronGeometry(1, 1);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + r() * 0.2;
    const k = 0.15 + r() * 0.05;
    v3.set(fx + Math.cos(a) * 0.66, y + k * 0.4, fz + Math.sin(a) * 0.66);
    q.setFromAxisAngle(UP, r() * 6);
    ring.push(rock.clone().applyMatrix4(m4.compose(v3, q, s3.set(k * 1.3, k, k * 1.1))));
  }
  const stones = new Mesh(mergeGeometries(ring)!, m.stone);
  stones.castShadow = true;
  stones.receiveShadow = true;
  stones.name = 'fire pit stones';
  c.fixed.add(stones);
  const charred = new MeshStandardMaterial({ name: 'charred wood', color: 0x1c1714, roughness: 0.95 });
  const ash = new MeshStandardMaterial({ name: 'ash', color: 0x6a655f, roughness: 1 });
  c.fixed.add(at(new Mesh(new CylinderGeometry(0.52, 0.56, 0.03, 16), ash), fx, y + 0.015, fz));
  for (let i = 0; i < 4; i++) {
    const stick = new Mesh(new CylinderGeometry(0.025, 0.035, 0.42, 6), charred);
    stick.rotation.set(1.3, i * 1.6 + r(), 0, 'YXZ');
    c.fixed.add(at(stick, fx + Math.cos(i * 1.6) * 0.1, y + 0.06, fz + Math.sin(i * 1.6) * 0.1));
  }
  c.world.post('fire pit', fx, fz, 0.82, y + 0.3);
  // Out until somebody lights it: the story by the fire turns it up and lets it flicker.
  c.lamps.push({ at: new Vector3(fx, y + 0.75, fz), color: 0xff8a3a, power: 7, reach: 10, glow: false });
}

/** A field gate set back from the west road, a stretch of wall either side, and a letter box on a post by the verge. */
function farmGate(c: TownBuild, m: EdgeMaterials): void {
  const { x, z } = SPOTS.westGate;
  const gx = x - 2.4;
  closedGate(c, m, gx, z, 0, 3.4);
  // The field wall runs along the road either side of the gate.
  for (const s of [-1, 1]) {
    const line: Point[] = [];
    for (let k = 2.2; k <= 17; k += 1.5) line.push({ x: gx - 0.1 * Math.sin(k * 0.1), z: z + s * k });
    if (s < 0) line.reverse();
    wall(c, m.stone, line, 40);
    const a = line[0];
    const b = line[line.length - 1];
    c.world.box('field wall', (a.x + b.x) / 2, (a.z + b.z) / 2, 0.66, Math.abs(b.z - a.z), { y1: terrainHeight(a.x, a.z) + 1.2 });
  }
  // The letter box: a red-brown box with a slot, on a post at the verge.
  const lx = x + 0.9;
  const lz = z - 2.6;
  const ly = terrainHeight(lx, lz);
  c.fixed.add(at(slab(0.09, 1.1, 0.09, m.wood, 0.01), lx, ly + 0.55, lz));
  const box = new MeshStandardMaterial({ name: 'letter box', color: 0x7a2a22, roughness: 0.6 });
  c.fixed.add(at(slab(0.36, 0.3, 0.26, box, 0.02), lx, ly + 1.22, lz, Math.PI / 2));
  c.fixed.add(at(slab(0.02, 0.03, 0.18, m.iron, 0.004), lx + 0.19, ly + 1.27, lz, 0));
  c.world.post('letter box', lx, lz, 0.2, ly + 1.4);
}

/**
 * Wooden poles carrying three wires along the coast road outside the town, on the side away
 * from it, kept clear of the lay-bys and gates.
 */
function telegraphPoles(c: TownBuild, m: EdgeMaterials): void {
  const line = centreLine(ROADS[5]);
  const poles: { x: number; y: number; z: number; yaw: number }[] = [];
  let since = 30;
  for (let i = 1; i < line.length - 1; i++) {
    const a = line[i - 1];
    const b = line[i + 1];
    since += Math.hypot(line[i].x - a.x, line[i].z - a.z);
    if (since < 38) continue;
    const p = line[i];
    if (p.x > -105 && p.x < 105 && p.z > -75) continue;
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    // Outward: away from the middle of the town.
    let nx = (b.z - a.z) / l;
    let nz = -(b.x - a.x) / l;
    if (nx * p.x + nz * (p.z + 30) < 0) { nx = -nx; nz = -nz; }
    const x = p.x + nx * 6.2;
    const z = p.z + nz * 6.2;
    if (shoreDistance(x, z) < 6 || roadDistance(x, z) < 1.8) continue;
    if ([SPOTS.layBy, SPOTS.westGate, SPOTS.viewpoint, SPOTS.orchard, SPOTS.shelter, SPOTS.lighthouseCarPark].some((s) => Math.hypot(s.x - x, s.z - z) < 10)) continue;
    poles.push({ x, y: terrainHeight(x, z), z, yaw: Math.atan2(b.x - a.x, b.z - a.z) });
    since = 0;
  }
  const r = seeded(5);
  const wires: number[] = [];
  poles.forEach((p, i) => {
    // Each pole its own piece of the town's still things, merged with whatever stands near it.
    const shaft = new Mesh(new CylinderGeometry(0.1, 0.14, 7.6, 7), m.wood);
    shaft.rotation.set((r() - 0.5) * 0.03, p.yaw, 0, 'YXZ');
    shaft.castShadow = true;
    c.fixed.add(at(shaft, p.x, p.y + 3.6, p.z));
    c.fixed.add(at(slab(0.11, 0.1, 1.5, m.wood, 0.01), p.x, p.y + 6.9, p.z, p.yaw + Math.PI / 2));
    c.world.post('telegraph pole', p.x, p.z, 0.15, p.y + 7.4);
    const next = poles[i + 1];
    if (!next || Math.hypot(next.x - p.x, next.z - p.z) > 60) return;
    // Three wires from arm to arm, each sagging a little in the middle.
    for (const u of [-0.6, 0, 0.6]) {
      const ax = p.x + Math.cos(p.yaw) * u;
      const az = p.z - Math.sin(p.yaw) * u;
      const bx = next.x + Math.cos(next.yaw) * u;
      const bz = next.z - Math.sin(next.yaw) * u;
      const ay = p.y + 7.0;
      const by = next.y + 7.0;
      const n = 8;
      for (let k = 0; k < n; k++) {
        const t0 = k / n;
        const t1 = (k + 1) / n;
        const sag = (t: number): number => 4 * t * (1 - t) * 0.55;
        wires.push(ax + (bx - ax) * t0, ay + (by - ay) * t0 - sag(t0), az + (bz - az) * t0, ax + (bx - ax) * t1, ay + (by - ay) * t1 - sag(t1), az + (bz - az) * t1);
      }
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(wires, 3));
  const lines = new LineSegments(g, new LineBasicMaterial({ color: 0x1c1d1e, transparent: true, opacity: 0.7, fog: true }));
  lines.name = 'telegraph wires';
  c.scene.add(lines);
}

/** Small flowers in the verges and the meadow by the coast road: buttercups, daisies, knapweed, poppies, campion. */
function wildFlowers(c: TownBuild): void {
  const COLOURS = [0xf2d23a, 0xf4f1e6, 0x8a5aa8, 0xd8402e, 0xe27aa8, 0xf2d23a, 0xf4f1e6];
  const r = seeded(404);
  const spots: { x: number; y: number; z: number; k: number; colour: number }[] = [];
  const line = centreLine(ROADS[5]);
  for (let i = 0; i < line.length; i += 2) {
    const p = line[i];
    if (p.x > BUILT.x0 - 2 && p.x < BUILT.x1 + 2 && p.z > BUILT.z0 - 2) continue;
    // Drifts of one colour, sown either side of the road.
    for (let d = 0; d < 9; d++) {
      const a = r() * Math.PI * 2;
      const dist = 5 + r() * 12;
      const cx = p.x + Math.cos(a) * dist;
      const cz = p.z + Math.sin(a) * dist;
      if (noise2(cx / 23, cz / 23) < 0.42) continue;
      const colour = COLOURS[Math.floor(r() * COLOURS.length)];
      for (let f = 0; f < 7; f++) {
        const x = cx + (r() - 0.5) * 2.2;
        const z = cz + (r() - 0.5) * 2.2;
        if (x < TOWN.x0 || x > TOWN.x1 || z < TOWN.z0 || z > TOWN.z1 || grassGrowth(x, z) < 0.45 || roadDistance(x, z) < 1.2) continue;
        spots.push({ x, y: terrainHeight(x, z), z, k: 0.7 + r() * 0.6, colour });
      }
    }
  }
  // One flower: a stem and a little cupped head of five petals, in one geometry with vertex colour.
  const pos: number[] = [];
  const col: number[] = [];
  const nor: number[] = [];
  const tri = (a: number[], b: number[], d: number[], cl: number[]): void => { pos.push(...a, ...b, ...d); for (let i = 0; i < 3; i++) { col.push(...cl); nor.push(0, 1, 0); } };
  const H = 0.36;
  for (const yaw of [0, Math.PI / 2]) {
    const sx = Math.cos(yaw) * 0.008;
    const sz = Math.sin(yaw) * 0.008;
    tri([-sx, 0, -sz], [sx, 0, sz], [sx, H, sz], [0.25, 0.4, 0.14]);
    tri([-sx, 0, -sz], [sx, H, sz], [-sx, H, -sz], [0.25, 0.4, 0.14]);
  }
  for (let i = 0; i < 5; i++) {
    const a0 = (i / 5) * Math.PI * 2;
    const a1 = ((i + 0.55) / 5) * Math.PI * 2;
    tri([0, H, 0], [Math.cos(a0) * 0.05, H + 0.018, Math.sin(a0) * 0.05], [Math.cos(a1) * 0.05, H + 0.018, Math.sin(a1) * 0.05], [1, 1, 1]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  const material = new MeshStandardMaterial({ name: 'wild flowers', vertexColors: true, roughness: 0.8, side: DoubleSide });
  // One bunch per square of ground, so those out of view are skipped whole.
  const CELL = 70;
  const cells = new Map<string, typeof spots>();
  for (const sp of spots) {
    const key = `${Math.floor(sp.x / CELL)},${Math.floor(sp.z / CELL)}`;
    const list = cells.get(key);
    if (list) list.push(sp); else cells.set(key, [sp]);
  }
  const colour = new Color();
  const bunches: { mesh: InstancedMesh; x: number; z: number }[] = [];
  for (const list of cells.values()) {
    const flowers = new InstancedMesh(g, material, list.length);
    list.forEach((sp, i) => {
      q.setFromAxisAngle(UP, r() * 6);
      flowers.setMatrixAt(i, m4.compose(v3.set(sp.x, sp.y - 0.02, sp.z), q, s3.set(sp.k, sp.k * (0.8 + r() * 0.5), sp.k)));
      flowers.setColorAt(i, colour.set(sp.colour));
    });
    flowers.receiveShadow = true;
    flowers.computeBoundingSphere();
    flowers.name = 'wild flowers';
    c.scene.add(flowers);
    const sphere = flowers.boundingSphere!;
    bunches.push({ mesh: flowers, x: sphere.center.x, z: sphere.center.z });
  }
  // Flowers a few centimetres tall are nothing but cost beyond a short walk: drawn near only.
  const NEAR = 75 + CELL * 0.71;
  c.ticks.push((_dt, _now, camera) => {
    for (const b of bunches) b.mesh.visible = Math.abs(b.x - camera.x) < NEAR && Math.abs(b.z - camera.z) < NEAR;
  });
}

/** Where a car on the coast road comes nearest a point, for tests and stories. */
export const roadReach = (p: Point): number => nearestOnRoad(ROADS[5], p.x, p.z).d;
