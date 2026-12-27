import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial, Vector2, type Texture } from 'three';
import { BLOCKS, centreLine, EXIT_TRACK, landHeight, PIER, PIER_HEAD, ROADS, shoreDistance, SPOTS, TOWN, type Rect } from './town-plan';

/** Height of the still sea. The promenade stands a little over a metre above it. */
export const SEA = -1.1;

/** Where the pavements and blocks stand a kerb high; the same box groundAt uses. */
export const BUILT: Rect = { x0: -103, x1: 103, z0: -68, z1: 62.4 };

const ease = (v: number): number => { const k = Math.min(Math.max(v, 0), 1); return k * k * (3 - 2 * k); };
const inside = (r: Rect, x: number, z: number, pad = 0): boolean => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;

/** Smooth deterministic noise, about one bump per unit. */
export function noise2(x: number, z: number): number {
  const h = (i: number, j: number): number => {
    let n = Math.imul(i, 374761393) + Math.imul(j, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = x - i;
  const fz = z - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}

const fbm = (x: number, z: number): number => noise2(x, z) * 0.55 + noise2(x * 2.1 + 7, z * 2.1 + 3) * 0.3 + noise2(x * 4.3 + 1, z * 4.3 + 9) * 0.15;

/** Hills beyond the town's edge, nothing inside it: walkers only ever stand on the plan's own heights. */
export function farRise(x: number, z: number): number {
  const out = Math.max(TOWN.x0 - x, x - TOWN.x1 - 40, TOWN.z0 - z, 0);
  if (out <= 0) return 0;
  return ease(out / 260) * (26 + 34 * fbm(x / 160, z / 160)) + ease(out / 60) * 4 * fbm(x / 40, z / 40);
}

/** Buckets of road segments, so asking how far a point is from a road is cheap. */
const CELL = 12;
let buckets: Map<number, [number, number, number, number, number][]> | null = null;
/** Drop what was worked out for the town's ground; it is worked out again when next asked. Called when the town is unloaded. */
export function clearGround(): void { buckets = null; }
const key = (i: number, j: number): number => (i + 2000) * 4000 + j + 2000;

function fill(): Map<number, [number, number, number, number, number][]> {
  const map = new Map<number, [number, number, number, number, number][]>();
  for (const r of ROADS) {
    const line = centreLine(r);
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1];
      const b = line[i];
      const half = r.width / 2;
      const seg: [number, number, number, number, number] = [a.x, a.z, b.x, b.z, half];
      const pad = half + 8;
      for (let ci = Math.floor((Math.min(a.x, b.x) - pad) / CELL); ci <= Math.floor((Math.max(a.x, b.x) + pad) / CELL); ci++) {
        for (let cj = Math.floor((Math.min(a.z, b.z) - pad) / CELL); cj <= Math.floor((Math.max(a.z, b.z) + pad) / CELL); cj++) {
          const k = key(ci, cj);
          const list = map.get(k);
          if (list) list.push(seg); else map.set(k, [seg]);
        }
      }
    }
  }
  return map;
}

/** Metres from the nearest road's edge: negative on the tarmac, capped at 8 away. */
export function roadDistance(x: number, z: number): number {
  buckets ??= fill();
  let best = 8;
  for (const [ax, az, bx, bz, half] of buckets.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
    const dx = bx - ax;
    const dz = bz - az;
    const k = Math.min(Math.max(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0), 1);
    const d = Math.hypot(x - ax - dx * k, z - az - dz * k) - half;
    if (d < best) best = d;
  }
  return best;
}

/** The promenade's sea wall drops straight into the water. */
const walled = (x: number, z: number): boolean => x > -122 && x < 101 && z > BUILT.z1 - 0.01;

/**
 * Height of the drawn ground. Where people and cars go it is exactly the plan's land; inside the
 * built town it hides a little below the pavements and roads drawn over it; at the shore it falls
 * away under the water, gently on the western beach and steeply under the eastern cliffs.
 */
export function terrainHeight(x: number, z: number): number {
  if (walled(x, z) && !inside(PIER, x, z) && !inside(PIER_HEAD, x, z)) return SEA - 3;
  const land = landHeight(x, z) + farRise(x, z);
  let y = land;
  if (inside(BUILT, x, z)) y -= 0.08;
  // A little under the open roads, so a triangle of ground never shows through the tarmac.
  else y -= 0.06 * (1 - ease((roadDistance(x, z) - 0.3) / 2.4));
  const sd = shoreDistance(x, z);
  if (sd < 0.7) {
    const steep = ease((land - 1.5) / 3);
    const reach = 9 - 6.5 * steep;
    y = y + (SEA - 2.4 - y) * ease((0.7 - sd) / reach);
  }
  return y;
}

