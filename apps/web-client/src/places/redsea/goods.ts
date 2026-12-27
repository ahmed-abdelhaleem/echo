import { Color, CylinderGeometry, SphereGeometry, TorusGeometry } from 'three';
import { pick, rng, vary, type Frame } from './kit';

/**
 * What shops sell and how it is shown: on shelves inside, on a counter at hand height, in
 * sacks and crates on the pavement, hanging from a rail under the awning. All in a shop's
 * own frame (front at z = 0, +z out to the street), all small and colourful.
 */
export type ShopKind = 'spice' | 'towels' | 'fruit' | 'clothes' | 'household' | 'grocery' | 'pharmacy' | 'lamps' | 'souvenir' | 'bakery' | 'fish' | 'phones';
export const SHOP_KINDS: readonly ShopKind[] = ['spice', 'towels', 'fruit', 'clothes', 'household', 'grocery', 'lamps', 'souvenir', 'phones', 'grocery', 'towels', 'spice'];

const BRIGHT = [0xd8402f, 0xe9a23b, 0x2f7fc1, 0x2f9a5e, 0xe6d24a, 0xb13f7a, 0xf2efe6, 0x5a3e8c, 0xe87a3a, 0x24a8a8];
const SPICES = [0xb8321e, 0xe0a422, 0x8a5a2c, 0x6e7d2a, 0xc76a2a, 0x5a2a1e, 0xd8c79a, 0x9a3a2a];
const FRUIT = [0xf08a24, 0x8cbf3a, 0xd23a2a, 0xf2c94a, 0x6a2a4a];

/** Shelves along the back of a shop, filled with boxes and jars of the shop's colours. `back` is the back wall's z. */
export function shelves(F: Frame, x0: number, x1: number, back: number, r: () => number, kind: ShopKind): void {
  const wood = pick([0x6a4a30, 0x8a6a48, 0xd8d2c4], r);
  // A back board, uprights at the ends and every 1.2 m, and four shelves: open, so the goods show.
  F.span('wood', x0, x1, 0, 2.3, back, back + 0.03, wood);
  for (let x = x0; x <= x1 + 0.01; x += Math.max(0.9, (x1 - x0) / Math.max(1, Math.round((x1 - x0) / 1.2)))) F.span('wood', Math.min(x, x1 - 0.04), Math.min(x, x1 - 0.04) + 0.04, 0, 2.3, back, back + 0.42, wood);
  for (let t = 0; t < 4; t++) {
    const y = 0.35 + t * 0.5;
    F.span('wood', x0, x1, y - 0.03, y, back, back + 0.42, wood, 0);
    if (kind === 'bakery') {
      // Round loaves in short stacks, and a few trays of sesame rings: nothing else is sold here.
      for (let x = x0 + 0.2; x < x1 - 0.15; x += 0.3) {
        const n = 1 + Math.floor(r() * 4);
        for (let k = 0; k < n; k++) F.cylinder('paint', x + (r() - 0.5) * 0.03, y + k * 0.035, back + 0.2 + (r() - 0.5) * 0.04, 0.12, 0.03, pick([0xc89a5e, 0xbf8d50, 0xd4a868, 0xb98448], r), 10);
      }
      continue;
    }
    F.batch.small(45, () => shelfRow(F, x0, x1, y, back, r, kind));
  }
}

/** One shelf's goods by the shop: jars, tins and bottles with labels, printed cartons, folded cloth. */
function shelfRow(F: Frame, x0: number, x1: number, y: number, back: number, r: () => number, kind: ShopKind): void {
  let x = x0 + 0.08;
  const zc = back + 0.2;
  while (x < x1 - 0.14) {
    if (kind === 'clothes' || kind === 'towels') {
      const w = 0.34;
      clothPile(F, x + w / 2, y, zc, r, 3 + Math.floor(r() * 3), w, 0.3, kind === 'clothes' ? [0xf2efe6, 0x2a3a5a, 0x7a6a5a, 0x3a6a8a, 0x8a2a3a, 0xd8c8a8] : BRIGHT);
      x += w + 0.06;
    } else if (kind === 'spice' || kind === 'pharmacy' || (kind === 'grocery' && r() < 0.5)) {
      // A row of jars or bottles, three or four alike, then the next kind.
      const bottle = kind !== 'spice' && r() < 0.6;
      const c = kind === 'spice' ? pick(SPICES, r) : pick(BRIGHT, r);
      const n = 3 + Math.floor(r() * 2);
      for (let k = 0; k < n && x < x1 - 0.1; k++) { tin(F, x + 0.05, y, zc + (k % 2) * 0.06, r, { bottle, colour: c }); x += 0.11; }
      x += 0.04;
    } else {
      const w = 0.14 + r() * 0.18;
      const h = 0.12 + r() * 0.26;
      carton(F, x + w / 2, y, zc, w, h, 0.3, r);
      if (h < 0.22 && r() < 0.5) carton(F, x + w / 2, y + h, zc, w * 0.9, h * 0.8, 0.28, r);
      x += w + 0.03;
    }
  }
}

