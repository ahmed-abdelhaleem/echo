import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import type { Hour } from '../play/beats';
import type { Grade } from '../render/grade';

/** How one hour of the evening looks. Colours are sRGB hex; three turns them linear. */
export interface HourLook {
  zenith: number;
  horizon: number;
  /** Halo round the sun or the moon, added to the sky. */
  glow: number;
  glowStrength: number;
  /** Toward the sun (or the moon at night), which is also where the one shadowing light comes from. */
  light: [number, number, number];
  lightColor: number;
  lightPower: number;
  /** Where the sun itself is; at night it is below the horizon and only colours the west. */
  sun: [number, number, number];
  sky: number;
  ground: number;
  fill: number;
  /** A soft light from behind the camera, so whoever is looked at never turns into a silhouette. */
  camFill: number;
  camColor: number;
  fog: number;
  fogDensity: number;
  clouds: number;
  stars: number;
  moon: number;
  exposure: number;
  /** How warm the town's own light is in the low cloud and the mist, 0 by day. */
  town: number;
  /** The Milky Way as a band across the sky, and more and fainter stars with it, 0..1. Left out: none. */
  milky?: number;
  /** A sun that can be looked at, low in haze: the disc's radius in degrees (the real one is about 0.27; 1 to 2 reads as a low sun). Left out: only the small glaring point. */
  sunDisc?: number;
  /**
   * This light's grading of the finished picture: contrast, colour, warm and cool balance and
   * exposure, after the tone curve (render/grade.ts). Left out: the picture as the curve leaves
   * it, which is how Harbor is drawn. A clear noon wants about `{ contrast: 0.4, saturation: 0.35 }`.
   */
  grade?: Grade;
}

export const HOURS: Record<Hour, HourLook> = {
  golden: {
    zenith: 0x3a66a8, horizon: 0xeac9a0, glow: 0xffb062, glowStrength: 1.15,
    // Warm sun against cool shade: a strong low sun and a weaker blue sky fill keep the shapes;
    // the soft board from behind the camera is just enough for Noor's back.
    light: [-0.62, 0.15, 0.77], lightColor: 0xffbe7c, lightPower: 4.85, sun: [-0.62, 0.15, 0.77],
    sky: 0x8aaee2, ground: 0x8a6a4a, fill: 1.05, camFill: 0.4, camColor: 0xffe2c4,
    fog: 0xcdc3b3, fogDensity: 0.0019, clouds: 0.42, stars: 0, moon: 0, exposure: 1.36, town: 0,
  },
  night: {
    zenith: 0x0a1634, horizon: 0x355582, glow: 0xc4704a, glowStrength: 0.55,
    light: [-0.42, 0.72, 0.36], lightColor: 0x7f9ad0, lightPower: 1.05, sun: [-0.86, -0.07, 0.5],
    sky: 0x5470ac, ground: 0x302b24, fill: 1.7, camFill: 0.3, camColor: 0xb9c8ff,
    fog: 0x22345a, fogDensity: 0.003, clouds: 0.5, stars: 0.45, moon: 0, exposure: 1.3, town: 0.5,
  },
  late: {
    zenith: 0x02050f, horizon: 0x0f1a2e, glow: 0x6c82ad, glowStrength: 0.35,
    light: [0.36, 0.6, 0.71], lightColor: 0x9db4e0, lightPower: 1.9, sun: [0.2, -0.6, -0.7],
    sky: 0x405a94, ground: 0x24221f, fill: 1.95, camFill: 0.3, camColor: 0xb9c8ff,
    fog: 0x111b2c, fogDensity: 0.0052, clouds: 0.36, stars: 1, moon: 1, exposure: 1.5, town: 0.35,
  },
};

/**
 * Uniforms every outdoor shader in the town shares, so the sky, the sea and the far hills
 * always agree with each other and with the fog.
 */
export const AIR = {
  uZenith: { value: new Color() },
  uHorizon: { value: new Color() },
  uGlow: { value: new Color() },
  uLight: { value: new Vector3(0, 1, 0) },
  uLightColor: { value: new Color() },
  uSun: { value: new Vector3(0, 1, 0) },
  uFog: { value: new Color() },
  uFogDensity: { value: 0.002 },
  uClouds: { value: 0.4 },
  uStars: { value: 0 },
  uMoon: { value: 0 },
  uTown: { value: 0 },
  uTime: { value: 0 },
  uMilky: { value: 0 },
  uSunDisc: { value: 0 },
};

