import { BufferGeometry, Color, Float32BufferAttribute, Mesh, ShaderChunk, SphereGeometry, Vector3, type Material } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { OpenBuild } from '../../open/build';
import { duneGeometry, type Sand } from '../../open/sand';
import type { Rect } from '../../open/types';
import type { Water } from '../../open/water';
import { patch } from '../../open/patch';
import { meltedBlock, metreBox, type Mason } from './mason';
import type { Palette } from './materials';
import {
  AREA, BLOCKS, CHANNEL, DITCH, DUNES, LAKE, PITCH, ROAD_RECTS, SHALI, SPRING, basinBerm, ground, lakeInset, onFatnas, shaliMass, shoreX,
} from './plan';

/**
 * The ground of Siwa: the town's packed sand and the gardens' dark earth as one coloured sheet,
 * the lake's crusted shore and bed (drawn through the lake), the sand sea, roads with painted
 * kerbs, the square's paving and the channel cut through the gardens.
 */

const smooth = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A grid over `area`, a vertex every `step`, heights and colours from functions; triangles whose middle `skip`s are left out. uv in metres. */
export function gridGeometry(height: (x: number, z: number) => number, colour: (x: number, z: number, out: Color) => void, area: Rect, step: number, skip?: (x: number, z: number) => boolean): BufferGeometry {
  const nx = Math.round((area.x1 - area.x0) / step);
  const nz = Math.round((area.z1 - area.z0) / step);
  const cols = nx + 1;
  const pos = new Float32Array(cols * (nz + 1) * 3);
  const nor = new Float32Array(pos.length);
  const col = new Float32Array(pos.length);
  const uv = new Float32Array(cols * (nz + 1) * 2);
  const c = new Color();
  const e = Math.min(0.3, step / 2);
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const k = j * cols + i;
    const x = area.x0 + i * step;
    const z = area.z0 + j * step;
    const y = height(x, z);
    pos.set([x, y, z], k * 3);
    const gx = (height(x + e, z) - height(x - e, z)) / (2 * e);
    const gz = (height(x, z + e) - height(x, z - e)) / (2 * e);
    const l = Math.hypot(gx, 1, gz);
    nor.set([-gx / l, 1 / l, -gz / l], k * 3);
    colour(x, z, c);
    col.set([c.r, c.g, c.b], k * 3);
    uv.set([x, z], k * 2);
  }
  const index: number[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * cols + i;
    const b = a + 1;
    const d = a + cols;
    const f = d + 1;
    if (skip) {
      const cx = area.x0 + (i + 0.5) * step;
      const cz = area.z0 + (j + 0.5) * step;
      if (skip(cx, cz)) continue;
    }
    index.push(a, d, b, b, d, f);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------- colours of the ground

const DUST = new Color(0xe6cda3);
const DUST_PALE = new Color(0xf0dcb6);
const EARTH = new Color(0x806648);
const EARTH_WET = new Color(0x5c4936);
const GREEN = new Color(0x7a7d45);
const SALT = new Color(0xeeece4);
const LAKE_MUD = new Color(0x5f6e74);
const SAND = new Color(0xe6c28c);
const ROCK = new Color(0xa89577);

/** How much brighter the ground sheet is painted where it meets the dune sheet (z 121.5). */
const SEAM_LIFT = 1.05;

const hash = (x: number, z: number): number => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
const lump = (x: number, z: number, f: number): number => (Math.sin(x * f + Math.sin(z * f * 0.7) * 2) + Math.sin(z * f * 1.3 + Math.sin(x * f * 0.6) * 2)) * 0.25 + 0.5;

/** Smooth value noise 0..1 on the ground's own grid (no repeat a walker would notice). */
function vnoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz);
  const b2 = hash(ix + 1, iz);
  const c = hash(ix, iz + 1);
  const d = hash(ix + 1, iz + 1);
  return a + (b2 - a) * fx + (c - a) * fz + (a - b2 - c + d) * fx * fz;
}
/** Two octaves of it. */
const fbm = (x: number, z: number): number => vnoise(x, z) * 0.65 + vnoise(x * 2.3 + 17, z * 2.3 - 9) * 0.35;
const GRAVEL = new Color(0xb8aa92);
const BEATEN = new Color(0xf2e2c2);

const inRect = (r: Rect, x: number, z: number, m = 0): boolean => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;

