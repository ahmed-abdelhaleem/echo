/** Flat collision for walkable rooms: upright boxes and posts versus a round body. */
export interface Blocker {
  x: number;
  z: number;
  /** Half extents; a post uses hw as its radius and hd = 0. */
  hw: number;
  hd: number;
  yaw: number;
  /** Vertical span, used by the camera. */
  y0: number;
  y1: number;
  /** Walls hide the camera; low furniture does not. */
  blocksCamera: boolean;
  enabled: boolean;
  name: string;
  /** Changes place while playing, so it is never filed under one spot. */
  moving?: boolean;
  /** Set by a story on something that is part of the place at every hour. */
  stays?: boolean;
}

export interface Area { x0: number; x1: number; z0: number; z1: number }

/** Beyond this many blockers they are filed in a grid instead of checked one by one. */
const MANY = 120;
const BIN = 8;
/** Posts thinner than this (sign poles, bollards' tops) never stop the camera: it passes them. */
export const THIN_POST = 0.12;
/** Indoors, anything at least this tall that a person cannot see over from a low camera hides it too. */
const FURNITURE_HEIGHT = 0.75;
/** A world no wider than this is a room: its furniture is in the camera's way. */
const ROOM_SIZE = 30;

export class CollisionWorld {
  readonly blockers: Blocker[] = [];
  /** Extra limits such as a shoreline: each may push the point back and says whether it did. */
  readonly limits: ((p: { x: number; z: number }, radius: number) => boolean)[] = [];
  private bins: Map<number, Blocker[]> | null = null;
  private loose: Blocker[] = [];
  private filed = 0;
  private readonly found = new Set<Blocker>();
  /** A room: furniture as tall as a counter stops the camera without being marked for it. */
  readonly indoor: boolean;
  constructor(public area: Area) {
    this.indoor = area.x1 - area.x0 <= ROOM_SIZE && area.z1 - area.z0 <= ROOM_SIZE;
  }

  private static key(i: number, j: number): number { return (i + 4096) * 8192 + j + 4096; }

  private static spread(b: Blocker): [number, number] {
    if (b.hd === 0) return [b.hw, b.hw];
    const c = Math.abs(Math.cos(b.yaw));
    const s = Math.abs(Math.sin(b.yaw));
    return [c * b.hw + s * b.hd, s * b.hw + c * b.hd];
  }

