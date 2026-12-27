import { Color, CylinderGeometry, IcosahedronGeometry, Matrix4, OctahedronGeometry, Quaternion, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry, type Material } from 'three';
import type { OpenBuild } from '../../open/build';
import type { Pastime } from '../../open/crowd';
import { hashed, metreBox, vary, type Mason } from './mason';
import type { Palette } from './materials';
import type { ShopFront } from './houses';

/**
 * What the shops show: counters at hand height, crates and stacked boxes of dates, olive tins
 * and bottles of oil, phone cards and boxes, a barber's chair and mirror, sacks and crates of
 * fruit, baskets and hanging shawls, a tea house's tables on the pavement. Each shop has an
 * awning of cloth or palm fronds over its opening. The goods go deep into the room, so a shop
 * front is never a flat picture.
 */

const DATE_BROWN = [0x4a2716, 0x5a3220, 0x3b1d10, 0x6b3a1e];
const CRATE = 0x9a7a52;
const BOX = [0xc9a26b, 0xd8b98a, 0xb88a52];
const AWNING = [[0x2f6f8f, 0xe8e2d2], [0xb84a3a, 0xe8e2d2], [0x3f7a4a, 0xe8d8a8], [0xd9a23a, 0x7a3a2a], [0x6a4a8a, 0xe8e2d2]];

/** A shop's own frame: x along the opening (its left as one looks out), z out of the shop, y up; origin on the front at the ground. */
class Front {
  private readonly m: Matrix4;
  constructor(private readonly mason: Mason, s: ShopFront) {
    this.m = new Matrix4().compose(new Vector3(s.x, 0, s.z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), s.yaw), new Vector3(1, 1, 1));
  }
  put(material: Material, g: BufferGeometry, colour: number | Color, x: number, y: number, z: number, yaw = 0, sx = 1, sy = 1, sz = 1): void {
    const l = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw), new Vector3(sx, sy, sz));
    g.applyMatrix4(l).applyMatrix4(this.m);
    this.mason.add(material, g, colour, { cast: false });
  }
  box(material: Material, colour: number | Color, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0): void {
    this.put(material, metreBox(w, h, d), colour, x, y, z, yaw);
  }
  world(x: number, z: number): { x: number; z: number } { const v = new Vector3(x, 0, z).applyMatrix4(this.m); return { x: v.x, z: v.z }; }
}

/** Dress every shop; returns where people stop to look or buy. */
export function stock(b: OpenBuild, p: Palette, m: Mason, shops: readonly ShopFront[]): Pastime[] {
  const out: Pastime[] = [];
  for (const s of shops) {
    const r = hashed(s.seed * 7 + 3);
    const f = new Front(m, s);
    const w = s.w;
    const D = s.depth;
    // Awning over the opening.
    if (s.kind !== 'closed') awning(f, p, r, w, s.kind === 'dates' || r() < 0.3);
    switch (s.kind) {
      case 'dates': dates(f, p, r, w, D, s.counter); break;
      case 'olives': olives(f, p, r, w, D); break;
      case 'phone': phone(f, p, r, w, D); break;
      case 'barber': barber(f, p, r, w, D); break;
      case 'grocer': grocer(f, p, r, w, D); break;
      case 'crafts': crafts(f, p, r, w, D); break;
      case 'tea': tea(f, p, r, w, D); break;
      case 'closed': closed(f, p, w); break;
    }
    if (s.kind !== 'closed' && s.kind !== 'tea' && s.kind !== 'barber') {
      const at = f.world((r() - 0.5) * (w - 1), 1.2);
      out.push({ kind: 'stall', x: at.x, z: at.z, yaw: s.yaw + Math.PI });
    }
    const cz = s.counter ?? -0.35;
    if (s.kind !== 'closed') b.world.box(`counter-${s.seed}`, f.world(0, cz).x, f.world(0, cz).z, w - 0.3, 0.5, { yaw: s.yaw, y1: 1 });
  }
  return out;
}

