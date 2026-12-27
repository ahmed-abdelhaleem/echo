import { at, LANE, limitAt, project, type Graph, type Lane, type Node, type Turn } from './lanes';

/**
 * Cars going round the town by the rules, as numbers only: right-hand lanes, distance
 * kept, red lights and give-way junctions obeyed, people and the player always let by,
 * parked cars passed when the other side is clear. traffic.ts draws them.
 */

/** Something on or by the road: a person (small and round) or a car (a rectangle). */
export interface Obstacle {
  x: number;
  z: number;
  yaw: number;
  /** Half length and half width. */
  hl: number;
  hw: number;
  speed: number;
  kind: 'person' | 'parked' | 'player' | 'car' | 'bike';
}

export interface SimCar {
  id: number;
  length: number;
  width: number;
  piece: Lane | Turn;
  s: number;
  speed: number;
  /** Metres right of the lane's road centre line; turns are driven exactly. */
  offset: number;
  x: number;
  z: number;
  yaw: number;
  /** The way chosen through the next junction. */
  next: Turn | null;
  /** Allowed through the next junction. */
  granted: boolean;
  /** Parked things being driven round on this lane. */
  passes: Pass[];
  braking: boolean;
  /** -1 left, 0 none, 1 right. */
  indicator: -1 | 0 | 1;
  /** Seconds standing still, for tests and for patience. */
  waited: number;
  /** Rolled distance, for the wheels. */
  travelled: number;
  /** Seconds left of a startled tap on the brakes after a horn. */
  startled: number;
  /** 0 in lane .. 1 fully out, overtaking a slow bicycle; `passBy` is the offset then. */
  swing: number;
  passBy: number;
  overtaking: boolean;
  /** Keeps to the graph's ring roads, round and round, instead of choosing at random. */
  ring: boolean;
  /** This vehicle's own top speed, m/s, where it is below the road's. */
  top?: number;
  /** Seconds held up by somebody on foot in the way; 0 when nobody is. */
  held?: number;
  /** How many times it has sounded its horn at somebody in the way: whoever draws it plays one each time this goes up. */
  hoots?: number;
}

/** What a car is: its size, and whether it only ever drives the coast ring. */
export interface CarSize { length: number; width: number; ring?: boolean; top?: number }
const roadOf = (lane: Lane): string => lane.id.slice(0, -1);

/** A stretch of lane driven round something parked: where, how far over, and whether it is safe to go. */
interface Pass { s0: number; s1: number; offset: number; x: number; z: number; half: number; committed: boolean; crosses: boolean; rampIn: number; rampOut: number }
type Kerbside = { s: number; side: number; hl: number; hw: number; x: number; z: number };
/** Seconds a car waits behind something parked before it goes round whenever the far side is clear right there. */
export const PATIENCE = 3.5;

const isLane = (p: Lane | Turn): p is Lane => (p as Lane).minor !== undefined;
/** Comfortable braking; firmer for people. */
const BRAKE = 4;
const FIRM = 7.5;
const ACCEL = 1.8;
/**
 * A vehicle never pushes or carries anybody: no step may bring its body nearer than this to
 * the middle of somebody on foot (a body is 0.24 m round, and blockers push at that). It
 * stops dead instead, whatever the lane says, and waits.
 */
export const BODY_ROOM = 0.3 + 0.16;
/** Held up by somebody on foot this long, a driver sounds the horn; and again after `again`. */
export const HOOT = { after: 2.5, again: 7 };

export class TrafficSim {
  readonly graph: Graph;
  cars: SimCar[] = [];
  private seed: number;
  private readonly tmp = { x: 0, z: 0, yaw: 0 };
  /** Parked cars on each lane, found once: where along it, how far right, how big. */
  private readonly parkedOn = new Map<Lane, Kerbside[]>();
  /** Things left at the kerb that may come and go, such as Noor's car. */
  private readonly loose: Obstacle[] = [];
  private looseKey = 0;
  private readonly all: Obstacle[] = [];
  private readonly own: Obstacle[] = [];
  private readonly view: Obstacle[] = [];

