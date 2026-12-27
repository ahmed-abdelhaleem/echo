import { lightsNear, walkAt, type Axis } from './town-lights';
import { BLOCKS, CROSSINGS, JUNCTIONS, ROADS, SPOTS, onRoad, type Point } from './town-plan';
import { SEATS, type Seat } from './town-seats';

/**
 * Where townspeople may walk: the middle of every pavement, the promenade, a few paths
 * through the park and the square, and the marked ways across the streets. Pure data
 * from the town plan, so it can be tested without a browser.
 */
export interface Node { id: number; x: number; z: number; edges: Edge[] }
export interface Edge {
  to: number;
  length: number;
  /** Set on the way across a street. `lights` is the junction whose signal must say walk. */
  cross?: { axis: Axis; lights: Point | null; x: number; z: number };
}

export interface Network { nodes: Node[] }

const street = (id: string): { at: number; half: number; along: 'x' | 'z'; from: number; to: number } => {
  const r = ROADS.find((x) => x.id === id)!;
  const [a, b] = r.points;
  const along = a.z === b.z ? 'x' : 'z';
  return { at: along === 'x' ? a.z : a.x, half: r.width / 2 + r.pavement / 2, along, from: Math.min(a[along], b[along]), to: Math.max(a[along], b[along]) };
};

/** Pavement centres, worked out from road widths so they follow the plan. */
export function pavements(): Record<string, number> {
  const q = street('quay'); const h = street('high'); const m = street('mill'); const w = street('west'); const e = street('east');
  return {
    qn: q.at - q.half, qs: q.at + q.half, hn: h.at - h.half, hs: h.at + h.half, mn: m.at - m.half, ms: m.at + m.half,
    ww: w.at - w.half, we: w.at + w.half, ew: e.at - e.half, ee: e.at + e.half,
    /** Promenade walk, clear of the benches by the railing. */
    prom: (BLOCKS.promenade.z0 + BLOCKS.promenade.z1) / 2 - 0.8,
    west: ROADS[0].points[0].x + 2, east: ROADS[0].points[1].x - 2, millWest: m.from,
  };
}