/** A counter at hand height (0.95 m) across part of a shop. */
export function counter(F: Frame, x0: number, x1: number, z: number, r: () => number, top = 0.95): void {
  const c = pick([0x7a5a3c, 0xcfc8b8, 0x3a6a8a, 0x8a3a2a], r);
  F.span('wood', x0, x1, 0, top - 0.04, z - 0.28, z + 0.28, c);
  F.span('stone', x0 - 0.03, x1 + 0.03, top - 0.04, top, z - 0.31, z + 0.31, 0xd8d0c0, 0);
}

/** An open sack of spice or grain, rolled down, with a heap on top. */
export function sack(F: Frame, x: number, z: number, colour: number, h = 0.55): void {
  sackFull(F, x, z, colour, rng(Math.floor(x * 97 + z * 131) + 7), h);
}

/** A wooden or plastic crate, open, with round things in it. */
export function crate(F: Frame, x: number, y: number, z: number, r: () => number, fill: number | null, plastic = r() < 0.5, turn = 0): void {
  slatCrate(F, x, y, z, r, { plastic, turn, fill });
}

/** Things hung from a rail under the awning: towels, galabeyas, scarves, lamps, baskets. */
export function hanging(F: Frame, x0: number, x1: number, z: number, top: number, r: () => number, kind: ShopKind): void {
  // Lanterns hang a hand inside the shop's opening, out of the way of a passer-by's head (and the camera's).
  const rail = kind === 'lamps' ? z - 0.3 : z;
  F.rod('metal', [x0, top, rail], [x1, top, rail], 0.018, 0x5a5a5a);
  let x = x0 + 0.15;
  while (x < x1 - 0.2) {
    if (kind === 'lamps') {
      // A brass lantern, not a light: cap and finial in brass, six panes of coloured glass in a brass frame.
      // Unlit; the shop's ceiling light and the street lamps light it. (The two draws are as before.)
      const c = pick([0xd8b060, 0xc0684a, 0x4a90a8, 0x8ab868, 0xb85a84], r);
      const drop = 0.12 + r() * 0.2;
      const y = top - drop;
      F.rod('metal', [x, top, rail], [x, y, rail], 0.005, 0x333333);
      F.cylinder('metal', x, y - 0.05, rail, 0.05, 0.05, 0xb8902a, 6, 0.012);
      F.cylinder('paint', x, y - 0.25, rail, 0.06, 0.2, c, 6, 0.075);
      for (let k = 0; k < 6; k += 2) { const a = (k / 6) * Math.PI * 2; F.rod('metal', [x + Math.sin(a) * 0.062, y - 0.25, rail + Math.cos(a) * 0.062], [x + Math.sin(a) * 0.077, y - 0.05, rail + Math.cos(a) * 0.077], 0.004, 0x9a7a2a, 3); }
      F.cylinder('metal', x, y - 0.31, rail, 0.012, 0.06, 0xb8902a, 6, 0.06);
      x += 0.36;
    } else if (kind === 'household') {
      const c = pick(BRIGHT, r);
      F.cylinder('paint', x, top - 0.55, z, 0.16, 0.45, c, 8, 0.2);
      x += 0.42;
    } else if (kind === 'souvenir') {
      // Woven baskets and a rug.
      if (r() < 0.6) { F.cylinder('cloth', x, top - 0.5, z, 0.18, 0.3, pick([0xc8a060, 0xa87a3a, 0xd8b878], r), 8, 0.24); x += 0.45; } else {
        const w = 0.8;
        const c = pick([0x8a2a2a, 0x2a3a6a, 0x6a4a2a, 0xa8402a], r);
        F.quad('cloth', [x, top - 1.6, z], [x + w, top - 1.6, z], [x + w, top, z], [x, top, z], c);
        F.quad('cloth', [x + 0.08, top - 1.45, z + 0.005], [x + w - 0.08, top - 1.45, z + 0.005], [x + w - 0.08, top - 0.15, z + 0.005], [x + 0.08, top - 0.15, z + 0.005], pick([0xe0c080, 0xd8d0c0, 0x2a6a6a], r));
        x += w + 0.1;
      }
    } else {
      // Cloth: towels are short and striped, galabeyas long, scarves narrow.
      // Hung by their shoulders or folded over the rail: short enough to clear a head under a 2.7 m rail.
      const long = kind === 'clothes' && r() < 0.5;
      const w = kind === 'clothes' ? (long ? 0.46 : 0.3) : 0.36;
      const h = long ? 1.0 : kind === 'towels' ? 0.6 : 0.7;
      const c = pick(kind === 'clothes' ? [0xf2efe6, 0x2a3a5a, 0x7a6a5a, 0x3a6a8a, 0x8a2a3a, 0xd8c8a8] : BRIGHT, r);
      const sway = (r() - 0.5) * 0.06;
      F.quad('cloth', [x, top - h, z + sway], [x + w, top - h, z + sway], [x + w, top, z], [x, top, z], c);
      if (kind === 'clothes' && r() < 0.5) {
        // A printed or embroidered band at the hem, or down the front of a galabeya.
        const s2 = pick(BRIGHT, r);
        F.quad('cloth', [x, top - h, z + sway + 0.004], [x + w, top - h, z + sway + 0.004], [x + w, top - h * 0.86, z + sway * 0.86 + 0.004], [x, top - h * 0.86, z + sway * 0.86 + 0.004], s2);
        if (long) F.quad('cloth', [x + w * 0.44, top - h * 0.6, z + sway * 0.6 + 0.004], [x + w * 0.56, top - h * 0.6, z + sway * 0.6 + 0.004], [x + w * 0.56, top - 0.05, z + 0.004], [x + w * 0.44, top - 0.05, z + 0.004], s2);
      }
      if (kind === 'towels') {
        const s = pick(BRIGHT, r);
        for (const k of [0.2, 0.55]) F.quad('cloth', [x, top - h * (k + 0.08), z + sway * k + 0.004], [x + w, top - h * (k + 0.08), z + sway * k + 0.004], [x + w, top - h * k, z + sway * k + 0.004], [x, top - h * k, z + sway * k + 0.004], s);
      }
      x += w + 0.08 + r() * 0.06;
    }
  }
}

