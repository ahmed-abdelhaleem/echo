import { AdditiveBlending, BufferGeometry, Color, Float32BufferAttribute, Mesh, Points, ShaderMaterial, Vector3 } from 'three';
import type { Hour } from '../play/beats';
import type { TownBuild } from './town-build';
import { Frame, type Batch } from './town-buildings-kit';
import { groundAt } from './town-plan';

/**
 * Strings of warm bulbs over the market square and along the stalls. The bulbs are glowing
 * geometry in the batches, their halos one draw of points, and the light they would throw
 * a few soft pools painted on the paving: only a handful of real lamps join c.lamps.
 */

type V3 = [number, number, number];

/** Where a festoon hangs from and to, and how far it sags in the middle. */
export interface Festoon { a: V3; b: V3; sag: number; gap: number }

/** Points of a hanging string, `gap` metres apart, sagging as a parabola. */
export function hang(f: Festoon): V3[] {
  const len = Math.hypot(f.b[0] - f.a[0], f.b[2] - f.a[2]);
  const n = Math.max(2, Math.round(len / f.gap));
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push([f.a[0] + (f.b[0] - f.a[0]) * t, f.a[1] + (f.b[1] - f.a[1]) * t - 4 * f.sag * t * (1 - t), f.a[2] + (f.b[2] - f.a[2]) * t]);
  }
  return out;
}

/** Poles that carry the strings over the square: clear of benches, seats and every stand. */
export const POLES: [number, number][] = [[16.2, 20.2], [39.8, 20.2], [16.2, 33.2], [39.8, 33.2], [33.6, 14.4], [53.2, 14.6]];
const TOP = 4.4;

export function festoons(stalls: number[], stallZ: number): Festoon[] {
  const p = (i: number, y = TOP): V3 => [POLES[i][0], y, POLES[i][1]];
  const out: Festoon[] = [
    // A square of strings round the fountain and a cross over it.
    { a: p(0), b: p(1), sag: 0.55, gap: 0.75 }, { a: p(2), b: p(3), sag: 0.55, gap: 0.75 },
    { a: p(0), b: p(2), sag: 0.45, gap: 0.75 }, { a: p(1), b: p(3), sag: 0.45, gap: 0.75 },
    { a: p(0), b: p(3), sag: 0.9, gap: 0.75 }, { a: p(1), b: p(2), sag: 0.9, gap: 0.75 },
    // Over the café terrace.
    { a: p(4, 3.6), b: p(5, 3.6), sag: 0.5, gap: 0.7 }, { a: p(4, 3.6), b: p(1), sag: 0.5, gap: 0.75 },
  ];
  // Along each stall's awning edge, between its front posts.
  for (const x of stalls) out.push({ a: [x - 1.5, 2.08, stallZ - 0.8], b: [x + 1.5, 2.08, stallZ - 0.8], sag: 0.12, gap: 0.42 });
  // From the row of stalls back to the square's poles.
  out.push({ a: [stalls[0] - 1.5, 2.45, stallZ + 2], b: p(2), sag: 0.5, gap: 0.75 });
  out.push({ a: [stalls[stalls.length - 1] + 1.5, 2.45, stallZ + 2], b: p(3), sag: 0.5, gap: 0.75 });
  return out;
}

const WARM = new Color(1.0, 0.68, 0.36);
/** The first festoons are the ones over the square and the terrace. */
const SQUARE_STRINGS = 8;
const BULBS: Record<Hour, number> = { golden: 0, night: 1, late: 0.8 };

