import {
  AdditiveBlending, Color, CylinderGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, Vector3, Vector4,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seeded } from '../world/models';

/** A box of air with no rain in it, e.g. under a roof. */
export interface Dry { x0: number; x1: number; z0: number; z1: number; y: number }
/** A raised floor such as a pavement. */
export interface Raised { x0: number; x1: number; z0: number; z1: number; y: number }

export interface RainOptions {
  lamps: { at: Vector3; color: number; power: number }[];
  dry: Dry[];
  raised: Raised[];
  /** Roof edges that drip. */
  edges: [Vector3, Vector3][];
}

export interface Rain {
  group: Group;
  update: (time: number, eye: Vector3) => void;
  /** Share of the drops that fall, 0..1. */
  density: (k: number) => void;
}

const MAX_LAMPS = 12;
const MAX_BOXES = 10;

const COMMON = /* glsl */`
  uniform float time; uniform vec3 eye;
  uniform vec3 lampAt[${MAX_LAMPS}]; uniform vec3 lampColor[${MAX_LAMPS}];
  uniform vec4 dryBox[${MAX_BOXES}]; uniform float dryY[${MAX_BOXES}];
  uniform vec4 raisedBox[${MAX_BOXES}]; uniform float raisedY[${MAX_BOXES}];
  float hash( vec2 p ) { p = fract( p * vec2( 233.34, 851.73 ) ); p += dot( p, p + 23.45 ); return fract( p.x * p.y ); }
  vec3 lightAt( vec3 p ) {
    vec3 c = vec3( 0.035, 0.05, 0.08 );
    for ( int i = 0; i < ${MAX_LAMPS}; i ++ ) { vec3 d = lampAt[ i ] - p; c += lampColor[ i ] / ( 0.6 + dot( d, d ) ); }
    return c;
  }
  bool sheltered( vec3 p ) {
    for ( int i = 0; i < ${MAX_BOXES}; i ++ ) {
      vec4 b = dryBox[ i ];
      if ( p.x > b.x && p.x < b.z && p.z > b.y && p.z < b.w && p.y < dryY[ i ] ) return true;
    }
    return false;
  }
  float groundAt( vec2 p ) {
    float y = 0.0;
    for ( int i = 0; i < ${MAX_BOXES}; i ++ ) {
      vec4 b = raisedBox[ i ];
      if ( p.x > b.x && p.x < b.z && p.y > b.y && p.y < b.w ) y = max( y, raisedY[ i ] );
    }
    return y;
  }
`;