/** What stands outside a shop on its strip of pavement, within `out` metres of the front. */
export function display(F: Frame, x0: number, x1: number, out: number, r: () => number, kind: ShopKind): void {
  const z = Math.min(out, 0.75) * 0.55;
  if (kind === 'spice') {
    let x = x0 + 0.35;
    while (x < x1 - 0.3) { sack(F, x, z, pick(SPICES, r), 0.45 + r() * 0.15); x += 0.6; }
  } else if (kind === 'fruit' || kind === 'grocery') {
    // A stepped stand of crates.
    let x = x0 + 0.35;
    while (x < x1 - 0.3) {
      crate(F, x, 0, z, r, pick(FRUIT, r));
      if (r() < 0.6) crate(F, x, 0.3, z - 0.15, r, pick(FRUIT, r));
      x += 0.66;
    }
    if (kind === 'grocery') for (let i = 0; i < 2; i++) carton(F, x0 + 0.3, i * 0.3, z, 0.45, 0.28, 0.32, r, 0xc8202a);
  } else if (kind === 'household') {
    let x = x0 + 0.3;
    while (x < x1 - 0.3) {
      const c = pick(BRIGHT, r);
      for (let k = 0; k < 3; k++) F.cylinder('paint', x, k * 0.14, z, 0.26 - k * 0.02, 0.16, c, 10, 0.3 - k * 0.02, k === 2);
      x += 0.68;
    }
  } else if (kind === 'souvenir' || kind === 'clothes' || kind === 'towels') {
    // A clothes rail on its own feet.
    F.rod('metal', [x0 + 0.2, 0, z], [x0 + 0.2, 1.7, z], 0.02, 0x777777);
    F.rod('metal', [x1 - 0.2, 0, z], [x1 - 0.2, 1.7, z], 0.02, 0x777777);
    hanging(F, x0 + 0.2, x1 - 0.2, z, 1.7, r, kind);
  } else if (kind === 'phones') {
    F.span('paint', x0 + 0.3, x0 + 1.1, 0, 1.0, z - 0.25, z + 0.25, 0x2a2a30);
    // A lit glass top, not a searchlight: at night the glow material is driven hard.
    F.span('glow', x0 + 0.35, x0 + 1.05, 1.0, 1.05, z - 0.2, z + 0.2, new Color(0xbfe6ff).multiplyScalar(0.28));
  }
}

/** Aish baladi on trays: round flat loaves, a few dozen. */
export function breadTray(F: Frame, x: number, y: number, z: number, r: () => number): void {
  F.span('wood', x - 0.4, x + 0.4, y, y + 0.03, z - 0.3, z + 0.3, 0x9a7a52);
  for (let i = 0; i < 6; i++) {
    const g = new CylinderGeometry(0.11, 0.12, 0.035, 10).translate(x - 0.25 + (i % 3) * 0.25 + (r() - 0.5) * 0.03, y + 0.05 + Math.floor(i / 3) * 0.005, z - 0.12 + Math.floor(i / 3) * 0.24);
    F.geo('paint', g, 0xc8904a);
  }
}