  /** Everything that could touch a box around a point. */
  private near(x0: number, x1: number, z0: number, z1: number): Iterable<Blocker> {
    if (this.blockers.length <= MANY) return this.blockers;
    if (!this.bins || this.filed !== this.blockers.length) {
      this.bins = new Map();
      this.loose = [];
      this.filed = this.blockers.length;
      for (const b of this.blockers) {
        if (b.moving) { this.loose.push(b); continue; }
        const [ex, ez] = CollisionWorld.spread(b);
        for (let i = Math.floor((b.x - ex) / BIN); i <= Math.floor((b.x + ex) / BIN); i++) for (let j = Math.floor((b.z - ez) / BIN); j <= Math.floor((b.z + ez) / BIN); j++) {
          const k = CollisionWorld.key(i, j);
          const list = this.bins.get(k);
          if (list) list.push(b); else this.bins.set(k, [b]);
        }
      }
    }
    const i0 = Math.floor(x0 / BIN);
    const i1 = Math.floor(x1 / BIN);
    const j0 = Math.floor(z0 / BIN);
    const j1 = Math.floor(z1 / BIN);
    if (i0 === i1 && j0 === j1 && this.loose.length === 0) return this.bins.get(CollisionWorld.key(i0, j0)) ?? [];
    // One set, reused: the camera asks every frame and must not leave garbage behind.
    const found = this.found;
    found.clear();
    for (const b of this.loose) found.add(b);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const b of this.bins.get(CollisionWorld.key(i, j)) ?? []) found.add(b);
    return found;
  }

  box(name: string, x: number, z: number, w: number, d: number, options: { yaw?: number; y0?: number; y1?: number; camera?: boolean; moving?: boolean } = {}): Blocker {
    const b: Blocker = {
      name, x, z, hw: w / 2, hd: d / 2, yaw: options.yaw ?? 0, y0: options.y0 ?? 0, y1: options.y1 ?? 1,
      blocksCamera: options.camera ?? false, enabled: true, moving: options.moving,
    };
    this.blockers.push(b);
    return b;
  }

  /** A round blocker. Trunks and wide posts stop the camera; thin ones (under THIN_POST) do not unless asked. */
  post(name: string, x: number, z: number, radius: number, y1 = 1, options: { camera?: boolean } = {}): Blocker {
    const b: Blocker = { name, x, z, hw: radius, hd: 0, yaw: 0, y0: 0, y1, blocksCamera: options.camera ?? radius >= THIN_POST, enabled: true };
    this.blockers.push(b);
    return b;
  }

  /** Push a circle out of everything it overlaps, so it slides along surfaces. */
  resolve(p: { x: number; z: number }, radius: number): boolean {
    let touched = false;
    for (let pass = 0; pass < 4; pass++) {
      let moved = false;
      for (const b of this.near(p.x - radius, p.x + radius, p.z - radius, p.z + radius)) {
        if (!b.enabled) continue;
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        if (b.hd === 0) {
          const min = b.hw + radius;
          const d = Math.hypot(dx, dz);
          if (d < min) {
            const k = d > 1e-6 ? min / d : 0;
            p.x = b.x + (k ? dx * k : min);
            p.z = b.z + dz * k;
            moved = true;
          }
          continue;
        }
        const c = Math.cos(b.yaw);
        const s = Math.sin(b.yaw);
        const lx = c * dx - s * dz;
        const lz = s * dx + c * dz;
        const nx = Math.min(Math.max(lx, -b.hw), b.hw);
        const nz = Math.min(Math.max(lz, -b.hd), b.hd);
        let ex = lx - nx;
        let ez = lz - nz;
        const d = Math.hypot(ex, ez);
        if (d >= radius) continue;
        let ox: number;
        let oz: number;
        if (d > 1e-6) {
          ex /= d;
          ez /= d;
          ox = nx + ex * radius;
          oz = nz + ez * radius;
        } else {
          // Centre is inside the box: leave by the nearest face.
          const px = b.hw - Math.abs(lx);
          const pz = b.hd - Math.abs(lz);
          ox = px < pz ? Math.sign(lx || 1) * (b.hw + radius) : lx;
          oz = px < pz ? lz : Math.sign(lz || 1) * (b.hd + radius);
        }
        p.x = b.x + c * ox + s * oz;
        p.z = b.z - s * ox + c * oz;
        moved = true;
      }
      for (const limit of this.limits) if (limit(p, radius)) moved = true;
      const cx = Math.min(Math.max(p.x, this.area.x0 + radius), this.area.x1 - radius);
      const cz = Math.min(Math.max(p.z, this.area.z0 + radius), this.area.z1 - radius);
      if (cx !== p.x || cz !== p.z) { p.x = cx; p.z = cz; moved = true; }
      if (!moved) break;
      touched = true;
    }
    return touched;
  }

  isFree(x: number, z: number, radius: number): boolean {
    // A broken position is never free, and searching the grid for it would not end.
    if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
    const p = { x, z };
    this.resolve(p, radius);
    return Math.hypot(p.x - x, p.z - z) < 0.012;
  }

  /** Stops the camera: marked so, or indoors tall enough that a low camera would end up inside it. */
  private hidesCamera(b: Blocker): boolean {
    return b.enabled && (b.blocksCamera || (this.indoor && b.hd > 0 && b.y1 - b.y0 >= FURNITURE_HEIGHT && Math.min(b.hw, b.hd) >= 0.28));
  }

  /**
   * Distance a camera ray can travel before a camera-blocking surface. Round posts thinner
   * than `minPost` are passed through (a car's camera ignores lamp posts flicking by).
   */
  castCamera(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, pad: number, minPost = 0): number {
    let best = max;
    const ex = ox + dx * max;
    const ez = oz + dz * max;
    for (const b of this.near(Math.min(ox, ex) - pad, Math.max(ox, ex) + pad, Math.min(oz, ez) - pad, Math.max(oz, ez) + pad)) {
      if (!this.hidesCamera(b)) continue;
      if (b.hd === 0) {
        if (b.hw < minPost) continue;
        const t = rayPost(b, ox, oy, oz, dx, dy, dz, best, pad);
        if (t < best) best = t;
        continue;
      }
      const c = Math.cos(b.yaw);
      const s = Math.sin(b.yaw);
      const rx = ox - b.x;
      const rz = oz - b.z;
      // Local frame of the box; plain numbers, so a ray every frame costs no garbage.
      const o0 = c * rx - s * rz;
      const o2 = s * rx + c * rz;
      const d0 = c * dx - s * dz;
      const d2 = s * dx + c * dz;
      let t0 = 0;
      let t1 = best;
      for (let i = 0; i < 3 && t0 <= t1; i++) {
        const o = i === 0 ? o0 : i === 1 ? oy : o2;
        const d = i === 0 ? d0 : i === 1 ? dy : d2;
        const lo = (i === 0 ? -b.hw : i === 1 ? b.y0 : -b.hd) - pad;
        const hi = (i === 0 ? b.hw : i === 1 ? b.y1 : b.hd) + pad;
        if (Math.abs(d) < 1e-8) {
          if (o < lo || o > hi) t0 = Infinity;
          continue;
        }
        const a = (lo - o) / d;
        const e = (hi - o) / d;
        t0 = Math.max(t0, Math.min(a, e));
        t1 = Math.min(t1, Math.max(a, e));
      }
      if (t0 <= t1) best = Math.min(best, t0);
    }
    return best;
  }

  /**
   * How far sideways (along the unit vector sx, sz) to move the far end of a camera ray so its
   * line passes clear of the round posts across it by `margin`: the camera slides round a trunk
   * instead of jumping in to the head. `prefer` is the current slide; its side is kept while it
   * still works, so passing a trunk never swings the view from one side to the other. Returns
   * at most `cap` either way; the ray itself still stops at anything left in the way.
   */
  dodgePosts(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, sx: number, sz: number, margin: number, minPost: number, prefer: number, cap: number): number {
    const ex = ox + dx * max;
    const ez = oz + dz * max;
    const flat = Math.hypot(dx, dz);
    if (flat < 1e-6) return 0;
    let shift = 0;
    for (const b of this.near(Math.min(ox, ex) - margin - 1, Math.max(ox, ex) + margin + 1, Math.min(oz, ez) - margin - 1, Math.max(oz, ez) + margin + 1)) {
      if (b.hd !== 0 || b.hw < minPost || !this.hidesCamera(b)) continue;
      const rx = b.x - ox;
      const rz = b.z - oz;
      // Where along the ray the post stands, and how far to the side of it.
      const t = (rx * dx + rz * dz) / (flat * flat);
      if (t <= 0.05 || t >= max + b.hw + margin) continue;
      const y = oy + dy * Math.min(t, max);
      if (y < b.y0 - margin || y > b.y1 + margin) continue;
      const side = rx * sx + rz * sz;
      const clear = b.hw + margin;
      if (Math.abs(side) >= clear) continue;
      // The line pivots on the head: moving its end by s moves it by s * t / max at the post.
      const k = Math.min(t, max) / max;
      const left = (side - clear) / k;
      const right = (side + clear) / k;
      let want = Math.abs(left) < Math.abs(right) ? left : right;
      if (prefer < -0.02 && -left <= cap) want = left;
      else if (prefer > 0.02 && right <= cap) want = right;
      if (Math.abs(want) > Math.abs(shift)) shift = want;
    }
    return Math.min(Math.max(shift, -cap), cap);
  }
}

