import {
  AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, LineSegments, Mesh, ShaderMaterial, Vector2,
} from 'three';
import type { Disposables } from './dispose';

/**
 * A living fire for any place: a camp fire in the dunes, a fire barrel on a quay.
 *
 * Soft layered flames (a broad red-orange body, tongues over it, a yellow heart), each a sheet
 * that turns to the camera about the upright, with the flame itself drawn in the sheet: noise
 * rising through a teardrop, so tongues lick, lean and break off, and nothing has a hard rim.
 * Sparks are tiny streaks, each a short line along its own flight, rising, drifting with the
 * wind and going out. Everything is a function of `now`: nothing is kept between frames, so two
 * runs from the same clock are the same fire.
 *
 * Wood, stones and the fire's light are the place's own. Put `object` at the foot of the
 * flames, call `update(now, lit)` every frame, and use what it returns (0..1, flickering) for
 * the lamp's power. Three draws.
 */
export interface FireOptions {
  /** Height of the tallest flame, metres. Default 0.95. */
  height?: number;
  /** Width of the fire at its foot, metres. Default 0.8. */
  width?: number;
  /** How many sparks are in the air at most. Default 26; 0 for none (a small stove). */
  sparks?: number;
  /** Where the air moves, metres a second: sparks drift with it and the flames lean a little. */
  wind?: { x: number; z: number };
  /** Makes one fire differ from the next. */
  seed?: number;
}

/** Each layer: width and height as shares of the fire's, a lift off the foot, how hot it draws. */
const LAYERS: readonly [wide: number, tall: number, lift: number, heat: number][] = [
  [1.0, 0.78, 0.0, 0.0],
  [0.8, 1.0, 0.02, 0.35],
  [0.5, 0.62, 0.03, 1.0],
];

const NOISE = /* glsl */ `
  float fh( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float fn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( fh( i ), fh( i + vec2( 1.0, 0.0 ) ), f.x ), mix( fh( i + vec2( 0.0, 1.0 ) ), fh( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }
  float fbm( vec2 p ) { return fn( p ) * 0.55 + fn( p * 2.03 + 7.1 ) * 0.3 + fn( p * 4.01 + 3.7 ) * 0.15; }`;

export class Fire {
  readonly object = new Group();
  private readonly flames: ShaderMaterial;
  private readonly streaks: ShaderMaterial | null = null;
  private readonly seed: number;

