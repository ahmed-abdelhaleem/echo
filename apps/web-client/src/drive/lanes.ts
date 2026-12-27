import type { Axis, Point, Signal } from '../open/types';

/**
 * The roads as traffic sees them: one lane per direction of each stretch between
 * junctions, and a short curve for every way through a junction. Built from a place's
 * own description (`GraphSpec`), pure, so the rules can be tested without a browser.
 */
export interface Path {
  x: number[];
  z: number[];
  /** Heading at each point, radians; forward = (sin, cos). */
  yaw: number[];
  length: number;
  /** Speed the bend allows at each point, m/s. */
  limit: number[];
}

/** Points are this far apart along every path. */
export const STEP = 1;
/** Distance from a junction's middle to its stop lines. */
export const SETBACK = 7.5;
/**
 * Where traffic waits at a junction with lights: the painted stop line, half the road plus
 * 4.9 m from the middle (town-land-roads draws it), behind the zebra people cross on.
 */
export const LIGHTS_LINE = 3.5 + 4.9;
/** Lane middle from the road's centre line: traffic keeps right. */
export const LANE = 1.75;

export interface Node { id: string; x: number; z: number; lights: boolean; turns: Turn[] }

export interface Lane {
  id: string;
  /** The road's centre line in the direction of travel; the car keeps `LANE` to its right. */
  path: Path;
  from: Node;
  to: Node;
  /** Cars here give way at `to`. */
  minor: boolean;
  /** Direction of travel where the lane meets `to`, for the lights. */
  axis: 'x' | 'z';
  top: number;
  /** Distance along the path where the front bumper waits for `to`: the stop line where there are lights. */
  stop: number;
}

export interface Turn {
  id: string;
  from: Lane;
  to: Lane;
  node: Node;
  /** Already at the lane offsets: a car drives it exactly. */
  path: Path;
  /** -1 left, 0 ahead, 1 right. */
  side: -1 | 0 | 1;
}

export interface Graph {
  nodes: Node[];
  lanes: Lane[];
  turns: Turn[];
  /** Road ids a ring car keeps to; empty where no car only goes round. Ring cars start on the first. */
  ring: readonly string[];
  /** The light at a node for traffic along an axis; null where the place has no lights. */
  signal: ((node: { x: number; z: number }, axis: Axis, now: number) => Signal) | null;
}

/** A place's roads as traffic needs them told: where streets meet, and what runs between. */
export interface GraphSpec {
  nodes: { id: string; x: number; z: number; lights: boolean }[];
  edges: {
    id: string;
    /** Ids of the nodes it runs between. */
    a: string;
    b: string;
    /** The centre line from `a` to `b`, both ends included. */
    points: Point[];
    /** Top speed, m/s. */
    top: number;
    /** Cars on it give way at both ends. */
    minor?: boolean;
    /** A lower speed at some points along it, or undefined for the road's own. */
    limit?(x: number, z: number): number | undefined;
  }[];
  /** Road ids a ring car keeps to. */
  ring?: readonly string[];
  /** Light at a node for traffic along an axis; absent means no lights anywhere. */
  signal?(node: { x: number; z: number }, axis: Axis, now: number): Signal;
}

/** Pass through points, rounding each corner with an arc of up to `radius`, then sample evenly. */
export function pathThrough(points: Point[], radius = 8, top = 11): Path {
  const round: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1];
    const b = points[i];
    const c = points[i + 1];
    const ux = (b.x - a.x) / Math.hypot(b.x - a.x, b.z - a.z);
    const uz = (b.z - a.z) / Math.hypot(b.x - a.x, b.z - a.z);
    const vx = (c.x - b.x) / Math.hypot(c.x - b.x, c.z - b.z);
    const vz = (c.z - b.z) / Math.hypot(c.x - b.x, c.z - b.z);
    const turn = Math.acos(Math.max(-1, Math.min(1, ux * vx + uz * vz)));
    if (turn < 0.25) { round.push(b); continue; }
    // Tangent length of an arc of this radius, kept within half of each leg.
    const t = Math.min(radius * Math.tan(turn / 2), Math.hypot(b.x - a.x, b.z - a.z) / 2, Math.hypot(c.x - b.x, c.z - b.z) / 2);
    const p0 = { x: b.x - ux * t, z: b.z - uz * t };
    const p1 = { x: b.x + vx * t, z: b.z + vz * t };
    for (let k = 0; k <= 8; k++) {
      const s = k / 8;
      round.push({ x: (1 - s) ** 2 * p0.x + 2 * (1 - s) * s * b.x + s * s * p1.x, z: (1 - s) ** 2 * p0.z + 2 * (1 - s) * s * b.z + s * s * p1.z });
    }
  }
  round.push(points[points.length - 1]);
  return resample(round, top);
}