export function setAir(look: HourLook): void {
  AIR.uZenith.value.set(look.zenith);
  AIR.uHorizon.value.set(look.horizon);
  AIR.uGlow.value.set(look.glow).multiplyScalar(look.glowStrength);
  AIR.uLight.value.set(...look.light).normalize();
  AIR.uLightColor.value.set(look.lightColor).multiplyScalar(look.lightPower);
  AIR.uSun.value.set(...look.sun).normalize();
  AIR.uFog.value.set(look.fog);
  AIR.uFogDensity.value = look.fogDensity;
  AIR.uClouds.value = look.clouds;
  AIR.uStars.value = look.stars;
  AIR.uMoon.value = look.moon;
  AIR.uTown.value = look.town;
  AIR.uMilky.value = look.milky ?? 0;
  AIR.uSunDisc.value = look.sunDisc ?? 0;
}

/** GLSL: the sky seen along a direction, without clouds or stars. Shared by the dome and the sea's reflection. */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uZenith, uHorizon, uGlow, uLight, uLightColor, uSun, uFog;
uniform float uFogDensity, uClouds, uStars, uMoon, uTown, uTime;
vec3 skyBase( vec3 d ) {
  float h = clamp( d.y, 0.0, 1.0 );
  vec3 c = mix( uHorizon, uZenith, 1.0 - exp( -h * 6.5 ) );
  // Below the horizon the haze over the water.
  c = mix( c, uHorizon * 0.82, clamp( -d.y * 6.0, 0.0, 1.0 ) );
  float s = max( dot( d, uSun ), 0.0 );
  vec2 flat2 = normalize( d.xz + 1e-4 );
  float az = max( dot( flat2, normalize( uSun.xz + 1e-4 ) ), 0.0 );
  // The halo hugs the horizon on the sun's side; the disc's own glare is tighter.
  float low = exp( -h * 5.0 );
  // Mixed toward, not added, so warm light over a blue sky stays gold rather than turning pink.
  c = mix( c, uGlow, clamp( pow( az, 4.0 ) * low * 0.75 + pow( s, 10.0 ) * 0.45, 0.0, 0.92 ) );
  c += uGlow * pow( s, 90.0 ) * 1.2;
  // The town's lamps lighting the low haze from below.
  c += vec3( 0.55, 0.32, 0.16 ) * uTown * 0.045 * exp( -h * 9.0 );
  return c;
}
float hash13( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
float hash12( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float vnoise( vec2 p ) {
  vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash12( i ), hash12( i + vec2( 1, 0 ) ), f.x ), mix( hash12( i + vec2( 0, 1 ) ), hash12( i + vec2( 1, 1 ) ), f.x ), f.y );
}
float fbm( vec2 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 5; i++ ) { s += a * vnoise( p ); p = p * 2.03 + vec2( 17.1, 9.2 ); a *= 0.5; } return s; }
`;

/** The dome: gradient, halo, sun or moon disc, drifting cloud and stars. */
export function dome(): Mesh {
  const m = new ShaderMaterial({
    uniforms: AIR,
    side: BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize( ( modelMatrix * vec4( position, 0.0 ) ).xyz );
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        gl_Position.z = gl_Position.w * 0.99999;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform float uMilky, uSunDisc;
      ${SKY_GLSL}
      void main() {
        vec3 d = normalize( vDir );
        vec3 c = skyBase( d );
        float h = max( d.y, 0.0 );
        // Stars: one per cell of a fine grid on the sphere, twinkling slightly.
        if ( uStars > 0.0 && d.y > 0.0 ) {
          vec3 g = d * 260.0;
          vec3 cell = floor( g );
          float r = hash13( cell );
          if ( r > 0.9965 ) {
            vec3 centre = cell + 0.5 + ( vec3( hash13( cell + 7.1 ), hash13( cell + 3.3 ), hash13( cell + 1.7 ) ) - 0.5 ) * 0.6;
            float k = smoothstep( 0.42, 0.0, length( g - centre ) );
            float tw = 0.75 + 0.25 * sin( uTime * ( 1.5 + r * 40.0 ) + r * 300.0 );
            c += vec3( 0.9, 0.95, 1.0 ) * k * tw * uStars * ( r - 0.9965 ) * 900.0 * smoothstep( 0.02, 0.25, h ) * 0.06;
          }
        }
        // The Milky Way, for places dark enough to show it (Harbor never sets it). A soft, slanted
        // band made of countless tiny stars: a faint glow underneath, star clouds of grain thick
        // where the glow is, a warm core toward the south-east, dark lanes of dust meandering along
        // its middle; and with it the whole sky fills with stars of every brightness.
        if ( uMilky > 0.0 && d.y > 0.0 ) {
          // Tipped so the band climbs the sky at a slant rather than standing on end.
          vec3 pole = normalize( vec3( 0.50, 0.62, -0.60 ) );
          vec3 e1 = normalize( cross( pole, vec3( 0.0, 1.0, 0.0 ) ) );
          vec3 e2 = cross( pole, e1 );
          float lat = dot( d, pole );
          // Along the band without a seam: the direction's shadow on the band's own plane.
          vec2 q = vec2( dot( d, e1 ), dot( d, e2 ) );
          float up = smoothstep( 0.03, 0.3, h );
          // The core: a broad warm swelling, its own centre a little off the band's midline.
          vec2 cq = q - normalize( vec2( 0.80, -0.55 ) );
          float bulge = exp( -dot( cq, cq ) * 2.6 );
          // Meandering: the band's midline and its lanes wander a little along its length.
          float wob = ( fbm( q * 2.2 + 31.0 ) - 0.5 ) * 0.06;
          float la = lat + wob;
          float wide = exp( -la * la * ( 26.0 - bulge * 12.0 ) );
          float core = exp( -la * la * 90.0 );
          // Star clouds: soft lumps of brighter and fainter along the band, no hard edges.
          float cloud = fbm( q * 4.0 + vec2( la * 9.0, -la * 5.0 ) + 11.0 );
          float clumps = fbm( q * 8.0 + vec2( la * 10.0, la * 7.0 ) + 5.0 );
          float glow = wide * ( 0.45 + 0.85 * cloud * cloud + 0.35 * clumps ) + core * 0.35 * ( 0.5 + clumps );
          // Dust: a long rift down the middle and smaller wisps, long along the band, soft at the edges.
          float rift = smoothstep( 0.45, 0.8, fbm( q * vec2( 2.6, 3.0 ) + vec2( la * 13.0, -la * 6.0 ) + 3.7 ) ) * exp( -la * la * 140.0 );
          float wisps = smoothstep( 0.52, 0.85, fbm( q * 6.5 + vec2( la * 16.0, la * 9.0 ) + 8.3 ) ) * wide;
          float dust = clamp( rift * 0.75 + wisps * 0.3, 0.0, 1.0 );
          float body = glow * ( 1.0 - dust * 0.7 );
          vec3 tint = mix( vec3( 0.52, 0.64, 1.0 ), vec3( 1.0, 0.74, 0.44 ), clamp( bulge * 1.4, 0.0, 1.0 ) );
          vec3 m = vec3( 0.0 );
          m += tint * body * ( 0.4 + bulge * 1.5 ) * 0.026;
          // Its grain: stars too faint to tell apart, about a pixel each, most of them very faint.
          vec3 g3 = d * 1150.0;
          vec3 f3 = floor( g3 );
          float r3 = hash13( f3 + 41.0 );
          float b3 = hash13( f3 + 7.0 );
          float thick = clamp( body * ( 1.0 - dust * 0.6 ), 0.0, 1.4 );
          m += mix( vec3( 0.85, 0.9, 1.0 ), tint, 0.6 ) * step( 1.0 - 0.10 * thick, r3 ) * ( 0.25 + 1.6 * b3 * b3 * b3 ) * ( 0.25 + bulge ) * 0.05;
          // Stars of every brightness, over the whole sky and thicker in the band: a soft point each,
          // their light falling off steeply, so few are bright and most are just there.
          vec3 g2 = d * 520.0;
          vec3 cell2 = floor( g2 );
          float r2 = hash13( cell2 + 19.0 );
          float need = 0.988 - 0.03 * thick;
          if ( r2 > need ) {
            vec3 mid = cell2 + 0.5 + ( vec3( hash13( cell2 + 2.3 ), hash13( cell2 + 5.9 ), hash13( cell2 + 8.1 ) ) - 0.5 ) * 0.6;
            float k2 = smoothstep( 0.5, 0.0, length( g2 - mid ) );
            float mag = hash13( cell2 + 13.7 );
            float bright = 0.003 + 0.03 * mag * mag + 0.6 * pow( mag, 14.0 );
            vec3 hue = mix( vec3( 0.82, 0.88, 1.0 ), vec3( 1.0, 0.86, 0.7 ), step( 0.7, hash13( cell2 + 4.4 ) ) );
            m += hue * k2 * bright;
          }
          c += m * uMilky * up;
        }
        // Sun disc by day; the moon at night, with faint maria.
        float s = dot( d, uLight );
        if ( uMoon > 0.0 ) {
          float disc = smoothstep( 0.99985, 0.99992, s );
          vec3 tangent = normalize( cross( uLight, vec3( 0.0, 1.0, 0.0 ) ) );
          vec2 q = vec2( dot( d, tangent ), dot( d, cross( tangent, uLight ) ) ) * 4000.0;
          float maria = 0.78 + 0.22 * vnoise( q * 0.09 + 3.0 );
          c = mix( c, vec3( 1.6, 1.62, 1.7 ) * maria, disc * uMoon );
          c += vec3( 0.35, 0.42, 0.6 ) * pow( max( s, 0.0 ), 600.0 ) * 0.5 * uMoon;
        } else {
          float sd = dot( d, uSun );
          // A low sun in haze can be looked at: a real disc, redder and dimmer the lower it stands, darker toward its edge.
          if ( uSunDisc > 0.0 ) {
            float ang = acos( clamp( sd, -1.0, 1.0 ) );
            float t = ang / radians( uSunDisc );
            float disc = smoothstep( 1.0, 0.9, t ) * smoothstep( -0.012, 0.004, d.y );
            float limb = sqrt( max( 1.0 - t * t, 0.0 ) );
            float high = clamp( uSun.y * 5.0, 0.0, 1.0 );
            vec3 face = mix( vec3( 1.0, 0.33, 0.08 ), vec3( 1.0, 0.82, 0.5 ), high ) * ( 0.6 + 0.4 * limb );
            // Over the haze it shines through, never darker than the sky round it.
            c = mix( c, c * 0.7 + face * mix( 2.4, 5.5, high ), disc );
          } else {
            c += vec3( 30.0, 22.0, 14.0 ) * smoothstep( 0.99990, 0.99996, sd ) * step( 0.0, uSun.y );
          }
        }
        // Cloud on a high flat layer, fading into the haze toward the horizon.
        vec2 p = d.xz / ( d.y + 0.09 ) * 0.9 + vec2( uTime * 0.004, uTime * 0.0015 );
        float n = fbm( p * 1.3 );
        float fine = fbm( p * 5.0 + 4.0 );
        float cover = smoothstep( 1.0 - uClouds, 1.12 - uClouds * 0.6, n * 0.8 + fine * 0.3 );
        cover *= smoothstep( 0.0, 0.14, d.y );
        float lit = clamp( 0.5 + ( fbm( p * 1.3 + uSun.xz * 0.15 ) - n ) * 3.0, 0.0, 1.0 );
        float toward = pow( max( dot( normalize( d.xz + 1e-4 ), normalize( uSun.xz + 1e-4 ) ), 0.0 ), 3.0 );
        vec3 base = mix( uHorizon, uZenith, 0.35 ) * 0.92;
        vec3 edge = uGlow * ( 0.5 + toward * 1.4 ) + uHorizon * 0.5;
        vec3 cloud = mix( base, edge, lit * 0.8 ) + vec3( 0.5, 0.3, 0.16 ) * uTown * 0.03;
        c = mix( c, cloud, cover * 0.85 );
        // The last stretch above the sea melts into the fog.
        c = mix( c, uFog, exp( -max( d.y, 0.0 ) * 26.0 ) * 0.85 );
        gl_FragColor = vec4( c, 1.0 );
      }`,
  });
  const mesh = new Mesh(new SphereGeometry(560, 48, 24), m);
  mesh.name = 'sky dome';
  mesh.frustumCulled = false;
  // Drawn after the town and the land (they use 0 and 1), so the depth test skips every pixel
  // a roof, a hill or a person already covers: the clouds are the dearest shader in town.
  mesh.renderOrder = 3;
  return mesh;
}

/** Fog factor the same way three's FogExp2 computes it, for shaders that do their own. */
export const FOG_GLSL = /* glsl */ `
float fogAmount( float depth, float density ) { return 1.0 - exp( -density * density * depth * depth ); }
`;