  /** The roads a ring car keeps to, from the graph. */
  private readonly ring: ReadonlySet<string>;

  constructor(readonly parked: readonly Obstacle[], seed: number, graph: Graph) {
    this.graph = graph;
    this.ring = new Set(graph.ring);
    this.seed = seed;
    for (const lane of graph.lanes) this.parkedOn.set(lane, TrafficSim.kerbside(lane, parked));
  }

  /** What of `list` stands at this lane's kerb and reaches into it. */
  private static kerbside(lane: Lane, list: readonly Obstacle[]): Kerbside[] {
    const out: Kerbside[] = [];
    for (const p of list) {
      const pr = project(lane.path, p.x, p.z);
      if (pr.d > 6 || pr.s < 0.5 || pr.s > lane.path.length - 0.5) continue;
      const across = Math.abs(Math.sin(p.yaw - lane.path.yaw[Math.round(pr.s)])) * p.hl + Math.abs(Math.cos(p.yaw - lane.path.yaw[Math.round(pr.s)])) * p.hw;
      // Only what reaches into this lane counts.
      if (pr.side - across < LANE + 0.88 + 0.3 && pr.side + across > 0) out.push({ s: pr.s, side: pr.side, hl: p.hl, hw: across, x: p.x, z: p.z });
    }
    return out;
  }

  /** A horn at (x, z): cars waiting near it stop waiting politely, and tap their brakes in surprise. */
  honk(x: number, z: number): void {
    for (const car of this.cars) {
      if (Math.hypot(car.x - x, car.z - z) > 30) continue;
      car.startled = 0.7;
      if (car.speed < 0.5) car.waited = Math.max(car.waited, PATIENCE);
    }
  }

  private random(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }

  /**
   * Put cars on the roads, spread out and clear of parked ones. Ring cars start spread along
   * the first ring road, evenly spaced one way round (every third the other way).
   */
  spawn(sizes: CarSize[]): void {
    this.cars = [];
    const lanes = this.graph.lanes;
    const town = sizes.filter((z) => !z.ring).length;
    const rings = sizes.length - town;
    const total = lanes.reduce((t, l) => t + l.path.length, 0);
    const gap = total / Math.max(town, 1);
    let along = gap * 0.37;
    let round = 0;
    sizes.forEach((size, id) => {
      let lane = lanes[0];
      let s: number;
      if (size.ring) {
        // Evenly spaced one way round, so they pass a point at an even pace; every third
        // drives the ring the other way.
        const k = round++;
        const back = k % 3 === 2;
        const same = back ? Math.floor(rings / 3) : rings - Math.floor(rings / 3);
        const nth = back ? Math.floor(k / 3) : k - Math.floor((k + 1) / 3);
        lane = lanes.find((l) => l.id === `${this.graph.ring[0]}${back ? '-' : '+'}`) ?? lanes[0];
        s = (lane.path.length * (nth + (back ? 0.25 : 0.6))) / Math.max(same, 1);
      } else {
        s = along;
        for (const l of lanes) { if (s < l.path.length) { lane = l; break; } s -= l.path.length; }
        along += gap;
      }
      s = Math.min(Math.max(s, 12), lane.path.length - 12);
      // Not where a parked car or another car stands.
      for (const p of this.parkedOn.get(lane) ?? []) if (Math.abs(p.s - s) < 12) s = Math.min(p.s + 14, lane.path.length - 12);
      for (const o of this.cars) if (o.piece === lane && Math.abs(o.s - s) < 14) s = Math.min(o.s + 16, lane.path.length - 12);
      const car: SimCar = {
        id, length: size.length, width: size.width, piece: lane, s, speed: Math.min(6, lane.top, size.top ?? Infinity), offset: LANE, x: 0, z: 0, yaw: 0,
        next: null, granted: false, passes: [], braking: false, indicator: 0, waited: 0, travelled: 0, startled: 0,
        swing: 0, passBy: LANE, overtaking: false, ring: !!size.ring, top: size.top,
      };
      this.cars.push(car);
      this.enterLane(car, lane, s);
    });
  }