function awning(f: Front, p: Palette, r: () => number, w: number, fronds: boolean): void {
  const depth = 1.3 + r() * 0.5;
  const y0 = 3.05;
  const drop = 0.45;
  const slope = Math.atan2(drop, depth);
  if (fronds) {
    // Palm fronds laid on a frame of palm ribs.
    f.box(p.frond, vary(0xb49a6a, r, 0.1), 0, y0 - drop / 2, depth / 2, w + 0.4, 0.06, Math.hypot(depth, drop));
    for (const x of [-w / 2 - 0.1, w / 2 + 0.1]) f.box(p.palmWood, 0x6e5a43, x, (y0 - drop) / 2, depth - 0.05, 0.08, y0 - drop, 0.08);
  } else {
    const [a, c] = AWNING[Math.floor(r() * AWNING.length)];
    const n = Math.max(3, Math.round(w / 0.35));
    for (let i = 0; i < n; i++) f.put(p.cloth, metreBox(w / n + 0.002, 0.02, Math.hypot(depth, drop)), i % 2 ? a : c, -w / 2 + ((i + 0.5) * w) / n, y0 - drop / 2, depth / 2, 0, 1, 1, 1);
    // The valance along the front edge.
    for (let i = 0; i < n; i++) f.box(p.cloth, i % 2 ? a : c, -w / 2 + ((i + 0.5) * w) / n, y0 - drop - 0.12, depth, w / n, 0.24, 0.01);
  }
  void slope;
}

/** What a heap is made of: piece size (x, y, z radii), colours, and how many to a square metre of its top. */
type Piece = 'date' | 'olive-green' | 'olive-black' | 'lemon' | 'orange' | 'tomato' | 'onion' | 'herb' | 'hibiscus' | 'grain' | 'bean' | 'lentil';
const PIECES: Readonly<Record<Piece, { size: [number, number, number]; colours: readonly number[]; per: number; base: number }>> = {
  date: { size: [0.022, 0.013, 0.013], colours: [0x4a2414, 0x5e2e18, 0x3a1a0c, 0x6e3a1c, 0x542a14], per: 1500, base: 0x2e160a },
  'olive-green': { size: [0.014, 0.011, 0.011], colours: [0x6a7a2a, 0x7a8a34, 0x5a6a22, 0x8a8a3a], per: 2600, base: 0x3f4a18 },
  'olive-black': { size: [0.013, 0.011, 0.011], colours: [0x2a2218, 0x3a2a22, 0x1e1a14, 0x4a3328], per: 2600, base: 0x1a1410 },
  lemon: { size: [0.042, 0.034, 0.034], colours: [0xe8d23a, 0xf0dc4a, 0xd8c030, 0xc8c43a], per: 260, base: 0x9a8a2a },
  orange: { size: [0.045, 0.042, 0.045], colours: [0xe8822a, 0xf08a30, 0xd8701e], per: 220, base: 0x9a4a14 },
  tomato: { size: [0.038, 0.03, 0.038], colours: [0xc8321e, 0xb82a1a, 0xd8442a], per: 300, base: 0x7a1a10 },
  onion: { size: [0.04, 0.036, 0.04], colours: [0xc9a86a, 0xb88a52, 0xd8b87a, 0x9a5a4a], per: 260, base: 0x7a5a3a },
  herb: { size: [0.02, 0.004, 0.012], colours: [0x5a6a3a, 0x6a7a44, 0x4a5a30, 0x7a7a4a], per: 3200, base: 0x3a4422 },
  hibiscus: { size: [0.02, 0.005, 0.014], colours: [0x6a1420, 0x7a1a28, 0x5a1018, 0x8a2430], per: 3200, base: 0x3a0a10 },
  grain: { size: [0.008, 0.005, 0.006], colours: [0xe8e2d2, 0xd8d0bc, 0xf0ece0], per: 5000, base: 0xc8c0aa },
  bean: { size: [0.012, 0.008, 0.009], colours: [0x8a4a2a, 0x7a3a22, 0x9a5a34], per: 4000, base: 0x5a2a18 },
  lentil: { size: [0.009, 0.004, 0.009], colours: [0xd9a23a, 0xc98a2a, 0xe8b24a], per: 5000, base: 0xa86a1a },
};

/**
 * A heap of small things (dates, olives, lemons, dried herbs) on a tray or in a box: a low mound
 * the colour of what is in it, and on it the pieces themselves, each turned its own way and in
 * its own shade, as many as cover the top. Seen from a step away you can count the dates.
 */
