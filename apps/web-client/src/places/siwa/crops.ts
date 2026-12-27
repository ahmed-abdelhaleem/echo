import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, MeshStandardMaterial, Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import { patch } from '../../open/patch';
import type { PlantSpot } from '../../open/plants';
import type { Rect } from '../../open/types';
import { hashed, meltedBlock, type Mason } from './mason';
import type { Palette } from './materials';
import { BASINS, BLOCKS, SPOTS, ground } from './plan';

/**
 * What grows under the palms (egypt.md B4): low planting in irregular beds, each inside a rim of
 * earth that holds the water when it is let in, the soil dark and wet. Alfalfa (berseem) in
 * soft dense clumps of small leaves, mint in dark bushy tufts, onions in rows of upright blue-green
 * tubes, broad beans taller on their stems with grey-green leaflets; some beds lie fallow and wet.
 *
 * Every plant is a handful of leaf blades (two triangles each, folded along the midrib), merged by
 * the mason with the rest of the garden: one draw call per square of ground for all of them.
 * Their normals lean upward and are not flipped on the back of a blade, so a leaf seen from
 * below is lit like one seen from above, never a black or a glowing sliver.
 */

export type Crop = 'alfalfa' | 'mint' | 'onion' | 'bean' | 'fallow';

interface Blade { base: Vector3; dir: Vector3; length: number; width: number; droop: number; dark: Color; light: Color }

/** A leaf material lit the same from both faces; vertex colours carry each blade's greens. */
export function leafMaterial(b: OpenBuild): MeshStandardMaterial {
  const base = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0, vertexColors: true, side: DoubleSide, envMapIntensity: 0.35 });
  base.name = 'siwa-leaf-base';
  const m = patch(base, 'siwa-leaf', 'no-flip', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;');
  });
  m.name = 'siwa-leaf';
  base.dispose();
  b.own.add(m);
  return m;
}

const UP = new Vector3(0, 1, 0);

