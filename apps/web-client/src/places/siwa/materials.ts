import { Color, DoubleSide, MeshStandardMaterial, type Material } from 'three';
import { patch } from '../../open/patch';
import type { OpenBuild } from '../../open/build';

/**
 * Siwa's materials. Each is this place's own clone (through `patch`), drawn with vertex colours
 * so one material serves every house of its kind and no two houses need be the same colour.
 * Colours from egypt.md B2.
 */
export interface Palette {
  /** Kershef: salt and mud plaster, warm grey-beige, coarse. */
  kershef: MeshStandardMaterial;
  /** Plastered concrete of the newer houses, smoother, sand or white. */
  plaster: MeshStandardMaterial;
  /** Painted doors, shutters, window frames, signboards backs. */
  paint: MeshStandardMaterial;
  /** Split palm logs: beams, lintels, doors of the old houses. */
  palmWood: MeshStandardMaterial;
  /** Sawn and painted wood: counters, crates, benches, trestles. */
  wood: MeshStandardMaterial;
  /** Dark inside: the depth behind an open door or a glassless window. */
  dark: MeshStandardMaterial;
  /** Window glass that lights at night (its emissive follows the stretch). */
  glass: MeshStandardMaterial;
  /** Metal: dishes, tanks, rails, poles, shutters. */
  metal: MeshStandardMaterial;
  /** Dry palm fronds: fences, shades, roofs of stalls. */
  frond: MeshStandardMaterial;
  /** Cloth: awnings, sacks, rugs, blankets. */
  cloth: MeshStandardMaterial;
  /** Goods: dates, olives, tins, boxes, fruit, all by vertex colour. */
  goods: MeshStandardMaterial;
  /** Stone: kerbs, the spring's rim, steps. */
  stone: MeshStandardMaterial;
  /** Road tarmac, dusty. */
  tarmac: MeshStandardMaterial;
  /** Bare earth: banks, tracks, trench walls. */
  earth: MeshStandardMaterial;
  /** Salt blocks and crust. */
  salt: MeshStandardMaterial;
  /** Light that is its own: lamps, embers, the fire's glow, lit signs; vertex colour is the light's colour. */
  glow: MeshStandardMaterial;
  /** Window glass lit from inside after dark (vertex colour tints the light); `glass` stays dark. */
  lit: MeshStandardMaterial;
}

/** Emissive light tinted by the vertex colour, so one material lights in many colours. */
function tintedGlow(m: MeshStandardMaterial, name: string): MeshStandardMaterial {
  const out = patch(m, `siwa-${name}`, 'vc-emissive', (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif');
  });
  out.vertexColors = true;
  out.name = `siwa-${name}`;
  return out;
}

/**
 * Kershef up close (egypt.md B2): salt and mud smeared on by hand in long curved strokes, with
 * chopped straw in it, lumps of rock salt and stones pressed into the face, the salt glinting.
 * Worked out from the world position on whichever face it is (no texture), with a bump of its
 * own: the strokes catch the light, the stones stand proud.
 */