  private enterLane(car: SimCar, lane: Lane, s = 0): void {
    car.piece = lane;
    car.s = s;
    car.granted = false;
    car.passes = this.passesFor(car, lane, s);
    const all = lane.to.turns.filter((t) => t.from === lane);
    // A ring car stays on the ring; the rest go mostly straight on, sometimes a turn.
    const kept = car.ring ? all.filter((t) => this.ring.has(roadOf(t.to))) : all;
    const ways = kept.length ? kept : all;
    const weights = ways.map((t) => (t.side === 0 ? 2 : 1));
    let pick = this.random() * weights.reduce((a, b) => a + b, 0);
    car.next = ways.find((_, i) => (pick -= weights[i]) < 0) ?? ways[0] ?? null;
    this.place(car);
  }

  /** The stretches of a lane to drive round, from s on. */
  private passesFor(car: SimCar, lane: Lane, s: number): Pass[] {
    // Parked cars close together are passed in one go, so nobody waits half way.
    const passes: Pass[] = [];
    const kerb = (this.parkedOn.get(lane) ?? []).concat(this.loose.length ? TrafficSim.kerbside(lane, this.loose) : []);
    for (const p of kerb.filter((q) => q.s > s - 2).sort((m, n) => m.s - n.s)) {
      const offset = Math.min(p.side - p.hw - car.width / 2 - 0.4, LANE);
      const last = passes[passes.length - 1];
      if (last && p.s - p.hl - 7 < last.s1 + 14) { last.s1 = p.s + p.hl + 5; last.offset = Math.min(last.offset, offset); continue; }
      passes.push({ s0: p.s - p.hl - 7, s1: p.s + p.hl + 5, offset, x: 0, z: 0, half: 0, committed: false, crosses: false, rampIn: 8, rampOut: 8 });
    }
    for (const p of passes) {
      // The car is back in its lane by the junction at either end.
      const end = lane.path.length;
      p.s0 = Math.max(p.s0, 3);
      p.s1 = Math.min(p.s1, end - 3);
      p.rampIn = Math.min(10, p.s0 - 0.5);
      p.rampOut = Math.min(10, end - p.s1 - 0.5);
      at(lane.path, (p.s0 + p.s1) / 2, 0, this.tmp);
      p.x = this.tmp.x;
      p.z = this.tmp.z;
      p.half = (p.s1 - p.s0) / 2 + 8;
      p.committed = p.offset >= 1.15;
      p.crosses = p.offset < 1.15;
    }
    return passes;
  }

  /** Something came to the kerb or left it: plan the ways round again, keeping any already begun. */
  private replan(): void {
    for (const car of this.cars) {
      if (!isLane(car.piece)) continue;
      const begun = car.passes.filter((p) => p.committed && car.s > p.s0 - p.rampIn);
      const fresh = this.passesFor(car, car.piece, car.s).filter((p) => !begun.some((q) => p.s0 < q.s1 && p.s1 > q.s0));
      car.passes = begun.concat(fresh).sort((m, n) => m.s0 - n.s0);
    }
  }

  /** Offset from the road's centre line wanted at s on the current lane. */
  private offsetAt(car: SimCar, s: number): number {
    let o = car.swing > 0 ? LANE + (car.passBy - LANE) * car.swing * car.swing * (3 - 2 * car.swing) : LANE;
    for (const p of car.passes) {
      if (!p.committed) continue;
      const k = s < p.s0 ? 1 - (p.s0 - s) / p.rampIn : s > p.s1 ? 1 - (s - p.s1) / p.rampOut : 1;
      if (k <= 0) continue;
      const e = k * k * (3 - 2 * k);
      o = Math.min(o, LANE + (p.offset - LANE) * e);
    }
    return o;
  }

  private place(car: SimCar): void {
    if (isLane(car.piece)) {
      car.offset = this.offsetAt(car, car.s);
      at(car.piece.path, car.s, car.offset, this.tmp);
      // Lean into a sideways move so the car points where it goes.
      const ahead = this.offsetAt(car, car.s + 2);
      this.tmp.yaw -= Math.atan2(ahead - car.offset, 2);
    } else at(car.piece.path, car.s, 0, this.tmp);
    car.x = this.tmp.x;
    car.z = this.tmp.z;
    car.yaw = this.tmp.yaw;
  }

