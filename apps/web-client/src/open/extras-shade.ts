import { DoubleSide, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, Vector4, type Texture } from 'three';
import { SEE_PEOPLE_GLSL, SEE_THROUGH, SEE_THROUGH_GLSL } from '../render/see-through';
import type { Maps } from './extras-bake';

/*
 * The extras' material: a standard material whose vertices are posed from a bone texture.
 *
 * Per instance: `aA` and `aB` are two loops (first row, rows, the frame now as a fraction) with
 * the head's turn in `aA.w` and how far `aB` has faded in over `aA` in `aB.w`; `aTint` dyes the
 * clothes (a light and a turn of hue). Per vertex: four bones heaviest first, the part (which picture) and how much of the
 * head's turn it takes. One program per level of detail; everything else is a uniform.
 */

const VERTEX = /* glsl */ `
uniform highp sampler2D uAnim;
uniform vec4 uHead;
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aTint;
attribute vec4 xIndex;
attribute vec4 xWeight;
attribute vec2 aPart;
varying float vPart;
varying vec4 vTint;
vec3 xRot( vec4 q, vec3 v ) { return v + 2.0 * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }
void xBone( float bone, ivec2 rows, float f, out vec4 q, out vec4 t ) {
  int c = int( bone + 0.5 ) * 2;
  q = texelFetch( uAnim, ivec2( c, rows.x ), 0 );
  t = texelFetch( uAnim, ivec2( c + 1, rows.x ), 0 );
  #ifdef EXTRA_LERP
    vec4 q1 = texelFetch( uAnim, ivec2( c, rows.y ), 0 );
    vec4 t1 = texelFetch( uAnim, ivec2( c + 1, rows.y ), 0 );
    if ( dot( q, q1 ) < 0.0 ) q1 = - q1;
    q = mix( q, q1, f );
    t = mix( t, t1, f );
  #endif
  q = normalize( q );
}
ivec2 xRows( vec3 a, out float f ) {
  float fr = floor( a.z );
  f = a.z - fr;
  return ivec2( int( a.x + fr + 0.5 ), int( a.x + mod( fr + 1.0, a.y ) + 0.5 ) );
}
void xPose( vec3 a, vec3 p, vec3 n, out vec3 P, out vec3 N ) {
  float f;
  ivec2 rows = xRows( a, f );
  P = vec3( 0.0 );
  N = vec3( 0.0 );
  float sum = 0.0;
  for ( int i = 0; i < EXTRA_BONES; i ++ ) {
    float w = xWeight[ i ];
    if ( w <= 0.0 ) continue;
    vec4 q, t;
    xBone( xIndex[ i ], rows, f, q, t );
    vec3 joint = texelFetch( uAnim, ivec2( int( xIndex[ i ] + 0.5 ) * 2, 0 ), 0 ).xyz;
    P += w * ( xRot( q, ( p - joint ) * t.w ) + t.xyz );
    N += w * xRot( q, n );
    sum += w;
  }
  P /= max( sum, 1e-4 );
}
void xSkin( inout vec3 p, inout vec3 n ) {
  vec3 P, N;
  xPose( aA.xyz, p, n, P, N );
  if ( aB.w > 0.004 ) {
    vec3 P2, N2;
    xPose( aB.xyz, p, n, P2, N2 );
    P = mix( P, P2, aB.w );
    N = mix( N, N2, aB.w );
  }
  float turn = aA.w * aPart.y;
  if ( abs( turn ) > 0.003 ) {
    float f;
    ivec2 rows = xRows( aA.xyz, f );
    vec4 q, t;
    xBone( uHead.w, rows, f, q, t );
    vec3 pivot = t.xyz;
    float c = cos( turn ), s = sin( turn );
    vec3 d = P - pivot;
    P = pivot + vec3( c * d.x + s * d.z, d.y, c * d.z - s * d.x );
    N = vec3( c * N.x + s * N.z, N.y, c * N.z - s * N.x );
  }
  p = P;
  n = normalize( N );
  vPart = aPart.x;
  vTint = aTint;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uHeadMap;
uniform sampler2D uHairMap;
varying float vPart;
varying vec4 vTint;
`;