/** Builds the walking network. `free` may veto a point (a lamp post, a wall) for this town as built. */
export function network(free: (x: number, z: number) => boolean = () => true): Network {
  const p = pavements();
  const nodes: Node[] = [];
  const key = (x: number, z: number): string => `${x.toFixed(1)},${z.toFixed(1)}`;
  const index = new Map<string, number>();
  const node = (x: number, z: number): number => {
    const k = key(x, z);
    let i = index.get(k);
    if (i === undefined) { i = nodes.length; nodes.push({ id: i, x, z, edges: [] }); index.set(k, i); }
    return i;
  };
  const link = (a: number, b: number, cross?: Edge['cross']): void => {
    if (a === b) return;
    const had = nodes[a].edges.find((e) => e.to === b);
    if (had) {
      // A crossing laid over a plain stretch of kerb wins.
      if (cross) for (const [i, j] of [[a, b], [b, a]]) nodes[i].edges.find((e) => e.to === j)!.cross = cross;
      return;
    }
    const length = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z);
    nodes[a].edges.push({ to: b, length, cross });
    nodes[b].edges.push({ to: a, length, cross });
  };
  /** A straight run of pavement through the given stops, linked in order. */
  const run = (along: 'x' | 'z', at: number, stops: number[]): void => {
    const s = [...new Set(stops.map((v) => +v.toFixed(2)))].sort((a, b) => a - b);
    for (let i = 1; i < s.length; i++) {
      const a = along === 'x' ? node(s[i - 1], at) : node(at, s[i - 1]);
      const b = along === 'x' ? node(s[i], at) : node(at, s[i]);
      link(a, b);
    }
  };
  const every = (from: number, to: number, step: number): number[] => {
    const out: number[] = [];
    for (let v = from; v <= to + 1e-6; v += step) out.push(v);
    return out;
  };
  // Long pavements are split into short stretches, so people can turn back or stop anywhere.
  run('x', p.qn, [p.west, p.ww, p.we, -30, 0, 30, p.ew, p.ee, p.east, ...every(-110, 90, 20)]);
  run('x', p.qs, [p.west, p.ww, p.we, -30, -20, 0, 30, p.ew, p.ee, p.east, ...every(-110, 90, 20)]);
  run('x', p.prom, [p.west, -100, p.ww, p.we, -30, -20, 0, 30, p.ew, p.ee, 90, p.east, ...every(-110, 90, 20)]);
  run('x', p.hn, [p.we, -28, -12, 0, 12, 26, 40, p.ew]);
  run('x', p.hs, [p.we, -40, -12, 0, 12, 26, 44, p.ew]);
  run('x', p.ms, [p.millWest, -80, p.ww, p.we, -20, 20, p.ew]);
  run('x', p.mn, [p.millWest, -80, p.ww, p.we, -20, 20, p.ew, p.ee]);
  run('z', p.ww, [p.ms, p.hn, p.hs, 26, p.qn]);
  run('z', p.we, [p.ms, p.hn, p.hs, 26, p.qn]);
  run('z', p.ew, [p.ms, p.hn, p.hs, 26, p.qn]);
  run('z', p.ee, [p.mn, p.ms, p.hn, p.hs, 26, p.qn]);
  // The pavement south of the quay opens onto the promenade.
  for (const x of [p.west, -100, p.ww, -30, 0, 30, p.ee, 90]) link(node(x, p.qs), node(x, p.prom));
  // Out along the pier and back.
  link(node(SPOTS.pierFoot.x, p.prom), node(SPOTS.pierFoot.x, 70));
  link(node(SPOTS.pierFoot.x, 70), node(SPOTS.pierFoot.x, 80));
  link(node(SPOTS.pierFoot.x, 80), node(SPOTS.pierHead.x, SPOTS.pierHead.z - 2));
  // Paths through the square and the park, joined to the pavements round them.
  const paths: [number, number][][] = [
    [[12, p.hs], [12, 17], [22, 21], [22, 34], [12, 39], [12, p.qn]],
    [[26, p.hs], [26, 18], [22, 21]], [[30, 18], [34, 21], [34, 34], [30, p.qn]], [[26, 18], [30, 18]],
    [[34, 21], [46, 22], [50, 30], [50, p.qn]], [[34, 34], [44, 38], [p.ew, 38]], [[22, 34], [34, 34]],
    [[-40, p.hs], [-46, 16], [-48, 28], [-46, 38], [-40, p.qn]],
    [[-12, p.hs], [-10, 14], [-12, 26], [-14, 38], [-12, p.qn]],
    [[-46, 16], [-34, 18], [-22, 18], [-10, 14]], [[-48, 28], [-40, 31]], [[-14, 38], [-22, 40], [-34, 40], [-46, 38]],
    [[-12, 26], [-17, 28]],
  ];
  for (const path of paths) for (let i = 1; i < path.length; i++) link(node(...path[i - 1]), node(...path[i]));
  // Marked crossings: each joins the two pavement centres either side.
  for (const c of CROSSINGS) {
    const s = c.along === 'z' ? (Math.abs(c.z - 4) < 1 ? [p.hn, p.hs] : [p.qn, p.qs]) : (c.x < 0 ? [p.ww, p.we] : [p.ew, p.ee]);
    const lights = lightsNear(c.x, c.z, 6) ?? null;
    // Walking along z crosses a street that runs along x.
    const axis: Axis = c.along === 'z' ? 'x' : 'z';
    const [a, b] = c.along === 'z' ? [node(c.x, s[0]), node(c.x, s[1])] : [node(s[0], c.z), node(s[1], c.z)];
    link(a, b, { axis, lights, x: c.x, z: c.z });
  }
  // At the junctions with lights people cross with the signal, on every arm.
  for (const j of JUNCTIONS.filter((x) => x.lights)) {
    const [w, e] = j.x < 0 ? [p.ww, p.we] : [p.ew, p.ee];
    link(node(w, p.qn), node(e, p.qn), { axis: 'z', lights: j, x: j.x, z: p.qn });
    link(node(w, p.qn), node(w, p.qs), { axis: 'x', lights: j, x: w, z: j.z });
    link(node(e, p.qn), node(e, p.qs), { axis: 'x', lights: j, x: e, z: j.z });
  }
  return prune(nodes, free);
}

/** Drops points and stretches the built town has filled, then keeps the largest connected part. */
function prune(all: Node[], free: (x: number, z: number) => boolean): Network {
  const ok = all.map((n) => free(n.x, n.z));
  const clear = (a: Node, b: Node, cross: boolean): boolean => {
    const steps = Math.max(1, Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 0.8));
    for (let i = 1; i < steps; i++) {
      const x = a.x + ((b.x - a.x) * i) / steps;
      const z = a.z + ((b.z - a.z) * i) / steps;
      if (!cross && onRoad(x, z)) return false;
      if (!free(x, z)) return false;
    }
    return true;
  };
  for (const n of all) n.edges = ok[n.id] ? n.edges.filter((e) => ok[e.to] && clear(n, all[e.to], !!e.cross)) : [];
  // Largest component only, so every route has an end.
  const part = new Int32Array(all.length).fill(-1);
  let best = -1;
  let bestSize = 0;
  for (const n of all) {
    if (part[n.id] >= 0 || !ok[n.id]) continue;
    const stack = [n.id];
    part[n.id] = n.id;
    let size = 0;
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      for (const e of all[i].edges) if (part[e.to] < 0) { part[e.to] = n.id; stack.push(e.to); }
    }
    if (size > bestSize) { bestSize = size; best = n.id; }
  }
  const keep = all.filter((n) => part[n.id] === best);
  const renumber = new Map(keep.map((n, i) => [n.id, i]));
  return {
    nodes: keep.map((n) => ({ id: renumber.get(n.id)!, x: n.x, z: n.z, edges: n.edges.filter((e) => renumber.has(e.to)).map((e) => ({ ...e, to: renumber.get(e.to)! })) })),
  };
}

/** Index of the node nearest to (x, z). */
export function nearestNode(net: Network, x: number, z: number): number {
  let best = 0;
  let d = Infinity;
  for (const n of net.nodes) {
    const e = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (e < d) { d = e; best = n.id; }
  }
  return best;
}