  /** Clearance from a point to an obstacle's outline. */
  private static clearance(o: Obstacle, x: number, z: number): number {
    const dx = x - o.x;
    const dz = z - o.z;
    const c = Math.cos(o.yaw);
    const s = Math.sin(o.yaw);
    const lx = Math.abs(c * dx - s * dz) - o.hw;
    const lz = Math.abs(s * dx + c * dz) - o.hl;
    return Math.hypot(Math.max(lx, 0), Math.max(lz, 0)) + Math.min(Math.max(lx, lz), 0);
  }

  /**
   * Whether moving `move` metres on would bring the car's body up against somebody on foot:
   * nearer than `BODY_ROOM` to their middle, and nearer than it is now. Somebody beside a car
   * that drives straight past is not in its way; somebody a turning body swings toward is.
   */
  private wouldPush(car: SimCar, move: number, all: Obstacle[]): boolean {
    if (move <= 0) return false;
    const me = this.body;
    let near = false;
    for (const o of all) if (o.kind === 'person' && Math.abs(o.x - car.x) < car.length + 2 && Math.abs(o.z - car.z) < car.length + 2) { near = true; break; }
    if (!near) return false;
    this.ahead(car, move, this.tmp);
    const nx = this.tmp.x;
    const nz = this.tmp.z;
    const nyaw = this.tmp.yaw;
    me.hl = car.length / 2;
    me.hw = car.width / 2;
    for (const o of all) {
      if (o.kind !== 'person' || Math.abs(o.x - car.x) > car.length + 2 || Math.abs(o.z - car.z) > car.length + 2) continue;
      me.x = nx; me.z = nz; me.yaw = nyaw;
      const after = TrafficSim.clearance(me, o.x, o.z);
      if (after >= BODY_ROOM) continue;
      me.x = car.x; me.z = car.z; me.yaw = car.yaw;
      if (after < TrafficSim.clearance(me, o.x, o.z) - 1e-5) return true;
    }
    return false;
  }
  private readonly body: Obstacle = { x: 0, z: 0, yaw: 0, hl: 0, hw: 0, speed: 0, kind: 'car' };

  /** Where the car will be d metres ahead along its plan. */
  private ahead(car: SimCar, d: number, out: { x: number; z: number; yaw: number }): void {
    let piece: Lane | Turn | null = car.piece;
    let s = car.s + d;
    for (let k = 0; k < 3 && piece && s > piece.path.length; k++) {
      s -= piece.path.length;
      piece = isLane(piece) ? (piece === car.piece ? car.next : null) : piece.to;
    }
    if (!piece) { at(car.piece.path, car.piece.path.length, isLane(car.piece) ? LANE : 0, out); return; }
    if (isLane(piece)) at(piece.path, s, piece === car.piece ? this.offsetAt(car, s) : LANE, out);
    else at(piece.path, s, 0, out);
  }

  /** The highest speed that still stops short of anything in the car's way. */
  private clearWay(car: SimCar, all: Obstacle[]): { speed: number; person: boolean } {
    const look = 6 + (car.speed * car.speed) / (2 * BRAKE) + car.length;
    let best = Infinity;
    let person = false;
    for (let d = car.length * 0.35; d < look; d += 1) {
      this.ahead(car, d, this.tmp);
      for (const o of all) {
        if (Math.abs(o.x - this.tmp.x) > 6 || Math.abs(o.z - this.tmp.z) > 6) continue;
        const clear = TrafficSim.clearance(o, this.tmp.x, this.tmp.z) - car.width / 2 - (o.kind === 'person' ? 0.7 : o.kind === 'car' ? 0.15 : 0.3);
        if (clear > 0) continue;
        const gap = d - car.length / 2 - (o.kind === 'person' ? 2.6 : o.kind === 'car' ? 1.6 : 2);
        const v = gap <= 0 ? 0 : Math.sqrt(2 * (o.kind === 'person' ? FIRM : BRAKE) * gap) + Math.max(o.speed, 0) * 0.6;
        if (v < best) { best = v; person = o.kind === 'person'; }
      }
      if (best === 0) break;
    }
    return { speed: best, person };
  }

