import { Color, Group, Mesh, MeshStandardMaterial, Object3D, type Material } from 'three';
import { at, metreUV, slab, type Kit } from '../world/kit';

/** One three-metre bay of a facade. `shop` leaves the ground floor open for a shopfront. */
export type Bay = 'plain' | 'large' | 'small' | 'double' | 'offset' | 'balcony';

export interface FacadeSpec {
  bays: Bay[];
  floors: number;
  /** Ground-floor bays left open, by index, for a hand-built shopfront. */
  shops?: number[];
  /** Replaces the kit's plaster. */
  wall: MeshStandardMaterial;
  /** Stone trims: base course, cornice and crown. */
  trim?: Color;
  /** Window glass shared by every building. */
  glass: Material;
  depth?: number;
  /** Seed to vary windows. */
  seed?: number;
}

const KIT = 'modular_urban_apartments_facade';
/** Trim colours are shared between buildings, so merged streets need fewer materials. */
const trims = new WeakMap<Material, Map<number, MeshStandardMaterial>>();
// Node names in the kit for each bay: [ground wall, ground door, upper walls, upper windows].
const NAMES: Record<Exclude<Bay, 'plain'>, { wall: string; door: string; walls: string[]; windows: string[] }> = {
  large: { wall: 'wall_door_centered_large_01', door: 'door_centered_large_01', walls: ['wall_window_centered_large_01', 'wall_window_centered_large_02', 'wall_window_centered_large_03'], windows: ['window_centered_large_01', 'window_centered_large_02', 'window_centered_large_03'] },
  small: { wall: 'wall_door_centered_small_01', door: 'door_centered_small_01', walls: ['wall_window_centered_small_01', 'wall_window_centered_small_02', 'wall_window_centered_small_03'], windows: ['window_centered_small_01', 'window_centered_small_02', 'window_centered_small_03'] },
  double: { wall: 'wall_door_centered_small_02', door: 'door_centered_small_02', walls: ['wall_window_centered_double_01', 'wall_window_centered_double_02', 'wall_window_centered_double_03'], windows: ['window_centered_double_01', 'window_centered_double_02', 'window_centered_double_03'] },
  offset: { wall: 'wall_door_offset_small_01', door: 'door_offset_small_01', walls: ['wall_window_offset_small_01', 'wall_window_offset_small_03', 'wall_window_offset_small_05'], windows: ['window_offset_small_01', 'window_offset_small_03', 'window_offset_small_05'] },
  balcony: { wall: 'wall_standard_standard_01', door: '', walls: ['wall_door_window_small_01', 'wall_door_window_small_05', 'wall_door_window_small_09'], windows: ['door_window_small_01', 'door_window_small_05', 'door_window_small_09'] },
};

/**
 * Assemble a building front from the modular kit. Kit pieces are laid out for display;
 * every piece is a bay whose right edge is its origin, so each is re-placed by name.
 * The result faces +Z with its left end at x = 0 and the ground at y = 0.
 */
export async function facade(kit: Kit, spec: FacadeSpec): Promise<{ group: Group; width: number; height: number }> {
  const source = await kit.model(KIT);
  const byName = new Map<string, Object3D>();
  source.traverse((o) => { if (o.name) byName.set(o.name, o); });
  const g = new Group();
  const retint = (m: MeshStandardMaterial): MeshStandardMaterial => {
    if (/plaster/.test(m.name)) return spec.wall;
    if (/glass/.test(m.name)) return spec.glass as MeshStandardMaterial;
    if (/trim/.test(m.name) && spec.trim) {
      let tints = trims.get(m);
      if (!tints) trims.set(m, tints = new Map());
      let t = tints.get(spec.trim.getHex());
      if (!t) { t = m.clone(); t.color.copy(spec.trim); tints.set(spec.trim.getHex(), t); }
      return t;
    }
    return m;
  };
  const put = (name: string, x: number, y: number): void => {
    const node = byName.get(name);
    if (!node) throw new Error(`Facade kit has no ${name}`);
    const copy = node.clone(true);
    copy.position.set(x, y, 0);
    copy.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const m = mesh.material as MeshStandardMaterial;
      mesh.material = retint(m);
      // Walls get the chosen surface measured in metres instead of the kit's own UVs.
      if (mesh.material === spec.wall) mesh.geometry = metreUV(mesh.geometry.clone().translate(x, y, 0), (spec.seed ?? 0) * 0.37).translate(-x, -y, 0);
      // Street lamps stand in front of the walls, so a front never shades the pavement.
      mesh.castShadow = false;
      mesh.receiveShadow = true;
    });
    g.add(copy);
  };
  // The kit's blank wall is a finely divided plane; a slab looks the same for far less.
  const plainWall = (right: number, y: number): void => {
    const w = slab(3, 3, 0.1, spec.wall, 0.002);
    w.castShadow = false;
    w.geometry = metreUV(w.geometry.clone().translate(right - 1.5, y + 1.5, -0.05), (spec.seed ?? 0) * 0.37).translate(-(right - 1.5), -(y + 1.5), 0.05);
    g.add(at(w, right - 1.5, y + 1.5, -0.05));
  };
  const shops = new Set(spec.shops ?? []);
  spec.bays.forEach((bay, i) => {
    const right = (i + 1) * 3;
    const shop = shops.has(i);
    if (!shop) {
      if (bay === 'plain' || bay === 'balcony') {
        plainWall(right, 0);
        put('base_standard_01', right, 0);
      } else {
        put(NAMES[bay].wall, right, 0);
        put(NAMES[bay].door, right, 0);
      }
    }
    for (let f = 1; f < spec.floors; f++) {
      const top = f === spec.floors - 1 && spec.floors > 2;
      const level = top ? 2 : Math.min(f - 1, 1);
      if (bay === 'plain') plainWall(right, f * 3);
      else {
        put(NAMES[bay].walls[level], right, f * 3);
        put(NAMES[bay].windows[level], right, f * 3);
      }
    }
    put('cornice_standard_standard_01', right, 3);
    put('crown_standard_standard_01', right, spec.floors * 3);
  });
  const width = spec.bays.length * 3;
  const height = spec.floors * 3 + 0.75;
  // The body behind the front, so corners and roofs read as solid buildings.
  // It starts behind the shop rooms; end caps close the gap at both sides.
  const depth = spec.depth ?? 9;
  const inset = 2.3;
  // In pieces of two bays, so the street can be cut into strips that are culled on their own.
  for (let x0 = 0; x0 < width - 0.01; x0 += 6) {
    const w = Math.min(6, width - x0);
    const body = slab(w - (x0 === 0 ? 0.01 : 0) - (x0 + w >= width - 0.01 ? 0.01 : 0), height - 0.3, depth - inset, spec.wall, 0.02);
    body.position.set(x0 + w / 2, (height - 0.3) / 2, -inset - (depth - inset) / 2);
    body.castShadow = false;
    g.add(body);
  }
  for (const x of [0.06, width - 0.06]) {
    const cap = at(slab(0.12, height - 0.3, inset, spec.wall, 0.01), x, (height - 0.3) / 2, -inset / 2 - 0.02);
    cap.castShadow = false;
    g.add(cap);
  }
  return { group: g, width, height };
}