/** The colour of bare ground at a point. */
export function groundColour(x: number, z: number, out: Color): Color {
  out.copy(DUST);
  // Several kinds of bare ground, in patches with no pattern: pale dust, beaten earth, grey gravel.
  const patchy = fbm(x * 0.06, z * 0.06);
  out.lerp(DUST_PALE, smooth(0.25, 0.8, patchy) * 0.65);
  const gravel = fbm(x * 0.11 + 31, z * 0.11 - 7);
  if (gravel > 0.6) out.lerp(GRAVEL, smooth(0.6, 0.78, gravel) * 0.45);
  const beaten = fbm(x * 0.045 - 13, z * 0.045 + 5);
  if (beaten > 0.62) out.lerp(BEATEN, smooth(0.62, 0.8, beaten) * 0.4);
  // Garden earth: dark and damp under the palms, with green where clover grows in the basins.
  const gardens = [BLOCKS.garden, BLOCKS.idrisGarden, BLOCKS.groveWest, BLOCKS.groveEast, BLOCKS.groveSouthWest];
  let g = 0;
  for (const r of gardens) {
    const dx = Math.min(x - r.x0, r.x1 - x);
    const dz = Math.min(z - r.z0, r.z1 - z);
    g = Math.max(g, smooth(-2, 6, Math.min(dx, dz)));
  }
  if (g > 0) {
    out.lerp(EARTH, g * (0.7 + 0.3 * fbm(x * 0.25, z * 0.25)));
    if (lump(x + 40, z, 0.17) > 0.62) out.lerp(GREEN, g * 0.55 * smooth(0.62, 0.8, lump(x + 40, z, 0.17)));
    if (basinBerm(x, z) > 0.02) out.lerp(EARTH_WET, 0.3);
  }
  // Salt at the garden's east edge: palms dying in white crust.
  const se = Math.hypot((x - 156) * 0.7, z - 50);
  if (se < 22) out.lerp(SALT, smooth(22, 8, se) * (0.6 + 0.4 * lump(x, z, 0.4)));
  // The lake's rim: wet grey mud into blinding crust, the crust in plates.
  if (x < -90) {
    const d = lakeInset(x, z);
    if (!onFatnas(x, z)) {
      const rim = smooth(-14, -3, d) * (1 - smooth(1, 4, d));
      out.lerp(SALT, rim * (0.75 + 0.25 * hash(Math.floor(x * 0.7), Math.floor(z * 0.7))));
      if (d > 1) out.lerp(LAKE_MUD, smooth(1, 6, d));
    } else {
      out.lerp(EARTH, 0.5);
    }
  }
  // The salt works: all white.
  const sw = BLOCKS.saltWorks;
  if (inRect(sw, x, z, 6)) out.lerp(SALT, smooth(-6, 2, Math.min(x - sw.x0, sw.x1 - x, z - sw.z0, sw.z1 - z)) * 0.95);
  // Toward the sand sea the earth turns to sand, in drifts and tongues rather than a line.
  if (z > 96) out.lerp(SAND, smooth(0.0, 1.0, (z - 104) / 17 + (fbm(x * 0.12, z * 0.12) - 0.5) * 0.9));
  // The sand sea's own sheet is paler than this one's texture lets sand be: lift it toward the seam so no line shows.
  if (z > 102) out.multiplyScalar(1 + SEAM_LIFT * smooth(102, 121.5, z));
  // The boys' pitch: beaten pale by feet.
  if (inRect(PITCH.area, x, z, 1)) out.lerp(DUST_PALE, 0.7 * smooth(-1, 2, Math.min(x - PITCH.area.x0, PITCH.area.x1 - x, z - PITCH.area.z0, PITCH.area.z1 - z)));
  // Shali's rock under its walls.
  if (shaliMass(x, z) > 0.3) out.lerp(ROCK, 0.7);
  // Wheel ruts and footpaths, the same every time.
  out.multiplyScalar(0.94 + hash(Math.floor(x * 0.5), Math.floor(z * 0.5)) * 0.08);
  return out;
}

// ---------------------------------------------------------------- building it

