import {
  BackSide, BufferAttribute, BufferGeometry, Color, CustomBlending, DataTexture, DoubleSide, Group, InstancedBufferAttribute,
  InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor,
  PlaneGeometry, RepeatWrapping, RGBAFormat, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4, AdditiveBlending,
  type IUniform, type Material, type Object3D, type Texture,
} from 'three';
import { AIR, FOG_GLSL, SKY_GLSL } from '../places/town-sky-dome';
import { LAMPS } from '../places/town-sky-lamps';
import type { Quality } from '../render/pixels';
import type { Disposables } from './dispose';
import { patch } from './patch';
import type { Point, Rect } from './types';

/**
 * Water for the open places: the Red Sea's lagoon and reef edge, Siwa's salt pools, spring and
 * irrigation channels, and Stockholm's black winter water with its broken ice.
 *
 * How it is drawn. The colour of clear water is mostly the colour of what lies under it, seen
 * through a column that takes away red first and then green, and fills with blue the longer
 * the look through it. So the work is split in two:
 *
 * - Everything under the water (the bed, coral, fish, the sea's far floor) is drawn through
 *   `under(material)` or `tint`, which takes that colour away along the path the light really
 *   travels: down from the surface to the point, then to the eye (through the surface above,
 *   or straight to a camera that is itself under). Pale sand under a metre turns turquoise,
 *   the drop-off turns blue, and from below the distance turns blue: one formula for all three.
 * - The surface itself only adds what the surface does: the sky in it (Fresnel), the sun's
 *   glitter, foam, and from below the bright window overhead. It blends over what is drawn
 *   beneath it, so nothing has to be drawn twice.
 *
 * Something under the water that is not drawn through `under` (a body's legs while wading)
 * is still seen, only without the water's colour on it.
 *
 * An eye under water is an adapted eye: the red it has lost and the sky's blue fill are mostly
 * forgiven (a tan coral in shade is tan), and by night it sees two fifths of what the land
 * shows. From below, outside the bright window overhead, the surface is a restless mirror of
 * the bed and of whatever picture `mirror` was handed (the reef's own). Still water with a
 * `crust` knows where its edge is: salt grows as a rim there, on the bed and as a shelf on the
 * brine, and its sheet is drawn only where that water is.
 */

export type WaterMode = 'sea' | 'still' | 'flow';
/** How the body is carried here: on its feet, wading with the water above the knee, or swimming. */
export type Medium = 'ground' | 'wade' | 'swim';

/**
 * Design 1.5, in metres of water at rest. Up to `wade` she walks; up to `swim` she wades; deeper
 * than `swim` for `swimAfter` seconds she swims; swimming over sand, shallower than `stand`, she
 * stands again. The time is the motion's to keep; `medium` answers for one moment.
 */
export const DEPTHS = { wade: 0.45, swim: 1.05, stand: 0.95, swimAfter: 0.4 } as const;

/** What the water is like to look into. Colours are sRGB hex; three turns them linear. */
export interface WaterPalette {
  /** What a deep column looks like lit by a high sun: the colour the distance turns. */
  deep: number;
  /** Light lost per metre of water, for red, green and blue: red first is what makes sand turquoise. */
  absorb: readonly [number, number, number];
  /** How quickly the look through the water fills with `deep`, per metre. */
  haze: number;
  /** Foam on the shore, crust at the edge of a salt pool, streaks on a channel. sRGB. */
  foam: number;
  /** Strength of the small ripples, 0 (a mirror) to 1 (the open sea in a breeze). */
  ripple: number;
  /** For water too thick to see into (a channel, the black winter harbour): how much of the surface is the water's own colour, 0..1. */
  body?: number;
  /** The colour a diver sees looking level through it near the surface, lit by a high sun. sRGB. Default: from `deep`. */
  under?: number;
  /** The bed where nothing else is drawn (past the area, under the open sea), before the water's colour. sRGB. */
  floor?: number;
  /**
   * Still and running water: how much of the sky the surface mirrors at a low look, 0..1. Left out, 1:
   * a true mirror, which a wide dark harbour is. A small clear pool over a white bed is never that:
   * seen from its bank it is still the colour of its bed, so `salt` and `spring` set it lower.
   */
  mirror?: number;
}

export const PALETTES = {
  /** Red Sea: very clear, pale aquamarine at the edge, turquoise over sand, ink blue past the drop-off. */
  reef: { deep: 0x05347a, absorb: [0.5, 0.045, 0.012], haze: 0.05, foam: 0xf4f7f6, ripple: 0.8, under: 0x1f93cf, floor: 0xb4ab94 },
  /** Siwa's salt pools: still brine over a white bed, a hard bright turquoise. */
  salt: { deep: 0x12a8b8, absorb: [1.5, 0.16, 0.12], haze: 0.3, foam: 0xfbfaf6, ripple: 0.14, mirror: 0.3 },
  /** The spring: clear and green-blue, bubbles rising, a sandy bed. */
  spring: { deep: 0x157a80, absorb: [0.55, 0.07, 0.085], haze: 0.09, foam: 0xe8efe8, ripple: 0.25, mirror: 0.35 },
  /** Stockholm in December: deep, cold, nearly black; only the sky and the lamps in it. */
  winter: { deep: 0x060e12, absorb: [0.9, 0.55, 0.5], haze: 0.6, foam: 0xdfe7ea, ripple: 0.3, body: 0.97 },
  /** An irrigation channel: running, shallow and a little muddy. */
  channel: { deep: 0x4a5a3a, absorb: [0.9, 0.7, 0.9], haze: 0.9, foam: 0xd8d6c6, ripple: 0.9, body: 0.55 },
} as const satisfies Record<string, WaterPalette>;

/** The swell of the sea, in metres: its height from trough to crest in deep water, its length, and the way it runs. */
export interface Swell { height: number; length: number; toward: readonly [number, number] }

/** A running channel: a ribbon of water along its points, with the surface height at each. */
export interface Channel { points: readonly (Point & { y: number })[]; width: number; /** m/s along the points. */ speed: number }

/** Broken ice drifting on still water. */
export interface Floes {
  count: number;
  /** The ice's own material (old snow, frost), drawn with the floes' colours multiplied in; textures are measured in metres. */
  material?: Material;
  /** Smallest and largest, metres across. */ size: readonly [number, number]; /** Drift, m/s. */ current: readonly [number, number]; seed: number }

export interface WaterOptions {
  mode: WaterMode;
  /** Height of the surface at rest. */
  level: number;
  /** Metres of water at rest over the bed here; 0 or less where it is dry. */
  depth(x: number, z: number): number;
  /** Where the water is. The sea runs on past it to the horizon at the depth of its edge. */
  area: Rect;
  palette: WaterPalette;
  /** The sea only. */
  swell?: Swell;
  /** Living reef: once she swims here, she does not stand up again (design 1.5). */
  alwaysSwim?(x: number, z: number): boolean;
  own: Disposables;
  /** The picture quality now: "Balanced" drops the light shafts, "Fast" the caustics too. */
  quality?: () => Quality;
  /**
   * Make the ground under and round the water from `depth` (y = level - depth) with this
   * material, drawn through `under`. Leave it out when the place has its own ground there, and
   * draw that through `under` instead.
   */
  bed?: { material: Material; /** Metres per cell. */ cell?: number };
  /** The sea only: how far the surface reaches round the camera, metres. */
  reach?: number;
  /**
   * Still water only: white salt crust on the bed at the edge, in a band this many metres high
   * round the water line (most of it above). On the sea the same band is damp sand, 0.12 m.
   */
  crust?: number;
  /** Still water only. */
  floes?: Floes;
  /** Flowing water only: the channels, drawn as one. */
  channels?: readonly Channel[];
}

/** What the camera is doing relative to the water, after `update`. */
export interface WaterView {
  /** The eye is below the surface: the caller muffles the sound (`mixer.muffle`) and may change the camera. */
  under: boolean;
  /** Metres of water over the eye, 0 above it. */
  below: number;
}

export interface Water {
  readonly mode: WaterMode;
  readonly level: number;
  /** Add this to the scene. */
  readonly group: Group;
  /** Metres of water at rest here, never below 0. */
  depthAt(x: number, z: number): number;
  /** Height of the moving surface here at time `t` (seconds, the same clock given to `update`). */
  surfaceY(x: number, z: number, t: number): number;
  /** How the body is carried here, given how it is carried now (design 1.5). */
  medium(x: number, z: number, now?: Medium): Medium;
  /**
   * A copy of `m` (through `patch`) that looks as if it were under or beside this water: the
   * water's colour along the path of the light, caustics on what faces up, the salt crust or the
   * wet band at the edge. The copy is registered in `own`.
   */
  under<M extends Material>(m: M): M;
  /**
   * Somebody who wades, swims or floats here: every material of the body and its clothes is
   * changed for a copy that shows the water line. From the surface down the legs and the cloth
   * take the water's colour along the look through it and waver as things seen through moving
   * water do; a hand's width over the surface cloth and skin are wet and a shade darker. Above
   * that nothing changes, so it may be left on for as long as the body is near the water.
   * Gives back how to undo it (the body's own materials again). The copies are kept, one per
   * material, and freed with the water. `WaterBody` does this for whoever it moves.
   */
  body(root: Object3D): () => void;
  /** For a ShaderMaterial of one's own: add `uniforms`, put `glsl` after the declarations, and call `waterLight(lit, albedo, world, worldNormal)` last. */
  readonly tint: { uniforms: Record<string, IUniform>; glsl: string };
  readonly view: WaterView;
  /**
   * The sea only: a picture of what stands on the bed, seen from straight above over `area`
   * (colour as painted, alpha how much is there). From below, outside the bright window overhead,
   * the surface is a mirror, and this is what it shows over the bed's own sand. The reef hands
   * in its corals; the texture stays the caller's to free.
   */
  mirror?(picture: Texture, area: Rect): void;
  /** Every frame. `now` in seconds. */
  update(dt: number, now: number, camera: Vector3): void;
}

/**
 * How the body is carried at a point with `depth` metres of water, over reef or not, given how
 * it is carried now. Pure, so it can be tested against design 1.5 directly.
 */
export function nextMedium(depth: number, reef: boolean, now: Medium): Medium {
  // Over living reef she never stands once she swims, however shallow it is (the crest's bed is
  // no shallower than 1.1 m, so her body clears it).
  if (now === 'swim' && reef) return 'swim';
  if (depth <= 0) return 'ground';
  if (reef && depth >= DEPTHS.wade) return 'swim';
  if (now === 'swim' && depth >= DEPTHS.stand) return 'swim';
  if (now !== 'swim' && depth > DEPTHS.swim) return 'swim';
  return depth >= DEPTHS.wade ? 'wade' : 'ground';
}

// ---------------------------------------------------------------- the swell

/** Three trains of waves: one main, two smaller across it. Shared by the shader and `surfaceY`, so a swimmer rides the surface that is drawn. */
interface Waves { k: Vector2[]; w: number[]; a: number[]; phase: number[] }

