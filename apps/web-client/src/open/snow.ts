import {
  BufferAttribute, BufferGeometry, Color, CylinderGeometry, DepthTexture, Float32BufferAttribute, MeshBasicMaterial, MeshStandardMaterial,
  NormalBlending, OrthographicCamera, Points, ShaderMaterial, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget,
  NearestFilter, type Object3D, type Scene, type Texture, type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Kit } from '../world/kit';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AIR, FOG_GLSL } from '../places/town-sky-dome';
import { LAMPS } from '../places/town-sky-lamps';
import type { Quality, Stage } from '../render/stage';
import type { WetGround } from '../render/wet-ground';
import type { Disposables } from './dispose';
import { patch } from './patch';
import { GROUND_GLSL, TRAIL_GLSL, type Trail } from './trail';
import type { Point, Rect } from './types';

/**
 * Winter: snow that lies, snow that falls, caps and banks, breath, and rink ice.
 *
 * Lying snow is a material patch: white where a surface faces up, thinning by world noise and
 * under whatever hangs over it (eaves, arcades, a bridge), lying in soft swells and drifted
 * against walls, with footprints from the trail sunk into it, a soft blue in the shade (the
 * sky's own light) and single crystals that glint close by as the eye moves. Given a kit, two
 * photographs add the grain of real snow near the eye and the floor of trodden paths. Caps and banks are real geometry so they stand
 * proud of roofs, sills, boats and kerbs. Falling snow is one draw of points lit by the lamps.
 */

/** What every part of the snow needs from the place. */
export interface SnowContext {
  stage: Stage;
  own: Disposables;
  /** Given, the snow is laid with the photographs (`snow_02`, `snow_01`); see `Snow.photos`. */
  kit?: Pick<Kit, 'texture'>;
}

/** How one surface takes the snow. Everything that changes the GLSL is in `key` below. */
export interface LyingOptions {
  /** How much lies on it, 0 none to 1 a full cover; changeable later through `cover(m, v)`. */
  cover?: number;
  /** How much world noise breaks the edge into drifts and bare patches, 0..1. */
  drift?: number;
  /** Grey grit from the street, 0 clean to 1 a plough bank. */
  dirt?: number;
  /** Depth of a footprint, metres; 0 leaves no prints. Only read when the snow has a trail. */
  prints?: number;
  /**
   * How much snow keeps to the dark recesses of the surface's own picture, 0..1: the joints
   * between setts of a street that has been cleared and gritted, the grooves of a deck.
   */
  joints?: number;
  /**
   * How much people have trodden it, 0..1: down the middle of a lane between walls (not at
   * their foot), and along paths across open ground, the snow is pressed to slush and worn
   * through to wet stone. Default 1 on paving (`joints` over 0), else 0. Needs `mask` for the lanes.
   */
  trodden?: number;
}

/** Points and lamps for shaders that are not lit by three (flakes, breath). */
const LAMP_POINT_GLSL = /* glsl */ `
uniform sampler2D uLampCells, uLampData;
uniform vec4 uLampGrid;
uniform float uLampCount, uLampOn;
// Light reaching a speck of snow or a breath of mist at wp from the four lamps of its square.
// Specks scatter forward: one between the eye and a lamp shines far more than one beside it.
vec3 ogLamps( vec3 wp, vec3 toEye ) {
  vec3 sum = vec3( 0.0 );
  if ( uLampOn <= 0.0 ) return sum;
  vec2 cuv = ( wp.xz - uLampGrid.xy ) / uLampGrid.zw;
  if ( cuv.x < 0.0 || cuv.y < 0.0 || cuv.x > 1.0 || cuv.y > 1.0 ) return sum;
  vec4 ids = texture2D( uLampCells, cuv );
  for ( int k = 0; k < 4; k++ ) {
    float id = ids[ k ];
    if ( id < 0.0 ) break;
    float u = ( id + 0.5 ) / uLampCount;
    vec4 a = texture2D( uLampData, vec2( u, 0.25 ) );
    vec3 col = texture2D( uLampData, vec2( u, 0.75 ) ).rgb;
    vec3 l = a.xyz - wp;
    float d2 = dot( l, l );
    float fade = clamp( 1.0 - d2 * d2 / ( a.w * a.w * a.w * a.w ), 0.0, 1.0 );
    float phase = 0.3 + 2.2 * pow( max( dot( l * inversesqrt( d2 ), -toEye ), 0.0 ), 8.0 );
    sum += col * fade * fade / max( d2, 0.5 ) * phase;
  }
  return sum * uLampOn;
}
`;

/** The eaves mask and the switches every snow material shares. */
const SNOW_DECLARE = /* glsl */ `
uniform float uSnowOn, uSnowCover, uSnowDirt, uSnowTopOn, uSnowPhoto;
uniform sampler2D uSnowTop, uSnowGrain, uSnowGrainN, uSnowTrod;
uniform vec4 uSnowTopArea;
uniform vec2 uSnowTopY;
// Height of the highest thing over p, from the picture taken from above at load; very low outside it.
float snowRoof( vec2 p ) {
  vec2 uv = ( p - uSnowTopArea.xy ) / uSnowTopArea.zw;
  if ( uSnowTopOn < 0.5 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 ) return -1e4;
  return uSnowTopY.x - texture2D( uSnowTop, uv ).r * uSnowTopY.y;
}
// 1 where something hangs over wp: under eaves, arcades and bridges no snow lies.
// Four taps a little apart soften the line, and thin the snow at the foot of a wall as it really is.
float snowSheltered( vec3 wp ) {
  float s = 0.0;
  s += smoothstep( 0.3, 0.9, snowRoof( wp.xz + vec2( 0.3, 0.1 ) ) - wp.y );
  s += smoothstep( 0.3, 0.9, snowRoof( wp.xz + vec2( -0.1, 0.3 ) ) - wp.y );
  s += smoothstep( 0.3, 0.9, snowRoof( wp.xz + vec2( -0.3, -0.1 ) ) - wp.y );
  s += smoothstep( 0.3, 0.9, snowRoof( wp.xz + vec2( 0.1, -0.3 ) ) - wp.y );
  return s * 0.25;
}
// Snow blown against whatever stands within a couple of metres (a wall, a kerb stone, a trunk):
// how much stands there, and which way the drift climbs toward it.
vec3 snowDrift( vec3 wp ) {
  if ( uSnowTopOn < 0.5 ) return vec3( 0.0 );
  vec2 toward = vec2( 0.0 );
  float most = 0.0;
  for ( int k = 0; k < 6; k++ ) {
    float a = float( k ) * 1.0472;
    vec2 d = vec2( cos( a ), sin( a ) );
    float tall = smoothstep( 0.4, 1.6, snowRoof( wp.xz + d * 1.7 ) - wp.y ) * ( 1.0 - smoothstep( 0.3, 0.9, snowRoof( wp.xz ) - wp.y ) );
    toward += d * tall;
    most = max( most, tall );
  }
  return vec3( toward, most );
}
// How much stands within r metres round wp (a wall, a kerb stone, a boat), from the picture above.
float snowNear( vec3 wp, float r ) {
  if ( uSnowTopOn < 0.5 ) return 0.0;
  float m = 0.0;
  for ( int k = 0; k < 6; k++ ) {
    float a = float( k ) * 1.0472 + 0.5;
    m = max( m, smoothstep( 0.4, 1.4, snowRoof( wp.xz + vec2( cos( a ), sin( a ) ) * r ) - wp.y ) );
  }
  return m;
}
// Paths trodden across open snow: long wandering lines about a metre wide, as people cut across a park.
float snowPaths( vec2 p ) {
  vec2 w = p * 0.03 + vec2( ogNoise( p * 0.019 ), ogNoise( p * 0.019 + 7.3 ) ) * 1.6;
  float a = abs( ogNoise( w ) - 0.5 );
  float b = abs( ogNoise( w * 1.7 + 4.1 ) - 0.5 );
  // Wider where people spread out, narrower where they kept to one line.
  float wide = 0.6 + 0.8 * ogNoise( p * 0.08 + 1.7 );
  return max( 1.0 - smoothstep( 0.006 * wide, 0.03 * wide, a ), ( 1.0 - smoothstep( 0.005 * wide, 0.024 * wide, b ) ) * 0.75 );
}
`;