/** Blades into one non-indexed geometry with colours: dark at the base, light at the tip. */
function bladesGeometry(blades: readonly Blade[]): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const side = new Vector3();
  const mid = new Vector3();
  const tip = new Vector3();
  const l = new Vector3();
  const r = new Vector3();
  const n = new Vector3();
  for (const bl of blades) {
    side.crossVectors(bl.dir, UP);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    mid.copy(bl.base).addScaledVector(bl.dir, bl.length * 0.45);
    tip.copy(bl.base).addScaledVector(bl.dir, bl.length);
    tip.y -= bl.droop * bl.length;
    mid.y -= bl.droop * bl.length * 0.25;
    // Folded a little along the midrib: the edges sit lower than the rib.
    l.copy(mid).addScaledVector(side, bl.width / 2);
    r.copy(mid).addScaledVector(side, -bl.width / 2);
    l.y -= bl.width * 0.25;
    r.y -= bl.width * 0.25;
    // A normal that leans up from the blade's own: soft, like a leaf lit through.
    n.crossVectors(new Vector3().subVectors(tip, bl.base), side).normalize();
    if (n.y < 0) n.negate();
    n.lerp(UP, 0.55).normalize();
    for (const [a, c, d] of [[bl.base, l, tip], [bl.base, tip, r]] as const) {
      for (const v of [a, c, d]) {
        pos.push(v.x, v.y, v.z);
        nor.push(n.x, n.y, n.z);
        const k = v === a ? 0 : v === tip ? 1 : 0.55;
        col.push(bl.dark.r + (bl.light.r - bl.dark.r) * k, bl.dark.g + (bl.light.g - bl.dark.g) * k, bl.dark.b + (bl.light.b - bl.dark.b) * k);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}

const C = (hex: number, k = 1): Color => new Color(hex).multiplyScalar(k);

/** One plant of a kind, in its own space (root at the origin), from a seed. */
export function plantGeometry(kind: Exclude<Crop, 'fallow'>, seed: number): BufferGeometry {
  const r = hashed(seed);
  const blades: Blade[] = [];
  const tone = 0.85 + r() * 0.3;
  const dirAt = (a: number, rise: number): Vector3 => new Vector3(Math.cos(a) * Math.cos(rise), Math.sin(rise), Math.sin(a) * Math.cos(rise));
  if (kind === 'alfalfa') {
    // A low cushion: many short stems ending in small round leaflets, splayed all round.
    const n = 7 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r() * 0.6;
      const rise = 0.5 + r() * 0.75;
      const len = 0.16 + r() * 0.14;
      blades.push({ base: new Vector3((r() - 0.5) * 0.06, 0, (r() - 0.5) * 0.06), dir: dirAt(a, rise), length: len * 1.15, width: 0.09 + r() * 0.03, droop: 0.25, dark: C(0x2f4a1e, tone), light: C(0x6f9a3e, tone) });
    }
  } else if (kind === 'mint') {
    // Bushy and dark: stems standing up with broad leaves along them.
    const stems = 3 + Math.floor(r() * 2);
    for (let s = 0; s < stems; s++) {
      const a0 = r() * Math.PI * 2;
      const h = 0.14 + r() * 0.14;
      const sx = Math.cos(a0) * 0.05;
      const sz = Math.sin(a0) * 0.05;
      for (let k = 0; k < 3; k++) {
        const y = h * (0.35 + k * 0.3);
        for (const sgn of [-1, 1]) {
          const a = a0 + sgn * 1.4 + k * 0.9;
          blades.push({ base: new Vector3(sx, y, sz), dir: dirAt(a, 0.35), length: 0.09 - k * 0.012, width: 0.06, droop: 0.4, dark: C(0x1f3a1a, tone), light: C(0x4f7a34, tone) });
        }
      }
    }
  } else if (kind === 'onion') {
    // A few upright tubes, blue-green, bending over at the tips.
    const n = 5 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      blades.push({ base: new Vector3((r() - 0.5) * 0.03, 0, (r() - 0.5) * 0.03), dir: dirAt(a, 1.2 + r() * 0.3), length: 0.28 + r() * 0.2, width: 0.022, droop: 0.12 + r() * 0.12, dark: C(0x3f5a34, tone), light: C(0x86a070, tone) });
    }
  } else {
    // Broad beans: two or three stems half a metre or more, grey-green leaflets in pairs up them.
    const stems = 2 + Math.floor(r() * 2);
    for (let s = 0; s < stems; s++) {
      const lean = new Vector3((r() - 0.5) * 0.16, 1, (r() - 0.5) * 0.16).normalize();
      const h = 0.45 + r() * 0.25;
      const foot = new Vector3((r() - 0.5) * 0.06, 0, (r() - 0.5) * 0.06);
      // The stem as a thin upright blade.
      blades.push({ base: foot.clone(), dir: lean.clone(), length: h, width: 0.025, droop: 0, dark: C(0x3a4a2a, tone), light: C(0x5f7a44, tone) });
      for (let k = 0; k < 4; k++) {
        const at = foot.clone().addScaledVector(lean, h * (0.25 + k * 0.2));
        const a = r() * Math.PI * 2;
        for (const sgn of [0, Math.PI]) blades.push({ base: at.clone(), dir: dirAt(a + sgn, 0.25), length: 0.11, width: 0.06, droop: 0.3, dark: C(0x3c5034, tone), light: C(0x7f9468, tone) });
      }
    }
  }
  return bladesGeometry(blades);
}

interface Bed { corners: [number, number][]; crop: Crop }

const W_SOIL = 0x8e7258;
const RIM = 0xbc9e7c;

/** Point in a convex quad (corners in order). */
function inQuad(q: readonly [number, number][], x: number, z: number): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, az] = q[i];
    const [bx, bz] = q[(i + 1) % 4];
    const c = (bx - ax) * (z - az) - (bz - az) * (x - ax);
    if (c !== 0) { if (sign === 0) sign = Math.sign(c); else if (Math.sign(c) !== sign) return false; }
  }
  return true;
}

