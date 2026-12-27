import { ExtrudeGeometry, Shape, type BufferGeometry } from 'three';
import type { Frame } from './batch';

/**
 * What the market's huts sell, made to be read at a glance from the lane between the rows:
 * candles with their flames, knitted hats with bobbles, mittens in pairs, gingerbread hearts on
 * ribbons, wheels of cheese with a wedge cut, sausages hung in a row, red Dala horses, wreaths,
 * tomte figures, straw goats, striped canes and a steaming pot of glögg. Each is a few pieces in
 * the batch ('goods' unless it glows); flat silhouettes (hearts, horses, mittens) are extruded
 * shapes made once per build and freed with `dispose`.
 */

export type Kind =
  | 'candle' | 'taper' | 'tomte' | 'goat' | 'wheel' | 'wedge' | 'sausage' | 'hat' | 'mitten' | 'scarf' | 'fudge' | 'box'
  | 'card' | 'horse' | 'heart' | 'cane' | 'bottle' | 'pot' | 'cup' | 'wreath' | 'jar';

/** What a hut shows where: on its shelves, on the counter, on its back wall above, and hung under the header. */
export interface Display { shelf: readonly Kind[]; counter: readonly Kind[]; wall: readonly Kind[]; hang: readonly Kind[]; cols: readonly number[] }

export const DISPLAYS: Record<string, Display> = {
  'glögg': { shelf: ['bottle', 'cup'], counter: ['pot', 'cup', 'cup'], wall: ['wreath'], hang: ['heart'], cols: [0x5a0f1a, 0x7a1a26, 0xd9c08a, 0x3a2a22] },
  ljus: { shelf: ['candle', 'taper'], counter: ['candle', 'taper'], wall: ['wreath'], hang: ['taper'], cols: [0xf4efe2, 0xc83a2c, 0xf0c46a, 0x8a2a22, 0x2f5a3a] },
  tomtar: { shelf: ['tomte'], counter: ['tomte'], wall: ['wreath'], hang: ['heart'], cols: [0xc8372d, 0xb02a22, 0x6b6b6b, 0x2f4a3b] },
  halm: { shelf: ['goat', 'wreath'], counter: ['goat'], wall: ['wreath'], hang: ['goat'], cols: [0xd9b25a, 0xc89a40, 0xe6c87a] },
  ost: { shelf: ['wheel'], counter: ['wedge', 'wheel'], wall: ['wreath'], hang: ['sausage'], cols: [0xe9c46a, 0xd8a445, 0xf0dca0, 0xc89a3a] },
  korv: { shelf: ['sausage', 'jar'], counter: ['sausage', 'jar'], wall: ['wreath'], hang: ['sausage'], cols: [0x6a2a1e, 0x8a3a2a, 0x5a2418, 0x9a5030] },
  ull: { shelf: ['hat', 'mitten'], counter: ['hat', 'scarf'], wall: ['mitten'], hang: ['scarf'], cols: [0xb8322a, 0xe8e0d0, 0x2f4a6b, 0x6b7b3a, 0x8a8a8a, 0xd9a33a] },
  'knäck': { shelf: ['fudge', 'box'], counter: ['fudge', 'box'], wall: ['wreath'], hang: ['heart'], cols: [0x8a5a2a, 0xe8d8b8, 0xc83a2c, 0x2f5a3a] },
  kort: { shelf: ['card'], counter: ['card'], wall: ['heart'], hang: ['card'], cols: [0xe8e0d0, 0xc83a2c, 0x2f5a3a, 0x23395a] },
  'trä': { shelf: ['horse'], counter: ['horse'], wall: ['horse'], hang: ['heart'], cols: [0xc8372d, 0x2b5d8a, 0xe2b13c, 0x3f5a3a] },
  pepparkakor: { shelf: ['heart', 'box'], counter: ['heart', 'box'], wall: ['heart'], hang: ['heart'], cols: [0x8a4a22, 0xa05a2a, 0x7a3e1a] },
  polkagris: { shelf: ['cane', 'jar'], counter: ['cane', 'jar'], wall: ['cane'], hang: ['cane'], cols: [0xd23a3a, 0x2f7a3a, 0xd23a3a] },
};