/** A hookah: base, stem, bowl, a hose looped. */
export function shisha(F: Frame, x: number, z: number, r: () => number, y = 0): void {
  // The base is coloured glass, dark and glossy (not a lamp); the stem brass, the bowl clay, a coal
  // or two on its foil. Only the coals give light, and little.
  const c = new Color(pick([0x2a8a6a, 0x8a2a5a, 0x2a5a9a, 0xb89a3a], r)).multiplyScalar(0.55);
  F.dome('vessel', x, y + 0.12, z, 0.13, c, 1.1, false, 12, 5);
  F.cylinder('vessel', x, y + 0.24, z, 0.035, 0.06, c, 10, 0.03);
  F.rod('metal', [x, y + 0.26, z], [x, y + 0.62, z], 0.015, 0xb8a060, 6);
  F.cylinder('metal', x, y + 0.42, z, 0.07, 0.012, 0xb8a060, 10);
  F.cylinder('metal', x, y + 0.62, z, 0.05, 0.06, 0x8a5a3a, 8, 0.06);
  F.dome('glow', x, y + 0.68, z, 0.022, new Color(0.9, 0.28, 0.08), 0.6, true, 5, 2);
  F.geo('paint', new TorusGeometry(0.16, 0.012, 4, 10, Math.PI * 1.3).rotateX(Math.PI / 2).translate(x + 0.12, y + 0.35, z), 0x3a3a3a);
}

/** The white plastic chair of every Egyptian café and beach, cheaply: a dished seat, a curved back of three panels, arms, splayed legs. */
export function monobloc(F: Frame, x: number, z: number, yaw: number, colour = 0xf2f2ee, y = 0): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const P = (lx: number, ly: number, lz: number): [number, number, number] => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  const shade = new Color(colour).multiplyScalar(0.86);
  // Seat: a front lip lower than the middle.
  F.quad('paint', P(-0.22, 0.44, 0.2), P(0.22, 0.44, 0.2), P(0.22, 0.42, -0.18), P(-0.22, 0.42, -0.18), colour);
  F.quad('paint', P(-0.22, 0.42, 0.22), P(0.22, 0.42, 0.22), P(0.22, 0.44, 0.2), P(-0.22, 0.44, 0.2), shade);
  // Back: three panels leaning back, curved round the sitter.
  const xs = [-0.23, -0.09, 0.09, 0.23];
  const zs = [-0.12, -0.2, -0.2, -0.12];
  for (let i = 0; i < 3; i++) F.quad('paint', P(xs[i], 0.44, zs[i]), P(xs[i + 1], 0.44, zs[i + 1]), P(xs[i + 1] * 1.05, 0.86, zs[i + 1] - 0.09), P(xs[i] * 1.05, 0.86, zs[i] - 0.09), i === 1 ? colour : shade);
  // Arms from the back to the front corners.
  for (const sx of [-1, 1]) F.rod('paint', P(sx * 0.24, 0.62, -0.13), P(sx * 0.25, 0.6, 0.16), 0.022, colour, 4);
  for (const sx of [-1, 1]) F.rod('paint', P(sx * 0.25, 0.6, 0.16), P(sx * 0.23, 0.43, 0.19), 0.02, colour, 4);
  // Legs: flat, splayed.
  for (const [lx, lz] of [[-0.2, -0.17], [0.2, -0.17], [-0.2, 0.18], [0.2, 0.18]]) F.rod('paint', P(lx * 1.22, 0, lz * 1.25), P(lx, 0.43, lz), 0.026, shade, 4);
}

// ---------------------------------------------------------------- things with form
// Everything below is in a frame's local space (F), y from the frame's base. Small: callers wrap them in `batch.small`.

type P3 = [number, number, number];
/** A point turned by `turn` about (x, z). */
const turned = (x: number, z: number, turn: number) => (lx: number, ly: number, lz: number): P3 => [x + lx * Math.cos(turn) + lz * Math.sin(turn), ly, z - lx * Math.sin(turn) + lz * Math.cos(turn)];