/** Where the shared sheet leaves a hole for something built on its own. */
function hole(x: number, z: number): boolean {
  const sw = BLOCKS.saltWorks;
  if (inRect(sw, x, z, -1)) return true;
  if (Math.hypot(x - SPRING.x, z - SPRING.z) < SPRING.r + SPRING.rimWidth + 1.2) return true;
  if (nearChannel(x, z, CHANNEL.width / 2 + 2.3)) return true;
  if (Math.abs(z - DITCH.z) < DITCH.width / 2 + 2.3 && x > DITCH.x0 - 1 && x < DITCH.x1 + 1) return true;
  return false;
}

/** Within `r` of the main channel's line. */
export function nearChannel(x: number, z: number, r: number): boolean {
  const pts = CHANNEL.points;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(x - a.x - dx * t, z - a.z - dz * t) < r) return true;
  }
  return false;
}

/**
 * The bare ground up close (design 2.1): pale dust with no one bump repeated, a gentle relief that
 * comes and goes, chopped straw from the donkey carts, small stones and grit, all from the world
 * position, fading where a fleck would be smaller than a pixel.
 */
const EARTH_GLSL = `
varying vec3 vEw;
float eHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float eNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(eHash(i), eHash(i + vec2(1, 0)), f.x), mix(eHash(i + vec2(0, 1)), eHash(i + vec2(1, 1)), f.x), f.y); }
vec2 eTurn(vec2 uv) { return mat2(0.62, -0.78, 0.78, 0.62) * uv * 0.41 + vec2(0.37, 0.71); }
float eMixAt(vec2 q) { return smoothstep(0.3, 0.7, eNoise(q * 0.09 + 3.1)); }
// Mostly a soft relief; deeper only in patches where carts have churned it.
float eBumpAt(vec2 q) { return 0.16 + 0.2 * smoothstep(0.55, 0.85, eNoise(q * 0.05 - 7.3)); }
void eDetail(vec2 q, out vec3 t, out float rough) {
  float fade = 1.0 - smoothstep(0.012, 0.05, length(fwidth(q)));
  // Broad patches, a little lighter and darker, warmer and cooler.
  float broad = eNoise(q * 0.035) * 0.6 + eNoise(q * 0.13 + 9.0) * 0.4;
  t = vec3(1.0 + (broad - 0.5) * 0.12, 1.0 + (broad - 0.5) * 0.1, 1.0 + (broad - 0.5) * 0.06);
  // Straw: short pale flecks lying every which way, thicker where the carts go.
  float dense = 0.955 - 0.03 * smoothstep(0.5, 0.8, eNoise(q * 0.07 + 1.7));
  vec2 c = floor(q * 9.0);
  float a = eHash(c + 4.2) * 6.2832;
  vec2 f = fract(q * 9.0) - 0.5;
  vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * f;
  float straw = step(dense, eHash(c)) * (1.0 - smoothstep(0.03, 0.06, abs(r.y))) * (1.0 - smoothstep(0.32, 0.42, abs(r.x))) * fade;
  t = mix(t, vec3(1.22, 1.1, 0.78), straw * 0.7);
  // Small stones and grit: grey and rust pebbles a few centimetres across, darker underneath.
  vec2 g = floor(q * 6.0);
  vec2 o = fract(q * 6.0) - 0.5 - (vec2(eHash(g + 1.3), eHash(g + 8.1)) - 0.5) * 0.5;
  float sz = 0.12 + 0.14 * eHash(g + 2.9);
  float stone = step(0.9, eHash(g + 5.5)) * (1.0 - smoothstep(sz * 0.6, sz, length(o))) * fade;
  vec3 st = mix(vec3(0.72, 0.7, 0.68), vec3(0.95, 0.74, 0.58), eHash(g + 6.6));
  t = mix(t, st * (0.92 + 0.3 * smoothstep(0.0, -sz, o.y)), stone * 0.85);
  rough = stone;
}`;

export interface Land {
  /** Ground the lake is seen through: built after the lake exists. */
  lakeGround(lake: Water): Mesh;
}

/** Height of the drawn sheet: the ground, but never the cut of a pool, spring or channel (those are built). */
const sheetHeight = (x: number, z: number): number => (z > 121.5 ? DUNES.height(x, z) - 0.06 : ground(x, z));