function waves(s: Swell | undefined): Waves {
  const [tx, tz] = s ? s.toward : [1, 0];
  const len = Math.hypot(tx, tz) || 1;
  const base = Math.atan2(tz / len, tx / len);
  const trains = [{ turn: 0, scale: 1, a: 0.5 }, { turn: 0.55, scale: 0.62, a: 0.28 }, { turn: -0.75, scale: 0.41, a: 0.17 }];
  const out: Waves = { k: [], w: [], a: [], phase: [] };
  trains.forEach((t, i) => {
    const l = (s?.length ?? 20) * t.scale;
    const k = (Math.PI * 2) / l;
    out.k.push(new Vector2(Math.cos(base + t.turn) * k, Math.sin(base + t.turn) * k));
    // Deep-water waves: the longer, the faster.
    out.w.push(Math.sqrt(9.81 * k));
    out.a.push(((s?.height ?? 0) / 2) * t.a / 0.5 / (1 + 0.56 + 0.34) * 2);
    out.phase.push(i * 2.1);
  });
  return out;
}

/** How much of the deep-water swell there is over this much water: less in the lagoon, none at the water's edge. */
const shoal = (depth: number): number => {
  const s = (a: number, b: number, x: number): number => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
  return (0.3 + 0.7 * s(0, 5, depth)) * s(0, 0.5, depth);
};

const SWELL_GLSL = /* glsl */ `
uniform vec2 uWaveK[3];
uniform float uWaveW[3], uWaveA[3], uWavePh[3];
float shoal( float d ) { return ( 0.3 + 0.7 * smoothstep( 0.0, 5.0, d ) ) * smoothstep( 0.0, 0.5, d ); }
// Height and slope (d/dx, d/dz) of the swell over deep water.
vec3 swell( vec2 p, float t ) {
  vec3 h = vec3( 0.0 );
  for ( int i = 0; i < 3; i++ ) {
    float a = dot( uWaveK[i], p ) - uWaveW[i] * t + uWavePh[i];
    h.x += uWaveA[i] * sin( a );
    h.yz += uWaveA[i] * cos( a ) * uWaveK[i];
  }
  return h;
}`;

// ---------------------------------------------------------------- textures made at load

/**
 * Slopes of a tiling field of small waves: a sum of waves with whole-number frequencies, so
 * the map repeats seamlessly. Red and green hold the slope along x and z.
 */
export function rippleTexture(size = 256, seed = 61): DataTexture {
  const r = random(seed);
  const trains = Array.from({ length: 40 }, () => {
    const f = 2 + Math.floor(Math.pow(r(), 1.6) * 22);
    const a = r() * Math.PI * 2;
    return { fx: Math.round(Math.cos(a) * f), fz: Math.round(Math.sin(a) * f), amp: 1 / (f * f) ** 0.75, ph: r() * Math.PI * 2 };
  });
  const sx = new Float32Array(size * size);
  const sz = new Float32Array(size * size);
  let peak = 0;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let gx = 0;
    let gz = 0;
    for (const w of trains) {
      const k = Math.cos(((w.fx * i + w.fz * j) / size) * Math.PI * 2 + w.ph) * w.amp;
      gx += k * w.fx;
      gz += k * w.fz;
    }
    sx[j * size + i] = gx;
    sz[j * size + i] = gz;
    peak = Math.max(peak, Math.abs(gx), Math.abs(gz));
  }
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = Math.round((sx[i] / peak) * 127.5 + 127.5);
    data[i * 4 + 1] = Math.round((sz[i] / peak) * 127.5 + 127.5);
    data[i * 4 + 3] = 255;
  }
  return tiling(data, size);
}

/**
 * The net of light that sunlight draws on a shallow bed, made the way the water makes it: a
 * tiling field of small waves bends a fine grid of rays, and where the rays crowd together on
 * the bed the light gathers into thin bright filaments, with softer, darker cells between.
 * Red holds the light at each point over 4, so that its average is 1/4 (64). `userData.minMean`
 * is the average of the darker of two copies laid across each other as the shader lays them,
 * so the shader can keep the light's average at exactly 1.
 */
export function causticTexture(size = 256, cells = 9, seed = 23): DataTexture {
  const r = random(seed);
  const trains = Array.from({ length: 14 }, () => {
    const f = cells * (0.7 + r() * 0.6);
    const a = r() * Math.PI * 2;
    const fx = Math.round(Math.cos(a) * f);
    const fz = Math.round(Math.sin(a) * f);
    return { fx, fz, amp: 1 / Math.max(fx * fx + fz * fz, 1) ** 0.95, ph: r() * Math.PI * 2 };
  });
  // Ray origins on a grid twice as fine as the picture.
  const n = size * 2;
  const gx = new Float32Array(n * n);
  const gz = new Float32Array(n * n);
  let sum = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let x = 0;
    let z = 0;
    for (const w of trains) {
      const k = Math.cos(((w.fx * i + w.fz * j) / n) * Math.PI * 2 + w.ph) * w.amp;
      x += k * w.fx;
      z += k * w.fz;
    }
    gx[j * n + i] = x;
    gz[j * n + i] = z;
    sum += x * x + z * z;
  }
  // How far the rays are bent: enough that neighbours cross, which is what makes the filaments.
  const bend = (0.32 / cells) / Math.sqrt(sum / (n * n));
  const acc = new Float32Array(size * size);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = ((i + 0.5) / n + gx[j * n + i] * bend) * size;
    const v = ((j + 0.5) / n + gz[j * n + i] * bend) * size;
    const x0 = Math.floor(u);
    const z0 = Math.floor(v);
    const fx = u - x0;
    const fz = v - z0;
    for (const [dx, dz, wgt] of [[0, 0, (1 - fx) * (1 - fz)], [1, 0, fx * (1 - fz)], [0, 1, (1 - fx) * fz], [1, 1, fx * fz]] as const) {
      acc[(((z0 + dz) % size) + size) % size * size + ((((x0 + dx) % size) + size) % size)] += wgt;
    }
  }
  // One soft pass, as the sun's disc and the depth of the water blur it.
  const soft = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let t = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      t += acc[((j + dz + size) % size) * size + ((i + dx + size) % size)] * (dx === 0 && dz === 0 ? 4 : dx === 0 || dz === 0 ? 2 : 1);
    }
    soft[j * size + i] = t / 16;
  }
  const mean = (n * n) / (size * size);
  const data = new Uint8Array(size * size * 4);
  for (let k = 0; k < size * size; k++) {
    data[k * 4] = Math.round(Math.min((soft[k] / mean) / 4, 1) * 255);
    data[k * 4 + 3] = 255;
  }
  const t = tiling(data, size);
  // The average of min(a, b) for two unrelated points, as the shader takes it, in units of the light (x 4).
  const at = (u: number, v: number): number => data[(((Math.floor(v * size) % size) + size) % size * size + (((Math.floor(u * size) % size) + size) % size)) * 4] / 255 * 4;
  const pick = random(seed + 1);
  let m = 0;
  for (let k = 0; k < 4096; k++) m += Math.min(at(pick(), pick()), at(pick(), pick()));
  t.userData.minMean = m / 4096;
  return t;
}

/** One clear texel: what a sampler reads until something better is handed in. */
function blank(): DataTexture {
  const t = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat);
  t.needsUpdate = true;
  return t;
}

function tiling(data: Uint8Array, size: number): DataTexture {
  const t = new DataTexture(data, size, size, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Range of the shore distance kept in the sea's map, metres either side of the water's edge. */
const SHORE_RANGE = 24;
/** The same for still water with a salt crust, whose map only has to find the rim. */
const RIM_RANGE = 3;
/** Deepest water the sea's map tells apart, metres. */
const DEEPEST = 16;

/**
 * The sea's map over its area, 512 x 512: red, the depth; green, the signed distance to the
 * water's edge (positive in the water); blue, where small waves break (shallow water just
 * inside a steep rise: the reef's outer edge).
 */
export function seaMap(depth: (x: number, z: number) => number, area: Rect, size = 512, range: number = SHORE_RANGE): { texture: DataTexture; depths: Float32Array; shore: Float32Array } {
  const w = area.x1 - area.x0;
  const h = area.z1 - area.z0;
  const dx = w / size;
  const dz = h / size;
  const depths = new Float32Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) depths[j * size + i] = depth(area.x0 + (i + 0.5) * dx, area.z0 + (j + 0.5) * dz);
  // Distance to the nearest cell on the other side of the edge, by two sweeps (chamfer), on each side.
  const toEdge = (wet: boolean): Float32Array => {
    const d = new Float32Array(size * size).fill(1e6);
    for (let k = 0; k < d.length; k++) if ((depths[k] > 0) !== wet) d[k] = 0;
    const diag = Math.hypot(dx, dz);
    const at = (i: number, j: number): number => (i < 0 || j < 0 || i >= size || j >= size ? 1e6 : d[j * size + i]);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const k = j * size + i;
      d[k] = Math.min(d[k], at(i - 1, j) + dx, at(i, j - 1) + dz, at(i - 1, j - 1) + diag, at(i + 1, j - 1) + diag);
    }
    for (let j = size - 1; j >= 0; j--) for (let i = size - 1; i >= 0; i--) {
      const k = j * size + i;
      d[k] = Math.min(d[k], at(i + 1, j) + dx, at(i, j + 1) + dz, at(i + 1, j + 1) + diag, at(i - 1, j + 1) + diag);
    }
    return d;
  };
  const inWater = toEdge(true);
  const onLand = toEdge(false);
  const shore = new Float32Array(size * size);
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = j * size + i;
    const s = depths[k] > 0 ? inWater[k] : -onLand[k];
    shore[k] = s;
    // Where the bed rises steeply toward the surface from deep water, the swell stands up and breaks.
    const ahead = depths[j * size + Math.min(i + 3, size - 1)];
    const behind = depths[j * size + Math.max(i - 3, 0)];
    const up = depths[Math.min(j + 3, size - 1) * size + i];
    const down = depths[Math.max(j - 3, 0) * size + i];
    const rise = Math.max(ahead - depths[k], behind - depths[k], up - depths[k], down - depths[k]) / (3 * Math.min(dx, dz));
    const breaks = depths[k] > 0.6 && depths[k] < 2.4 ? Math.min(Math.max((rise - 0.25) / 0.5, 0), 1) : 0;
    data[k * 4] = Math.round(Math.min(Math.max(depths[k] / DEEPEST, 0), 1) * 255);
    data[k * 4 + 1] = Math.round(((Math.min(Math.max(s, -range), range) + range) / (2 * range)) * 255);
    data[k * 4 + 2] = Math.round(breaks * 255);
    data[k * 4 + 3] = 255;
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return { texture, depths, shore };
}

// ---------------------------------------------------------------- what lies under the water

/**
 * GLSL shared by everything under the water. `waterLight` takes the colour a surface would have
 * in air (`lit`), its albedo and where it is, and returns what is seen of it through the water.
 */