/** Even spacing, headings and the speed each bend allows. */
export function resample(points: Point[], top: number): Path {
  const x = [points[0].x];
  const z = [points[0].z];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    let at = STEP - carry;
    while (at <= d + 1e-9) {
      x.push(a.x + ((b.x - a.x) * at) / d);
      z.push(a.z + ((b.z - a.z) * at) / d);
      at += STEP;
    }
    carry = d - (at - STEP);
  }
  const end = points[points.length - 1];
  if (Math.hypot(end.x - x[x.length - 1], end.z - z[z.length - 1]) > 0.05) { x.push(end.x); z.push(end.z); }
  const n = x.length;
  const yaw = x.map((_, i) => {
    const a = Math.max(i - 1, 0);
    const b = Math.min(i + 1, n - 1);
    return Math.atan2(x[b] - x[a], z[b] - z[a]);
  });
  const limit = yaw.map((_, i) => {
    // Turn over a few metres either side gives the radius of the bend.
    const a = Math.max(i - 3, 0);
    const b = Math.min(i + 3, n - 1);
    const turn = Math.abs(Math.atan2(Math.sin(yaw[b] - yaw[a]), Math.cos(yaw[b] - yaw[a])));
    const r = turn < 1e-4 ? Infinity : ((b - a) * STEP) / turn;
    return Math.min(top, Math.sqrt(3.2 * r));
  });
  return { x, z, yaw, length: (n - 1) * STEP, limit };
}

/** Point and heading at distance s along a path, `side` metres to the right. */
export function at(p: Path, s: number, side: number, out: { x: number; z: number; yaw: number }): { x: number; z: number; yaw: number } {
  const f = Math.min(Math.max(s / STEP, 0), p.x.length - 1);
  const i = Math.min(Math.floor(f), p.x.length - 2);
  const k = f - i;
  const yaw = lerpAngle(p.yaw[i], p.yaw[i + 1], k);
  out.x = p.x[i] + (p.x[i + 1] - p.x[i]) * k - Math.cos(yaw) * side;
  out.z = p.z[i] + (p.z[i + 1] - p.z[i]) * k + Math.sin(yaw) * side;
  out.yaw = yaw;
  return out;
}

export const limitAt = (p: Path, s: number): number => p.limit[Math.min(Math.max(Math.round(s / STEP), 0), p.limit.length - 1)];

function lerpAngle(a: number, b: number, k: number): number {
  return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
}

/** Nearest distance along a path and the signed offset to its right. */
export function project(p: Path, x: number, z: number, from = 0, to = p.x.length - 1): { s: number; side: number; d: number } {
  let best = Infinity;
  let bi = from;
  for (let i = Math.max(from, 0); i <= Math.min(to, p.x.length - 1); i++) {
    const d = (p.x[i] - x) ** 2 + (p.z[i] - z) ** 2;
    if (d < best) { best = d; bi = i; }
  }
  const yaw = p.yaw[bi];
  const dx = x - p.x[bi];
  const dz = z - p.z[bi];
  const along = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  const side = -dx * Math.cos(yaw) + dz * Math.sin(yaw);
  return { s: Math.min(Math.max(bi * STEP + along, 0), p.length), side, d: Math.sqrt(best) };
}

/** Clip a path between two distances. */
function trim(p: Path, s0: number, s1: number): Point[] {
  const out: Point[] = [];
  const tmp = { x: 0, z: 0, yaw: 0 };
  for (let s = s0; s < s1; s += STEP) { at(p, s, 0, tmp); out.push({ x: tmp.x, z: tmp.z }); }
  at(p, s1, 0, tmp);
  out.push({ x: tmp.x, z: tmp.z });
  return out;
}

/** Speed through a junction's curves, and the usual limit where people are about. */
export const TOWN_SPEED = 10;
/** A road out of town. */
export const OPEN_SPEED = 13.5;

