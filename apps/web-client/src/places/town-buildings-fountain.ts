import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group, LatheGeometry, Mesh, MeshStandardMaterial,
  Points, RepeatWrapping, ShaderMaterial, Vector2, Vector3,
} from 'three';
import type { TownBuild } from './town-build';
import { Frame, rng, type MatKey } from './town-buildings-kit';
import { SPOTS } from './town-plan';

/**
 * The fountain at the heart of the market square: a round stone basin with a rolled rim,
 * a turned column carrying two bowls, water falling from bowl to bowl in thin sheets,
 * ripples where it lands and a fine spray. The stone joins the batches; the water is four
 * draw calls that stop being drawn beyond 90 m.
 */

/** Centre of the basin and its outer radius at the rim. */
export const FOUNTAIN = { x: SPOTS.fountain.x, z: SPOTS.fountain.z + 4, rim: 2.98 };
const WATER = 0.5;
const LOWER = { y: 1.5, r: 1.2 };
const UPPER = { y: 2.2, r: 0.6 };

type P = [number, number][];

/** Turn a profile of (radius, height) about the fountain's axis and add it to the batch. */
function turned(F: Frame, key: MatKey, profile: P, colour: Color, sides = 40): void {
  const g = new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), sides);
  // Texture in metres around and up, from the lathe's own seam so the grain runs on unbroken.
  const uv = g.attributes.uv;
  const pos = g.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.PI * 2 * 1.6, pos.getY(i) + Math.hypot(pos.getX(i), pos.getZ(i)) * 0.5);
  g.translate(FOUNTAIN.x, 0, FOUNTAIN.z);
  F.mesh(key, g, colour);
}

/** Corners as short arcs, so the lathe's smoothed normals round them instead of smearing. */
function round(points: P, k = 0.04): P {
  const out: P = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const la = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const ka = Math.min(k, la / 2.2);
    const kc = Math.min(k, lc / 2.2);
    out.push([b[0] + ((a[0] - b[0]) / la) * ka, b[1] + ((a[1] - b[1]) / la) * ka]);
    out.push([b[0] + ((c[0] - b[0]) / lc) * kc, b[1] + ((c[1] - b[1]) / lc) * kc]);
  }
  out.push(points[points.length - 1]);
  return out;
}

export function fountain(c: TownBuild, F: Frame): void {
  const stone = new Color(0xd2c8b4);
  const pale = new Color(0xddd4c2);
  const wet = new Color(0x9a9282);
  // A low step all round, the basin wall battered a little, a rim rolled over like a lip.
  turned(F, 'stone', round([[3.32, -0.05], [3.32, 0.1], [3.02, 0.13], [2.96, 0.5], [2.99, 0.55], [3.0, 0.61], [2.95, 0.67], [2.84, 0.7], [2.66, 0.7], [2.58, 0.66], [2.55, 0.6], [2.55, 0.38]], 0.035), stone);
  // The basin floor under the water, darker, as if always wet.
  turned(F, 'stone', [[2.56, 0.38], [0.0, 0.38]], wet, 24);
  // The column: a moulded foot in the water, a shaft, a capital under the lower bowl.
  turned(F, 'stone', round([[0.62, 0.38], [0.62, 0.62], [0.5, 0.68], [0.44, 0.78], [0.36, 0.84], [0.3, 1.1], [0.28, 1.16], [0.34, 1.2], [0.36, 1.26]], 0.03), pale, 24);
  // Lower bowl: a shallow cup with a thick rim, a drip edge underneath.
  turned(F, 'stone', round([[0.36, 1.26], [0.7, 1.3], [1.05, 1.36], [1.2, 1.42], [1.24, 1.5], [1.22, 1.57], [1.14, 1.59], [1.08, 1.55], [1.02, 1.49]], 0.025), stone, 36);
  // Upper shaft, a knop half way, the upper bowl, a pine-cone finial with the spout.
  turned(F, 'stone', round([[0.2, 1.49], [0.18, 1.7], [0.24, 1.76], [0.24, 1.82], [0.17, 1.88], [0.15, 2.05], [0.2, 2.08]], 0.02), pale, 18);
  turned(F, 'stone', round([[0.2, 2.08], [0.45, 2.12], [0.6, 2.17], [0.63, 2.22], [0.6, 2.27], [0.54, 2.27], [0.5, 2.22]], 0.02), stone, 28);
  turned(F, 'stone', round([[0.13, 2.21], [0.13, 2.3], [0.17, 2.36], [0.16, 2.46], [0.1, 2.56], [0.06, 2.62], [0.03, 2.7], [0.0, 2.71]], 0.015), pale, 14);
  c.world.post('fountain', FOUNTAIN.x, FOUNTAIN.z, FOUNTAIN.rim + 0.15, F.y + 0.7);
  water(c, F.y);
}

