import { BufferGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, RepeatWrapping, type Group } from 'three';
import { painted, seeded } from '../world/models';
import { BUILT } from './town-land-ground';
import { BLOCKS, centreLine, CROSSINGS, groundAt, JUNCTIONS, KERB, landHeight, ROADS, type Point, type Rect, type Road } from './town-plan';

export interface RoadMaterials { asphalt: MeshStandardMaterial; paving: MeshStandardMaterial; promenade: MeshStandardMaterial; setts: MeshStandardMaterial; yard: MeshStandardMaterial; kerb: MeshStandardMaterial }

const streets = ROADS.filter((r) => r.kind === 'street');
const inside = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** The tarmac of a straight street, ends included, as groundAt sees it. */
export function streetRect(r: Road): Rect {
  const [a, b] = r.points;
  const h = r.width / 2;
  return { x0: Math.min(a.x, b.x) - h, x1: Math.max(a.x, b.x) + h, z0: Math.min(a.z, b.z) - h, z1: Math.max(a.z, b.z) + h };
}

/** A flat-shaded quad list builder with metre UVs. */
class Quads {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  /** A horizontal rectangle at a height that may vary per corner. */
  top(x0: number, z0: number, x1: number, z1: number, y: (x: number, z: number) => number): void {
    const p = [[x0, z0], [x0, z1], [x1, z0], [x1, z0], [x0, z1], [x1, z1]];
    for (const [x, z] of p) { this.pos.push(x, y(x, z), z); this.nor.push(0, 1, 0); this.uv.push(x, z); }
  }
  /** Any four corners in order round the edge; wound so the face looks along `n`. */
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], uvOf: (p: number[]) => [number, number]): void {
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const facing = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    for (const p of facing >= 0 ? [a, b, c, a, c, d] : [a, d, c, a, c, b]) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.uv.push(...uvOf(p)); }
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2));
    return g;
  }
  get empty(): boolean { return this.pos.length === 0; }
}

/** Every 15 m plus every road and block edge: the town's ground is cut along these lines. */
function cuts(lo: number, hi: number, axis: 'x' | 'z'): number[] {
  const set = new Set<number>([lo, hi]);
  for (let v = Math.ceil(lo / 15) * 15; v < hi; v += 15) set.add(v);
  for (const r of streets) { const s = streetRect(r); set.add(axis === 'x' ? s.x0 : s.z0); set.add(axis === 'x' ? s.x1 : s.z1); }
  for (const b of Object.values(BLOCKS)) { set.add(axis === 'x' ? b.x0 : b.z0); set.add(axis === 'x' ? b.x1 : b.z1); }
  return [...set].filter((v) => v >= lo && v <= hi).sort((a, b) => a - b);
}

export type Zone = 'road' | 'paving' | 'promenade' | 'setts' | 'lawn' | 'yard';

/** What the ground of the built town is at a point. */
export function zoneAt(x: number, z: number): Zone {
  if (groundAt(x, z) - landHeight(x, z) < 0.06) return 'road';
  if (inside(BLOCKS.market, x, z)) return 'setts';
  if (inside(BLOCKS.park, x, z)) return 'lawn';
  if (inside(BLOCKS.promenade, x, z)) return 'promenade';
  if (inside(BLOCKS.yard, x, z)) return 'yard';
  return 'paving';
}

/**
 * The built town's ground: tarmac at road level, pavements and squares one kerb higher,
 * and granite kerbstones wherever the two meet. The park lawn is left to the green part.
 */