const f3 = (v: number): string => v.toFixed(3);

/** The GLSL of one snow material, and the key that names everything written into it. */
export function snowShader(o: { solid: boolean; drift: number; prints: number; trail: boolean; joints?: number; trodden?: number }): { key: string; apply(s: WebGLProgramParametersWithUniforms): void } {
  const prints = o.trail && o.prints > 0;
  const joints = o.joints ?? 0;
  const trodden = Math.max(0, Math.min(1, o.trodden ?? 0));
  const key = `snow:${o.solid ? 'solid' : 'lying'}:drift=${f3(o.drift)}:prints=${prints ? f3(o.prints) : 'off'}:joints=${f3(joints)}${trodden > 0 ? `:trodden=${f3(trodden)}` : ''}`;
  return {
    key,
    apply(s) {
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${GROUND_GLSL}\n${SNOW_DECLARE}\n${prints ? TRAIL_GLSL : ''}`)
        .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
          vec3 snWp = ogWorld( -vViewPosition );
          vec3 snWn = normalize( ogWorldDir( normalize( vNormal ) ) );
          float snN1 = ogFbm( snWp.xz * 0.21 + snWp.y * 0.13 );
          float snN2 = ogNoise( snWp.xz * 2.3 + snWp.y );
          float snDist = length( snWp - cameraPosition );
          // The lie of the snow: soft swells a few metres to a few tens of metres across, the
          // hollows between them a little greyer (they see less sky).
          float snSwell = ogNoise( snWp.xz * 0.045 + 3.0 ) * 0.55 + ogNoise( snWp.xz * 0.13 ) * 0.3 + ogNoise( snWp.xz * 0.37 + 9.0 ) * 0.15;
          vec3 snDr = snowDrift( snWp );
          ${o.solid ? `float snK = 1.0;
          ${trodden > 0 ? `// Paths trodden across open snow, packed and pitted, clear of whatever stands about.
          float snTrod = snowPaths( snWp.xz ) * ( 1.0 - snowNear( snWp, 3.0 ) );
          snTrod = smoothstep( 0.15, 0.8, snTrod + ( snN2 - 0.5 ) * 0.5 + ( snN1 - 0.5 ) * 0.3 ) * ${f3(trodden)};` : 'float snTrod = 0.0;'}
          float snWet = 0.0;` : `
          // Up-facing, broken by drifts, and as much as the cover allows; never on a wall.
          float snF = ( snWn.y - 0.6 ) * 1.5 + ( snN1 - 0.5 ) * ${f3(o.drift * 1.2)} + ( snN2 - 0.5 ) * 0.22 + uSnowCover * 2.4 - 1.4;
          ${trodden > 0 ? `// Where people walk: down the middle of a lane between walls, and along paths across
          // open ground, the snow is pressed to slush and worn through to wet stone, ragged at the
          // edges. At the foot of walls and kerbs it is left lying, thickest.
          float snWide = snowNear( snWp, 4.5 );
          float snFoot = 0.5 * ( snowNear( snWp, 0.9 ) + snowNear( snWp, 1.7 ) );
          float snTrod = max( ( 1.0 - snFoot ) * snWide, snowPaths( snWp.xz ) * ( 1.0 - snWide ) );
          float snRag = ( ogNoise( snWp.xz * 0.9 ) - 0.5 ) * 0.7 + ( ogNoise( snWp.xz * 3.7 + 5.0 ) - 0.5 ) * 0.35;
          snTrod = clamp( snTrod + ( snN1 - 0.5 ) * 0.6 + ( snN2 - 0.5 ) * 0.25 + snRag, 0.0, 1.0 ) * ${f3(trodden)};
          snF -= snTrod * 2.0;
          // Kicked and shovelled against the wall's foot, in a ragged bank.
          snF += snowNear( snWp, 0.6 ) * ( 0.35 + snRag ) * ${f3(trodden)};` : 'float snTrod = 0.0;'}
          ${joints > 0 ? `// Snow fills the hollows first: the surface's own occlusion picture says where they are
          // (the red channel of the photo sets' arm map), else how dark its colour is.
          #ifdef USE_AOMAP
            float snHollow = 1.0 - texture2D( aoMap, vAoMapUv ).r;
          #else
            float snHollow = 1.0 - clamp( dot( diffuseColor.rgb, vec3( 0.3, 0.55, 0.15 ) ) / max( dot( diffuse, vec3( 0.3, 0.55, 0.15 ) ), 0.02 ) * 2.5, 0.0, 1.0 );
          #endif
          snF += smoothstep( 0.04, 0.3, snHollow ) * ${f3(joints * 1.6)};` : ''}
          float snK = smoothstep( 0.0, 0.1, snF ) * smoothstep( 0.3, 0.6, snWn.y ) * uSnowOn;
          snK *= 1.0 - snowSheltered( snWp );
          // Stone the snow has gone from, round it and where it is trodden, is wet: darker, and glossy.
          float snWet = ${trodden > 0 ? `( 1.0 - snK ) * clamp( uSnowCover * 4.0, 0.0, 1.0 ) * ( 0.3 + 0.7 * snTrod ) * uSnowOn * smoothstep( 0.3, 0.6, snWn.y )` : '0.0'};`}
          ${prints ? 'vec4 snT = trailSample( snWp.xz );' : 'vec4 snT = vec4( 0.0 );'}
          float snM = clamp( snT.x, 0.0, 1.0 ) * snK;
          // Clean snow is nearly white; warm in the sun and blue in the shade by the light it gets, not by its own colour.
          vec3 snAlb = vec3( 0.86, 0.875, 0.9 ) * ( 0.96 + 0.05 * snN2 ) * ( 0.82 + 0.28 * snSwell );
          // Fresh snow heaped against a wall is the cleanest and brightest there is.
          snAlb *= 1.0 + 0.05 * snDr.z;
          if ( uSnowPhoto > 0.5 && snDist < 30.0 ) {
            // The photograph's own unevenness close by (its grains, the odd needle or twig), toned right down.
            float ph = dot( texture2D( uSnowGrain, snWp.xz / 2.4 ).rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) / 0.38;
            snAlb *= mix( 1.0, clamp( ph, 0.75, 1.15 ), 0.45 * ( 1.0 - smoothstep( 10.0, 30.0, snDist ) ) * ( 1.0 - uSnowDirt ) );
          }
          // Grit and exhaust: plough banks go grey-brown, darkest where the noise gathers it.
          snAlb = mix( snAlb, vec3( 0.2, 0.19, 0.17 ) * ( 0.7 + 0.6 * snN2 ), clamp( uSnowDirt * ( 0.7 + 1.2 * ( snN1 - 0.5 ) + 0.4 * ( snN2 - 0.5 ) ), 0.0, 1.0 ) );
          // and specks of grit, a few centimetres apart.
          snAlb *= 1.0 - uSnowDirt * 0.55 * step( 0.82, ogHash( floor( snWp.xz * 38.0 + snWp.y * 17.0 ) ) );
          // Trodden snow is packed: greyer, and its bottom in its own shade. The rim round it is fresh and fluffed.
          snAlb *= 1.0 - 0.2 * snM;
          snAlb *= 1.0 + 0.06 * clamp( snT.w * 3.0, 0.0, 1.0 ) * snK;
          // Trodden snow left on a path: packed, greyer, grit worked into it.
          snAlb = mix( snAlb, snAlb * vec3( 0.88, 0.87, 0.85 ), clamp( snTrod, 0.0, 1.0 ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, snAlb, snK );
          diffuseColor.rgb *= 1.0 - 0.32 * snWet;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix( roughnessFactor, mix( 0.78, 0.52, max( snM, snTrod * 0.6 ) ), snK );
          roughnessFactor = mix( roughnessFactor, 0.36, snWet * 0.7 );`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor *= 1.0 - snK;`)
        .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
          {
            // Snow smooths away the cobbles under it; what is left is its own soft wind-blown relief.
            vec3 flat_ = normalize( vNormal );
            normal = normalize( mix( normal, flat_, snK ) );
            // Broad soft drifts a few metres across, and a finer crust; both shallow, since a low
            // sun shows every slope of snow and steeper would read as water.
            vec2 q1 = snWp.xz * 0.28, q2 = snWp.xz * 3.1;
            float a0 = ogNoise( q1 ), ax = ogNoise( q1 + vec2( 0.02, 0.0 ) ), az = ogNoise( q1 + vec2( 0.0, 0.02 ) );
            float c0 = ogNoise( q2 ), cx = ogNoise( q2 + vec2( 0.05, 0.0 ) ), cz = ogNoise( q2 + vec2( 0.0, 0.05 ) );
            // The swells: a long soft rise and fall, the kind a low sun picks out across a park.
            vec2 q0 = snWp.xz * 0.045 + 3.0;
            float b0 = ogNoise( q0 ), bx = ogNoise( q0 + vec2( 0.02, 0.0 ) ), bz = ogNoise( q0 + vec2( 0.0, 0.02 ) );
            vec2 q3 = snWp.xz * 0.13;
            float e0 = ogNoise( q3 ), ex = ogNoise( q3 + vec2( 0.02, 0.0 ) ), ez = ogNoise( q3 + vec2( 0.0, 0.02 ) );
            vec2 relief = ( vec2( ax - a0, az - a0 ) * 0.9 + vec2( cx - c0, cz - c0 ) * 0.3 + vec2( bx - b0, bz - b0 ) * 4.4 + vec2( ex - e0, ez - e0 ) * 2.0 ) * snK;
            // A drift climbs toward what it lies against.
            relief += snDr.xy * 0.22 * snK;
            // Wind ripples a hand or two apart, bending as the wind eddied, faded out before they
            // could shimmer; a trodden path is pitted instead.
            {
              vec2 wd = vec2( 0.8, 0.6 );
              float near_ = 1.0 - smoothstep( 6.0, 24.0, snDist );
              float ph = dot( snWp.xz, wd ) * 9.0 + ogNoise( snWp.xz * 0.7 ) * 6.0;
              relief += wd * cos( ph ) * 0.1 * near_ * snK * ( 1.0 - snM ) * ( 1.0 - clamp( snTrod, 0.0, 1.0 ) ) * ogNoise( snWp.xz * 0.3 + 2.0 );
              vec2 q4 = snWp.xz * 5.0;
              float p0 = ogNoise( q4 ), px_ = ogNoise( q4 + vec2( 0.05, 0.0 ) ), pz_ = ogNoise( q4 + vec2( 0.0, 0.05 ) );
              relief += vec2( px_ - p0, pz_ - p0 ) * 3.0 * clamp( snTrod, 0.0, 1.0 ) * snK * near_;
            }
            ${prints ? `// A print is a hollow ${o.prints} m deep: its walls face inward and catch the light across.
            relief += -snT.yz * ${f3(o.prints)} * snK;
            // Where it has been trodden down, the photograph of trodden snow gives the packed, lumpy floor.
            if ( uSnowPhoto > 0.5 && snM > 0.02 ) relief += ( texture2D( uSnowTrod, snWp.xz / 1.6 ).xy * 2.0 - 1.0 ) * 0.35 * snM;` : ''}
            if ( uSnowPhoto > 0.5 && snDist < 20.0 ) relief += ( texture2D( uSnowGrainN, snWp.xz / 2.4 ).xy * 2.0 - 1.0 ) * 0.12 * snK * ( 1.0 - snM ) * ( 1.0 - smoothstep( 8.0, 20.0, snDist ) );
            normal = ogTilt( normal, relief );
          }`)
        .replace('#include <opaque_fragment>', /* glsl */ `{
            vec3 eye = normalize( snWp - cameraPosition );
            float px = length( fwidth( snWp ) );
            // Sparkle is a near thing: it goes within a few strides, so a far field never fizzes.
            float g = ogGlint( snWp, eye, 0.016, 0.012, px ) * snK * ( 1.0 - snM ) * ( 1.0 - uSnowDirt * 0.7 ) * ( 1.0 - 0.8 * clamp( snTrod, 0.0, 1.0 ) ) * ( 1.0 - smoothstep( 7.0, 18.0, snDist ) );
            // Each crystal is a tiny mirror throwing back the direct light (sun or lamp) that reaches
            // the snow there: many times brighter than the snow's own diffuse glow.
            vec3 incoming = reflectedLight.directDiffuse / max( diffuseColor.rgb, vec3( 0.05 ) );
            outgoingLight += incoming * g * 9.0;
            // Light that goes into snow comes out again a little further on, tinted blue: the shade
            // of snow is never dead grey.
            outgoingLight += diffuseColor.rgb * reflectedLight.indirectDiffuse * vec3( 0.06, 0.1, 0.16 ) * snK;
          }
          #include <opaque_fragment>`);
    },
  };
}

