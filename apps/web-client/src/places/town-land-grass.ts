import {
  BufferGeometry, Color, DataTexture, DataUtils, Float32BufferAttribute, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh,
  MeshStandardMaterial, RGBAFormat, UnsignedByteType, type Scene, type Texture,
} from 'three';
import { seeded } from '../world/models';
import { AIR } from './town-sky-dome';

/** The ground the grass map covers: the town and its near hills, one texel a metre. */
export const GRASS_MAP = { x0: -300, x1: 300, z0: -250, z1: 130 };
/** Side of the square of grass that travels with the camera, and where the blades thin out. */
const SIZE = 28;
const NEAR = 8;
const FAR = 13.8;
/** Clumps per square metre, and blades in each. */
const DENSITY = 20;
const BLADES = 8;
/** Blade height in metres: mown lawn, and the long grass of the headland. */
const LAWN = 0.075;
const WILD = 0.55;

/** What the grass needs to know about one spot of ground. */
export interface GrassCell {
  y: number;
  /** How thickly it grows, 0..1. */
  grow: number;
  /** 0 mown short, 1 left long. */
  long: number;
  /** The ground's own tint there, so blades and the ground under them are one colour. */
  tint: Color;
}

/** The average colour of a ground texture, linear, so blades can start the colour the ground is. */
export function averageColour(t: Texture, fallback: number): Color {
  const out = new Color(fallback);
  const img = t.image as CanvasImageSource | undefined;
  if (!img || typeof document === 'undefined') return out;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(img, 0, 0, 8, 8);
    const d = x.getImageData(0, 0, 8, 8).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
    const n = (d.length / 4) * 255;
    out.setRGB(r / n, g / n, b / n).convertSRGBToLinear();
  } catch { /* an image the canvas cannot read: keep the fallback */ }
  return out;
}

/**
 * Grass that reads as grass close to the camera: a fine sward of thin blades in a square that
 * follows the camera, each clump finding its height, how thick and how long it grows and the
 * ground's tint from small maps. The roots are the ground's own colour, so there is no edge
 * where the blades end; the tips are paler and let the low sun through. The CPU never
 * touches it after the start.
 */