/** Shortest way from one node to another as a list of node indices, both ends included. */
export function route(net: Network, from: number, to: number): number[] {
  const n = net.nodes.length;
  const dist = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  dist[from] = 0;
  // Small graph: a plain scan beats a heap.
  for (;;) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
    if (u < 0 || u === to) break;
    done[u] = 1;
    for (const e of net.nodes[u].edges) {
      // Crossing costs a little extra, so nobody zigzags over the road for nothing.
      const w = dist[u] + e.length + (e.cross ? 6 : 0);
      if (w < dist[e.to]) { dist[e.to] = w; prev[e.to] = u; }
    }
  }
  if (from !== to && prev[to] < 0) return [from];
  const out = [to];
  while (out[0] !== from) out.unshift(prev[out[0]]);
  return out;
}

export function edgeBetween(net: Network, a: number, b: number): Edge | undefined {
  return net.nodes[a].edges.find((e) => e.to === b);
}

/** May someone set off over this crossing now? Only with the walk signal where there are lights. */
export function mayCross(e: Edge, now: number): boolean {
  if (!e.cross?.lights) return true;
  return walkAt(e.cross.lights, e.cross.axis, now);
}

/** What a person can stop and do somewhere along the way. */
export type Pastime = 'window' | 'sit' | 'talk' | 'sea' | 'look' | 'phone' | 'stall';
export interface Place { kind: Pastime; x: number; z: number; yaw: number; seat?: Seat }

/** Every spot the crowd may use, kept clear of the story's own stands. */
export function pastimes(): Place[] {
  const p = pavements();
  const out: Place[] = [];
  // Shop windows on the north side of High Street, between the doors.
  for (let x = 6; x <= 52; x += 3.5) out.push({ kind: 'window', x, z: p.hn - 0.9, yaw: Math.PI });
  for (const s of SEATS) if (s.kind === 'bench' || s.kind === 'chair') out.push({ kind: 'sit', x: s.x, z: s.z, yaw: s.yaw, seat: s });
  // At the market stalls, looking over the goods on the counter; two to a stall.
  for (const x of MARKET_STALLS) for (const dx of [-0.65, 0.6]) out.push({ kind: 'stall', x: x + dx, z: STALL_FRONT - 0.62, yaw: 0 });
  // Wide paving where a few people can stand together without blocking the way.
  for (const [x, z] of [[18, 26], [42, 28], [26, 39], [-34, 22], [-22, 34], [-88, 57.6], [-46, 58], [8, 58], [52, 58], [80, 57.6], [-44, -1.4], [-90, 44.5]]) out.push({ kind: 'talk', x, z, yaw: 0 });
  // By the railing, looking out to sea.
  for (let x = -112; x <= 96; x += 9) if (Math.abs(x - SPOTS.pierFoot.x) > 5) out.push({ kind: 'sea', x, z: BLOCKS.promenade.z1 - 0.7, yaw: 0 });
  out.push({ kind: 'sea', x: -24, z: 94.6, yaw: 0 }, { kind: 'sea', x: -16, z: 94.6, yaw: 0.2 });
  // Corners to stop at and look about, or take a call.
  for (const [x, z] of [[p.we + 0.8, p.hs + 1], [p.ew - 0.6, p.qn - 0.8], [-8, p.qs + 0.6], [62, p.qs + 0.6], [-70, p.prom]]) out.push({ kind: 'look', x, z, yaw: 0 }, { kind: 'phone', x: x + 0.6, z, yaw: Math.PI / 2 });
  return out.filter((q) => !blocksStand(q.x, q.z) && Math.hypot(q.x - BUSKER_CASE.x, q.z - BUSKER_CASE.z) > BUSKER_CASE.r + 1);
}

/** The stalls' middles along x and the line of their counters (town-market builds them there). */
export const MARKET_STALLS = [12.4, 16.8, 21.2, 25.6, 30, 34.4, 38.8, 43.2];
export const STALL_FRONT = 36.6;
/** The busker's open guitar case on the ground in front of him, and the room it takes. */
export const BUSKER_CASE = { x: SPOTS.busker.x, z: SPOTS.busker.z - 1.05, r: 0.7 };

/** Story stands people must not stop on. Walking over them is fine. */
export function blocksStand(x: number, z: number, room = 1.6): boolean {
  for (const s of Object.values(SPOTS)) if (Math.hypot(s.x - x, s.z - z) < room) return true;
  return false;
}

/** How many people are about at each hour of the evening. */
export const CROWD: Record<'golden' | 'night' | 'late', number> = { golden: 30, night: 14, late: 4 };

/**
 * Where people may appear or vanish: just out of view and not too close, so the town round
 * the player is lived in; anyone wandering off past `gone` unseen comes back nearer. Never
 * where the camera looks unless very far.
 */
export const SPAWN = { near: 16, far: 48, gone: 58, unseen: 160 };
export function maySwap(distance: number, inView: boolean): boolean {
  if (distance < SPAWN.near) return false;
  return !inView || distance > SPAWN.unseen;
}