/** Ripples where the falling water lands; the rest stays near still and mirrors the sky. */
function water(c: TownBuild, y0: number): void {
  const group = new Group();
  group.name = 'fountain water';
  group.position.set(FOUNTAIN.x, y0, FOUNTAIN.z);
  const time = { value: 0 };

  const pool = new MeshStandardMaterial({ color: 0x1a2e32, roughness: 0.04, metalness: 0.2, envMapIntensity: 1.4 });
  pool.name = 'fountain pool';
  pool.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPool;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPool = position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vPool; uniform float uTime;
        // Height of the surface: rings running out from where each sheet lands, a slow swell.
        float poolH( vec2 p ) {
          float d = length( p );
          float h = 0.0;
          for ( int i = 0; i < 3; i++ ) {
            float land = i == 0 ? 1.47 : i == 1 ? 0.72 : 0.0;
            float k = abs( d - land );
            h += sin( k * 34.0 - uTime * 7.0 + float( i ) ) * exp( -k * 3.5 ) * ( i == 2 ? 0.2 : 1.0 );
          }
          h += 0.25 * sin( p.x * 5.1 + uTime * 1.3 ) * sin( p.y * 4.3 - uTime * 1.1 );
          return h * 0.012;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          float e = 0.02;
          float hx = poolH( vPool + vec2( e, 0.0 ) ) - poolH( vPool - vec2( e, 0.0 ) );
          float hz = poolH( vPool + vec2( 0.0, e ) ) - poolH( vPool - vec2( 0.0, e ) );
          vec3 bent = normalize( vec3( -hx / ( 2.0 * e ), 1.0, -hz / ( 2.0 * e ) ) );
          normal = normalize( ( viewMatrix * vec4( bent, 0.0 ) ).xyz );
        }`);
  };
  pool.customProgramCacheKey = () => 'fountain-pool';
  const discs = [disc(2.56, WATER, 48), disc(LOWER.r - 0.12, LOWER.y - 0.03, 32), disc(UPPER.r - 0.08, UPPER.y + 0.01, 24)];
  const surface = new Mesh(merge(discs), pool);
  surface.receiveShadow = true;
  group.add(surface);

  // Sheets of water from each bowl's lip, streaked and running down.
  const streaks = streakTexture();
  const sheetM = new MeshStandardMaterial({
    color: 0xcfe2e6, roughness: 0.15, metalness: 0, alphaMap: streaks, transparent: true, opacity: 0.6, depthWrite: false, side: DoubleSide,
    emissive: 0x9ab8c0, emissiveIntensity: 0.08, envMapIntensity: 1.2,
  });
  sheetM.name = 'fountain sheets';
  const sheets = merge([
    sheet([[UPPER.r + 0.02, UPPER.y + 0.05], [UPPER.r + 0.1, UPPER.y - 0.05], [UPPER.r + 0.16, UPPER.y - 0.3], [UPPER.r + 0.17, LOWER.y - 0.03]], 28),
    sheet([[LOWER.r + 0.03, LOWER.y + 0.06], [LOWER.r + 0.13, LOWER.y - 0.06], [LOWER.r + 0.22, LOWER.y - 0.45], [LOWER.r + 0.27, WATER + 0.01]], 40),
    // The spout: a thin plume up from the finial, falling back into the top bowl.
    sheet([[0.025, 2.7], [0.03, 2.86], [0.09, 2.92], [0.22, 2.75], [0.36, 2.4], [0.42, UPPER.y + 0.02]], 14),
  ]);
  const fall = new Mesh(sheets, sheetM);
  fall.renderOrder = 2;
  group.add(fall);

  const spray = sprayPoints(time);
  group.add(spray);
  c.scene.add(group);
  const far = new Vector3();
  c.ticks.push((_dt, now, camera) => {
    time.value = now;
    streaks.offset.y = (now * 0.9) % 1;
    group.visible = far.set(FOUNTAIN.x, y0, FOUNTAIN.z).distanceToSquared(camera) < 90 * 90;
  });
  c.tints.push({ apply: (hour) => { sheetM.emissiveIntensity = hour === 'golden' ? 0.08 : 0.02; sheetM.opacity = hour === 'golden' ? 0.6 : 0.4; (spray.material as ShaderMaterial).uniforms.uLight.value = hour === 'golden' ? 1 : 0.35; } });
}

function disc(r: number, y: number, sides: number): BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    pos.push(0, y, 0, Math.sin(a0) * r, y, Math.cos(a0) * r, Math.sin(a1) * r, y, Math.cos(a1) * r);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
  return g;
}

/** An open sheet turned about the axis; uv v runs down the fall so the streaks flow. */
function sheet(profile: P, sides: number): BufferGeometry {
  const g = new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), sides).toNonIndexed();
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sides * 0.25, uv.getY(i) * 1.6);
  return g;
}

function merge(parts: BufferGeometry[]): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  for (const p of parts) {
    const g = p.index ? p.toNonIndexed() : p;
    pos.push(...(g.attributes.position.array as Float32Array));
    nor.push(...(g.attributes.normal.array as Float32Array));
    uv.push(...(g.attributes.uv.array as Float32Array));
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

/** Thin bright threads on a faint film, wrapping both ways. */
function streakTexture(): CanvasTexture {
  const W = 128;
  const H = 128;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#141414';
  g.fillRect(0, 0, W, H);
  let s = 7;
  const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const x = r() * W;
    const y = r() * H;
    const len = 20 + r() * 70;
    const v = 120 + Math.floor(r() * 135);
    g.strokeStyle = `rgb(${v},${v},${v})`;
    g.lineWidth = 0.6 + r() * 1.6;
    for (const dy of [0, -H, H]) { g.beginPath(); g.moveTo(x, y + dy); g.lineTo(x + (r() - 0.5) * 2, y + dy + len); g.stroke(); }
  }
  const t = new CanvasTexture(canvas);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** Drops thrown up where the sheets land and from the spout, moved on the GPU. */
function sprayPoints(time: { value: number }): Points {
  const n = 260;
  const r = rng(41);
  const seed: number[] = [];
  const pos: number[] = [];
  for (let i = 0; i < n; i++) {
    // Which source: 0 the basin ring, 1 the lower bowl ring, 2 the spout.
    const src = i < 150 ? 0 : i < 230 ? 1 : 2;
    seed.push(src, r() * 6.283, r(), r());
    pos.push(0, 0, 0);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('seed', new Float32BufferAttribute(seed, 4));
  g.boundingSphere = null;
  const m = new ShaderMaterial({
    uniforms: { uTime: time, uLight: { value: 1 } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec4 seed;
      uniform float uTime;
      varying float vA;
      void main() {
        float life = seed.x > 1.5 ? 0.9 : 0.55;
        float t = fract( uTime / life + seed.z );
        float a = seed.y + floor( uTime / life + seed.z ) * 2.4;
        float r0 = seed.x < 0.5 ? 1.47 : seed.x < 1.5 ? 0.78 : 0.03;
        float y0 = seed.x < 0.5 ? ${WATER.toFixed(2)} : seed.x < 1.5 ? ${(LOWER.y - 0.03).toFixed(2)} : 2.86;
        float up = seed.x > 1.5 ? 0.6 : 0.9 + seed.w * 0.8;
        float spread = ( seed.x > 1.5 ? 0.45 : 0.35 ) * ( seed.w - 0.3 );
        float tt = t * life;
        vec3 p = vec3( sin( a ) * ( r0 + spread * tt ), y0 + up * tt - 4.9 * tt * tt, cos( a ) * ( r0 + spread * tt ) );
        p.y = max( p.y, y0 );
        vA = ( 1.0 - t ) * smoothstep( 0.0, 0.1, t );
        vec4 mv = modelViewMatrix * vec4( p, 1.0 );
        gl_PointSize = clamp( 26.0 / -mv.z, 1.0, 9.0 );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLight;
      varying float vA;
      void main() {
        float r = length( gl_PointCoord - 0.5 ) * 2.0;
        float k = smoothstep( 1.0, 0.2, r ) * vA * 0.5 * uLight;
        gl_FragColor = vec4( vec3( 0.85, 0.9, 0.92 ) * k, 1.0 );
      }`,
  });
  const p = new Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 3;
  return p;
}