/** A crate of slats with gaps between them and corner posts: wood, or a plastic one with ribs and hand holes. */
export function slatCrate(F: Frame, x: number, y: number, z: number, r: () => number, o: { plastic?: boolean; colour?: number; w?: number; h?: number; d?: number; turn?: number; fill?: number | null } = {}): void {
  const plastic = o.plastic ?? false;
  const w = o.w ?? 0.6; const h = o.h ?? 0.3; const d = o.d ?? 0.4; const t = o.turn ?? 0;
  const c = o.colour ?? (plastic ? pick([0x2f6fb3, 0xd8402f, 0x3a9a5a, 0xe9c23b], r) : pick([0xc4a070, 0xb08a5a, 0xd0b080], r));
  const key = plastic ? 'paint' : 'wood';
  const P = turned(x, z, t);
  const slab = (lx: number, ly: number, lz: number, sw: number, sh: number, sd: number, col: number, skip = 3): void => { const p = P(lx, 0, lz); F.box(key, p[0], y + ly, p[2], sw, sh, sd, col, t, skip); };
  const dark = new Color(c).multiplyScalar(0.82).getHex();
  // Floor, then the slats: two a side on wood, a rim and a foot band on plastic.
  slab(0, 0.015, 0, w - 0.04, 0.03, d - 0.04, dark);
  const rows = plastic ? [[0.02, 0.06], [h - 0.07, 0.07]] : [[0.035, h * 0.38], [h * 0.55, h * 0.4]];
  for (const [y0, sh] of rows) {
    slab(0, y0 + sh / 2, d / 2 - 0.01, w, sh, 0.02, c, 1);
    slab(0, y0 + sh / 2, -d / 2 + 0.01, w, sh, 0.02, c, 1);
    slab(w / 2 - 0.01, y0 + sh / 2, 0, 0.02, sh, d - 0.04, c, 1);
    slab(-w / 2 + 0.01, y0 + sh / 2, 0, 0.02, sh, d - 0.04, c, 1);
  }
  // Corner posts (wood) or ribs (plastic) tie the rows together.
  if (plastic) for (const lx of [-0.4, -0.13, 0.13, 0.4]) for (const s of [-1, 1]) slab(lx * w, h / 2, s * (d / 2 - 0.012), 0.03, h, 0.026, dark, 3);
  else for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) slab(sx * (w / 2 - 0.03), h / 2, sz * (d / 2 - 0.03), 0.05, h, 0.05, dark, 1);
  if (o.fill == null) return;
  // Round fruit, smooth even close up: six in the bottom layer, two nestled in the hollows on them (the draws are as before).
  const sizes: number[] = [];
  for (let i = 0; i < 6; i++) {
    const p = P(-w * 0.32 + (i % 3) * w * 0.32 + (r() - 0.5) * 0.05, 0, -d * 0.24 + Math.floor(i / 3) * d * 0.48);
    const rad = 0.055 + r() * 0.02;
    sizes.push(rad);
    F.geo('paint', new SphereGeometry(rad, 6, 4).scale(1, 0.92, 1).translate(p[0], y + h - 0.02, p[2]), vary(o.fill, r, 0.08));
  }
  const top = new Color(o.fill);
  for (let i = 0; i < 2; i++) {
    const p = P((i ? 0.16 : -0.16) * w, 0, 0);
    F.geo('paint', new SphereGeometry(sizes[i] * 0.95, 6, 4).scale(1, 0.92, 1).translate(p[0], y + h + 0.045, p[2]), top.clone().multiplyScalar(0.95 + i * 0.05));
  }
}

/** A heap of fishing net: lumpy, sagging folds, a float line of corks or plastic floats through it, a rope tail. */
export function netHeap(F: Frame, x: number, y: number, z: number, s: number, colour: number, r: () => number): void {
  // Old net is dull and dark, never the colour of a new tarpaulin: the heap takes a third of the colour asked for over
  // a weathered grey-green, each fold a shade of its own, and lies low and wide.
  const dull = new Color(colour).lerp(new Color(0x4a5a52), 0.62);
  const lumps = 5 + Math.floor(r() * 3);
  for (let k = 0; k < lumps; k++) {
    const g = new SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    const p = g.attributes.position;
    const seed = r() * 10;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i); const py = p.getY(i); const pz = p.getZ(i);
      // Folds: ridges round the heap, more at its foot; flattened to drape.
      const fold = 1 + 0.16 * Math.sin(Math.atan2(pz, px) * 5 + seed) * (1 - py) + 0.08 * Math.sin(py * 9 + seed);
      p.setXYZ(i, px * fold, py * (0.85 + 0.25 * Math.sin(px * 3 + seed)), pz * fold);
    }
    g.computeVertexNormals();
    const a = (k / lumps) * Math.PI * 2 + r();
    const d = k ? s * (0.3 + r() * 0.45) : 0;
    const sz = s * (k ? 0.4 + r() * 0.3 : 0.85);
    g.scale(sz, sz * (0.2 + r() * 0.1), sz * (0.8 + r() * 0.3)).rotateY(r() * 3).translate(x + Math.sin(a) * d, y, z + Math.cos(a) * d);
    F.geo('cloth', g, vary(dull.clone().multiplyScalar(0.75 + (k % 3) * 0.14).getHex(), r, 0.08));
  }
  // The float line: a rope over the heap with floats threaded on it.
  const fl = pick([0xe86a2a, 0xf2efe6, 0xe9c23b], r);
  let prev: P3 = [x - s * 1.1, y + 0.03, z + (r() - 0.5) * s];
  for (let i = 1; i <= 7; i++) {
    const t = i / 7;
    const px = x - s * 1.1 + t * s * 2.2;
    const pz = z + Math.sin(t * 4 + r()) * s * 0.4;
    const hump = Math.sin(t * Math.PI) * s * 0.36;
    const next: P3 = [px, y + 0.03 + hump, pz];
    F.rod('paint', prev, next, 0.012, 0xd8c8a0, 3);
    if (i < 7) F.geo('paint', new CylinderGeometry(0.06, 0.06, 0.1, 7).rotateZ(Math.PI / 2).rotateY(r()).translate(px, y + 0.06 + hump, pz), fl);
    prev = next;
  }
}

