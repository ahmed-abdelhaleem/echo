import {
  Color, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OrthographicCamera, PlaneGeometry, RedFormat, RepeatWrapping, Scene,
  ShaderMaterial, UnsignedByteType, LinearFilter, Vector3, Vector4, WebGLRenderTarget, CustomBlending, AddEquation, OneFactor,
  type WebGLRenderer,
} from 'three';
import type { Disposables } from './dispose';

/**
 * The trail map: every footprint, tyre track, sled runner and skate scratch near the player,
 * in one 2048 x 2048 single-channel picture over 64 m, read by the snow, sand and ice materials.
 *
 * The picture is addressed by world position modulo 64 m (texel i holds world texel i mod 1024),
 * so following the player never copies anything: when the window moves, only the strips of
 * texels that come into it are cleared, with the scissor, and everything still inside stays
 * exactly where it was. The architecture asked for a ping-pong copy that shifts the picture by
 * whole texels; that costs a full-screen pass on every step and blurs nothing less, so the
 * wrapped picture was chosen instead (same size, same reach, fewer draws).
 */

/** What made a mark. Each has its own shape and depth. */
export type MarkKind = 'foot' | 'wheel' | 'blade' | 'runner';

/** Size of a mark in metres (half width, half length) and how much of the channel one stamp fills. */
export const MARKS: Readonly<Record<MarkKind, { shape: number; half: [number, number]; strength: number }>> = {
  // A boot sole, 11 x 28 cm.
  foot: { shape: 0, half: [0.06, 0.15], strength: 1 },
  // A tyre about 24 cm wide; the length is the distance travelled since the last stamp.
  wheel: { shape: 1, half: [0.12, 0.1], strength: 0.85 },
  // Thin, and faint: a skate's scratches build up with every pass, as on a rink through an evening.
  blade: { shape: 2, half: [0.035, 0.1], strength: 0.14 },
  runner: { shape: 2, half: [0.03, 0.1], strength: 0.5 },
};

/** A rectangle of texels to clear, [x0, x1) by [y0, y1), always inside the picture. */
export interface TexelRect { x0: number; y0: number; x1: number; y1: number }

/**
 * Which part of the world the picture holds, in whole texels, and what has to be cleared when
 * it moves. Pure bookkeeping, so it can be tested without a graphics card.
 */
export class TrailWindow {
  readonly texel: number;
  /** World texel index of the window's lower corner; NaN until the first `follow`. */
  i0 = Number.NaN;
  j0 = Number.NaN;

  constructor(readonly size = 64, readonly res = 1024) {
    this.texel = size / res;
  }

  /** Centre of the window in metres. */
  get centre(): { x: number; z: number } {
    return { x: (this.i0 + this.res / 2) * this.texel, z: (this.j0 + this.res / 2) * this.texel };
  }

  /** True while (x, z) is held by the picture. */
  contains(x: number, z: number): boolean {
    const i = Math.floor(x / this.texel) - this.i0;
    const j = Math.floor(z / this.texel) - this.j0;
    return i >= 0 && j >= 0 && i < this.res && j < this.res;
  }

  /** Centre the window on (x, z). Returns the texel rectangles that now belong to new ground and must be emptied. */
  follow(x: number, z: number): TexelRect[] {
    const i1 = Math.round(x / this.texel) - this.res / 2;
    const j1 = Math.round(z / this.texel) - this.res / 2;
    const n = this.res;
    const out: TexelRect[] = [];
    const first = Number.isNaN(this.i0);
    const di = i1 - this.i0;
    const dj = j1 - this.j0;
    this.i0 = i1;
    this.j0 = j1;
    if (first || Math.abs(di) >= n || Math.abs(dj) >= n) return [{ x0: 0, y0: 0, x1: n, y1: n }];
    const mod = (a: number): number => ((a % n) + n) % n;
    // Columns [a, a + count) of the world, wrapped into the picture: one or two rectangles.
    const columns = (a: number, count: number): void => {
      if (count <= 0) return;
      const s = mod(a);
      const e = s + count;
      out.push({ x0: s, y0: 0, x1: Math.min(e, n), y1: n });
      if (e > n) out.push({ x0: 0, y0: 0, x1: e - n, y1: n });
    };
    const rows = (a: number, count: number): void => {
      if (count <= 0) return;
      const s = mod(a);
      const e = s + count;
      out.push({ x0: 0, y0: s, x1: n, y1: Math.min(e, n) });
      if (e > n) out.push({ x0: 0, y0: 0, x1: n, y1: e - n });
    };
    // Moving east by di, the columns that come in are the last di of the new window.
    if (di > 0) columns(i1 + n - di, di); else columns(i1, -di);
    if (dj > 0) rows(j1 + n - dj, dj); else rows(j1, -dj);
    return out;
  }
}

