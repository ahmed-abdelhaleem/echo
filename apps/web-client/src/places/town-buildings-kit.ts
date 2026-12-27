import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3, type Material, type Object3D } from 'three';
import type { Hour } from '../play/beats';
import type { Glow, TownBuild } from './town-build';

/**
 * Shared pieces for everything the houses part builds: one palette of materials, a
 * batcher that writes boxes and quads straight into per-tile buffers with a colour per
 * vertex (so a street of differently painted houses is one draw call per material), and
 * window glass with a room behind it.
 */

/**
 * Batches are cut into squares this big: twice town.ts's tiles, because these buffers hold
 * whole streets of small things and a draw call costs more here than a few triangles.
 */
const TILE = 90;

export type MatKey =
  | 'brick' | 'render' | 'stone' | 'paint' | 'metal' | 'dark' | 'slate' | 'clay' | 'iron' | 'timber' | 'paving'
  | 'glassA' | 'glassB' | 'glassC' | 'stair' | 'neon' | 'canvas' | 'leaf' | 'chrome' | 'kitTrim' | 'kitCrown' | 'kitObjects';

/** Keys that share one material: fewer materials is fewer draw calls in every tile. */
const ALIAS: Partial<Record<MatKey, MatKey>> = { chrome: 'metal', canvas: 'paint', leaf: 'paint', dark: 'paint', stair: 'neon', glassB: 'glassA', glassC: 'glassA', paving: 'stone', iron: 'slate' };
/** The window sets, by when they are lit: most go dark late, a few stay up. */
const GLASS_SETS: MatKey[] = ['glassA', 'glassB', 'glassC'];
const GAINS: Record<Hour, [number, number, number]> = { golden: [0.14, 0.08, 0.12], night: [1, 0.85, 1], late: [0, 0, 0.95] };

export type Palette = Record<MatKey, MeshStandardMaterial>;

/** Clone a kit surface so it takes the per-vertex tint, keeping its shader tweaks. */
function tinted(m: MeshStandardMaterial, name: string): MeshStandardMaterial {
  const c = m.clone();
  c.onBeforeCompile = m.onBeforeCompile;
  c.customProgramCacheKey = m.customProgramCacheKey;
  c.vertexColors = true;
  c.color.set(0xffffff);
  c.name = name;
  return c;
}

const flat = (name: string, roughness: number, metalness = 0, extra: Partial<MeshStandardMaterial> = {}): MeshStandardMaterial => {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness, metalness, vertexColors: true, envMapIntensity: 0.6 });
  Object.assign(m, extra);
  m.name = name;
  return m;
};

