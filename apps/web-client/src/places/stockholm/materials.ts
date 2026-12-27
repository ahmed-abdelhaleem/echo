import { Color, DoubleSide, MeshStandardMaterial, Vector3, type Material } from 'three';
import type { OpenBuild } from '../../open/build';
import { patch } from '../../open/patch';
import type { Snow } from '../../open/snow';
import { icicleMaterial } from '../../open/snow';
import type { Hour } from '../../play/beats';
import { Batch } from './batch';
import { NEEDLES } from './spruce';

/**
 * One palette for the whole old town, so every lane is a handful of draw calls: lime-washed
 * plaster, granite, black sheet metal, painted wood, iron, glass with an Advent light behind
 * it, things that glow, snow and ice. Colours come per vertex.
 */

/** sRGB hex from the research notes (stockholm.md 4), the lime colours of the fronts. */
export const LIME = {
  ochre: 0xd8a445, straw: 0xe6c681, orange: 0xc8743c, rust: 0x9a3e2b, pink: 0xd8a894, white: 0xece4d2, green: 0xa3aa8e,
  // A few more shades of the same family, so no two neighbours match.
  sand: 0xdcb98a, salmon: 0xd99a72, umber: 0xb5653a, cream: 0xf0dfb8, oxblood: 0x7e3426, grey: 0xc9c3b4,
} as const;
export const FRONTS: readonly number[] = [LIME.ochre, LIME.straw, LIME.orange, LIME.rust, LIME.white, LIME.pink, LIME.sand, LIME.salmon, LIME.umber, LIME.cream, LIME.oxblood, LIME.green, LIME.grey, LIME.ochre, LIME.straw];
export const INK = { frame: 0xf2eee4, door: [0x3b2a20, 0x2f4a3b, 0x5a2a22, 0x23303f, 0x4a3a2a] as const, granite: 0x8a8781, sandstone: 0xb8a990, iron: 0x1e1e1f, roof: 0x2d2f33, roofRed: 0x6b2e22, copper: 0x6f9f8c, hut: 0x8e2a22, hutTrim: 0xf0e8d8 } as const;

/** How bright the rooms and the Advent lights are at each hour (rooms, decorations). */
const GAINS: Record<Hour, [number, number]> = { golden: [0.32, 0.75], night: [1.0, 1.25], late: [1.05, 1.45] };

export type Key = 'lime' | 'stone' | 'setts' | 'roof' | 'paint' | 'wood' | 'iron' | 'copper' | 'glass' | 'glow' | 'snow' | 'ice' | 'goods';
export const KEYS: readonly Key[] = ['lime', 'stone', 'setts', 'roof', 'paint', 'wood', 'iron', 'copper', 'glass', 'glow', 'snow', 'ice', 'goods'];

export interface Palette {
  m: Record<Key, Material>;
  /** The place's one batch, shared by every builder and made into meshes by `flush`. */
  batch(): Batch;
  /** A batch of its own, for something that moves (a shutter on its hinge). */
  separate(): Batch;
  /** Make the shared batch's meshes: once, when everything fixed has been added. */
  flush(b: OpenBuild): { meshes: number; triangles: number };
}

/** Take a kit surface (shared: never changed) to one of our own that is tinted per vertex. */
function tinted<M extends MeshStandardMaterial>(m: M, name: string): M {
  const c = patch(m, `sth-tint-${name}`, 1, () => undefined);
  c.vertexColors = true;
  c.color.set(0xffffff);
  c.name = `sth-${name}`;
  return c;
}

/**
 * Old plaster: the lime wash patchy and worn over the plaster's own texture, a little greyer in
 * blotches a metre or two across, and faint streaks running down from where water has run. In
 * world space, so the walls of one house and the next differ and nothing repeats along a lane.
 */