/**
 * One per winter place. Gives out snow materials that share its switches (quality, the eaves
 * mask, the trail), and makes the falling snow and the breath.
 */
export class Snow {
  readonly uniforms = {
    uSnowOn: { value: 1 },
    uSnowTopOn: { value: 0 },
    uSnowTop: { value: null as DepthTexture | null },
    uSnowTopArea: { value: new Vector4(0, 0, 1, 1) },
    uSnowTopY: { value: new Vector2(0, 1) },
    /** 1 once the photographs have arrived (see `photos`). */
    uSnowPhoto: { value: 0 },
    uSnowGrain: { value: null as Texture | null },
    uSnowGrainN: { value: null as Texture | null },
    uSnowTrod: { value: null as Texture | null },
  };
  private top: WebGLRenderTarget | null = null;
  /** Settles when the photographs asked for through `c.kit` have arrived (at once when there is no kit). */
  readonly ready: Promise<void>;

  constructor(private readonly c: SnowContext, private readonly trail: Trail | null = null) {
    c.own.add(this);
    // The photographs only dress the snow: a kit without them (a test's) or one that fails to
    // fetch them leaves it all shader, and `ready` still settles. `photos` itself does reject.
    this.ready = typeof c.kit?.texture === 'function' ? this.photos(c.kit).catch(() => undefined) : Promise.resolve();
  }