export function marketLights(c: TownBuild, batch: Batch, stalls: number[], stallZ: number): void {
  const y = groundAt(28, 25);
  const F = new Frame(batch, 0, y, 0, 0);
  for (const [x, z] of POLES) {
    // A slim iron mast with a finial and a cross-arm the strings tie to.
    F.cylinder('metal', x, -0.05, z, 0.07, TOP + 0.25, 0x23282a, 6, 0.05);
    F.cylinder('metal', x, -0.05, z, 0.13, 0.5, 0x23282a, 6, 0.09);
    F.box('metal', x, TOP, z, 0.5, 0.04, 0.04, 0x23282a, Math.PI / 4);
    F.cylinder('chrome', x, TOP + 0.2, z, 0.06, 0.18, 0xb8a060, 6, 0.0);
    c.world.post('pole', x, z, 0.12, y + TOP);
  }
  const bulbs: V3[] = [];
  for (const f of festoons(stalls, stallZ)) {
    const pts = hang(f);
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i];
      if (i > 0) {
        const o = pts[i - 1];
        // The wire: a thin ribbon, both faces.
        F.quad('metal', [o[0], o[1], o[2]], [q[0], q[1], q[2]], [q[0], q[1] + 0.014, q[2]], [o[0], o[1] + 0.014, o[2]], 0x1a1a1a);
        F.quad('metal', [q[0], q[1], q[2]], [o[0], o[1], o[2]], [o[0], o[1] + 0.014, o[2]], [q[0], q[1] + 0.014, q[2]], 0x1a1a1a);
      }
      if (i === 0 || i === pts.length - 1) continue;
      F.box('dark', q[0], q[1] - 0.03, q[2], 0.03, 0.05, 0.03, 0x202020, 0);
      F.box('neon', q[0], q[1] - 0.09, q[2], 0.065, 0.08, 0.065, WARM, Math.PI / 4);
      bulbs.push([q[0], q[1] - 0.09, q[2]]);
    }
  }
  // The strings over the square light it through the lamp grid: a point every few metres
  // along each, soft and warm, so the cobbles glow under them and fade between.
  for (const f of festoons(stalls, stallZ).slice(0, SQUARE_STRINGS)) {
    const pts = hang({ ...f, gap: 3.6 });
    for (let i = 1; i < pts.length - 1; i++) c.lamps.push({ at: new Vector3(pts[i][0], y + pts[i][1] - 0.15, pts[i][2]), color: 0xffbf78, power: 1.9, reach: 7, glow: false });
  }
  // Under every other awning.
  for (let i = 0; i < stalls.length; i += 2) c.lamps.push({ at: new Vector3(stalls[i] + 2.2, y + 2.0, stallZ + 0.2), color: 0xffc27a, power: 2.2, reach: 5.5 });
  c.lamps.push({ at: new Vector3(43.4, y + 3.2, 14.5), color: 0xffc27a, power: 2.4, reach: 7 });

  const halos = haloPoints(bulbs, y);
  c.scene.add(halos.points);
  const pools = lightPools(c, y, stalls, stallZ);
  c.tints.push({ apply: (hour) => {
    halos.material.uniforms.uStrength.value = BULBS[hour];
    pools.uniforms.uStrength.value = BULBS[hour];
    halos.points.visible = hour !== 'golden';
    pools.mesh.visible = hour !== 'golden';
  } });
}

/** A small soft halo round every bulb, one draw. */
function haloPoints(bulbs: V3[], y: number): { points: Points; material: ShaderMaterial } {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(bulbs.flatMap((b) => [b[0], b[1] + y, b[2]]), 3));
  const material = new ShaderMaterial({
    uniforms: { uStrength: { value: 0 } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      varying float vFar;
      void main() {
        vec4 mv = modelViewMatrix * vec4( position, 1.0 );
        vFar = -mv.z;
        gl_PointSize = clamp( 0.22 * 900.0 / -mv.z, 2.0, 36.0 );
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uStrength;
      varying float vFar;
      void main() {
        float r = length( gl_PointCoord - 0.5 ) * 2.0;
        float k = exp( -r * r * 6.0 ) * 0.45 + exp( -r * 18.0 ) * 0.9;
        k *= smoothstep( 1.0, 0.75, r ) * uStrength * ( 1.0 - smoothstep( 60.0, 160.0, vFar ) );
        gl_FragColor = vec4( vec3( 1.0, 0.7, 0.4 ) * k, 1.0 );
      }`,
  });
  const points = new Points(g, material);
  points.name = 'market bulbs';
  points.frustumCulled = false;
  return { points, material };
}

/** Warm light lying on the paving under the strings and in front of the stalls. */
function lightPools(c: TownBuild, y: number, stalls: number[], stallZ: number): { mesh: Mesh; uniforms: { uStrength: { value: number } } } {
  const spots: [number, number, number, number][] = [[28, 26.7, 6.5, 0.55], [22, 24, 4, 0.35], [34, 24, 4, 0.35], [22, 30, 4, 0.35], [34, 30, 4, 0.35], [43.4, 14.2, 6, 0.5], [37, 13.5, 4, 0.35], [49, 14.5, 4, 0.35]];
  for (const x of stalls) spots.push([x, stallZ - 1.2, 2.6, 0.55]);
  const pos: number[] = [];
  const uv: number[] = [];
  const k: number[] = [];
  for (const [x, z, r, s] of spots) {
    const h = groundAt(x, z) - y + 0.025;
    const quad: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    for (const [u, v] of quad) { pos.push(x + u * r, y + h, z - v * r); uv.push(u, v); k.push(s); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('strength', new Float32BufferAttribute(k, 1));
  const uniforms = { uStrength: { value: 0 } };
  const m = new ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2,
    vertexShader: /* glsl */ `
      attribute float strength;
      varying vec2 vUv; varying float vK;
      void main() { vUv = uv; vK = strength; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: /* glsl */ `
      uniform float uStrength;
      varying vec2 vUv; varying float vK;
      void main() {
        float d = length( vUv );
        float k = pow( max( 1.0 - d, 0.0 ), 1.8 ) * vK * uStrength * 0.09;
        gl_FragColor = vec4( vec3( 1.0, 0.62, 0.3 ) * k, 1.0 );
      }`,
  });
  const mesh = new Mesh(g, m);
  mesh.name = 'market light pools';
  mesh.renderOrder = 1;
  c.scene.add(mesh);
  return { mesh, uniforms };
}