export function grass(scene: Scene, ground: (x: number, z: number) => GrassCell, root: Color): Mesh {
  const { x0, x1, z0, z1 } = GRASS_MAP;
  const w = x1 - x0;
  const h = z1 - z0;
  const data = new Uint16Array(w * h * 4);
  const tints = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const g = ground(x0 + i + 0.5, z0 + j + 0.5);
    const k = (j * w + i) * 4;
    data[k] = DataUtils.toHalfFloat(g.y);
    data[k + 1] = DataUtils.toHalfFloat(g.grow);
    data[k + 2] = DataUtils.toHalfFloat(g.long);
    // Tints run a little over 1; stored at 0.8 so they fit a byte.
    tints[k] = Math.min(255, g.tint.r * 0.8 * 255);
    tints[k + 1] = Math.min(255, g.tint.g * 0.8 * 255);
    tints[k + 2] = Math.min(255, g.tint.b * 0.8 * 255);
    tints[k + 3] = 255;
  }
  const map = new DataTexture(data, w, h, RGBAFormat, HalfFloatType);
  const tintMap = new DataTexture(tints, w, h, RGBAFormat, UnsignedByteType);
  for (const t of [map, tintMap]) { t.magFilter = t.minFilter = LinearFilter; t.needsUpdate = true; }

  // One clump: thin blades, each a single bent triangle narrowing to its tip.
  const blade = new BufferGeometry();
  const pos: number[] = [];
  const uv: number[] = [];
  const r = seeded(13);
  for (let b = 0; b < BLADES; b++) {
    const a = r() * Math.PI;
    // Spread over the clump's whole share of ground, so the blades read as an even sward.
    const ox = (r() - 0.5) * 0.3;
    const oz = (r() - 0.5) * 0.3;
    const tall = 0.65 + r() * 0.7;
    const wide = 0.006 + r() * 0.005;
    const lean = (r() - 0.5) * 0.5;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    pos.push(ox - ca * wide, 0, oz - sa * wide, ox + ca * wide, 0, oz + sa * wide, ox + sa * lean, tall, oz - ca * lean);
    uv.push(0.5, 0, 0.5, 0, 0.5, 1);
  }
  blade.setAttribute('position', new Float32BufferAttribute(pos, 3));
  blade.setAttribute('uv', new Float32BufferAttribute(uv, 2));

  const count = Math.round(SIZE * SIZE * DENSITY);
  const spots = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    spots[i * 4] = r() * SIZE;
    spots[i * 4 + 1] = r() * SIZE;
    spots[i * 4 + 2] = r();
    spots[i * 4 + 3] = r() * Math.PI * 2;
  }
  const g = new InstancedBufferGeometry();
  g.index = null;
  g.setAttribute('position', blade.attributes.position);
  g.setAttribute('normal', new Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', blade.attributes.uv);
  g.setAttribute('spot', new InstancedBufferAttribute(spots, 4));
  g.instanceCount = count;

  const m = new MeshStandardMaterial({ name: 'grass blades', color: root, roughness: 0.9, side: 2, envMapIntensity: 0.15 });
  const f = (n: number): string => n.toFixed(1);
  // The two maps reach the shader only through the hook below, where nothing that frees a
  // scene can find them: they go when the blades' material does.
  m.addEventListener('dispose', () => { map.dispose(); tintMap.dispose(); });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uGrass: { value: map }, uGrassTint: { value: tintMap }, uTime: AIR.uTime, uLight: AIR.uLight, uLightColor: AIR.uLightColor });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 spot;
        uniform sampler2D uGrass, uGrassTint;
        uniform float uTime;
        varying float vTip;
        varying float vLong;
        varying vec3 vTint;
        varying vec3 vToEye;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );')
      .replace('#include <begin_vertex>', /* glsl */ `
        vec2 world = spot.xy + ${f(SIZE)} * floor( ( cameraPosition.xz - spot.xy ) / ${f(SIZE)} + 0.5 );
        vec2 tuv = ( world - vec2( ${f(x0)}, ${f(z0)} ) ) / vec2( ${f(w)}, ${f(h)} );
        vec3 cell = texture2D( uGrass, tuv ).rgb;
        float d = distance( world, cameraPosition.xz );
        float near = smoothstep( ${f(FAR)}, ${f(NEAR)}, d );
        // Thins out with distance rather than shrinking, so the far edge has no line.
        float alive = step( spot.z, cell.y * near );
        float tall = mix( ${LAWN}, ${WILD}, cell.z ) * ( 0.6 + 0.8 * fract( spot.w * 7.13 ) ) * ( 0.55 + 0.45 * cell.y ) * alive;
        float c = cos( spot.w ), s = sin( spot.w );
        vec3 transformed = vec3( c * position.x - s * position.z, position.y * tall, s * position.x + c * position.z );
        float sway = sin( uTime * 1.7 + world.x * 0.3 + world.y * 0.2 ) * 0.05 + sin( uTime * 3.1 + world.x ) * 0.02;
        transformed.xz += vec2( sway, sway * 0.6 ) * uv.y * tall * 2.5;
        transformed += vec3( world.x, cell.x, world.y );
        vTip = uv.y;
        vLong = cell.z;
        vTint = texture2D( uGrassTint, tuv ).rgb * 1.25 * ( 0.88 + 0.24 * fract( spot.w * 3.7 ) );
        vToEye = cameraPosition - transformed;`);
    s.fragmentShader = s.fragmentShader
      // Both faces keep the upward normal, or every blade seen from behind turns dark.
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;')
      .replace('#include <common>', '#include <common>\nuniform vec3 uLight, uLightColor;\nvarying float vTip;\nvarying float vLong;\nvarying vec3 vTint;\nvarying vec3 vToEye;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        // The root is the ground's colour; the tip paler and drier.
        diffuseColor.rgb *= vTint * mix( vec3( 1.0 ), mix( vec3( 1.32, 1.26, 0.92 ), vec3( 1.75, 1.5, 0.85 ), vLong ), vTip * vTip );`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        // Looking toward a low sun, it shines through the tips.
        float through = pow( max( dot( normalize( -vToEye ), uLight ), 0.0 ), 4.0 );
        totalEmissiveRadiance += diffuseColor.rgb * uLightColor * through * vTip * ( 0.3 + 0.4 * vLong );`);
  };
  m.customProgramCacheKey = () => 'town-grass-2';
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.name = 'grass';
  scene.add(mesh);
  return mesh;
}
