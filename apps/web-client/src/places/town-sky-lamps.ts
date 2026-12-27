import {
  Color, DataTexture, FloatType, NearestFilter, RGBAFormat, ShaderChunk, type Material, type MeshStandardMaterial, type Object3D,
} from 'three';
import type { Lamp } from './town-build';

/**
 * Every lamp in town lights what is around it without a single real light: the lamps sit in a
 * small data texture, a coarse grid over the town says which four reach each square, and every
 * lit surface adds their light in its own shader. Pools on the ground, light on walls and
 * faces, a glint on wet asphalt, for the price of four lookups.
 */

/** Metres on a side of one square of the grid. */
export const CELL = 4;
/** Lamps any one square can be lit by. */
const PER_CELL = 4;
/** Lights below this reach are far-off points (the other shore): they only glow. */
const SMALL = 2;

export interface LampGrid { x0: number; z0: number; w: number; h: number; cells: Float32Array; used: Lamp[] }

/** Which lamps light each square: the strongest at its middle among those that reach into it, -1 for none. */
export function lampGrid(lamps: Lamp[], area: { x0: number; x1: number; z0: number; z1: number }): LampGrid {
  const used = lamps.filter((l) => l.reach > SMALL && l.power > 0);
  const w = Math.ceil((area.x1 - area.x0) / CELL);
  const h = Math.ceil((area.z1 - area.z0) / CELL);
  const cells = new Float32Array(w * h * PER_CELL).fill(-1);
  // Each lamp only visits the squares inside its reach.
  const best: { i: number; k: number }[][] = Array.from({ length: w * h }, () => []);
  used.forEach((l, i) => {
    const r = l.reach;
    const a0 = Math.max(0, Math.floor((l.at.x - r - area.x0) / CELL));
    const a1 = Math.min(w - 1, Math.floor((l.at.x + r - area.x0) / CELL));
    const b0 = Math.max(0, Math.floor((l.at.z - r - area.z0) / CELL));
    const b1 = Math.min(h - 1, Math.floor((l.at.z + r - area.z0) / CELL));
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
      const cx = area.x0 + (a + 0.5) * CELL;
      const cz = area.z0 + (b + 0.5) * CELL;
      // Nearest point of the square to the lamp.
      const nx = Math.min(Math.max(l.at.x, cx - CELL / 2), cx + CELL / 2) - l.at.x;
      const nz = Math.min(Math.max(l.at.z, cz - CELL / 2), cz + CELL / 2) - l.at.z;
      if (nx * nx + nz * nz > r * r) continue;
      const d2 = (cx - l.at.x) ** 2 + (cz - l.at.z) ** 2 + l.at.y * l.at.y * 0.25;
      best[b * w + a].push({ i, k: l.power / Math.max(d2, 1) });
    }
  });
  best.forEach((list, c) => {
    list.sort((p, q) => q.k - p.k);
    for (let j = 0; j < Math.min(PER_CELL, list.length); j++) cells[c * PER_CELL + j] = list[j].i;
  });
  return { x0: area.x0, z0: area.z0, w, h, cells, used };
}

/** Shared by every lit material in the town. */
export const LAMPS = {
  uLampCells: { value: null as DataTexture | null },
  uLampData: { value: null as DataTexture | null },
  uLampGrid: { value: [0, 0, 1, 1] as [number, number, number, number] },
  uLampCount: { value: 1 },
  /** 0 by day: the whole thing is skipped. */
  uLampOn: { value: 0 },
  /** How wet and glossy the ground is, 0..1. */
  uLampWet: { value: 0 },
};

/** The lamps as loaded, kept for those whose strength changes while playing. */
let loaded: { used: Lamp[]; tint: Float32Array } | null = null;