/** A filled sack: a bulging body of smooth cloth, the mouth rolled down into a fat rim, a heap on top (spice, grain, beans). */
export function sackFull(F: Frame, x: number, z: number, heap: number, r: () => number, h = 0.55, y = 0): void {
  const cloth = pick([0xd8c8a0, 0xcbb894, 0xe2d6b8, 0xbfa880], r);
  const g = new CylinderGeometry(0.27, 0.23, h, 12, 2, true);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const py = p.getY(i) / h + 0.5;
    const bulge = 1 + 0.12 * Math.sin(py * Math.PI) + 0.03 * Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 3);
    p.setX(i, p.getX(i) * bulge); p.setZ(i, p.getZ(i) * bulge);
  }
  g.computeVertexNormals();
  F.geo('cloth', g.translate(x, y + h / 2, z), cloth);
  // The rolled rim: a fat short drum round the mouth.
  // A soft roll of cloth, and the heap a smooth mound with a little unevenness, so neither shows facets close up.
  F.geo('cloth', new TorusGeometry(0.285, 0.05, 4, 12).rotateX(Math.PI / 2).translate(x, y + h - 0.04, z), new Color(cloth).multiplyScalar(1.06));
  const mound = new SphereGeometry(0.26, 12, 3, 0, Math.PI * 2, 0, Math.PI / 2);
  const mp = mound.attributes.position;
  for (let i = 0; i < mp.count; i++) { const k = 1 + 0.04 * Math.sin(mp.getX(i) * 31 + mp.getZ(i) * 17); mp.setY(i, mp.getY(i) * 0.42 * k); }
  mound.computeVertexNormals();
  F.geo('paint', mound.translate(x, y + h - 0.05, z), vary(heap, r, 0.05));
  // A scoop or a little price card stuck in some.
  if (r() < 0.35) F.rod('metal', [x + 0.05, y + h + 0.04, z], [x + 0.16, y + h + 0.24, z + 0.05], 0.012, 0xc0c0c0, 3);
  else if (r() < 0.5) { F.rod('wood', [x - 0.08, y + h, z], [x - 0.08, y + h + 0.2, z], 0.005, 0x6a5038, 3); F.quad('paint', [x - 0.15, y + h + 0.2, z], [x - 0.01, y + h + 0.2, z], [x - 0.01, y + h + 0.29, z], [x - 0.15, y + h + 0.29, z], 0xf2efe6); }
}

/** A tin or a bottle with a printed label band, a cap or a lid. */
export function tin(F: Frame, x: number, y: number, z: number, r: () => number, o: { bottle?: boolean; colour?: number } = {}): void {
  const label = o.colour ?? pick(BRIGHT, r);
  if (o.bottle) {
    const glass = pick([0x2f7a4a, 0x7a4a2a, 0xd8e0e0, 0x3a5a9a, 0xe8d8a0], r);
    const rr = 0.035 + r() * 0.02;
    const h = 0.16 + r() * 0.1;
    F.cylinder('paint', x, y, z, rr, h * 0.7, glass, 5, rr, false);
    F.cylinder('paint', x, y + h * 0.7, z, rr, h * 0.3, glass, 5, rr * 0.3, false);
    F.cylinder('paint', x, y + h * 0.22, z, rr + 0.002, h * 0.28, label, 5, rr + 0.002, false);
  } else {
    const rr = 0.04 + r() * 0.03;
    const h = 0.08 + r() * 0.08;
    F.cylinder('metal', x, y, z, rr, h, 0xc8c8c4, 5);
    F.cylinder('paint', x, y + h * 0.15, z, rr + 0.002, h * 0.7, label, 5, rr + 0.002, false);
  }
}

/** A printed carton: a box with a pale label panel and a coloured stripe on the side that shows. */
export function carton(F: Frame, x: number, y: number, z: number, w: number, h: number, d: number, r: () => number, colour = pick(BRIGHT, r)): void {
  F.span('paint', x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2, colour, 5);
  const f = z + d / 2 + 0.004;
  F.quad('paint', [x - w * 0.38, y + h * 0.3, f], [x + w * 0.38, y + h * 0.3, f], [x + w * 0.38, y + h * 0.8, f], [x - w * 0.38, y + h * 0.8, f], 0xf2efe6);
  F.quad('paint', [x - w * 0.38, y + h * 0.48, f + 0.003], [x + w * 0.38, y + h * 0.48, f + 0.003], [x + w * 0.38, y + h * 0.6, f + 0.003], [x - w * 0.38, y + h * 0.6, f + 0.003], pick(BRIGHT, r));
}