export function townGround(fixed: Group, m: RoadMaterials): void {
  const xs = cuts(BUILT.x0, BUILT.x1, 'x');
  const zs = cuts(BUILT.z0, BUILT.z1, 'z');
  const zone: Zone[][] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    zone.push([]);
    for (let j = 0; j < zs.length - 1; j++) zone[i].push(zoneAt((xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2));
  }
  const material: Record<Exclude<Zone, 'lawn'>, MeshStandardMaterial> = { road: m.asphalt, paving: m.paving, promenade: m.promenade, setts: m.setts, yard: m.yard };
  const up = (x: number, z: number): number => landHeight(x, z) + KERB;
  const down = (x: number, z: number): number => landHeight(x, z);
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const k = zone[i][j];
      if (k === 'lawn') continue;
      const q = new Quads();
      // Fine enough to follow the slope at the northern edge.
      const n = Math.max(1, Math.ceil((xs[i + 1] - xs[i]) / 5));
      const nz = Math.max(1, Math.ceil((zs[j + 1] - zs[j]) / 5));
      for (let a = 0; a < n; a++) for (let b = 0; b < nz; b++) {
        const x0 = xs[i] + ((xs[i + 1] - xs[i]) * a) / n;
        const x1 = xs[i] + ((xs[i + 1] - xs[i]) * (a + 1)) / n;
        const z0 = zs[j] + ((zs[j + 1] - zs[j]) * b) / nz;
        const z1 = zs[j] + ((zs[j + 1] - zs[j]) * (b + 1)) / nz;
        q.top(x0, z0, x1, z1, k === 'road' ? down : up);
      }
      const mesh = new Mesh(q.geometry(), material[k]);
      mesh.receiveShadow = true;
      mesh.name = k;
      fixed.add(mesh);
    }
  }
  // Kerbs: along every cell edge with a raised side and a road (or open land) side.
  const raised = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < xs.length - 1 && j < zs.length - 1 && zone[i][j] !== 'road';
  for (let i = 0; i <= xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const l = raised(i - 1, j);
      const r = raised(i, j);
      if (l === r) continue;
      kerb(fixed, m.kerb, xs[i], zs[j], xs[i], zs[j + 1], l ? -1 : 1);
    }
  }
  for (let j = 0; j <= zs.length - 1; j++) {
    // The southern edge is the sea wall.
    if (j === zs.length - 1) continue;
    for (let i = 0; i < xs.length - 1; i++) {
      const a = raised(i, j - 1);
      const b = raised(i, j);
      if (a === b) continue;
      kerb(fixed, m.kerb, xs[i], zs[j], xs[i + 1], zs[j], a ? -1 : 1);
    }
  }
}

/**
 * Granite kerbstones from one point to another along x or z. `side` is the raised side, -1 or
 * +1 along the axis across the run. Laid as short stones so they follow the ground and tile well.
 */
function kerb(fixed: Group, material: MeshStandardMaterial, x0: number, z0: number, x1: number, z1: number, side: number): void {
  const alongX = z0 === z1;
  const len = alongX ? x1 - x0 : z1 - z0;
  const W = 0.15;
  const q = new Quads();
  const stones = Math.max(1, Math.round(len / 0.9));
  for (let s = 0; s < stones; s++) {
    const a = (len * s) / stones + 0.004;
    const b = (len * (s + 1)) / stones - 0.004;
    const p = (t: number, across: number, y: number): number[] => alongX ? [x0 + t, y, z0 + across] : [x0 + across, y, z0 + t];
    const mid = alongX ? [x0 + (a + b) / 2, z0] : [x0, z0 + (a + b) / 2];
    const base = landHeight(mid[0], mid[1]);
    const top = base + KERB + 0.004;
    const low = base - 0.05;
    const inner = side * W;
    // Top, then the face toward the road with a small chamfer at its upper edge.
    const n = alongX ? [0, 0, -side] : [-side, 0, 0];
    const uvTop = (v: number[]): [number, number] => [v[0], v[2]];
    const uvFace = (v: number[]): [number, number] => [alongX ? v[0] : v[2], v[1]];
    const quad = q.quad.bind(q);
    quad(p(a, 0.012 * side, top), p(b, 0.012 * side, top), p(b, inner, top), p(a, inner, top), [0, 1, 0], uvTop);
    quad(p(a, 0, low), p(b, 0, low), p(b, 0, top - 0.012), p(a, 0, top - 0.012), n, uvFace);
    const ch = [n[0] * 0.7, 0.7, n[2] * 0.7];
    quad(p(a, 0, top - 0.012), p(b, 0, top - 0.012), p(b, 0.012 * side, top), p(a, 0.012 * side, top), ch, uvFace);
  }
  const mesh = new Mesh(q.geometry(), material);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'kerb';
  fixed.add(mesh);
}

/** Tarmac outside the built town: the coast road and Orchard Hill as ribbons that follow the land. */
export function openRoads(fixed: Group, asphalt: MeshStandardMaterial): void {
  for (const r of ROADS.filter((x) => x.kind === 'coast')) {
    const line = centreLine(r);
    const half = r.width / 2;
    for (let s = 0; s < line.length - 1; s += 8) {
      const q = new Quads();
      for (let i = s; i < Math.min(s + 8, line.length - 1); i++) {
        const [a, b] = [line[i], line[i + 1]];
        const [na, nb] = [normalAt(line, i), normalAt(line, i + 1)];
        const parts = 4;
        for (let k = 0; k < parts; k++) {
          const u0 = -half + (2 * half * k) / parts;
          const u1 = -half + (2 * half * (k + 1)) / parts;
          const v = (p: Point, n: Point, u: number): number[] => { const x = p.x + n.x * u; const z = p.z + n.z * u; return [x, landHeight(x, z) + 0.01, z]; };
          q.quad(v(a, na, u0), v(a, na, u1), v(b, nb, u1), v(b, nb, u0), [0, 1, 0], (p) => [p[0], p[2]]);
        }
      }
      const g = q.geometry();
      g.computeVertexNormals();
      // Quads wound clockwise seen from above get normals pointing into the ground, which left
      // the coast road black in full sun: the road always faces the sky.
      const n = g.attributes.normal;
      for (let i = 0; i < n.count; i++) if (n.getY(i) < 0) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
      fixed.add(named(new Mesh(g, asphalt), 'coast road'));
    }
  }
  // Quay Road runs on past the built town to meet the coast road.
  const q = new Quads();
  const s = streetRect(ROADS[0]);
  for (let x = s.x0; x < BUILT.x0; x += 5) q.top(x, s.z0, Math.min(x + 5, BUILT.x0), s.z1, (px, pz) => landHeight(px, pz) + 0.01);
  fixed.add(named(new Mesh(q.geometry(), asphalt), 'quay west'));
}