/** Falling rain around the camera, splashes where it lands, drips from roofs, haze under lamps. */
export function rain(o: RainOptions): Rain {
  const group = new Group();
  const lampAt = Array.from({ length: MAX_LAMPS }, (_, i) => o.lamps[i]?.at.clone() ?? new Vector3(0, -100, 0));
  const lampColor = Array.from({ length: MAX_LAMPS }, (_, i) => (o.lamps[i] ? new Color(o.lamps[i].color).multiplyScalar(o.lamps[i].power) : new Color(0)));
  const box = (list: { x0: number; x1: number; z0: number; z1: number; y: number }[]): { b: Vector4[]; y: number[] } => ({
    b: Array.from({ length: MAX_BOXES }, (_, i) => (list[i] ? new Vector4(list[i].x0, list[i].z0, list[i].x1, list[i].z1) : new Vector4(0, 0, -1, -1))),
    y: Array.from({ length: MAX_BOXES }, (_, i) => list[i]?.y ?? 0),
  });
  const dry = box(o.dry);
  const raised = box(o.raised);
  const shared = {
    time: { value: 0 }, eye: { value: new Vector3() },
    lampAt: { value: lampAt }, lampColor: { value: lampColor },
    dryBox: { value: dry.b }, dryY: { value: dry.y }, raisedBox: { value: raised.b }, raisedY: { value: raised.y },
  };
  const random = seeded(77);

  // Streaks: a thin quad per drop, stretched along its fall and turned to the eye.
  const STREAKS = 9000;
  const quad = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const streaks = new InstancedBufferGeometry().copy(quad as unknown as InstancedBufferGeometry);
  streaks.instanceCount = STREAKS;
  const seeds = new Float32Array(STREAKS * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = random();
  streaks.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));
  const streakMat = new ShaderMaterial({
    uniforms: { ...shared, span: { value: new Vector3(24, 12, 24) } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */`
      ${COMMON}
      uniform vec3 span;
      attribute vec4 seed;
      varying float vAlpha; varying vec3 vColor; varying vec2 vUv;
      void main() {
        float speed = 7.5 + seed.w * 2.5;
        vec3 vel = vec3( 0.9, -speed, 0.35 );
        vec3 origin = eye - span * 0.5;
        vec3 p = mod( seed.xyz * span + vel * time - origin, span ) + origin;
        vec3 dir = normalize( vel );
        vec3 side = normalize( cross( dir, normalize( eye - p ) ) );
        float len = speed * 0.032;
        vec3 w = p + side * position.x * 0.0055 + dir * position.y * len;
        float dist = length( p - eye );
        vAlpha = smoothstep( 0.35, 1.4, dist ) * ( 1.0 - smoothstep( span.x * 0.32, span.x * 0.5, dist ) );
        if ( sheltered( p ) || p.y < groundAt( p.xz ) ) vAlpha = 0.0;
        vColor = lightAt( p );
        vUv = vec2( position.x + 0.5, position.y );
        gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      varying float vAlpha; varying vec3 vColor; varying vec2 vUv;
      void main() {
        float a = vAlpha * ( 1.0 - abs( vUv.x - 0.5 ) * 2.0 ) * sin( vUv.y * 3.14159 );
        gl_FragColor = vec4( vColor * a * 0.55, 1.0 );
      }`,
  });
  const streakMesh = new Mesh(streaks, streakMat);
  streakMesh.frustumCulled = false;
  streakMesh.renderOrder = 5;
  group.add(streakMesh);

  // Splashes: tiny crowns that leap and fall back where drops land.
  const SPLASHES = 1400;
  const splash = new InstancedBufferGeometry().copy(new PlaneGeometry(1, 1).translate(0, 0.5, 0) as unknown as InstancedBufferGeometry);
  splash.instanceCount = SPLASHES;
  const s2 = new Float32Array(SPLASHES * 4);
  for (let i = 0; i < s2.length; i++) s2[i] = random();
  splash.setAttribute('seed', new InstancedBufferAttribute(s2, 4));
  const splashMat = new ShaderMaterial({
    uniforms: { ...shared },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */`
      ${COMMON}
      attribute vec4 seed;
      varying float vAlpha; varying vec3 vColor; varying vec2 vUv; varying float vLife;
      void main() {
        float period = 0.45 + seed.w * 0.35;
        float t = time / period + seed.z * 13.0;
        float cycle = floor( t );
        vLife = fract( t );
        vec2 r = vec2( hash( seed.xy + cycle * 0.173 ), hash( seed.yx * 1.7 + cycle * 0.311 ) );
        vec2 xz = eye.xz + ( r - 0.5 ) * 18.0;
        vec3 p = vec3( xz.x, groundAt( xz ) + 0.002, xz.y );
        float size = ( 0.05 + 0.05 * seed.w ) * smoothstep( 0.0, 0.25, vLife );
        vec3 toEye = eye - p; toEye.y = 0.0; toEye = normalize( toEye );
        vec3 side = normalize( cross( vec3( 0.0, 1.0, 0.0 ), toEye ) );
        vec3 w = p + side * position.x * size * 1.6 + vec3( 0.0, position.y * size, 0.0 );
        float dist = length( p - eye );
        vAlpha = ( 1.0 - smoothstep( 4.0, 9.0, dist ) ) * smoothstep( 0.8, 1.6, dist ) * step( vLife, 0.3 );
        if ( sheltered( p + vec3( 0.0, 0.05, 0.0 ) ) ) vAlpha = 0.0;
        vColor = lightAt( p + vec3( 0.0, 0.3, 0.0 ) );
        vUv = vec2( position.x + 0.5, position.y );
        gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      varying float vAlpha; varying vec3 vColor; varying vec2 vUv; varying float vLife;
      void main() {
        float k = vLife / 0.3;
        // A ring of droplets thrown up and out, then falling back.
        float a = 0.0;
        for ( int i = 0; i < 5; i ++ ) {
          float fi = float( i ) / 4.0 - 0.5;
          vec2 c = vec2( 0.5 + fi * ( 0.25 + 0.6 * k ), 0.08 + ( 1.0 - abs( fi ) * 1.2 ) * sin( k * 3.14159 ) * 0.75 );
          a += smoothstep( 0.075, 0.0, length( ( vUv - c ) * vec2( 1.0, 1.6 ) ) );
        }
        a += smoothstep( 0.12, 0.0, abs( vUv.y - 0.03 ) ) * smoothstep( 0.5, 0.2, abs( vUv.x - 0.5 ) ) * ( 1.0 - k ) * 0.6;
        gl_FragColor = vec4( vColor * a * vAlpha * 0.9, 1.0 );
      }`,
  });
  const splashMesh = new Mesh(splash, splashMat);
  splashMesh.frustumCulled = false;
  splashMesh.renderOrder = 5;
  group.add(splashMesh);

  // Drips running off roof edges.
  const starts: number[] = [];
  for (const [a, b] of o.edges) {
    const n = Math.max(2, Math.round(a.distanceTo(b) * 3.5));
    for (let i = 0; i < n; i++) {
      const k = (i + random() * 0.8) / n;
      starts.push(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k, random());
    }
  }
  const drip = new InstancedBufferGeometry().copy(quad as unknown as InstancedBufferGeometry);
  drip.instanceCount = starts.length / 4;
  drip.setAttribute('start', new InstancedBufferAttribute(new Float32Array(starts), 4));
  const dripMat = new ShaderMaterial({
    uniforms: { ...shared },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    vertexShader: /* glsl */`
      ${COMMON}
      attribute vec4 start;
      varying float vAlpha; varying vec3 vColor; varying vec2 vUv;
      void main() {
        float period = 0.6 + start.w * 1.1;
        float life = fract( time / period + start.w * 5.0 );
        float ground = groundAt( start.xz );
        float drop = start.y - ground;
        float fallTime = sqrt( 2.0 * drop / 9.8 );
        float t = life * period;
        float y = start.y - 0.5 * 9.8 * t * t;
        vec3 p = vec3( start.x, max( y, ground ), start.z );
        float v = min( 9.8 * t, 7.0 );
        vec3 side = normalize( cross( vec3( 0.0, 1.0, 0.0 ), normalize( eye - p ) ) );
        vec3 w = p + side * position.x * 0.007 + vec3( 0.0, position.y * ( 0.02 + v * 0.03 ), 0.0 );
        vAlpha = step( t, fallTime ) * smoothstep( 0.0, 0.08, t ) * ( 1.0 - smoothstep( 8.0, 14.0, length( p - eye ) ) );
        vColor = lightAt( p );
        vUv = vec2( position.x + 0.5, position.y );
        gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
      }`,
    fragmentShader: /* glsl */`
      varying float vAlpha; varying vec3 vColor; varying vec2 vUv;
      void main() {
        float a = vAlpha * ( 1.0 - abs( vUv.x - 0.5 ) * 2.0 ) * smoothstep( 0.0, 0.4, vUv.y );
        gl_FragColor = vec4( vColor * a * 1.4, 1.0 );
      }`,
  });
  const dripMesh = new Mesh(drip, dripMat);
  dripMesh.frustumCulled = false;
  group.add(dripMesh);

  // Haze in the cone under each lamp, where the rain catches the light.
  const coneMat = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { tint: { value: new Color(0xffa04a) } },
    vertexShader: /* glsl */`
      varying float vH; varying float vEdge;
      void main() {
        vH = uv.y;
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vec3 n = normalize( mat3( modelMatrix ) * normal );
        vEdge = abs( dot( n, normalize( cameraPosition - w.xyz ) ) );
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 tint; varying float vH; varying float vEdge;
      void main() { gl_FragColor = vec4( tint * pow( vEdge, 3.0 ) * pow( vH, 2.2 ) * smoothstep( 0.0, 0.35, vH ) * 0.03, 1.0 ); }`,
  });
  // All cones in one batch; normals stay in world space, so no model matrix is needed.
  const cones = o.lamps.filter((l) => l.power >= 0.5).map((l) => new CylinderGeometry(0.12, 1.9, l.at.y - 0.1, 24, 1, true).translate(l.at.x, l.at.y / 2 - 0.05, l.at.z));
  if (cones.length) {
    const cone = new Mesh(mergeGeometries(cones), coneMat);
    cone.renderOrder = 4;
    group.add(cone);
  }

  return {
    group,
    update: (time, eye) => {
      shared.time.value = time;
      shared.eye.value.copy(eye);
    },
    density: (k) => {
      streaks.instanceCount = Math.round(STREAKS * k);
      splash.instanceCount = Math.round(SPLASHES * k);
    },
  };
}
