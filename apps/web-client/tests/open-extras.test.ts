import { readFileSync } from 'node:fs';
import { BufferAttribute, BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { crowd } from '../src/open/clothing-outfits';
import { assign, EXTRA_DOES, EXTRA_RANGE, layout, loopsOf, type ExtraGroup } from '../src/open/extras';
import { EXTRA_CLIPS, PART, seatBaked, seatKey, SEAT_STEP, simplify, SIT_LOOPS, STAND_LOOPS, walkSpeed } from '../src/open/extras-bake';

/**
 * The extras' planning, which needs no picture: where everyone of a group stands, who plays
 * whom, which loops are asked for, and the welding of a simpler body. What is drawn is looked
 * at in `/?lab=extras`.
 */
const SEATS = Array.from({ length: 16 }, (_, i) => ({ x: i % 4, z: Math.floor(i / 4) * 2, yaw: i, height: 0.45 }));
const GROUPS: ExtraGroup[] = [
  { kind: 'cold', at: { x: 0, z: 8 }, n: 10, r: 2.6 },
  { kind: 'browse', at: { x: 8, z: 6 }, yaw: 0, n: 6 },
  { kind: 'talk', at: { x: -8, z: 8 }, n: 9, r: 3.6 },
  { kind: 'sit', seats: SEATS, n: 12 },
  { kind: 'stroll', path: [{ x: -16, z: 3 }, { x: 2, z: 3.6 }, { x: 17, z: 3 }], n: 8 },
  { kind: 'beach', at: { x: 11, z: 18 }, yaw: Math.PI / 2, n: 8, r: 4 },
  { kind: 'play', at: { x: 2, z: 15 }, n: 3 },
];

describe('extras: where everyone is', () => {
  it('stands as many as were asked for, the same for the same seed', () => {
    const a = layout(GROUPS, 7);
    expect(a).toHaveLength(10 + 6 + 9 + 12 + 8 + 8 + 3);
    expect(layout(GROUPS, 7)).toEqual(a);
    expect(layout(GROUPS, 8)).not.toEqual(a);
    for (const s of a) for (const v of [s.x, s.z, s.yaw]) expect(Number.isFinite(v)).toBe(true);
  });

  it('keeps people of a group apart and inside its radius', () => {
    const a = layout(GROUPS, 7);
    for (const [gi, apart] of [[0, 0.6], [1, 0.5], [5, 1.1], [6, 0.7]] as const) {
      const mine = a.filter((s) => s.group === gi);
      for (let i = 0; i < mine.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(mine[i].x - mine[j].x, mine[i].z - mine[j].z), `group ${gi}`).toBeGreaterThan(apart);
    }
    const g = GROUPS[0];
    for (const s of a.filter((x) => x.group === 0)) expect(Math.hypot(s.x - g.at!.x, s.z - g.at!.z)).toBeLessThanOrEqual(g.r! + 1e-9);
  });

  it('stands talkers in rings of two to four, facing the middle', () => {
    const a = layout(GROUPS, 7).filter((s) => s.kind === 'talk');
    const rings = new Map<number, typeof a>();
    for (const s of a) rings.set(s.ring!, [...(rings.get(s.ring!) ?? []), s]);
    for (const ring of rings.values()) {
      expect(ring.length).toBeGreaterThanOrEqual(2);
      expect(ring.length).toBeLessThanOrEqual(4);
      const cx = ring.reduce((t, s) => t + s.x, 0) / ring.length;
      const cz = ring.reduce((t, s) => t + s.z, 0) / ring.length;
      for (const s of ring) {
        const d = Math.hypot(cx - s.x, cz - s.z);
        // Facing within 50 degrees of the middle of the ring.
        expect((Math.sin(s.yaw) * (cx - s.x) + Math.cos(s.yaw) * (cz - s.z)) / d).toBeGreaterThan(0.64);
        expect(d).toBeLessThan(0.9);
      }
    }
    // Ring centres leave room to pass.
    const centres = [...rings.values()].map((r) => ({ x: r.reduce((t, s) => t + s.x, 0) / r.length, z: r.reduce((t, s) => t + s.z, 0) / r.length }));
    for (let i = 0; i < centres.length; i++) for (let j = 0; j < i; j++) expect(Math.hypot(centres[i].x - centres[j].x, centres[i].z - centres[j].z)).toBeGreaterThan(1.3);
  });

  it('seats sitters on seats that were given, one each, and all of them when no number is', () => {
    const a = layout(GROUPS, 7).filter((s) => s.kind === 'sit');
    const used = new Set(a.map((s) => `${s.x},${s.z}`));
    expect(used.size).toBe(12);
    for (const s of a) {
      const seat = SEATS.find((q) => q.x === s.x && q.z === s.z)!;
      expect(seat).toBeTruthy();
      expect(s.yaw).toBe(seat.yaw);
      expect(s.seat).toEqual({ kind: 'chair', height: 0.45, y: undefined });
    }
    expect(layout([{ kind: 'sit', seats: SEATS }], 1)).toHaveLength(16);
    expect(layout([{ kind: 'sit', seats: SEATS, n: 40 }], 1)).toHaveLength(16);
    // A wall and a crate are sat on as a step is: no backrest to lean into.
    expect(layout([{ kind: 'sit', seats: [{ x: 0, z: 0, yaw: 0, kind: 'wall', height: 0.5 }] }], 1)[0].seat).toMatchObject({ kind: 'step', height: 0.5 });
  });

  it('faces a row of browsers at the stall and beach sitters at the sea', () => {
    const a = layout(GROUPS, 7);
    for (const s of a.filter((x) => x.kind === 'browse')) { expect(Math.abs(s.yaw)).toBeLessThan(0.3); expect(s.z).toBeLessThan(6.2); }
    for (const s of a.filter((x) => x.kind === 'beach')) { expect(Math.abs(s.yaw - Math.PI / 2)).toBeLessThan(0.5); expect(['cross', 'legs-out', 'lie-back']).toContain(s.pose); }
    for (const s of a.filter((x) => x.kind === 'stroll')) { expect(s.along).toBeGreaterThanOrEqual(0); expect(s.along).toBeLessThan(1); expect([1, -1]).toContain(s.dir); }
  });
});

describe('extras: who plays whom', () => {
  it('gives children the playing, keeps them out of the coffee house, and uses every look', () => {
    for (const place of ['redsea', 'siwa', 'stockholm'] as const) {
      const looks = crowd(place, 3, 24);
      const slots = layout(GROUPS, 7);
      const who = assign(slots, looks, GROUPS.map(() => null), 7);
      expect(who).toHaveLength(slots.length);
      slots.forEach((s, i) => {
        if (s.kind === 'play') expect(looks[who[i]].child, `${place} play`).toBe(true);
        if (s.kind === 'sit' || s.kind === 'talk' || s.kind === 'cold') expect(!!looks[who[i]].child, `${place} ${s.kind}`).toBe(false);
      });
      expect(new Set(who).size).toBeGreaterThan(looks.length * 0.8);
      expect(assign(slots, looks, GROUPS.map(() => null), 7)).toEqual(who);
    }
  });

  it("keeps to a group's own looks", () => {
    const looks = crowd('siwa', 3, 8);
    const slots = layout(GROUPS, 7);
    const who = assign(slots, looks, GROUPS.map((_, i) => (i === 3 ? [2, 5] : null)), 7);
    slots.forEach((s, i) => { if (s.group === 3) expect([2, 5]).toContain(who[i]); });
  });
});

describe('extras: loops', () => {
  const clips = new Set((JSON.parse(readFileSync(new URL('../public/assets/people/clips.json', import.meta.url), 'utf8')) as { clips: { name: string }[] }).clips.map((c) => c.name));

  it('plays only clips that were converted', () => {
    for (const c of EXTRA_CLIPS) expect(clips.has(c), c).toBe(true);
  });

  it('asks for loops the bake knows', () => {
    const slots = layout(GROUPS, 7);
    for (const s of slots) for (const [key] of loopsOf(s, GROUPS[s.group], { old: s.seed % 2 === 0 })) {
      const [kind, ...rest] = key.split('.');
      if (kind === 'stand') expect(STAND_LOOPS, key).toContain(rest[0]);
      else if (kind === 'sit') { expect(SIT_LOOPS, key).toContain(rest[2]); expect(['chair', 'bench', 'step']).toContain(rest[0]); }
      else if (kind === 'ground') expect(['cross', 'legs-out', 'lie-back']).toContain(rest[0]);
      else expect(kind, key).toBe('walk');
    }
    for (const list of Object.values(EXTRA_DOES)) for (const [, w] of list) expect(w).toBeGreaterThan(0);
    // No tea on a bench that has none.
    const bench = layout([{ kind: 'sit', seats: SEATS, sip: 0 }], 1)[0];
    expect(loopsOf(bench, { kind: 'sit', sip: 0 }, {}).some(([k]) => k.endsWith('.sip'))).toBe(false);
    expect(loopsOf(bench, { kind: 'sit' }, {}).some(([k]) => k.endsWith('.sip'))).toBe(true);
  });

  it('bakes seats in steps small enough for the feet', () => {
    expect(SEAT_STEP).toBeLessThanOrEqual(0.03);
    for (const h of [0.2, 0.38, 0.45, 0.46, 0.5]) expect(Math.abs(seatBaked(h) - h)).toBeLessThanOrEqual(SEAT_STEP / 2 + 1e-9);
    expect(seatKey('chair', 0.45, 'idle')).toBe(seatKey('chair', 0.46, 'idle'));
    expect(seatKey('chair', 0.45, 'idle')).not.toBe(seatKey('chair', 0.5, 'idle'));
    expect(walkSpeed(true, false)).toBeLessThan(walkSpeed(false, false));
  });

  it('draws nearer levels nearer, and shadows no further than the middle one', () => {
    for (const r of Object.values(EXTRA_RANGE)) { expect(r.near).toBeLessThan(r.mid); expect(r.shadow).toBeLessThanOrEqual(r.mid); }
    expect(EXTRA_RANGE.high.near).toBeGreaterThan(6);
  });
});

describe('extras: a simpler body', () => {
  /** A tube of `rings` x `around` quads (wider than a cube, flatter than one), a seam in its picture down one side, and a cloth tube 5 mm outside it. */
  const tube = (): { g: BufferGeometry; covered: Float32Array } => {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], ind: number[] = [], wgt: number[] = [], part: number[] = [], index: number[] = [], covered: number[] = [];
    const rings = 40, around = 8;
    for (const [p, r] of [[PART.body, 0.1], [PART.cloth, 0.105]] as const) {
      const base = pos.length / 3;
      for (let i = 0; i <= rings; i++) for (let j = 0; j <= around; j++) {
        const a = (j / around) * Math.PI * 2;
        pos.push(Math.sin(a) * r, i * 0.02, Math.cos(a) * r);
        nor.push(Math.sin(a), 0, Math.cos(a));
        uv.push(j / around, i / rings);
        col.push(1, 1, 1);
        ind.push(i < rings / 2 ? 0 : 1, 0, 0, 0);
        wgt.push(1, 0, 0, 0);
        part.push(p, 0);
        covered.push(p === PART.body && i < rings / 2 ? 1 : 0);
      }
      for (let i = 0; i < rings; i++) for (let j = 0; j < around; j++) {
        const a = base + i * (around + 1) + j;
        index.push(a, a + 1, a + around + 1, a + 1, a + around + 2, a + around + 1);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
    g.setAttribute('xIndex', new BufferAttribute(new Uint8Array(ind), 4));
    g.setAttribute('xWeight', new BufferAttribute(new Float32Array(wgt), 4));
    g.setAttribute('aPart', new BufferAttribute(new Float32Array(part), 2));
    g.setIndex(index);
    return { g, covered: new Float32Array(covered) };
  };

  it('has fewer triangles, none fallen flat, and no crack along a seam of the picture', () => {
    const { g } = tube();
    const s = simplify(g, 0.05);
    expect(s.index!.count).toBeLessThan(g.index!.count * 0.5);
    expect(s.index!.count).toBeGreaterThan(0);
    const P = s.attributes.position;
    const key = (i: number): string => `${Math.round(P.getX(i) * 1e5)},${Math.round(P.getY(i) * 1e5)},${Math.round(P.getZ(i) * 1e5)},${s.attributes.aPart.getX(i)}`;
    const edges = new Map<string, number>();
    for (let t = 0; t < s.index!.count; t += 3) {
      const v = [0, 1, 2].map((k) => key(s.index!.getX(t + k)));
      expect(new Set(v).size, 'a triangle on a line').toBe(3);
      for (let k = 0; k < 3; k++) { const e = [v[k], v[(k + 1) % 3]].sort().join('|'); edges.set(e, (edges.get(e) ?? 0) + 1); }
    }
    // Closed all the way round: only the two open ends of each tube have edges with one triangle.
    const open = [...edges.entries()].filter(([, n]) => n === 1).map(([e]) => e);
    for (const e of open) { const ys = e.split('|').map((p) => Number(p.split(',')[1])); expect(ys[0] < 6000 || ys[0] > 74000, e).toBe(true); }
    // The same for the same body.
    expect(Array.from(simplify(g, 0.05).index!.array)).toEqual(Array.from(s.index!.array));
  });

  it('never welds cloth onto the skin under it, and leaves covered skin out', () => {
    const { g, covered } = tube();
    const s = simplify(g, 0.05, 1 / 12, covered);
    const P = s.attributes.position;
    const at = new Map<string, Set<number>>();
    for (let i = 0; i < P.count; i++) { const k = `${P.getX(i)},${P.getY(i)},${P.getZ(i)}`; at.set(k, (at.get(k) ?? new Set()).add(s.attributes.aPart.getX(i))); }
    for (const parts of at.values()) expect(parts.has(PART.cloth) && parts.has(PART.body)).toBe(false);
    let lowSkin = 0;
    for (let t = 0; t < s.index!.count; t += 3) {
      const i = s.index!.getX(t);
      if (s.attributes.aPart.getX(i) === PART.body && [0, 1, 2].every((k) => P.getY(s.index!.getX(t + k)) < 0.36)) lowSkin++;
    }
    expect(lowSkin).toBe(0);
    expect(simplify(g, 0.05).index!.count).toBeGreaterThan(s.index!.count);
  });
});