export async function land(b: OpenBuild, p: Palette, m: Mason, sand: Sand): Promise<Land> {
  const { scene } = b;
  const base = await b.kit.surface('sand_03', { size: 2.4, color: 0xffffff, grey: true, roughness: 0.97, env: 0.15 });
  const earth = patch(base, 'siwa-earth', 'vc-e3', (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEw;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvEw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${EARTH_GLSL}`)
      // The photograph's grain twice, at two sizes and turned, mixed by a slow noise: no row of the same bump.
      .replace('vec4 sampledDiffuseColor = texture2D( map, vMapUv );', 'vec4 sampledDiffuseColor = mix( texture2D( map, vMapUv ), texture2D( map, eTurn( vMapUv ) ), eMixAt( vEw.xz ) );')
      .replace('#include <normal_fragment_maps>', ShaderChunk.normal_fragment_maps
        .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', 'vec3 mapN = mix( texture2D( normalMap, vNormalMapUv ).xyz, texture2D( normalMap, eTurn( vNormalMapUv ) ).xyz, eMixAt( vEw.xz ) ) * 2.0 - 1.0;')
        .replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * eBumpAt( vEw.xz );'))
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 t; float rough;
  eDetail( vEw.xz, t, rough );
  diffuseColor.rgb *= t;
}`);
  });
  earth.vertexColors = true;
  earth.name = 'siwa-earth';
  b.own.add(earth);

  // The town, the gardens and Shali's foot: one sheet east of the lake's rim.
  const east = new Mesh(gridGeometry(sheetHeight, groundColour, { x0: -96, x1: AREA.x1, z0: AREA.z0, z1: 122 }, 1.5, hole), earth);
  east.receiveShadow = true;
  east.name = 'siwa ground';
  scene.add(east);

  // The sand sea: its crests cut sharp, the sand material reading the trail.
  const duneBase = sand.material({ kind: 'dune', prints: 0.09 });
  const duneMat = duneRelief(duneBase);
  b.own.add(duneBase);
  b.own.add(duneMat);
  // In three sheets round the salt works, whose flats and cut pools are built on their own: one
  // sheet over all of it lay flat across the third pool and hid its brine under sand.
  const sw = BLOCKS.saltWorks;
  const sheets: Rect[] = [
    { x0: AREA.x0, x1: sw.x0, z0: 121.5, z1: AREA.z1 },
    { x0: sw.x1, x1: AREA.x1, z0: 121.5, z1: AREA.z1 },
    { x0: sw.x0, x1: sw.x1, z0: sw.z1 + 0.5, z1: AREA.z1 },
  ];
  for (const r of sheets) {
    const field = new Mesh(duneGeometry(DUNES, r, 1), duneMat);
    field.receiveShadow = true;
    field.name = 'siwa dunes';
    scene.add(field);
  }
  // The dunes go on past the edge of what can be walked, to the horizon.
  const beyond = new Mesh(gridGeometry((x, z) => DUNES.height(x, z) * 0.9 + Math.max(0, z - 200) * 0.05 + Math.sin(x * 0.03) * 2 * smooth(200, 260, z),
    (_x, _z, c) => c.copy(SAND), { x0: -420, x1: 420, z0: 196, z1: 520 }, 6), duneMat);
  beyond.name = 'siwa far dunes';
  scene.add(beyond);
  const farSides = [
    { x0: -420, x1: -196, z0: 121.5, z1: 200 },
    { x0: 196, x1: 420, z0: -60, z1: 200 },
  ];
  for (const r of farSides) {
    const mesh = new Mesh(gridGeometry((x, z) => Math.max(DUNES.height(x, z), 6 * smooth(196, 300, Math.abs(x)) * (0.6 + 0.4 * Math.sin(z * 0.02 + x * 0.01))), (_x, _z, c) => c.copy(SAND), r, 5), duneMat);
    mesh.name = 'siwa far sand';
    scene.add(mesh);
  }
  // North and east beyond the town: the desert plain and low limestone hills (Gebel el-Mawta to the north, the temple rock to the north-east).
  const plain = new Mesh(gridGeometry(farGround, farColour, { x0: -420, x1: 420, z0: -420, z1: -166 }, 8), earth);
  plain.name = 'siwa far north';
  scene.add(plain);
  const eastPlain = new Mesh(gridGeometry(farGround, farColour, { x0: 198, x1: 420, z0: -168, z1: -56 }, 8), earth);
  eastPlain.name = 'siwa far east';
  scene.add(eastPlain);

  seamDrifts(b, m, p, duneMat);
  roads(m, p);
  square(m, p);
  channels(m, p);
  springRim(m, p);

  return {
    lakeGround: (lake: Water) => {
      const mat = lake.under(earth);
      const west = new Mesh(gridGeometry(ground, groundColour, { x0: AREA.x0 - 220, x1: -96, z0: AREA.z0 - 250, z1: 124 }, 2, (x, z) => inRect(BLOCKS.saltWorks, x, z, -1)), mat);
      west.receiveShadow = true;
      west.name = 'siwa lake ground';
      scene.add(west);
      return west;
    },
  };
}

