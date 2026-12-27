import { Box3, type BufferGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { plant, PLANT_KINDS, plantSize, plantTrunk } from '../src/open/plants';

const tris = (g: BufferGeometry): number => (g.index ? g.index.count : g.attributes.position.count) / 3;
const box = (g: BufferGeometry): Box3 => new Box3().setFromBufferAttribute(g.attributes.position as never);

describe('plants', () => {
  for (const kind of PLANT_KINDS) {
    it(`${kind}: the same seed builds the same tree, another seed another`, () => {
      const a = plant(kind, 3);
      const b = plant(kind, 3);
      const c = plant(kind, 4);
      expect(Array.from(a.leaves.attributes.position.array)).toEqual(Array.from(b.leaves.attributes.position.array));
      expect(Array.from(a.wood.attributes.position.array)).not.toEqual(Array.from(c.wood.attributes.position.array));
    });

    it(`${kind}: stands on its foot, within its size, finite, and within a triangle budget`, () => {
      const s = plant(kind, 1);
      const { height, radius } = plantSize(kind);
      for (const g of [s.wood, s.leaves]) {
        const arr = g.attributes.position.array as Float32Array;
        expect(arr.every(Number.isFinite)).toBe(true);
        for (const name of ['normal', 'uv', 'color', 'bend']) expect(g.attributes[name]?.count, name).toBe(g.attributes.position.count);
      }
      const wood = box(s.wood);
      // A leaning stem's lowest ring dips a little into the ground.
      expect(wood.min.y).toBeGreaterThan(-0.12);
      expect(wood.min.y).toBeLessThan(0.05);
      const leaves = box(s.leaves);
      expect(leaves.max.y).toBeLessThanOrEqual(s.height + 1e-6);
      expect(box(s.wood).max.y).toBeLessThanOrEqual(s.height + 1e-6);
      expect(s.height).toBeGreaterThan(height * 0.6);
      expect(s.height).toBeLessThan(height * 1.6);
      const reach = Math.max(-leaves.min.x, leaves.max.x, -leaves.min.z, leaves.max.z);
      expect(reach).toBeLessThanOrEqual(s.radius + 1e-6);
      expect(s.radius).toBeLessThan(radius * 1.8);
      // Every tree's foot is round its own origin, inside its blocker.
      const foot = new Vector3();
      const pos = s.wood.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        foot.fromBufferAttribute(pos, i);
        if (foot.y < 0.1) expect(Math.hypot(foot.x, foot.z)).toBeLessThan(plantTrunk(kind) * 1.7);
      }
      expect(tris(s.wood) + tris(s.leaves)).toBeLessThan(26_000);
    });
  }

  it('the date palm has the crown of a date palm: many arching fronds, a dead skirt, and dates', () => {
    const s = plant('date-palm', 2);
    const pos = s.leaves.attributes.position;
    const uv = s.leaves.attributes.uv;
    const col = s.leaves.attributes.color;
    const p = new Vector3();
    let crownTop = -Infinity;
    for (let i = 0; i < pos.count; i++) crownTop = Math.max(crownTop, pos.getY(i));
    const trunkTop = box(s.wood).max.y;
    let wide = 0;
    let below = 0;
    let dead = 0;
    let dates = 0;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      const u = uv.getX(i);
      const v = uv.getY(i);
      // Living fronds (the first quarter of the atlas) reach out three metres and more...
      if (u < 0.5 && v > 0.5 && Math.hypot(p.x, p.z) > 3) wide++;
      // ...and arch down below the top of the trunk at their tips.
      if (u < 0.5 && v > 0.5 && p.y < trunkTop - 1) below++;
      // The skirt: dead fronds (the second quarter) hanging down along the trunk.
      if (u > 0.5 && v > 0.5 && p.y < trunkTop - 1 && Math.hypot(p.x, p.z) < 2.5) dead++;
      // Dates and their stalks use the plain quarter, coloured yellow to red to brown.
      if (u < 0.5 && v < 0.5 && col.getX(i) > col.getZ(i) * 1.5) dates++;
    }
    expect(crownTop - trunkTop).toBeGreaterThan(1.5);
    expect(wide).toBeGreaterThan(200);
    expect(below).toBeGreaterThan(100);
    expect(dead).toBeGreaterThan(100);
    // Several bunches of about a hundred dates, seven vertices each.
    expect(dates).toBeGreaterThan(2000);
  });

  it('the date palm stays inside its budgets: whole under 12 k triangles, the middle version about 2 k, on the same line', () => {
    for (const seed of [17, 118, 219, 3, 4]) {
      const s = plant('date-palm', seed);
      expect(s.mid).toBeTruthy();
      const whole = tris(s.wood) + tris(s.leaves);
      const mid = tris(s.mid!.wood) + tris(s.mid!.leaves);
      expect(whole).toBeLessThan(12_000);
      expect(mid).toBeLessThan(2_300);
      expect(mid).toBeGreaterThan(1_200);
      // The middle version is the same tree: the trunk tops and the crowns' reach agree to a few centimetres.
      const a = box(s.wood);
      const b = box(s.mid!.wood);
      expect(Math.abs(a.max.y - b.max.y)).toBeLessThan(0.08);
      const ca = box(s.leaves);
      const cb = box(s.mid!.leaves);
      for (const k of ['x', 'y', 'z'] as const) {
        expect(Math.abs(ca.min[k] - cb.min[k])).toBeLessThan(0.35);
        expect(Math.abs(ca.max[k] - cb.max[k])).toBeLessThan(0.35);
      }
    }
  });

  it('the date palm trunk is 35 to 50 cm across at chest height, as a real one', () => {
    for (const seed of [1, 2, 3]) {
      const s = plant('date-palm', seed);
      const pos = s.wood.attributes.position;
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (y > 1.2 && y < 1.6) { lo = Math.min(lo, pos.getX(i)); hi = Math.max(hi, pos.getX(i)); }
      }
      expect(hi - lo).toBeGreaterThan(0.35);
      expect(hi - lo).toBeLessThan(0.55);
    }
  });

  it('the date palm crown is full: seventy and more fronds', () => {
    // Living fronds use the first quarter of the atlas; each frond lays two ranks of two halves, 9 points of 2 each.
    const s = plant('date-palm', 5);
    const uv = s.leaves.attributes.uv;
    let leaf = 0;
    for (let i = 0; i < uv.count; i++) if (uv.getX(i) < 0.5 && uv.getY(i) > 0.5) leaf++;
    expect(leaf / (2 * 2 * 9 * 2)).toBeGreaterThanOrEqual(70);
  });

  it('the doum palm forks: its wood reaches out to the sides, the others stand straight', () => {
    // Width of the wood as a share of the tree's height.
    const spread = (k: 'doum-palm' | 'washingtonia'): number => {
      const s = plant(k, 1);
      const b = box(s.wood);
      return Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / s.height;
    };
    expect(spread('doum-palm')).toBeGreaterThan(0.3);
    expect(spread('washingtonia')).toBeLessThan(0.2);
  });
});