export interface Crops { beds: number; plants: number }

/**
 * Beds in Geddi's garden round the trestle's clearing, in Abu Bakr's and in Hagg Idris's, and a
 * carpet of alfalfa in each palm basin. `trees` keeps plants off the trunks.
 */
export function crops(_b: OpenBuild, p: Palette, m: Mason, leaf: MeshStandardMaterial, trees: readonly PlantSpot[]): Crops {
  const r = hashed(5252);
  const variants: Record<Exclude<Crop, 'fallow'>, BufferGeometry[]> = { alfalfa: [], mint: [], onion: [], bean: [] };
  for (const k of Object.keys(variants) as Exclude<Crop, 'fallow'>[]) for (let i = 0; i < 6; i++) variants[k].push(plantGeometry(k, 900 + i * 37 + k.length * 11));
  const trunkNear = (x: number, z: number, room: number): boolean => trees.some((t) => Math.abs(t.x - x) < room + 0.5 && Math.abs(t.z - z) < room + 0.5 && Math.hypot(t.x - x, t.z - z) < room + 0.35 * (t.scale ?? 1));
  const keepOpen = [SPOTS.trestle, SPOTS.gardenGate, SPOTS.abuBakrGate, SPOTS.donkeyGarden, SPOTS.sluice];
  const open = (x: number, z: number): boolean => keepOpen.every((s) => Math.hypot(s.x - x, s.z - z) > 3.6);
  let plants = 0;
  const plant = (kind: Exclude<Crop, 'fallow'>, x: number, z: number, scale: number, y0?: number): void => {
    if (trunkNear(x, z, 0.25)) return;
    const g = variants[kind][Math.floor(r() * 6)].clone();
    m.put(leaf, g, null, x, (y0 ?? ground(x, z)) - 0.01, z, r() * Math.PI * 2, { cast: false, scale: new Vector3(scale, scale * (0.85 + r() * 0.3), scale) });
    plants++;
  };

  // ---- irregular beds
  const zones: { area: Rect; strip: [number, number] }[] = [
    { area: { x0: 117, x1: 149, z0: 47.6, z1: 61 }, strip: [2.2, 3.2] },
    { area: { x0: 106, x1: 116, z0: 47.6, z1: 54 }, strip: [2.0, 2.8] },
    { area: { x0: 106.5, x1: 148.5, z0: 71.2, z1: 89 }, strip: [2.4, 3.4] },
    { area: { x0: 68, x1: 96.5, z0: 33.2, z1: 64.5 }, strip: [2.4, 3.6] },
  ];
  const beds: Bed[] = [];
  const kinds: Crop[] = ['alfalfa', 'alfalfa', 'alfalfa', 'onion', 'onion', 'mint', 'bean', 'bean', 'fallow'];
  for (const zn of zones) {
    const a = zn.area;
    for (let z = a.z0; z < a.z1 - 1.2;) {
      const depth = Math.min(a.z1 - z, zn.strip[0] + r() * (zn.strip[1] - zn.strip[0]));
      for (let x = a.x0; x < a.x1 - 1.2;) {
        const len = Math.min(a.x1 - x, 2.2 + r() * 2.4);
        const j = (): number => (r() - 0.5) * 0.4;
        const q: [number, number][] = [[x + 0.25 + j(), z + 0.25 + j()], [x + len - 0.25 + j(), z + 0.25 + j()], [x + len - 0.25 + j(), z + depth - 0.25 + j()], [x + 0.25 + j(), z + depth - 0.25 + j()]];
        const cx = x + len / 2;
        const cz = z + depth / 2;
        if (open(cx, cz) && len > 1.4 && depth > 1.4) beds.push({ corners: q, crop: kinds[Math.floor(r() * kinds.length)] });
        x += len;
      }
      z += depth;
    }
  }
  const c = new Color();
  for (const bed of beds) {
    const q = bed.corners;
    // Wet dark soil inside, a hand above the ground sheet; darker still where water stands.
    const y = (x: number, z: number): number => ground(x, z) + 0.025;
    const soil = new BufferGeometry();
    const ps = [q[0], q[1], q[2], q[0], q[2], q[3]].flatMap(([x, z]) => [x, y(x, z), z]);
    soil.setAttribute('position', new Float32BufferAttribute(ps, 3));
    soil.setAttribute('normal', new Float32BufferAttribute(ps.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    soil.setAttribute('uv', new Float32BufferAttribute([q[0], q[1], q[2], q[0], q[2], q[3]].flatMap(([x, z]) => [x, z]), 2));
    c.set(W_SOIL).multiplyScalar(bed.crop === 'fallow' ? 0.72 : 0.85 + r() * 0.2);
    m.add(p.earth, soil, c, { cast: false });
    // The rim: a low rounded ridge of earth along each side.
    for (let i = 0; i < 4; i++) {
      const [ax, az] = q[i];
      const [bx, bz] = q[(i + 1) % 4];
      const len = Math.hypot(bx - ax, bz - az) + 0.3;
      const yaw = Math.atan2(bx - ax, bz - az);
      m.put(p.earth, meltedBlock(0.34, 0.1, len, 0.9, ax * 3.1 + az, 0.6), C(RIM, 0.9 + r() * 0.2), (ax + bx) / 2, ground((ax + bx) / 2, (az + bz) / 2) - 0.03, (az + bz) / 2, yaw, { cast: false });
    }
    if (bed.crop === 'fallow') continue;
    // Rows along the bed's longer side, plants along each row.
    const kind = bed.crop;
    const spacing = kind === 'alfalfa' ? 0.3 : kind === 'mint' ? 0.34 : kind === 'onion' ? 0.2 : 0.4;
    const rows = kind === 'alfalfa' ? 0.32 : kind === 'onion' ? 0.32 : 0.45;
    const minX = Math.min(...q.map((v) => v[0]));
    const maxX = Math.max(...q.map((v) => v[0]));
    const minZ = Math.min(...q.map((v) => v[1]));
    const maxZ = Math.max(...q.map((v) => v[1]));
    const alongX = maxX - minX > maxZ - minZ;
    for (let u = (alongX ? minZ : minX) + rows * 0.7; u < (alongX ? maxZ : maxX) - rows * 0.5; u += rows) {
      for (let v = (alongX ? minX : minZ) + spacing * 0.6; v < (alongX ? maxX : maxZ) - spacing * 0.4; v += spacing * (0.85 + r() * 0.3)) {
        const x = alongX ? v : u + (r() - 0.5) * 0.05;
        const z = alongX ? u + (r() - 0.5) * 0.05 : v;
        if (!inQuad(q, x, z) || r() < 0.06) continue;
        plant(kind, x, z, kind === 'alfalfa' ? 0.9 + r() * 0.5 : 0.85 + r() * 0.35);
      }
    }
  }
  // ---- the palm basins: alfalfa all over, in patches, thinner near the trunks and the berm.
  for (const bs of BASINS) {
    for (let z = bs.z0 + 0.6; z < bs.z1 - 0.5; z += 0.4) {
      for (let x = bs.x0 + 0.6; x < bs.x1 - 0.5; x += 0.38 + r() * 0.08) {
        const patchy = Math.sin(x * 0.9 + Math.sin(z * 0.7) * 2) + Math.sin(z * 1.1 + x * 0.3);
        if (patchy < -0.9 || r() < 0.12) continue;
        plant('alfalfa', x + (r() - 0.5) * 0.12, z + (r() - 0.5) * 0.12, 0.8 + r() * 0.5 + Math.max(0, patchy) * 0.15);
      }
    }
  }
  for (const k of Object.values(variants)) for (const g of k) g.dispose();
  void BLOCKS;
  return { beds: beds.length, plants };
}