export async function palette(c: TownBuild): Promise<Palette> {
  const k = c.kit;
  const [brick, render, stone, slate, clay, iron, timber, paving, facadeKit] = await Promise.all([
    k.surface('red_brick_03', { size: 1.4, color: 0xffffff }),
    k.surface('painted_plaster_wall', { size: 2.6, grey: true, normal: 0.7 }),
    k.surface('concrete_pavement_02', { size: 2.2, grey: true, normal: 0.5, roughness: 0.9 }),
    k.surface('roof_slates_02', { size: 2.2, env: 0.35 }),
    k.surface('clay_roof_tiles_02', { size: 2.4, env: 0.3 }),
    k.surface('corrugated_iron', { size: 2.4, env: 0.5 }),
    k.surface('dark_wood', { size: 1.6, grey: true }),
    k.surface('concrete_pavement_02', { size: 1.4, normal: 0.6 }),
    k.model('modular_urban_apartments_facade'),
  ]);
  // The facade kit's own trims and frames, so its pieces can join the batches too.
  const kitMats = new Map<string, MeshStandardMaterial>();
  facadeKit.traverse((o) => { const m = (o as Mesh).material as MeshStandardMaterial | undefined; if (m?.name) kitMats.set(m.name, m); });
  const fromKit = (part: string, name: string): MeshStandardMaterial => tinted(kitMats.get(`modular_urban_apartments_facade_${part}`) ?? new MeshStandardMaterial(), name);
  const glass = windowGlass();
  const glow = flat('h-glow', 0.3, 0, { color: new Color(0x1c2024), emissive: new Color(0xffffff), emissiveIntensity: 0, envMapIntensity: 1 });
  const matte = flat('h-matte', 0.85);
  const metal = flat('h-metal', 0.35, 0.7);
  const p: Palette = {
    brick: tinted(brick, 'h-brick'), render: tinted(render, 'h-render'), stone: tinted(stone, 'h-stone'),
    slate: tinted(slate, 'h-slate'), clay: tinted(clay, 'h-clay'), iron: tinted(iron, 'h-iron'), timber: tinted(timber, 'h-timber'),
    paving: tinted(paving, 'h-paving'),
    paint: flat('h-paint', 0.6), metal, dark: matte, chrome: metal, canvas: matte, leaf: matte,
    glassA: glass, glassB: glass, glassC: glass, stair: glow, neon: glow,
    kitTrim: fromKit('trim_01', 'h-kit-trim'), kitCrown: fromKit('trim_02', 'h-kit-crown'), kitObjects: fromKit('objects', 'h-kit-objects'),
  };
  // Lamps, signs and the stairwell glow in their own colour, which the vertex tint carries.
  glow.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;');
  };
  glow.customProgramCacheKey = () => 'h-tinted-glow';
  c.glows.push({ material: glow, golden: 0.22, night: 1.3, late: 1.1 } satisfies Glow);
  // Each window set has its own brightness per hour, passed to the one glass material.
  c.tints.push({ apply: (hour) => { (glass.userData.gains as Vector3).fromArray(GAINS[hour]); } });
  (glass.userData.gains as Vector3).fromArray(GAINS.golden);
  return p;
}

/** The window set a glass key belongs to, packed with the room's seed into one number. */
export function packSeed(key: MatKey, seed: number): number {
  const set = GLASS_SETS.indexOf(key);
  return set < 0 ? seed : (set + Math.min(Math.max(seed, 0), 0.999)) / 3;
}

/**
 * Window glass with a lit room behind it, ray-cast per pixel into a box the size of the
 * room: back and side walls, floor, ceiling, a lamp, a sofa or shelves, curtains on some.
 * Each pane carries its room in uv (metres from the room's left and floor) and in its
 * vertex colour (seed, room width / 10, pane width / 10). Whether a room is lit at all is
 * decided by its seed; how bright the lit ones are follows emissiveIntensity per hour.
 */