  /** Whether the car may go through the junction at the end of its lane now. */
  private mayEnter(car: SimCar, lane: Lane, now: number, all: Obstacle[], toLine: number): boolean {
    const node = lane.to;
    const way = car.next!;
    const signal = this.graph.signal;
    if (node.lights && signal) {
      const light = signal(node, lane.axis, now);
      if (light === 'red') return false;
      if (light === 'yellow' && toLine > (car.speed * car.speed) / (2 * BRAKE)) return false;
    }
    for (const other of this.cars) {
      if (other === car) continue;
      const p = other.piece;
      // The car in front goes first.
      if (p === lane && other.s > car.s) return false;
      // One way through the junction at a time.
      if (!isLane(p) && p.node === node && p !== way) return false;
      if (isLane(p) && other.granted && p.to === node && other.next !== way) return false;
      // Room on the far side.
      if (p === way.to && other.s < car.length + other.length / 2 + 3) return false;
      // Give way to the main road.
      if (lane.minor && isLane(p) && !p.minor && p.to === node && p.path.length - other.s < 30 && other.speed > 0.5) return false;
    }
    // Never pull out in front of the player.
    for (const o of all) if ((o.kind === 'player' || o.kind === 'bike') && Math.hypot(o.x - node.x, o.z - node.z) < 10 + o.speed * 1.5 && o.speed > 0.5) return false;
    return true;
  }

  /** Commit to driving round parked cars when no one is coming the other way through the same stretch. */
  private commit(car: SimCar, all: Obstacle[]): void {
    for (const p of car.passes) {
      if (p.committed || p.s0 - car.s > 18 || car.s > p.s1) continue;
      const fx = Math.sin(car.yaw);
      const fz = Math.cos(car.yaw);
      let free = true;
      // Seconds this car needs to get through and back into its lane.
      const clear = (p.s1 + p.rampOut + car.length - car.s) / Math.max(car.speed, 4);
      for (const other of this.cars) {
        if (other === car) continue;
        const ox = Math.sin(other.yaw);
        const oz = Math.cos(other.yaw);
        if (ox * fx + oz * fz > 0) continue;
        const d = Math.hypot(other.x - p.x, other.z - p.z);
        // Two cars each waiting to pass: the one that has waited longer goes first.
        const yielding = other.speed < 0.5 && isLane(other.piece) && other.passes.some((q) => !q.committed && q.crosses && other.s < q.s0 && q.s0 - other.s < 16);
        if (yielding && (other.waited < car.waited || (other.waited === car.waited && other.id > car.id))) continue;
        const shifted = isLane(other.piece) && other.offset < LANE - 0.15;
        // Already through the stretch, back in its lane and going away.
        const beyond = (other.x - p.x) * ox + (other.z - p.z) * oz > (p.s1 - p.s0) / 2 + other.length / 2 + 2;
        if (beyond && !shifted) continue;
        const passing = other.passes.some((q) => q.committed && other.s < q.s1 + q.rampOut + other.length && Math.hypot(q.x - p.x, q.z - p.z) < p.half + q.half);
        // Someone standing still outside the stretch sees this car coming and waits; after a
        // few seconds behind it, only a car actually there or right upon it holds this one back.
        const patient = car.waited > PATIENCE;
        const coming = d < p.half || (!patient && shifted && d < p.half + 15) || (other.speed > 0.5 && d < p.half + (patient ? 4 : 12) + other.speed * (patient ? 1.5 : clear));
        if (passing || (p.crosses && coming)) free = false;
      }
      const reach = car.waited > PATIENCE ? 6 : 20;
      for (const o of all) if ((o.kind === 'player' || o.kind === 'bike') && Math.hypot(o.x - p.x, o.z - p.z) < p.half + reach && (o.speed > 0.5 || (p.crosses && car.waited <= PATIENCE))) free = false;
      if (free) p.committed = true;
    }
  }