/** Strength of the lamp standing at `at`, 0 out to 1 full: a fire that flickers, or is not lit yet. */
export function setLamp(at: { x: number; z: number }, level: number): void {
  const tex = LAMPS.uLampData.value;
  if (!loaded || !tex) return;
  const { used, tint } = loaded;
  const i = used.findIndex((l) => Math.abs(l.at.x - at.x) < 0.5 && Math.abs(l.at.z - at.z) < 0.5);
  if (i < 0) return;
  const data = tex.image.data as Float32Array;
  for (let k = 0; k < 3; k++) data[(used.length + i) * 4 + k] = tint[i * 3 + k] * level;
  tex.needsUpdate = true;
}

/** Fill the shared textures from the town's lamps. */
export function loadLamps(lamps: Lamp[], area: { x0: number; x1: number; z0: number; z1: number }): LampGrid {
  const g = lampGrid(lamps, area);
  const cells = new DataTexture(g.cells, g.w, g.h, RGBAFormat, FloatType);
  const n = Math.max(1, g.used.length);
  const data = new Float32Array(n * 2 * 4);
  const tint = new Float32Array(n * 3);
  const c = new Color();
  g.used.forEach((l, i) => {
    data.set([l.at.x, l.at.y, l.at.z, l.reach], i * 4);
    c.set(l.color).multiplyScalar(l.power);
    data.set([c.r, c.g, c.b, 0], (n + i) * 4);
    tint.set([c.r, c.g, c.b], i * 3);
  });
  loaded = { used: g.used, tint };
  const lampData = new DataTexture(data, n, 2, RGBAFormat, FloatType);
  for (const t of [cells, lampData]) { t.magFilter = t.minFilter = NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; }
  LAMPS.uLampCells.value?.dispose();
  LAMPS.uLampData.value?.dispose();
  LAMPS.uLampCells.value = cells;
  LAMPS.uLampData.value = lampData;
  LAMPS.uLampGrid.value = [g.x0, g.z0, g.w * CELL, g.h * CELL];
  LAMPS.uLampCount.value = n;
  return g;
}

/** Free the lamp textures when the place they were loaded for is unloaded. Lit materials then see no lamps until the next `loadLamps`. */
export function unloadLamps(): void {
  LAMPS.uLampCells.value?.dispose();
  LAMPS.uLampData.value?.dispose();
  LAMPS.uLampCells.value = null;
  LAMPS.uLampData.value = null;
  LAMPS.uLampGrid.value = [0, 0, 1, 1];
  LAMPS.uLampCount.value = 1;
  LAMPS.uLampOn.value = 0;
  LAMPS.uLampWet.value = 0;
  loaded = null;
}

// Compiled only into materials marked TOWN_LAMPS, so other places draw exactly as before.
// The untouched chunk is kept aside so reloading this module never adds the block twice.
const held = globalThis as { townLightsEnd?: string };
held.townLightsEnd ??= ShaderChunk.lights_fragment_end;
ShaderChunk.lights_fragment_end = /* glsl */ `
#ifdef TOWN_LAMPS
if ( uLampOn > 0.0 ) {
  // Back from view space to the world: the view matrix is a rotation and a shift.
  vec3 wp = ( geometryPosition - viewMatrix[ 3 ].xyz ) * mat3( viewMatrix );
  vec3 wn = geometryNormal * mat3( viewMatrix );
  vec3 wv = geometryViewDir * mat3( viewMatrix );
  vec2 cuv = ( wp.xz - uLampGrid.xy ) / uLampGrid.zw;
  if ( cuv.x > 0.0 && cuv.y > 0.0 && cuv.x < 1.0 && cuv.y < 1.0 ) {
    vec4 ids = texture2D( uLampCells, cuv );
    vec3 diffuse = vec3( 0.0 );
    vec3 gloss = vec3( 0.0 );
    float r = clamp( material.roughness - uLampWet * 0.45 * step( 0.6, wn.y ), 0.06, 1.0 );
    float shine = exp2( 10.0 * ( 1.0 - r ) + 1.0 );
    for ( int k = 0; k < 4; k++ ) {
      float id = ids[ k ];
      if ( id < 0.0 ) break;
      float u = ( id + 0.5 ) / uLampCount;
      vec4 a = texture2D( uLampData, vec2( u, 0.25 ) );
      vec3 col = texture2D( uLampData, vec2( u, 0.75 ) ).rgb;
      vec3 l = a.xyz - wp;
      float d2 = dot( l, l );
      l *= inversesqrt( d2 );
      float fade = clamp( 1.0 - d2 * d2 / ( a.w * a.w * a.w * a.w ), 0.0, 1.0 );
      vec3 e = col * fade * fade / max( d2, 0.6 );
      // A little wrap, so walls and bodies turned half away still catch some of it.
      diffuse += e * clamp( dot( wn, l ) * 0.85 + 0.15, 0.0, 1.0 );
      gloss += e * pow( max( dot( reflect( -wv, wn ), l ), 0.0 ), shine ) * ( shine + 2.0 ) * 0.125 * max( dot( wn, l ), 0.0 );
    }
    reflectedLight.directDiffuse += diffuse * BRDF_Lambert( material.diffuseColor ) * uLampOn;
    reflectedLight.directSpecular += gloss * ( 1.0 - r ) * ( 1.0 - r ) * 0.25 * uLampOn;
  }
}
#endif
` + held.townLightsEnd;