const TINT_GLSL = /* glsl */ `
uniform float uWLevel, uWUnder, uWHaze, uWCaustics, uWTime, uWCrust, uWCausticMean, uWDim;
uniform vec3 uWAbsorb, uWDeep, uWBlue, uWSun, uWFoam;
uniform sampler2D uWCaustic;
uniform sampler2D uWRim;
uniform vec4 uWRimArea;
// The light the waves overhead gather on what lies below: 1 on average, thin bright filaments,
// softer darker cells between. Two nets drifting across each other, the darker of the two, so
// the pattern changes shape as it moves instead of sliding.
float waterCaustic( vec2 p ) {
  vec2 wob = vec2( sin( p.y * 0.7 + uWTime * 0.5 ), cos( p.x * 0.6 - uWTime * 0.45 ) ) * 0.05;
  vec2 a = p * 0.6 + wob + vec2( uWTime * 0.045, uWTime * 0.028 );
  vec2 b = vec2( p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8 ) * 0.5 - wob - vec2( uWTime * 0.033, -uWTime * 0.041 );
  return min( texture2D( uWCaustic, a ).r, texture2D( uWCaustic, b ).r ) * 4.0 / uWCausticMean;
}
// What the water itself shows along a look, v pointing from what is looked at back to the eye,
// for an eye this deep. From above it is the colour of deep water; from inside it is bright
// blue looking level, brighter toward the surface, darker down into the deep.
vec3 waterHaze( vec3 v, float depthOfEye ) {
  if ( uWUnder > 0.5 ) {
    float up = -v.y;
    float k = up > 0.0 ? 1.0 + 1.1 * pow( up, 1.3 ) : 1.0 - 0.62 * pow( -up, 0.75 );
    return uWBlue * k * exp( -0.045 * max( depthOfEye, 0.0 ) ) * uWDim;
  }
  return uWDeep;
}
float hashW( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float noiseW( vec2 p ) {
  vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hashW( i ), hashW( i + vec2( 1, 0 ) ), f.x ), mix( hashW( i + vec2( 0, 1 ) ), hashW( i + vec2( 1, 1 ) ), f.x ), f.y );
}
#ifdef WATER_SALT
// Crystals and cracked plates: x, the distance to the nearest of a scatter of points; y, how far from the seam between the two nearest.
vec2 saltCells( vec2 p ) {
  vec2 i = floor( p ); vec2 f = p - i;
  float a = 9.0, b = 9.0;
  for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) {
    vec2 o = vec2( x, y );
    float d = length( o + vec2( hashW( i + o ), hashW( i + o + 19.7 ) ) - f );
    if ( d < a ) { b = a; a = d; } else if ( d < b ) b = d;
  }
  return vec2( a, b - a );
}
#endif
// What is seen of a point through the water. lit: its colour in air; direct: the part of that
// which is the sun's (or the moon's) own light, which the caustics gather and spread.
vec3 waterThrough( vec3 lit, vec3 direct, vec3 albedo, vec3 wp, vec3 n ) {
  float d = uWLevel - wp.y;
  vec3 toEye = cameraPosition - wp;
  float dist = max( length( toEye ), 1e-4 );
  vec3 v = toEye / dist;
  bool under = uWUnder > 0.5;
#ifdef WATER_EDGE
  // A band of the bed at the edge: salt crust on still brine, damp sand on the sea's beach.
  float edge = 1.0 - smoothstep( 0.0, uWCrust, abs( d + uWCrust * 0.35 ) );
  float grain = noiseW( wp.xz * 3.1 ) * 0.6 + noiseW( wp.xz * 11.0 ) * 0.4;
  #ifdef WATER_SALT
  // Salt grows as a white lip of crystals right round the water's edge, thickest at the water
  // line, breaking up into scattered crystals over the bank and into a pale shelf under the
  // brine; further in, the bed is cracked into plates with raised white seams.
  vec2 rimAt = ( wp.xz - uWRimArea.xy ) / uWRimArea.zw;
  float inRim = step( 0.0, rimAt.x ) * step( rimAt.x, 1.0 ) * step( 0.0, rimAt.y ) * step( rimAt.y, 1.0 );
  // Metres to the water's edge, positive in the water.
  float rim = mix( -${RIM_RANGE.toFixed(1)}, ( texture2D( uWRim, rimAt ).g * 2.0 - 1.0 ) * ${RIM_RANGE.toFixed(1)}, inRim );
  vec2 cr = saltCells( wp.xz * 7.0 + grain * 0.6 );
  float crystals = smoothstep( 0.5, 0.1, cr.x );
  float ragged = noiseW( wp.xz * 1.3 ) * 0.7 + grain * 0.5;
  float lip = 1.0 - smoothstep( 0.1, 0.35 + 0.75 * ragged, abs( rim + 0.1 ) );
  float scatter = smoothstep( 2.4, 0.4, -rim ) * step( rim, 0.0 ) * smoothstep( 0.62, 0.8, ragged * 0.55 + crystals * 0.5 );
  float wall = smoothstep( 0.2, 0.55, edge * ( 0.6 + 0.9 * grain ) );
  vec2 pl = saltCells( wp.xz * 1.9 + vec2( noiseW( wp.xz * 0.9 ), noiseW( wp.xz * 0.9 + 7.0 ) ) * 0.5 );
  float seams = smoothstep( 0.09, 0.0, pl.y ) * smoothstep( 0.0, 0.25, d ) * ( 0.25 + 0.3 * grain );
  float crust = clamp( max( lip, wall ) * ( 0.75 + 0.25 * crystals ) + scatter + seams, 0.0, 1.0 ) * mix( 0.8, 1.0, max( n.y, 0.0 ) );
  vec3 light = lit / max( albedo, vec3( 0.04 ) );
  // Crystals: each a small white lump, shaded in its hollows, a few faces flashing the sun back.
  float sparkle = pow( noiseW( wp.xz * 46.0 ), 14.0 ) * 5.0 * step( d, 0.03 );
  lit = mix( lit, uWFoam * light * ( 0.74 + 0.3 * crystals + sparkle ), crust );
  #else
  lit *= 1.0 - 0.38 * smoothstep( 0.0, 0.6, edge ) * step( d, 0.02 );
  #endif
#endif
  // An eye under water soon adapts to the blue light (as a diver's does, as a camera's white
  // balance does): red seems lost more slowly than it is.
  vec3 absorb = under ? uWAbsorb * vec3( 0.3, 0.8, 1.0 ) : uWAbsorb;
  // Light is lost along a look both to absorption and to scattering out of it; what scatters
  // in is the water's own colour. The same for every channel, so far things melt into the blue.
  vec3 ext = absorb + uWHaze * ( under ? 0.6 : 1.0 );
  float eyeDepth = max( uWLevel - cameraPosition.y, 0.0 );
  if ( d <= 0.0 ) {
    if ( !under ) return lit;
    // Above the water but seen from under it, through the surface.
    float wet = clamp( ( uWLevel - cameraPosition.y ) / max( wp.y - cameraPosition.y, 1e-3 ), 0.0, 1.0 ) * dist;
    vec3 t = exp( -ext * wet );
    return lit * uWDim * t + waterHaze( v, eyeDepth ) * ( 1.0 - t );
  }
  // Only what the sun lights directly is gathered and spread; never more than is there.
  float gather = waterCaustic( wp.xz ) - 1.0;
  lit += min( direct, lit ) * gather * 0.85 * exp( -d * 0.16 ) * smoothstep( 0.0, 0.25, d ) * uWCaustics;
  if ( under ) {
    // The sky's blue fill is what an eye under water has adapted to: in the shade a tan coral is
    // tan, not lilac. Most of the fill's colour is taken out; its brightness stays.
    vec3 fill = max( lit - direct, vec3( 0.0 ) );
    vec3 colour = fill / max( albedo, vec3( 0.04 ) );
    float grey = dot( colour, vec3( 0.3333 ) );
    lit = direct + fill * mix( vec3( 1.0 ), vec3( grey ) / max( colour, vec3( 1e-3 ) ), 0.7 * step( 1e-3, grey ) );
    // By night the eye under water has only what moonlight the surface lets in: far less than the land round it.
    lit *= uWDim;
  }
  // Seen from above, the look bends toward the vertical as it enters the water: never longer than 1.7 x the depth.
  float cosT = sqrt( max( 1.0 - ( 1.0 - v.y * v.y ) / 1.769, 0.0 ) );
  float path = min( under ? dist : d / max( cosT, 0.6 ), 150.0 );
  // The light's own way down loses its red too; the adapted eye forgives that as it does the rest.
  vec3 sunk = exp( -absorb * d * 1.1 );
  vec3 t = exp( -ext * path );
  return lit * sunk * t + waterHaze( v, eyeDepth ) * ( 1.0 - t );
}
// For shaders of one's own: the light of a surface in air and its albedo; the sun's share is estimated.
vec3 waterLight( vec3 lit, vec3 albedo, vec3 wp, vec3 n ) {
  return waterThrough( lit, albedo * uWSun * max( n.y, 0.0 ), albedo, wp, n );
}`;

/** Everything a water keeps for its shaders, updated in place so every material sharing them sees the change. */
interface Shared {
  tint: Record<string, IUniform>;
  surface: Record<string, IUniform>;
  /** The open bed as it looks lit, before the water: for what the surface mirrors from below. */
  bed: { value: Color };
  /** The light that falls on the bed, before any colour of its own. */
  bedLight: { value: Color };
  /** What stands on the bed, seen from above (`Water.mirror`), and where: x0, z0, width, depth. */
  mirror: { value: Texture };
  mirrorArea: { value: Vector4 };
}

// ---------------------------------------------------------------- water