/** Uniforms and functions a material adds to read the trail. `trailMark(p)` is 0..1; `trailSample(p)` adds the slope and the raised rim. */
export const TRAIL_GLSL = /* glsl */ `
uniform sampler2D uTrail;
uniform vec4 uTrailWin;
float trailMark( vec2 p ) {
  vec2 d = abs( p - uTrailWin.xy );
  // Fade out near the window's edge, where the next strip will be cleared, so nothing pops.
  float inside = 1.0 - smoothstep( uTrailWin.z * 0.5 - 6.0, uTrailWin.z * 0.5 - 1.0, max( d.x, d.y ) );
  return texture2D( uTrail, p / uTrailWin.z ).r * inside;
}
// x: how marked, yz: slope of the mark (metres of mark per metre), w: the raised rim pushed up round it.
vec4 trailSample( vec2 p ) {
  float e = uTrailWin.w;
  float c = trailMark( p );
  float l = trailMark( p - vec2( e, 0.0 ) ), r = trailMark( p + vec2( e, 0.0 ) );
  float b = trailMark( p - vec2( 0.0, e ) ), t = trailMark( p + vec2( 0.0, e ) );
  float wide = ( trailMark( p + vec2( 2.5 * e, 0.0 ) ) + trailMark( p - vec2( 2.5 * e, 0.0 ) ) + trailMark( p + vec2( 0.0, 2.5 * e ) ) + trailMark( p - vec2( 0.0, 2.5 * e ) ) ) * 0.25;
  return vec4( c, ( r - l ) / ( 2.0 * e ), ( t - b ) / ( 2.0 * e ), max( wide - c, 0.0 ) );
}
`;

/** Someone who leaves footprints: a `Person` is one. */
export interface Marker {
  readonly position: Vector3;
  readonly feet: { listen(fn: (side: 'L' | 'R', strength: number, at: Vector3) => void): () => void };
  forward(out: Vector3): Vector3;
}

/** Most stamps drawn in one frame; more wait for the next. */
const MAX_STAMPS = 512;
/** Bodies whose feet are heard at once: the player and the nearest eight (architecture 4). */
const LISTENED = 9;

/**
 * One per place. `stamp` and `drag` make marks; `update` once a frame moves the window with
 * the player and draws what was stamped. Materials read it through `uniforms` and `TRAIL_GLSL`.
 */
export class Trail {
  readonly window: TrailWindow;
  readonly target: WebGLRenderTarget;
  readonly uniforms: { uTrail: { value: WebGLRenderTarget['texture'] }; uTrailWin: { value: Vector4 } };
  /** Stamps waiting to be drawn, 8 floats each: centre x, z (metres mod size), axis x, z, half width, half length, strength, shape. */
  private readonly queue = new Float32Array(MAX_STAMPS * 8);
  private queued = 0;
  /** Stamps drawn since the trail was made, for the labs' numbers. */
  drawn = 0;
  private readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly last = new Map<string, { x: number; z: number }>();
  private readonly heard = new Map<Marker, () => void>();
  private readonly forward = new Vector3();
  private readonly keep = new Color();
  private disposed = false;