  /**
   * Lay the photographs into every snow material of this place: `snow_02` for the grain of the
   * snow close by and `snow_01` for the floor of trodden snow. Fetched through the place's kit,
   * which frees them with the place.
   */
  async photos(kit: Pick<Kit, 'texture'>): Promise<void> {
    const [grain, grainN, trod] = await Promise.all([kit.texture('snow_02_color', true), kit.texture('snow_02_normal', false), kit.texture('snow_01_normal', false)]);
    this.uniforms.uSnowGrain.value = grain;
    this.uniforms.uSnowGrainN.value = grainN;
    this.uniforms.uSnowTrod.value = trod;
    this.uniforms.uSnowPhoto.value = 1;
  }

  /**
   * Take the picture from above that keeps snow from lying under eaves and arcades. Only
   * `roots` are drawn (the fixed scenery, not people or cars); call it once, after they are built.
   * `area` is the ground it covers; 1024 texels over it.
   */
  mask(scene: Scene, roots: readonly Object3D[], area: Rect, o: { res?: number; top?: number; bottom?: number } = {}): void {
    const res = o.res ?? 1024;
    const top = o.top ?? 80;
    const bottom = o.bottom ?? -20;
    const w = area.x1 - area.x0;
    const d = area.z1 - area.z0;
    const scale = res / Math.max(w, d);
    this.top?.dispose();
    const target = new WebGLRenderTarget(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(d * scale)), { depthBuffer: true });
    target.depthTexture = new DepthTexture(target.width, target.height, UnsignedIntType);
    target.depthTexture.minFilter = target.depthTexture.magFilter = NearestFilter;
    this.top = target;
    // Looking straight down with the screen's up toward -z, so the camera's y is -z: the
    // picture's u runs with +x and v with +z when its bottom edge is z0.
    const cam = new OrthographicCamera(area.x0, area.x1, -area.z1, -area.z0, 0, top - bottom);
    cam.position.set(0, top, 0);
    cam.up.set(0, 0, -1);
    cam.lookAt(0, bottom, 0);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    const r = this.c.stage.renderer;
    const hidden: Object3D[] = [];
    for (const child of scene.children) if (!roots.includes(child) && child.visible) { child.visible = false; hidden.push(child); }
    const override = scene.overrideMaterial;
    const plain = new MeshBasicMaterial({ colorWrite: false });
    scene.overrideMaterial = plain;
    const before = r.getRenderTarget();
    const shadows = r.shadowMap.enabled;
    r.shadowMap.enabled = false;
    try {
      r.setRenderTarget(target);
      r.clear();
      r.render(scene, cam);
    } finally {
      r.setRenderTarget(before);
      r.shadowMap.enabled = shadows;
      scene.overrideMaterial = override;
      for (const h of hidden) h.visible = true;
      plain.dispose();
    }
    this.uniforms.uSnowTop.value = target.depthTexture;
    this.uniforms.uSnowTopArea.value.set(area.x0, area.z0, w, d);
    this.uniforms.uSnowTopY.value.set(top, top - bottom);
    this.uniforms.uSnowTopOn.value = 1;
  }

  /** Snow lying on a surface: a clone of `m` (it may be shared), which is left as it was. */
  lying<M extends MeshStandardMaterial>(m: M, o: LyingOptions = {}): M {
    const shader = snowShader({ solid: false, drift: o.drift ?? 0.6, prints: o.prints ?? 0.07, trail: !!this.trail, joints: o.joints ?? 0, trodden: o.trodden ?? ((o.joints ?? 0) > 0 ? 1 : 0) });
    const own = { uSnowCover: { value: o.cover ?? 1 }, uSnowDirt: { value: o.dirt ?? 0 } };
    const made = patch(m, 'snow', shader.key, (s) => {
      Object.assign(s.uniforms, this.uniforms, own, this.trail?.uniforms ?? {});
      shader.apply(s);
    });
    made.userData.snow = own;
    return made;
  }

  /** Change how much lies on a material made by `lying`, e.g. as the snow comes on in the blue hour. */
  cover(m: MeshStandardMaterial, v: number): void {
    const u = m.userData.snow as { uSnowCover: { value: number } } | undefined;
    if (u) u.uSnowCover.value = v;
  }

  /**
   * Snow through and through, for caps, banks and snowy ground. `dirt` 0.5 and up is a plough
   * bank. `trodden` (default 1; 0 for none) lays paths across it, clear of what stands about.
   */
  material(o: { dirt?: number; prints?: number; trodden?: number } = {}): MeshStandardMaterial {
    const base = new MeshStandardMaterial({ name: 'snow', color: 0xdde4ee, roughness: 0.78, metalness: 0, envMapIntensity: 0.6 });
    const shader = snowShader({ solid: true, drift: 0, prints: o.prints ?? 0.07, trail: !!this.trail, trodden: o.trodden ?? 1 });
    const own = { uSnowCover: { value: 1 }, uSnowDirt: { value: o.dirt ?? 0 } };
    const made = patch(base, 'snow', shader.key, (s) => {
      Object.assign(s.uniforms, this.uniforms, own, this.trail?.uniforms ?? {});
      shader.apply(s);
    });
    base.dispose();
    made.userData.snow = own;
    return made;
  }

  /** Follow the picture's quality: at "Fast" lying snow is left out (caps and banks stay, as they are geometry). */
  setQuality(q: Quality): void {
    this.uniforms.uSnowOn.value = q === 'low' ? 0 : 1;
  }

  dispose(): void {
    this.top?.dispose();
    this.top = null;
    this.uniforms.uSnowTop.value = null;
    this.uniforms.uSnowTopOn.value = 0;
  }
}

// ---------------------------------------------------------------- caps, banks, icicles

