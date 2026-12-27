import { BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry } from 'three';
import { seeded } from '../world/models';
import { slab } from '../world/kit';
import type { TownBuild } from './town-build';
import { SEA } from './town-land-ground';

/** How one boat is painted: topsides, the band at the waterline, below it, and the rail. */
interface Livery { topsides: number; band: number; bottom: number; rail: number; inside: number }

const LIVERIES: Livery[] = [
  { topsides: 0xf1ede2, band: 0x1f4f74, bottom: 0x8a2f22, rail: 0x7a5a3a, inside: 0xc8bba0 },
  { topsides: 0x2c5f7f, band: 0xf2efe6, bottom: 0x7d2a20, rail: 0xe9e4d8, inside: 0xd8cfbc },
  { topsides: 0xb84a33, band: 0x1d1d1d, bottom: 0x2a2f35, rail: 0xe6dfcf, inside: 0xcfc4ad },
  { topsides: 0x2f6450, band: 0xe8c35a, bottom: 0x7a2c22, rail: 0x6b4c30, inside: 0xc2b393 },
  { topsides: 0xe6c45e, band: 0x22445e, bottom: 0x8a3224, rail: 0x2a3440, inside: 0xd6caa8 },
  { topsides: 0xf3f1ea, band: 0xb3422f, bottom: 0x1f3242, rail: 0x8a6a46, inside: 0xd2c6ac },
];

