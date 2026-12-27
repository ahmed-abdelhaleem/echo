import { MeshStandardMaterial, ShaderLib, UniformsUtils, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { Owned } from '../src/open/dispose';
import { beach, duneGeometry, dunes, groundGeometry, MARSA_SADAF_BEACH, profile, Sand, sandShader, SIWA_DUNES } from '../src/open/sand';
import { Trail } from '../src/open/trail';

const field = dunes(SIWA_DUNES);
const { origin, trend } = SIWA_DUNES;
/** A point given across (u, toward the slip side) and along (v) the field. */
const at = (u: number, v: number): { x: number; z: number } => ({
  x: origin.x + Math.cos(trend) * u + Math.sin(trend) * v,
  z: origin.z + Math.sin(trend) * u - Math.cos(trend) * v,
});

describe('Siwa dunes', () => {
  it('climb at 12 degrees on the wind side and drop at 32 on the slip face, at points across the field', () => {
    let windward = 0;
    let slip = 0;
    for (const v of [-80, -40, 40]) {
      for (let u = -330; u <= 300; u += 2.5) {
        const p = at(u, v);
        // Away from the rise out of the plain, the pad, the crest line and the trough between ridges.
        if (p.z < 182 || Math.hypot(p.x - 36, p.z - 178) < 20) continue;
        const near = field.nearest(p.x, p.z);
        if (!near || Math.abs(near.d) < 1.5) continue;
        const h = field.height(p.x, p.z);
        if (h < 0.8) continue;
        // Not where two ridges' faces meet in a valley.
        const e = 1.2;
        const n1 = field.nearest(at(u - e, v).x, at(u - e, v).z);
        const n2 = field.nearest(at(u + e, v).x, at(u + e, v).z);
        if (n1?.ridge !== near.ridge || n2?.ridge !== near.ridge) continue;
        const s = field.slope(p.x, p.z);
        if (near.d < 0) { expect(s, `wind side u=${u} v=${v}`).toBeGreaterThan(12 - 1.5); expect(s).toBeLessThan(12 + 1.5); windward++; }
        else { expect(s, `slip face u=${u} v=${v}`).toBeGreaterThan(32 - 1.5); expect(s).toBeLessThan(32 + 1.5); slip++; }
      }
    }
    expect(windward).toBeGreaterThan(200);
    expect(slip).toBeGreaterThan(60);
  });

  it('run NNW to SSE with the slip face to the east', () => {
    // Along the crest the ground stays high; across it, it falls away.
    const crest = field.crests({ x0: -200, x1: 200, z0: 190, z1: 330 }, 3, 2).find((l) => l.some((p) => p.y > 20))!;
    const a = crest[0];
    const b = crest[crest.length - 1];
    const bearing = (Math.atan2(b.x - a.x, -(b.z - a.z)) * 180) / Math.PI;
    // Measured north to south, so the line points SSE (157.5) or NNW (-22.5).
    expect(Math.abs(((bearing + 180 + 22.5) % 180) - 180 + 180) % 180).toBeLessThan(4);
    expect(field.wind.x).toBeGreaterThan(0.8);
    const top = crest[Math.floor(crest.length / 2)];
    expect(field.height(top.x + 8, top.z)).toBeLessThan(field.height(top.x - 8, top.z));
  });

  it('stand no higher than 22 m, the big one 22 m', () => {
    let top = 0;
    for (let x = -300; x <= 400; x += 1.5) for (let z = 60; z <= 420; z += 1.5) top = Math.max(top, field.height(x, z));
    expect(top).toBeLessThanOrEqual(22 + 1e-9);
    expect(top).toBeGreaterThan(21.5);
    const big = field.crests({ x0: -200, x1: 200, z0: 190, z1: 330 }, 3, 2).flat();
    expect(Math.max(...big.map((p) => p.y))).toBeCloseTo(22, 3);
  });

  it('carry a flat pad on the big crest at (36, 178) to drive onto', () => {
    for (let a = 0; a < 12; a++) for (const r of [0, 2, 4, 5.5]) {
      const x = 36 + Math.cos(a) * r;
      const z = 178 + Math.sin(a) * r;
      expect(field.height(x, z)).toBeCloseTo(22, 5);
    }
    // The wind side runs straight up onto it, no steeper than a car will climb.
    const up = at(-20, 0);
    expect(field.slope(up.x, up.z)).toBeLessThan(15);
  });

  it('rise out of the plain and leave the camp at (72, 146) flat', () => {
    expect(field.height(72, 146)).toBeCloseTo(0, 3);
    expect(field.slope(72, 146)).toBeLessThan(1);
    for (let x = -200; x <= 200; x += 10) expect(field.height(x, 120)).toBe(0);
  });

  it('make a mesh with every crest a sharp line', () => {
    const area = { x0: -20, x1: 60, z0: 190, z1: 260 };
    const g = duneGeometry(field, area, 2);
    const p = g.getAttribute('position');
    const index = g.getIndex()!;
    expect(index.count % 3).toBe(0);
    for (let i = 0; i < index.count; i++) expect(index.getX(i)).toBeLessThan(p.count);
    for (let i = 0; i < p.count; i++) expect(p.getY(i)).toBeCloseTo(field.height(p.getX(i), p.getZ(i)), 4);
    // The tallest vertex in each row sits on the crest: within a few centimetres of the true top.
    const best = new Map<number, number>();
    for (let i = 0; i < p.count; i++) { const z = Math.round(p.getZ(i)); best.set(z, Math.max(best.get(z) ?? 0, p.getY(i))); }
    for (const [z, y] of best) {
      let top = 0;
      for (let x = area.x0; x <= area.x1; x += 0.05) top = Math.max(top, field.height(x, z));
      expect(y, `row z=${z}`).toBeGreaterThan(top - 0.08);
    }
    const flat = groundGeometry(() => 1, { x0: 0, x1: 4, z0: 0, z1: 4 }, 1);
    expect(flat.getAttribute('position').count).toBe(25);
  });
});

describe('Marsa Sadaf beach', () => {
  const h = beach({ ...MARSA_SADAF_BEACH, cusps: 0 });
  it('follows its section from the dune foot to the reef edge', () => {
    for (const [x, y] of MARSA_SADAF_BEACH.points) expect(h(x, 0), `x=${x}`).toBeCloseTo(y, 2);
    // The lagoon floor rises to the reef flat, then drops away beyond it.
    for (let x = 158; x <= 178; x += 2) expect(h(x, 40)).toBeLessThanOrEqual(-1.1);
    expect(h(190, 0)).toBeLessThan(-8);
    expect(h(93, 0)).toBeGreaterThan(0);
    expect(h(96, 0)).toBeLessThan(0);
  });
  it('has cusps along the swash zone only', () => {
    const c = beach(MARSA_SADAF_BEACH);
    let most = 0;
    for (let z = 0; z < 46; z += 0.5) most = Math.max(most, Math.abs(c(86, z) - h(86, z)));
    expect(most).toBeGreaterThan(0.05);
    for (let z = 0; z < 46; z += 0.5) { expect(c(40, z)).toBeCloseTo(h(40, z), 6); expect(c(140, z)).toBeCloseTo(h(140, z), 6); }
  });
  it('eases between its points', () => {
    const p = profile([[0, 0], [10, 1]]);
    expect(p(-5)).toBe(0);
    expect(p(15)).toBe(1);
    expect(p(5)).toBeCloseTo(0.5, 6);
  });
});

function compile(m: MeshStandardMaterial): { before: string; after: WebGLProgramParametersWithUniforms } {
  const source = (): WebGLProgramParametersWithUniforms => ({
    uniforms: UniformsUtils.clone(ShaderLib.standard.uniforms), vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader,
  } as unknown as WebGLProgramParametersWithUniforms);
  const after = source();
  m.onBeforeCompile(after, null as unknown as WebGLRenderer);
  return { before: ShaderLib.standard.fragmentShader, after };
}

describe('sand material', () => {
  const renderer = { autoClear: true } as unknown as WebGLRenderer;
  it('names every baked value in its program key', () => {
    const sand = new Sand(new Trail(renderer, new Owned()), { x: 1, z: 0 });
    const dune = sand.material({ kind: 'dune', tone: 0xe2a262, prints: 0.09 }).customProgramCacheKey();
    expect(dune).toContain('sand:dune');
    expect(dune).toContain('tone=e2a262');
    expect(dune).toContain('prints=0.090');
    expect(sand.material({ kind: 'beach', tone: 0xe2a262, prints: 0.09 }).customProgramCacheKey()).not.toBe(dune);
    expect(sand.material({ kind: 'dune', tone: 0xe2a263, prints: 0.09 }).customProgramCacheKey()).not.toBe(dune);
    expect(sand.material({ kind: 'dune', tone: 0xe2a262, prints: 0.08 }).customProgramCacheKey()).not.toBe(dune);
    // The waterline is a uniform: it does not make a new program.
    expect(sand.material({ kind: 'dune', tone: 0xe2a262, prints: 0.09, wetLine: 0.6 }).customProgramCacheKey()).toBe(dune);
    expect(new Sand().material({ kind: 'dune', tone: 0xe2a262, prints: 0.09 }).customProgramCacheKey()).toContain('prints=off');
    expect(sandShader({ kind: 'beach', tone: 0xe8d6b0, prints: 0.04, trail: true }).key).toBe('sand:beach:tone=e8d6b0:prints=0.040');
  });

  it('lays a salt crust as its own program: white, cracked into plates, no ripples, sparkling at a low sun', () => {
    const sand = new Sand(new Trail(renderer, new Owned()), { x: 1, z: 0 });
    const m = sand.material({ kind: 'salt' });
    const key = m.customProgramCacheKey();
    expect(key).toContain('sand:salt');
    expect(key).toContain('tone=f2f0ea');
    expect(key).toContain('prints=0.015');
    expect(key).not.toBe(sand.material({ kind: 'dune' }).customProgramCacheKey());
    const salt = compile(m).after.fragmentShader;
    const dune = compile(sand.material({ kind: 'dune' })).after.fragmentShader;
    // The plates and their rims are drawn; the dune's ripples are switched off; the sparkle reads the sun's height.
    expect(salt).toContain('saltCells(');
    expect(salt).toContain('saltHeight(');
    expect(salt).toMatch(/float calm = [^;]*\* 0\.0;/);
    expect(salt).toContain('NUM_DIR_LIGHTS > 0');
    // Dunes and beaches are as they were: none of the salt is written into them.
    expect(dune).not.toContain('saltCells');
    expect(dune).not.toMatch(/float calm = [^;]*\* 0\.0;/);
  });

  it('writes into every anchor of the real standard shader and is handed what it reads', () => {
    const trail = new Trail(renderer, new Owned());
    const sand = new Sand(trail);
    for (const kind of ['beach', 'dune', 'salt'] as const) {
      const base = new MeshStandardMaterial();
      const key = base.customProgramCacheKey();
      const { before, after } = compile(sand.material({ kind }, base));
      expect(base.customProgramCacheKey()).toBe(key);
      for (const a of ['#include <common>', '#include <color_fragment>', '#include <roughnessmap_fragment>', '#include <metalnessmap_fragment>', '#include <normal_fragment_maps>']) {
        const grown = (s: string): number => { const i = s.indexOf(a); const n = s.indexOf('#include', i + a.length); return n - i; };
        expect(before.includes(a), a).toBe(true);
        expect(grown(after.fragmentShader), `${kind} ${a}`).toBeGreaterThan(grown(before) + 20);
      }
      expect(after.fragmentShader.indexOf('#include <opaque_fragment>') - after.fragmentShader.lastIndexOf('#include', after.fragmentShader.indexOf('#include <opaque_fragment>') - 1))
        .toBeGreaterThan(before.indexOf('#include <opaque_fragment>') - before.lastIndexOf('#include', before.indexOf('#include <opaque_fragment>') - 1) + 20);
      for (const [, name] of after.fragmentShader.matchAll(/uniform\s+\w+\s+(uSand\w+|uTrail\w*)/g)) expect(after.uniforms[name], name).toBeDefined();
      expect(after.uniforms.uSandWind).toBe(sand.uniforms.uSandWind);
      expect(after.uniforms.uTrail).toBe(trail.uniforms.uTrail);
    }
  });
});