export interface GroundMaps { grass: Texture; grassNormal: Texture; rock: Texture; gravel: Texture }

/** Rock on steep faces and cliff tops, shingle on the beach, worn earth along the road. */
function splat(x: number, z: number, y: number, slope: number): [number, number, number] {
  const sd = shoreDistance(x, z);
  const rd = roadDistance(x, z);
  const land = landHeight(x, z) + farRise(x, z);
  let rock = ease((slope - 0.45) / 0.35);
  let shingle = 0;
  if (sd < 6) {
    if (land > 2.2) rock = Math.max(rock, ease((3 - sd) / 4));
    else shingle = ease((6 - sd) / 5);
  }
  if (y < SEA + 0.4) shingle = Math.max(shingle, 1 - rock);
  let dirt = ease((1.4 - rd) / 1.2) * 0.85;
  // Lay-bys, the lighthouse car park and the mouth of the field gate are gravel; the fire pit is ash and sand.
  for (const [cx, cz, r] of GRAVEL) dirt = Math.max(dirt, ease((r - Math.hypot(x - cx, z - cz)) / 2.5));
  // The farm track out to the closed gate at the edge.
  if (x < EXIT_TRACK[0].x + 2 && z > 6 && z < 16) dirt = Math.max(dirt, ease((2.1 - trackDistance(x, z)) / 0.9));
  dirt = Math.max(dirt, ease((fbm(x / 9, z / 9) - 0.72) / 0.1) * 0.6);
  return [rock, shingle, dirt];
}

const GRAVEL: [number, number, number][] = [
  [176, 48, 9], [4, -145, 7], [SPOTS.layBy.x - 0.6, SPOTS.layBy.z, 6.2], [SPOTS.westGate.x - 0.8, SPOTS.westGate.z, 3.2], [SPOTS.firePit.x, SPOTS.firePit.z, 2.4],
];

/** Metres from the middle of the farm track. */
export function trackDistance(x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < EXIT_TRACK.length; i++) {
    const a = EXIT_TRACK[i - 1];
    const b = EXIT_TRACK[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const k = Math.min(Math.max(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0), 1);
    best = Math.min(best, Math.hypot(x - a.x - dx * k, z - a.z - dz * k));
  }
  return best;
}

/** How thickly grass grows on open ground, 0 to 1: none on roads, rock, shingle or gravel. */
export function grassGrowth(x: number, z: number): number {
  if (inside(BUILT, x, z, 0.3)) return 0;
  const e = 1;
  const y = terrainHeight(x, z);
  const slope = Math.hypot(terrainHeight(x + e, z) - terrainHeight(x - e, z), terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
  const [rock, shingle, dirt] = splat(x, z, y, slope);
  if (roadDistance(x, z) < 0.4) return 0;
  return Math.max(0, 1 - rock * 1.4 - shingle * 1.4 - dirt * 1.1) * (0.8 + 0.2 * fbm(x / 6, z / 6));
}

/** Meadow tint: greener in hollows and on lawns, drier and paler up the hills and on the cape. */
export function tint(x: number, z: number, y: number, out: Color): Color {
  const dry = ease((y - 4) / 14) * 0.6 + fbm(x / 70, z / 70) * 0.45;
  const g = fbm(x / 13 + 40, z / 13);
  out.setRGB(0.72 + dry * 0.28 + g * 0.08, 0.9 + dry * 0.06 + g * 0.08, 0.6 - dry * 0.06 + g * 0.04);
  if (inside(BLOCKS.park, x, z, 1)) out.setRGB(0.74, 0.97, 0.6);
  return out;
}

/** One square of ground, with the extra attributes the ground shader blends by. */
export function patch(x0: number, z0: number, x1: number, z1: number, step: number, skip?: Rect, height = terrainHeight): BufferGeometry {
  const nx = Math.round((x1 - x0) / step);
  const nz = Math.round((z1 - z0) / step);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const sp: number[] = [];
  const index: number[] = [];
  const c = new Color();
  const e = step;
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + i * step;
      const z = z0 + j * step;
      const y = height(x, z);
      const gx = (height(x + e, z) - height(x - e, z)) / (2 * e);
      const gz = (height(x, z + e) - height(x, z - e)) / (2 * e);
      const l = Math.hypot(gx, 1, gz);
      pos.push(x, y, z);
      nor.push(-gx / l, 1 / l, -gz / l);
      uv.push(x, z);
      tint(x, z, y, c);
      col.push(c.r, c.g, c.b);
      sp.push(...splat(x, z, y, Math.hypot(gx, gz)));
    }
  }
  const w = nx + 1;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      if (skip && x0 + i * step >= skip.x0 && x0 + (i + 1) * step <= skip.x1 && z0 + j * step >= skip.z0 && z0 + (j + 1) * step <= skip.z1) continue;
      const a = j * w + i;
      index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('splat', new Float32BufferAttribute(sp, 3));
  g.setIndex(index);
  return g;
}