/** Cloth folded in a pile: towels, galabeyas, scarves, each layer a little off the last, rounded at the fold. */
export function clothPile(F: Frame, x: number, y: number, z: number, r: () => number, n = 5, w = 0.4, d = 0.3, colours: readonly number[] = BRIGHT): void {
  let yy = y;
  for (let i = 0; i < n; i++) {
    const t = 0.035 + r() * 0.03;
    const c = pick(colours, r);
    const ox = (r() - 0.5) * 0.03;
    F.span('cloth', x - w / 2 + ox, x + w / 2 + ox, yy, yy + t, z - d / 2, z + d / 2 - 0.02, c, 5);
    // The rounded fold toward the customer, a stripe on some.
    // (A single strip bowed out, not a drum: on a shelf only its front is ever seen.)
    const fz = z + d / 2 - 0.02;
    F.quad('cloth', [x - w / 2 + ox, yy, fz], [x + w / 2 + ox, yy, fz], [x + w / 2 + ox, yy + t, fz + t * 0.45], [x - w / 2 + ox, yy + t, fz + t * 0.45], c);
    if (r() < 0.4) F.quad('cloth', [x - w / 2 + ox, yy + t * 0.3, z + d / 2 - 0.02 + t / 2 + 0.003], [x + w / 2 + ox, yy + t * 0.3, z + d / 2 - 0.02 + t / 2 + 0.003], [x + w / 2 + ox, yy + t * 0.6, z + d / 2 - 0.02 + t / 2 + 0.003], [x - w / 2 + ox, yy + t * 0.6, z + d / 2 - 0.02 + t / 2 + 0.003], pick(BRIGHT, r));
    yy += t;
  }
}

/** A cool box: coloured body, white lid, a handle. */
export function coolBox(F: Frame, x: number, y: number, z: number, r: () => number, turn = 0): void {
  const c = pick([0x2f6fb3, 0xd8402f, 0x24a8a8, 0x3a9a5a], r);
  F.box('paint', x, y + 0.17, z, 0.5, 0.34, 0.34, c, turn);
  F.box('paint', x, y + 0.37, z, 0.53, 0.07, 0.37, 0xf2f2ee, turn, 0);
  const P = turned(x, z, turn);
  const a = P(-0.16, 0, 0); const b2 = P(0.16, 0, 0);
  F.rod('paint', [a[0], y + 0.41, a[2]], [b2[0], y + 0.43, b2[2]], 0.015, 0xf2f2ee, 4);
}

/** A beach ball in six coloured wedges. */
export function beachBall(F: Frame, x: number, y: number, z: number, r: () => number, rad = 0.17): void {
  const cols = [0xd8402f, 0xf2efe6, 0x2f7fc1, 0xf2efe6, 0xe9c23b, 0xf2efe6];
  const t = r() * 6;
  for (let i = 0; i < 6; i++) F.geo('paint', new SphereGeometry(rad, 2, 6, t + (i * Math.PI) / 3, Math.PI / 3).translate(x, y + rad, z), cols[i]);
}

/** A surfboard or bodyboard lying or leaning: a long smooth lozenge with a stripe. */
export function surfboard(F: Frame, x: number, y: number, z: number, r: () => number, turn: number, lean = 0, len = 2.0): void {
  const c = pick([0xf2efe6, 0xe9c23b, 0x24a8a8, 0xd8402f, 0x2f6fb3], r);
  const g = new SphereGeometry(0.5, 12, 6).scale(0.5, 0.06, len).rotateX(lean).rotateY(turn).translate(x, y + 0.05 + Math.sin(lean) * len * 0.5, z);
  F.geo('paint', g, c);
  const s = new SphereGeometry(0.5, 8, 4).scale(0.08, 0.065, len * 0.92).rotateX(lean).rotateY(turn).translate(x, y + 0.052 + Math.sin(lean) * len * 0.5, z);
  F.geo('paint', s, c === 0xf2efe6 ? 0x2f6fb3 : 0xf2efe6);
}

/** A rolled towel, striped. */
export function towelRoll(F: Frame, x: number, y: number, z: number, r: () => number, turn = 0): void {
  const c = pick(BRIGHT, r);
  const g = new CylinderGeometry(0.075, 0.075, 0.5, 8).rotateZ(Math.PI / 2).rotateY(turn).translate(x, y + 0.075, z);
  F.geo('cloth', g, c);
  const s = new CylinderGeometry(0.077, 0.077, 0.08, 8).rotateZ(Math.PI / 2).rotateY(turn).translate(x, y + 0.075, z);
  F.geo('cloth', s, 0xf2efe6);
}

/** A diving mask: a dark oval lens in a coloured skirt, its strap. */
export function mask(F: Frame, x: number, y: number, z: number, r: () => number, turn = 0): void {
  const c = pick([0x24a8a8, 0x2a2a2a, 0xe9c23b, 0x2f6fb3], r);
  F.geo('paint', new SphereGeometry(0.09, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 0.62).rotateY(turn).translate(x, y, z), c);
  F.geo('glass', new CylinderGeometry(0.075, 0.075, 0.012, 10).scale(1, 1, 0.55).rotateY(turn).translate(x, y + 0.03, z), new Color(0.12, 0.18, 0.22));
}