  /**
   * A bicycle ahead in the lane, slower than the car would go: swing out round it, with a
   * good metre to spare, when nothing comes the other way and the pass ends before the
   * junction. Back in lane once well past it. Otherwise the car follows at a distance.
   */
  private overtake(car: SimCar, all: Obstacle[], want: number): void {
    const lane = car.piece as Lane;
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    let bike: Obstacle | null = null;
    let along = 0;
    for (const o of all) {
      if (o.kind !== 'bike') continue;
      const a = (o.x - car.x) * fx + (o.z - car.z) * fz;
      if (a < -car.length - 8 || a > 26) continue;
      // Going the same way.
      if (Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz < 0.6) continue;
      bike = o;
      along = a;
    }
    const dt = this.dtNow;
    const back = (): void => {
      car.overtaking = false;
      car.swing = Math.max(0, car.swing - dt / 1.6);
    };
    // Never still out when the junction comes.
    if (!bike || lane.path.length - car.s < 10 + car.length) { back(); return; }
    const from = Math.max(0, Math.round(car.s) - 4);
    const pr = project(lane.path, bike.x, bike.z, from, from + 40);
    // On the pavement or far over: nothing to pass.
    if (pr.side > LANE + 1.6 || pr.side < -0.6) { back(); return; }
    const passBy = Math.min(LANE, pr.side - bike.hw - car.width / 2 - 0.45);
    if (!car.overtaking) {
      const slow = bike.speed < Math.min(want, lane.top) - 1.5;
      const room = lane.path.length - pr.s - car.length - 14;
      if (!slow || along < 0 || room < 0 || car.passes.some((p) => p.committed && car.s < p.s1 + p.rampOut)) { back(); return; }
      if (!this.clearOpposite(car, all, along + bike.hl + car.length + 10, Math.max(want - bike.speed, 2))) { back(); return; }
      car.overtaking = true;
    } else if (along > car.length && !this.clearOpposite(car, all, along + bike.hl + car.length + 10, Math.max(want - bike.speed, 2))) {
      // Something came the other way before the car got alongside: tuck back in behind.
      back();
      return;
    }
    car.passBy = Math.min(car.passBy + dt * 2, passBy);
    if (car.swing === 0) car.passBy = passBy;
    // Well past it: back into the lane.
    if (along < -(car.length / 2 + bike.hl + 4)) { back(); return; }
    car.swing = Math.min(1, car.swing + dt / 1.3);
  }

  /** Nothing coming the other way for as long as passing `ahead` metres takes at `gain` m/s. */
  private clearOpposite(car: SimCar, all: Obstacle[], ahead: number, gain: number): boolean {
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    const t = ahead / gain;
    const check = (x: number, z: number, yaw: number, speed: number): boolean => {
      if (Math.sin(yaw) * fx + Math.cos(yaw) * fz > -0.3) return true;
      const a = (x - car.x) * fx + (z - car.z) * fz;
      const side = Math.abs((x - car.x) * fz - (z - car.z) * fx);
      if (side > 9 || a < -6) return true;
      return a > ahead + t * (Math.abs(speed) + car.speed) + 15;
    };
    for (const o of this.cars) if (o !== car && !check(o.x, o.z, o.yaw, o.speed)) return false;
    for (const o of all) if ((o.kind === 'player' || o.kind === 'car') && !check(o.x, o.z, o.yaw, o.speed)) return false;
    return true;
  }

  private dtNow = 0;

