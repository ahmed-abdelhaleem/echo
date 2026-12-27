import {
  AdditiveBlending, BufferGeometry, Color, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, DataTexture, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, Mesh, MeshStandardMaterial, PlaneGeometry, RGFormat, ShaderMaterial, UnsignedByteType,
  type Vector3,
} from 'three';
import { AIR, FOG_GLSL, SKY_GLSL } from './town-sky-dome';
import { SEA, terrainHeight } from './town-land-ground';
import { seeded } from '../world/models';
import { shoreDistance } from './town-plan';

/** The area the shore map covers, and how far either side of the shore it measures. */
export const SHORE_MAP = { x0: -560, x1: 560, z0: -440, z1: 420, size: 512, range: 24 };

/** Distance to the shore baked into a small texture, so the sea knows where to foam and shoal. */
export function shoreTexture(): DataTexture {
  const { x0, x1, z0, z1, size, range } = SHORE_MAP;
  const data = new Uint8Array(size * size * 2);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = x0 + ((i + 0.5) / size) * (x1 - x0);
      const z = z0 + ((j + 0.5) / size) * (z1 - z0);
      const d = Math.min(Math.max(shoreDistance(x, z), -range), range);
      data[(j * size + i) * 2] = Math.round(((d + range) / (2 * range)) * 255);
      // Green: how shallow the water is near the shore; 0 where it drops away at a wall or a cliff.
      const floor = d > -8 && d < 1 ? terrainHeight(x, z) : d >= 1 ? SEA : SEA - 9;
      data[(j * size + i) * 2 + 1] = Math.round(Math.min(Math.max(1 - (SEA - floor) / 2.5, 0), 1) * 255);
    }
  }
  const t = new DataTexture(data, size, size, RGFormat, UnsignedByteType);
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * Slopes of a tiling field of small waves: a sum of waves whose frequencies are whole
 * numbers, so the map repeats seamlessly. Red and green hold the slope along x and z.
 */