/** Where a ray enters an upright cylinder (a post grown by `pad`), or `max` if it misses. A ray from inside never hits. */
function rayPost(b: Blocker, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, pad: number): number {
  const r = b.hw + pad;
  const fx = ox - b.x;
  const fz = oz - b.z;
  const c = fx * fx + fz * fz - r * r;
  if (c <= 0) return max;
  const a = dx * dx + dz * dz;
  let t0 = 0;
  let t1 = max;
  if (a < 1e-10) return max;
  const bb = fx * dx + fz * dz;
  const disc = bb * bb - a * c;
  if (disc < 0 || bb >= 0) return max;
  const q = Math.sqrt(disc);
  t0 = Math.max(t0, (-bb - q) / a);
  t1 = Math.min(t1, (-bb + q) / a);
  const lo = b.y0 - pad;
  const hi = b.y1 + pad;
  if (Math.abs(dy) < 1e-8) {
    if (oy < lo || oy > hi) return max;
  } else {
    const ya = (lo - oy) / dy;
    const yb = (hi - oy) / dy;
    t0 = Math.max(t0, Math.min(ya, yb));
    t1 = Math.min(t1, Math.max(ya, yb));
  }
  return t0 <= t1 && t0 < max ? t0 : max;
}

const FINE = 0.12;
/**
 * Room left around a walk, so a path can go round things without searching a whole town. When
 * no way round is found inside it, the search is tried again wider (a coarser grid over more
 * ground), and last over the whole area; a walk that finds a way in the first stays exactly as it was.
 */
