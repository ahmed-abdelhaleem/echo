import {
  CircleGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, PlaneGeometry, RGBAFormat, type Group,
} from 'three';
import type { Hour } from '../play/beats';
import { painted } from '../world/models';
import { centreLine, CROSSINGS, JUNCTIONS, landHeight, ROADS, TOWN, type Point, type Road } from './town-plan';

/**
 * Life on the tarmac at almost no cost: a coarse map over the town says, for every half metre
 * of road, how near it is to where tyres run, to the gutter and to the oily middle of a lane.
 * The asphalt's own shader darkens tyre tracks, grimes the gutters, lays the odd rectangle of
 * newer patching and, after dark, lets shallow puddles shine along the kerbs. Manhole covers
 * and drain grates are a few small static meshes that merge with the town.
 */

/** Metres per texel of the wear map. */
export const WEAR_CELL = 0.5;
/** Tyres run this far either side of the middle of each lane. */
const TRACK = 0.8;

export interface WearMap { x0: number; z0: number; w: number; h: number; data: Uint8Array }

/** Signed distance across a road and the half width, for one cell, written as the strongest of every road. */
function stamp(map: WearMap, u: number, half: number, i: number): void {
  const a = Math.abs(u);
  const lane = half / 2;
  const g = (d: number, s: number): number => Math.exp(-(d * d) / (2 * s * s));
  const tracks = Math.max(g(a - (lane - TRACK), 0.32), g(a - (lane + TRACK), 0.32));
  const gutter = Math.min(1, Math.max(0, (a - (half - 0.9)) / 0.85));
  const oil = g(a - lane, 0.35);
  const d = map.data;
  d[i] = Math.max(d[i], Math.round(tracks * 255));
  d[i + 1] = Math.max(d[i + 1], Math.round(gutter * 255));
  d[i + 2] = Math.max(d[i + 2], Math.round(oil * 255));
  d[i + 3] = 255;
}

/** Rasterise one stretch of centre line from a to b into the map. */
function segment(map: WearMap, a: Point, b: Point, half: number): void {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1;
  const len = Math.sqrt(len2);
  const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - half - map.x0) / WEAR_CELL));
  const i1 = Math.min(map.w - 1, Math.ceil((Math.max(a.x, b.x) + half - map.x0) / WEAR_CELL));
  const j0 = Math.max(0, Math.floor((Math.min(a.z, b.z) - half - map.z0) / WEAR_CELL));
  const j1 = Math.min(map.h - 1, Math.ceil((Math.max(a.z, b.z) + half - map.z0) / WEAR_CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const x = map.x0 + (i + 0.5) * WEAR_CELL;
    const z = map.z0 + (j + 0.5) * WEAR_CELL;
    const t = ((x - a.x) * dx + (z - a.z) * dz) / len2;
    if (t < -0.02 || t > 1.02) continue;
    const u = ((x - a.x) * dz - (z - a.z) * dx) / len;
    if (Math.abs(u) > half) continue;
    stamp(map, u, half, (j * map.w + i) * 4);
  }
}

/** The wear map of every road in town: R tyre tracks, G gutters, B oil in the lanes, A road. */
export function wearMap(roads: Road[] = ROADS): WearMap {
  const x0 = TOWN.x0;
  const z0 = TOWN.z0;
  const w = Math.ceil((TOWN.x1 - TOWN.x0) / WEAR_CELL);
  const h = Math.ceil((TOWN.z1 - TOWN.z0) / WEAR_CELL);
  const map: WearMap = { x0, z0, w, h, data: new Uint8Array(w * h * 4) };
  for (const r of roads) {
    const line = centreLine(r);
    for (let k = 0; k < line.length - 1; k++) segment(map, line[k], line[k + 1], r.width / 2);
  }
  return map;
}