  constructor(private readonly renderer: WebGLRenderer, own: Disposables, o: { size?: number; res?: number } = {}) {
    // 2048 rather than the architecture's 1024: at 6 cm a texel a boot print was a round dish;
    // at 3 cm it has a heel and a toe. Four more megabytes, and no more draws.
    this.window = new TrailWindow(o.size ?? 64, o.res ?? 2048);
    const { size, res, texel } = this.window;
    this.target = new WebGLRenderTarget(res, res, {
      format: RedFormat, type: UnsignedByteType, depthBuffer: false, stencilBuffer: false, generateMipmaps: false,
      minFilter: LinearFilter, magFilter: LinearFilter, wrapS: RepeatWrapping, wrapT: RepeatWrapping,
    });
    this.uniforms = { uTrail: { value: this.target.texture }, uTrailWin: { value: new Vector4(0, 0, size, texel) } };

    const g = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(2, 2);
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    const a = new InstancedBufferAttribute(new Float32Array(MAX_STAMPS * 4), 4);
    const b = new InstancedBufferAttribute(new Float32Array(MAX_STAMPS * 4), 4);
    g.setAttribute('aPlace', a);
    g.setAttribute('aShape', b);
    g.instanceCount = 0;
    const m = new ShaderMaterial({
      uniforms: { uSize: { value: size }, uTexel: { value: texel } },
      depthTest: false, depthWrite: false, transparent: true,
      // Added, so a path walked twice is deeper and a rink scratched all evening is whiter. The channel stops at 1.
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor,
      vertexShader: /* glsl */ `
        attribute vec4 aPlace; // centre x, z; axis x, z
        attribute vec4 aShape; // half width, half length, strength, shape
        uniform float uSize, uTexel;
        varying vec2 vQ;
        varying vec4 vShape;
        void main() {
          // One texel of margin each way so the soft edge is never cut.
          vec2 half_ = aShape.xy + uTexel * 1.5;
          vec2 q = position.xy * half_;
          vec2 side = vec2( aPlace.w, -aPlace.z );
          vec2 p = aPlace.xy + side * q.x + aPlace.zw * q.y;
          vQ = q / aShape.xy;
          vShape = aShape;
          gl_Position = vec4( p / uSize * 2.0 - 1.0, 0.0, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTexel;
        varying vec2 vQ;
        varying vec4 vShape;
        void main() {
          // Softness in units of the mark's own half size: a texel's worth.
          vec2 soft = uTexel / vShape.xy;
          float k;
          if ( vShape.w < 0.5 ) {
            // A sole: wide at the ball, narrow at the waist, round heel; the heel and the ball press deeper.
            float y = vQ.y;
            float w = mix( 0.78, 1.0, smoothstep( -0.2, 0.35, y ) ) - 0.18 * exp( -pow( ( y + 0.05 ) * 4.0, 2.0 ) );
            float r = length( vec2( vQ.x / w, y ) );
            k = 1.0 - smoothstep( 1.0 - soft.x * 1.5, 1.0 + soft.x, r );
            k *= 0.8 + 0.2 * ( exp( -pow( ( y + 0.65 ) * 3.5, 2.0 ) ) + exp( -pow( ( y - 0.5 ) * 3.0, 2.0 ) ) );
          } else if ( vShape.w < 1.5 ) {
            // A tyre: flat across, soft at its sides, tread blocks a few centimetres apart.
            k = 1.0 - smoothstep( 1.0 - soft.x, 1.0 + soft.x, abs( vQ.x ) );
            k *= 1.0 - smoothstep( 1.0 - soft.y, 1.0 + soft.y, abs( vQ.y ) );
          } else {
            // A blade or a runner: a line, at least a texel wide.
            k = 1.0 - smoothstep( 0.0, 1.0 + soft.x, abs( vQ.x ) );
            k *= 1.0 - smoothstep( 1.0 - soft.y, 1.0 + soft.y, abs( vQ.y ) );
          }
          gl_FragColor = vec4( vShape.z * k, 0.0, 0.0, 1.0 );
        }`,
    });
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    own.add(this);
  }

  /** Material code that reads this trail; add `uniforms` to the shader's. */
  static readonly glsl = TRAIL_GLSL;