  step(dt: number, now: number, others: Obstacle[]): void {
    this.dtNow = dt;
    if (dt <= 0) return;
    // Reused lists, so a frame makes nothing new.
    const all = this.all;
    all.length = 0;
    const loose = this.loose;
    loose.length = 0;
    let key = 0;
    for (const o of others) {
      all.push(o);
      if (o.kind === 'parked') { loose.push(o); key += 1 + Math.round(o.x) * 1009 + Math.round(o.z) * 7; }
    }
    for (const o of this.parked) all.push(o);
    if (key !== this.looseKey) { this.looseKey = key; this.replan(); }
    const own = this.own;
    while (own.length < this.cars.length) own.push({ x: 0, z: 0, yaw: 0, hl: 0, hw: 0, speed: 0, kind: 'car' });
    for (let k = 0; k < this.cars.length; k++) { const c = this.cars[k]; const o = own[k]; o.x = c.x; o.z = c.z; o.yaw = c.yaw; o.hl = c.length / 2; o.hw = c.width / 2; o.speed = c.speed; }
    const view = this.view;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      view.length = 0;
      for (const o of all) view.push(o);
      for (let k = 0; k < this.cars.length; k++) if (k !== i) view.push(own[k]);
      let want = limitAt(car.piece.path, car.s);
      // A slow kind of vehicle (a cart, a tuk-tuk) never reaches the road's own speed.
      if (car.top !== undefined) want = Math.min(want, car.top);
      // Slow in good time for bends ahead.
      for (let d = 4; d < 40; d += 4) {
        const piece = car.s + d <= car.piece.path.length ? car.piece : isLane(car.piece) ? car.next : car.piece.to;
        if (!piece) break;
        const s = car.s + d <= car.piece.path.length ? car.s + d : car.s + d - car.piece.path.length;
        want = Math.min(want, Math.sqrt(limitAt(piece.path, s) ** 2 + 2 * BRAKE * d));
      }
      let firm = false;
      if (isLane(car.piece)) {
        this.overtake(car, view, want);
        this.commit(car, view);
        // Wait short of a parked car not yet safe to pass.
        for (const p of car.passes) if (!p.committed && car.s < p.s0) want = Math.min(want, Math.sqrt(2 * BRAKE * Math.max(p.s0 - 4 - car.s - car.length / 2, 0)));
        // With lights the bumper stays behind the painted stop line, clear of the zebra.
        const toLine = car.piece.stop - car.s - car.length / 2;
        if (!car.granted && car.next && toLine < 4 + (car.speed * car.speed) / (2 * BRAKE) + 2) car.granted = this.mayEnter(car, car.piece, now, view, toLine);
        if (!car.granted) want = Math.min(want, Math.sqrt(2 * BRAKE * Math.max(toLine, 0)));
        car.indicator = car.next && toLine < 35 ? (car.next.side as -1 | 0 | 1) : 0;
      }
      const way = this.clearWay(car, view);
      if (way.speed < want) { want = way.speed; firm = way.person; }
      const before = car.speed;
      car.speed = want > car.speed ? Math.min(want, car.speed + ACCEL * dt) : Math.max(want, car.speed - (firm ? FIRM * 1.3 : BRAKE * 2) * dt);
      if (car.speed < 0.05 && want < 0.05) car.speed = 0;
      car.startled = Math.max(0, car.startled - dt);
      car.braking = car.speed < before - 0.5 * dt || (car.speed === 0 && want === 0) || car.startled > 0.35;
      // Never into anybody: whatever the lane allows, the body does not close on somebody on foot.
      const pushing = this.wouldPush(car, car.speed * dt, view);
      if (pushing) { car.speed = 0; car.braking = true; }
      // Held up by somebody on foot: wait, and after a while sound the horn.
      const held = pushing || (way.person && way.speed < 0.05 && car.speed < 0.1);
      const was = car.held ?? 0;
      car.held = held ? was + dt : 0;
      if (held && was < HOOT.after && car.held >= HOOT.after) { car.hoots = (car.hoots ?? 0) + 1; car.held = HOOT.after - HOOT.again; }
      car.waited = car.speed < 0.1 ? car.waited + dt : 0;
      const move = car.speed * dt;
      car.travelled += move;
      car.s += move;
      while (car.s > car.piece.path.length) {
        const over = car.s - car.piece.path.length;
        if (isLane(car.piece)) {
          if (!car.next) { car.s = car.piece.path.length; break; }
          car.piece = car.next;
          car.granted = false;
          car.s = over;
          car.swing = 0;
          car.overtaking = false;
        } else {
          car.indicator = 0;
          this.enterLane(car, car.piece.to, over);
        }
      }
      this.place(car);
      own[i].x = car.x;
      own[i].z = car.z;
      own[i].yaw = car.yaw;
      own[i].speed = car.speed;
    }
  }
}

export type { Node };