const MARGINS = [14, 48, Infinity] as const;

/** Smallest first. */
class Heap {
  private readonly cost: number[] = [];
  private readonly node: number[] = [];
  get size(): number { return this.cost.length; }

  push(cost: number, node: number): void {
    let i = this.cost.length;
    this.cost.push(cost);
    this.node.push(node);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.cost[p] <= cost) break;
      this.cost[i] = this.cost[p];
      this.node[i] = this.node[p];
      i = p;
    }
    this.cost[i] = cost;
    this.node[i] = node;
  }

  pop(): number {
    const top = this.node[0];
    const cost = this.cost.pop()!;
    const node = this.node.pop()!;
    const n = this.cost.length;
    if (n === 0) return top;
    let i = 0;
    for (;;) {
      let c = i * 2 + 1;
      if (c >= n) break;
      if (c + 1 < n && this.cost[c + 1] < this.cost[c]) c++;
      if (this.cost[c] >= cost) break;
      this.cost[i] = this.cost[c];
      this.node[i] = this.node[c];
      i = c;
    }
    this.cost[i] = cost;
    this.node[i] = node;
    return top;
  }
}

/**
 * Grid A* followed by string pulling. Returns way-points ending at the goal; just the goal when
 * either end is walled in or no way is found even over the whole area.
 */
export function findPath(world: CollisionWorld, from: { x: number; z: number }, to: { x: number; z: number }, radius: number): { x: number; z: number }[] {
  const area = world.area;
  for (const margin of MARGINS) {
    const found = searchPath(world, from, to, radius, margin);
    // Either end walled in: a wider search would not free it (and today's answer is kept).
    if (found === 'walled') break;
    if (found) return found;
    const all = Math.min(from.x, to.x) - margin <= area.x0 && Math.max(from.x, to.x) + margin >= area.x1
      && Math.min(from.z, to.z) - margin <= area.z0 && Math.max(from.z, to.z) + margin >= area.z1;
    if (all) break;
  }
  return [{ ...to }];
}