  /**
   * Leave one mark at (x, z), facing `yaw` (0 is +Z). `length` overrides the mark's own length
   * (a tyre's run since the last stamp), in metres.
   */
  stamp(x: number, z: number, kind: MarkKind, yaw: number, strength = 1, length?: number): void {
    // Outside the picture a mark would land, wrapped, on ground near the player.
    if (this.disposed || !this.window.contains(x, z)) return;
    const mark = MARKS[kind];
    const hw = mark.half[0];
    const hl = length !== undefined ? Math.max(length / 2, mark.half[1] * 0.25) : mark.half[1];
    const size = this.window.size;
    const lx = ((x % size) + size) % size;
    const lz = ((z % size) + size) % size;
    const reach = Math.hypot(hw, hl) + this.window.texel * 2;
    // A mark across the picture's edge is drawn on both sides of it.
    const xs = [lx, ...(lx < reach ? [lx + size] : []), ...(lx > size - reach ? [lx - size] : [])];
    const zs = [lz, ...(lz < reach ? [lz + size] : []), ...(lz > size - reach ? [lz - size] : [])];
    const ax = Math.sin(yaw);
    const az = Math.cos(yaw);
    for (const px of xs) for (const pz of zs) {
      if (this.queued >= MAX_STAMPS) return;
      this.queue.set([px, pz, ax, az, hw, hl, mark.strength * strength, mark.shape], this.queued * 8);
      this.queued++;
    }
  }

  /**
   * A continuous mark under something that rolls or slides: a wheel, a runner, a blade held
   * on the ice. Stamps the run from where `key` was last seen; a jump of more than 3 m starts afresh.
   */
  drag(key: string, x: number, z: number, kind: MarkKind, strength = 1): void {
    const p = this.last.get(key);
    if (!p) { this.last.set(key, { x, z }); return; }
    const d = Math.hypot(x - p.x, z - p.z);
    if (d > 3) { p.x = x; p.z = z; return; }
    if (d < 0.12) return;
    this.stamp((x + p.x) / 2, (z + p.z) / 2, kind, Math.atan2(x - p.x, z - p.z), strength, d);
    p.x = x;
    p.z = z;
  }

  /** Forget where `key` was, so its next `drag` does not join on (a car got out of, a skate lifted). */
  lift(key: string): void { this.last.delete(key); }

  /**
   * Hear the feet of the nearest bodies to `focus`, the first of `people` always included (the
   * player). `kind` says what each leaves, null for nothing (on a cleared street, in a car).
   */
  watch(people: readonly Marker[], focus: Vector3, kind: (who: Marker) => MarkKind | null = () => 'foot'): void {
    const near = people.slice(1)
      .map((p) => ({ p, d: (p.position.x - focus.x) ** 2 + (p.position.z - focus.z) ** 2 }))
      .sort((a, b) => a.d - b.d).slice(0, LISTENED - 1).map((e) => e.p);
    if (people[0]) near.unshift(people[0]);
    for (const [p, stop] of this.heard) if (!near.includes(p)) { stop(); this.heard.delete(p); }
    for (const p of near) {
      if (this.heard.has(p)) continue;
      this.heard.set(p, p.feet.listen((_side, strength, at) => {
        const k = kind(p);
        if (!k) return;
        p.forward(this.forward);
        const yaw = Math.atan2(this.forward.x, this.forward.z);
        // `at` is the toe: the print's middle is a little behind it.
        this.stamp(at.x - this.forward.x * 0.1, at.z - this.forward.z * 0.1, k, yaw, strength >= 1 ? 1 : 0.8);
      }));
    }
  }