/** A small seeded random, so the same cap is made every time. */
function random(seed: number): () => number {
  let s = (Math.floor(seed * 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth value noise in one or two dimensions for the lumps of caps and banks. */
function lumps(seed: number): (x: number, z: number) => number {
  const r = random(seed);
  const table = Float32Array.from({ length: 256 }, r);
  const at = (i: number, j: number): number => table[(i * 31 + j * 17) & 255];
  return (x, z) => {
    const i = Math.floor(x);
    const j = Math.floor(z);
    const fx = x - i;
    const fz = z - j;
    const sx = fx * fx * (3 - 2 * fx);
    const sz = fz * fz * (3 - 2 * fz);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
    return a + (b - a) * sz;
  };
}

export interface CapOptions {
  /** Size of what it lies on, metres: across (x) and back to front (z). */
  w: number;
  d: number;
  /** Thickness in the middle, metres. */
  depth?: number;
  /** How far the cap reaches past the edges and how far it hangs down there. */
  overhang?: number;
  droop?: number;
  /** A cornice over the front edge (+z): snow that has crept over the eaves. */
  lip?: number;
  seed?: number;
}

/**
 * A cap of snow on a flat or sloping top: a pillow, thick in the middle, rounded at the edges,
 * a little lumpy, hanging just over the sides. Local frame: centred on the origin, lying on y = 0.
 */
export function capGeometry(o: CapOptions): BufferGeometry {
  const depth = o.depth ?? Math.min(0.12, Math.min(o.w, o.d) * 0.35);
  const over = o.overhang ?? Math.min(0.05, depth * 0.5);
  const droop = o.droop ?? depth * 0.35;
  const lip = o.lip ?? 0;
  const noise = lumps(o.seed ?? 1);
  const hw = o.w / 2 + over;
  const hd = o.d / 2 + over;
  const nx = Math.max(4, Math.min(80, Math.ceil((o.w + 2 * over) / 0.12)));
  const nz = Math.max(4, Math.min(80, Math.ceil((o.d + 2 * over) / 0.12)));
  // How far in from the edge the cap reaches its full thickness.
  const round = Math.max(depth * 1.6, 0.04);
  const pos: number[] = [];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      // Packed towards the edges, where the shape bends.
      const u = Math.sin((i / nx - 0.5) * Math.PI) * 0.5;
      const v = Math.sin((j / nz - 0.5) * Math.PI) * 0.5;
      const x = u * 2 * hw;
      const z = v * 2 * hd;
      const edge = Math.min(hw - Math.abs(x), hd - Math.abs(z));
      const k = Math.min(1, edge / round);
      // A quarter circle in section: round shoulders, flat top.
      const shoulder = Math.sqrt(Math.max(0, 1 - (1 - k) * (1 - k)));
      const lump = 0.85 + 0.3 * noise(x * 2.2 + 11, z * 2.2 + 5);
      let y = depth * shoulder * lump - droop * (1 - shoulder);
      let zz = z;
      // The cornice: past the front edge the snow reaches further out by `lip` and curls down.
      if (lip > 0 && z > o.d / 2) {
        const t = (z - o.d / 2) / Math.max(over, 1e-3);
        zz = o.d / 2 + t * (over + lip);
        y -= lip * 0.6 * t * t;
      }
      pos.push(x, y, zz);
    }
  }
  const index: number[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i;
    const b = a + 1;
    const c = a + nx + 1;
    const e = c + 1;
    index.push(a, c, b, b, c, e);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Where a cap goes: on a top at `at`, turned `yaw` about up, tilted `pitch` down toward +z (a roof falling to its eaves). */
export interface CapPlace extends CapOptions { at: { x: number; y: number; z: number }; yaw?: number; pitch?: number }

/** Many caps in one geometry in world space, ready for one mesh with `snow.material()`. */
export function capsGeometry(list: readonly CapPlace[]): BufferGeometry {
  const parts = list.map((p, i) => {
    const g = capGeometry({ seed: i + 1, ...p });
    g.rotateX(p.pitch ?? 0);
    g.rotateY(p.yaw ?? 0);
    g.translate(p.at.x, p.at.y, p.at.z);
    return g;
  });
  const merged = parts.length ? mergeGeometries(parts) : new BufferGeometry();
  for (const g of parts) g.dispose();
  return merged;
}

/**
 * A bank of snow pushed up along a line: a plough's ridge at a kerb, a heap by a path. Lumpy,
 * higher and lower along its length, thinning to nothing at its ends. `ground` gives the height
 * it stands on.
 */
export function bankGeometry(points: readonly Point[], o: { width?: number; height?: number; seed?: number; ground?: (x: number, z: number) => number } = {}): BufferGeometry {
  const width = o.width ?? 0.9;
  const height = o.height ?? 0.45;
  const ground = o.ground ?? (() => 0);
  const noise = lumps(o.seed ?? 7);
  const across = 9;
  const step = 0.25;
  // Resample the line at even steps.
  const line: { x: number; z: number; tx: number; tz: number; s: number }[] = [];
  let total = 0;
  for (let i = 0; i + 1 < points.length; i++) total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
  const n = Math.max(2, Math.ceil(total / step));
  let seg = 0;
  let segStart = 0;
  for (let k = 0; k <= n; k++) {
    const s = (k / n) * total;
    while (seg < points.length - 2 && s > segStart + Math.hypot(points[seg + 1].x - points[seg].x, points[seg + 1].z - points[seg].z)) {
      segStart += Math.hypot(points[seg + 1].x - points[seg].x, points[seg + 1].z - points[seg].z);
      seg++;
    }
    const a = points[seg];
    const b = points[Math.min(seg + 1, points.length - 1)];
    const len = Math.max(1e-6, Math.hypot(b.x - a.x, b.z - a.z));
    const t = Math.min(1, (s - segStart) / len);
    line.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx: (b.x - a.x) / len, tz: (b.z - a.z) / len, s });
  }
  const pos: number[] = [];
  for (const p of line) {
    const end = Math.min(1, Math.min(p.s, total - p.s) / Math.min(1.2, total / 2 + 1e-6));
    const taper = Math.sqrt(end);
    const h = height * taper * (0.7 + 0.6 * noise(p.s * 0.8, 3));
    const w = width * (0.75 + 0.5 * noise(p.s * 0.6, 9)) * (0.4 + 0.6 * taper);
    for (let i = 0; i <= across; i++) {
      const a = (i / across) * 2 - 1;
      const ox = -p.tz * a * w / 2;
      const oz = p.tx * a * w / 2;
      const x = p.x + ox;
      const z = p.z + oz;
      // A heap in section, broken into clods.
      // Thrown up by a blade: broken into clods of a hand's size and a foot's, not smoothed.
      const clod = 0.72 + 0.4 * noise(x * 3.1 + 40, z * 3.1) + 0.22 * noise(x * 9.3 + 7, z * 9.3 + 2) - 0.08;
      const shoulder = Math.max(0, 1 - a * a) ** 0.55;
      const y = ground(x, z) + h * shoulder * clod - 0.04;
      pos.push(x, y, z);
    }
  }
  const index: number[] = [];
  for (let k = 0; k < line.length - 1; k++) for (let i = 0; i < across; i++) {
    const a = k * (across + 1) + i;
    const b = a + 1;
    const c = a + across + 1;
    const d = c + 1;
    index.push(a, b, c, b, d, c);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // Faces should look up: flip the winding if the line ran the other way round.
  const nAttr = g.getAttribute('normal') as BufferAttribute;
  let up = 0;
  for (let i = 0; i < nAttr.count; i++) up += nAttr.getY(i);
  if (up < 0) {
    const idx = g.getIndex()!;
    for (let i = 0; i < idx.count; i += 3) { const t = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, t); }
    g.computeVertexNormals();
  }
  return g;
}

/** Icicles hanging from an edge between two points: most short, a few long, none regular. */
export function icicleGeometry(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, o: { perMetre?: number; longest?: number; seed?: number } = {}): BufferGeometry {
  const rnd = random(o.seed ?? 3);
  const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  const n = Math.max(1, Math.round(len * (o.perMetre ?? 5)));
  const longest = o.longest ?? 0.35;
  const parts: BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    if (rnd() < 0.3) continue;
    const t = (i + rnd()) / n;
    const l = longest * (0.15 + 0.85 * rnd() ** 2.5);
    const r = 0.006 + l * 0.07;
    const g = new CylinderGeometry(r, 0.0015, l, 5, 2, true);
    g.translate(0, -l / 2, 0);
    g.translate(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, from.z + (to.z - from.z) * t);
    parts.push(g);
  }
  const merged = parts.length ? mergeGeometries(parts) : new BufferGeometry();
  for (const g of parts) g.dispose();
  return merged;
}