/** One search inside `margin` metres round the two ends; null when no way was found, 'walled' when an end has no free cell near it. */
function searchPath(world: CollisionWorld, from: { x: number; z: number }, to: { x: number; z: number }, radius: number, margin: number): { x: number; z: number }[] | null | 'walled' {
  const area = world.area;
  const x0 = Math.max(area.x0, Math.min(from.x, to.x) - margin);
  const x1 = Math.min(area.x1, Math.max(from.x, to.x) + margin);
  const z0 = Math.max(area.z0, Math.min(from.z, to.z) - margin);
  const z1 = Math.min(area.z1, Math.max(from.z, to.z) + margin);
  // Rooms get a fine grid; long walks through the town a coarser one.
  const CELL = Math.max(FINE, Math.sqrt(((x1 - x0) * (z1 - z0)) / 90000));
  const w = Math.ceil((x1 - x0) / CELL);
  const h = Math.ceil((z1 - z0) / CELL);
  const cx = (i: number): number => x0 + (i + 0.5) * CELL;
  const cz = (j: number): number => z0 + (j + 0.5) * CELL;
  const cache = new Int8Array(w * h);
  const free = (i: number, j: number): boolean => {
    if (i < 0 || j < 0 || i >= w || j >= h) return false;
    const k = j * w + i;
    if (cache[k] === 0) cache[k] = world.isFree(cx(i), cz(j), radius) ? 1 : -1;
    return cache[k] === 1;
  };
  const nearest = (p: { x: number; z: number }): number => {
    const i0 = Math.floor((p.x - x0) / CELL);
    const j0 = Math.floor((p.z - z0) / CELL);
    for (let r = 0; r < 12; r++) {
      let best = -1;
      let bestD = Infinity;
      for (let j = j0 - r; j <= j0 + r; j++) for (let i = i0 - r; i <= i0 + r; i++) {
        if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r || !free(i, j)) continue;
        const d = Math.hypot(cx(i) - p.x, cz(j) - p.z);
        if (d < bestD) { bestD = d; best = j * w + i; }
      }
      if (best >= 0) return best;
    }
    return -1;
  };
  const start = nearest(from);
  const goal = nearest(to);
  if (start < 0 || goal < 0) return 'walled';
  const g = new Float32Array(w * h).fill(Infinity);
  const parent = new Int32Array(w * h).fill(-1);
  const closed = new Uint8Array(w * h);
  const open = new Heap();
  open.push(0, start);
  g[start] = 0;
  const gi = goal % w;
  const gj = Math.floor(goal / w);
  while (open.size > 0) {
    const node = open.pop();
    if (node === goal) break;
    if (closed[node]) continue;
    closed[node] = 1;
    const i = node % w;
    const j = Math.floor(node / w);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      if (!free(i + di, j + dj) || (di && dj && (!free(i + di, j) || !free(i, j + dj)))) continue;
      const k = (j + dj) * w + i + di;
      const cost = g[node] + (di && dj ? Math.SQRT2 : 1);
      if (cost >= g[k]) continue;
      g[k] = cost;
      parent[k] = node;
      open.push(cost + Math.hypot(i + di - gi, j + dj - gj), k);
    }
  }
  if (parent[goal] < 0 && goal !== start) return null;
  const cells: { x: number; z: number }[] = [];
  for (let k = goal; k >= 0; k = parent[k]) cells.unshift({ x: cx(k % w), z: cz(Math.floor(k / w)) });
  cells[0] = { x: from.x, z: from.z };
  // Pull the string to the exact spot, so the last leg is checked like the others.
  if (world.isFree(to.x, to.z, radius * 0.8)) cells.push({ x: to.x, z: to.z });
  const clear = (a: { x: number; z: number }, b: { x: number; z: number }): boolean => {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    // A coarse look first, since most shortcuts fail; then fine enough to catch corners.
    for (const every of [0.12, 0.02]) {
      const n = Math.ceil(d / every);
      for (let i = 1; i < n; i++) if (!world.isFree(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, radius)) return false;
    }
    return true;
  };
  const path: { x: number; z: number }[] = [];
  let at = 0;
  while (at < cells.length - 1) {
    let next = cells.length - 1;
    while (next > at + 1 && !clear(cells[at], cells[next])) next--;
    path.push(cells[next]);
    at = next;
  }
  return path;
}