/** Lanes and turns from a place's description of its roads. */
export function graphFrom(spec: GraphSpec): Graph {
  const nodes: Node[] = spec.nodes.map((n) => ({ id: n.id, x: n.x, z: n.z, lights: n.lights, turns: [] }));
  const nodeOf = (id: string): Node => {
    const n = nodes.find((q) => q.id === id);
    if (!n) throw new Error(`Road graph: no node "${id}"`);
    return n;
  };
  const edges = spec.edges.map((e) => ({ ...e, a: nodeOf(e.a), b: nodeOf(e.b) }));
  const lanes: Lane[] = [];
  for (const e of edges) {
    const points = e.points.filter((p, i, all) => i === 0 || Math.hypot(p.x - all[i - 1].x, p.z - all[i - 1].z) > 0.5);
    for (const dir of [1, -1]) {
      const pts = dir === 1 ? points : [...points].reverse();
      const whole = pathThrough(pts, 9, e.top);
      const path = pathThrough(trim(whole, SETBACK, whole.length - SETBACK), 9, e.top);
      // Slower again wherever the place says so, such as a coast road where it runs through the town.
      if (e.limit) for (let i = 0; i < path.limit.length; i++) {
        const l = e.limit(path.x[i], path.z[i]);
        if (l !== undefined) path.limit[i] = Math.min(path.limit[i], l);
      }
      const n = path.x.length - 1;
      const ex = path.x[n] - path.x[Math.max(n - 4, 0)];
      const ez = path.z[n] - path.z[Math.max(n - 4, 0)];
      lanes.push({
        id: `${e.id}${dir === 1 ? '+' : '-'}`, path, from: dir === 1 ? e.a : e.b, to: dir === 1 ? e.b : e.a,
        minor: !!e.minor, axis: Math.abs(ex) > Math.abs(ez) ? 'x' : 'z', top: e.top, stop: path.length,
      });
      const lane = lanes[lanes.length - 1];
      if (lane.to.lights) {
        // Lanes end a little unevenly where bends are rounded; the stop line does not.
        const end = lane.axis === 'x' ? Math.abs(path.x[n] - lane.to.x) : Math.abs(path.z[n] - lane.to.z);
        lane.stop = path.length - 0.3 - (LIGHTS_LINE - end);
      } else lane.stop = path.length - 0.3;
    }
  }
  const turns: Turn[] = [];
  const p0 = { x: 0, z: 0, yaw: 0 };
  const p1 = { x: 0, z: 0, yaw: 0 };
  for (const a of lanes) for (const b of lanes) {
    if (a.to !== b.from || (a.from === b.to && a.id.slice(0, -1) === b.id.slice(0, -1))) continue;
    at(a.path, a.path.length, LANE, p0);
    at(b.path, 0, LANE, p1);
    const ux = Math.sin(p0.yaw);
    const uz = Math.cos(p0.yaw);
    const vx = Math.sin(p1.yaw);
    const vz = Math.cos(p1.yaw);
    const cross = ux * vz - uz * vx;
    let cx = (p0.x + p1.x) / 2;
    let cz = (p0.z + p1.z) / 2;
    if (Math.abs(cross) > 0.2) {
      // Where the two lanes' lines meet is the corner the curve bends round.
      const t = ((p1.x - p0.x) * vz - (p1.z - p0.z) * vx) / cross;
      cx = p0.x + ux * t;
      cz = p0.z + uz * t;
    }
    const pts: Point[] = [];
    for (let k = 0; k <= 24; k++) {
      const s = k / 24;
      pts.push({ x: (1 - s) ** 2 * p0.x + 2 * (1 - s) * s * cx + s * s * p1.x, z: (1 - s) ** 2 * p0.z + 2 * (1 - s) * s * cz + s * s * p1.z });
    }
    // Turning right brings the heading round toward the right-hand side.
    const right = ux * -vz + uz * vx;
    const side: -1 | 0 | 1 = Math.abs(cross) < 0.3 ? 0 : right < 0 ? 1 : -1;
    const turn: Turn = { id: `${a.id}>${b.id}`, from: a, to: b, node: a.to, path: resample(pts, TOWN_SPEED), side };
    turns.push(turn);
    a.to.turns.push(turn);
  }
  return { nodes, lanes, turns, ring: spec.ring ?? [], signal: spec.signal ?? null };
}