/** Clear ice hanging in the light: icicles, frozen drips. */
export const icicleMaterial = (): MeshStandardMaterial => new MeshStandardMaterial({
  name: 'icicle', color: 0xdbe8f2, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.82, envMapIntensity: 1.3,
});

// ---------------------------------------------------------------- falling snow

export interface FallOptions {
  /** Flakes at "Best" and "Balanced"; "Fast" draws half. */
  count?: number;
  /** Side of the box round the camera flakes wrap in, metres, and its height. */
  box?: number;
  height?: number;
  /** Metres a second a flake falls, on average. */
  fall?: number;
  /** Flake size, metres. */
  size?: number;
  seed?: number;
}

/**
 * Falling snow: one draw of points in a box that wraps round the camera in the vertex shader,
 * swaying, carried by the wind, lit by the sky and by the four nearest lamps (a flake between
 * the eye and a lamp shines), hidden under roofs when the snow has its mask.
 */
export class SnowFall {
  readonly object: Points<BufferGeometry, ShaderMaterial>;
  /** Wind in metres a second, x and z. */
  readonly wind = new Vector2(0.6, 0.25);
  private readonly count: number;
  private readonly size = new Vector2();

  constructor(private readonly c: SnowContext, snow: Snow | null, o: FallOptions = {}) {
    this.count = o.count ?? 10000;
    const box = o.box ?? 22;
    const height = o.height ?? 12;
    const rnd = random(o.seed ?? 5);
    const seed = new Float32Array(this.count * 4);
    for (let i = 0; i < this.count; i++) seed.set([rnd(), rnd(), rnd(), rnd()], i * 4);
    const g = new BufferGeometry();
    // Positions are made in the shader; three needs an attribute of the right length to draw them.
    g.setAttribute('position', new Float32BufferAttribute(new Float32Array(this.count * 3), 3));
    g.setAttribute('aSeed', new Float32BufferAttribute(seed, 4));
    const m = new ShaderMaterial({
      uniforms: {
        ...LAMPS, ...AIR, ...(snow?.uniforms ?? { uSnowTopOn: { value: 0 }, uSnowTop: { value: null }, uSnowTopArea: { value: new Vector4(0, 0, 1, 1) }, uSnowTopY: { value: new Vector2(0, 1) } }),
        uCam: { value: new Vector3() }, uBox: { value: new Vector3(box, height, box) }, uFall: { value: o.fall ?? 0.85 },
        uWind: { value: this.wind }, uAmount: { value: 1 }, uFlake: { value: o.size ?? 0.014 }, uScale: { value: 800 },
        // Its own clock rather than the sky's, so a lab or a paused game decides when flakes move.
        uTime: { value: 0 },
      },
      transparent: true, depthWrite: false, blending: NormalBlending, fog: false,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform vec3 uCam, uBox;
        uniform float uFall, uAmount, uFlake, uScale, uTime;
        uniform vec2 uWind;
        uniform vec3 uZenith, uHorizon, uLightColor, uLight;
        uniform float uSnowTopOn;
        uniform sampler2D uSnowTop;
        uniform vec4 uSnowTopArea;
        uniform vec2 uSnowTopY;
        varying vec3 vCol;
        varying float vAlpha, vDepth;
        ${LAMP_POINT_GLSL}
        void main() {
          float r = aSeed.w;
          vAlpha = 0.0;
          vCol = vec3( 0.0 );
          vDepth = 0.0;
          if ( r > uAmount ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); gl_PointSize = 0.0; return; }
          float t = uTime;
          vec3 p = aSeed.xyz * uBox;
          p.y -= t * uFall * ( 0.7 + 0.6 * fract( r * 7.31 ) );
          p.xz += uWind * t * ( 0.75 + 0.5 * fract( r * 13.7 ) );
          // Flakes flutter in small loops as they come down.
          float ph = r * 61.0 + t * ( 1.1 + fract( r * 3.7 ) * 1.4 );
          p.x += sin( ph ) * 0.22;
          p.z += cos( ph * 0.83 ) * 0.22;
          vec3 origin = uCam - uBox * vec3( 0.5, 0.4, 0.5 );
          p = origin + mod( p - origin, uBox );
          // Thin out toward the box's sides, so nothing pops in as it wraps.
          vec3 q = abs( ( p - origin ) / uBox - 0.5 ) * 2.0;
          float edge = 1.0 - smoothstep( 0.7, 1.0, max( q.x, max( q.y * 0.9, q.z ) ) );
          // Nothing falls under a roof.
          if ( uSnowTopOn > 0.5 ) {
            vec2 uv = ( p.xz - uSnowTopArea.xy ) / uSnowTopArea.zw;
            if ( uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0 ) {
              float roof = uSnowTopY.x - texture2D( uSnowTop, uv ).r * uSnowTopY.y;
              edge *= smoothstep( -0.3, 0.1, p.y - roof );
            }
          }
          vec4 mv = viewMatrix * vec4( p, 1.0 );
          float depth = -mv.z;
          vDepth = depth;
          float px = uFlake * ( 0.6 + 0.8 * fract( r * 5.3 ) ) * uScale / max( depth, 0.05 );
          // Under a pixel and a half, keep the dot and let it fade: no crawling single pixels.
          vAlpha = edge * clamp( px / 1.5, 0.0, 1.0 ) * smoothstep( 0.25, 0.8, depth );
          // Very near, a flake is out of focus: larger and fainter.
          vAlpha *= mix( 0.3, 1.0, smoothstep( 0.6, 2.5, depth ) );
          gl_PointSize = clamp( px, 1.5, 28.0 ) * mix( 1.4, 1.0, smoothstep( 0.6, 2.5, depth ) );
          gl_Position = projectionMatrix * mv;
          vec3 toEye = normalize( cameraPosition - p );
          vec3 sky = mix( uHorizon, uZenith, 0.45 ) * 0.75;
          vec3 sun = uLightColor * 0.08 * ( 0.4 + 1.2 * pow( max( dot( uLight, -toEye ), 0.0 ), 6.0 ) );
          vCol = sky + sun + ogLamps( p, toEye ) * 1.3;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uFog;
        uniform float uFogDensity;
        varying vec3 vCol;
        varying float vAlpha, vDepth;
        ${FOG_GLSL}
        void main() {
          float r = length( gl_PointCoord - 0.5 ) * 2.0;
          float a = ( 1.0 - smoothstep( 0.35, 1.0, r ) ) * vAlpha;
          if ( a < 0.004 ) discard;
          float f = fogAmount( vDepth, uFogDensity );
          gl_FragColor = vec4( mix( vCol, uFog, f ), a * 0.9 );
        }`,
    });
    this.object = new Points(g, m);
    this.object.frustumCulled = false;
    this.object.name = 'falling snow';
    // Drawn after the opaque scene and the sky, before glass.
    this.object.renderOrder = 4;
    c.own.add(this);
  }

  /** Share of the flakes falling, 0 none to 1 all: snow beginning in the blue hour. */
  set amount(v: number) { this.object.material.uniforms.uAmount.value = Math.max(0, Math.min(1, v)); }
  get amount(): number { return this.object.material.uniforms.uAmount.value as number; }

  /** Every frame. `now` in seconds. */
  update(now: number, camera: Vector3): void {
    const u = this.object.material.uniforms;
    u.uTime.value = now;
    u.uCam.value.copy(camera);
    const cam = this.c.stage.camera;
    this.c.stage.renderer.getDrawingBufferSize(this.size);
    u.uScale.value = this.size.y / (2 * Math.tan((cam.fov * Math.PI) / 360));
    this.object.geometry.setDrawRange(0, this.c.stage.quality === 'low' ? this.count >> 1 : this.count);
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}

// ---------------------------------------------------------------- breath

/** Someone whose breath shows in the cold: a `Person` is one. */
export interface Breather {
  readonly position: Vector3;
  headPosition(out: Vector3): Vector3;
  forward(out: Vector3): Vector3;
}

const PUFFS = 64;
/** People further than this from the camera do not breathe visibly; the nearest ten at most do. */
const BREATH_REACH = 12;
const BREATHERS = 10;

/**
 * Breath in the cold: a small soft white-blue puff a little in front of the mouth every few
 * seconds, for the player and people within 12 m, drifting with the wind and gone in about a
 * second. One draw of points.
 */
export class Breath {
  readonly object: Points<BufferGeometry, ShaderMaterial>;
  readonly wind = new Vector2(0.3, 0.1);
  private readonly pos = new Float32Array(PUFFS * 3);
  private readonly vel = new Float32Array(PUFFS * 3);
  private readonly age = new Float32Array(PUFFS).fill(1);
  private readonly life = new Float32Array(PUFFS).fill(1.7);
  private next = 0;
  private readonly due = new Map<Breather, number>();
  private readonly head = new Vector3();
  private readonly ahead = new Vector3();
  private readonly size = new Vector2();
  private readonly rnd = random(9);

  constructor(private readonly c: SnowContext) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aAge', new Float32BufferAttribute(new Float32Array(PUFFS).fill(1), 1));
    const m = new ShaderMaterial({
      uniforms: { ...LAMPS, ...AIR, uScale: { value: 800 } },
      transparent: true, depthWrite: false, fog: false,
      vertexShader: /* glsl */ `
        attribute float aAge;
        uniform float uScale;
        uniform vec3 uZenith, uHorizon, uLightColor, uLight;
        varying vec3 vCol;
        varying float vAlpha, vSeed;
        ${LAMP_POINT_GLSL}
        void main() {
          vec4 mv = viewMatrix * vec4( position, 1.0 );
          float depth = -mv.z;
          float a = clamp( aAge, 0.0, 1.0 );
          // Grows from the mouth and thins as it spreads: a hand's width, never a cloud.
          float size = mix( 0.05, 0.24, sqrt( a ) );
          gl_PointSize = clamp( size * uScale / max( depth, 0.1 ), 0.0, 256.0 );
          gl_Position = projectionMatrix * mv;
          vAlpha = aAge >= 1.0 ? 0.0 : smoothstep( 0.0, 0.12, a ) * pow( 1.0 - a, 1.8 ) * 0.3 * smoothstep( 0.3, 0.9, depth );
          vSeed = fract( position.x * 3.1 + position.z * 1.7 );
          vec3 toEye = normalize( cameraPosition - position );
          // Vapour is white, a little blue: it takes how bright the air and the lamps are, never
          // their colour (a warm lamp over a dim sky once made it brown smoke).
          vec3 lit = mix( uHorizon, uZenith, 0.4 ) * 0.9 + uLightColor * 0.1 + ogLamps( position, toEye );
          float bright = clamp( dot( lit, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0, 1.0 );
          vCol = vec3( 0.84, 0.91, 1.0 ) * ( 0.3 + 0.7 * sqrt( bright ) );
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        varying float vAlpha, vSeed;
        float h( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
        float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ); }
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float r = length( p ) * 2.0;
          // Soft all the way to its edge, a little uneven inside: vapour, not a torn rag of smoke.
          float wisp = n( p * 4.0 + vSeed * 17.0 ) * 0.6 + n( p * 9.0 - vSeed * 9.0 ) * 0.4;
          float soft = 1.0 - smoothstep( 0.0, 1.0, r );
          float a = soft * soft * mix( 0.7, 1.0, smoothstep( 0.2, 0.8, wisp ) ) * vAlpha;
          if ( a < 0.003 ) discard;
          gl_FragColor = vec4( vCol, a );
        }`,
    });
    this.object = new Points(g, m);
    this.object.frustumCulled = false;
    this.object.name = 'breath';
    this.object.renderOrder = 5;
    c.own.add(this);
  }

  /** Every frame, with everyone who might be breathing: those within 12 m of the camera, nearest first, are. */
  update(dt: number, now: number, camera: Vector3, people: readonly Breather[]): void {
    const near = people
      .map((p) => ({ p, d: p.position.distanceToSquared(camera) }))
      .filter((e) => e.d < BREATH_REACH * BREATH_REACH)
      .sort((a, b) => a.d - b.d).slice(0, BREATHERS);
    for (const who of this.due.keys()) if (!near.some((e) => e.p === who)) this.due.delete(who);
    for (const { p } of near) {
      let at = this.due.get(p);
      if (at === undefined) { at = now + this.rnd() * 3; this.due.set(p, at); }
      if (now < at) continue;
      this.due.set(p, now + 3.1 + this.rnd() * 1.4);
      p.headPosition(this.head);
      p.forward(this.ahead);
      // The mouth: below the crown, and a little in front of the lips, where breath first shows.
      this.head.y -= 0.17;
      this.head.addScaledVector(this.ahead, 0.16);
      // One breath out is three small puffs over two thirds of a second, each gone within about a second.
      for (let k = 0; k < 3; k++) this.emit(this.head, this.ahead, k * 0.33);
    }
    const pos = this.object.geometry.getAttribute('position') as BufferAttribute;
    const ages = this.object.geometry.getAttribute('aAge') as BufferAttribute;
    const drag = Math.exp(-2.2 * dt);
    for (let i = 0; i < PUFFS; i++) {
      if (this.age[i] >= 1) { ages.setX(i, 1); continue; }
      this.age[i] = Math.min(1, this.age[i] + dt / this.life[i]);
      const j = i * 3;
      this.vel[j] = this.vel[j] * drag + this.wind.x * (1 - drag);
      this.vel[j + 1] = this.vel[j + 1] * drag + 0.06 * (1 - drag);
      this.vel[j + 2] = this.vel[j + 2] * drag + this.wind.y * (1 - drag);
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      pos.setXYZ(i, this.pos[j], this.pos[j + 1], this.pos[j + 2]);
      ages.setX(i, this.age[i]);
    }
    pos.needsUpdate = true;
    ages.needsUpdate = true;
    this.c.stage.renderer.getDrawingBufferSize(this.size);
    this.object.material.uniforms.uScale.value = this.size.y / (2 * Math.tan((this.c.stage.camera.fov * Math.PI) / 360));
  }

  /** Puffs alive, for the lab's numbers. */
  get alive(): number { let n = 0; for (const a of this.age) if (a < 1) n++; return n; }

  private emit(at: Vector3, dir: Vector3, delay: number): void {
    const i = this.next;
    this.next = (this.next + 1) % PUFFS;
    const j = i * 3;
    this.pos.set([at.x, at.y, at.z], j);
    const speed = 0.34 + this.rnd() * 0.14;
    this.vel.set([dir.x * speed, -0.03 + this.rnd() * 0.05, dir.z * speed], j);
    this.life[i] = 0.8 + this.rnd() * 0.35;
    this.age[i] = -delay / this.life[i];
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
    this.due.clear();
  }
}

// ---------------------------------------------------------------- ice

export interface IceOptions {
  /** The mirror under the rink: a `WetGround` attached to the ice mesh, taking the scene upside down. */
  mirror?: WetGround | null;
  trail?: Trail | null;
  /** How scratched the ice is before anyone skates tonight, 0..1. */
  worn?: number;
  /** Ice colour where it is clear and where it is milky. */
  clear?: number;
  milky?: number;
}

/**
 * Rink ice: glassy, with milky and clear patches, mirroring the lights strung over it (through
 * the mirror picture when there is one, and the lamps' own highlight when there is not), and
 * cut by fine curved scratches wherever the trail says blades have been.
 */
export function iceMaterial(o: IceOptions = {}): MeshStandardMaterial {
  const mirror = o.mirror ?? null;
  const trail = o.trail ?? null;
  const worn = o.worn ?? 0.3;
  const clear = new Color(o.clear ?? 0x5d6c78);
  const milky = new Color(o.milky ?? 0xc8d3dc);
  const base = new MeshStandardMaterial({ name: 'ice', color: 0xffffff, roughness: 0.05, metalness: 0, envMapIntensity: 0.55 });
  const key = `ice:worn=${f3(worn)}:clear=${clear.getHexString()}:milky=${milky.getHexString()}:mirror=${mirror ? 1 : 0}:trail=${trail ? 1 : 0}`;
  const v3 = (c: Color): string => `vec3( ${f3(c.r)}, ${f3(c.g)}, ${f3(c.b)} )`;
  const made = patch(base, 'ice', key, (s) => {
    if (mirror) Object.assign(s.uniforms, mirror.uniforms);
    if (trail) Object.assign(s.uniforms, trail.uniforms);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${GROUND_GLSL}\n${trail ? TRAIL_GLSL : ''}
        ${mirror ? 'uniform sampler2D tMirror; uniform mat4 mirrorMatrix; uniform float mirrorLevels, mirrorOn;' : ''}
        // Long shallow arcs, as a blade leaves them, in cells of their own; three layers at angles to each other.
        float icArcs( vec2 p, float cell, float seed, float px ) {
          vec2 id = floor( p / cell );
          float s = 0.0;
          for ( int k = 0; k < 3; k++ ) {
            vec2 h = ogHash2( id + seed + float( k ) * 7.3 );
            float r = mix( 2.0, 9.0, h.x );
            float ang = h.y * 6.2832;
            vec2 c = ( id + 0.5 ) * cell + vec2( cos( ang ), sin( ang ) ) * r;
            float d = abs( length( p - c ) - r );
            float w = 0.003;
            // Wider than the line when far: keep its light, spread over the pixel, so a field of
            // scratches seen from across the rink becomes the grey-white haze of used ice.
            float ww = max( w, px );
            float arc = smoothstep( 0.0, 0.25, fract( atan( p.y - c.y, p.x - c.x ) / 6.2832 + h.x ) ) * step( fract( atan( p.y - c.y, p.x - c.x ) / 6.2832 + h.x ), 0.45 );
            s += ( 1.0 - smoothstep( 0.0, ww, d ) ) * sqrt( w / ww ) * arc * step( 0.25, ogHash( id + float( k ) + seed * 3.0 ) );
          }
          return s;
        }`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec3 icWp = ogWorld( -vViewPosition );
        float icPx = length( fwidth( icWp ) );
        float icMilk = smoothstep( 0.35, 0.75, ogFbm( icWp.xz * 0.45 + 3.0 ) ) * 0.7 + ogNoise( icWp.xz * 3.0 ) * 0.15;
        ${trail ? 'float icUse = clamp( ' + f3(worn) + ' + trailMark( icWp.xz ) * 1.4, 0.0, 1.0 );' : `float icUse = ${f3(worn)};`}
        float icScr = clamp( ( icArcs( icWp.xz, 0.8, 0.0, icPx ) + icArcs( icWp.xz * mat2( 0.8, 0.6, -0.6, 0.8 ), 0.55, 11.0, icPx )
          + icArcs( icWp.xz * mat2( 0.3, -0.95, 0.95, 0.3 ), 1.1, 23.0, icPx ) * icUse ) * ( 0.35 + icUse ), 0.0, 1.0 );
        // Where it has been skated on all evening the surface frosts over as a whole, not only in lines.
        float icFrost = icUse * 0.55 * ( 0.5 + 0.5 * ogNoise( icWp.xz * 1.7 ) ) * ( 0.6 + 0.4 * ogFbm( icWp.xz * 0.2 + 7.0 ) );
        diffuseColor.rgb = mix( ${v3(clear)}, ${v3(milky)}, clamp( icMilk + icFrost, 0.0, 1.0 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.93, 0.95, 0.97 ), icScr * 0.9 );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp( 0.035 + icFrost * 0.4 + icScr * 0.6, 0.03, 1.0 );`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // Ice is never quite flat: long low waves from the flooding.
        {
          float w0 = ogNoise( icWp.xz * 0.6 ), wx = ogNoise( icWp.xz * 0.6 + vec2( 0.05, 0.0 ) ), wz = ogNoise( icWp.xz * 0.6 + vec2( 0.0, 0.05 ) );
          float r0 = ogNoise( icWp.xz * 4.0 ), rx = ogNoise( icWp.xz * 4.0 + vec2( 0.05, 0.0 ) ), rz = ogNoise( icWp.xz * 4.0 + vec2( 0.0, 0.05 ) );
          normal = ogTilt( normal, vec2( wx - w0, wz - w0 ) * 0.25 + vec2( rx - r0, rz - r0 ) * 0.06 );
        }`)
      .replace('#include <opaque_fragment>', mirror ? /* glsl */ `{
          vec3 wn = ogWorldDir( normal );
          vec4 mp = mirrorMatrix * vec4( icWp, 1.0 );
          vec2 muv = mp.xy / mp.w + wn.xz * 0.12;
          float lod = clamp( roughnessFactor * 2.2, 0.0, 1.0 ) * mirrorLevels * 0.7;
          vec3 refl = textureLod( tMirror, clamp( muv, 0.001, 0.999 ), lod ).rgb;
          float nv = clamp( dot( normal, normalize( vViewPosition ) ), 0.0, 1.0 );
          float fres = 0.02 + 0.98 * pow( 1.0 - nv, 5.0 );
          float k = clamp( fres * ( 1.0 - roughnessFactor ) * 1.1, 0.0, 0.92 ) * mirrorOn;
          outgoingLight = outgoingLight * ( 1.0 - k * 0.8 ) + refl * k;
        }
        #include <opaque_fragment>` : '#include <opaque_fragment>');
  });
  base.dispose();
  return made;
}