/**
 * The sand sea seen from the camp read as cardboard: one even tone from foot to crest. Over the shared sand
 * the dunes get what the eye reads their size by: troughs a shade darker and cooler than the crests, broad
 * patches of coarser and finer sand tens of metres across, and long low megaripples across the wind,
 * a couple of metres apart, faint near and plainer far off (the small ripples are gone there).
 */
function duneRelief(m: Material): Material {
  return patch(m, 'siwa-dune-relief', 'relief-2', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('diffuseColor.rgb = saAlb;', `{
      float rlH = smoothstep( -0.5, 16.0, saWp.y );
      float rlPatch = ogNoise( saWp.xz * 0.031 + 3.7 ) * 0.65 + ogNoise( saWp.xz * 0.083 - 1.3 ) * 0.35;
      vec2 rlAcross = vec2( -uSandWind.y, uSandWind.x );
      float rlBand = sin( dot( saWp.xz, uSandWind ) * 2.6 + ogNoise( saWp.xz * 0.07 ) * 9.0 + dot( saWp.xz, rlAcross ) * 0.15 );
      float rlFar = smoothstep( 6.0, 40.0, saDist ) * ( 1.0 - saSteep );
      saAlb *= mix( vec3( 0.84, 0.86, 0.9 ), vec3( 1.03, 1.02, 1.0 ), rlH ) * ( 0.9 + 0.16 * rlPatch ) * ( 1.0 + rlBand * ( 0.018 + 0.035 * rlFar ) );
      // Prints and ruts: their floors in their own shadow, which the low moon and the fire do not draw by themselves.
      saAlb *= 1.0 - saM * 0.5;
    }
          diffuseColor.rgb = saAlb;`);
  });
}

/** The desert beyond the town's edge: flat, with low pale hills. */
function farGround(x: number, z: number): number {
  let h = 0;
  // Gebel el-Mawta, a low honeycombed hill to the north.
  h = Math.max(h, 18 * (1 - smooth(0, 70, Math.hypot(x - 40, (z + 300) * 1.4))));
  // The temple rock of Aghurmi, north-east.
  h = Math.max(h, 24 * (1 - smooth(10, 60, Math.hypot(x - 300, z + 280))));
  // Long low ridges far off.
  h += Math.max(0, Math.sin(x * 0.011 + 1) * Math.sin(z * 0.013) * 9) * smooth(-200, -380, z);
  return h * smooth(-166, -200, z) + 0;
}
function farColour(x: number, z: number, c: Color): void {
  c.copy(DUST).lerp(new Color(0xd9cdb2), smooth(2, 14, farGround(x, z)));
}

// ---------------------------------------------------------------- roads, kerbs, the square

const ASPHALT = 0xa39684;
const KERB_DARK = 0x262626;
const KERB_LIGHT = 0xd8d3c4;
const KERB_YELLOW = 0xd9b13a;
const PAVING = 0xe3c595;

function roads(m: Mason, p: Palette): void {
  for (const [i, r] of ROAD_RECTS.entries()) {
    if (i > 3) continue;
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    // Tarmac, a hair above the sand, dusty at the edges.
    m.box(p.tarmac, i === 0 ? ASPHALT : 0xb3a48c, (r.x0 + r.x1) / 2, -0.01, (r.z0 + r.z1) / 2, w, 0.06, d, 0, { cast: false });
  }
  // Market Road's kerbs: painted black and white stones, and a paved walk 1.6 m wide on both sides.
  const souq = ROAD_RECTS[0];
  for (const side of [-1, 1]) {
    const z = side * 3.0;
    for (let x = souq.x0 + 3.2; x < souq.x1 - 0.5; x += 1) {
      if (side < 0 && x > 64.8 && x < 71.8) continue; // the yard's drop for the Toyota
      if (side < 0 && x > 97.2 && x < 102.8) continue;
      const k = Math.floor(x) % 2 === 0;
      m.box(p.stone, side < 0 && x > -24 && x < 30 ? (k ? KERB_YELLOW : KERB_DARK) : (k ? KERB_LIGHT : KERB_DARK), x + 0.5, 0.065, z + side * 0.1, 0.98, 0.13, 0.2, 0, { cast: false });
    }
    // The walk: paving slabs in long strips.
    for (let x = souq.x0 + 3.2; x < souq.x1 - 0.5; x += 6) {
      const len = Math.min(6, souq.x1 - 0.5 - x);
      m.box(p.stone, PAVING, x + len / 2, 0.0, side * 3.9, len - 0.03, 0.24, 1.6, 0, { cast: false });
    }
  }
}

