import type { Material, WebGLProgramParametersWithUniforms, WebGLRenderer } from 'three';

/**
 * The only way new code changes a material's shader.
 *
 * `kit.surface()` hands the same instance to every caller, and Harbor draws some of those
 * directly, so a change made in place in one town would show in another. `patch` therefore
 * never touches `m`: it returns a clone that shares `m`'s textures, runs `m`'s own shader
 * changes first and `fn` after them, and has a program key of its own.
 *
 * `key` must name every value `fn` bakes into the GLSL (a constant, a branch that is
 * written or left out). three tells programs apart by this key alone: two patches with the
 * same `name` and `key` share one compiled program, so anything that differs between them
 * and is not in the key must be a uniform.
 */
export function patch<M extends Material>(
  m: M, name: string, key: string | number,
  fn: (shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) => void,
): M {
  const before = m.onBeforeCompile;
  // Read now, not later: it describes exactly the changes captured in `before`.
  const previous = m.customProgramCacheKey();
  const made = m.clone() as M;
  // clone() resets these on standard materials; what the earlier changes switched on must stay on.
  if (m.defines) made.defines = { ...m.defines };
  made.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    fn.call(this, shader, renderer);
  };
  made.customProgramCacheKey = () => `${previous}|${name}|${key}`;
  return made;
}
