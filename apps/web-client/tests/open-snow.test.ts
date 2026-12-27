import { BufferGeometry, MeshStandardMaterial, ShaderLib, UniformsUtils, Vector3, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { Owned } from '../src/open/dispose';
import {
  bankGeometry, Breath, capGeometry, capsGeometry, icicleGeometry, iceMaterial, Snow, SnowFall, snowShader, type SnowContext,
} from '../src/open/snow';
import { Trail } from '../src/open/trail';
import type { Stage } from '../src/render/stage';
import type { WetGround } from '../src/render/wet-ground';

/** The anchors in three's standard material that the ground materials write after (or, for the last, before). */
const ANCHORS = ['#include <common>', '#include <color_fragment>', '#include <roughnessmap_fragment>', '#include <normal_fragment_maps>', '#include <opaque_fragment>'];

/** Run a material's shader change on three's real standard shader, as the renderer would. */
function compile(m: MeshStandardMaterial): { before: WebGLProgramParametersWithUniforms; after: WebGLProgramParametersWithUniforms } {
  const source = (): WebGLProgramParametersWithUniforms => ({
    uniforms: UniformsUtils.clone(ShaderLib.standard.uniforms), vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader,
  } as unknown as WebGLProgramParametersWithUniforms);
  const after = source();
  m.onBeforeCompile(after, null as unknown as WebGLRenderer);
  return { before: source(), after };
}

/** The text between an anchor and the next `#include` grew (or, `before`, the text leading up to it). */
function grewAt(before: string, after: string, anchor: string, side: 'after' | 'before' = 'after'): boolean {
  const piece = (s: string): string => {
    const at = s.indexOf(anchor);
    if (at < 0) return '';
    if (side === 'after') { const next = s.indexOf('#include', at + anchor.length); return s.slice(at, next < 0 ? undefined : next); }
    return s.slice(s.lastIndexOf('#include', at - 1), at);
  };
  return before.includes(anchor) && piece(after).length > piece(before).length + 20;
}

function fakeRenderer(): WebGLRenderer {
  return {
    autoClear: true, getRenderTarget: () => null, setRenderTarget: () => undefined, clear: () => undefined, render: () => undefined,
    getClearColor: (c: unknown) => c, getClearAlpha: () => 1, setClearColor: () => undefined,
    getDrawingBufferSize: (v: { set(x: number, y: number): unknown }) => v.set(1280, 720), getPixelRatio: () => 1,
  } as unknown as WebGLRenderer;
}

const context = (own = new Owned()): SnowContext => ({ stage: { renderer: fakeRenderer(), quality: 'high', camera: { fov: 50 } } as unknown as Stage, own });

describe('snow materials', () => {
  it('write into every anchor of the real standard shader', () => {
    const own = new Owned();
    const snow = new Snow(context(own), new Trail(fakeRenderer(), own));
    for (const m of [snow.material(), snow.lying(new MeshStandardMaterial(), { joints: 0.5 })]) {
      const { before, after } = compile(m);
      for (const a of ANCHORS.slice(0, -1)) expect(grewAt(before.fragmentShader, after.fragmentShader, a), a).toBe(true);
      expect(grewAt(before.fragmentShader, after.fragmentShader, '#include <opaque_fragment>', 'before')).toBe(true);
      expect(grewAt(before.fragmentShader, after.fragmentShader, '#include <metalnessmap_fragment>')).toBe(true);
      // The uniforms the code reads are handed over, shared with the place.
      for (const u of ['uSnowOn', 'uSnowCover', 'uSnowDirt', 'uSnowTop', 'uTrail', 'uTrailWin']) expect(after.uniforms[u], u).toBeDefined();
      expect(after.uniforms.uSnowOn).toBe(snow.uniforms.uSnowOn);
      // Every uniform the code declares is one it is given.
      for (const [, name] of after.fragmentShader.matchAll(/uniform\s+\w+\s+(uSnow\w+|uTrail\w*)/g)) expect(after.uniforms[name], name).toBeDefined();
    }
  });

  it('name every baked value in the program key, and only those', () => {
    const own = new Owned();
    const snow = new Snow(context(own));
    const base = new MeshStandardMaterial();
    const a = snow.lying(base, { drift: 0.5, prints: 0.07, joints: 0.8 }).customProgramCacheKey();
    expect(a).toContain('drift=0.500');
    expect(a).toContain('prints=off');
    expect(a).toContain('joints=0.800');
    expect(snow.lying(base, { drift: 0.6, joints: 0.8 }).customProgramCacheKey()).not.toBe(a);
    expect(snow.lying(base, { drift: 0.5, joints: 0.7 }).customProgramCacheKey()).not.toBe(a);
    // Cover and dirt are uniforms: the same program serves every amount.
    expect(snow.lying(base, { drift: 0.5, joints: 0.8, cover: 0.2, dirt: 0.9 }).customProgramCacheKey()).toBe(a);
    expect(snow.material({ dirt: 0 }).customProgramCacheKey()).toBe(snow.material({ dirt: 0.8 }).customProgramCacheKey());
    expect(snow.material({ prints: 0.05 }).customProgramCacheKey()).toMatch(/snow:solid/);
    const withTrail = new Snow(context(own), new Trail(fakeRenderer(), own));
    expect(withTrail.material({ prints: 0.05 }).customProgramCacheKey()).toContain('prints=0.050');
    expect(withTrail.material({ prints: 0.05 }).customProgramCacheKey()).not.toBe(withTrail.material({ prints: 0.06 }).customProgramCacheKey());
    expect(snowShader({ solid: false, drift: 0.25, prints: 0.07, trail: true, joints: 0 }).key).toBe('snow:lying:drift=0.250:prints=0.070:joints=0.000');
  });

  it('leave the shared material untouched, and say how much lies through a uniform', () => {
    const snow = new Snow(context());
    const shared = new MeshStandardMaterial({ roughness: 0.4 });
    const key = shared.customProgramCacheKey();
    const made = snow.lying(shared, { cover: 0.3 });
    expect(made).not.toBe(shared);
    expect(shared.customProgramCacheKey()).toBe(key);
    snow.cover(made, 0.9);
    expect(compile(made).after.uniforms.uSnowCover.value).toBe(0.9);
    snow.setQuality('low');
    expect(snow.uniforms.uSnowOn.value).toBe(0);
    snow.setQuality('high');
    expect(snow.uniforms.uSnowOn.value).toBe(1);
  });
});

describe('ice', () => {
  it('names its baked values and writes into every anchor', () => {
    const own = new Owned();
    const trail = new Trail(fakeRenderer(), own);
    const mirror = { uniforms: { tMirror: { value: null }, mirrorMatrix: { value: null }, mirrorLevels: { value: 6 }, mirrorOn: { value: 1 } } } as unknown as WetGround;
    const m = iceMaterial({ mirror, trail, worn: 0.3 });
    const key = m.customProgramCacheKey();
    expect(key).toContain('worn=0.300');
    expect(key).toContain('mirror=1');
    expect(key).toContain('trail=1');
    expect(iceMaterial({ worn: 0.3 }).customProgramCacheKey()).toContain('mirror=0');
    expect(iceMaterial({ worn: 0.5 }).customProgramCacheKey()).not.toBe(iceMaterial({ worn: 0.3 }).customProgramCacheKey());
    expect(iceMaterial({ clear: 0x112233 }).customProgramCacheKey()).toContain('clear=112233');
    const { before, after } = compile(m);
    for (const a of ANCHORS.slice(0, -1)) expect(grewAt(before.fragmentShader, after.fragmentShader, a), a).toBe(true);
    expect(grewAt(before.fragmentShader, after.fragmentShader, '#include <opaque_fragment>', 'before')).toBe(true);
    expect(after.uniforms.tMirror).toBe(mirror.uniforms.tMirror);
    expect(after.uniforms.uTrail).toBe(trail.uniforms.uTrail);
  });
});

/** Size and soundness of a made shape: finite, indexed in range, with normals. */
function sound(g: BufferGeometry): { min: Vector3; max: Vector3 } {
  const p = g.getAttribute('position');
  expect(p.count).toBeGreaterThan(8);
  expect(g.getAttribute('normal')).toBeDefined();
  for (let i = 0; i < p.array.length; i++) expect(Number.isFinite(p.array[i])).toBe(true);
  const index = g.getIndex();
  if (index) for (let i = 0; i < index.count; i++) expect(index.getX(i)).toBeLessThan(p.count);
  g.computeBoundingBox();
  return { min: g.boundingBox!.min, max: g.boundingBox!.max };
}

describe('caps, banks and icicles', () => {
  it('cap a ledge with a pillow no thicker than asked, overhanging by its lip', () => {
    const { min, max } = sound(capGeometry({ w: 2, d: 0.4, depth: 0.12, overhang: 0.06, seed: 3 }));
    expect(max.y).toBeLessThanOrEqual(0.12 * 1.25);
    expect(max.y).toBeGreaterThan(0.06);
    expect(min.y).toBeGreaterThan(-0.2);
    expect(max.x - min.x).toBeGreaterThanOrEqual(2);
    expect(max.x - min.x).toBeLessThan(2.4);
    expect(max.z).toBeGreaterThan(0.2);
  });

  it('are the same every time for the same seed', () => {
    const a = capGeometry({ w: 1.5, d: 0.3, seed: 7 }).getAttribute('position').array;
    const b = capGeometry({ w: 1.5, d: 0.3, seed: 7 }).getAttribute('position').array;
    const c = capGeometry({ w: 1.5, d: 0.3, seed: 8 }).getAttribute('position').array;
    expect([...a]).toEqual([...b]);
    expect([...a]).not.toEqual([...c]);
    const pts = [{ x: 0, z: 0 }, { x: 6, z: 1 }];
    expect([...bankGeometry(pts, { seed: 2 }).getAttribute('position').array]).toEqual([...bankGeometry(pts, { seed: 2 }).getAttribute('position').array]);
  });

  it('place caps where asked', () => {
    const { min, max } = sound(capsGeometry([{ at: { x: 10, y: 3, z: -4 }, w: 1, d: 0.3 }, { at: { x: -2, y: 6, z: 5 }, w: 1, d: 0.3, yaw: Math.PI / 2 }]));
    expect(min.x).toBeLessThan(-2);
    expect(max.x).toBeGreaterThan(10);
    expect(min.y).toBeGreaterThan(2.7);
    expect(max.y).toBeLessThan(6.4);
  });

  it('heap a bank along its line, sitting on the ground it is given', () => {
    const ground = (x: number): number => x * 0.1;
    const { min, max } = sound(bankGeometry([{ x: 0, z: 0 }, { x: 10, z: 0 }], { width: 1.2, height: 0.7, seed: 1, ground }));
    expect(max.y).toBeLessThan(0.7 * 1.5 + 1);
    expect(max.y).toBeGreaterThan(0.4);
    expect(min.y).toBeGreaterThanOrEqual(-0.2);
    expect(max.z - min.z).toBeLessThan(2.5);
  });

  it('hang icicles under an eave and no longer than the longest', () => {
    const { min, max } = sound(icicleGeometry({ x: 0, y: 5, z: 0 }, { x: 8, y: 5, z: 0 }, { longest: 0.6, seed: 4 }));
    expect(max.y).toBeLessThanOrEqual(5.01);
    expect(min.y).toBeGreaterThanOrEqual(5 - 0.61);
  });
});

describe('falling snow and breath', () => {
  it('make and free their parts, and leave nothing behind', () => {
    const own = new Owned();
    const c = context(own);
    const fall = new SnowFall(c, null, { count: 500 });
    const breath = new Breath(c);
    expect(fall.object.geometry.getAttribute('position').count).toBe(500);
    fall.amount = 0.5;
    expect(fall.amount).toBe(0.5);
    let freed = 0;
    for (const o of [fall.object, breath.object]) {
      o.geometry.addEventListener('dispose', () => freed++);
      (o.material as { addEventListener(t: "dispose", f: () => void): void }).addEventListener('dispose', () => freed++);
    }
    own.dispose();
    expect(freed).toBe(4);
  });

  it('breathe out only near the eye, a puff at a time', () => {
    const c = context();
    const breath = new Breath(c);
    const near = { position: new Vector3(1, 0, 1), headPosition: (o: Vector3) => o.set(1, 1.6, 1), forward: (o: Vector3) => o.set(0, 0, 1) };
    const far = { position: new Vector3(80, 0, 0), headPosition: (o: Vector3) => o.set(80, 1.6, 0), forward: (o: Vector3) => o.set(0, 0, 1) };
    for (let i = 0; i < 300; i++) breath.update(1 / 60, i / 60, new Vector3(0, 1.6, 0), [near, far]);
    expect(breath.alive).toBeGreaterThan(0);
    expect(breath.alive).toBeLessThanOrEqual(64);
    const lonely = new Breath(c);
    for (let i = 0; i < 300; i++) lonely.update(1 / 60, i / 60, new Vector3(0, 1.6, 0), [far]);
    expect(lonely.alive).toBe(0);
  });
});
