import { BufferGeometry, Color, ConeGeometry, CylinderGeometry, Float32BufferAttribute, IcosahedronGeometry, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { OpenBuild } from '../../open/build';
import { hashed } from './mason';
import { LAKE } from './plan';

/**
 * What is seen from Fatnas across Lake Siwa (egypt.md B, design 2): reeds standing in the
 * shallows round the island and the islets, a white crust of salt at the water's edge, a few
 * small islands with a palm or two, flamingos and herons wading, a rowing boat drawn up, and
 * across the water the far shore: a dark line of palms and, behind it, the flat-topped table
 * mountains of the gebel, pale in the haze.
 *
 * All of it is one vertex-coloured mesh (one draw call, near and far alike); the haze is the
 * scene's own fog. Nothing here is walked on or in the way: it is all out in the water.
 */
export function lakeside(b: OpenBuild): void {
  const r = hashed(5151);
  const parts: BufferGeometry[] = [];
  const level = LAKE.level;
  const add = (g: BufferGeometry, colour: number | Color, at: Vector3, yaw = 0, scale = new Vector3(1, 1, 1), tilt?: Quaternion): void => {
    const geo = g.index ? g.toNonIndexed() : g;
    if (geo !== g) g.dispose();
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
    if (tilt) q.multiply(tilt);
    geo.applyMatrix4(new Matrix4().compose(at, q, scale));
    const c = new Color(colour);
    const n = geo.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new Float32BufferAttribute(col, 3));
    for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') geo.deleteAttribute(k);
    parts.push(geo);
  };
  const lean = (ax: number, az: number): Quaternion => new Quaternion().setFromAxisAngle(new Vector3(ax, 0, az).normalize(), Math.hypot(ax, az));

  // ---- reeds: clumps of stems with dark plumes, in the shallows.
  const reedClump = (x: number, z: number, n: number, tall: number): void => {
    for (let i = 0; i < n; i++) {
      const h = tall * (0.6 + r() * 0.5);
      const px = x + (r() - 0.5) * 1.6;
      const pz = z + (r() - 0.5) * 1.6;
      const t = lean((r() - 0.5) * 0.25, (r() - 0.5) * 0.25);
      const stem = new CylinderGeometry(0.006, 0.016, h, 3).translate(0, h / 2, 0);
      add(stem, new Color(r() < 0.5 ? 0x8a8a4a : 0x6f7a3c).multiplyScalar(0.85 + r() * 0.3), new Vector3(px, level - 0.2, pz), r() * 6, undefined, t);
      if (r() < 0.45) add(new ConeGeometry(0.035, 0.28, 4).translate(0, h + 0.1, 0), 0x6a5034, new Vector3(px, level - 0.2, pz), 0, undefined, t);
      if (r() < 0.5) {
        // A blade off the stem.
        const blade = new CylinderGeometry(0.002, 0.02, h * 0.6, 3).translate(0, h * 0.3, 0);
        add(blade, 0x7a8a40, new Vector3(px, level - 0.1, pz), r() * 6, undefined, lean((r() - 0.5) * 0.9, (r() - 0.5) * 0.9));
      }
    }
  };
  const F = LAKE.fatnas;
  // Round Fatnas, leaving open water in front of the café's view (west).
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * Math.PI * 2 + r() * 0.08;
    const dir = Math.atan2(Math.sin(a), Math.cos(a));
    if (Math.abs(Math.abs(dir) - Math.PI) < 0.42) continue;
    const rr = F.r + 1.2 + r() * 2.6;
    reedClump(F.x + Math.cos(a) * rr, F.z + Math.sin(a) * rr, 10 + Math.floor(r() * 8), 1.9);
  }
  // Islets out in the lake: low mounds of salty mud, crust round the edge, reeds, a palm or two.
  const islets: [number, number, number, number][] = [[-214, 6, 7, 2], [-236, 62, 11, 3], [-262, 20, 5, 1], [-300, 48, 14, 4], [-288, -24, 8, 2], [-206, 74, 4, 0]];
  for (const [x, z, rad, palms] of islets) {
    add(new SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0x8a7a62, new Vector3(x, level - 0.3, z), r() * 6, new Vector3(rad, 0.9, rad * (0.6 + r() * 0.3)));
    // The crust: a thin white ring just above the water.
    add(new CylinderGeometry(rad * 1.06, rad * 1.1, 0.04, 20), 0xeae6dc, new Vector3(x, level + 0.01, z), 0, new Vector3(1, 1, 0.7 + r() * 0.2));
    for (let k = 0; k < 6 + rad; k++) {
      const a = r() * Math.PI * 2;
      reedClump(x + Math.cos(a) * rad * 0.95, z + Math.sin(a) * rad * 0.6, 6, 1.6);
    }
    for (let k = 0; k < palms; k++) palm(x + (r() - 0.5) * rad, z + (r() - 0.5) * rad * 0.5, level + 0.3, 5 + r() * 4, 1.1);
  }
  // Crust along the island's own shore, in broken plates.
  for (let i = 0; i < 40; i++) {
    const a = r() * Math.PI * 2;
    const rr = F.r - 0.4 + r() * 1.2;
    add(new CylinderGeometry(0.6 + r() * 1.2, 0.8 + r() * 1.2, 0.03, 7), 0xefebe2, new Vector3(F.x + Math.cos(a) * rr, level + 0.03, F.z + Math.sin(a) * rr), r() * 6, new Vector3(1, 1, 0.5 + r() * 0.4));
  }

  // ---- birds: flamingos standing in the shallows to the south-west, two herons, ducks on the water.
  const flamingo = (x: number, z: number, yaw: number): void => {
    const pink = new Color(0xe9a0a0).multiplyScalar(0.9 + r() * 0.15);
    const at = (lx: number, ly: number, lz: number): Vector3 => new Vector3(x + Math.sin(yaw) * lz + Math.cos(yaw) * lx, level + ly, z + Math.cos(yaw) * lz - Math.sin(yaw) * lx);
    for (const s of [-0.06, 0.06]) add(new CylinderGeometry(0.008, 0.008, 0.85, 3).translate(0, 0.42, 0), 0xc87a7a, at(s, -0.1, 0));
    add(new SphereGeometry(0.2, 8, 6), pink, at(0, 0.88, 0), yaw, new Vector3(0.75, 0.7, 1.3));
    add(new SphereGeometry(0.12, 6, 4), 0x2a2222, at(0, 0.92, -0.24), yaw, new Vector3(0.6, 0.4, 1.2));
    const bend = r() < 0.4;
    add(new CylinderGeometry(0.025, 0.03, 0.45, 4).translate(0, 0.22, 0), pink, at(0, 0.95, 0.18), yaw, undefined, lean(bend ? 0.9 : -0.25, 0));
    add(new SphereGeometry(0.055, 6, 4), pink, bend ? at(0, 1.1, 0.5) : at(0, 1.38, 0.1), yaw);
    add(new ConeGeometry(0.025, 0.12, 4).rotateX(Math.PI / 2 + 0.6), 0x2a2222, bend ? at(0, 1.06, 0.58) : at(0, 1.34, 0.18), yaw);
  };
  for (let i = 0; i < 14; i++) flamingo(-196 - r() * 22, 46 + r() * 16, r() * 6);
  for (let i = 0; i < 6; i++) flamingo(-226 - r() * 10, -4 + r() * 10, r() * 6);
  const heron = (x: number, z: number, yaw: number): void => {
    add(new CylinderGeometry(0.008, 0.008, 0.6, 3).translate(0, 0.3, 0), 0x3a3a34, new Vector3(x, level - 0.05, z));
    add(new SphereGeometry(0.17, 8, 5), 0x9aa0a4, new Vector3(x, level + 0.62, z), yaw, new Vector3(0.7, 0.8, 1.3));
    add(new CylinderGeometry(0.02, 0.03, 0.34, 4).translate(0, 0.17, 0), 0xb8bcbc, new Vector3(x, level + 0.7, z), yaw, undefined, lean(0.5 * Math.cos(yaw), -0.5 * Math.sin(yaw)));
    add(new ConeGeometry(0.02, 0.16, 4).rotateX(Math.PI / 2), 0xc9a24a, new Vector3(x + Math.sin(yaw) * 0.3, level + 0.98, z + Math.cos(yaw) * 0.3), yaw);
  };
  heron(-178, 52, 2.2);
  heron(-138, 8, -0.8);
  for (let i = 0; i < 12; i++) {
    const x = -200 - r() * 40;
    const z = 18 + r() * 30;
    add(new SphereGeometry(0.16, 6, 4), r() < 0.5 ? 0x3a3428 : 0x5a5040, new Vector3(x, level + 0.06, z), r() * 6, new Vector3(0.8, 0.55, 1.3));
    add(new SphereGeometry(0.07, 6, 4), 0x1e3a2a, new Vector3(x, level + 0.2, z + 0.15), 0);
  }

  // ---- a rowing boat drawn up at the island's south-west, oars shipped.
  {
    const bx = F.x - 12;
    const bz = F.z + 13.5;
    const yaw = 0.9;
    const hull = new SphereGeometry(1, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    add(hull, 0x3f6f8a, new Vector3(bx, level + 0.32, bz), yaw, new Vector3(0.75, 0.42, 2.1));
    add(new CylinderGeometry(0.72, 0.72, 0.04, 14, 1, true), 0xe8e2d2, new Vector3(bx, level + 0.31, bz), yaw, new Vector3(1, 1, 2.85));
    for (const dz of [-0.6, 0.3]) add(new CylinderGeometry(0.03, 0.03, 1.3, 4).rotateZ(Math.PI / 2), 0x8a6a48, new Vector3(bx + Math.sin(yaw) * dz, level + 0.3, bz + Math.cos(yaw) * dz), yaw);
    for (const s of [-1, 1]) add(new CylinderGeometry(0.025, 0.025, 2.6, 4).rotateX(Math.PI / 2), 0x9a7a52, new Vector3(bx + Math.cos(yaw) * s * 0.35, level + 0.38, bz - Math.sin(yaw) * s * 0.35), yaw + s * 0.08);
  }

  // ---- the far shore: a band of palms, low land, and the table mountains behind.
  const shoreX = -405;
  add(new CylinderGeometry(1, 1, 1, 6), 0x8a7a5e, new Vector3(shoreX, level - 0.2, 40), 0, new Vector3(14, 1.4, 520));
  // Groves along it, close-set, with a dark belt of scrub and young palms under them.
  for (let z = -260; z < 340; z += 2.5 + r() * 4) {
    if (r() < 0.12) { z += 10 + r() * 24; continue; }
    const n = 1 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) palm(shoreX + 2 + r() * 16, z + (r() - 0.5) * 4, level + 0.4, 7 + r() * 6, 1.3);
    add(new SphereGeometry(1, 7, 4), new Color(0x3c4a26).multiplyScalar(0.8 + r() * 0.3), new Vector3(shoreX + 1 + r() * 10, level + 0.2, z), r() * 6, new Vector3(3 + r() * 3, 1.6 + r() * 1.4, 2 + r() * 2));
  }
  // The hills behind, no two alike (egypt.md B): table mountains with a hard cap, cliffs banded by
  // their strata and a skirt of rubble; Adrar Amellal, the white mountain, flat-topped and sheer, white-grey;
  // Gebel Dakrour's two jagged peaks; low eroded buttes and a saw-backed ridge between them.
  const hills: Hill[] = [
    { kind: 'mesa', x: -520, z: -150, w: 120, d: 80, h: 34, tone: 0xb8a07c, seed: 1 },
    { kind: 'butte', x: -470, z: -40, w: 60, d: 46, h: 22, tone: 0xc2a982, seed: 2 },
    { kind: 'amellal', x: -560, z: 60, w: 170, d: 110, h: 50, tone: 0xd6d3ca, seed: 3 },
    { kind: 'dakrour', x: -495, z: 160, w: 110, d: 80, h: 38, tone: 0xb39272, seed: 4 },
    { kind: 'ridge', x: -610, z: 270, w: 220, d: 70, h: 44, tone: 0xb49c78, seed: 5 },
    { kind: 'butte', x: -455, z: 235, w: 44, d: 36, h: 15, tone: 0xc9b08a, seed: 6 },
    { kind: 'mesa', x: -640, z: -40, w: 150, d: 90, h: 40, tone: 0xc4b294, seed: 7 },
  ];
  for (const hl of hills) parts.push(hillGeometry(hl, level - 1, r() * 6));

  function palm(x: number, z: number, y: number, h: number, crown: number): void {
    const t = lean((r() - 0.5) * 0.14, (r() - 0.5) * 0.14);
    add(new CylinderGeometry(0.2 * crown + 0.06, 0.28 * crown + 0.06, h, 5).translate(0, h / 2, 0), 0x6a5a46, new Vector3(x, y, z), 0, undefined, t);
    const top = new Vector3(0, h, 0).applyQuaternion(t).add(new Vector3(x, y, z));
    // Fronds: broad flat blades arching out and drooping, the old ones lower and browner.
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * Math.PI * 2 + r() * 0.4;
      const old = k % 3 === 0;
      const len = (old ? 3.0 : 3.6) * crown;
      const frond = new ConeGeometry(0.55 * crown, len, 4).translate(0, len / 2, 0);
      add(frond, new Color(old ? 0x7a7440 : 0x55723a).multiplyScalar(0.85 + r() * 0.3), top, a, new Vector3(1, 1, 0.22), lean(old ? 1.95 : 1.35 + r() * 0.3, 0));
    }
    add(new IcosahedronGeometry(0.55 * crown, 0), 0x4a5a2c, top, 0);
  }

  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  if (!merged) return;
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  mat.name = 'siwa lakeside';
  const mesh = new Mesh(merged, mat);
  mesh.name = 'siwa lakeside';
  mesh.frustumCulled = true;
  b.scene.add(mesh);
  b.own.add(merged);
  b.own.add(mat);
}