const named = (m: Mesh, name: string): Mesh => { m.name = name; m.receiveShadow = true; return m; };

/** Unit vector to the left of travel at a point of a centre line, i.e. the +u side of the ribbon. */
function normalAt(line: Point[], i: number): Point {
  const a = line[Math.max(i - 1, 0)];
  const b = line[Math.min(i + 1, line.length - 1)];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  return { x: dz / l, z: -dx / l };
}

/** Faded road paint: a noise mask that eats holes in the lines where tyres wear them. */
export function paint(color: number): MeshStandardMaterial {
  const r = seeded(7);
  const wear = painted(256, 256, (c) => {
    c.fillStyle = '#fff';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      const g = Math.floor(r() * 120);
      c.fillStyle = `rgba(${g},${g},${g},${0.25 + r() * 0.6})`;
      c.beginPath();
      c.ellipse(r() * 256, r() * 256, 1 + r() * 7, 1 + r() * 3, r() * 3, 0, 7);
      c.fill();
    }
  });
  wear.colorSpace = '';
  wear.wrapS = wear.wrapT = RepeatWrapping;
  wear.repeat.set(0.5, 0.5);
  return new MeshStandardMaterial({
    name: 'road paint', color, roughness: 0.62, envMapIntensity: 0.3, alphaMap: wear, alphaTest: 0.42,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
}

/**
 * A zebra on every arm of the junctions with lights, on the line people walk across them:
 * the middle of the pavements either side, as the crowd's paths work it out.
 */
export function signalCrossings(): { x: number; z: number; along: 'x' | 'z' }[] {
  const pavementMiddle = (id: string): number => { const r = ROADS.find((x) => x.id === id)!; return r.width / 2 + r.pavement / 2; };
  const out: { x: number; z: number; along: 'x' | 'z' }[] = [];
  for (const j of JUNCTIONS.filter((x) => x.lights)) {
    // The side street runs north from the quay; the quay runs on both sides.
    const side = streets.find((r) => r.points[0].x === r.points[1].x && r.points.some((p) => p.x === j.x && p.z === j.z))!;
    const quay = streets.find((r) => r.points[0].z === r.points[1].z && r.points[0].z === j.z)!;
    out.push({ x: j.x, z: j.z - pavementMiddle(quay.id), along: 'x' });
    for (const k of [-1, 1]) out.push({ x: j.x + k * pavementMiddle(side.id), z: j.z, along: 'z' });
  }
  return out;
}

/** Lines on the tarmac: centre dashes, stop and give-way lines, zebra crossings, edge lines on the coast road. */
export function markings(fixed: Group, white: MeshStandardMaterial): void {
  const q = new Quads();
  const flat = (x: number, z: number, w: number, d: number): void => {
    const y = (px: number, pz: number): number => landHeight(px, pz) + 0.006;
    q.top(x - w / 2, z - d / 2, x + w / 2, z + d / 2, y);
  };
  const junctionNear = (x: number, z: number, pad: number): boolean => JUNCTIONS.some((j) => Math.abs(j.x - x) < 3.5 + pad && Math.abs(j.z - z) < 3.5 + pad);
  const crossingNear = (x: number, z: number, pad: number): boolean => CROSSINGS.some((c) => Math.abs(c.x - x) < pad && Math.abs(c.z - z) < pad);
  for (const r of streets) {
    const [a, b] = r.points;
    const alongX = a.z === b.z;
    const from = alongX ? Math.min(a.x, b.x) : Math.min(a.z, b.z);
    const to = alongX ? Math.max(a.x, b.x) : Math.max(a.z, b.z);
    for (let t = from + 1; t < to - 3; t += 6) {
      const [x, z] = alongX ? [t + 1.5, a.z] : [a.x, t + 1.5];
      if (junctionNear(x, z, 5) || crossingNear(x, z, 6.5)) continue;
      if (alongX) flat(x, z, 3, 0.12); else flat(x, z, 0.12, 3);
    }
  }
  // At each junction, a line across the incoming lane of every arm that must stop or give way.
  for (const j of JUNCTIONS) {
    for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const road = streets.find((r) => {
        const s = streetRect(r);
        const along = r.points[0].z === r.points[1].z;
        if (along !== (ox !== 0)) return false;
        return inside(s, j.x + ox * 8, j.z + oz * 8) && inside(s, j.x, j.z);
      });
      if (!road) continue;
      const through = streets.some((r) => r !== road && (() => { const s = streetRect(r); return inside(s, j.x + oz * 8, j.z + ox * 8) && inside(s, j.x - oz * 8, j.z - ox * 8); })());
      const ends = !inside(streetRect(road), j.x - ox * 8, j.z - oz * 8);
      if (!j.lights && !(ends && through)) continue;
      const half = road.width / 2;
      // With lights the line stands back behind the zebra people cross on.
      const d = half + (j.lights ? 4.9 : 0.6);
      // Incoming traffic travels -o and keeps right, so its lane is on (oz, -ox) from the centre.
      const rx = oz;
      const rz = -ox;
      const cx = j.x + ox * d + (rx * half) / 2;
      const cz = j.z + oz * d + (rz * half) / 2;
      const across = ox !== 0 ? [0.3, half - 0.2] : [half - 0.2, 0.3];
      if (j.lights) flat(cx, cz, across[0], across[1]);
      else {
        // Give way: two rows of short dashes.
        for (const extra of [0, 0.55]) {
          for (let k = 0; k < 5; k++) {
            const u = -half / 2 + 0.35 + (k * (half - 0.6)) / 4.5;
            const px = j.x + ox * (d + extra) + rx * (half / 2 + u);
            const pz = j.z + oz * (d + extra) + rz * (half / 2 + u);
            if (ox !== 0) flat(px, pz, 0.22, 0.55); else flat(px, pz, 0.55, 0.22);
          }
        }
      }
    }
  }
  // Zebra crossings: bars along the traffic, stepped across from kerb to kerb.
  for (const c of [...CROSSINGS, ...signalCrossings()]) {
    const road = streets.find((r) => inside(streetRect(r), c.x, c.z))!;
    const half = road.width / 2;
    for (let t = -half + 0.3; t < half - 0.2; t += 1) {
      if (c.along === 'z') flat(c.x, c.z + t + 0.25, 3, 0.5); else flat(c.x + t + 0.25, c.z, 0.5, 3);
    }
  }
  fixed.add(named(new Mesh(q.geometry(), white), 'street paint'));
  // The open roads: a dashed centre and solid edges, laid as ribbons in pieces.
  for (const r of ROADS.filter((x) => x.kind === 'coast')) {
    const line = centreLine(r);
    const half = r.width / 2;
    let run = 0;
    for (let s = 0; s < line.length - 1; s += 10) {
      const p = new Quads();
      for (let i = s; i < Math.min(s + 10, line.length - 1); i++) {
        const [a, b] = [line[i], line[i + 1]];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const [na, nb] = [normalAt(line, i), normalAt(line, i + 1)];
        const strip = (u: number, w: number, t0: number, t1: number): void => {
          const at = (t: number, uu: number): number[] => {
            const k = t / len;
            const x = a.x + (b.x - a.x) * k + (na.x + (nb.x - na.x) * k) * uu;
            const z = a.z + (b.z - a.z) * k + (na.z + (nb.z - na.z) * k) * uu;
            return [x, landHeight(x, z) + 0.016, z];
          };
          p.quad(at(t0, u - w / 2), at(t0, u + w / 2), at(t1, u + w / 2), at(t1, u - w / 2), [0, 1, 0], (v) => [v[0], v[2]]);
        };
        if (inBuiltOrStreet(a)) { run += len; continue; }
        for (const u of [-half + 0.3, half - 0.3]) strip(u, 0.12, 0, len);
        // Dashes 3 m on, 6 m off, measured along the whole road.
        for (let t = Math.floor(run / 9) * 9 - run; t < len; t += 9) if (t + 3 > 0) strip(0, 0.12, Math.max(t, 0), Math.min(t + 3, len));
        run += len;
      }
      if (!p.empty) fixed.add(named(new Mesh(p.geometry(), white), 'coast paint'));
    }
  }
}

/** The ends of the coast road where it joins the town's streets carry the streets' own paint. */
const inBuiltOrStreet = (p: Point): boolean => (p.x > BUILT.x0 - 21 && p.x < BUILT.x1 && p.z > BUILT.z0 && p.z < BUILT.z1) || (p.x > -104 && p.x < -98 && p.z < -38);