/**
 * The ground shader: grass sampled at two scales so it never visibly repeats, blended with
 * rock, shingle and earth by the splat weights, all measured in metres.
 */
export function groundMaterial(maps: GroundMaps): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ name: 'terrain', map: maps.grass, normalMap: maps.grassNormal, vertexColors: true, roughness: 0.97, envMapIntensity: 0.15 });
  m.normalScale = new Vector2(0.7, 0.7);
  m.onBeforeCompile = (s) => {
    s.uniforms.rockMap = { value: maps.rock };
    s.uniforms.gravelMap = { value: maps.gravel };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 splat;\nvarying vec3 vSplat;\nvarying vec2 vGround;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvSplat = splat;\nvGround = uv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D rockMap, gravelMap;\nvarying vec3 vSplat;\nvarying vec2 vGround;')
      .replace('#include <map_fragment>', /* glsl */ `
        vec2 gp = vGround;
        float big = texture2D( gravelMap, gp * 0.013 ).g;
        vec3 g1 = texture2D( map, gp * 0.31 ).rgb;
        vec3 g2 = texture2D( map, vec2( gp.y, -gp.x ) * 0.083 + 0.37 ).rgb;
        vec3 grass = mix( g1, g2, smoothstep( 0.3, 0.7, big ) * 0.6 ) * vec3( 0.8, 1.0, 0.68 );
        vec3 rock = texture2D( rockMap, gp * 0.16 ).rgb * vec3( 1.05, 1.0, 0.95 ) * 1.35;
        vec3 shingle = texture2D( gravelMap, gp * 0.42 ).rgb * vec3( 1.02, 0.98, 0.9 );
        vec3 dirt = texture2D( gravelMap, gp * 0.27 + 0.5 ).rgb * vec3( 0.86, 0.76, 0.6 );
        vec3 base = grass * vColor.rgb;
        base = mix( base, dirt, clamp( vSplat.z, 0.0, 1.0 ) );
        base = mix( base, shingle, clamp( vSplat.y, 0.0, 1.0 ) );
        base = mix( base, rock, clamp( vSplat.x, 0.0, 1.0 ) );
        diffuseColor.rgb = base;`)
      // vColor is folded in above.
      .replace('#include <color_fragment>', '')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec3 mapN = texture2D( normalMap, vGround * 0.31 ).xyz * 2.0 - 1.0;
        mapN.xy *= normalScale * ( 1.0 - clamp( vSplat.x + vSplat.y, 0.0, 1.0 ) * 0.5 );
        normal = normalize( tbn * mapN );`);
  };
  m.customProgramCacheKey = () => 'town-ground';
  return m;
}

/** Fine ground over the town and its hills, coarse ground out to the horizon. */
export function terrain(maps: GroundMaps): Mesh[] {
  const material = groundMaterial(maps);
  const inner: Rect = { x0: -300, x1: 300, z0: -250, z1: 130 };
  const out: Mesh[] = [];
  const CHUNK_X = 150;
  const CHUNK_Z = 95;
  for (let x = inner.x0; x < inner.x1; x += CHUNK_X) {
    for (let z = inner.z0; z < inner.z1; z += CHUNK_Z) {
      const g = patch(x, z, x + CHUNK_X, z + CHUNK_Z, 2);
      const m = new Mesh(g, material);
      m.receiveShadow = true;
      // Drawn after the town: whatever pavement, wall or house stands on it then hides it
      // before its many texture reads are paid for.
      m.renderOrder = 1;
      m.name = `ground ${x},${z}`;
      out.push(m);
    }
  }
  const far = new Mesh(patch(-900, -900, 900, 150, 25, inner), material);
  far.name = 'ground far';
  far.renderOrder = 1;
  far.receiveShadow = true;
  out.push(far);
  return out;
}