  /** Once a frame: keep the window on `focus` and draw the marks made since the last frame. */
  update(focus: Vector3): void {
    if (this.disposed) return;
    const w = this.window;
    const clear = w.follow(focus.x, focus.z);
    const c = w.centre;
    this.uniforms.uTrailWin.value.set(c.x, c.z, w.size, w.texel);
    if (!clear.length && !this.queued) return;

    const r = this.renderer;
    const before = r.getRenderTarget();
    const auto = r.autoClear;
    r.getClearColor(this.keep);
    const alpha = r.getClearAlpha();
    r.autoClear = false;
    r.setClearColor(0x000000, 1);
    for (const t of clear) {
      this.target.scissor.set(t.x0, t.y0, t.x1 - t.x0, t.y1 - t.y0);
      this.target.scissorTest = true;
      r.setRenderTarget(this.target);
      r.clear(true, false, false);
    }
    this.target.scissorTest = false;
    if (this.queued) {
      const g = this.mesh.geometry;
      const place = g.getAttribute('aPlace') as InstancedBufferAttribute;
      const shape = g.getAttribute('aShape') as InstancedBufferAttribute;
      for (let i = 0; i < this.queued; i++) {
        const q = i * 8;
        place.setXYZW(i, this.queue[q], this.queue[q + 1], this.queue[q + 2], this.queue[q + 3]);
        shape.setXYZW(i, this.queue[q + 4], this.queue[q + 5], this.queue[q + 6], this.queue[q + 7]);
      }
      place.addUpdateRange(0, this.queued * 4);
      shape.addUpdateRange(0, this.queued * 4);
      place.needsUpdate = true;
      shape.needsUpdate = true;
      g.instanceCount = this.queued;
      r.setRenderTarget(this.target);
      r.render(this.scene, this.camera);
      this.drawn += this.queued;
      this.queued = 0;
    }
    r.setRenderTarget(before);
    r.setClearColor(this.keep, alpha);
    r.autoClear = auto;
  }

  /** Marks waiting to be drawn, for the lab's numbers. */
  get pending(): number { return this.queued; }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const stop of this.heard.values()) stop();
    this.heard.clear();
    this.target.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

/**
 * Noise and the way back to the world, for every ground material of the open places (snow,
 * sand, ice). Guarded, so two of them in one shader declare it once. `ogWorld()` and
 * `ogWorldNormal()` work in any fragment shader of a standard material, instanced and batched
 * meshes included, because they start from what three already computes in view space.
 */
export const GROUND_GLSL = /* glsl */ `
#ifndef OG_GROUND
#define OG_GROUND
float ogHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
vec2 ogHash2( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.xx + q.yz ) * q.zy ); }
float ogNoise( vec2 p ) {
  vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( ogHash( i ), ogHash( i + vec2( 1, 0 ) ), f.x ), mix( ogHash( i + vec2( 0, 1 ) ), ogHash( i + vec2( 1, 1 ) ), f.x ), f.y );
}
float ogFbm( vec2 p ) { float a = 0.5, s = 0.0; for ( int i = 0; i < 4; i++ ) { s += a * ogNoise( p ); p = p * 2.07 + vec2( 17.1, 9.2 ); a *= 0.5; } return s / 0.9375; }
// The view matrix is a rotation and a shift; undo it.
vec3 ogWorld( vec3 viewPos ) { return ( viewPos - viewMatrix[ 3 ].xyz ) * mat3( viewMatrix ); }
vec3 ogWorldDir( vec3 viewDir ) { return viewDir * mat3( viewMatrix ); }
// A slope given in world x and z (metres of height per metre), added to a view-space normal.
vec3 ogTilt( vec3 n, vec2 slope ) { return normalize( n + ( viewMatrix * vec4( -slope.x, 0.0, -slope.y, 0.0 ) ).xyz ); }
// Tiny bright points that come and go as the eye moves: ice crystals, quartz grains.
// cell: metres between grains; rate: share of grains that can shine; px: metres per pixel here.
float ogGlint( vec3 wp, vec3 eyeDir, float cell, float rate, float px ) {
  vec2 g = wp.xz / cell;
  vec2 id = floor( g );
  vec2 at = ogHash2( id ) * 0.8 + 0.1;
  // Each grain faces its own way: it lights for one band of view directions only.
  float face = ogHash( id + floor( eyeDir.xz * 9.0 + eyeDir.y * 5.0 ) * 3.17 );
  float on = step( 1.0 - rate, face );
  float r = length( fract( g ) - at ) * cell;
  float dot_ = 1.0 - smoothstep( 0.0, max( px * 0.9, cell * 0.05 ), r );
  // Smaller than a pixel they only shimmer: fade them out rather than let them crawl.
  // Some catch the light full on, most only a little.
  float bright = 0.25 + 0.75 * pow( fract( face * 37.1 ), 3.0 );
  return on * dot_ * bright * ( 1.0 - smoothstep( cell * 0.6, cell * 1.6, px ) );
}
#endif
`;