/** What the map holds at a point, 0..1 each, for tests and tools. */
export function wearAt(map: WearMap, x: number, z: number): { tracks: number; gutter: number; oil: number; road: number } {
  const i = Math.floor((x - map.x0) / WEAR_CELL);
  const j = Math.floor((z - map.z0) / WEAR_CELL);
  if (i < 0 || j < 0 || i >= map.w || j >= map.h) return { tracks: 0, gutter: 0, oil: 0, road: 0 };
  const k = (j * map.w + i) * 4;
  const d = map.data;
  return { tracks: d[k] / 255, gutter: d[k + 1] / 255, oil: d[k + 2] / 255, road: d[k + 3] / 255 };
}

/** How wet the tarmac is at each hour: dry in the afternoon, puddles after the evening rain. */
const WET: Record<Hour, number> = { golden: 0, night: 0.85, late: 1 };

/** Teach the asphalt to wear: tracks, grime, patches and puddles. Returns a setter for the hour. */
export function wearAsphalt(m: MeshStandardMaterial): (hour: Hour) => void {
  const map = wearMap();
  const tex = new DataTexture(map.data, map.w, map.h, RGBAFormat);
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  const uniforms = {
    uWearMap: { value: tex },
    uWearRect: { value: [map.x0, map.z0, map.w * WEAR_CELL, map.h * WEAR_CELL] as [number, number, number, number] },
    uWearWet: { value: 0 },
  };
  // The map reaches the shader only through the hook below, where nothing that frees a scene
  // can find it: it goes when the asphalt does.
  m.addEventListener('dispose', () => tex.dispose());
  const before = m.onBeforeCompile;
  m.onBeforeCompile = function (s, r) {
    before.call(this, s, r);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWearW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWearW = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vWearW;
        uniform sampler2D uWearMap;
        uniform vec4 uWearRect;
        uniform float uWearWet;
        float wearHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
        float wearNoise( vec2 p ) {
          vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( wearHash( i ), wearHash( i + vec2( 1, 0 ) ), f.x ), mix( wearHash( i + vec2( 0, 1 ) ), wearHash( i + vec2( 1, 1 ) ), f.x ), f.y );
        }
        float wearPuddle = 0.0;
        float wearTrack = 0.0;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec4 wm = texture2D( uWearMap, ( vWearW - uWearRect.xy ) / uWearRect.zw );
          float broad = wearNoise( vWearW * 0.42 );
          float fine = wearNoise( vWearW * 3.3 + 7.0 );
          // Newer patches: the odd rectangle of darker, smoother tarmac, never across a whole lane.
          vec2 wearSize = vec2( 2.6, 1.7 );
          vec2 cell = floor( vWearW / wearSize );
          vec2 inCell = fract( vWearW / wearSize );
          float pick = wearHash( cell * 1.37 + 3.1 );
          float edge = min( min( inCell.x, 1.0 - inCell.x ), min( inCell.y, 1.0 - inCell.y ) );
          float mend = step( 0.93, pick ) * smoothstep( 0.06, 0.1, edge ) * wm.a;
          wearTrack = wm.r;
          diffuseColor.rgb *= 0.92 + 0.14 * broad;
          diffuseColor.rgb *= mix( 1.0, 0.8 + 0.08 * fine, mend );
          diffuseColor.rgb *= 1.0 - wm.r * ( 0.13 + 0.1 * fine );
          diffuseColor.rgb *= 1.0 - wm.b * 0.12 * broad;
          diffuseColor.rgb *= 1.0 - wm.g * ( 0.16 + 0.16 * broad );
          // Shallow water lies along the kerbs and in dips between the tracks.
          float lie = broad * 0.72 + wm.g * 0.42 - wm.r * 0.12 + fine * 0.1;
          wearPuddle = smoothstep( 0.6, 0.66, lie ) * uWearWet * wm.a;
          diffuseColor.rgb *= 1.0 - wearPuddle * 0.45;
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix( roughnessFactor * ( 1.0 - wearTrack * 0.12 ), 0.04, wearPuddle );`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize( mix( normal, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ), wearPuddle ) );`);
  };
  const key = m.customProgramCacheKey.bind(m);
  m.customProgramCacheKey = () => `${key()}|asphalt-wear-1`;
  m.needsUpdate = true;
  return (hour) => { uniforms.uWearWet.value = WET[hour]; };
}