export function water(o: WaterOptions): Water {
  const { own, mode, level, palette } = o;
  const quality = o.quality ?? ((): Quality => 'high');
  const area = o.area;
  const group = new Group();
  group.name = `water (${mode})`;
  const deep = new Color(palette.deep);
  const blue = palette.under !== undefined ? new Color(palette.under) : new Color(palette.deep).lerp(new Color(0x48c4e4), 0.35);
  const train = waves(mode === 'sea' ? o.swell : undefined);
  const caustic = own.add(causticTexture());
  const ripple = own.add(rippleTexture());
  const map = mode === 'sea' ? seaMap(o.depth, area) : null;
  if (map) own.add(map.texture);
  // Still water with a salt crust: where its edge is, so the crust can grow as a rim round it.
  const rim = mode === 'still' && o.crust ? own.add(seaMap(o.depth, area, 256, RIM_RANGE).texture) : own.add(blank());
  // Clear still water over a pale bed shows the net of light too, fainter than the sea's.
  const net = mode === 'sea' ? 1 : mode === 'still' && (palette.body ?? 0) < 0.3 ? Math.min(0.2 + palette.ripple * 1.6, 0.6) : 0;

  const shared: Shared = {
    tint: {
      uWLevel: { value: level }, uWUnder: { value: 0 }, uWHaze: { value: palette.haze }, uWCaustics: { value: mode === 'sea' ? 1 : 0 },
      uWTime: { value: 0 }, uWCrust: { value: o.crust ?? (mode === 'sea' ? 0.12 : 0.001) },
      uWAbsorb: { value: new Vector3(...palette.absorb) }, uWDeep: { value: new Color() }, uWSun: { value: new Color() },
      uWFoam: { value: new Color(palette.foam) }, uWCaustic: { value: caustic }, uWCausticMean: { value: caustic.userData.minMean as number },
      uWBlue: { value: new Color() }, uWDim: { value: 1 },
      uWRim: { value: rim }, uWRimArea: { value: new Vector4(area.x0, area.z0, area.x1 - area.x0, area.z1 - area.z0) },
    },
    surface: {},
    bed: { value: new Color() },
    bedLight: { value: new Color() },
    mirror: { value: own.add(blank()) },
    mirrorArea: { value: new Vector4(0, 0, 1, 1) },
  };
  const floorAlbedo = new Color(palette.floor ?? 0xd8ccb0);
  const glsl = TINT_GLSL;
  const tint = { uniforms: shared.tint, glsl };

  const depthAt = (x: number, z: number): number => Math.max(0, o.depth(x, z));
  const surfaceY = (x: number, z: number, t: number): number => {
    if (mode !== 'sea') return level;
    const s = shoal(depthAt(x, z));
    if (s === 0) return level;
    let h = 0;
    for (let i = 0; i < 3; i++) h += train.a[i] * Math.sin(train.k[i].x * x + train.k[i].y * z - train.w[i] * t + train.phase[i]);
    return level + h * s;
  };
  const medium = (x: number, z: number, now: Medium = 'ground'): Medium => nextMedium(o.depth(x, z), !!o.alwaysSwim?.(x, z), now);

  const edgeKind = mode === 'still' && o.crust ? 'salt' : mode === 'sea' ? 'wet' : 'none';
  const under = <M extends Material>(m: M): M => {
    const made = patch(m, 'water', edgeKind, (shader) => {
      Object.assign(shader.uniforms, shared.tint);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;')
        .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
          vec4 waterWorld = vec4( transformed, 1.0 );
          #ifdef USE_BATCHING
            waterWorld = batchingMatrix * waterWorld;
          #endif
          #ifdef USE_INSTANCING
            waterWorld = instanceMatrix * waterWorld;
          #endif
          vWaterWorld = ( modelMatrix * waterWorld ).xyz;`);
      const defines = `${edgeKind !== 'none' ? '#define WATER_EDGE\n' : ''}${edgeKind === 'salt' ? '#define WATER_SALT\n' : ''}`;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vWaterWorld;\n${defines}${glsl}`)
        .replace('#include <opaque_fragment>', /* glsl */ `
          outgoingLight = waterThrough( outgoingLight, reflectedLight.directDiffuse, diffuseColor.rgb, vWaterWorld, inverseTransformDirection( normal, viewMatrix ) );
          #include <opaque_fragment>`);
    });
    return own.add(made);
  };

  // Bodies: the same look through the water, no bed's edge, and the wavering of what is seen through a moving surface.
  const bodies = new Map<Material, Material>();
  const bodyOf = (m: Material): Material => {
    let made = bodies.get(m);
    if (!made) {
      made = patch(m, 'water-body', 'v1', (shader) => {
        Object.assign(shader.uniforms, shared.tint);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;\nuniform float uWLevel, uWTime, uWUnder;')
          .replace('#include <project_vertex>', /* glsl */ `
            {
              // Seen from above, what is under the surface wavers: a centimetre or so, more the deeper it is.
              vec4 wb = vec4( transformed, 1.0 );
              #ifdef USE_INSTANCING
                wb = instanceMatrix * wb;
              #endif
              wb = modelMatrix * wb;
              float sunk = clamp( ( uWLevel - wb.y ) / 0.5, 0.0, 1.0 ) * ( 1.0 - uWUnder );
              vec2 waver = vec2( sin( uWTime * 2.3 + wb.y * 17.0 + wb.z * 5.0 ), cos( uWTime * 1.9 + wb.y * 13.0 + wb.x * 5.0 ) ) * 0.014 * sunk;
              // The same shift for every vertex at a height, in world space, taken back into the body's own.
              transformed += ( inverse( modelMatrix ) * vec4( waver.x, 0.0, waver.y, 0.0 ) ).xyz;
              vWaterWorld = wb.xyz + vec3( waver.x, 0.0, waver.y );
            }
            #include <project_vertex>`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vWaterWorld;\n${glsl}`)
          .replace('#include <opaque_fragment>', /* glsl */ `
            {
              // Wet a hand's width over the water line: darker, and the line itself a touch darker still.
              float over = vWaterWorld.y - uWLevel;
              float wet = ( 1.0 - smoothstep( 0.02, 0.11, over ) ) * step( 0.0, over );
              outgoingLight *= 1.0 - 0.22 * wet - 0.12 * ( 1.0 - smoothstep( 0.0, 0.015, abs( over ) ) );
              outgoingLight = waterThrough( outgoingLight, reflectedLight.directDiffuse, diffuseColor.rgb, vWaterWorld, inverseTransformDirection( normal, viewMatrix ) );
            }
            #include <opaque_fragment>`);
      });
      bodies.set(m, own.add(made));
    }
    return made;
  };
  const body = (root: Object3D): (() => void) => {
    const was: { mesh: Mesh; material: Material | Material[] }[] = [];
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const m = mesh.material;
      // Only what is lit as a solid thing: a breath of points or a glass lens is left as it is.
      const fits = (x: Material): boolean => (x as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial === true && !x.transparent;
      if (Array.isArray(m) ? !m.every(fits) : !fits(m)) return;
      was.push({ mesh, material: m });
      mesh.material = Array.isArray(m) ? m.map(bodyOf) : bodyOf(m);
    });
    return () => { for (const w of was.splice(0)) w.mesh.material = w.material; };
  };

  const view: WaterView = { under: false, below: 0 };
  const scratch = new Color();
  const parts: { update(now: number, camera: Vector3): void }[] = [];

  if (o.bed) group.add(bedMesh(o, under(o.bed.material), own));

  if (mode === 'sea') {
    const sea = seaSurface(o, map!.texture, ripple, train, shared, own);
    group.add(...sea.meshes);
    parts.push(sea);
  } else if (mode === 'still') {
    const still = stillSurface(o, ripple, shared, own);
    group.add(still.mesh);
    parts.push(still);
    if (o.floes) {
      const ice = o.floes.material ? patch(o.floes.material, 'floes', 0, () => undefined) : new MeshStandardMaterial({ roughness: 0.55, envMapIntensity: 0.8 });
      ice.vertexColors = true;
      const f = floes(o, o.floes, under(own.add(ice)), own);
      group.add(f.mesh);
      parts.push(f);
    }
  } else {
    const flow = flowSurface(o, ripple, shared, own);
    group.add(flow.mesh);
    parts.push(flow);
  }
  // The place's lamps, mirrored in the water as long broken streaks.
  const streaks = lampStreaks(o, ripple, shared, own);
  group.add(streaks.mesh);
  parts.push(streaks);

  const update = (_dt: number, now: number, camera: Vector3): void => {
    const t = shared.tint;
    t.uWTime.value = now;
    // How much light there is to scatter: the sun's or the moon's colour times how high it stands, plus the sky's own.
    const light = AIR.uLightColor.value;
    const sunUp = Math.max(AIR.uLight.value.y, 0);
    const sky = (AIR.uZenith.value.r + AIR.uZenith.value.g + AIR.uZenith.value.b + AIR.uHorizon.value.r + AIR.uHorizon.value.g + AIR.uHorizon.value.b) / 6;
    const lum = (light.r + light.g + light.b) / 3;
    const amount = Math.min(lum * (0.08 + 0.32 * Math.sqrt(sunUp)) + sky * 0.9, 2.2);
    (t.uWDeep.value as Color).copy(deep).multiplyScalar(amount);
    (t.uWBlue.value as Color).copy(blue).multiplyScalar(Math.min(lum * (0.05 + 0.22 * Math.sqrt(sunUp)) + sky * 0.7, 2.2));
    (t.uWSun.value as Color).copy(light).multiplyScalar(0.3 * Math.min(sunUp * 3, 1));
    shared.bedLight.value.copy(AIR.uZenith.value).add(AIR.uHorizon.value).multiplyScalar(0.35).add(scratch.copy(light).multiplyScalar(0.33 * sunUp));
    shared.bed.value.copy(shared.bedLight.value).multiply(floorAlbedo);
    const q = quality();
    // Caustics are the sun's: by moonlight the eye cannot make them out.
    const bright = Math.min(Math.max((lum - 0.6) / 1.6, 0), 1);
    const day = bright * bright * (3 - 2 * bright);
    t.uWCaustics.value = q !== 'low' ? day * net : 0;
    // Under water by night: two fifths of what the land gets (the surface throws most of a low moon back).
    t.uWDim.value = 0.4 + 0.6 * day;
    const top = surfaceY(camera.x, camera.z, now);
    const inside = camera.x > area.x0 && camera.x < area.x1 && camera.z > area.z0 && camera.z < area.z1;
    view.under = mode === 'sea' && camera.y < top - 0.02 && (inside ? depthAt(camera.x, camera.z) > 0 : true);
    view.below = view.under ? top - camera.y : 0;
    t.uWUnder.value = view.under ? 1 : 0;
    for (const p of parts) p.update(now, camera);
  };

  const mirror = mode === 'sea' ? (picture: Texture, where: Rect): void => {
    shared.mirror.value = picture;
    shared.mirrorArea.value.set(where.x0, where.z0, where.x1 - where.x0, where.z1 - where.z0);
  } : undefined;
  return { mode, level, group, depthAt, surfaceY, medium, under, body, tint, view, update, ...(mirror ? { mirror } : {}) };
}

// ---------------------------------------------------------------- the bed

function bedMesh(o: WaterOptions, material: Material, own: Disposables): Mesh {
  const cell = o.bed?.cell ?? 1;
  const { x0, x1, z0, z1 } = o.area;
  const nx = Math.max(2, Math.round((x1 - x0) / cell));
  const nz = Math.max(2, Math.round((z1 - z0) / cell));
  const g = own.add(new PlaneGeometry(x1 - x0, z1 - z0, nx, nz).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2));
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    p.setY(i, o.level - o.depth(p.getX(i), p.getZ(i)));
    // Textures are measured in metres.
    uv.setXY(i, p.getX(i), -p.getZ(i));
  }
  g.computeVertexNormals();
  const mesh = new Mesh(g, material);
  mesh.receiveShadow = true;
  mesh.name = 'water bed';
  return mesh;
}

// ---------------------------------------------------------------- the sea

/** A square grid round the origin whose cells grow from `fine` metres in the middle to reach `reach` at the edge. */
function spreadGrid(half: number, fine: number, reach: number): BufferGeometry {
  // Index s from 0 to half maps to fine * s + b * s^4: even near the eye, very coarse toward the horizon.
  const b = (reach - fine * half) / half ** 4;
  const at = (s: number): number => Math.sign(s) * (fine * Math.abs(s) + b * Math.abs(s) ** 4);
  const n = half * 2 + 1;
  const pos = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pos.set([at(i - half), 0, at(j - half)], (j * n + i) * 3);
  const index: number[] = [];
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i;
    index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
  }
  // How big the cells are at each point, so the swell can be left off where they are too big to carry it.
  const size = (s: number): number => fine + 4 * b * Math.abs(s) ** 3;
  const cell = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) cell[j * n + i] = Math.max(size(i - half), size(j - half));
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('cell', new BufferAttribute(cell, 1));
  g.setIndex(index);
  return g;
}