export interface ExtraMaterials { material: MeshStandardMaterial; depth: MeshDepthMaterial }

/**
 * The material of one welded body at one level of detail, and the one its shadow is drawn with.
 * `level` 0 and 1 blend four bones and two frames; 2 takes the heaviest two bones of one frame.
 */
export function extraMaterials(maps: Maps, anim: Texture, head: Vector4, level: number): ExtraMaterials {
  const far = level >= 2;
  const defines = { EXTRA_BONES: far ? 2 : 4, ...(far ? {} : { EXTRA_LERP: '' }) };
  const uniforms = { uAnim: { value: anim }, uHead: { value: head }, uHeadMap: { value: maps.head ?? maps.body }, uHairMap: { value: maps.hair ?? maps.body } };
  const material = new MeshStandardMaterial({
    name: 'extras', map: maps.body ?? maps.head, vertexColors: true, roughness: 0.86, metalness: 0, envMapIntensity: 0.5, side: DoubleSide,
  });
  material.defines = { ...material.defines, ...defines };
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, SEE_THROUGH);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 xP = position;\nxSkin( xP, objectNormal );')
      .replace('#include <begin_vertex>', 'vec3 transformed = xP;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT}\n${SEE_THROUGH_GLSL}\n${SEE_PEOPLE_GLSL}`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nseePeople( - vViewPosition * mat3( viewMatrix ) );')
      .replace('#include <map_fragment>', /* glsl */ `
        vec4 xBody = texture2D( map, vMapUv );
        vec4 xHead = texture2D( uHeadMap, vMapUv );
        vec4 xHair = texture2D( uHairMap, vMapUv );
        vec4 xTex = vPart < 0.5 ? xBody : vPart < 1.5 ? xHead : vPart < 2.5 ? xHair : vec4( 1.0 );
        if ( vPart > 1.5 && vPart < 2.5 && xTex.a < 0.42 ) discard;
        // Skin and what the body wears are seen from outside only (a head open at the back shows no inside); hair and cloth from both sides.
        if ( vPart < 1.5 && ! gl_FrontFacing ) discard;
        diffuseColor.rgb *= xTex.rgb;`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        // Clothes take the whole dye, what the body's own picture wears takes half of it, faces and hair none.
        if ( vPart > 2.5 ) {
          // Cloth is also turned round the grey axis: one coat in many colours.
          float xc = cos( vTint.a ), xs = sin( vTint.a );
          vec3 xk = vec3( 0.57735 );
          vec3 xd = diffuseColor.rgb;
          diffuseColor.rgb = max( xd * xc + cross( xk, xd ) * xs + xk * dot( xk, xd ) * ( 1.0 - xc ), 0.0 ) * vTint.rgb;
        } else diffuseColor.rgb *= mix( vec3( 1.0 ), vTint.rgb, vPart < 0.5 ? 0.5 : 0.0 );`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vPart < 0.5 ? 0.86 : vPart < 1.5 ? 0.6 : vPart < 2.5 ? 0.74 : 1.0;')
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        if ( vPart > 1.5 && vPart < 2.5 ) {
          vec3 xEye = normalize( vViewPosition );
          if ( dot( normal, xEye ) < 0.0 ) normal = - normal;
          normal = normalize( normal + xEye * 0.45 );
        }`);
  };
  material.customProgramCacheKey = () => `extras|${far ? 2 : 4}`;

  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
  depth.defines = { ...depth.defines, ...defines };
  depth.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uAnim: uniforms.uAnim, uHead: uniforms.uHead });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX}`)
      .replace('#include <begin_vertex>', 'vec3 xP = position;\nvec3 xN = vec3( 0.0, 1.0, 0.0 );\nxSkin( xP, xN );\nvec3 transformed = xP;');
  };
  depth.customProgramCacheKey = () => `extras depth|${far ? 2 : 4}`;
  return { material, depth };
}