/** Where manholes sit (in a lane) and drains (in the gutter), clear of junctions and crossings. */
export function roadFittings(roads: Road[] = ROADS): { manholes: (Point & { y: number })[]; drains: (Point & { y: number; along: 'x' | 'z' })[] } {
  const manholes: (Point & { y: number })[] = [];
  const drains: (Point & { y: number; along: 'x' | 'z' })[] = [];
  const clear = (x: number, z: number, pad: number): boolean =>
    !JUNCTIONS.some((j) => Math.abs(j.x - x) < 3.5 + pad && Math.abs(j.z - z) < 3.5 + pad)
    && !CROSSINGS.some((c) => Math.abs(c.x - x) < pad && Math.abs(c.z - z) < pad);
  for (const r of roads.filter((q) => q.kind === 'street')) {
    const [a, b] = r.points;
    const alongX = a.z === b.z;
    const from = alongX ? Math.min(a.x, b.x) : Math.min(a.z, b.z);
    const to = alongX ? Math.max(a.x, b.x) : Math.max(a.z, b.z);
    const half = r.width / 2;
    let k = 0;
    for (let t = from + 13; t < to - 6; t += 29, k++) {
      const u = (k % 2 ? 1 : -1) * half / 2;
      const [x, z] = alongX ? [t, a.z + u] : [a.x + u, t];
      if (clear(x, z, 4)) manholes.push({ x, z, y: landHeight(x, z) });
    }
    for (let t = from + 7; t < to - 4; t += 19) for (const side of [-1, 1]) {
      const u = side * (half - 0.28);
      const [x, z] = alongX ? [t, a.z + u] : [a.x + u, t];
      if (clear(x, z, 4)) drains.push({ x, z, y: landHeight(x, z), along: alongX ? 'x' : 'z' });
    }
  }
  return { manholes, drains };
}

/** Iron covers and grates on the streets, flat on the tarmac. */
export function fittings(fixed: Group): void {
  const cover = painted(128, 128, (g) => {
    g.fillStyle = '#3a3936';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#24231f';
    g.lineWidth = 6;
    g.beginPath(); g.arc(64, 64, 58, 0, 7); g.stroke();
    g.lineWidth = 2;
    for (let k = -4; k <= 4; k++) {
      g.beginPath(); g.moveTo(64 + k * 12 - 50, 14); g.lineTo(64 + k * 12 + 50, 114); g.stroke();
      g.beginPath(); g.moveTo(64 + k * 12 + 50, 14); g.lineTo(64 + k * 12 - 50, 114); g.stroke();
    }
    g.fillStyle = '#4a4843';
    g.font = '600 13px sans-serif';
    g.textAlign = 'center';
    g.fillText('WATER', 64, 69);
  });
  const grate = painted(64, 32, (g) => {
    g.fillStyle = '#2c2b28';
    g.fillRect(0, 0, 64, 32);
    g.fillStyle = '#0c0c0b';
    for (let k = 0; k < 7; k++) g.fillRect(5 + k * 8.2, 5, 4.2, 22);
  });
  const iron = new MeshStandardMaterial({ name: 'manhole iron', map: cover, roughness: 0.42, metalness: 0.55, envMapIntensity: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const drain = new MeshStandardMaterial({ name: 'drain grate', map: grate, roughness: 0.5, metalness: 0.5, envMapIntensity: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const disc = new CircleGeometry(0.34, 18).rotateX(-Math.PI / 2);
  const plate = new PlaneGeometry(0.62, 0.34).rotateX(-Math.PI / 2);
  const { manholes, drains } = roadFittings();
  for (const p of manholes) {
    const m = new Mesh(disc, iron);
    m.position.set(p.x, p.y + 0.008, p.z);
    m.receiveShadow = true;
    m.name = 'manhole';
    fixed.add(m);
  }
  for (const p of drains) {
    const m = new Mesh(plate, drain);
    m.position.set(p.x, p.y + 0.008, p.z);
    if (p.along === 'z') m.rotation.y = Math.PI / 2;
    m.receiveShadow = true;
    m.name = 'drain';
    fixed.add(m);
  }
}
