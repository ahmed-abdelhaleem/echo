import { MeshBasicMaterial, MeshStandardMaterial, Texture, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { patch } from '../src/open/patch';
import { lampLit } from '../src/places/town-sky-lamps';

const shader = (): WebGLProgramParametersWithUniforms => ({ uniforms: {}, vertexShader: 'V', fragmentShader: '#include <common>\nF' } as unknown as WebGLProgramParametersWithUniforms);
const compile = (m: MeshStandardMaterial | MeshBasicMaterial): WebGLProgramParametersWithUniforms => { const s = shader(); m.onBeforeCompile(s, null as unknown as WebGLRenderer); return s; };

describe('patch: the one way new code changes a material', () => {
  it('returns a clone and leaves the shared material exactly as it was', () => {
    const map = new Texture();
    const shared = new MeshStandardMaterial({ name: 'shared', map, roughness: 0.4 });
    const before = { hook: shared.onBeforeCompile, key: shared.customProgramCacheKey(), version: shared.version };
    const made = patch(shared, 'snow', 'a', (s) => { s.fragmentShader += '\n// snow'; });
    expect(made).not.toBe(shared);
    expect(made.isMeshStandardMaterial).toBe(true);
    expect(made.roughness).toBe(0.4);
    // The picture is shared, not copied: one upload for both.
    expect(made.map).toBe(map);
    expect(shared.onBeforeCompile).toBe(before.hook);
    expect(shared.customProgramCacheKey()).toBe(before.key);
    expect(shared.version).toBe(before.version);
    expect(compile(shared).fragmentShader).toBe('#include <common>\nF');
    expect(compile(made).fragmentShader).toBe('#include <common>\nF\n// snow');
  });

  it("runs the material's own shader change first and the new one after it", () => {
    const m = new MeshStandardMaterial();
    m.onBeforeCompile = (s) => { s.fragmentShader += '|first'; };
    m.customProgramCacheKey = () => 'grey';
    const once = patch(m, 'wet', 1, (s) => { s.fragmentShader += '|second'; });
    const twice = patch(once, 'trail', 'x', (s) => { s.fragmentShader += '|third'; });
    expect(compile(twice).fragmentShader).toBe('#include <common>\nF|first|second|third');
    expect(once.customProgramCacheKey()).toBe('grey|wet|1');
    expect(twice.customProgramCacheKey()).toBe('grey|wet|1|trail|x');
  });

  it('gives a different program key for every different baked value, and the same for the same', () => {
    const m = new MeshStandardMaterial();
    const fn = (depth: number) => (s: WebGLProgramParametersWithUniforms) => { s.fragmentShader += `\nconst float DEPTH = ${depth.toFixed(2)};`; };
    const a = patch(m, 'snow', 0.25, fn(0.25));
    const b = patch(m, 'snow', 0.5, fn(0.5));
    const c = patch(m, 'snow', 0.25, fn(0.25));
    const other = patch(m, 'sand', 0.25, fn(0.25));
    expect(a.customProgramCacheKey()).not.toBe(b.customProgramCacheKey());
    expect(a.customProgramCacheKey()).toBe(c.customProgramCacheKey());
    expect(a.customProgramCacheKey()).not.toBe(other.customProgramCacheKey());
    // Never the plain material's key: a patched and an unpatched material must not share a program.
    expect(a.customProgramCacheKey()).not.toBe(m.customProgramCacheKey());
  });

  it('calls the changes with the material as `this`, as three does', () => {
    const m = new MeshBasicMaterial();
    let self: unknown = null;
    const made = patch(m, 'n', 0, function (this: unknown) { self = this; });
    made.onBeforeCompile.call(made, shader(), null as unknown as WebGLRenderer);
    expect(self).toBe(made);
  });

  it('carries lamp light over from a lamp-lit material, once and only once', () => {
    const shared = new MeshStandardMaterial();
    lampLit(shared);
    expect(shared.defines!.TOWN_LAMPS).toBe('');
    const made = patch(shared, 'snow', 1, () => {});
    // clone() would drop the define and with it the lamps; the shader change still declares their uniforms.
    expect(made.defines!.TOWN_LAMPS).toBe('');
    expect(made.defines).not.toBe(shared.defines);
    // Marking the clone again (the sky marks every material in the scene) must not declare everything twice.
    lampLit(made);
    const s = compile(made);
    expect(s.fragmentShader.match(/uniform sampler2D uLampCells/g)).toHaveLength(1);
    expect(s.uniforms.uLampOn).toBeDefined();
  });

  it('lets a patched material be lamp-lit afterwards', () => {
    const made = patch(new MeshStandardMaterial(), 'sand', 2, (s) => { s.fragmentShader += '|sand'; });
    lampLit(made);
    const s = compile(made);
    expect(s.fragmentShader).toContain('|sand');
    expect(s.fragmentShader.match(/uniform sampler2D uLampCells/g)).toHaveLength(1);
    expect(made.defines!.TOWN_LAMPS).toBe('');
  });
});