const KERSHEF_GLSL = `
float kCell(vec2 q, float scale, float share, out float tone) {
  // Blobs on a jittered grid: 0 outside, rising to 1 in a blob's middle.
  vec2 g = q * scale;
  vec2 i = floor(g);
  float best = 0.0;
  tone = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = i + vec2(float(x), float(y));
    if (siwaHash(c) > share) continue;
    vec2 o = c + 0.5 + (vec2(siwaHash(c + 7.1), siwaHash(c + 3.3)) - 0.5) * 0.6;
    vec2 d = (g - o) * vec2(1.0, 1.0 + siwaHash(c + 1.9) * 0.8);
    float r = 0.22 + 0.16 * siwaHash(c + 5.7);
    float k = 1.0 - smoothstep(r * 0.45, r, length(d) + siwaNoise(g * 6.0) * 0.08);
    if (k > best) { best = k; tone = siwaHash(c + 11.3); }
  }
  return best;
}
float kHeightAt(vec2 q, float fade, inout vec3 tint, inout float glint) {
  // Strokes: curved bands a hand wide, each a slightly different press.
  float bend = siwaNoise(q * 0.6) * 2.4;
  float stroke = sin((q.x * 0.8 + q.y * 1.7 + bend) * 6.0) * 0.5 + 0.5;
  float h = stroke * 0.006 * fade + siwaNoise(q * 7.0) * 0.003 * fade;
  vec3 t = vec3(1.0 + (stroke - 0.5) * 0.07);
  // Straw: short pale flecks, gone where they would be smaller than a pixel.
  vec2 sq = q * vec2(22.0, 8.0) + vec2(siwaNoise(q * 3.0) * 4.0, 0.0);
  float straw = step(0.94, siwaHash(floor(sq))) * smoothstep(0.5, 0.15, abs(fract(sq.y) - 0.5)) * fade;
  t = mix(t, vec3(1.25, 1.12, 0.84), straw * 0.6);
  // Stones pressed in, a little darker or warmer than the mud, standing proud.
  float st;
  float stone = kCell(q, 3.0, 0.07, st);
  h += stone * 0.014;
  t = mix(t, mix(vec3(0.74, 0.72, 0.7), vec3(0.95, 0.82, 0.66), st), stone * 0.7);
  // Lumps of rock salt: white, glinting.
  float sl;
  float salt = kCell(q + 13.7, 1.5, 0.1, sl);
  h += salt * 0.01;
  t = mix(t, vec3(1.38, 1.38, 1.34), salt * (0.6 + 0.25 * sl));
  glint += salt * step(0.86, siwaHash(floor(q * 50.0))) * fade;
  tint = t;
  return h;
}
void kDetail(out float h, out vec3 tint, out float glint) {
  vec3 n = normalize(vSiwaNormal);
  vec3 w = pow(abs(n), vec3(4.0));
  w /= (w.x + w.y + w.z);
  h = 0.0; tint = vec3(0.0); glint = 0.0;
  vec3 t; float g;
  vec2 qa = vSiwaWorld.zy; vec2 qb = vSiwaWorld.xz; vec2 qc = vSiwaWorld.xy;
  float fa = 1.0 - smoothstep(0.01, 0.045, length(fwidth(qa)));
  float fb = 1.0 - smoothstep(0.01, 0.045, length(fwidth(qb)));
  float fc = 1.0 - smoothstep(0.01, 0.045, length(fwidth(qc)));
  if (w.x > 0.03) { g = 0.0; h += kHeightAt(qa, fa, t, g) * w.x; tint += t * w.x; glint += g * w.x; } else tint += w.x;
  if (w.y > 0.03) { g = 0.0; h += kHeightAt(qb, fb, t, g) * w.y; tint += t * w.y; glint += g * w.y; } else tint += w.y;
  if (w.z > 0.03) { g = 0.0; h += kHeightAt(qc, fc, t, g) * w.z; tint += t * w.z; glint += g * w.z; } else tint += w.z;
}`;

/** Turn on vertex colours and add grime near the ground and a slow mottle, keyed by name; `rich` adds the kershef's own detail. */
/** The palm bark picture is very dark once made grey: lift it so posts, beams and trunks read as sun-bleached wood, not black iron. */
function lifted<M extends MeshStandardMaterial>(m: M, by: number): M {
  m.color.multiplyScalar(by);
  return m;
}

function weathered<M extends MeshStandardMaterial>(m: M, name: string, grime: number, mottle: number, rich = false): M {
  const out = patch(m, `siwa-${name}`, `g${grime}m${mottle}${rich ? 'k5' : ''}`, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSiwaWorld;\nvarying vec3 vSiwaNormal;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSiwaWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSiwaNormal = mat3(modelMatrix) * objectNormal;');
    if (rich) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 kTint; float kGlint; float kh;
  kDetail(kh, kTint, kGlint);
  vec3 sx = dFdx(-vViewPosition);
  vec3 sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, normal);
  vec3 r2 = cross(normal, sx);
  float det = dot(sx, r1) * faceDirection;
  vec3 grad = sign(det) * (dFdx(kh) * r1 + dFdy(kh) * r2);
  normal = normalize(abs(det) * normal - grad);
}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{
  vec3 kTint; float kGlint; float kh;
  kDetail(kh, kTint, kGlint);
  diffuseColor.rgb *= kTint;
  roughnessFactor = mix(roughnessFactor, 0.25, kGlint);
}`);
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vSiwaWorld;
varying vec3 vSiwaNormal;
float siwaHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float siwaNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(siwaHash(i), siwaHash(i + vec2(1, 0)), f.x), mix(siwaHash(i + vec2(0, 1)), siwaHash(i + vec2(1, 1)), f.x), f.y); }
${rich ? KERSHEF_GLSL : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float n = siwaNoise(vSiwaWorld.xz * 0.21 + vSiwaWorld.y * 0.13) * 0.6 + siwaNoise(vSiwaWorld.xz * 1.3 + vSiwaWorld.y * 0.9) * 0.4;
  diffuseColor.rgb *= 1.0 + (n - 0.5) * ${mottle.toFixed(3)};
  float foot = 1.0 - smoothstep(0.0, 0.9, vSiwaWorld.y);
  diffuseColor.rgb *= 1.0 - foot * ${grime.toFixed(3)} * (0.6 + 0.4 * n);
}`);
  });
  out.vertexColors = true;
  out.name = `siwa-${name}`;
  return out;
}