/** How far apart along a shelf each kind stands. */
export const PITCH: Record<Kind, number> = {
  candle: 0.12, taper: 0.09, tomte: 0.2, goat: 0.26, wheel: 0.3, wedge: 0.22, sausage: 0.1, hat: 0.24, mitten: 0.2, scarf: 0.22, fudge: 0.12, box: 0.22,
  card: 0.15, horse: 0.22, heart: 0.2, cane: 0.1, bottle: 0.13, pot: 0.6, cup: 0.12, wreath: 0.6, jar: 0.14,
};

/** The flat shapes, extruded once for the build. */
export class Shapes {
  readonly heart: BufferGeometry;
  readonly horse: BufferGeometry;
  readonly mitten: BufferGeometry;
  constructor() {
    const h = new Shape();
    h.moveTo(0, -0.5);
    h.bezierCurveTo(-0.12, -0.36, -0.5, -0.12, -0.5, 0.14);
    h.bezierCurveTo(-0.5, 0.46, -0.1, 0.52, 0, 0.24);
    h.bezierCurveTo(0.1, 0.52, 0.5, 0.46, 0.5, 0.14);
    h.bezierCurveTo(0.5, -0.12, 0.12, -0.36, 0, -0.5);
    this.heart = flatShape(h, 5);
    // A Dala horse side on, a unit high: legs as one block with a notch, a raised neck, a cut-off head.
    const d = new Shape();
    const pts: [number, number][] = [[-0.46, 0], [-0.28, 0], [-0.26, 0.24], [0.16, 0.24], [0.18, 0], [0.36, 0], [0.36, 0.46], [0.44, 0.72], [0.62, 0.66], [0.66, 0.82], [0.46, 0.98], [0.3, 0.92], [0.22, 0.64], [-0.4, 0.64], [-0.56, 0.4], [-0.46, 0.34]];
    d.moveTo(...pts[0]);
    for (const p of pts.slice(1)) d.lineTo(...p);
    this.horse = flatShape(d, 1);
    // A mitten, cuff down, the thumb out to the left.
    const m = new Shape();
    m.moveTo(-0.28, -0.5);
    m.lineTo(0.28, -0.5);
    m.lineTo(0.3, 0.18);
    m.absarc(0, 0.18, 0.3, 0, Math.PI, false);
    m.lineTo(-0.3, 0.02);
    m.lineTo(-0.46, 0.12);
    m.absarc(-0.42, 0.02, 0.1, Math.PI * 0.6, Math.PI * 1.5, false);
    m.lineTo(-0.3, -0.2);
    m.lineTo(-0.28, -0.5);
    this.mitten = flatShape(m, 4);
  }
  dispose(): void { this.heart.dispose(); this.horse.dispose(); this.mitten.dispose(); }
}

function flatShape(s: Shape, curves: number): BufferGeometry {
  const g = new ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: curves });
  g.translate(0, 0, -0.5);
  return g;
}

/** Put a flat shape of the set at (x, y, z) of F, w wide, h high, t thick, facing +z turned by `turn`. */
function cut(F: Frame, key: string, g: BufferGeometry, x: number, y: number, z: number, w: number, h: number, t: number, colour: number, turn = 0): void {
  const c = g.clone();
  c.scale(w, h, t);
  if (turn) c.rotateY(turn);
  c.translate(x, y, z);
  F.geometry(key, c, colour);
  c.dispose();
}

/**
 * One thing of `kind`, standing on (x, y, z) of the hut's frame (on a shelf or the counter), or
 * hanging from it with `hung` (its top at y). `c` is its colour, `r` the hut's own random numbers.
 */