function square(m: Mason, p: Palette): void {
  // The square is compacted sand, not a tiled floor: worn flagstones lie only where feet and
  // carts have always gone (a ring round the palm bed, the walk under the north row, the way in
  // from the road), tracks of cart wheels and feet run across it, darker where it is trodden.
  const sq = BLOCKS.square;
  const r = mulberry(4242);
  const flag = (x: number, z: number, size: number, tone: number): void => {
    const w = size * (0.7 + r() * 0.6);
    const d = size * (0.6 + r() * 0.5);
    const c = new Color(tone).multiplyScalar(0.86 + r() * 0.2);
    m.put(p.stone, meltedBlock(w, 0.07, d, 0.7, x * 1.3 + z, 0.3), c, x, -0.045, z, r() * Math.PI, { cast: false });
  };
  // Ring of flags round the palm bed.
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI * 2;
    const rr = 3.5 + Math.sqrt(r()) * 2.6;
    if (r() < 0.25) continue;
    flag(1.8 + Math.cos(a) * rr, -27.8 + Math.sin(a) * rr, 0.55, 0xc9b493);
  }
  // Along the north row's fronts, and the west row's.
  for (let x = sq.x0 + 0.6; x < sq.x1 - 0.6; x += 0.62) for (let k = 0; k < 3; k++) if (r() < 0.7 - k * 0.2) flag(x + (r() - 0.5) * 0.2, sq.z0 + 1.0 + k * 0.62 + (r() - 0.5) * 0.15, 0.55, 0xc4ae8c);
  for (let z = sq.z0 + 2; z < sq.z1 - 0.6; z += 0.62) for (let k = 0; k < 3; k++) if (r() < 0.65 - k * 0.2) flag(sq.x0 + 1.0 + k * 0.62, z + (r() - 0.5) * 0.2, 0.55, 0xc4ae8c);
  // The way in from Market Road, a broken strip.
  for (let z = sq.z1 + 1.5; z > sq.z1 - 12; z -= 0.6) for (let x = -3; x < 5; x += 0.62) if (r() < 0.45) flag(x + (r() - 0.5) * 0.2, z, 0.5, 0xc0a988);
  // Tracks: pairs of wheel ruts and a beaten foot path, as long thin darker strips.
  const track = (pts: [number, number][], width: number, tone: number, pair: number): void => {
    for (let i = 1; i < pts.length; i++) {
      const [ax, az] = pts[i - 1];
      const [bx, bz] = pts[i];
      const len = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(bx - ax, bz - az);
      for (const s of pair ? [-pair / 2, pair / 2] : [0]) {
        const ox = Math.cos(yaw) * s;
        const oz = -Math.sin(yaw) * s;
        for (let t = 0; t < len; t += 1.2) {
          const seg = Math.min(1.25, len - t);
          const x = ax + ((bx - ax) * (t + seg / 2)) / len + ox;
          const z = az + ((bz - az) * (t + seg / 2)) / len + oz;
          m.box(p.earth, new Color(tone).multiplyScalar(0.94 + r() * 0.1), x, 0.004, z, width * (0.8 + r() * 0.4), 0.01, seg, yaw + (r() - 0.5) * 0.05, { cast: false });
        }
      }
    }
  };
  track([[-16, -7], [-15, -18], [-14, -27], [-14.5, -32]], 0.26, 0xe0c49c, 1.2);
  track([[12, -7], [13, -20], [16, -33], [16.2, -37]], 0.26, 0xe0c49c, 1.2);
  track([[2, -8], [0, -16], [-2, -23], [-6, -31], [-8, -40]], 0.9, 0xf4dcb4, 0);
  track([[24, -10], [18, -18], [8, -24], [4, -31], [8, -40]], 0.8, 0xf4dcb4, 0);
  // Between the square and the kerb: trodden sand with a few flags.
  void sq;
}