  constructor(own: Disposables, o: FireOptions = {}) {
    const height = o.height ?? 0.95;
    const width = o.width ?? 0.8;
    const wind = new Vector2(o.wind?.x ?? 0, o.wind?.z ?? 0);
    this.seed = o.seed ?? 1;
    this.object.name = 'fire';

    // ---- flames: one sheet per layer, all in one draw.
    const pos: number[] = [];
    const lay: number[] = [];
    const idx: number[] = [];
    LAYERS.forEach(([wide, tall, lift, heat], k) => {
      const base = pos.length / 3;
      for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]] as const) {
        // xy: where in the sheet; z: which layer (it only sorts them back to front for the eye).
        pos.push(x, y, k);
        lay.push(wide * width * 0.5, tall * height, lift, heat);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('aLayer', new Float32BufferAttribute(lay, 4));
    g.setIndex(idx);
    this.flames = new ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uOn: { value: 1 }, uSeed: { value: this.seed * 13.7 }, uWind: { value: wind } },
      transparent: true, depthWrite: false, side: DoubleSide, fog: false,
      vertexShader: /* glsl */ `
        attribute vec4 aLayer;
        uniform float uTime, uSeed;
        uniform vec2 uWind;
        varying vec2 vUv;
        varying float vHeat, vLayer;
        void main() {
          vUv = position.xy;
          vLayer = position.z;
          vHeat = aLayer.w;
          vec3 foot = ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz;
          // Turned to the eye about the upright: a flame has no side to be seen edge on.
          vec3 toEye = cameraPosition - foot;
          vec2 toward = normalize( toEye.xz + vec2( 1e-5 ) );
          vec3 right = vec3( toward.y, 0.0, -toward.x );
          // Each layer a little nearer the eye than the last, so the heart is drawn over the body.
          vec3 p = foot + right * position.x * aLayer.x + vec3( 0.0, aLayer.z + position.y * aLayer.y, 0.0 )
            + vec3( toward.x, 0.0, toward.y ) * position.z * 0.012;
          // Leaning with the wind, more toward the tips.
          p.xz += uWind * 0.05 * position.y * position.y * aLayer.y;
          gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uOn, uSeed;
        varying vec2 vUv;
        varying float vHeat, vLayer;
        ${NOISE}
        void main() {
          float s = uSeed + vLayer * 5.3;
          float pace = 1.0 + vLayer * 0.3;
          float t = uTime * pace;
          float y = vUv.y;
          // The whole flame sways; its tips are thrown about more than its foot.
          float sway = ( fbm( vec2( y * 1.3 - t * 0.9, s ) ) - 0.5 ) * 0.85 * y + ( fn( vec2( t * 0.6, s + 3.0 ) ) - 0.5 ) * 0.2 * y;
          float x = vUv.x + sway;
          // A teardrop: full at the foot, drawn up to nothing; its height breathes.
          float tall = 0.8 + 0.2 * fn( vec2( t * 1.7, s + 9.0 ) );
          float h = y / tall;
          float girth = 1.05 * pow( max( 1.0 - h, 0.0 ), 0.62 ) * ( 0.72 + 0.28 * smoothstep( 0.0, 0.22, h ) ) + 0.001;
          float body = 1.0 - smoothstep( 0.0, 1.0, abs( x ) / girth );
          // Fire rising through it: licks torn out of the body, faster higher up.
          float lick = fbm( vec2( x * 2.6 + s, y * 2.4 - t * 2.3 ) );
          float fine = fn( vec2( x * 7.0 - s, y * 5.0 - t * 3.6 ) );
          float f = body * ( 1.25 - h * 0.45 ) + ( lick - 0.5 ) * ( 0.55 + h * 1.0 ) + ( fine - 0.5 ) * 0.25 * h;
          f *= smoothstep( 1.02, 0.7, h );
          f = clamp( f, 0.0, 1.4 ) * smoothstep( 0.0, 0.05, body );
          float a = smoothstep( 0.12, 0.55, f );
          if ( a * uOn < 0.004 ) discard;
          // Red at the edge, orange through the body, yellow at the heart; the inner layers hotter.
          float hot = f + vHeat * 0.42 * body;
          vec3 col = mix( vec3( 0.5, 0.03, 0.0 ), vec3( 0.95, 0.15, 0.008 ), smoothstep( 0.15, 0.75, hot ) );
          col = mix( col, vec3( 1.0, 0.36, 0.02 ), smoothstep( 0.8, 1.3, hot ) );
          col = mix( col, vec3( 1.0, 0.62, 0.08 ), smoothstep( 1.35, 1.8, hot ) );
          // A little brighter than white at the heart, so it blooms without burning out to white.
          gl_FragColor = vec4( col * ( 0.75 + 0.6 * smoothstep( 0.7, 1.7, hot ) ), a * ( 0.7 + 0.28 * vHeat ) * uOn );
        }`,
    });
    const sheets = new Mesh(g, this.flames);
    sheets.frustumCulled = false;
    sheets.renderOrder = 4;
    sheets.name = 'flames';
    this.object.add(sheets);
    own.add(g);
    own.add(this.flames);

    // ---- sparks: two ends of a short line each, placed along its flight in the shader.
    const n = Math.max(0, Math.round(o.sparks ?? 26));
    if (n > 0) {
      const sp: number[] = [];
      const seeds: number[] = [];
      for (let i = 0; i < n; i++) for (const end of [0, 1]) { sp.push(0, 0, 0); seeds.push((i + 0.5) / n, end); }
      const sg = new BufferGeometry();
      sg.setAttribute('position', new Float32BufferAttribute(sp, 3));
      sg.setAttribute('aSpark', new Float32BufferAttribute(seeds, 2));
      this.streaks = new ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uOn: { value: 1 }, uSeed: { value: this.seed * 5.1 }, uWind: { value: wind }, uSize: { value: new Vector2(width, height) } },
        transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false,
        vertexShader: /* glsl */ `
          attribute vec2 aSpark;
          uniform float uTime, uSeed;
          uniform vec2 uWind, uSize;
          varying float vLife, vEnd;
          float h1( float n ) { return fract( sin( n * 91.3458 ) * 47453.5453 ); }
          vec3 flight( float life, float ra, float rb, float rc ) {
            float a = rc * 6.2832;
            // Thrown up out of the heart, slowing as it climbs, wandering, carried off by the wind.
            float up = uSize.y * ( 0.35 + life * ( 1.2 + ra * 1.6 ) - life * life * 0.5 );
            float out_ = uSize.x * ( 0.08 + life * ( 0.3 + rb * 0.6 ) );
            vec3 p = vec3( cos( a ) * out_, up, sin( a ) * out_ );
            p.x += sin( life * ( 5.0 + ra * 6.0 ) + a * 3.0 ) * 0.07 * life;
            p.z += cos( life * ( 4.0 + rb * 7.0 ) + a ) * 0.07 * life;
            p.xz += uWind * life * life * 1.4;
            return p;
          }
          void main() {
            float id = aSpark.x + uSeed;
            float ra = h1( id * 13.1 + 0.3 ), rb = h1( id * 71.7 + 1.7 ), rc = h1( id * 37.9 + 4.1 );
            // Its own pace and start, so they never rise in a row; a new flight each time round.
            float turn = uTime * ( 0.28 + ra * 0.3 ) + rb * 9.0;
            float life = fract( turn );
            float lap = floor( turn );
            rc = h1( rc * 17.0 + lap * 0.37 );
            // The tail is where it was a moment ago: a streak along its own flight, a few centimetres long.
            float back = aSpark.y * 0.035;
            vec3 p = flight( max( life - back, 0.0 ), ra, rb, rc );
            vLife = life;
            vEnd = aSpark.y;
            gl_Position = projectionMatrix * modelViewMatrix * vec4( p, 1.0 );
          }`,
        fragmentShader: /* glsl */ `
          uniform float uOn;
          varying float vLife, vEnd;
          void main() {
            // Yellow as it leaves, orange, a dull red as it goes out; the tail fainter than the head.
            vec3 col = mix( vec3( 1.0, 0.8, 0.35 ), vec3( 1.0, 0.32, 0.05 ), smoothstep( 0.0, 0.7, vLife ) );
            float a = smoothstep( 0.0, 0.06, vLife ) * pow( 1.0 - vLife, 1.5 ) * ( 1.0 - vEnd * 0.85 ) * uOn;
            gl_FragColor = vec4( col * 2.6, a );
          }`,
      });
      const lines = new LineSegments(sg, this.streaks);
      lines.frustumCulled = false;
      lines.renderOrder = 4;
      lines.name = 'sparks';
      this.object.add(lines);
      own.add(sg);
      own.add(this.streaks);
    }
  }

  /**
   * Every frame. `lit` 0..1 (true and false count as 1 and 0): how much of a fire there is, so
   * it can be brought up and let die. Gives back how bright it is now, 0..1, for its lamp.
   */
  update(now: number, lit: number | boolean = 1): number {
    const on = lit === true ? 1 : lit === false ? 0 : Math.min(Math.max(lit, 0), 1);
    this.object.visible = on > 0.004;
    this.flames.uniforms.uTime.value = now;
    this.flames.uniforms.uOn.value = on;
    if (this.streaks) { this.streaks.uniforms.uTime.value = now; this.streaks.uniforms.uOn.value = on; }
    return on * fireGlow(now, this.seed);
  }
}

/** How bright a fire burns at `now`, 0.72..1: a slow breathing with a quick flutter over it. The same for the same clock and seed. */
export function fireGlow(now: number, seed = 1): number {
  const s = seed * 1.7;
  return 0.86 + 0.08 * Math.sin(now * 8.3 + s) + 0.04 * Math.sin(now * 13.1 + s * 2.9) + 0.02 * Math.sin(now * 2.1 + s * 0.7);
}