export function item(F: Frame, S: Shapes, kind: Kind, x: number, y: number, z: number, c: number, r: () => number, hung = false): void {
  switch (kind) {
    case 'candle': {
      const h = 0.1 + r() * 0.14;
      F.cylinder('goods', x, y, z, 0.03, h, c, 5);
      F.box('glow', x, y + h + 0.025, z, 0.014, 0.04, 0.014, 0xffc46a);
      break;
    }
    case 'taper': {
      // Hung in pairs by their wicks, or standing in a holder.
      if (hung) { for (const o of [-0.02, 0.02]) F.cylinder('goods', x + o, y - 0.3, z, 0.011, 0.28, c, 5); F.box('goods', x, y - 0.01, z, 0.05, 0.02, 0.01, 0xe8e0d0); break; }
      F.cylinder('goods', x, y, z, 0.03, 0.03, 0xb89a5a, 5);
      F.cylinder('goods', x, y + 0.03, z, 0.012, 0.24, c, 5);
      break;
    }
    case 'tomte': {
      // A grey body, a white beard, a tall red hat over it all, a round nose.
      F.cylinder('goods', x, y, z, 0.06, 0.1, 0x6b6b6b, 5, 0.05);
      F.cylinder('goods', x, y + 0.04, z + 0.02, 0.05, 0.08, 0xf2efe6, 5, 0.01);
      F.cylinder('goods', x, y + 0.1, z, 0.065, 0.17 + r() * 0.06, c, 5, 0.004);
      F.box('goods', x, y + 0.115, z + 0.055, 0.025, 0.025, 0.025, 0xe0a890);
      break;
    }
    case 'goat': {
      // The Christmas straw goat: a round body, four legs, a neck, horns curling back, red ribbons.
      const s = hung ? 0.7 : 1;
      const yy = hung ? y - 0.28 : y;
      for (const [lx, lz] of [[-0.06, -0.025], [-0.06, 0.025], [0.06, -0.025], [0.06, 0.025]]) F.box('goods', x + lx * s, yy + 0.05 * s, z + lz * s, 0.018, 0.1 * s, 0.018, c);
      F.box('goods', x, yy + 0.13 * s, z, 0.2 * s, 0.06 * s, 0.06 * s, c);
      F.box('goods', x + 0.1 * s, yy + 0.18 * s, z, 0.03 * s, 0.1 * s, 0.03 * s, c);
      F.box('goods', x + 0.12 * s, yy + 0.24 * s, z, 0.06 * s, 0.03 * s, 0.04 * s, c);
      F.box('goods', x + 0.08 * s, yy + 0.27 * s, z, 0.07 * s, 0.015 * s, 0.05 * s, c, 0.4);
      F.box('goods', x + 0.02 * s, yy + 0.13 * s, z, 0.02 * s, 0.065 * s, 0.065 * s, 0xc8372d);
      break;
    }
    case 'wheel': {
      F.cylinder('goods', x, y, z, 0.12, 0.09, c, 8);
      F.cylinder('goods', x, y + 0.09, z, 0.1, 0.01, 0xf3e6b0, 8);
      break;
    }
    case 'wedge': {
      // A wheel with a wedge cut out and lying in front of it, its pale inside showing.
      F.cylinder('goods', x, y, z - 0.03, 0.12, 0.1, c, 8);
      F.box('goods', x + 0.02, y + 0.05, z + 0.08, 0.12, 0.09, 0.06, 0xf6e9b4, 0.5);
      F.box('goods', x, y + 0.05, z + 0.07, 0.05, 0.095, 0.1, 0xf6e9b4);
      break;
    }
    case 'sausage': {
      if (hung) { F.cylinder('goods', x, y - 0.34, z, 0.024, 0.3, c, 5, 0.02); F.box('goods', x, y - 0.03, z, 0.006, 0.06, 0.006, 0xd8d0c0); break; }
      // Lying in a row, a little apart, rounded ends showing.
      F.box('goods', x, y + 0.025, z, 0.05, 0.05, 0.24, c, (r() - 0.5) * 0.3);
      break;
    }
    case 'hat': {
      // A knitted hat: a dome with a folded brim, a bobble, a band of another colour.
      F.cylinder('goods', x, y, z, 0.085, 0.05, 0xe8e0d0, 7);
      F.cylinder('goods', x, y + 0.05, z, 0.085, 0.07, c, 7, 0.075);
      F.cylinder('goods', x, y + 0.12, z, 0.075, 0.05, c, 7, 0.03);
      F.cylinder('goods', x, y + 0.165, z, 0.035, 0.035, 0xf2efe6, 6, 0.03);
      F.cylinder('goods', x, y + 0.2, z, 0.03, 0.02, 0xf2efe6, 6, 0.01);
      break;
    }
    case 'mitten': {
      // A pair, one a little lower, a white band of pattern across the backs.
      for (const [o, dy] of [[-0.045, 0], [0.045, -0.02]] as const) {
        const yy = hung ? y - 0.12 + dy : y + 0.1 + dy;
        cut(F, 'goods', S.mitten, x + o, yy, z, 0.08, 0.18, 0.025, c);
        F.box('goods', x + o, yy - 0.035, z + 0.014, 0.075, 0.025, 0.004, 0xf2efe6);
      }
      break;
    }
    case 'scarf': {
      if (hung) { F.box('goods', x, y - 0.23, z, 0.11, 0.45, 0.02, c); for (const ty of [-0.08, -0.38]) F.box('goods', x, y + ty, z + 0.012, 0.11, 0.04, 0.004, 0xe8e0d0); break; }
      // Folded in a soft stack.
      for (let k = 0; k < 3; k++) F.box('goods', x, y + 0.02 + k * 0.04, z, 0.2, 0.038, 0.14, k % 2 ? c : 0xe8e0d0, (r() - 0.5) * 0.15);
      break;
    }
    case 'fudge': {
      // Paper cups of knäck in a tray.
      F.box('goods', x, y + 0.008, z, 0.11, 0.016, 0.11, 0xd8c8a8);
      for (const [ox, oz] of [[-0.025, -0.025], [0.025, -0.025], [-0.025, 0.025], [0.025, 0.025]]) F.cylinder('goods', x + ox, y + 0.016, z + oz, 0.02, 0.025, ox * oz > 0 ? 0xc83a2c : 0xf2efe6, 5, 0.017);
      break;
    }
    case 'box': {
      // A gift tin with a ribbon.
      const h = 0.06 + r() * 0.05;
      F.box('goods', x, y + h / 2, z, 0.16, h, 0.12, c, (r() - 0.5) * 0.3);
      F.box('goods', x, y + h + 0.004, z, 0.02, 0.008, 0.125, 0xe2b13c);
      break;
    }
    case 'card': {
      F.box('goods', x, y + 0.09, z, 0.11, 0.16, 0.01, 0xf2efe6, (r() - 0.5) * 0.2);
      F.box('goods', x, y + 0.1, z + 0.006, 0.08, 0.1, 0.004, c);
      break;
    }
    case 'horse': {
      const h = hung ? 0.16 : 0.12 + r() * 0.08;
      const yy = hung ? y - 0.2 : y;
      cut(F, 'goods', S.horse, x, yy, z, h * 1.1, h, h * 0.25, c, hung ? 0 : r() < 0.5 ? 0 : Math.PI);
      // The painted harness: a white band across the shoulder and saddle.
      F.box('goods', x - h * 0.05, yy + h * 0.52, z, h * 0.24, h * 0.18, h * 0.26, 0xf2efe6);
      break;
    }
    case 'heart': {
      const w = hung ? 0.16 : 0.12;
      const yy = hung ? y - 0.16 : y + w * 0.5;
      cut(F, 'goods', S.heart, x, yy, z, w, w, 0.015, c);
      // White icing round the edge, and the ribbon it hangs on.
      cut(F, 'goods', S.heart, x, yy + 0.004, z + 0.006, w * 0.8, w * 0.8, 0.012, 0xf6f0e4);
      cut(F, 'goods', S.heart, x, yy + 0.004, z + 0.008, w * 0.68, w * 0.68, 0.012, c);
      if (hung) F.box('goods', x, y - 0.04, z, 0.008, 0.08, 0.004, 0xc8372d);
      break;
    }
    case 'cane': {
      // A polkagris stick, red stripes round white, the crook turned over at the top.
      const h = hung ? 0.3 : 0.2;
      const yy = hung ? y - h - 0.06 : y;
      for (let k = 0; k < 6; k++) F.cylinder('goods', x, yy + (k * h) / 6, z, 0.014, h / 6, k % 2 ? c : 0xf6f2ec, 5);
      F.box('goods', x + 0.025, yy + h + 0.01, z, 0.06, 0.025, 0.025, 0xf6f2ec);
      F.box('goods', x + 0.05, yy + h - 0.02, z, 0.025, 0.05, 0.025, c);
      break;
    }
    case 'bottle': {
      F.cylinder('goods', x, y, z, 0.035, 0.16, c, 6);
      F.cylinder('goods', x, y + 0.16, z, 0.035, 0.04, c, 6, 0.012);
      F.cylinder('goods', x, y + 0.2, z, 0.012, 0.05, 0xd9c08a, 5);
      F.box('goods', x, y + 0.08, z + 0.034, 0.05, 0.06, 0.004, 0xf2e8d0);
      break;
    }
    case 'pot': {
      // A copper pot of glögg on its burner, a lid half off, the ladle in it.
      F.cylinder('goods', x, y, z, 0.13, 0.05, 0x222222, 7);
      F.cylinder('goods', x, y + 0.05, z, 0.17, 0.24, 0xa8603a, 8, 0.16);
      F.cylinder('goods', x, y + 0.28, z, 0.15, 0.01, 0x4a0e14, 8);
      F.cylinder('goods', x + 0.06, y + 0.3, z - 0.04, 0.16, 0.015, 0x8a4a2a, 8, 0.03);
      F.box('goods', x - 0.08, y + 0.36, z + 0.03, 0.015, 0.22, 0.015, 0x3a3a3a, 0.4);
      F.box('glow', x, y + 0.012, z, 0.18, 0.02, 0.18, 0xff7a3a);
      break;
    }
    case 'cup': {
      F.cylinder('goods', x, y, z, 0.035, 0.07, c === 0xd9c08a ? 0xf2efe6 : c, 6);
      F.box('goods', x + 0.04, y + 0.035, z, 0.02, 0.04, 0.01, c === 0xd9c08a ? 0xf2efe6 : c);
      break;
    }
    case 'jar': {
      F.cylinder('goods', x, y, z, 0.045, 0.13, c, 6, 0.042);
      F.cylinder('goods', x, y + 0.13, z, 0.048, 0.025, 0xe2b13c, 6);
      break;
    }
    case 'wreath': {
      // A ring of fir sprigs round a red bow, hung flat on the wall (its middle at y).
      const R = 0.17;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        F.box('goods', x + Math.sin(a) * R, y + Math.cos(a) * R, z, 0.1, 0.1, 0.05, k % 2 ? 0x1e3a26 : 0x2a4a30, 0);
      }
      for (let k = 0; k < 4; k++) { const a = k * 1.6 + 0.4; F.box('goods', x + Math.sin(a) * R, y + Math.cos(a) * R, z + 0.03, 0.03, 0.03, 0.03, 0xc8372d); }
      F.box('goods', x, y - R, z + 0.035, 0.1, 0.06, 0.02, 0xc8372d);
      F.box('goods', x, y - R - 0.07, z + 0.035, 0.03, 0.1, 0.015, 0xc8372d);
      break;
    }
  }
}