/** Seeded random 0..1 for the ground's own scatter. */
function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The main channel and the garden ditch: a trench with mud banks and a strip of ground either side. */
function channels(m: Mason, p: Palette): void {
  const pts = CHANNEL.points;
  const c = new Color();
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    trench(m, p, new Vector3(a.x, 0, a.z), new Vector3(b.x, 0, b.z), CHANNEL.width, c);
  }
  trench(m, p, new Vector3(DITCH.x0, 0, DITCH.z), new Vector3(DITCH.x1, 0, DITCH.z), DITCH.width, c);
  // Where the channel turns or ends, the sheet's cut is wider than the banks laid along it: earth fills the corner.
  const fills: [number, number, number, number][] = [
    [99.7, 102.4, 100.2, 102.9], [102.8, 105.5, 26.1, 28.8], [63.1, 65.8, 26.1, 31.9], [148.2, 149.2, 31.3, 36.7], [102.9, 103.8, 31.3, 36.7],
  ];
  for (const [x0, x1, z0, z1] of fills) {
    groundColour((x0 + x1) / 2, (z0 + z1) / 2, c);
    m.box(p.earth, c.clone().multiplyScalar(0.8), (x0 + x1) / 2, -0.054, (z0 + z1) / 2, x1 - x0, 0.1, z1 - z0, 0, { cast: false });
  }
}

function trench(m: Mason, p: Palette, a: Vector3, b: Vector3, width: number, c: Color): void {
  const len = a.distanceTo(b) + 0.6;
  const yaw = Math.atan2(b.x - a.x, b.z - a.z);
  const mx = (a.x + b.x) / 2;
  const mz = (a.z + b.z) / 2;
  const sx = Math.cos(yaw);
  const sz = -Math.sin(yaw);
  groundColour(mx, mz, c);
  const bank = 2.3 + 0.9;
  // The strip of ground either side, level with the sheet; the trench between, 0.4 deep, lined with mud.
  for (const s of [-1, 1]) {
    const off = s * (width / 2 + bank / 2);
    m.box(p.earth, c.clone().multiplyScalar(0.78), mx + sx * off, -0.04, mz + sz * off, bank, 0.1, len, yaw, { cast: false });
    // The trench's wall.
    m.box(p.earth, EARTH_WET, mx + sx * s * (width / 2 + 0.05), -0.2, mz + sz * s * (width / 2 + 0.05), 0.1, 0.4, len, yaw, { cast: false });
  }
  m.box(p.earth, EARTH_WET, mx, -0.42, mz, width + 0.2, 0.06, len, yaw, { cast: false });
}

/** The spring's stone rim and the paving round it; its walls go down into the water. */
function springRim(m: Mason, p: Palette): void {
  const n = 40;
  const r0 = SPRING.r;
  const r1 = SPRING.r + SPRING.rimWidth;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const am = (a0 + a1) / 2;
    const rm = (r0 + r1) / 2;
    const seg = 2 * rm * Math.sin(Math.PI / n) + 0.04;
    const yaw = am + Math.PI / 2;
    const tone = new Color(0xc7b493).multiplyScalar(0.88 + hash(i, 3) * 0.16);
    // The rim stones, and below them the wall down to the bed.
    m.box(p.stone, tone, SPRING.x + Math.cos(am) * rm, SPRING.rim / 2 - 0.05, SPRING.z + Math.sin(am) * rm, seg, SPRING.rim + 0.1, r1 - r0, -yaw + Math.PI);
    m.box(p.stone, new Color(0x7d7563), SPRING.x + Math.cos(am) * (r0 - 0.15), -1.2, SPRING.z + Math.sin(am) * (r0 - 0.15), seg, 2.2, 0.3, -yaw + Math.PI, { cast: false });
    // Paving round it, out to where the ground sheet starts.
    const rp = r1 + 1.0;
    m.box(p.stone, new Color(0xb8a787).multiplyScalar(0.9 + hash(i, 7) * 0.12), SPRING.x + Math.cos(am) * rp, 0.02, SPRING.z + Math.sin(am) * rp, 2 * rp * Math.sin(Math.PI / n) + 0.08, 0.08, 2.3, -yaw + Math.PI, { cast: false });
  }
  // Steps down into the water on the north side, where people sit with their feet in it.
  for (let s = 0; s < 4; s++) m.box(p.stone, 0xb5a283, SPRING.x, -0.2 - s * 0.25, SPRING.z - r0 + 0.4 + s * 0.4, 3, 0.25, 0.8, 0, { cast: false });
}