/** Small boats moored off the promenade and the pier, nodding on the swell, each by its buoy. */
export function boats(c: TownBuild): void {
  const r = seeded(5);
  const material = new MeshStandardMaterial({ name: 'boats', vertexColors: true, roughness: 0.5, envMapIntensity: 0.7, side: 2 });
  const moor: [number, number, number, number][] = [
    [-13.6, 69, 0.08, 6], [-11.8, 79, -0.05, 5], [-26.4, 74, 3.1, 6.5], [-40, 67.2, 1.62, 5.5], [-55, 67.5, 1.5, 7],
    [8, 67.4, -1.6, 5], [24, 68, -1.5, 6], [52, 67.6, 1.66, 5.5], [-84, 68.5, 1.4, 6], [-104, 70, 0.3, 5],
  ];
  const fleet = moor.map(([x, z, yaw, len], i) => {
    const mesh = new Mesh(boat(len, LIVERIES[i % LIVERIES.length], r() > 0.45 ? 'fishing' : 'open', r), material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.set(x, SEA, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw;
    mesh.name = 'boat';
    c.scene.add(mesh);
    // The buoy it is tied to, a few metres off its bow.
    const buoy = new Mesh(buoyShape(r() > 0.5 ? 0xe5622a : 0xf0ede4), material);
    const ahead = len * 0.5 + 2.2;
    buoy.position.set(x + Math.sin(yaw) * ahead, SEA, z + Math.cos(yaw) * ahead);
    buoy.name = 'mooring buoy';
    c.scene.add(buoy);
    return { mesh, buoy, phase: r() * 6.28, yaw };
  });
  c.ticks.push((_dt, now) => {
    for (const b of fleet) {
      const t = now + b.phase;
      b.mesh.position.y = SEA + Math.sin(t * 0.9) * 0.06 + Math.sin(t * 1.7) * 0.02;
      b.mesh.rotation.z = Math.sin(t * 0.7) * 0.035;
      b.mesh.rotation.x = Math.sin(t * 0.55 + 1) * 0.02;
      b.mesh.rotation.y = b.yaw + Math.sin(t * 0.13) * 0.05;
      b.buoy.position.y = SEA + Math.sin(t * 1.3 + 2) * 0.05;
      b.buoy.rotation.z = Math.sin(t * 1.1) * 0.12;
    }
  });
}

/** Where the hull is, for a point along it (s: 0 transom, 1 stem) and round it (u: 0 gunwale, 1 keel). */
export function hullPoint(L: number, s: number, u: number): [number, number, number] {
  const B = L * 0.37;
  // Full aft, a fine entry forward, a transom a little narrower than the beam.
  const half = (B / 2) * (s < 0.5 ? 0.86 + 0.14 * Math.sin((s / 0.5) * (Math.PI / 2)) : Math.pow(Math.max(0, Math.cos(((s - 0.5) / 0.5) * (Math.PI / 2))), 0.7));
  const sheer = 0.72 + 0.42 * Math.pow(s, 2.2);
  const keel = -0.42 + 0.3 * Math.pow(s, 3);
  // Round bilges aft, a sharper V toward the bow.
  const vee = 0.5 + 0.9 * s * s;
  const th = u * (Math.PI / 2);
  const y = sheer - (sheer - keel) * Math.pow(Math.sin(th), vee);
  // A little flare: the topsides lean out above the waterline.
  const flare = 1 + 0.06 * Math.max(0, (y - 0.1) / 0.6);
  const x = half * Math.pow(Math.cos(th), 0.45) * flare;
  // The stem rakes forward toward its top.
  const rake = s > 0.85 ? ((s - 0.85) / 0.15) * 0.35 * ((y - keel) / Math.max(sheer - keel, 0.1)) : 0;
  return [x, y, (s - 0.5) * L + rake];
}

/** One boat in one coloured mesh: a rounded hull with a raked stem, banded paint, and its fittings. */
export function boat(L: number, paint: Livery, kind: 'fishing' | 'open', r: () => number): BufferGeometry {
  const RINGS = 22;
  const AROUND = 9;
  const pos: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  const colours = { top: new Color(paint.topsides), band: new Color(paint.band), bottom: new Color(paint.bottom), rail: new Color(paint.rail), inside: new Color(paint.inside) };
  const paintAt = (y: number, u: number): Color => (u < 0.08 ? colours.rail : y < 0.02 ? colours.bottom : y < 0.13 ? colours.band : colours.top);
  // Both sides, from one gunwale under the keel to the other.
  const side = AROUND * 2;
  for (let i = 0; i <= RINGS; i++) {
    const s = i / RINGS;
    for (let k = 0; k <= side; k++) {
      const u = k <= AROUND ? k / AROUND : (side - k) / AROUND;
      const [x, y, z] = hullPoint(L, s, u);
      pos.push(k <= AROUND ? x : -x, y, z);
      const c = paintAt(y, u);
      col.push(c.r, c.g, c.b);
    }
  }
  const w = side + 1;
  for (let i = 0; i < RINGS; i++) for (let k = 0; k < side; k++) {
    const a = i * w + k;
    index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
  }
  // The transom: a fan from its middle.
  const mid = pos.length / 3;
  const [, ty] = hullPoint(L, 0, 0.6);
  pos.push(0, ty, -L / 2);
  col.push(colours.top.r, colours.top.g, colours.top.b);
  for (let k = 0; k < side; k++) index.push(mid, k + 1, k);
  // A floor inside, a little under the gunwale, in bare wood.
  const floor = pos.length / 3;
  for (let i = 0; i <= RINGS; i++) {
    const s = i / RINGS;
    const [x, y, z] = hullPoint(L, s, 0.55);
    pos.push(-x * 0.96, y, z, x * 0.96, y, z);
    col.push(colours.inside.r, colours.inside.g, colours.inside.b, colours.inside.r, colours.inside.g, colours.inside.b);
  }
  for (let i = 0; i < RINGS; i++) {
    const a = floor + i * 2;
    index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const parts: BufferGeometry[] = [g];
  const tinted = (geo: BufferGeometry, color: number, x: number, y: number, z: number): void => {
    const b = geo.index ? geo.toNonIndexed() : geo;
    b.translate(x, y, z);
    const cc = new Color(color);
    b.setAttribute('color', new Float32BufferAttribute(Array.from({ length: b.attributes.position.count * 3 }, (_, i) => [cc.r, cc.g, cc.b][i % 3]), 3));
    if (b.attributes.uv) b.deleteAttribute('uv');
    parts.push(b);
  };
  const box = (bw: number, bh: number, bd: number, x: number, y: number, z: number, color: number): void => tinted(slab(bw, bh, bd, new MeshStandardMaterial(), 0.03).geometry.clone(), color, x, y, z);
  const beamAt = (s: number): number => hullPoint(L, s, 0)[0] * 2;
  const deckAt = (s: number): number => hullPoint(L, s, 0.55)[1];
  if (kind === 'fishing') {
    const s = 0.42;
    const zc = (s - 0.5) * L;
    const bw = beamAt(s) * 0.66;
    const y0 = deckAt(s);
    // Wheelhouse: white sides, a band of dark windows, a roof in the boat's band colour.
    box(bw, 0.62, L * 0.22, 0, y0 + 0.31, zc, 0xeeebe3);
    box(bw + 0.02, 0.34, L * 0.22 + 0.02, 0, y0 + 0.79, zc, 0x1b232b);
    box(bw + 0.12, 0.06, L * 0.25, 0, y0 + 0.99, zc, paint.band);
    // Mast with a cross bar and a small radar.
    tinted(new CylinderGeometry(0.035, 0.045, 2.2, 6), 0xd8d4ca, 0, y0 + 2.05, zc - L * 0.06);
    box(0.7, 0.04, 0.04, 0, y0 + 2.6, zc - L * 0.06, 0xd8d4ca);
    box(0.42, 0.06, 0.12, 0, y0 + 1.12, zc + L * 0.04, 0x2a2e33);
    // Fenders hung over the side and a lifebuoy on the wheelhouse.
    for (const f of [0.3, 0.55]) tinted(new CylinderGeometry(0.09, 0.09, 0.42, 8), r() > 0.5 ? 0x2b5fa0 : 0xe0662e, beamAt(f) / 2 + 0.08, hullPoint(L, f, 0)[1] - 0.25, (f - 0.5) * L);
    const ring = new TorusGeometry(0.2, 0.05, 6, 14);
    tinted(ring, 0xe5542a, 0, y0 + 0.5, zc - L * 0.11 - 0.06);
    // A fish box and a coil of rope on the stern deck.
    box(0.6, 0.28, 0.4, 0.1, deckAt(0.15) + 0.14, (0.15 - 0.5) * L, 0x3d7aa8);
    tinted(new TorusGeometry(0.16, 0.05, 5, 10).rotateX(Math.PI / 2), 0xb9a77c, -0.25, deckAt(0.12) + 0.05, (0.12 - 0.5) * L);
  } else {
    // Thwarts across the hull, a pair of oars along them, an outboard on the transom.
    for (const s of [0.32, 0.58]) box(beamAt(s) * 0.9, 0.05, 0.24, 0, hullPoint(L, s, 0)[1] - 0.2, (s - 0.5) * L, 0x9c8462);
    for (const k of [-1, 1]) box(0.06, 0.04, L * 0.55, k * beamAt(0.45) * 0.22, hullPoint(L, 0.45, 0)[1] - 0.14, -L * 0.02, 0xb59a6c);
    box(0.28, 0.32, 0.36, 0, deckAt(0) + 0.6, -L / 2 - 0.16, 0x2a2b2e);
    box(0.07, 0.6, 0.1, 0, deckAt(0) + 0.15, -L / 2 - 0.2, 0x3a3b3f);
  }
  return mergeColoured(parts);
}

function buoyShape(color: number): BufferGeometry {
  const parts = [new SphereGeometry(0.32, 12, 8)];
  const col = new Color(color);
  const g = mergeColoured(parts.map((p) => {
    const b = p.toNonIndexed();
    b.setAttribute('color', new Float32BufferAttribute(Array.from({ length: b.attributes.position.count * 3 }, (_, i) => [col.r, col.g, col.b][i % 3]), 3));
    return b;
  }));
  return g;
}

function mergeColoured(parts: BufferGeometry[]): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  for (const p of parts.map((x) => (x.index ? x.toNonIndexed() : x))) {
    if (!p.attributes.normal) p.computeVertexNormals();
    const a = p.attributes.position;
    const n = p.attributes.normal;
    const c = p.attributes.color;
    for (let i = 0; i < a.count; i++) { pos.push(a.getX(i), a.getY(i), a.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); col.push(c.getX(i), c.getY(i), c.getZ(i)); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}