function seaSurface(o: WaterOptions, depthMap: DataTexture, ripple: DataTexture, train: Waves, shared: Shared, own: Disposables): { meshes: Mesh[]; update(now: number, camera: Vector3): void } {
  const reach = o.reach ?? 8000;
  const fine = 1;
  const { x0, x1, z0, z1 } = o.area;
  const uniforms = {
    ...AIR,
    ...shared.tint,
    uDepthMap: { value: depthMap },
    uRipple: { value: ripple },
    uArea: { value: new Vector3(x0, z0, 0) },
    uAreaSize: { value: new Vector2(x1 - x0, z1 - z0) },
    uRippleAmount: { value: o.palette.ripple },
    uWBed: shared.bed, uWBedLight: shared.bedLight, uMirror: shared.mirror, uMirrorArea: shared.mirrorArea,
    uWaveK: { value: train.k }, uWaveW: { value: train.w }, uWaveA: { value: train.a }, uWavePh: { value: train.phase },
  };
  Object.assign(shared.surface, uniforms);
  const AREA = /* glsl */ `
    uniform sampler2D uDepthMap;
    uniform vec3 uArea;
    uniform vec2 uAreaSize;
    // Red: depth / ${DEEPEST}; green: signed distance to the edge; blue: breaking.
    vec4 seaAt( vec2 p ) { return texture2D( uDepthMap, ( p - uArea.xy ) / uAreaSize ); }`;
  const material = own.add(new ShaderMaterial({
    uniforms,
    fog: false,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    // Premultiplied: the shader says how much of what lies beneath still shows (1 - alpha) and adds its own light.
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    vertexShader: /* glsl */ `
      uniform float uWTime;
      ${AREA}
      ${SWELL_GLSL}
      attribute float cell;
      varying vec3 vWorld;
      varying vec4 vSea;
      varying float vDist;
      void main() {
        // The camera's far plane, read back from its projection.
        float far = projectionMatrix[3][2] / ( projectionMatrix[2][2] + 1.0 );
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vec4 sea = seaAt( w.xz );
        float d = sea.r * ${DEEPEST.toFixed(1)};
        // Each train of waves is carried only where the grid has five cells or more to its length:
        // on bigger cells a wave becomes a row of teeth along the horizon. Its light and shade
        // stay (the slope is worked out again for every pixel).
        float lift = 0.0;
        for ( int i = 0; i < 3; i++ ) {
          float carried = 1.0 - smoothstep( 0.1, 0.2, cell * length( uWaveK[i] ) / 6.2832 );
          lift += uWaveA[i] * sin( dot( uWaveK[i], w.xz ) - uWaveW[i] * uWTime + uWavePh[i] ) * carried;
        }
        w.y += lift * shoal( d );
        vWorld = w.xyz;
        vSea = sea;
        // The sea runs on to the true horizon, kilometres away: points past the far plane are drawn
        // along the same line of sight just inside it, so it is the sea, not the sky, that meets the sky.
        vec3 ray = w.xyz - cameraPosition;
        vDist = length( ray );
        w.xyz = cameraPosition + ray * min( 1.0, far * 0.96 / vDist );
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      ${FOG_GLSL}
      ${TINT_GLSL}
      ${AREA}
      ${SWELL_GLSL}
      uniform sampler2D uRipple, uMirror;
      uniform float uRippleAmount;
      uniform vec3 uWBed, uWBedLight;
      uniform vec4 uMirrorArea;
      varying vec3 vWorld;
      varying vec4 vSea;
      varying float vDist;
      vec2 ripple( vec2 p ) { return texture2D( uRipple, p ).rg * 2.0 - 1.0; }
      void main() {
        float shore = ( vSea.g * 2.0 - 1.0 ) * ${SHORE_RANGE.toFixed(1)};
        if ( shore < -0.8 ) discard;
        float depth = vSea.r * ${DEEPEST.toFixed(1)};
        vec3 toEye = cameraPosition - vWorld;
        float dist = vDist;
        vec3 v = normalize( toEye );
        vec2 w = vWorld.xz;
        // Ripples fade with distance so the far sea does not shimmer; they are flatter in the
        // shallows, and the breeze lies in patches: rougher water and smooth slicks.
        float detail = 1.0 / ( 1.0 + dist * 0.012 );
        float patches = 0.55 + 0.9 * noiseW( w * 0.017 + vec2( uWTime * 0.006, uWTime * 0.004 ) );
        float calm = uRippleAmount * ( 0.4 + 0.6 * smoothstep( 0.0, 3.0, depth ) ) * patches;
        vec2 s = ( ripple( w * 0.31 + vec2( uWTime * 0.05, uWTime * 0.031 ) ) * 0.09 * detail * detail
               + ripple( w * 0.13 + vec2( uWTime * 0.03, uWTime * 0.017 ) ) * 0.13 * detail
               + ripple( vec2( w.y, -w.x ) * 0.051 + vec2( -uWTime * 0.011, uWTime * 0.016 ) ) * 0.12 * ( 0.35 + 0.65 * detail )
               + ripple( w * 0.011 + uWTime * 0.002 ) * 0.03 ) * calm;
        // The swell's own slope, for every pixel, out to where it is too small to see.
        vec2 slope = swell( w, uWTime ).yz * shoal( depth ) * ( 1.0 - smoothstep( 250.0, 500.0, dist ) );
        vec3 n = normalize( vec3( -s.x - slope.x, 1.0, -s.y - slope.y ) );
        bool below = !gl_FrontFacing;
        vec3 c;
        float a;
        if ( !below ) {
          vec3 r = reflect( -v, n );
          // Small waves too small to draw still tilt the water toward the eye and the sky above it:
          // far water is never the flat mirror of the horizon a single normal would make it.
          r.y = max( abs( r.y ), 0.22 * uRippleAmount );
          float fres = 0.02 + 0.98 * pow( 1.0 - max( dot( n, v ), 0.3 * uRippleAmount ), 5.0 );
          vec3 sky = skyBase( r );
          // Glitter: a sharp highlight on every ripple that faces the sun, and a fainter scatter of
          // sparks from the bright sky round it.
          vec3 h = normalize( uLight + v );
          float nh = max( dot( n, h ), 0.0 );
          float spark = pow( noiseW( w * 9.0 + vec2( uWTime * 1.3, -uWTime ) ), 6.0 ) * detail;
          vec3 spec = uLightColor * ( pow( nh, 1400.0 ) * 40.0 + pow( nh, 160.0 ) * 0.5 + pow( nh, 24.0 ) * spark * 1.5 ) * step( 0.0, uLight.y );
          // Foam: a lacy fringe at the water's edge, small waves riding in, white water where the
          // swell breaks on the reef, and the odd white cap out deep where the wind has fetch.
          float lace = noiseW( w * 2.3 + vec2( uWTime * 0.31, -uWTime * 0.2 ) ) * noiseW( w * 0.7 - uWTime * 0.08 );
          float edge = smoothstep( 1.1, 0.0, shore ) * smoothstep( -0.8, 0.1, shore ) * ( 0.3 + 1.5 * lace );
          float wave = fract( shore * 0.38 - uWTime * 0.13 + noiseW( w * 0.09 ) * 1.5 );
          float runIn = smoothstep( 0.0, 0.04, wave ) * smoothstep( 0.12, 0.04, wave ) * smoothstep( 4.0, 0.6, shore ) * ( 0.15 + 1.2 * lace );
          float surge = 0.5 + 0.5 * sin( vWorld.z * 0.05 + uWTime * 0.7 + noiseW( w * 0.05 ) * 4.0 );
          // Over the reef's edge: flecks of white where a surge breaks, in patches that come and
          // go, never one white streak lying along the drop-off.
          float reef = vSea.b * smoothstep( 0.2, 0.5, lace ) * smoothstep( 0.55, 0.95, surge ) * smoothstep( 0.45, 0.7, noiseW( w * 0.045 + vec2( uWTime * 0.02, 0.0 ) ) ) * 0.7;
          // (Drawn out along the shore and seen from the beach, the caps over the drop-off ran together
          // into one white streak lying on the sea: they are rounder now, fewer, and gone by 180 m,
          // where a cap is smaller than a pixel is tall.)
          vec2 capAt = vec2( w.x * 0.5, w.y * 0.42 ) + vec2( uWTime * 0.07, -uWTime * 0.02 );
          float life = max( sin( uWTime * 0.7 + hashW( floor( capAt * 0.25 ) ) * 6.28 ), 0.0 );
          float cap = smoothstep( 0.76, 0.9, noiseW( capAt ) * noiseW( capAt * 2.7 + 7.0 ) * 1.9 * life ) * smoothstep( 6.0, 12.0, depth ) * uRippleAmount * lace * ( 1.0 - smoothstep( 70.0, 180.0, dist ) );
          float foam = clamp( edge + runIn + reef + cap * 0.8 - 0.1, 0.0, 1.0 ) * ( 1.0 - fogAmount( dist, uFogDensity ) );
          vec3 foamColor = uWFoam * ( dot( uHorizon + uZenith, vec3( 0.22 ) ) + uLightColor * 0.2 * max( uLight.y + 0.1, 0.0 ) + 0.02 );
          c = sky * fres + spec;
          a = fres;
          c = mix( c, foamColor, foam );
          a = mix( a, 1.0, foam );
          // Far out, where nothing under it is drawn, the sea is its own deep colour: fully opaque.
          float far = smoothstep( 250.0, 600.0, dist );
          c = mix( c, mix( waterHaze( v, 0.0 ), sky, fres ), far );
          a = mix( a, 1.0, far );
          float fog = fogAmount( dist, uFogDensity );
          c = mix( c, uFog * a, fog );
        } else {
          // From below. Inside a cone of 49 degrees round the vertical the look leaves the water
          // and finds the sky, squeezed into a bright round window that wavers with the waves;
          // past it the surface is a mirror of the water and the bed below it.
          vec3 up = -v;
          // Seen from below the small waves are steep lenses: tilt them more.
          n = normalize( vec3( n.x * 1.5, 1.0, n.z * 1.5 ) );
          vec3 bent = refract( up, -n, 1.33 );
          float leaves = step( 1e-4, dot( bent, bent ) );
          float cosOut = max( dot( bent, n ), 0.0 );
          float F = mix( 1.0, 0.02 + 0.98 * pow( 1.0 - cosOut, 5.0 ), leaves );
          vec3 out_ = normalize( bent + vec3( 0.0, 1e-4, 0.0 ) );
          vec3 sky = skyBase( out_ ) * 2.2 + uLightColor * ( pow( max( dot( out_, uLight ), 0.0 ), 400.0 ) * 6.0 + pow( max( dot( out_, uLight ), 0.0 ), 20.0 ) * 0.25 ) * step( 0.0, uLight.y );
          // Past the window the surface is a mirror, and a restless one: every ripple tilts it, so
          // the bed it shows (sand with the net of light on it, the reef's heads in their colours)
          // is pulled about in long wavering bands, brighter where a wave leans toward the sun.
          vec3 mirror = reflect( up, n );
          mirror.y = min( mirror.y, -0.07 );
          mirror = normalize( mirror );
          float eyeDepth = max( uWLevel - cameraPosition.y, 0.0 );
          vec3 ext = uWAbsorb * vec3( 0.3, 0.8, 1.0 ) + uWHaze * 0.6;
          // Where the mirrored look meets the bed: once with the depth here, once more with the depth there.
          vec2 hit = w + mirror.xz * ( depth / -mirror.y );
          float bedDepth = seaAt( hit ).r * ${DEEPEST.toFixed(1)};
          float toBed = min( bedDepth / -mirror.y, 90.0 );
          hit = w + mirror.xz * toBed;
          vec2 mk = ( hit - uMirrorArea.xy ) / uMirrorArea.zw;
          vec4 there = texture2D( uMirror, mk ) * step( 0.0, mk.x ) * step( mk.x, 1.0 ) * step( 0.0, mk.y ) * step( mk.y, 1.0 );
          float net = 1.0 + ( waterCaustic( hit ) - 1.0 ) * 0.8 * exp( -bedDepth * 0.16 ) * uWCaustics;
          vec3 bed = mix( uWBed, there.rgb * uWBedLight * 1.15, there.a ) * net * uWDim;
          vec3 tb = exp( -ext * toBed ) * exp( -uWAbsorb * vec3( 0.3, 0.8, 1.0 ) * bedDepth );
          vec3 mirrored = bed * tb + waterHaze( -mirror, eyeDepth ) * ( 1.0 - exp( -ext * toBed ) );
          // Light in the mirror itself: a wave tilted toward the sun is bright, one tilted away dull.
          float lean = dot( n.xz, normalize( uLight.xz + 1e-4 ) );
          float shimmer = noiseW( w * 2.6 + vec2( uWTime * 0.4, -uWTime * 0.3 ) );
          mirrored *= 0.8 + 0.25 * shimmer + 2.2 * max( lean, 0.0 ) * step( 0.0, uLight.y );
          // Just outside the window's rim the sky's light still leaks along the surface.
          mirrored += skyBase( vec3( up.x, 0.05, up.z ) ) * uWDim * 0.35 * smoothstep( 0.62, 0.74, up.y ) * ( 1.0 - leaves );
          c = mix( sky, mirrored, F );
          vec3 t = exp( -ext * dist );
          c = c * t + waterHaze( v, eyeDepth ) * ( 1.0 - t );
          a = 1.0;
        }
        gl_FragColor = vec4( c, a );
      }`,
  }));
  const surface = new Mesh(own.add(spreadGrid(128, fine, reach)), material);
  surface.name = 'sea';
  surface.frustumCulled = false;
  // After everything opaque and the sky dome (3), before glows.
  surface.renderOrder = 4;

  // The sea's floor wherever no bed is drawn: under the open sea, and past the area, where it
  // carries on at the depth of the area's edge (pale sand turning blue), so the lagoon does not
  // end in a line. Inside the area it lies a little under the place's own bed. Like the surface
  // it reaches the horizon, drawn just inside the far plane, so a low look through the surface
  // over deep water always ends on water and never on the sky behind.
  const floorMat = own.add(new ShaderMaterial({
    uniforms: { ...shared.tint, uWBed: shared.bed, uDepthMap: { value: depthMap }, uArea: uniforms.uArea, uAreaSize: uniforms.uAreaSize },
    vertexShader: /* glsl */ `
      uniform float uWLevel;
      ${AREA}
      varying vec3 vWorld;
      varying float vDepth;
      void main() {
        float far = projectionMatrix[3][2] / ( projectionMatrix[2][2] + 1.0 );
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vec2 k = ( w.xz - uArea.xy ) / uAreaSize;
        bool inside = k.x > 0.0 && k.y > 0.0 && k.x < 1.0 && k.y < 1.0;
        float d = seaAt( w.xz ).r * ${DEEPEST.toFixed(1)};
        // Past the area's deep edge the open sea goes on down out of sight.
        float open = smoothstep( ${(DEEPEST - 1.5).toFixed(1)}, ${(DEEPEST - 0.5).toFixed(1)}, d );
        vDepth = inside ? d : mix( d, 60.0, open );
        w.y = uWLevel - ( inside ? d + 0.7 : vDepth );
        vWorld = w.xyz;
        vec3 ray = w.xyz - cameraPosition;
        w.xyz = cameraPosition + ray * min( 1.0, far * 0.97 / length( ray ) );
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${TINT_GLSL}
      uniform vec3 uWBed;
      varying vec3 vWorld;
      varying float vDepth;
      void main() {
        if ( vDepth < 0.05 ) discard;
        gl_FragColor = vec4( waterThrough( uWBed, uWBed * 0.6, uWBed, vWorld, vec3( 0.0, 1.0, 0.0 ) ), 1.0 );
      }`,
  }));
  const floor = new Mesh(own.add(spreadGrid(48, 3, reach)), floorMat);
  floor.name = 'sea floor';
  floor.frustumCulled = false;

  // Under the surface: a shell round the eye in the colour of open water in every direction,
  // so no look between the floor and the surface ever reaches the sky behind them.
  const veilMat = own.add(new ShaderMaterial({
    uniforms: shared.tint,
    side: BackSide,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = ( modelMatrix * vec4( position, 0.0 ) ).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); gl_Position.z = gl_Position.w * 0.99998; }`,
    fragmentShader: /* glsl */ `
      ${TINT_GLSL}
      varying vec3 vDir;
      void main() { gl_FragColor = vec4( waterHaze( -normalize( vDir ), max( uWLevel - cameraPosition.y, 0.0 ) ), 1.0 ); }`,
  }));
  const veil = new Mesh(own.add(new SphereGeometry(1, 24, 12)), veilMat);
  veil.name = 'under water';
  veil.frustumCulled = false;
  // Before the sky dome, so the dome's depth test finds the veil already there.
  veil.renderOrder = 2;
  veil.visible = false;

  const shafts = lightShafts(shared, depthMap, o.area, own);

  const step = fine;
  const update = (now: number, camera: Vector3): void => {
    surface.position.set(Math.round(camera.x / step) * step, o.level, Math.round(camera.z / step) * step);
    floor.position.set(Math.round(camera.x / 3) * 3, 0, Math.round(camera.z / 3) * 3);
    veil.position.copy(camera);
    veil.scale.setScalar(200);
    const under = (shared.tint.uWUnder.value as number) > 0.5;
    veil.visible = under;
    shafts.update(now, camera, under && (o.quality?.() ?? 'high') === 'high');
  };
  return { meshes: [surface, floor, veil, shafts.mesh], update };
}

/**
 * Light shafts under the surface: long thin sheets hanging from the surface along the refracted
 * sun, round the eye, drifting and flickering with the waves above. One draw, only under water
 * at "Best".
 */
function lightShafts(shared: Shared, depthMap: DataTexture, area: Rect, own: Disposables): { mesh: Mesh; update(now: number, camera: Vector3, on: boolean): void } {
  const count = 96;
  const quad = own.add(new PlaneGeometry(1, 1).translate(0, -0.5, 0));
  const g = own.add(new InstancedBufferGeometry());
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('uv', quad.attributes.uv);
  const seeds = new Float32Array(count * 4);
  const r = random(7);
  for (let i = 0; i < count; i++) seeds.set([r() * 2 - 1, r() * 2 - 1, 0.25 + Math.pow(r(), 2) * 1.1, r() * 100], i * 4);
  g.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));
  g.instanceCount = count;
  const m = own.add(new ShaderMaterial({
    uniforms: {
      ...shared.tint, uLight: AIR.uLight, uCentre: { value: new Vector3() }, uDepthMap: { value: depthMap },
      uArea: { value: new Vector2(area.x0, area.z0) }, uAreaSize: { value: new Vector2(area.x1 - area.x0, area.z1 - area.z0) },
    },
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform vec3 uLight, uCentre;
      uniform float uWLevel, uWTime;
      uniform sampler2D uDepthMap;
      uniform vec2 uArea, uAreaSize;
      varying vec2 vUv;
      varying float vFade;
      varying float vSeed;
      varying float vLen;
      void main() {
        vUv = uv;
        vSeed = seed.w;
        // Sunlight bends toward the vertical as it enters the water.
        vec3 sun = normalize( uLight );
        vec3 down = -normalize( vec3( sun.x / 1.33, max( sun.y, 0.25 ), sun.z / 1.33 ) );
        // Spread over a disc round the eye, drifting slowly with the waves.
        vec2 at = uCentre.xz + seed.xy * 14.0 + vec2( sin( uWTime * 0.05 + seed.w ), cos( uWTime * 0.04 + seed.w * 1.3 ) ) * 1.5;
        float depth = texture2D( uDepthMap, ( at - uArea ) / uAreaSize ).r * ${DEEPEST.toFixed(1)};
        vec3 top = vec3( at.x, uWLevel, at.y );
        vec3 side = normalize( cross( down, cameraPosition - top ) );
        // As long as the water is deep, and no more than 18 m: over the lagoon's sand there is nothing to see.
        vLen = clamp( depth * 1.2, 0.0, 18.0 );
        vec3 p = top + side * position.x * seed.z + down * ( -position.y ) * vLen;
        vFade = ( 1.0 - smoothstep( 5.0, 15.0, length( at - cameraPosition.xz ) ) ) * smoothstep( 3.0, 6.0, depth );
        gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform float uWTime;
      uniform vec3 uWSun, uWDeep;
      varying vec2 vUv;
      varying float vFade;
      varying float vSeed;
      varying float vLen;
      void main() {
        if ( vFade < 0.01 ) discard;
        float across = exp( -pow( ( vUv.x - 0.5 ) * 4.0, 2.0 ) );
        // Faint just under the surface, strongest a few metres down, fading into the deep.
        float down = ( 1.0 - vUv.y ) * vLen;
        float along = smoothstep( 0.0, 2.0, down ) * exp( -down * 0.16 );
        float flicker = 0.45 + 0.55 * sin( uWTime * ( 0.7 + fract( vSeed ) * 0.9 ) + vSeed * 7.0 );
        // The light under water has already lost its red.
        vec3 tint = uWSun * vec3( 0.25, 0.75, 1.0 ) + uWDeep * 0.6;
        gl_FragColor = vec4( tint * across * along * flicker * vFade * 0.03, 1.0 );
      }`,
  }));
  const mesh = new Mesh(g, m);
  mesh.name = 'light shafts';
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  mesh.visible = false;
  return {
    mesh,
    update: (_now, camera, on) => {
      mesh.visible = on;
      (m.uniforms.uCentre.value as Vector3).copy(camera);
    },
  };
}