interface Hill { kind: 'mesa' | 'butte' | 'amellal' | 'dakrour' | 'ridge'; x: number; z: number; w: number; d: number; h: number; tone: number; seed: number }

/** Smooth 0..1 between a and b. */
const ease = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A cheap smooth noise round a ring and up a slope, -1..1. */
const wave = (a: number, u: number, seed: number): number => Math.sin(a * 3 + seed * 1.7 + Math.sin(a * 5 + seed) * 0.8) * 0.5 + Math.sin(a * 7.3 - seed * 2.1 + u * 3) * 0.3 + Math.sin(a * 17.1 + seed * 5.3 + u * 7) * 0.2;

/**
 * One far hill as a vertex-coloured mesh on a ring grid: its outline wanders, its section is its own
 * kind's (cliffs over a talus skirt for a table mountain, two broken summits for Dakrour, a toothed
 * crest for a ridge), and its colour follows the rock: bands of strata up a cliff, a darker cap,
 * paler rubble spilling down the skirt in fans.
 */
function hillGeometry(hl: Hill, base: number, yaw: number): BufferGeometry {
  const RINGS = 20;
  const SEGS = 56;
  const pos: number[] = [];
  const col: number[] = [];
  const tone = new Color(hl.tone);
  const cs = Math.cos(yaw);
  const sn = Math.sin(yaw);
  const c = new Color();
  const s = hl.seed;
  /** Height share (0..1) and how much of it is cliff (for the strata), at radius share u along angle a. */
  const profile = (u: number, a: number): [number, number, number] => {
    const edge = 0.08 * wave(a, 0, s);
    const v = u * (1 + edge);
    if (hl.kind === 'dakrour') {
      // Two summits a third apart, each a jagged cone with ribs running down it.
      const px = Math.cos(a) * v;
      const pz = Math.sin(a) * v;
      const peak = (ox: number, oz: number, tall: number): number => {
        const dd = Math.hypot(px - ox, pz - oz);
        const rib = 0.08 * Math.sin(Math.atan2(pz - oz, px - ox) * 9 + s) * Math.min(1, dd * 3);
        return tall * Math.max(0, 1 - dd * 1.35 + rib) ** 1.6;
      };
      const hgt = Math.max(peak(-0.3, 0.05, 1), peak(0.28, -0.08, 0.82), 0.25 * (1 - ease(0.5, 1, v)));
      const jag = 0.06 * Math.abs(wave(a * 2, u * 4, s + 3)) * hgt;
      return [Math.min(1, hgt + jag), ease(0.25, 0.7, hgt), v > 0.75 ? 1 : 0];
    }
    if (hl.kind === 'ridge') {
      // A long back with a toothed crest, steep to one side, rubble at its feet.
      const along = Math.cos(a) * v;
      const across = Math.sin(a) * v * 2.2;
      const crest = 0.8 + 0.2 * Math.abs(Math.sin(along * 9 + s)) - 0.15 * along * along;
      const hgt = crest * Math.max(0, 1 - Math.abs(across - 0.15) * 1.3) ** 0.9 * (1 - ease(0.75, 1, Math.abs(along)));
      return [Math.max(0, hgt), ease(0.3, 0.6, hgt), v > 0.8 ? 1 : 0];
    }
    // Table mountains and buttes: a flat cap, a sheer cliff, a talus slope.
    const capR = hl.kind === 'amellal' ? 0.6 : hl.kind === 'butte' ? 0.42 : 0.52;
    const cliffEnd = capR + (hl.kind === 'amellal' ? 0.07 : 0.1);
    const cliffFoot = hl.kind === 'amellal' ? 0.42 : 0.55;
    if (v < capR) return [1 - 0.02 * (1 - v / capR) * wave(a, v, s + 9) - 0.015 * v, 0, 0];
    if (v < cliffEnd) {
      // Down the cliff in steps: the harder beds stand out as ledges.
      const t = (v - capR) / (cliffEnd - capR);
      const stepped = t + 0.06 * Math.sin(t * Math.PI * 6);
      return [1 - (1 - cliffFoot) * Math.min(1, Math.max(0, stepped)), 1, 0];
    }
    // The talus: concave, ribbed with gullies, out to the plain.
    const t = (v - cliffEnd) / (1 - cliffEnd);
    const gully = 0.05 * Math.sin(a * 23 + s * 3) * (1 - t);
    return [Math.max(0, cliffFoot * Math.max(0, 1 - t) ** 1.7 + gully * cliffFoot), 0.2, 1];
  };
  const point = (i: number, j: number): { x: number; y: number; z: number; c: Color } => {
    const u = i / RINGS;
    const a = (j / SEGS) * Math.PI * 2;
    const [hs, cliff, rubble] = profile(u, a);
    const lx = Math.cos(a) * u * hl.w * 0.5;
    const lz = Math.sin(a) * u * hl.d * 0.5;
    const y = base + hs * hl.h + (i === RINGS ? -2 : 0);
    // The rock's colour: strata banding where it is steep, a darker cap rock, paler fans of rubble.
    const band = Math.sin(hs * hl.h * 0.9 + s) * 0.5 + Math.sin(hs * hl.h * 2.3 + s * 2) * 0.3;
    c.copy(tone).multiplyScalar(1 + band * 0.09 * cliff);
    if (hs > 0.93 && hl.kind !== 'dakrour' && hl.kind !== 'ridge') c.multiplyScalar(hl.kind === 'amellal' ? 0.92 : 0.8);
    if (rubble) c.lerp(new Color(0xd8c6a4), 0.25 + 0.15 * Math.sin(a * 31 + s)).multiplyScalar(0.95 + 0.08 * Math.sin(a * 53 + i * 1.3));
    return { x: hl.x + cs * lx + sn * lz, y, z: hl.z - sn * lx + cs * lz, c: c.clone() };
  };
  const grid: { x: number; y: number; z: number; c: Color }[][] = [];
  for (let i = 0; i <= RINGS; i++) {
    const row: { x: number; y: number; z: number; c: Color }[] = [];
    for (let j = 0; j < SEGS; j++) row.push(point(i, j));
    grid.push(row);
  }
  const tri = (p: { x: number; y: number; z: number; c: Color }[]): void => {
    for (const q of p) { pos.push(q.x, q.y, q.z); col.push(q.c.r, q.c.g, q.c.b); }
  };
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SEGS; j++) {
      const k = (j + 1) % SEGS;
      const a = grid[i][j];
      const b = grid[i][k];
      const e = grid[i + 1][j];
      const f = grid[i + 1][k];
      if (i > 0) tri([a, b, e]);
      tri([b, f, e]);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
