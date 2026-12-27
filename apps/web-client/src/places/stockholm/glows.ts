import { AdditiveBlending, BufferGeometry, Float32BufferAttribute, Mesh, Points, ShaderMaterial, type Vector3 } from 'three';
import type { OpenBuild } from '../../open/build';
import type { Hour } from '../../play/beats';
import { ground, inWater } from './plan';

/**
 * The town's lights as they are seen from far off, at dusk and at night: a soft warm halo round
 * every lamp, lantern and lit hut (one draw call of points, growing no smaller than a few pixels
 * however far), and under every lamp by the water its reflection, a long wavering streak on the
 * water running toward the eye (one draw call of quads turned to the camera in the shader).
 * Nothing near the camera: within 25 m the lamps' own glass and their pools are what is seen.
 * Both are off by day.
 */

/** How strong both are at each hour. */
const STRENGTH: Record<Hour, number> = { golden: 0, night: 0.8, late: 1 };

export interface FarLights { points: Points; streaks: Mesh | null; count: number }

export function buildFarLights(b: OpenBuild, all: readonly { at: Vector3; color: number; reach: number; glow?: boolean }[]): FarLights {
  // Lights with no glass of their own high up (floodlights on the towers, the tree's middle) give no halo.
  const lamps = all.filter((l) => l.glow !== false || l.at.y - ground(l.at.x, l.at.z) < 3);
  const strength = { value: 0 };
  b.tints.push({ apply: (hour) => { strength.value = STRENGTH[hour] ?? 0; } });

  // ---- halos
  const pos: number[] = [];
  const col: number[] = [];
  const size: number[] = [];
  for (const l of lamps) {
    if (l.reach < 3) continue;
    pos.push(l.at.x, l.at.y, l.at.z);
    const c = l.color;
    col.push(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
    size.push(Math.min(2.6, 0.9 + l.reach * 0.1));
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('size', new Float32BufferAttribute(size, 1));
  const halo = new ShaderMaterial({
    uniforms: { uStrength: strength, uScale: { value: 540 } },
    vertexShader: `
      attribute float size; attribute vec3 color; varying vec3 vC; varying float vA; uniform float uScale;
      void main() {
        vec4 mv = modelViewMatrix * vec4( position, 1.0 );
        float d = -mv.z;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp( size * uScale / max( d, 1.0 ), 3.0, 48.0 );
        vA = smoothstep( 25.0, 60.0, d ) * ( 1.0 + 0.6 * smoothstep( 70.0, 160.0, d ) );
        vC = color;
      }`,
    fragmentShader: `
      varying vec3 vC; varying float vA; uniform float uStrength;
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float r = dot( q, q );
        if ( r > 1.0 ) discard;
        float a = exp( -r * 4.0 ) * 0.9 + exp( -r * 30.0 ) * 0.8;
        gl_FragColor = vec4( vC * a * uStrength * vA, 1.0 );
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending,
  });
  halo.name = 'sth-far-halo';
  const points = new Points(g, halo);
  points.name = 'sth far lights';
  points.frustumCulled = false;
  points.renderOrder = 2;
  b.scene.add(points);

  // ---- reflections: lamps within a few metres of open water.
  const sp: number[] = [];
  const corner: number[] = [];
  const sc: number[] = [];
  const index: number[] = [];
  let n = 0;
  for (const l of lamps) {
    if (l.reach < 3 || l.at.y > 14) continue;
    const near = [[3, 0], [-3, 0], [0, 3], [0, -3], [5, 0], [-5, 0], [0, 5], [0, -5]].some(([dx, dz]) => inWater(l.at.x + dx, l.at.z + dz));
    if (!near) continue;
    const c = l.color;
    for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      sp.push(l.at.x, l.at.y, l.at.z);
      corner.push(u, v);
      sc.push(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255);
    }
    index.push(n, n + 2, n + 1, n, n + 3, n + 2);
    n += 4;
  }
  let streaks: Mesh | null = null;
  if (n) {
    const sg = new BufferGeometry();
    sg.setAttribute('position', new Float32BufferAttribute(sp, 3));
    sg.setAttribute('corner', new Float32BufferAttribute(corner, 2));
    sg.setAttribute('color', new Float32BufferAttribute(sc, 3));
    sg.setIndex(index);
    const mat = new ShaderMaterial({
      uniforms: { uStrength: strength },
      vertexShader: `
        attribute vec2 corner; attribute vec3 color; varying vec3 vC; varying vec2 vUv; varying float vA;
        void main() {
          // From the lamp's foot on the water toward the eye, as long as the lamp is high and more for a low eye.
          vec2 to = cameraPosition.xz - position.xz;
          float d = length( to );
          vec2 dir = to / max( d, 0.001 );
          vec2 side = vec2( -dir.y, dir.x );
          float len = clamp( position.y * 2.2 + d * 0.06, 4.0, 22.0 );
          vec2 p = position.xz + dir * ( 1.5 + corner.y * len ) + side * corner.x * mix( 0.35, 0.8, corner.y );
          gl_Position = projectionMatrix * viewMatrix * vec4( p.x, 0.04, p.y, 1.0 );
          vC = color; vUv = corner;
          vA = smoothstep( 20.0, 45.0, d ) * ( 1.0 + 0.8 * smoothstep( 60.0, 150.0, d ) );
        }`,
      fragmentShader: `
        varying vec3 vC; varying vec2 vUv; varying float vA; uniform float uStrength;
        void main() {
          float across = 1.0 - abs( vUv.x );
          float ripple = 0.55 + 0.45 * sin( vUv.y * 46.0 + vUv.x * 3.0 );
          float a = across * across * ( 1.0 - vUv.y ) * ripple;
          gl_FragColor = vec4( vC * a * 0.9 * uStrength * vA, 1.0 );
        }`,
      transparent: true, depthWrite: false, blending: AdditiveBlending,
    });
    mat.name = 'sth-far-streaks';
    streaks = new Mesh(sg, mat);
    streaks.name = 'sth lamp reflections';
    streaks.frustumCulled = false;
    streaks.renderOrder = 2;
    b.scene.add(streaks);
  }
  // Off by day: nothing to draw.
  b.ticks.push(() => { points.visible = strength.value > 0; if (streaks) streaks.visible = strength.value > 0; });
  return { points, streaks, count: pos.length / 3 };
}

/**
 * The town at night as the heights see it (the cliff path, the sled hill): the lanes glow
 * warm between the roofs, as the lamp pools on their setts and the lit shop windows add up
 * seen from 100 m and more, and a faint haze of the town's light hangs over the island.
 *
 * One draw of soft additive sheets: a sheet over each lane and the square a few metres up (the
 * roofs in front hide what they should), and one tall sheet over the middle of the island that
 * turns to the eye. Drawn only from high up (eye 12 m and more over the island's ground) and
 * only at dusk and night: from the lanes, the bridges and the square it is not drawn at all.
 */
export function buildTownGlow(b: OpenBuild, lanes: readonly { rect: { x0: number; x1: number; z0: number; z1: number } }[]): Mesh {
  const strength = { value: 0 };
  b.tints.push({ apply: (hour) => { strength.value = STRENGTH[hour] ?? 0; } });
  const pos: number[] = [];
  const uv: number[] = [];
  const kind: number[] = [];
  const index: number[] = [];
  let n = 0;
  const sheet = (corners: number[][], k: number, uvs: number[][]): void => {
    for (let i = 0; i < 4; i++) { pos.push(...corners[i]); uv.push(...uvs[i]); kind.push(k); }
    index.push(n, n + 2, n + 1, n, n + 3, n + 2);
    n += 4;
  };
  for (const l of lanes) {
    const r = l.rect;
    const w = Math.min(r.x1 - r.x0, r.z1 - r.z0);
    if (w < 2) continue;
    const y = Math.max(ground(r.x0 + 0.3, r.z0 + 0.3), ground(r.x1 - 0.3, r.z1 - 0.3), ground((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2)) + 3.4;
    // uv: x across the lane (-1..1), y along it (0..1); which way is across depends on the lane.
    const alongX = r.x1 - r.x0 > r.z1 - r.z0;
    const c = [[r.x0, y, r.z0], [r.x1, y, r.z0], [r.x1, y, r.z1], [r.x0, y, r.z1]];
    sheet(c, 0, alongX ? [[-1, 0], [-1, 1], [1, 1], [1, 0]] : [[-1, 0], [1, 0], [1, 1], [-1, 1]]);
  }
  // The haze: centred on the island, turned to the eye in the shader (corner in uv, size in position).
  sheet([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], 1, [[-1, 0], [1, 0], [1, 1], [-1, 1]]);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('kind', new Float32BufferAttribute(kind, 1));
  g.setIndex(index);
  const mat = new ShaderMaterial({
    uniforms: { uStrength: strength },
    vertexShader: `
      attribute float kind; varying vec2 vUv; varying float vK; varying float vA; varying float vPool;
      void main() {
        vec3 p = position;
        if ( kind > 0.5 ) {
          // 300 m wide and 70 tall over the island's middle, facing the eye about the upright.
          vec2 to = normalize( cameraPosition.xz - vec2( 0.0, -10.0 ) + vec2( 1e-4 ) );
          vec2 side = vec2( -to.y, to.x );
          p = vec3( 0.0, -2.0, -10.0 ) + vec3( side.x, 0.0, side.y ) * uv.x * 150.0 + vec3( 0.0, uv.y * 70.0, 0.0 );
        }
        vec4 w = modelMatrix * vec4( p, 1.0 );
        gl_Position = projectionMatrix * viewMatrix * w;
        vUv = uv; vK = kind;
        // Pools of lamplight along the lane, one every 13 m or so, whichever way it runs.
        vPool = ( w.x + w.z ) * 0.48;
        float d = length( cameraPosition - w.xyz );
        vA = kind > 0.5 ? 1.0 : smoothstep( 35.0, 80.0, d );
      }`,
    fragmentShader: `
      varying vec2 vUv; varying float vK; varying float vA; varying float vPool; uniform float uStrength;
      void main() {
        float a;
        vec3 c;
        if ( vK > 0.5 ) {
          float across = 1.0 - abs( vUv.x );
          a = across * across * exp( -vUv.y * 3.5 ) * 0.11;
          c = vec3( 1.0, 0.6, 0.32 );
        } else {
          float across = 1.0 - vUv.x * vUv.x;
          float ends = smoothstep( 0.0, 0.04, vUv.y ) * smoothstep( 1.0, 0.96, vUv.y );
          float pool = 0.5 + 0.5 * sin( vPool );
          a = across * ends * ( 0.05 + 0.16 * pool * pool );
          c = vec3( 1.0, 0.66, 0.34 );
        }
        gl_FragColor = vec4( c * a * uStrength * vA, 1.0 );
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending,
  });
  mat.name = 'sth-town-glow';
  const mesh = new Mesh(g, mat);
  mesh.name = 'sth town glow';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.visible = false;
  b.scene.add(mesh);
  // Only from the heights, only after dark.
  b.ticks.push((_dt, _now, camera) => { mesh.visible = strength.value > 0 && camera.y > 14 && camera.z > 110; });
  return mesh;
}