// ---------------------------------------------------------------- lamps in the water

/**
 * Every lit lamp of the place (the shared lamp list) seen in the water: a long, broken streak
 * running from under the lamp toward the eye, as small waves tilt bits of the surface to
 * mirror it from far nearer and further than a flat mirror would. One instanced quad per lamp
 * lies on the water round where the mirror image would be; its pixels test the real rippled
 * surface against the lamp, so only the streak itself costs anything. Nothing by day.
 */
function lampStreaks(o: WaterOptions, ripple: DataTexture, shared: Shared, own: Disposables): { mesh: Mesh; update(now: number, camera: Vector3): void } {
  const quad = own.add(new PlaneGeometry(1, 2).rotateX(-Math.PI / 2));
  const g = own.add(new InstancedBufferGeometry());
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  g.instanceCount = 0;
  const m = own.add(new ShaderMaterial({
    uniforms: {
      ...shared.tint, uLampData: LAMPS.uLampData, uLampCount: LAMPS.uLampCount, uLampOn: LAMPS.uLampOn,
      uRipple: { value: ripple }, uRippleAmount: { value: o.palette.ripple }, uFogDensity: AIR.uFogDensity,
    },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform sampler2D uLampData;
      uniform float uLampCount, uLampOn, uWLevel, uRippleAmount;
      varying vec3 vWorld;
      varying vec3 vLamp;
      varying vec3 vColour;
      void main() {
        float u = ( float( gl_InstanceID ) + 0.5 ) / uLampCount;
        vec4 lamp = texture2D( uLampData, vec2( u, 0.25 ) );
        vColour = texture2D( uLampData, vec2( u, 0.75 ) ).rgb;
        vLamp = lamp.xyz;
        float h = lamp.y - uWLevel;
        float he = cameraPosition.y - uWLevel;
        if ( uLampOn <= 0.0 || h <= 0.05 || he <= 0.02 ) { gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); return; }
        // Where a still mirror would show it, and the way from the eye toward it across the water.
        vec2 at = mix( cameraPosition.xz, lamp.xz, he / ( he + h ) );
        vec2 toward = lamp.xz - cameraPosition.xz;
        float across = length( toward );
        vec2 dir = across > 1e-3 ? toward / across : vec2( 0.0, 1.0 );
        vec2 side = vec2( -dir.y, dir.x );
        float near = distance( cameraPosition.xz, at );
        float far = distance( lamp.xz, at );
        // Rough water carries the streak further each way.
        float k = 0.25 + 0.9 * uRippleAmount;
        float along = position.z < 0.0 ? -position.z * min( near * k, near * 0.9 ) : -position.z * ( far * k + 1.0 );
        float wide = 0.25 + near * 0.025 + h * 0.04;
        vec3 w = vec3( at.x + dir.x * along + side.x * position.x * wide, uWLevel + 0.02, at.y + dir.y * along + side.y * position.x * wide );
        vWorld = w;
        gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uRipple;
      uniform float uRippleAmount, uLampOn, uWTime, uFogDensity;
      varying vec3 vWorld;
      varying vec3 vLamp;
      varying vec3 vColour;
      vec2 ripple( vec2 p ) { return texture2D( uRipple, p ).rg * 2.0 - 1.0; }
      void main() {
        vec3 toEye = cameraPosition - vWorld;
        float dist = length( toEye );
        vec3 v = toEye / dist;
        vec2 w = vWorld.xz;
        vec2 s = ( ripple( w * 0.21 + vec2( uWTime * 0.012, uWTime * 0.007 ) ) * 0.12
                 + ripple( vec2( w.y, -w.x ) * 0.07 - uWTime * 0.005 ) * 0.08
                 + ripple( w * 0.55 + vec2( -uWTime * 0.03, uWTime * 0.02 ) ) * 0.05 ) * ( 0.4 + uRippleAmount );
        vec3 n = normalize( vec3( -s.x, 1.0, -s.y ) );
        vec3 r = reflect( -v, n );
        vec3 l = normalize( vLamp - vWorld );
        // Apart in height the waves spread the image a long way, side to side hardly at all.
        float up = r.y - l.y;
        vec2 rh = normalize( r.xz + 1e-5 );
        vec2 lh = normalize( l.xz + 1e-5 );
        float aside = rh.x * lh.y - rh.y * lh.x;
        float sv = 0.02 + 0.09 * uRippleAmount;
        float sh = 0.004 + 0.006 * uRippleAmount;
        // Only water between the eye and the lamp can mirror it: looking away from a lamp, the
        // mirrored look runs straight away from it, which is "in line" too, but the wrong way.
        float streak = exp( -up * up / ( sv * sv ) - aside * aside / ( sh * sh ) ) * smoothstep( 0.0, 0.3, dot( rh, lh ) );
        float fres = 0.02 + 0.98 * pow( 1.0 - max( dot( n, v ), 0.0 ), 5.0 );
        float lampDist = length( vLamp - vWorld );
        vec3 c = vColour * streak * ( 0.25 + fres ) * 0.35 / ( 1.0 + lampDist * 0.03 ) * uLampOn;
        float fog = 1.0 - exp( -pow( uFogDensity * dist, 2.0 ) );
        gl_FragColor = vec4( c * ( 1.0 - fog ), 1.0 );
      }`,
  }));
  const mesh = new Mesh(g, m);
  mesh.name = 'lamps in the water';
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return {
    mesh,
    update: () => {
      // Whether they are lit is the shader's to read: some places switch them on only while drawing.
      const loaded = LAMPS.uLampData.value !== null;
      g.instanceCount = loaded ? Math.round(LAMPS.uLampCount.value) : 0;
      mesh.visible = loaded;
    },
  };
}

// ---------------------------------------------------------------- still water

function stillSurface(o: WaterOptions, ripple: DataTexture, shared: Shared, own: Disposables): { mesh: Group; update(now: number, camera: Vector3): void } {
  const { x0, x1, z0, z1 } = o.area;
  const material = own.add(surfaceMaterial(o, ripple, shared, false));
  const group = new Group();
  const mesh = new Mesh(own.add(new PlaneGeometry(x1 - x0, z1 - z0, 1, 1).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, o.level, (z0 + z1) / 2)), material);
  mesh.name = 'still water';
  mesh.renderOrder = 4;
  group.add(mesh);
  if (!o.bed) {
    // Water too deep to see the bottom of (a harbour, a canal): something must be under the surface for it to show.
        // Wider than the water: a low look through the surface meets the floor far past the far bank, under the land.
    const floor = new Mesh(own.add(new PlaneGeometry(x1 - x0 + 400, z1 - z0 + 400).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, o.level - 8, (z0 + z1) / 2)), own.add(new ShaderMaterial({
      uniforms: shared.tint,
      vertexShader: 'varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `${TINT_GLSL}\nvarying vec3 vWorld; void main() { gl_FragColor = vec4( waterLight( vec3( 0.0 ), vec3( 0.0 ), vWorld, vec3( 0.0, 1.0, 0.0 ) ), 1.0 ); }`,
    })));
    floor.name = 'still water floor';
    group.add(floor);
  }
  return { mesh: group, update: () => undefined };
}

/** The surface of still and running water: sky in it, a little glitter, and for thick water its own colour. */
function surfaceMaterial(o: WaterOptions, ripple: DataTexture, shared: Shared, running: boolean): ShaderMaterial {
  const body = o.palette.body ?? 0;
  return new ShaderMaterial({
    uniforms: { ...AIR, ...shared.tint, uRipple: { value: ripple }, uRippleAmount: { value: o.palette.ripple }, uBody: { value: body }, uMirrors: { value: o.palette.mirror ?? 1 } },
    fog: false,
    transparent: true,
    depthWrite: false,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    defines: !running && o.crust ? { STILL_RIM: '' } : {},
    vertexShader: /* glsl */ `
      ${running ? 'attribute vec2 flow; attribute float speed; varying vec2 vFlow; varying float vSpeed;' : ''}
      varying vec3 vWorld;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        ${running ? 'vFlow = flow; vSpeed = speed;' : ''}
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      ${FOG_GLSL}
      ${TINT_GLSL}
      ${running ? 'varying vec2 vFlow; varying float vSpeed;' : ''}
      uniform sampler2D uRipple;
      uniform float uRippleAmount, uBody, uMirrors;
      varying vec3 vWorld;
      varying vec2 vUv;
      vec2 ripple( vec2 p ) { return texture2D( uRipple, p ).rg * 2.0 - 1.0; }
      void main() {
        vec3 toEye = cameraPosition - vWorld;
        float dist = length( toEye );
        vec3 v = toEye / dist;
        vec2 w = vWorld.xz;
        #ifdef STILL_RIM
        // The sheet is one rectangle over the whole area; where this water is not (dry ground,
        // or a hollow that belongs to another water), nothing of it is drawn.
        vec2 rimAt = ( w - uWRimArea.xy ) / uWRimArea.zw;
        float rim = ( texture2D( uWRim, rimAt ).g * 2.0 - 1.0 ) * ${RIM_RANGE.toFixed(1)};
        if ( rim < -0.5 ) discard;
        #endif
        float detail = 1.0 / ( 1.0 + dist * 0.03 );
        ${running ? /* glsl */ `
        // Along the channel the ripples are carried downstream; across it they are squeezed.
        vec2 along = normalize( vFlow + 1e-5 );
        vec2 q = vec2( dot( w, along ), dot( w, vec2( -along.y, along.x ) ) );
        vec2 s0 = ripple( vec2( q.x * 0.35 - uWTime * vSpeed * 0.35, q.y * 0.9 ) ) * 0.25
                + ripple( vec2( q.x * 0.8 - uWTime * vSpeed * 0.8, q.y * 1.7 ) + 0.37 ) * 0.15;
        vec2 s = vec2( s0.x * along.x - s0.y * along.y, s0.x * along.y + s0.y * along.x ) * uRippleAmount;` : /* glsl */ `
        vec2 s = ( ripple( w * 0.21 + vec2( uWTime * 0.012, uWTime * 0.007 ) ) * 0.12 * detail
                 + ripple( vec2( w.y, -w.x ) * 0.07 - uWTime * 0.005 ) * 0.08 ) * uRippleAmount;`}
        vec3 n = normalize( vec3( -s.x, 1.0, -s.y ) );
        vec3 r = reflect( -v, n );
        r.y = abs( r.y );
        // A small clear pool is not the mirror a wide dark water is: its low looks still find the bed.
        float fres = 0.02 + 0.98 * pow( 1.0 - max( dot( n, v ), 0.0 ), 5.0 ) * uMirrors;
        vec3 sky = skyBase( r );
        vec3 h = normalize( uLight + v );
        float nh = max( dot( n, h ), 0.0 );
        vec3 spec = uLightColor * ( pow( nh, 900.0 ) * 18.0 + pow( nh, 90.0 ) * 0.25 * uMirrors ) * step( 0.0, uLight.y );
        // Thick water shows its own colour where it does not mirror the sky.
        vec3 own = waterHaze( v, 0.0 ) * uBody;
        vec3 c = sky * fres + own * ( 1.0 - fres ) + spec;
        float a = fres + uBody * ( 1.0 - fres );
        ${running ? /* glsl */ `
        // Edges of the ribbon fade into the channel's banks; streaks of foam ride the current.
        float side = smoothstep( 0.0, 0.18, vUv.x ) * smoothstep( 1.0, 0.82, vUv.x );
        float streak = smoothstep( 0.62, 0.9, noiseW( vec2( q.x * 0.9 - uWTime * vSpeed * 0.9, q.y * 5.0 ) ) ) * 0.5
                     + ( 1.0 - smoothstep( 0.0, 0.12, min( vUv.x, 1.0 - vUv.x ) ) ) * 0.35;
        vec3 foamColor = uWFoam * ( uHorizon * 0.3 + uLightColor * 0.12 * max( uLight.y + 0.2, 0.0 ) + uZenith * 0.25 );
        c = mix( c, foamColor, streak * 0.6 );
        a = mix( a, 1.0, streak * 0.6 );
        c *= side; a *= side;` : ''}
        #ifdef STILL_RIM
        {
          // Salt at the water line: a white shelf of crystals grown out from the edge over the
          // brine, a hand to two hands wide, ragged on its inner side.
          float ragged = noiseW( w * 1.3 ) * 0.6 + noiseW( w * 4.7 ) * 0.4;
          float lumps = noiseW( w * 23.0 ) * 0.55 + noiseW( w * 61.0 ) * 0.45;
          float shelf = smoothstep( 0.4, 0.62, ( 1.0 - smoothstep( 0.12, 0.3 + 0.65 * ragged, rim ) ) * ( 0.72 + 0.5 * lumps ) );
          float flash = pow( noiseW( w * 90.0 ), 16.0 ) * 6.0 * step( 0.0, uLight.y );
          vec3 salt = uWFoam * ( dot( uHorizon + uZenith, vec3( 0.2 ) ) + uLightColor * 0.2 * max( uLight.y + 0.1, 0.0 ) + 0.02 ) * ( 0.78 + 0.3 * lumps ) + uLightColor * flash * 0.1;
          c = mix( c, salt, shelf );
          a = mix( a, 1.0, shelf );
        }
        #endif
        float fog = fogAmount( dist, uFogDensity );
        c = mix( c, uFog * a, fog );
        gl_FragColor = vec4( c, a );
      }`,
  });
}

// ---------------------------------------------------------------- broken ice

/** A random outline for one floe: an angular plate `size` across with straight broken edges, in its own frame. */
function outline(r: () => number, size: number): Point[] {
  const n = 5 + Math.floor(r() * 5);
  const pts: Point[] = [];
  const squash = 0.5 + r() * 0.5;
  // Uneven gaps between corners and uneven reach to each: plates break along straight lines.
  const steps = Array.from({ length: n }, () => 0.5 + r());
  const total = steps.reduce((a, b) => a + b, 0);
  let a = r() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const rad = (size / 2) * (0.55 + r() * 0.45);
    pts.push({ x: Math.cos(a) * rad, z: Math.sin(a) * rad * squash });
    a += (steps[i] / total) * Math.PI * 2;
  }
  // Each straight break is itself ragged: a point or two along it, knocked in or out a little.
  const out: Point[] = [];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % n];
    out.push(p);
    const len = Math.hypot(q.x - p.x, q.z - p.z);
    const cuts = len > size * 0.25 ? 2 : 1;
    for (let c = 1; c <= cuts; c++) {
      const f = (c + (r() - 0.5) * 0.4) / (cuts + 1);
      const jag = (r() - 0.5) * 0.16 * len;
      out.push({ x: p.x + (q.x - p.x) * f + ((q.z - p.z) / len) * jag, z: p.z + (q.z - p.z) * f - ((q.x - p.x) / len) * jag });
    }
  });
  return out;
}

/**
 * Broken ice on black water: flat slabs, white with old snow on top, green-blue glass at the
 * broken edges, drifting with the current and nudging apart. One mesh whose points are moved
 * on the CPU (a few thousand points), so every floe has its own outline and there is one draw.
 */
function floes(o: WaterOptions, f: Floes, material: Material, own: Disposables): { mesh: Mesh; update(now: number, camera: Vector3): void } {
  const r = random(f.seed);
  const { x0, x1, z0, z1 } = o.area;
  type Floe = { shape: Point[]; x: number; z: number; yaw: number; spin: number; size: number; thick: number; phase: number; first: number; count: number };
  const list: Floe[] = [];
  const place = (fl: Pick<Floe, 'x' | 'z'>): void => {
    for (let k = 0; k < 40; k++) {
      fl.x = x0 + r() * (x1 - x0);
      fl.z = z0 + r() * (z1 - z0);
      if (o.depth(fl.x, fl.z) > 0.8) return;
    }
  };
  // Positions, normals and colours of every floe at rest, in its own frame; moved each frame.
  const base: number[] = [];
  const normal: number[] = [];
  const colour: number[] = [];
  const index: number[] = [];
  const snow = new Color(0xf2f5f7);
  const old = new Color(0xc9d3d8);
  const wet = new Color(0x8fa6ad);
  const edge = new Color(0x9cc6cc);
  const under = new Color(0x2a5560);
  const tone = new Color();
  for (let i = 0; i < f.count; i++) {
    // Many small pieces, a few big plates.
    const size = f.size[0] + Math.pow(r(), 2.6) * (f.size[1] - f.size[0]);
    const shape = outline(r, size);
    const thick = 0.14 + Math.min(size, 4) * 0.05;
    const fl: Floe = { shape, x: 0, z: 0, yaw: r() * Math.PI * 2, spin: (r() - 0.5) * 0.02, size, thick, phase: r() * 10, first: base.length / 3, count: 0 };
    place(fl);
    const n = shape.length;
    const start = base.length / 3;
    // Ice floats with about a fifth of its thickness above the water; snow lies on that.
    const top = thick * 0.22;
    const snowDepth = Math.min(0.03 + r() * 0.07, size * 0.04);
    // Top: a cushion of old snow, rounded down to a wet grey rim where the water washes over the edge.
    tone.lerpColors(old, snow, 0.4 + r() * 0.6);
    base.push(0, top + snowDepth, 0); normal.push(0, 1, 0); colour.push(tone.r, tone.g, tone.b);
    const reach = size / 2;
    for (const p of shape) {
      const k = 0.72 + r() * 0.14;
      const nx = (p.x / reach) * 0.5;
      const nz = (p.z / reach) * 0.5;
      const l = Math.hypot(nx, 1, nz);
      base.push(p.x * k, top + snowDepth * (0.6 + r() * 0.3), p.z * k); normal.push(nx / l, 1 / l, nz / l); colour.push(tone.r * 0.96, tone.g * 0.97, tone.b * 0.99);
    }
    for (const p of shape) {
      const nx = (p.x / reach) * 1.2;
      const nz = (p.z / reach) * 1.2;
      const l = Math.hypot(nx, 1, nz);
      base.push(p.x, top - 0.005, p.z); normal.push(nx / l, 1 / l, nz / l); colour.push(wet.r, wet.g, wet.b);
    }
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      index.push(start, start + 1 + k1, start + 1 + k);
      const ia = start + 1 + k;
      const ib = start + 1 + k1;
      const oa = start + 1 + n + k;
      const ob = start + 1 + n + k1;
      index.push(ia, ib, oa, oa, ib, ob);
    }
    // Sides: broken glassy edges, lighter at the waterline.
    const side = base.length / 3;
    for (let k = 0; k < n; k++) {
      const p = shape[k];
      const q = shape[(k + 1) % n];
      const nx = q.z - p.z;
      const nz = -(q.x - p.x);
      const l = Math.hypot(nx, nz) || 1;
      for (const [pt, y, c] of [[p, top - 0.01, edge], [q, top - 0.01, edge], [p, -thick * 0.6, under], [q, -thick * 0.6, under]] as const) {
        base.push(pt.x, y, pt.z);
        normal.push(nx / l, 0.15, nz / l);
        colour.push(c.r, c.g, c.b);
      }
      const b = side + k * 4;
      index.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
    fl.count = base.length / 3 - start;
    list.push(fl);
  }
  const g = own.add(new BufferGeometry());
  const pos = new Float32Array(base.length);
  const nor = new Float32Array(normal.length);
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3));
  // Texture coordinates in metres in each floe's own frame, offset per floe so no two look alike.
  const uvs = new Float32Array((base.length / 3) * 2);
  for (const fl of list) for (let k = 0; k < fl.count; k++) {
    const i = fl.first + k;
    uvs[i * 2] = base[i * 3] + fl.phase * 7.3;
    uvs[i * 2 + 1] = base[i * 3 + 2] + base[i * 3 + 1] + fl.phase * 3.1;
  }
  g.setAttribute('uv', new BufferAttribute(uvs, 2));
  g.setIndex(index);
  const mesh = new Mesh(g, material);
  mesh.name = 'ice floes';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  let last = 0;
  // Who can touch whom: every floe against every other was 176,000 tests a frame for 420 of them.
  // All drift with one current and a push moves a floe millimetres, so the floes within reach
  // plus NEAR_SLACK metres are listed (in the order of `list`, so the pushes add up exactly as
  // they did) and the lists are made again once a second, or at once when a floe is put back upstream.
  const NEAR_SLACK = 1.5;
  const NEAR_FRAMES = 60;
  const near: Floe[][] = list.map(() => []);
  let listed = 0;
  const neighbours = (): void => {
    list.forEach((a, i) => {
      const out = near[i];
      out.length = 0;
      for (const b of list) {
        if (b === a) continue;
        const reach = (a.size + b.size) * 0.36 + NEAR_SLACK;
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        if (dx * dx + dz * dz < reach * reach) out.push(b);
      }
    });
    listed = NEAR_FRAMES;
  };
  const update = (now: number): void => {
    const dt = Math.min(Math.max(now - last, 0), 0.1);
    last = now;
    if (listed-- <= 0) neighbours();
    for (let at = 0; at < list.length; at++) {
      const a = list[at];
      a.x += f.current[0] * dt;
      a.z += f.current[1] * dt;
      a.yaw += a.spin * dt;
      // Floes push each other apart a little; they never pile up.
      for (const b of near[at]) {
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const need = (a.size + b.size) * 0.36;
        const d2 = dx * dx + dz * dz;
        if (d2 < need * need && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (need - d) * 0.5 * Math.min(dt * 2, 1);
          a.x += (dx / d) * push;
          a.z += (dz / d) * push;
        }
      }
      // Out of the water or the area: back in upstream.
      if (a.x < x0 || a.x > x1 || a.z < z0 || a.z > z1 || o.depth(a.x, a.z) < 0.4) {
        place(a);
        listed = 0;
      }
      const [s, c] = [Math.sin(a.yaw), Math.cos(a.yaw)];
      const bob = Math.sin(now * 0.7 + a.phase) * 0.012;
      const tilt = Math.sin(now * 0.5 + a.phase * 1.7) * 0.012;
      for (let k = 0; k < a.count; k++) {
        const i = (a.first + k) * 3;
        const bx = base[i];
        const by = base[i + 1];
        const bz = base[i + 2];
        pos[i] = a.x + bx * c - bz * s;
        pos[i + 1] = o.level + by + bob + bx * tilt;
        pos[i + 2] = a.z + bx * s + bz * c;
        nor[i] = normal[i] * c - normal[i + 2] * s;
        nor[i + 1] = normal[i + 1];
        nor[i + 2] = normal[i] * s + normal[i + 2] * c;
      }
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.normal.needsUpdate = true;
  };
  update(0);
  return { mesh, update: (now) => update(now) };
}

// ---------------------------------------------------------------- running water

function flowSurface(o: WaterOptions, ripple: DataTexture, shared: Shared, own: Disposables): { mesh: Mesh; update(now: number, camera: Vector3): void } {
  const pos: number[] = [];
  const uv: number[] = [];
  const flow: number[] = [];
  const speed: number[] = [];
  const index: number[] = [];
  for (const ch of o.channels ?? []) {
    // Even steps of about half a metre along the channel, so bends are smooth.
    const pts: (Point & { y: number })[] = [];
    for (let i = 0; i < ch.points.length - 1; i++) {
      const a = ch.points[i];
      const b = ch.points[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5));
      for (let k = 0; k < n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    }
    pts.push(ch.points[ch.points.length - 1]);
    let run = 0;
    const first = pos.length / 3;
    pts.forEach((p, i) => {
      const q = pts[Math.min(i + 1, pts.length - 1)];
      const b = pts[Math.max(i - 1, 0)];
      let dx = q.x - b.x;
      let dz = q.z - b.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      if (i > 0) run += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
      const half = ch.width / 2;
      pos.push(p.x + dz * half, p.y, p.z - dx * half, p.x - dz * half, p.y, p.z + dx * half);
      uv.push(0, run, 1, run);
      flow.push(dx, dz, dx, dz);
      speed.push(ch.speed, ch.speed);
      if (i > 0) {
        const a = first + (i - 1) * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
  }
  const g = own.add(new BufferGeometry());
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('flow', new BufferAttribute(new Float32Array(flow), 2));
  g.setAttribute('speed', new BufferAttribute(new Float32Array(speed), 1));
  g.setIndex(index);
  g.computeBoundingSphere();
  const mesh = new Mesh(g, own.add(surfaceMaterial(o, ripple, shared, true)));
  mesh.name = 'running water';
  mesh.renderOrder = 4;
  return { mesh, update: () => undefined };
}

// ---------------------------------------------------------------- helpers

/** A small seeded generator (mulberry32): the same water every time for the same seed. */
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