/**
 * Window glass with a room behind it. Each pane picks, from where it is, whether
 * somebody is home: lit rooms show a warm back wall and ceiling glow that shift
 * with parallax, some behind curtains; the rest stay dark and only reflect.
 */
export function roomGlass(): MeshStandardMaterial & { userData: { gain: { value: number } } } {
  const gain = { value: 1 };
  const m = new MeshStandardMaterial({ color: 0x0b0f14, roughness: 0.06, metalness: 0.1, envMapIntensity: 1.2, emissive: 0xffffff });
  m.name = 'room-glass';
  m.userData.gain = gain;
  m.onBeforeCompile = (s) => {
    s.uniforms.roomGain = gain;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoomWorld; varying vec3 vRoomNormal;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRoomWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vRoomNormal = normalize( mat3( modelMatrix ) * objectNormal );');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRoomWorld; varying vec3 vRoomNormal; uniform float roomGain;
        float roomHash( vec2 p ) { p = fract( p * vec2( 127.1, 311.7 ) ); p += dot( p, p + 19.19 ); return fract( p.x * p.y ); }`)
      .replace('#include <emissivemap_fragment>', `{
          vec3 N = normalize( vRoomNormal );
          vec3 T = normalize( cross( vec3( 0.0, 1.0, 0.0 ), N ) );
          vec2 at = vec2( dot( vRoomWorld, T ), vRoomWorld.y );
          vec2 cell = floor( at / vec2( 3.0, 3.0 ) );
          float r = roomHash( cell + floor( dot( vRoomWorld, N ) * 0.5 ) * 3.1 );
          float r2 = roomHash( cell + 9.7 );
          vec3 V = normalize( vRoomWorld - cameraPosition );
          float into = max( dot( V, -N ), 0.2 );
          vec2 back = ( at + vec2( dot( V, T ), V.y ) / into * 2.6 ) / 3.0 - cell;
          vec2 f = at / 3.0 - cell;
          vec3 warm = mix( vec3( 1.0, 0.62, 0.3 ), vec3( 1.0, 0.8, 0.55 ), r2 );
          float lamp = exp( -pow( length( ( back - vec2( 0.5, 0.95 ) ) * vec2( 1.0, 1.6 ) ), 2.0 ) * 3.0 );
          float floorShade = smoothstep( 0.05, 0.35, back.y );
          vec3 room = warm * ( 0.12 + 1.1 * lamp ) * ( 0.3 + 0.7 * floorShade ) * 0.6;
          // A sofa or a shelf against the back wall.
          room *= 1.0 - 0.55 * step( back.y, 0.3 + 0.1 * step( 0.5, fract( back.x * 2.0 + r * 3.0 ) ) ) * step( 0.15, back.x ) * step( back.x, 0.85 );
          float drawn = step( 0.45, r2 ) * smoothstep( 0.2, 0.26, abs( f.x - 0.5 ) );
          room = mix( room, warm * vec3( 0.95, 0.55, 0.4 ) * ( 0.35 + 0.5 * lamp ), drawn );
          float lit = step( r, 0.3 ) * ( 0.45 + 0.55 * r2 );
          float tv = step( 0.3, r ) * step( r, 0.36 );
          totalEmissiveRadiance = ( room * lit + vec3( 0.25, 0.4, 0.8 ) * tv * 0.35 ) * roomGain;
        }`);
  };
  m.customProgramCacheKey = () => 'room-glass';
  return m as MeshStandardMaterial & { userData: { gain: { value: number } } };
}