const DECLARE = /* glsl */ `
uniform sampler2D uLampCells, uLampData;
uniform vec4 uLampGrid;
uniform float uLampCount, uLampOn, uLampWet;
`;

const marked = new WeakSet<Material>();
const defaultKey = (m: Material): boolean => !Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey');
/** The shader hook `lampLit` puts on a material, knowing itself and the key it was given. */
type LampHook = Material['onBeforeCompile'] & { lampKey?: string };

/** Let one material be lit by the lamps. Its own shader changes, if any, are kept. */
export function lampLit(m: Material): void {
  // A clone made by open/patch carries the lamp code and this define with it; wrapping it again would declare everything twice.
  if (marked.has(m) || m.defines?.TOWN_LAMPS !== undefined || !(m as MeshStandardMaterial).isMeshStandardMaterial) return;
  marked.add(m);
  const before = m.onBeforeCompile as LampHook;
  if (before.lampKey !== undefined) {
    // A clone that was handed a lit material's hook but not its defines (three resets them on
    // `clone()`), as a tinted body is when its town is built a second time in the same page:
    // the lamp code is in the hook already, so only the mark and the key are missing.
    const key = before.lampKey;
    if (defaultKey(m)) m.customProgramCacheKey = () => key;
    m.defines = { ...m.defines, TOWN_LAMPS: '' };
    m.needsUpdate = true;
    return;
  }
  // The program cache tells materials apart by this; wrapping would make them all look alike.
  // A material with a key of its own keeps it, marked: otherwise a lamp-lit and a plain
  // material that share an explicit key would share one program.
  const own = defaultKey(m) ? null : m.customProgramCacheKey;
  const key = before.toString();
  if (own) m.customProgramCacheKey = function (this: Material) { return `${own.call(this)}|lamp`; };
  else m.customProgramCacheKey = () => key;
  const hook: LampHook = function (this: Material, s, r) {
    before.call(this, s, r);
    Object.assign(s.uniforms, LAMPS);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${DECLARE}`);
  };
  hook.lampKey = own ? `${own.call(m)}|lamp` : key;
  m.onBeforeCompile = hook;
  m.defines = { ...m.defines, TOWN_LAMPS: '' };
  m.needsUpdate = true;
}

/** Mark every lit material below `root`. */
export function lampLitAll(root: Object3D): void {
  root.traverse((o) => {
    const m = (o as { material?: Material | Material[] }).material;
    for (const one of Array.isArray(m) ? m : m ? [m] : []) lampLit(one);
  });
}