/** A ship's anchor lying on its side: shank, crown, two arms with flukes, the stock and a ring. */
export function anchor(F: Frame, x: number, y: number, z: number, turn: number, s = 1): void {
  const P = turned(x, z, turn);
  const at = (lx: number, ly: number, lz: number): P3 => { const p = P(lx * s, 0, lz * s); return [p[0], y + ly * s, p[2]]; };
  const c = 0x3a3430;
  F.rod('metal', at(0, 0.08, -0.7), at(0, 0.08, 0.6), 0.04 * s, c, 5);
  F.rod('metal', at(0, 0.08, 0.6), at(-0.45, 0.12, 0.25), 0.035 * s, c, 5);
  F.rod('metal', at(0, 0.08, 0.6), at(0.45, 0.12, 0.25), 0.035 * s, c, 5);
  for (const sx of [-1, 1]) F.box('metal', at(sx * 0.45, 0, 0)[0], y + 0.12 * s, at(sx * 0.45, 0, 0.22)[2], 0.16 * s, 0.03 * s, 0.2 * s, c, turn);
  F.rod('metal', at(-0.5, 0.06, -0.58), at(0.5, 0.06, -0.58), 0.03 * s, c, 5);
  F.geo('metal', new TorusGeometry(0.09 * s, 0.018 * s, 4, 10).rotateY(turn).translate(...at(0, 0.09, -0.78)), c);
}

/** A coil of rope on the ground. */
export function ropeCoil(F: Frame, x: number, y: number, z: number, r: () => number, rad = 0.32): void {
  const c = pick([0xd8c48a, 0xe8e0c8, 0x2f6fb3, 0xd8602a], r);
  for (let k = 0; k < 3; k++) F.geo('paint', new TorusGeometry(rad - k * 0.05, 0.028, 4, 14).rotateX(Math.PI / 2).translate(x, y + 0.03 + k * 0.05, z), c);
}

/** A tin of paint with its lid off, a drip down the side, a brush across it. */
export function paintPot(F: Frame, x: number, y: number, z: number, r: () => number): void {
  const c = pick([0x2f6fb3, 0xc23b2e, 0xf2efe6, 0x1f8fa0, 0xe9a23b, 0x2a2a2a], r);
  F.cylinder('metal', x, y, z, 0.11, 0.18, 0xb8b8b4, 10, 0.11, false);
  F.cylinder('paint', x, y + 0.16, z, 0.105, 0.012, c, 10);
  F.span('paint', x + 0.1, x + 0.115, y + 0.04, y + 0.18, z - 0.02, z + 0.02, c);
  F.rod('wood', [x - 0.12, y + 0.2, z - 0.05], [x + 0.14, y + 0.19, z + 0.04], 0.012, 0x8a6a48, 4);
}

/** A tarpaulin thrown over something: a sheet hanging in folds from a ridge between two points, `drop` down each side. */
export function tarp(F: Frame, a: P3, b: P3, half: number, drop: number, colour: number, r: () => number): void {
  const n = 6;
  for (let i = 0; i < n; i++) {
    const t0 = i / n; const t1 = (i + 1) / n;
    const lerp = (t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const p0 = lerp(t0); const p1 = lerp(t1);
    const dx = b[0] - a[0]; const dz = b[2] - a[2]; const l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l; const nz = dx / l;
    for (const side of [-1, 1]) {
      const sag0 = drop * (0.85 + 0.3 * Math.sin(t0 * 9 + side));
      const sag1 = drop * (0.85 + 0.3 * Math.sin(t1 * 9 + side));
      const q0: P3 = [p0[0] + nx * side * half, p0[1] - sag0, p0[2] + nz * side * half];
      const q1: P3 = [p1[0] + nx * side * half, p1[1] - sag1, p1[2] + nz * side * half];
      F.quad('cloth', p0, p1, q1, q0, vary(colour, r, 0.04));
    }
  }
}

/** Timber in a stack: boards in layers on spacer sticks, ends a little ragged. */
export function timberStack(F: Frame, x0: number, x1: number, z: number, layers: number, r: () => number, y = 0): void {
  let yy = y;
  for (let k = 0; k < layers; k++) {
    for (const lx of [x0 + 0.3, (x0 + x1) / 2, x1 - 0.3]) F.span('wood', lx - 0.03, lx + 0.03, yy, yy + 0.05, z - 0.55, z + 0.55, 0x6a5038);
    yy += 0.05;
    for (let i = 0; i < 5; i++) { const o = (r() - 0.5) * 0.25; F.span('wood', x0 + o, x1 + o, yy, yy + 0.05, z - 0.5 + i * 0.21, z - 0.32 + i * 0.21, vary(0xc49a68, r, 0.07)); }
    yy += 0.05;
  }
}