function worn(m: MeshStandardMaterial): MeshStandardMaterial {
  const c = patch(m, 'sth-lime-worn', 1, (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWornW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWornW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWornW;
        float wnH( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
        float wnN( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( wnH( i ), wnH( i + vec2( 1.0, 0.0 ) ), f.x ), mix( wnH( i + vec2( 0.0, 1.0 ) ), wnH( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float along = vWornW.x + vWornW.z;
          float blot = wnN( vec2( along, vWornW.y ) * 0.7 ) * 0.6 + wnN( vec2( along, vWornW.y ) * 2.3 + 5.1 ) * 0.4;
          float streak = wnN( vec2( along * 4.0, vWornW.y * 0.25 ) );
          float wear = mix( 0.9, 1.04, smoothstep( 0.25, 0.75, blot ) ) * mix( 0.93, 1.0, smoothstep( 0.2, 0.6, streak ) );
          diffuseColor.rgb *= wear;
        }`);
  });
  c.name = 'sth-lime';
  m.dispose();
  return c;
}

const flat = (name: string, roughness: number, metalness = 0, extra: Partial<MeshStandardMaterial> = {}): MeshStandardMaterial => {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness, metalness, vertexColors: true, envMapIntensity: 0.6 });
  Object.assign(m, extra);
  m.name = `sth-${name}`;
  return m;
};

export async function palette(b: OpenBuild, snow: Snow): Promise<Palette> {
  const k = b.kit;
  const [plaster, granite, setts, metal, wood] = await Promise.all([
    k.surface('painted_plaster_wall', { size: 2.8, grey: true, normal: 0.8 }),
    k.surface('concrete_pavement_02', { size: 1.8, grey: true, normal: 0.7, roughness: 0.92 }),
    k.surface('cobblestone_square', { size: 2.2, grey: true, normal: 1, env: 0.6 }),
    k.surface('corrugated_iron', { size: 0.9, grey: true, env: 0.7, normal: 0.6 }),
    k.surface('dark_wood', { size: 1.4, grey: true }),
  ]);
  const own = b.own;
  // Snow lies on what faces up: sills, cornices, ledges, the tops of lanterns, roofs.
  // The plaster of the walls takes no snow: a wall is upright, and the snow shader on every wall
  // pixel of a lane was the dearest thing in the picture. Snow lies on sills, cornices and ledges
  // (stone and paint below, and the white lips the houses build themselves).
  const lime = own.add(worn(tinted(plaster, 'lime-base')));
  const stone = own.add(snow.lying(tinted(granite, 'stone'), { cover: 0.85, drift: 0.5, prints: 0 }));
  // Cleared and gritted: snow only in the joints, a little at the walls' feet.
  const ground = own.add(snow.lying(tinted(setts, 'setts'), { cover: 0.22, drift: 0.9, dirt: 0.55, prints: 0.02, joints: 0.75 }));
  (ground as MeshStandardMaterial).roughness = 0.55;
  const roofBase = tinted(metal, 'roof');
  roofBase.roughness = 0.42;
  roofBase.metalness = 0.35;
  const roof = own.add(snow.lying(roofBase, { cover: 1, drift: 0.55, prints: 0 }));
  roofBase.dispose();
  const paint = own.add(snow.lying(flat('paint', 0.55), { cover: 0.9, drift: 0.3, prints: 0 }));
  const timber = own.add(snow.lying(tinted(wood, 'wood'), { cover: 0.9, drift: 0.4, prints: 0 }));
  const iron = own.add(snow.lying(flat('iron', 0.45, 0.6), { cover: 0.8, drift: 0.3, prints: 0 }));
  const copper = own.add(snow.lying(flat('copper', 0.6, 0.2), { cover: 0.7, drift: 0.6, prints: 0 }));
  const glass = own.add(adventGlass(b));
  const glowBase = flat('glow', 0.4, 0, { color: new Color(0x111111), emissive: new Color(0xffffff), emissiveIntensity: 1 });
  const glow = own.add(patch(glowBase, 'sth-glow-vcolor', 1, (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;');
  }));
  glowBase.dispose();
  glow.name = 'sth-glow';
  b.glows.push({ material: glow, golden: 0.9, night: 2.2, late: 2.4 });
  const snowM = own.add(snow.material({ dirt: 0.04, prints: 0 }));
  const ice = own.add(icicleMaterial());
  const goodsBase = flat('goods', 0.6, 0, { emissive: new Color(0x000000) });
  const goods = own.add(needled(goodsBase));
  goodsBase.dispose();
  const m: Record<Key, Material> = { lime, stone, setts: ground, roof, paint, wood: timber, iron, copper, glass, glow, snow: snowM, ice, goods };
  for (const [name, x] of Object.entries(m)) if (!x.name) x.name = `sth-${name}`;
  (m.snow as MeshStandardMaterial).side = DoubleSide;
  const shadows = new Set<string>(['lime', 'stone', 'roof', 'paint', 'wood', 'copper']);
  const shared = new Batch(m, shadows);
  shared.hold = true;
  return {
    m, batch: () => shared, separate: () => new Batch(m, shadows),
    flush: (build) => { shared.hold = false; const done = shared.finish(build); shared.hold = true; return done; },
  };
}

/**
 * The goods' material, with spruce needles drawn where a spray says so (`NEEDLES` in its u, see
 * `spruce.ts`): fine streaks slanting out from the ridge, lighter tips, and a fringe cut out
 * along the edge so the outline is needles, not the edge of a card. Everything else is as it was.
 */
function needled(base: MeshStandardMaterial): MeshStandardMaterial {
  const m = patch(base, 'sth-goods-needles', 1, (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vNdl;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvNdl = uv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vNdl;
        float ndlHash( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 43758.5453 ); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        if ( vNdl.x > ${NEEDLES - 1}.5 ) {
          float out_ = clamp( vNdl.x - ${NEEDLES}.0, 0.0, 1.0 );
          // Rows of needles, about 18 a metre, each slanting forward as it leaves the ridge.
          float row = vNdl.y * 18.0 - out_ * 1.6;
          float id = floor( row );
          float f = fract( row );
          float len = 0.72 + 0.28 * ndlHash( vec2( id, 1.7 ) );
          // The fringe: past each needle's own length there is only air between the rows.
          float needle = smoothstep( 0.5, 0.15, abs( f - 0.5 ) );
          if ( out_ > len - 0.1 && needle < 0.55 ) discard;
          if ( out_ > len ) discard;
          float shade = mix( 0.62, 1.12, needle ) * ( 0.85 + 0.3 * ndlHash( vec2( id, 5.1 ) ) );
          diffuseColor.rgb *= shade * mix( 0.85, 1.18, out_ );
        }`);
  });
  m.name = 'sth-goods';
  return m;
}

/**
 * Window glass in a deep reveal: a white casement of two leaves of three panes, a warm room
 * behind it seen in depth, curtains at the sides, and in nearly every window an Advent light,
 * a paper star hanging in the middle or a seven-light candle arch on the sill, or both.
 *
 * Each pane carries in its uv the metres across and up from its lower left corner, and in its
 * colour: r the seed (0 is a dark window with nothing in it), g its width / 4, b its height / 4.
 */
function adventGlass(b: OpenBuild): MeshStandardMaterial {
  const base = new MeshStandardMaterial({ color: 0x0b0f13, roughness: 0.06, metalness: 0.2, envMapIntensity: 1.3, emissive: 0xffffff, emissiveIntensity: 1, vertexColors: true });
  const gains = new Vector3(GAINS.golden[0], GAINS.golden[1], 0);
  b.tints.push({ apply: (hour) => { gains.set(GAINS[hour][0], GAINS[hour][1], 0); } });
  const m = patch(base, 'sth-advent-glass', 4, (s) => {
    s.uniforms.uAdvent = { value: gains };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAdWorld; varying vec3 vAdNormal; varying vec2 vAdUv;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAdWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vAdNormal = normalize( mat3( modelMatrix ) * objectNormal ); vAdUv = uv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vAdWorld; varying vec3 vAdNormal; varying vec2 vAdUv; uniform vec3 uAdvent;
        float adHash( float n ) { return fract( sin( n ) * 43758.5453 ); }
        // Distance-like value inside a five-pointed star of radius r centred at 0 (negative inside).
        float adStar( vec2 p, float r ) {
          float a = atan( p.x, p.y );
          float seg = 6.2831853 / 5.0;
          float k = abs( mod( a + seg * 0.5, seg ) - seg * 0.5 ) / ( seg * 0.5 );
          float edge = mix( r, r * 0.45, k );
          return length( p ) - edge;
        }`)
      .replace('#include <color_fragment>', `
        float adSeed = vColor.r;
        float adW = max( vColor.g * 4.0, 0.3 );
        float adH = max( vColor.b * 4.0, 0.3 );
        vec2 adP = vAdUv;
        // The casement: a frame round the edge, a post down the middle, two bars across each leaf.
        float fr = 0.055;
        float bars = 0.0;
        bars = max( bars, step( adP.x, fr ) + step( adW - fr, adP.x ) + step( adP.y, fr ) + step( adH - fr, adP.y ) );
        bars = max( bars, step( abs( adP.x - adW * 0.5 ), 0.03 ) );
        bars = max( bars, step( abs( adP.y - adH * 0.36 ), 0.018 ) + step( abs( adP.y - adH * 0.68 ), 0.018 ) );
        bars = clamp( bars, 0.0, 1.0 );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86, 0.84, 0.79 ), bars );`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.6, bars );')
      .replace('#include <emissivemap_fragment>', `{
        float dark = step( adSeed, 0.001 );
        float r1 = adHash( adSeed * 91.7 ); float r2 = adHash( adSeed * 31.3 + 1.0 ); float r3 = adHash( adSeed * 57.1 + 2.0 ); float r4 = adHash( adSeed * 13.7 + 3.0 );
        // A room behind the glass, seen through it: back wall 2.5..4.5 m in, ceiling, floor.
        vec3 N = normalize( vAdNormal );
        vec3 T = normalize( vec3( N.z, 0.0, -N.x ) + vec3( 1e-5 ) );
        vec3 V = normalize( vAdWorld - cameraPosition );
        vec3 d = vec3( dot( V, T ), V.y, max( -dot( V, N ), 0.05 ) );
        float D = 2.5 + 2.0 * r4;
        float Hroom = 2.9;
        vec3 o = vec3( adP.x - adW * 0.5, adP.y + 0.9, 0.35 );
        float tz = ( D - o.z ) / d.z;
        float ty = d.y > 0.0 ? ( Hroom - o.y ) / d.y : -o.y / min( d.y, -1e-4 );
        float t = min( tz, ty );
        vec3 h = o + d * t;
        vec3 warm = mix( vec3( 1.0, 0.56, 0.24 ), vec3( 1.0, 0.74, 0.46 ), r2 );
        vec3 wallC = r1 < 0.3 ? vec3( 0.8, 0.72, 0.58 ) : r1 < 0.55 ? vec3( 0.62, 0.66, 0.6 ) : r1 < 0.8 ? vec3( 0.72, 0.56, 0.46 ) : vec3( 0.86, 0.84, 0.8 );
        vec3 alb = wallC;
        if ( t == ty ) alb = d.y > 0.0 ? vec3( 0.9 ) : vec3( 0.42, 0.29, 0.18 );
        else {
          // A picture or shelves on the back wall.
          vec2 f = ( h.xy - vec2( ( r3 - 0.5 ) * 1.2, 1.6 ) ) / vec2( 0.36, 0.26 );
          if ( max( abs( f.x ), abs( f.y ) ) < 1.0 ) alb = max( abs( f.x ), abs( f.y ) ) > 0.82 ? vec3( 0.25, 0.18, 0.1 ) : vec3( 0.35 + r4 * 0.3, 0.4, 0.45 - r2 * 0.2 );
          if ( r3 > 0.7 && h.y < 2.0 ) alb = mix( alb, vec3( 0.45, 0.3, 0.2 ), step( fract( h.y / 0.36 ), 0.1 ) );
        }
        vec3 lampP = vec3( ( r3 - 0.5 ) * 1.4, r4 < 0.5 ? 2.4 : 1.2, D * 0.6 );
        float dl = length( lampP - h );
        vec3 room = alb * warm * ( 1.9 / ( 1.0 + dl * dl * 0.35 ) + 0.12 );
        float lit = step( r1 * 0.55 + r4 * 0.45, 0.86 );
        room *= mix( 0.05, 1.0, lit ) * uAdvent.x;
        // Far off, a window is a warm square, whatever the angle: seen from the heights the rooms'
        // floors and ceilings (all a steep view meets) left the whole town dark.
        float adFar = smoothstep( 30.0, 80.0, length( vAdWorld - cameraPosition ) );
        room = mix( room, warm * ( 0.75 + 0.7 * r3 ) * mix( 0.04, 1.0, lit ) * uAdvent.x, adFar );
        // Curtains at the sides, pale linen lit from inside.
        float edge = min( adP.x, adW - adP.x );
        if ( r2 > 0.25 && edge < adW * ( 0.12 + 0.08 * r3 ) ) room = mix( vec3( 0.95, 0.82, 0.62 ), warm, 0.5 ) * ( 0.6 + 0.3 * sin( adP.x * 60.0 ) ) * uAdvent.x * mix( 0.15, 0.9, lit );
        // The Advent light: a star (5 in 10), a candle arch (4 in 10), both (1 in 10).
        float kind = r4;
        vec3 deco = vec3( 0.0 );
        float decoMask = 0.0;
        if ( kind < 0.6 ) {
          vec2 c = vec2( adW * 0.5, adH * ( 0.62 + 0.08 * r2 ) );
          float rs = min( adW, adH ) * ( 0.16 + 0.05 * r3 );
          float s = adStar( adP - c, rs );
          vec3 paper = r1 < 0.45 ? vec3( 1.0, 0.86, 0.62 ) : r1 < 0.75 ? vec3( 1.0, 0.42, 0.22 ) : vec3( 1.0, 0.95, 0.86 );
          float inside = smoothstep( 0.01, -0.01, s );
          float core = exp( -length( adP - c ) / ( rs * 0.45 ) );
          deco += paper * ( inside * ( 0.9 + 1.6 * core ) + exp( -max( s, 0.0 ) / ( rs * 0.25 ) ) * 0.35 );
          decoMask = max( decoMask, inside );
          // The cord it hangs from.
          if ( abs( adP.x - c.x ) < 0.006 && adP.y > c.y + rs * 0.7 ) decoMask = max( decoMask, 0.6 );
        }
        if ( kind > 0.5 && adP.y < 0.75 ) {
          // Seven lights on a stepped arch standing on the sill (nothing of it reaches higher than this).
          float cx = adW * 0.5;
          float s = clamp( adW * 0.11, 0.06, 0.11 );
          float base = 0.06;
          for ( int i = -3; i <= 3; i++ ) {
            float fi = float( i );
            vec2 bp = vec2( cx + fi * s * 0.95, base + ( 3.0 - abs( fi ) ) * s * 0.55 + s * 1.3 );
            vec2 q = ( adP - bp ) / vec2( s * 0.16, s * 0.32 );
            float bulb = exp( -dot( q, q ) * 1.6 );
            deco += vec3( 1.0, 0.6, 0.24 ) * bulb * 2.6;
            decoMask = max( decoMask, smoothstep( 0.4, 0.9, bulb ) );
            // The stand under each light, dark wood.
            if ( abs( adP.x - bp.x ) < s * 0.1 && adP.y < bp.y - s * 0.25 && adP.y > base + ( 3.0 - abs( fi ) ) * s * 0.55 * 0.0 + base ) decoMask = max( decoMask, 0.7 );
          }
          float arch = abs( adP.x - cx ) / ( s * 3.4 );
          if ( arch < 1.0 && adP.y > base && adP.y < base + s * 0.9 + ( 1.0 - arch ) * s * 1.6 && adP.y > base + s * 0.45 + ( 1.0 - arch ) * s * 1.35 ) decoMask = max( decoMask, 0.8 );
          if ( arch < 1.0 && adP.y > base && adP.y < base + s * 0.5 ) decoMask = max( decoMask, 0.8 );
        }
        room = mix( room, vec3( 0.0 ), decoMask * 0.92 * ( 1.0 - adFar ) );
        totalEmissiveRadiance = ( room + deco * uAdvent.y ) * ( 1.0 - dark ) * ( 1.0 - bars * ( 1.0 - adFar * 0.7 ) );
      }`);
  });
  base.dispose();
  m.name = 'sth-glass';
  return m;
}

/** The colour that tells the window shader about a pane. */
export function paneColour(seed: number, w: number, h: number): [number, number, number] {
  return [seed, w / 4, h / 4];
}