function heap(f: Front, p: Palette, r: () => number, kind: Piece, x: number, y: number, z: number, w: number, d: number, h: number): void {
  const k = PIECES[kind];
  const dome = new SphereGeometry(0.5, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  f.put(p.goods, dome, k.base, x, y, z, 0, w, h * 2, d);
  const n = Math.min(240, Math.round(k.per * w * d * 0.78));
  const flat = kind === 'herb' || kind === 'hibiscus' || kind === 'lentil';
  for (let i = 0; i < n; i++) {
    // Even over the top's ellipse (golden angle), jittered.
    const t = Math.sqrt((i + 0.5) / n) * 0.96;
    const a = i * 2.39996 + r() * 0.5;
    const u = Math.cos(a) * t;
    const v = Math.sin(a) * t;
    const top = h * Math.sqrt(Math.max(0, 1 - t * t));
    const g = new OctahedronGeometry(1, 0);
    const [sx, sy, sz] = k.size;
    const s = 0.85 + r() * 0.3;
    g.scale(sx * s, sy * s, sz * s);
    if (flat) g.rotateZ((r() - 0.5) * 0.8);
    f.put(p.goods, g, vary(k.colours[Math.floor(r() * k.colours.length)], r, 0.05), x + (u * w) / 2, y + top + sy * 0.3, z + (v * d) / 2, r() * Math.PI * 2);
  }
}

/** A mound of one colour is a heap of whatever that colour stands for. */
function mound(f: Front, p: Palette, colour: number, x: number, y: number, z: number, w: number, d: number, h: number, r: () => number = hashed(colour)): void {
  const kind: Piece = colour === 0xe8822a ? 'orange' : colour === 0xc8321e ? 'tomato' : colour === 0xc9a86a ? 'onion' : colour === 0xe8d23a ? 'lemon'
    : colour === 0x6a8a2a || colour === 0x6a7a2a ? 'olive-green' : colour === 0x3a3a22 ? 'olive-black' : colour === 0xe8e2d2 ? 'grain' : colour === 0x8a4a2a ? 'bean'
      : colour === 0xd9b23a ? 'lentil' : colour === 0x3a5a2a ? 'herb' : 'date';
  heap(f, p, r, kind, x, y, z, w, d, h);
}

function crate(f: Front, p: Palette, r: () => number, x: number, y: number, z: number, fill: number): void {
  // Slatted: a frame with gaps between the boards, the fruit heaped above the rim.
  const c = vary(CRATE, r, 0.12);
  for (const sz of [-0.19, 0.19]) f.box(p.wood, c, x, y + 0.13, z + sz, 0.55, 0.26, 0.02);
  for (const sx of [-0.265, 0.265]) for (const yy of [0.05, 0.13, 0.21]) f.box(p.wood, c, x + sx, y + yy, z, 0.02, 0.06, 0.38);
  f.box(p.wood, c, x, y + 0.01, z, 0.55, 0.02, 0.4);
  mound(f, p, fill, x, y + 0.2, z, 0.5, 0.36, 0.09, r);
}

/** A round basket of palm leaf: woven bands in two shades, a thick rim, open at the top. */
function basket(f: Front, p: Palette, r: () => number, x: number, y: number, z: number, rad: number, h: number, fill: Piece | null): void {
  const bands = Math.max(3, Math.round(h / 0.045));
  const light = vary(0xc9a86a, r, 0.08);
  const dark = vary(0x9a7a4a, r, 0.08);
  for (let i = 0; i < bands; i++) {
    const t = i / bands;
    const g = new CylinderGeometry(rad * (0.86 + 0.14 * ((i + 1) / bands)), rad * (0.86 + 0.14 * t), h / bands + 0.002, 14, 1, true);
    f.put(p.frond, g, i % 2 ? light : dark, x, y + (i + 0.5) * (h / bands), z, i * 0.4);
  }
  f.put(p.frond, new TorusGeometry(rad, 0.018, 4, 16).rotateX(Math.PI / 2), dark, x, y + h, z);
  f.put(p.frond, new CylinderGeometry(rad * 0.86, rad * 0.86, 0.01, 14), dark, x, y + 0.005, z);
  if (fill) heap(f, p, r, fill, x, y + h - 0.04, z, rad * 1.8, rad * 1.8, rad * 0.5);
}

/** A shop's balance: a post, a beam, two brass pans on chains, weights beside it. */
function scales(f: Front, p: Palette, x: number, y: number, z: number): void {
  f.box(p.metal, 0x5a5048, x, y + 0.01, z, 0.36, 0.02, 0.16);
  f.put(p.metal, new CylinderGeometry(0.012, 0.016, 0.34, 6), 0x8a7a4a, x, y + 0.18, z);
  f.box(p.metal, 0x8a7a4a, x, y + 0.35, z, 0.42, 0.015, 0.015);
  for (const s of [-1, 1]) {
    f.put(p.metal, new CylinderGeometry(0.003, 0.003, 0.2, 3), 0x6a5a3a, x + s * 0.2, y + 0.25, z);
    f.put(p.metal, new CylinderGeometry(0.075, 0.06, 0.02, 12), 0xb8943a, x + s * 0.2, y + 0.15, z);
  }
  for (let i = 0; i < 3; i++) f.put(p.metal, new CylinderGeometry(0.018 - i * 0.004, 0.02 - i * 0.004, 0.03, 8), 0x7a6a42, x + 0.28 + i * 0.045, y + 0.015, z + 0.05);
}

/** Bunches of dates on their strands, hung from a rail: amber or red fruit on yellow stalks. */
function hangingBunch(f: Front, p: Palette, r: () => number, x: number, y: number, z: number): void {
  const strands = 9 + Math.floor(r() * 6);
  const fruit = r() < 0.5 ? [0xb8642a, 0xc8742e, 0xa8541e] : [0x9a2a1a, 0xaa3a22, 0x8a2416];
  f.put(p.frond, new CylinderGeometry(0.012, 0.016, 0.3, 5), 0xc9a24a, x, y - 0.15, z);
  for (let i = 0; i < strands; i++) {
    const a = (i / strands) * Math.PI * 2 + r();
    const len = 0.35 + r() * 0.25;
    const ox = Math.cos(a) * 0.06;
    const oz = Math.sin(a) * 0.06;
    f.put(p.frond, new CylinderGeometry(0.004, 0.004, len, 3), 0xd9b25a, x + ox, y - 0.3 - len / 2, z + oz, 0);
    for (let k = 0; k < 6; k++) {
      const g = new OctahedronGeometry(1, 0).scale(0.012, 0.02, 0.012);
      f.put(p.goods, g, vary(fruit[k % 3], r, 0.06), x + ox * (1.2 + k * 0.15) + (r() - 0.5) * 0.03, y - 0.34 - (k / 6) * len, z + oz * (1.2 + k * 0.15) + (r() - 0.5) * 0.03);
    }
  }
}

/** A small price card: a light face with dark marks of writing. */
function priceCard(f: Front, p: Palette, r: () => number, x: number, y: number, z: number, yaw = 0): void {
  f.box(p.paint, 0xf2ede0, x, y, z, 0.16, 0.1, 0.005, yaw);
  for (let i = 0; i < 2; i++) f.box(p.paint, r() < 0.5 ? 0x8a1f1a : 0x1a1a1a, x + (r() - 0.5) * 0.03, y + 0.02 - i * 0.04, z + 0.004, 0.08 + r() * 0.04, 0.014, 0.003, yaw);
}

/** A jar of glazed clay, lidded. */
function jar(f: Front, p: Palette, r: () => number, x: number, y: number, z: number, colour: number): void {
  f.put(p.goods, new SphereGeometry(0.1, 10, 7), vary(colour, r, 0.05), x, y + 0.12, z, 0, 1, 1.3, 1);
  f.put(p.goods, new CylinderGeometry(0.05, 0.06, 0.05, 10), vary(colour, r, 0.05), x, y + 0.26, z);
  f.put(p.wood, new CylinderGeometry(0.055, 0.055, 0.02, 10), 0x6a5038, x, y + 0.29, z);
}

/** A box of dates for sale: card, a printed band and a cellophane window over the fruit. */
function dateBox(f: Front, p: Palette, r: () => number, x: number, y: number, z: number, yaw = 0): void {
  const band = [0x8a1f22, 0x2f6f3a, 0xc9a23a, 0x2a4a7a][Math.floor(r() * 4)];
  f.box(p.goods, vary(0xe8dcc0, r, 0.04), x, y + 0.04, z, 0.3, 0.08, 0.2, yaw);
  f.box(p.goods, band, x, y + 0.081, z, 0.3, 0.003, 0.07, yaw);
  f.box(p.goods, 0x4a2414, x, y + 0.082, z + 0.06 * Math.cos(yaw), 0.2, 0.002, 0.05, yaw);
}

function counter(f: Front, p: Palette, r: () => number, w: number, colour?: number, z = -0.35): void {
  // At hand height, inside the opening's reveal: nobody has to bend to serve over it.
  f.box(p.wood, colour ?? vary(0x8a6a48, r, 0.08), 0, 0.47, z, w - 0.3, 0.94, 0.5);
  f.box(p.wood, 0x6a5038, 0, 0.955, z, w - 0.25, 0.03, 0.56);
}

function dates(f: Front, p: Palette, r: () => number, w: number, D: number, cz = -0.35): void {
  counter(f, p, r, w, 0x7a5a3a, cz);
  // Trays of dates on the counter, four kinds, with a clear place in the middle for a box.
  for (let i = 0; i < 4; i++) {
    const x = -w / 2 + 0.6 + i * ((w - 1.2) / 3);
    if (Math.abs(x) < 0.5) continue;
    f.box(p.metal, 0xb8b2a4, x, 0.98, cz, 0.5, 0.03, 0.38);
    mound(f, p, DATE_BROWN[i % 4], x, 0.99, cz, 0.46, 0.34, 0.08);
  }
  // Crates stacked behind, boxes on shelves along the back wall.
  for (let row = 0; row < 3; row++) for (let i = 0; i < Math.floor(w / 0.6); i++) {
    if (r() < 0.15) continue;
    crate(f, p, r, -w / 2 + 0.4 + i * 0.6, row * 0.27, -D + 1.2 + (row === 0 ? 0 : 0), DATE_BROWN[Math.floor(r() * 4)]);
    if (row > 0) break;
  }
  shelves(f, p, r, w, D, (x, y, z) => f.box(p.goods, BOX[Math.floor(r() * BOX.length)], x, y + 0.1, z, 0.36, 0.2, 0.26));
  // Boxes stacked by the door.
  for (let i = 0; i < 5; i++) f.box(p.goods, BOX[i % 3], w / 2 - 0.4, 0.12 + i * 0.22, -1.2, 0.5, 0.22, 0.36, (r() - 0.5) * 0.2);
  // The scales at one end of the counter, a pile of packed boxes at the other, a card on each tray.
  scales(f, p, -w / 2 + 0.45, 0.97, cz - 0.05);
  for (let i = 0; i < 4; i++) dateBox(f, p, r, w / 2 - 0.45, 0.97 + i * 0.081, cz + (r() - 0.5) * 0.04, (r() - 0.5) * 0.15);
  for (let i = 0; i < 4; i++) priceCard(f, p, r, -w / 2 + 0.6 + i * ((w - 1.2) / 3), 1.12, cz + 0.2);
  // Bunches on their stalks hung under the lintel, baskets of loose dates on the floor in front.
  for (let i = 0; i < 3; i++) hangingBunch(f, p, r, -w / 2 + 0.5 + i * ((w - 1) / 2), 2.62, 0.05);
  basket(f, p, r, -w / 2 + 0.35, 0, 0.45, 0.24, 0.32, 'date');
  basket(f, p, r, -w / 2 + 0.9, 0, 0.55, 0.2, 0.28, 'date');
}

function olives(f: Front, p: Palette, r: () => number, w: number, D: number): void {
  counter(f, p, r, w);
  // Open tubs of olives, green and black, on the counter.
  for (let i = 0; i < 3; i++) {
    const x = -w / 2 + 0.7 + i * ((w - 1.4) / 2);
    f.put(p.goods, new CylinderGeometry(0.2, 0.18, 0.18, 12), 0xd8d2c0, x, 1.04, -0.35);
    mound(f, p, i % 2 ? 0x3a3a22 : 0x6a7a2a, x, 1.12, -0.35, 0.36, 0.36, 0.06);
  }
  shelves(f, p, r, w, D, (x, y, z) => {
    if (r() < 0.5) f.put(p.goods, new CylinderGeometry(0.07, 0.07, 0.28, 8), r() < 0.5 ? 0x5a6a1a : 0xc9a23a, x, y + 0.14, z);
    else f.put(p.metal, new CylinderGeometry(0.12, 0.12, 0.3, 10), 0xc9c3a5, x, y + 0.15, z);
  });
  // Tins stacked as a pyramid at the door.
  for (let row = 0; row < 3; row++) for (let i = 0; i < 3 - row; i++) f.put(p.metal, new CylinderGeometry(0.13, 0.13, 0.3, 10), row % 2 ? 0x3f7a4a : 0xc9c3a5, -w / 2 + 0.3 + i * 0.28 + row * 0.14, 0.15 + row * 0.3, -1.1);
  // Jars of oil and pickled lemons on the counter's end; baskets of dried herbs and hibiscus out front; a card on each tub.
  for (let i = 0; i < 3; i++) jar(f, p, r, w / 2 - 0.35, 0.96, -0.5 + i * 0.22, [0xc9a23a, 0x6a7a2a, 0xd8c84a][i]);
  basket(f, p, r, w / 2 - 0.3, 0, 0.5, 0.22, 0.3, 'herb');
  basket(f, p, r, w / 2 - 0.85, 0, 0.6, 0.22, 0.3, 'hibiscus');
  basket(f, p, r, w / 2 - 1.4, 0, 0.5, 0.2, 0.28, 'lemon');
  for (let i = 0; i < 3; i++) priceCard(f, p, r, -w / 2 + 0.7 + i * ((w - 1.4) / 2), 1.3, -0.15);
}

function phone(f: Front, p: Palette, r: () => number, w: number, D: number): void {
  // A glass counter, lit from inside, and boxes and posters on the wall.
  f.box(p.lit, 0xffffff, 0, 0.5, -0.4, w - 0.4, 0.9, 0.5);
  f.box(p.metal, 0xb8b8b8, 0, 0.97, -0.4, w - 0.35, 0.04, 0.55);
  for (let i = 0; i < 6; i++) f.box(p.paint, [0xd23a3a, 0x2a6ac8, 0xf2c230, 0x3aa86a, 0xffffff, 0x8a3ac8][i], -w / 2 + 0.4 + i * ((w - 0.8) / 5), 2.0 + (i % 2) * 0.3, -D + 0.06, 0.45, 0.6, 0.02);
  shelves(f, p, r, w, D, (x, y, z) => f.box(p.goods, [0xffffff, 0x222222, 0x2a6ac8][Math.floor(r() * 3)], x, y + 0.08, z, 0.22, 0.16, 0.12));
  // A plastic chair outside for the man who keeps it.
  f.box(p.paint, 0xe8e6e0, w / 2 + 0.6, 0.23, 0.9, 0.45, 0.04, 0.45);
}

function barber(f: Front, p: Palette, r: () => number, w: number, D: number): void {
  // Mirror on the back wall, a chair in front of it, a shelf of bottles.
  f.box(p.glass, 0x9fb4c0, 0, 1.5, -D + 0.08, Math.min(2, w - 0.6), 1.0, 0.03);
  f.box(p.paint, 0x8a1f22, 0, 0.55, -D + 1.1, 0.6, 0.12, 0.55);
  f.box(p.paint, 0x8a1f22, 0, 0.95, -D + 0.85, 0.6, 0.7, 0.1);
  f.box(p.metal, 0x8a8a8a, 0, 0.25, -D + 1.1, 0.12, 0.5, 0.12);
  for (let i = 0; i < 7; i++) f.put(p.goods, new CylinderGeometry(0.035, 0.035, 0.2, 6), [0x2a6ac8, 0xd8d2c0, 0x3aa86a, 0xc9a23a][i % 4], -0.8 + i * 0.26, 1.03, -D + 0.25);
  f.box(p.wood, 0x6a5038, 0, 0.92, -D + 0.25, 2, 0.04, 0.3);
  // The striped pole by the door.
  f.put(p.paint, new CylinderGeometry(0.05, 0.05, 0.9, 8), 0xd23a3a, w / 2 + 0.25, 2.0, 0.12);
  void r;
}

function grocer(f: Front, p: Palette, r: () => number, w: number, _D: number): void {
  // Crates out on the step in a slope toward the street: oranges, tomatoes, onions, lemons.
  const fruit = [0xe8822a, 0xc8321e, 0xc9a86a, 0xe8d23a, 0x6a8a2a];
  for (let i = 0; i < Math.floor((w - 0.3) / 0.6); i++) for (let row = 0; row < 2; row++) {
    const x = -w / 2 + 0.45 + i * 0.6;
    f.box(p.wood, 0x6a5038, x, 0.25 + row * 0.2, 0.35 - row * 0.42, 0.56, 0.5 + row * 0.4, 0.4);
    crate(f, p, r, x, 0.5 + row * 0.4, 0.35 - row * 0.42, fruit[Math.floor(r() * fruit.length)]);
  }
  // Sacks of rice and beans inside, their mouths rolled down.
  for (let i = 0; i < 4; i++) {
    const x = -w / 2 + 0.5 + i * ((w - 1) / 3);
    f.put(p.cloth, new CylinderGeometry(0.24, 0.28, 0.6, 10), 0xd9cfb4, x, 0.3, -1.4);
    mound(f, p, [0xe8e2d2, 0x8a4a2a, 0xd9b23a, 0x3a5a2a][i], x, 0.6, -1.4, 0.44, 0.44, 0.08);
  }
  // Strings of garlic and dried peppers hanging; a scale on an upturned crate; baskets of lemons and herbs.
  for (let i = 0; i < 3; i++) {
    const x = w / 2 - 0.3 - i * 0.25;
    for (let k = 0; k < 8; k++) f.put(p.goods, new IcosahedronGeometry(1, 0).scale(0.03, 0.035, 0.03), vary(i === 1 ? 0x9a1f1a : 0xe8e0cc, r, 0.05), x + (r() - 0.5) * 0.04, 2.45 - k * 0.07, 0.15 + (r() - 0.5) * 0.04);
    f.put(p.frond, new CylinderGeometry(0.004, 0.004, 0.6, 3), 0xc9a86a, x, 2.42, 0.15);
  }
  basket(f, p, r, -w / 2 - 0.15, 0, 0.75, 0.22, 0.3, 'lemon');
  basket(f, p, r, -w / 2 - 0.2, 0, 1.25, 0.2, 0.26, 'herb');
  scales(f, p, -w / 2 + 0.5, 0.92, -0.9);
  for (let i = 0; i < 3; i++) priceCard(f, p, r, -w / 2 + 0.45 + i * 0.6, 0.98, 0.58, 0.2);
}

function crafts(f: Front, p: Palette, r: () => number, w: number, D: number): void {
  // Baskets of palm leaf stacked by the door; shawls and rugs hanging in the opening.
  for (let i = 0; i < 4; i++) basket(f, p, r, -w / 2 + 0.4, i * 0.27, 0.3, 0.28 - i * 0.04, 0.27, null);
  basket(f, p, r, -w / 2 + 1.0, 0, 0.45, 0.3, 0.18, null);
  const cloth = [0x111111, 0xe8731e, 0xf2c230, 0x2f8f3a, 0xc2272d, 0x4a6fa5];
  for (let i = 0; i < 4; i++) {
    const x = -w / 2 + 0.5 + i * ((w - 1) / 3);
    f.box(p.cloth, i % 2 ? 0x4a6fa5 : 0xe8e2d2, x, 1.7, -0.1, 0.6, 1.5, 0.01);
    // The five colours of Siwan embroidery as bands.
    for (let k = 0; k < 3; k++) f.box(p.cloth, cloth[(i + k) % 6], x, 1.1 + k * 0.12, -0.09, 0.6, 0.05, 0.012);
  }
  f.box(p.metal, 0x3a3a3a, 0, 2.5, -0.1, w - 0.2, 0.03, 0.03);
  shelves(f, p, r, w, D, (x, y, z) => f.put(p.goods, new CylinderGeometry(0.1, 0.08, 0.2, 8), [0x8a5a3a, 0xc9a86a, 0x2f6f8f][Math.floor(r() * 3)], x, y + 0.1, z));
}

function tea(f: Front, p: Palette, r: () => number, w: number, D: number): void {
  counter(f, p, r, w, 0x5a4030);
  // The urn and the glasses on the counter.
  f.put(p.metal, new CylinderGeometry(0.16, 0.18, 0.5, 12), 0xc9c3b5, -w / 2 + 0.5, 1.2, -0.35);
  for (let i = 0; i < 8; i++) f.put(p.glass, new CylinderGeometry(0.03, 0.025, 0.09, 8), 0xc8783a, -0.6 + i * 0.12, 1.0, -0.3);
  shelves(f, p, r, w, D, (x, y, z) => f.box(p.goods, [0xd8c8a8, 0x7a3a2a, 0xe8e2d2][Math.floor(r() * 3)], x, y + 0.09, z, 0.2, 0.18, 0.15));
}

function closed(f: Front, p: Palette, w: number): void {
  // A shutter down, painted long ago.
  f.box(p.metal, 0x6e6a62, 0, 1.35, -0.12, w, 2.7, 0.04);
  for (let y = 0.1; y < 2.7; y += 0.1) f.box(p.metal, 0x5e5a52, 0, y, -0.09, w, 0.015, 0.02);
}

/** Shelves along the back wall and one side, filled by `put(x, y, z)` at each place on them. */
function shelves(f: Front, p: Palette, r: () => number, w: number, D: number, put: (x: number, y: number, z: number) => void): void {
  for (const y of [0.4, 0.95, 1.5, 2.05]) {
    f.box(p.wood, 0x6a5038, 0, y, -D + 0.3, w - 0.3, 0.04, 0.42);
    for (let x = -w / 2 + 0.35; x < w / 2 - 0.3; x += 0.32) if (r() < 0.8) put(x + (r() - 0.5) * 0.05, y + 0.02, -D + 0.3);
  }
  // Uprights.
  for (const x of [-w / 2 + 0.17, w / 2 - 0.17]) f.box(p.wood, 0x5a4030, x, 1.2, -D + 0.3, 0.05, 2.4, 0.42);
}

export type StallKind = 'dates' | 'veg' | 'herbs' | 'baskets';

/**
 * A market stall on the square: a trestle table under a cloth or frond shade on four poles,
 * heaped with dates, vegetables, dried herbs or palm-leaf baskets; crates under it, a stool for
 * whoever keeps it. Facing `yaw` (the customer's side is +z in its own frame).
 */
export function marketStall(m: Mason, p: Palette, x: number, z: number, yaw: number, seed: number, kind: StallKind): void {
  const r = hashed(seed);
  const f = new Front(m, { kind: 'grocer', x, z, yaw, w: 2.2, depth: 1.2, seed });
  // Table.
  f.box(p.wood, vary(0x8a6a48, r, 0.08), 0, 0.82, 0, 2.0, 0.05, 0.9);
  for (const [a, c] of [[-0.9, -0.38], [0.9, -0.38], [-0.9, 0.38], [0.9, 0.38]] as const) f.box(p.wood, 0x5a4228, a, 0.4, c, 0.05, 0.8, 0.05);
  // Shade on four poles, sloping to the front.
  for (const [a, c] of [[-1.1, -0.7], [1.1, -0.7], [-1.1, 0.75], [1.1, 0.75]] as const) f.put(p.palmWood, new CylinderGeometry(0.035, 0.04, c < 0 ? 2.3 : 2.05, 6), 0x6e5a43, a, (c < 0 ? 2.3 : 2.05) / 2, c);
  if (r() < 0.5) {
    const [a, c] = AWNING[Math.floor(r() * AWNING.length)];
    for (let i = 0; i < 6; i++) f.box(p.cloth, i % 2 ? a : c, -1.1 + (i + 0.5) * (2.2 / 6), 2.18, 0.02, 2.2 / 6 + 0.002, 0.02, 1.6);
  } else {
    for (let i = 0; i < 11; i++) f.box(p.frond, vary(0xb49a6a, r, 0.14), -1.1 + (i + 0.5) * 0.2, 2.2 + r() * 0.03, 0.02, 0.19, 0.03, 1.75);
  }
  // Goods.
  if (kind === 'dates') {
    for (let i = 0; i < 3; i++) heap(f, p, r, 'date', -0.62 + i * 0.62, 0.85, 0.05, 0.5, 0.5, 0.12);
    for (let i = 0; i < 3; i++) priceCard(f, p, r, -0.62 + i * 0.62, 1.05, 0.38);
    hangingBunch(f, p, r, -0.7, 2.1, 0.6);
    hangingBunch(f, p, r, 0.7, 2.1, 0.6);
  } else if (kind === 'veg') {
    const kinds: Piece[] = ['tomato', 'onion', 'lemon', 'orange'];
    for (let i = 0; i < 4; i++) crate(f, p, r, -0.72 + i * 0.48, 0.85, 0.05, [0xc8321e, 0xc9a86a, 0xe8d23a, 0xe8822a][i]);
    void kinds;
    scales(f, p, 0.7, 0.85, -0.3);
  } else if (kind === 'herbs') {
    const kinds: Piece[] = ['herb', 'hibiscus', 'lentil', 'bean', 'grain'];
    for (let i = 0; i < 5; i++) basket(f, p, r, -0.8 + i * 0.4, 0.85, 0.05, 0.16, 0.16, kinds[i]);
    for (let i = 0; i < 3; i++) priceCard(f, p, r, -0.6 + i * 0.6, 1.1, 0.36);
  } else {
    for (let i = 0; i < 4; i++) basket(f, p, r, -0.75 + i * 0.5, 0.85, 0.0, 0.2 - (i % 2) * 0.04, 0.22, null);
    for (let i = 0; i < 3; i++) basket(f, p, r, -0.5 + i * 0.5, 0, 0.6, 0.26, 0.34, null);
    // Woven mats rolled and stood up.
    for (let i = 0; i < 3; i++) f.put(p.frond, new CylinderGeometry(0.09, 0.09, 1.2, 10), vary(0xc9a86a, r, 0.1), 1.3 + i * 0.1, 0.6, -0.5 + i * 0.15);
  }
  // Crates under the table, a stool behind it.
  for (let i = 0; i < 2; i++) f.box(p.wood, vary(CRATE, r, 0.1), -0.5 + i * 0.9, 0.15, -0.1, 0.55, 0.3, 0.4, (r() - 0.5) * 0.2);
  f.box(p.wood, 0x6a5038, 0.2, 0.42, -0.95, 0.36, 0.04, 0.36);
  for (const [a, c] of [[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]] as const) f.box(p.wood, 0x5a4228, 0.2 + a, 0.2, -0.95 + c, 0.03, 0.4, 0.03);
}