function plainMat(name: string, roughness: number, metalness = 0, extra: Partial<MeshStandardMaterial> = {}): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness, metalness, vertexColors: true, envMapIntensity: 0.5 });
  Object.assign(m, extra);
  m.name = `siwa-${name}`;
  return m;
}

export async function palette(b: OpenBuild): Promise<Palette> {
  const k = b.kit;
  const [kershef, plaster, palmWood, wood, stone, tarmac, earth, crust] = await Promise.all([
    k.surface('beige_wall_001', { size: 2.6, color: 0xffffff, grey: true, roughness: 0.96, env: 0.2 }),
    k.surface('painted_plaster_wall', { size: 3.2, color: 0xffffff, grey: true, roughness: 0.9, env: 0.25 }),
    k.surface('palm_bark', { size: 1.2, color: 0xffffff, grey: true, roughness: 0.92 }),
    k.surface('wood_floor_worn', { size: 1.6, color: 0xffffff, grey: true, roughness: 0.8 }),
    k.surface('concrete_pavement_02', { size: 2.2, color: 0xffffff, grey: true, roughness: 0.9 }),
    k.surface('asphalt_02', { size: 4, color: 0xffffff, grey: true, roughness: 0.95 }),
    k.surface('sand_03', { size: 2.4, color: 0xffffff, grey: true, roughness: 1 }),
    k.surface('mud_cracked_dry_03', { size: 1.7, color: 0xffffff, grey: true, roughness: 0.62, env: 0.5 }),
  ]);
  const p: Palette = {
    kershef: weathered(kershef, 'kershef', 0.28, 0.32, true),
    plaster: weathered(plaster, 'plaster', 0.22, 0.14),
    palmWood: lifted(weathered(palmWood, 'palm-wood', 0.1, 0.25), 1.9),
    wood: weathered(wood, 'wood', 0.05, 0.2),
    stone: weathered(stone, 'stone', 0.06, 0.22),
    tarmac: weathered(tarmac, 'tarmac', 0, 0.3),
    earth: weathered(earth, 'earth', 0.3, 0),
    paint: plainMat('paint', 0.62),
    dark: plainMat('dark', 1, 0, { envMapIntensity: 0 }),
    glass: plainMat('glass', 0.18, 0.1, { emissive: new Color(0xffb46a), emissiveIntensity: 0 }),
    metal: plainMat('metal', 0.45, 0.6),
    frond: plainMat('frond', 0.95, 0, { side: DoubleSide }),
    cloth: plainMat('cloth', 0.9, 0, { side: DoubleSide }),
    goods: plainMat('goods', 0.55),
    salt: weathered(crust, 'salt', 0, 0.1),
    glow: tintedGlow(plainMat('glow-base', 0.6, 0, { emissive: new Color(0xffffff), emissiveIntensity: 1 }), 'glow'),
    lit: tintedGlow(plainMat('lit-base', 0.3, 0, { emissive: new Color(0xffc27a), emissiveIntensity: 0 }), 'lit'),
  };
  // Windows lit from inside: dark by day, warm after dark (the sky sets the strength per stretch).
  b.glows.push({ material: p.lit, golden: 0, night: 1.6, late: 1.25 });
  // Every one is ours: freed with the place by the scene sweep, and also listed in case one goes unused.
  for (const m of Object.values(p) as Material[]) b.own.add(m);
  return p;
}