/** The rock of Shali under its fortress: the bare mound where walls do not cover it. */
export function shaliRock(m: Mason, p: Palette): void {
  const n = 48;
  const g = gridGeometry((x, z) => Math.max(0, shaliMass(x, z) - 1.2), (x, z, out) => out.copy(ROCK).multiplyScalar(0.85 + hash(Math.floor(x), Math.floor(z)) * 0.2),
    { x0: SHALI.centre.x - n, x1: SHALI.centre.x + n, z0: SHALI.centre.z - n, z1: SHALI.centre.z + n }, 2, (x, z) => shaliMass(x, z) < 0.5);
  m.add(p.kershef, g, null, { cast: true });
}

/** Ground of the lake's shore, used by the water's crust. */
export const LAKE_SHORE = { level: LAKE.level, x: shoreX };
export { metreBox };

/**
 * Where the gardens' earth meets the sand sea the wind has drifted sand over it: long low
 * tongues of the dunes' own sand lying across the edge, so there is no ruled line, with tufts
 * of desert grass caught in them and stones the sand has not covered. Drifts are one mesh in
 * the dune material; tufts and stones go to the mason. None in the way the Toyota goes out.
 */
function seamDrifts(b: OpenBuild, m: Mason, p: Palette, duneMat: Material): void {
  let seed = 9137;
  const r = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const sw = BLOCKS.saltWorks;
  const parts: BufferGeometry[] = [];
  const clear = (x: number, z: number): boolean => !(x > sw.x0 - 4 && x < sw.x1 + 4) && !(x > 93 && x < 107) && Math.hypot(x - SPRING.x, z - SPRING.z) > SPRING.r + 6;
  for (let x = -92; x < AREA.x1; x += 2.5 + r() * 3) {
    const z = 120.2 + r() * 2.2;
    if (!clear(x, z)) continue;
    const len = 2.5 + r() * 4;
    const wid = 5 + r() * 7;
    const h = 0.03 + r() * 0.05;
    const g = new SphereGeometry(1, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(wid / 2, h, len / 2);
    g.rotateY((r() - 0.5) * 0.5);
    const y = Math.min(sheetHeight(x, z), sheetHeight(x, z - len / 2), sheetHeight(x, z + len / 2)) - 0.04;
    g.translate(x, y, z - len * 0.25);
    parts.push(g.toNonIndexed());
    g.dispose();
  }
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  if (merged) {
    const mesh = new Mesh(merged, duneMat);
    mesh.receiveShadow = true;
    mesh.name = 'siwa seam drifts';
    b.scene.add(mesh);
    b.own.add(merged);
  }
  // Tufts of halfa grass and stones, thick along the edge and thinning out on both sides.
  const tuft = new Color(0x9a9058);
  for (let i = 0; i < 420; i++) {
    const x = -92 + r() * (AREA.x1 + 92);
    const z = 108 + r() * 22 + (r() - 0.5) * 6;
    if (!clear(x, z) || hole(x, z)) continue;
    const y = sheetHeight(x, z);
    if (r() < 0.6) {
      const blades = 5 + Math.floor(r() * 4);
      const c = new Color(tuft).multiplyScalar(0.75 + r() * 0.4);
      for (let k = 0; k < blades; k++) {
        const a = (k / blades) * Math.PI * 2 + r();
        const len = 0.22 + r() * 0.25;
        const lean = 0.35 + r() * 0.4;
        m.log(p.frond, c, new Vector3(x, y - 0.02, z), new Vector3(x + Math.cos(a) * len * lean, y + len, z + Math.sin(a) * len * lean), 0.012, 3, { cast: false });
      }
    } else {
      const sz = 0.08 + r() * 0.18;
      m.put(p.stone, new SphereGeometry(sz, 6, 4), new Color(0xb4a48a).multiplyScalar(0.8 + r() * 0.3), x, y - sz * 0.35, z, r() * 6, { scale: new Vector3(1, 0.6, 0.8 + r() * 0.4), cast: false });
    }
  }
}