export function rippleTexture(size = 256): DataTexture {
  const r = seeded(61);
  const waves = Array.from({ length: 40 }, () => {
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
    for (const w of waves) {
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
  const t = new DataTexture(data, size, size);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/**
 * The sea to the horizon: a gentle swell in the mesh, ripples in the shader, the sky's own
 * colours in the reflection, a glitter path under the sun or moon, foam along the shore and
 * a lighter, shallower colour close in.
 */
export function sea(): { mesh: Mesh; follow: (camera: Vector3) => void } {
  const STEP = 8;
  const g = new PlaneGeometry(1320, 1320, 165, 165).rotateX(-Math.PI / 2);
  const material = new ShaderMaterial({
    uniforms: {
      ...AIR,
      uShore: { value: shoreTexture() },
      uRipple: { value: rippleTexture() },
      uDeep: { value: new Color(0x0b1f2a) },
      uShallow: { value: new Color(0x26443f) },
    },
    fog: false,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      varying float vSwell;
      float swell( vec2 p ) {
        return sin( dot( p, vec2( 0.021, 0.034 ) ) + uTime * 0.55 ) * 0.09
             + sin( dot( p, vec2( -0.047, 0.029 ) ) + uTime * 0.83 ) * 0.05
             + sin( dot( p, vec2( 0.08, 0.06 ) ) + uTime * 1.3 ) * 0.025;
      }
      void main() {
        vec4 w = modelMatrix * vec4( position, 1.0 );
        vSwell = swell( w.xz );
        w.y += vSwell;
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uShore;
      uniform vec3 uDeep, uShallow;
      varying vec3 vWorld;
      varying float vSwell;
      ${SKY_GLSL}
      ${FOG_GLSL}
      uniform sampler2D uRipple;
      // Ripple slopes from a small tiling map, read at three scales drifting different ways.
      vec2 ripple( vec2 p ) { return texture2D( uRipple, p ).rg * 2.0 - 1.0; }
      void main() {
        vec3 toEye = cameraPosition - vWorld;
        float dist = length( toEye );
        vec3 v = toEye / dist;
        // Ripples fade with distance so the far sea does not shimmer.
        float detail = 1.0 / ( 1.0 + dist * 0.012 );
        vec2 w = vWorld.xz;
        vec2 s = ripple( w * 0.11 + vec2( uTime * 0.021, uTime * 0.013 ) ) * 0.12 * detail
               + ripple( vec2( w.y, -w.x ) * 0.043 + vec2( -uTime * 0.009, uTime * 0.012 ) ) * 0.1 * ( 0.3 + 0.7 * detail )
               + ripple( w * 0.0087 + uTime * 0.0013 ) * 0.018;
        vec3 n = normalize( vec3( -s.x, 1.0, -s.y ) );
        vec3 r = reflect( -v, n );
        r.y = abs( r.y );
        float fres = 0.02 + 0.98 * pow( 1.0 - max( dot( n, v ), 0.0 ), 5.0 );
        vec3 sky = skyBase( r );
        // Shore: 0 at the shore, 1 well out to sea.
        vec2 suv = ( vWorld.xz - vec2( ${SHORE_MAP.x0.toFixed(1)}, ${SHORE_MAP.z0.toFixed(1)} ) ) / vec2( ${(SHORE_MAP.x1 - SHORE_MAP.x0).toFixed(1)}, ${(SHORE_MAP.z1 - SHORE_MAP.z0).toFixed(1)} );
        vec2 shore = texture2D( uShore, suv ).rg;
        float sd = ( shore.r * 2.0 - 1.0 ) * ${SHORE_MAP.range.toFixed(1)};
        // Against a wall the water is deep right up to it: only a thin line laps there.
        float beach = shore.g;
        float off = clamp( -sd / 18.0, 0.0, 1.0 );
        // The body of the water, lit by the sky from above.
        float lightUp = clamp( uLightColor.r + uLightColor.g + uLightColor.b, 0.0, 6.0 ) / 6.0;
        vec3 body = mix( uShallow, uDeep, smoothstep( 0.0, 1.0, off ) ) * ( 0.05 + 0.35 * dot( uZenith + uHorizon, vec3( 0.33 ) ) + 0.1 * lightUp );
        vec3 c = mix( body, sky, fres );
        // Glitter: a sharp highlight on every ripple that faces the light.
        vec3 h = normalize( uLight + v );
        float spec = pow( max( dot( n, h ), 0.0 ), 900.0 ) * 60.0 + pow( max( dot( n, h ), 0.0 ), 120.0 ) * 1.2;
        c += uLightColor * spec * step( 0.0, uLight.y );
        // Foam where small waves break on the rocks and the beach, broken up by noise and moving.
        // Thin lines of foam ride in toward the shore and break up against it; a lacy fringe
        // stays at the water's edge, and the shallows glint with light on the sand below.
        float band = smoothstep( mix( 1.0, 5.0, beach ), 0.0, -sd ) * smoothstep( -0.8, 0.3, -sd );
        float lace = vnoise( vWorld.xz * 2.1 + vec2( uTime * 0.25, -uTime * 0.18 ) ) * vnoise( vWorld.xz * 0.6 - uTime * 0.07 );
        float wave = fract( sd * 0.42 + uTime * 0.16 + vnoise( vWorld.xz * 0.07 ) * 1.6 );
        float crest = smoothstep( 0.0, 0.05, wave ) * smoothstep( 0.2, 0.05, wave ) * ( 0.25 + 1.6 * lace );
        float edge = lace * mix( 1.2, 2.4, beach ) * smoothstep( mix( 0.5, 1.4, beach ), 0.0, -sd );
        float foam = clamp( band * ( crest * smoothstep( 5.0, 0.8, -sd ) + edge ) - 0.12, 0.0, 1.0 );
        vec3 foamColor = uHorizon * 0.4 + uLightColor * 0.22 + uZenith * 0.25 + vec3( 0.06 );
        float shallow = smoothstep( 6.0, 0.5, -sd ) * ( 1.0 - fres ) * beach;
        float glint = vnoise( vWorld.xz * 1.3 + vec2( uTime * 0.21, uTime * 0.13 ) ) * vnoise( vWorld.xz * 1.9 - vec2( uTime * 0.17, -uTime * 0.11 ) );
        c += uShallow * uLightColor * smoothstep( 0.25, 0.6, glint ) * shallow * 0.18;
        c = mix( c, foamColor, foam * 0.85 );
        c = mix( c, uFog, fogAmount( dist, uFogDensity ) );
        gl_FragColor = vec4( c, 1.0 );
      }`,
  });
  const mesh = new Mesh(g, material);
  mesh.name = 'sea';
  mesh.position.y = SEA;
  mesh.frustumCulled = false;
  // The mesh moves with the camera by whole cells, so the swell never swims.
  const follow = (camera: Vector3): void => { mesh.position.set(Math.round(camera.x / STEP) * STEP, SEA, Math.round(camera.z / STEP) * STEP); };
  return { mesh, follow };
}

/** A low dark coast across the bay, its villages lit after dark. */
export function farCoast(): { land: Mesh; lights: Float32Array } {
  const pos: number[] = [];
  const index: number[] = [];
  const lights: number[] = [];
  // A long low ridge with a couple of rounded summits, tapering into the sea at both ends.
  const ridge = (k: number): number => {
    const ends = Math.sin(Math.min(Math.max(k, 0), 1) * Math.PI) ** 0.6;
    return 4 + ends * (16 + 14 * Math.sin(k * 7.1 + 0.6) * Math.sin(k * 2.3) + 6 * Math.sin(k * 23) * Math.sin(k * 5.3));
  };
  // From the south-west round to the south, about half a kilometre out.
  const a0 = 2.2;
  const a1 = 1.62;
  const N = 140;
  for (let i = 0; i <= N; i++) {
    const k = i / N;
    const a = a0 + (a1 - a0) * k;
    const r = 520 + 30 * Math.sin(k * 9);
    const x = Math.cos(a) * r - 60;
    const z = Math.sin(a) * r + 60;
    const top = ridge(k);
    pos.push(x, SEA - 1, z, x + Math.cos(a) * 25, SEA + top, z + Math.sin(a) * 25, x + Math.cos(a) * 90, SEA + top * 0.8, z + Math.sin(a) * 90);
    if (i > 0) {
      const b = (i - 1) * 3;
      const c = i * 3;
      index.push(b, c, b + 1, b + 1, c, c + 1, b + 1, c + 1, b + 2, b + 2, c + 1, c + 2);
    }
    // Villages along the water's edge and a few farms up the slopes.
    if (i % 3 === 0 && Math.sin(i * 1.7) > -0.2) lights.push(x - Math.cos(a) * 1.5, SEA + 0.8 + (i % 5) * 0.4, z - Math.sin(a) * 1.5);
    if (i % 11 === 0) lights.push(x + Math.cos(a) * 12, SEA + top * 0.45, z + Math.sin(a) * 12);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  const m = new ShaderMaterial({
    uniforms: AIR,
    fog: false,
    side: DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      ${SKY_GLSL}
      ${FOG_GLSL}
      void main() {
        float d = length( cameraPosition - vWorld );
        // A silhouette: darker than the haze behind it, lifted by the same haze.
        vec3 c = mix( uHorizon, uZenith, 0.5 ) * 0.42 + uLightColor * 0.03;
        c = mix( c, uFog, fogAmount( d, uFogDensity * 0.62 ) * 0.9 );
        gl_FragColor = vec4( c, 1.0 );
      }`,
  });
  const land = new Mesh(g, m);
  land.name = 'far coast';
  land.frustumCulled = false;
  return { land, lights: new Float32Array(lights) };
}

/** Shared dark-water material for small still pools such as the pond. */
export function stillWater(): MeshStandardMaterial {
  return new MeshStandardMaterial({ name: 'still water', color: 0x1d2b26, roughness: 0.06, metalness: 0.0, envMapIntensity: 1.4 });
}


/**
 * Lamps by the water drawn again on its surface: a soft column below each lamp's mirror
 * image, laid onto the sea so the water's own depth hides it behind walls and boats, broken
 * up by the swell. Lit only after dark.
 */
export function lampReflections(lamps: { at: Vector3; color: number }[]): { mesh: Mesh; setOn: (on: number) => void } {
  const near = lamps.filter((l) => Math.abs(shoreDistance(l.at.x, l.at.z)) < 7 && l.at.y > SEA + 1 && Math.abs(l.at.x) < 260 && Math.abs(l.at.z) < 260);
  const quad = new PlaneGeometry(1, 1);
  const g = new InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('uv', quad.attributes.uv);
  const at = new Float32Array(near.length * 3);
  const tone = new Float32Array(near.length * 3);
  const c = new Color();
  near.forEach((l, i) => {
    at.set([l.at.x, l.at.y, l.at.z], i * 3);
    c.set(l.color);
    tone.set([c.r, c.g, c.b], i * 3);
  });
  g.setAttribute('lamp', new InstancedBufferAttribute(at, 3));
  g.setAttribute('tone', new InstancedBufferAttribute(tone, 3));
  g.instanceCount = near.length;
  const material = new ShaderMaterial({
    uniforms: { ...AIR, uOn: { value: 0 }, uSea: { value: SEA + 0.19 } },
    transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 lamp;
      attribute vec3 tone;
      uniform float uSea;
      varying vec2 vUv;
      varying vec3 vTone;
      varying float vDepth;
      void main() {
        vUv = uv;
        vTone = tone;
        // The lamp's image under the water, and a tall narrow card around it facing the viewer.
        vec3 image = vec3( lamp.x, 2.0 * uSea - lamp.y, lamp.z );
        vec3 toCam = cameraPosition - image;
        vec3 side = normalize( cross( vec3( 0.0, 1.0, 0.0 ), toCam ) );
        float h = ( lamp.y - uSea ) * 2.2;
        vec3 p = image + side * position.x * 1.1 + vec3( 0.0, ( position.y - 0.5 ) * h, 0.0 );
        // Where the line from the eye to that point meets the water.
        float t = ( cameraPosition.y - uSea ) / max( cameraPosition.y - p.y, 0.05 );
        vec3 w = cameraPosition + ( p - cameraPosition ) * clamp( t, 0.0, 60.0 );
        vDepth = length( w - cameraPosition );
        gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOn;
      varying vec2 vUv;
      varying vec3 vTone;
      varying float vDepth;
      ${SKY_GLSL}
      ${FOG_GLSL}
      void main() {
        float across = exp( -pow( ( vUv.x - 0.5 ) * 4.2, 2.0 ) );
        float along = smoothstep( 0.0, 0.25, vUv.y ) * smoothstep( 1.0, 0.55, vUv.y );
        float broken = 0.35 + 0.65 * vnoise( vec2( vUv.x * 6.0, vUv.y * 38.0 - uTime * 1.6 ) );
        float k = across * along * broken * uOn * ( 1.0 - fogAmount( vDepth, uFogDensity ) );
        gl_FragColor = vec4( vTone * k * 1.3, 1.0 );
      }`,
  });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.name = 'lamp reflections';
  return { mesh, setOn: (on) => { material.uniforms.uOn.value = on; mesh.visible = on > 0; } };
}