export function windowGlass(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0x0c1014, roughness: 0.07, metalness: 0.15, envMapIntensity: 1.25, emissive: 0xffffff, emissiveIntensity: 1, vertexColors: true });
  const gains = new Vector3(1, 1, 1);
  m.userData.gains = gains;
  m.name = 'h-glass';
  m.onBeforeCompile = (s) => {
    s.uniforms.roomGains = { value: gains };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoomWorld; varying vec3 vRoomNormal; varying vec2 vRoomUv;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvRoomWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vRoomNormal = normalize( mat3( modelMatrix ) * objectNormal ); vRoomUv = uv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRoomWorld; varying vec3 vRoomNormal; varying vec2 vRoomUv; uniform vec3 roomGains;
        vec3 roomPick( float r, vec3 a, vec3 b, vec3 c, vec3 d ) { return r < 0.25 ? a : r < 0.5 ? b : r < 0.75 ? c : d; }`)
      // The tint carries the room's numbers, not a colour.
      .replace('#include <color_fragment>', '')
      .replace('#include <emissivemap_fragment>', `{
        float packed = vColor.r * 3.0;
        float set = floor( packed );
        float seed = fract( packed );
        float gain = totalEmissiveRadiance.r * ( set < 0.5 ? roomGains.x : set < 1.5 ? roomGains.y : roomGains.z );
        float W = max( vColor.g * 10.0, 1.0 );
        float pw = vColor.b * 10.0;
        float H = 2.7;
        float r1 = fract( seed * 13.71 ); float r2 = fract( seed * 31.37 ); float r3 = fract( seed * 57.13 ); float r4 = fract( seed * 91.7 );
        float D = 3.0 + 2.0 * r4;
        vec3 N = normalize( vRoomNormal );
        vec3 T = normalize( vec3( N.z, 0.0, -N.x ) + vec3( 1e-5 ) );
        vec3 V = normalize( vRoomWorld - cameraPosition );
        vec3 d = vec3( dot( V, T ), V.y, max( -dot( V, N ), 0.04 ) );
        vec3 o = vec3( vRoomUv, 0.0 );
        float tx = d.x > 0.0 ? ( W - o.x ) / d.x : -o.x / min( d.x, -1e-4 );
        float ty = d.y > 0.0 ? ( H - o.y ) / d.y : -o.y / min( d.y, -1e-4 );
        float tz = D / d.z;
        float t = min( min( tx, ty ), tz );
        vec3 h = o + d * t;
        vec3 wallC = roomPick( r1, vec3( 0.78, 0.7, 0.56 ), vec3( 0.55, 0.62, 0.55 ), vec3( 0.52, 0.58, 0.66 ), vec3( 0.75, 0.55, 0.45 ) );
        vec3 alb; vec3 n;
        if ( t == tz ) {
          n = vec3( 0.0, 0.0, -1.0 );
          alb = wallC;
          // A picture over a sofa, or a wall of shelves.
          if ( r3 < 0.55 ) {
            vec2 f = ( h.xy - vec2( W * 0.5, 1.55 ) ) / vec2( 0.42, 0.3 );
            if ( max( abs( f.x ), abs( f.y ) ) < 1.0 ) alb = max( abs( f.x ), abs( f.y ) ) > 0.86 ? vec3( 0.2, 0.15, 0.1 ) : roomPick( r2, vec3( 0.3, 0.42, 0.55 ), vec3( 0.7, 0.55, 0.3 ), vec3( 0.25, 0.35, 0.25 ), vec3( 0.6, 0.6, 0.6 ) );
            if ( abs( h.x - W * 0.5 ) < W * 0.32 && h.y < 0.85 ) alb = roomPick( r4, vec3( 0.3, 0.2, 0.15 ), vec3( 0.15, 0.22, 0.3 ), vec3( 0.45, 0.4, 0.32 ), vec3( 0.32, 0.12, 0.1 ) ) * ( h.y > 0.42 && h.y < 0.5 ? 0.6 : 1.0 );
          } else if ( h.x < W * 0.55 && h.y < 2.1 ) {
            float shelf = step( fract( h.y / 0.38 ), 0.07 );
            float book = fract( sin( floor( h.x * 22.0 ) * 12.9 + floor( h.y / 0.38 ) * 7.1 ) * 437.5 );
            alb = mix( mix( vec3( 0.5, 0.2, 0.15 ), vec3( 0.2, 0.3, 0.45 ), book ) * ( 0.5 + book ), vec3( 0.35, 0.25, 0.16 ), shelf );
          }
        } else if ( t == ty ) {
          n = d.y > 0.0 ? vec3( 0.0, -1.0, 0.0 ) : vec3( 0.0, 1.0, 0.0 );
          if ( d.y > 0.0 ) alb = vec3( 0.86, 0.84, 0.8 );
          else {
            alb = mix( vec3( 0.42, 0.28, 0.17 ), vec3( 0.5, 0.36, 0.22 ), step( 0.5, fract( h.x * 4.0 + r2 ) ) );
            vec2 rug = abs( h.xz - vec2( W * 0.5, D * 0.55 ) ) / vec2( W * 0.3, D * 0.25 );
            if ( max( rug.x, rug.y ) < 1.0 ) alb = roomPick( r3, vec3( 0.55, 0.2, 0.15 ), vec3( 0.2, 0.3, 0.4 ), vec3( 0.6, 0.55, 0.45 ), vec3( 0.3, 0.35, 0.25 ) );
          }
        } else {
          n = vec3( d.x > 0.0 ? -1.0 : 1.0, 0.0, 0.0 );
          alb = wallC * 0.92;
          if ( h.y < 0.1 ) alb = vec3( 0.9 );
        }
        vec3 warm = mix( vec3( 1.0, 0.58, 0.26 ), vec3( 1.0, 0.8, 0.55 ), r2 );
        vec3 lamp = vec3( W * ( 0.3 + 0.4 * r3 ), r4 < 0.5 ? H - 0.45 : 1.35, D * ( 0.35 + 0.4 * r1 ) );
        vec3 toL = lamp - h;
        float dl = length( toL );
        vec3 light = warm * ( max( dot( n, toL / dl ), 0.0 ) * 2.6 / ( 1.0 + dl * dl * 0.45 ) + 0.1 );
        vec3 room = alb * light;
        // The lamp's own shade, where the ray passes close to it.
        vec3 toLamp = lamp - o;
        float along = max( dot( toLamp, d ), 0.0 );
        float miss = length( toLamp - d * along );
        if ( along < t ) room = mix( room, warm * 1.5, smoothstep( 0.2, 0.13, miss ) );
        // Unlit rooms keep a trace of the street; lit ones fall off toward the corners.
        float lit = step( r1 * 0.6 + r4 * 0.4, 0.56 );
        room *= mix( 0.025, 1.0, lit );
        // Curtains just inside the glass: drawn at the sides, a net across, or none.
        float px = vRoomUv.x - ( W - pw ) * 0.5;
        float edge = min( px, pw - px ) / max( pw, 0.1 );
        vec3 cloth = roomPick( r4, vec3( 0.8, 0.7, 0.55 ), vec3( 0.55, 0.15, 0.12 ), vec3( 0.25, 0.32, 0.45 ), vec3( 0.75, 0.72, 0.68 ) );
        float fold = 0.75 + 0.25 * sin( px * 46.0 );
        vec3 behind = cloth * fold * mix( vec3( 0.03 ), warm * 0.9, lit );
        if ( r2 > 0.3 && r2 < 0.75 && edge < 0.2 ) room = behind;
        else if ( r2 >= 0.88 ) room = mix( room, behind * 1.3, 0.55 );
        else if ( r2 >= 0.75 && vRoomUv.y > 2.1 - r3 * 0.9 ) room = behind * vec3( 1.0, 0.95, 0.85 );
        totalEmissiveRadiance = room * gain;
      }`);
  };
  m.customProgramCacheKey = () => 'h-room-glass';
  return m;
}

interface Bucket { material: Material; pos: number[]; nor: number[]; uv: number[]; col: number[]; shadow: boolean; reach: number; x0: number; z0: number; size: number }

/** How far fine work on buildings, and small things on the pavement, are drawn. */
export const FINE = 65;
export const PROPS = 48;

/** Small things are cut into smaller squares that are hidden whole beyond their reach. */
const DETAIL_TILE = 40;
interface Far { mesh: Object3D; x0: number; z0: number; size: number; reach: number }
const hiders = new WeakMap<TownBuild, Far[]>();

/** Hide every detail square whose nearest edge is beyond its reach from the camera. */
function hideFar(c: TownBuild, far: Far): void {
  let list = hiders.get(c);
  if (!list) {
    const all: Far[] = (list = []);
    hiders.set(c, all);
    c.ticks.push((_dt, _now, camera) => {
      for (const f of all) {
        const dx = Math.max(f.x0 - camera.x, 0, camera.x - f.x0 - f.size);
        const dz = Math.max(f.z0 - camera.z, 0, camera.z - f.z0 - f.size);
        f.mesh.visible = dx * dx + dz * dz < f.reach * f.reach;
      }
    });
  }
  list.push(far);
}

/** Only walls and roofs throw shadows: small things cost a draw call each in the shadow pass. */
const SHADOW = new Set<MatKey>(['brick', 'render', 'slate', 'clay', 'iron', 'timber', 'stone', 'kitTrim']);

/** Writes geometry straight into one buffer per tile and material. */
export class Batch {
  private readonly buckets = new Map<string, Bucket>();
  /** Metres from the camera beyond which what is added now is hidden; 0 always shows it. */
  detail = 0;
  constructor(readonly p: Palette) {}

  /** Add small things through `fn`, hidden beyond `reach` metres. */
  small(reach: number, fn: () => void): void {
    const was = this.detail;
    this.detail = reach;
    try { fn(); } finally { this.detail = was; }
  }

  bucket(asked: MatKey, wx: number, wz: number): Bucket {
    const key = ALIAS[asked] ?? asked;
    const reach = this.detail;
    const size = reach ? DETAIL_TILE : TILE;
    const tx = Math.floor(wx / size);
    const tz = Math.floor(wz / size);
    const id = `${tx},${tz}|${key}|${reach}`;
    let b = this.buckets.get(id);
    // Small things throw no shadow worth a second draw.
    if (!b) this.buckets.set(id, b = { material: this.p[key], pos: [], nor: [], uv: [], col: [], shadow: SHADOW.has(key) && !reach, reach, x0: tx * size, z0: tz * size, size });
    return b;
  }

  /** Add a geometry already in world space, with a uv and a colour on every vertex. */
  geometry(key: MatKey, g: BufferGeometry): void {
    const s = g.index ? g.toNonIndexed() : g;
    s.computeBoundingBox();
    const box = s.boundingBox!;
    const b = this.bucket(key, (box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2);
    const { position: p, normal: n, uv, color } = s.attributes;
    for (let i = 0; i < p.count; i++) {
      b.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      b.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      b.uv.push(uv.getX(i), uv.getY(i));
      b.col.push(color.getX(i), color.getY(i), color.getZ(i));
    }
  }

  /**
   * Turn the buffers into meshes inside `fixed`. Each mesh lists its material in an
   * array, which tells the tile merger in town.ts to leave it alone: it is merged
   * already and keeps the vertex colours the merger would drop.
   */
  finish(c: TownBuild, parent: Object3D = c.fixed): { meshes: number; triangles: number } {
    let triangles = 0;
    for (const b of this.buckets.values()) {
      if (!b.pos.length) continue;
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new Float32BufferAttribute(b.nor, 3));
      g.setAttribute('uv', new Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new Float32BufferAttribute(b.col, 3));
      g.addGroup(0, b.pos.length / 3, 0);
      g.computeBoundingSphere();
      const mesh = new Mesh(g, [b.material]);
      mesh.castShadow = b.shadow;
      mesh.receiveShadow = true;
      mesh.name = `houses ${b.material.name}${b.reach ? ' detail' : ''}`;
      parent.add(mesh);
      if (b.reach) hideFar(c, { mesh, x0: b.x0, z0: b.z0, size: b.size, reach: b.reach });
      triangles += b.pos.length / 9;
    }
    const meshes = this.buckets.size;
    this.buckets.clear();
    return { meshes, triangles };
  }
}

type V3 = [number, number, number];
const scratch = new Color();

/**
 * A local frame, e.g. one building: +Z is its front's outward normal, +X runs along the
 * front. Coordinates passed in are local; texture coordinates are metres in this frame,
 * so brick and render run on unbroken across the pieces of one wall.
 */
export class Frame {
  private readonly cos: number;
  private readonly sin: number;
  constructor(readonly batch: Batch, readonly x: number, readonly y: number, readonly z: number, readonly yaw: number, private readonly uvShift = 0) {
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
  }

  /** Local point to world. */
  wx(x: number, z: number): number { return this.x + x * this.cos + z * this.sin; }
  wz(x: number, z: number): number { return this.z - x * this.sin + z * this.cos; }

  private push(b: Bucket, p: V3, n: V3, u: number, v: number, col: Color | V3): void {
    b.pos.push(this.wx(p[0], p[2]), this.y + p[1], this.wz(p[0], p[2]));
    b.nor.push(n[0] * this.cos + n[2] * this.sin, n[1], -n[0] * this.sin + n[2] * this.cos);
    b.uv.push(u + this.uvShift, v + this.uvShift * 0.37);
    if (Array.isArray(col)) b.col.push(col[0], col[1], col[2]);
    else b.col.push(col.r, col.g, col.b);
  }

  /**
   * A flat four-sided piece; corners counter-clockwise seen from the front.
   * Without uvs it is mapped in metres from its dominant axis.
   */
  quad(key: MatKey, a: V3, b: V3, c: V3, d: V3, colour: number | Color | V3, uvs?: [number, number][]): void {
    const e1: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n[0] /= l; n[1] /= l; n[2] /= l;
    const col = typeof colour === 'number' ? scratch.set(colour).clone() : Array.isArray(colour) ? [packSeed(key, colour[0]), colour[1], colour[2]] as V3 : colour;
    const bk = this.batch.bucket(key, this.wx((a[0] + c[0]) / 2, (a[2] + c[2]) / 2), this.wz((a[0] + c[0]) / 2, (a[2] + c[2]) / 2));
    const ax = Math.abs(n[0]);
    const ay = Math.abs(n[1]);
    const az = Math.abs(n[2]);
    const map = (p: V3): [number, number] => (ay >= ax && ay >= az ? [p[0], p[2]] : ax >= az ? [p[2], p[1]] : [p[0], p[1]]);
    const pts = [a, b, c, d];
    const tex = uvs ?? pts.map(map);
    for (const i of [0, 1, 2, 0, 2, 3]) this.push(bk, pts[i], n, tex[i][0], tex[i][1], col);
  }

  /** A geometry in this frame's local space; `room` gives each vertex its uv and colour. */
  geometry(key: MatKey, g: BufferGeometry, room: (x: number, y: number, z: number) => [number, number, number, number, number]): void {
    const s = g.index ? g.toNonIndexed() : g;
    const p = s.attributes.position;
    const n = s.attributes.normal;
    s.computeBoundingBox();
    const m = s.boundingBox!;
    const bk = this.batch.bucket(key, this.wx((m.min.x + m.max.x) / 2, (m.min.z + m.max.z) / 2), this.wz((m.min.x + m.max.x) / 2, (m.min.z + m.max.z) / 2));
    for (let i = 0; i < p.count; i++) {
      const [u, v, r, g2, b] = room(p.getX(i), p.getY(i), p.getZ(i));
      bk.pos.push(this.wx(p.getX(i), p.getZ(i)), this.y + p.getY(i), this.wz(p.getX(i), p.getZ(i)));
      const nx = n.getX(i);
      const nz = n.getZ(i);
      bk.nor.push(nx * this.cos + nz * this.sin, n.getY(i), -nx * this.sin + nz * this.cos);
      bk.uv.push(u, v);
      bk.col.push(packSeed(key, r), g2, b);
    }
  }

  /** A mesh's geometry in this frame's local space, keeping its own uvs, tinted `colour`. */
  mesh(key: MatKey, g: BufferGeometry, colour: Color): void {
    const uv = g.attributes.uv;
    if (!uv) return;
    const s = g.index ? g.toNonIndexed() : g;
    const t = s.attributes.uv;
    let i = 0;
    this.geometry(key, s, () => { const k = i++; return [t.getX(k), t.getY(k), colour.r, colour.g, colour.b]; });
  }

  tri(key: MatKey, a: V3, b: V3, c: V3, colour: number | Color): void {
    const e1: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n[0] /= l; n[1] /= l; n[2] /= l;
    const col = typeof colour === 'number' ? scratch.set(colour).clone() : colour;
    const bk = this.batch.bucket(key, this.wx(a[0], a[2]), this.wz(a[0], a[2]));
    const ax = Math.abs(n[0]);
    const az = Math.abs(n[2]);
    for (const p of [a, b, c]) this.push(bk, p, n, ax >= az ? p[2] : p[0], p[1], col);
  }

  /**
   * An upright box centred at (x, y, z), w along local x, h up, d along local z, turned
   * by `turn` about its own centre. `skip` leaves out faces nobody sees: 1 bottom, 2 top, 4 back.
   */
  box(key: MatKey, x: number, y: number, z: number, w: number, h: number, d: number, colour: number | Color, turn = 0, skip = 0): void {
    const col = typeof colour === 'number' ? scratch.set(colour).clone() : colour;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const bk = this.batch.bucket(key, this.wx(x, z), this.wz(x, z));
    const hw = w / 2;
    const hh = h / 2;
    const hd = d / 2;
    const P = (px: number, py: number, pz: number): V3 => [x + px * c + pz * s, y + py, z - px * s + pz * c];
    const N = (nx: number, ny: number, nz: number): V3 => [nx * c + nz * s, ny, -nx * s + nz * c];
    // Texture in metres from each face's dominant axis in this frame, so pieces of one wall line up.
    const face = (corners: V3[], n: V3): void => {
      const pts = corners.map((q) => P(q[0], q[1], q[2]));
      const nn = N(n[0], n[1], n[2]);
      const ax = Math.abs(nn[0]);
      const ay = Math.abs(nn[1]);
      const az = Math.abs(nn[2]);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const q = pts[i];
        const [u, v] = ay >= ax && ay >= az ? [q[0], q[2]] : ax >= az ? [q[2], q[1]] : [q[0], q[1]];
        this.push(bk, q, nn, u, v, col);
      }
    };
    face([[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]], [0, 0, 1]);
    if (!(skip & 4)) face([[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]], [0, 0, -1]);
    face([[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]], [1, 0, 0]);
    face([[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]], [-1, 0, 0]);
    if (!(skip & 2)) face([[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]], [0, 1, 0]);
    if (!(skip & 1)) face([[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]], [0, -1, 0]);
  }

  /** A round post or drum, made of `sides` flat faces, standing on (x, y0, z). */
  cylinder(key: MatKey, x: number, y0: number, z: number, r: number, h: number, colour: number | Color, sides = 8, top = r): void {
    const col = typeof colour === 'number' ? scratch.set(colour).clone() : colour;
    const bk = this.batch.bucket(key, this.wx(x, z), this.wz(x, z));
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const p: V3[] = [[x + Math.sin(a0) * r, y0, z + Math.cos(a0) * r], [x + Math.sin(a1) * r, y0, z + Math.cos(a1) * r], [x + Math.sin(a1) * top, y0 + h, z + Math.cos(a1) * top], [x + Math.sin(a0) * top, y0 + h, z + Math.cos(a0) * top]];
      const k = Math.hypot(1, (r - top) / h);
      const n: V3 = [Math.sin(am) / k, (r - top) / h / k, Math.cos(am) / k];
      const u0 = (i / sides) * Math.PI * 2 * r;
      const u1 = ((i + 1) / sides) * Math.PI * 2 * r;
      const uv = [[u0, 0], [u1, 0], [u1, h], [u0, h]];
      for (const k of [0, 1, 2, 0, 2, 3]) this.push(bk, p[k], n, uv[k][0], uv[k][1], col);
      if (top < 0.02) continue;
      this.push(bk, [x, y0 + h, z], [0, 1, 0], x, z, col);
      this.push(bk, p[3], [0, 1, 0], p[3][0], p[3][2], col);
      this.push(bk, p[2], [0, 1, 0], p[2][0], p[2][2], col);
    }
  }
}

/** A rough ball: shrubs, crowns, fruit. Squashed by `sy`, made of `rings` bands of `sides` faces. */
export function ball(F: Frame, key: MatKey, x: number, y: number, z: number, r: number, colour: number | Color, sy = 1, sides = 6, rings = 3): void {
  for (let i = 0; i < rings; i++) {
    const a0 = -Math.PI / 2 + (i / rings) * Math.PI;
    const a1 = -Math.PI / 2 + ((i + 1) / rings) * Math.PI;
    const r0 = Math.max(Math.cos(a0) * r, 0.001);
    const r1 = Math.max(Math.cos(a1) * r, 0.001);
    const y0 = y + Math.sin(a0) * r * sy;
    F.cylinder(key, x, y0, z, r0, Math.max((Math.sin(a1) - Math.sin(a0)) * r * sy, 0.001), colour, sides, r1);
  }
}

/** Small deterministic random numbers. */
export function rng(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** A tint as linear rgb, varied a little so no two walls match exactly. */
export function vary(hex: number, r: () => number, amount = 0.06): Color {
  const c = new Color(hex);
  const k = 1 + (r() - 0.5) * 2 * amount;
  return c.multiplyScalar(k);
}

export const GLASS: MatKey[] = ['glassA', 'glassA', 'glassA', 'glassB', 'glassB', 'glassB', 'glassB', 'glassC'];

const atlases = new WeakMap<TownBuild, Signs[]>();

/**
 * Every painted sign, plate and notice of the houses part drawn on one canvas, so they
 * share one material and merge into a few draw calls. Signs glow a little after dark.
 */
export class Signs {
  readonly texture: CanvasTexture;
  readonly material: MeshStandardMaterial;
  private readonly g: CanvasRenderingContext2D;
  private x = 0;
  private y = 0;
  private row = 0;

  /** Page 0 holds the small signs; page 1 the shop fascias at full size, posters and boards. */
  static of(c: TownBuild, page = 0): Signs {
    let pages = atlases.get(c);
    if (!pages) atlases.set(c, pages = []);
    return (pages[page] ??= new Signs(c));
  }

  private constructor(c: TownBuild, readonly size = 2048) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    this.g = canvas.getContext('2d')!;
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.material = new MeshStandardMaterial({ map: this.texture, emissiveMap: this.texture, emissive: 0xffffff, emissiveIntensity: 0.1, roughness: 0.55, envMapIntensity: 0.4 });
    this.material.name = 'h-signs';
    c.glows.push({ material: this.material, golden: 0.08, night: 0.4, late: 0.32 });
  }

  /** Draw into a free cell of w x h pixels; returns its uv rectangle. */
  cell(w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void): [number, number, number, number] {
    const pad = 6;
    if (this.x + w + pad > this.size) { this.x = 0; this.y += this.row + pad; this.row = 0; }
    if (this.y + h > this.size) throw new Error('Sign atlas is full');
    const { g } = this;
    g.save();
    g.translate(this.x, this.y);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    draw(g, w, h);
    g.restore();
    const S = this.size;
    const out: [number, number, number, number] = [(this.x + 0.5) / S, 1 - (this.y + h - 0.5) / S, (this.x + w - 0.5) / S, 1 - (this.y + 0.5) / S];
    this.x += w + pad;
    this.row = Math.max(this.row, h);
    this.texture.needsUpdate = true;
    return out;
  }

  /** A flat sign w x h metres, centred at (x, y, z) in world space, facing `yaw`. */
  put(parent: Object3D, uv: [number, number, number, number], w: number, h: number, x: number, y: number, z: number, yaw: number): Mesh {
    const geo = new PlaneGeometry(w, h);
    const a = geo.attributes.uv;
    for (let i = 0; i < a.count; i++) a.setXY(i, uv[0] + a.getX(i) * (uv[2] - uv[0]), uv[1] + a.getY(i) * (uv[3] - uv[1]));
    const m = new Mesh(geo, this.material);
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  /** Copy an existing canvas into the atlas, scaled to w x h pixels. */
  copy(image: CanvasImageSource, w: number, h: number): [number, number, number, number] {
    return this.cell(w, h, (g) => g.drawImage(image, 0, 0, w, h));
  }
}
