import type { OpenBuild } from '../../open/build';
import { Wardrobe } from '../../open/clothing';
import { crowd as winterCrowd, crowdBodies, dresser } from '../../open/clothing-outfits';
import { Crowd, type CrowdLink, type Pastime } from '../../open/crowd';
import { SeatBook, seatAt, type SeatSpot } from '../../open/seats';
import type { Point, Rect } from '../../open/types';
import { rng } from './batch';
import type { FrontInfo } from './fronts';
import { BRIDGE_NORTH, BRIDGE_SOUTH, CLIFF_PATH, CROSSINGS, HUT, HUTS, LANES, SPOTS, SQUARE, STEPS_SLUSSEN, crowdSignal, ground, onRoad, walkable } from './plan';

/**
 * The people of Gamla stan on the shortest day (design 3.6): walking the long lanes in coats,
 * at the huts' counters, round the fire barrels and the tree, looking in lit shop windows,
 * over the quay at the ice floes, along the cliff path at the view. They walk more than they
 * stand: the owner's complaint about Harbor was people stopping all the time, so wandering
 * outweighs every pastime and nobody stops in the middle of a lane.
 */

interface Net { nodes: Point[]; links: CrowdLink[] }

const PAVE = {
  skeppsbronW: 74.75, skeppsbronE: 85.25, slussenN: 91.75, slussenS: 100.25, munkbronE: -79.75, slottskajenS: -95.75, slottskajenN: -104.25,
} as const;

const NB = (BRIDGE_NORTH.x0 + BRIDGE_NORTH.x1) / 2 - 2;
/** Over the south bridge on its middle, straight into the crossing with lights at Slussen. */
const SB = (BRIDGE_SOUTH.x0 + BRIDGE_SOUTH.x1) / 2;
/** The Slussen steps: the middle of the flight from the bridge, and of their head on the cliff path. */
const STAIR_X = (STEPS_SLUSSEN.first.rect.x0 + STEPS_SLUSSEN.first.rect.x1) / 2;
const HEAD_X = (STEPS_SLUSSEN.top.x0 + STEPS_SLUSSEN.top.x1) / 2;
/** The promenade between the north shore and the rink's boards. */
const PROM = -141.5;

export function crowdNetwork(): Net {
  const nodes: Point[] = [];
  const links: CrowdLink[] = [];
  const key = new Map<string, number>();
  const node = (x: number, z: number): number => {
    const k = `${x.toFixed(1)},${z.toFixed(1)}`;
    let i = key.get(k);
    if (i === undefined) { i = nodes.length; nodes.push({ x: +x.toFixed(1), z: +z.toFixed(1) }); key.set(k, i); }
    return i;
  };
  const link = (a: number, b: number, cross?: CrowdLink['cross']): void => { if (a !== b) links.push({ a, b, ...(cross ? { cross } : {}) }); };
  /** A straight way from (x0,z0) to (x1,z1) through every stop, cut every 14 m at most. */
  const way = (x0: number, z0: number, x1: number, z1: number, stops: number[] = []): void => {
    const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    const a = alongX ? x0 : z0;
    const b = alongX ? x1 : z1;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const ts = [...new Set([lo, hi, ...stops.filter((s) => s > lo + 0.5 && s < hi - 0.5)])].sort((p, q) => p - q);
    const cuts: number[] = [];
    for (let i = 0; i < ts.length; i++) {
      cuts.push(ts[i]);
      if (i < ts.length - 1) { const n = Math.floor((ts[i + 1] - ts[i]) / 14); for (let k = 1; k <= n; k++) cuts.push(ts[i] + ((ts[i + 1] - ts[i]) * k) / (n + 1)); }
    }
    const pt = (t: number): [number, number] => (alongX ? [t, z0 + ((z1 - z0) * (t - x0)) / (x1 - x0 || 1)] : [x0 + ((x1 - x0) * (t - z0)) / (z1 - z0 || 1), t]);
    for (let i = 1; i < cuts.length; i++) link(node(...pt(cuts[i - 1])), node(...pt(cuts[i])));
  };

  // ---- the lanes, along their middles, cut where another lane meets them.
  const mid = (r: Rect): { alongX: boolean; c: number; lo: number; hi: number } => {
    const alongX = r.x1 - r.x0 > r.z1 - r.z0;
    // The ends stop short of the fronts and kerbs they meet; a link joins them on.
    return alongX ? { alongX, c: (r.z0 + r.z1) / 2, lo: r.x0 + 0.4, hi: r.x1 - 0.4 } : { alongX, c: (r.x0 + r.x1) / 2, lo: r.z0 + 0.4, hi: r.z1 - 0.4 };
  };
  const ways = [
    ...LANES.map((l) => mid(l.rect)),
    // The pavements of the ring road, on the town side, and the quay promenade along Skeppsbron.
    { alongX: false, c: PAVE.skeppsbronW, lo: -95.75, hi: 91.75, at: [20] },
    { alongX: false, c: PAVE.skeppsbronE, lo: -104.25, hi: 100.25, at: [20] },
    { alongX: true, c: PAVE.slussenN, lo: -79.75, hi: 74.75, at: [0] },
    { alongX: true, c: PAVE.slussenS, lo: -84, hi: 85.25 },
    { alongX: false, c: PAVE.munkbronE, lo: -95.75, hi: 91.75 },
    { alongX: true, c: PAVE.slottskajenS, lo: -79.75, hi: 74.75, at: [NB] },
    { alongX: true, c: PAVE.slottskajenN, lo: -84, hi: 85.25 },
    // Over the north bridge, round the rink; over the south bridge to the foot of the steps; the cliff path.
    { alongX: false, c: NB, lo: PROM, hi: PAVE.slottskajenN },
    { alongX: true, c: PROM, lo: -44, hi: 44 },
    { alongX: false, c: -18, lo: -196, hi: PROM },
    { alongX: false, c: 18, lo: -196, hi: PROM, at: [-168, -152] },
    { alongX: true, c: -196, lo: -18, hi: 18 },
    { alongX: false, c: SB, lo: PAVE.slussenS, hi: 130 },
    { alongX: true, c: 130, lo: -60, hi: 60, at: [STAIR_X] },
    { alongX: true, c: 160, lo: CLIFF_PATH.x0 + 4, hi: CLIFF_PATH.x1 - 2, at: [-40, -30, HEAD_X] },
    { alongX: true, c: 166, lo: CLIFF_PATH.x0 + 4, hi: CLIFF_PATH.x1 - 2 },
    { alongX: false, c: -60, lo: 160, hi: 166 },
    { alongX: false, c: CLIFF_PATH.x1 - 2, lo: 160, hi: 166 },
  ] as { alongX: boolean; c: number; lo: number; hi: number; at?: number[] }[];
  for (const w of ways) {
    const stops: number[] = [...(w.at ?? [])];
    for (const o of ways) {
      if (o === w || o.alongX === w.alongX) continue;
      // They meet where o's middle crosses w's, if each reaches the other (with 3.5 m for T ends).
      if (o.c >= w.lo - 3.5 && o.c <= w.hi + 3.5 && w.c >= o.lo - 3.5 && w.c <= o.hi + 3.5) stops.push(Math.min(Math.max(o.c, w.lo), w.hi));
    }
    const lo = Math.min(w.lo, ...stops);
    const hi = Math.max(w.hi, ...stops);
    if (w.alongX) way(lo, w.c, hi, w.c, stops); else way(w.c, lo, w.c, hi, stops);
  }
  // Ends of T lanes join the middle of the lane they meet.
  for (const w of ways) {
    for (const o of ways) {
      if (o === w || o.alongX === w.alongX) continue;
      for (const end of [w.lo, w.hi]) {
        if (Math.abs(end - o.c) < 3.6 && Math.abs(end - o.c) > 0.05 && w.c > o.lo - 0.5 && w.c < o.hi + 0.5) {
          const a = w.alongX ? node(end, w.c) : node(w.c, end);
          const b = w.alongX ? node(o.c, w.c) : node(w.c, o.c);
          link(a, b);
        }
      }
    }
  }
  // ---- Stortorget: ways round the two rows of huts, the tree and the well. Across the rows
  // only through the gap in the middle of each, and along the Bourse's front.
  const top = -29.3;
  for (const x of [SQUARE.x0 + 1.5, -14, -4, 6, 16, SQUARE.x1 - 1.5]) way(x, top, x, SQUARE.z1 - 1.5, [-22.25, -15, -10, 0, 6]);
  way(SQUARE.x0 + 1.5, top, SQUARE.x1 - 1.5, top, [-14, -4, 6, 16]);
  way(SQUARE.x0 + 1.5, -15, -4, -15, [-14]);
  way(6, -15, SQUARE.x1 - 1.5, -15, [16]);
  way(SQUARE.x0 + 1.5, 0, SQUARE.x1 - 1.5, 0, [-14, -4, 6, 16]);
  way(SQUARE.x0 + 1.5, SQUARE.z1 - 1.5, SQUARE.x1 - 1.5, SQUARE.z1 - 1.5, [-14, -4, 6, 16]);
  // Into the square from its lanes (whose ends stop 0.4 m short).
  link(node(-22.4, -22.25), node(SQUARE.x0 + 1.5, -22.25));
  link(node(22.4, -10), node(SQUARE.x1 - 1.5, -10));
  link(node(22.4, 6), node(SQUARE.x1 - 1.5, 6));
  link(node(6, 8.4), node(6, SQUARE.z1 - 1.5));
  // ---- crossings with lights.
  // Over Slottskajen at the north bridge's head, without lights: people wait for a gap.
  link(node(NB, PAVE.slottskajenS), node(NB, PAVE.slottskajenN), { axis: 'x' });
  for (const c of CROSSINGS) {
    if (c.road === 'z') link(node(PAVE.skeppsbronW, c.z), node(PAVE.skeppsbronE, c.z), { axis: 'z', node: c.id });
    else link(node(c.x, PAVE.slussenN), node(c.x, PAVE.slussenS), { axis: 'x', node: c.id });
  }
  // ---- the hire window, the kiosk.
  link(node(18, -168), node(21.3, -168));
  link(node(18, -152), node(26, -152));
  // Up the steps from the bridge's end: first flight, landing, second flight, the landing
  // between, third flight, the head, and out onto the cliff path.
  const sl = STEPS_SLUSSEN;
  const fx = STAIR_X;
  link(node(fx, 130), node(fx, sl.first.rect.z1 - 0.5));
  const s2z = (sl.second.rect.z0 + sl.second.rect.z1) / 2;
  const s3z = (sl.third.rect.z0 + sl.third.rect.z1) / 2;
  const tx = (sl.turn.x0 + sl.turn.x1) / 2;
  link(node(fx, sl.first.rect.z1 - 0.5), node(fx, s2z));
  link(node(fx, s2z), node(sl.second.rect.x1 - 0.5, s2z));
  link(node(sl.second.rect.x1 - 0.5, s2z), node(sl.second.rect.x0 + 0.5, s2z));
  link(node(sl.second.rect.x0 + 0.5, s2z), node(tx, s2z));
  link(node(tx, s2z), node(tx, s3z));
  link(node(tx, s3z), node(sl.third.rect.x1 - 0.5, s3z));
  link(node(sl.third.rect.x1 - 0.5, s3z), node(sl.third.rect.x0 + 0.5, s3z));
  link(node(sl.third.rect.x0 + 0.5, s3z), node(HEAD_X, s3z));
  link(node(HEAD_X, s3z), node(HEAD_X, 160));
  return { nodes, links };
}

export interface Life { crowd: Crowd; seats: SeatBook }

export async function buildPeople(b: OpenBuild, o: { fronts: readonly FrontInfo[]; benches: { id: string; x: number; z: number; yaw: number }[]; barrels: { x: number; z: number }[] }): Promise<Life> {
  const r = rng(3131);
  const spots: SeatSpot[] = o.benches.flatMap((s) => [
    seatAt(`${s.id}-a`, s.x - 0.45, s.z, s.yaw, 'bench', ground),
    seatAt(`${s.id}-b`, s.x + 0.45, s.z, s.yaw, 'bench', ground),
  ]);
  spots.push(seatAt('hire-bench-a', SPOTS.hireBench.x, SPOTS.hireBench.z - 0.5, -Math.PI / 2, 'bench', ground));
  const seats = new SeatBook(spots);
  // The hire bench is where Saga laces her skates.
  seats.reserve('hire-bench-a', true);

  const pastimes: Pastime[] = [];
  for (const s of spots) if (!s.id.startsWith('hire')) pastimes.push({ kind: 'sit', x: s.x, z: s.z, yaw: s.yaw, seat: s.id });
  // At the huts' counters (not the aunt's or Göran's, which are the stories').
  for (const h of HUTS) {
    if (h.id === 'hut-w4' || h.id === 'hut-e6') continue;
    pastimes.push({ kind: 'stall', x: h.x + Math.sin(h.face) * (HUT.depth / 2 + 0.55), z: h.z + Math.cos(h.face) * (HUT.depth / 2 + 0.55), yaw: h.face + Math.PI });
  }
  // Round the fire barrels and the tree.
  for (const p of [...o.barrels, SPOTS.rinkBarrel, SPOTS.rinkEdgeBarrel]) {
    for (let k = 0; k < 2; k++) {
      const a = r() * Math.PI * 2;
      pastimes.push({ kind: 'talk', x: p.x + Math.sin(a) * 1.0, z: p.z + Math.cos(a) * 1.0, yaw: a + Math.PI });
    }
  }
  pastimes.push({ kind: 'look', x: SPOTS.tree.x + 3.6, z: SPOTS.tree.z + 2, yaw: -2.1 }, { kind: 'phone', x: SPOTS.tree.x - 3.4, z: SPOTS.tree.z + 2.4, yaw: 2.2 });
  // Lit shop windows in the lanes: stand at the glass, off the middle of the lane.
  const shops = o.fronts.filter((f) => f.shop && f.lane && f.lane !== 'road');
  for (let i = 0; i < shops.length; i += 3) {
    const f = shops[i];
    const s = f.w / 2;
    const x = f.x + Math.cos(f.yaw) * s + Math.sin(f.yaw) * 0.6;
    const z = f.z - Math.sin(f.yaw) * s + Math.cos(f.yaw) * 0.6;
    if (walkable(x, z)) pastimes.push({ kind: 'window', x, z, yaw: f.yaw + Math.PI });
  }
  // Over the quay at the floes, on the bridges, at the cliff's view, and at the rink's boards.
  for (const [x, z, yaw] of [
    [PAVE.skeppsbronE + 0.4, -60, Math.PI / 2], [PAVE.skeppsbronE + 0.4, 50, Math.PI / 2], [-20, PAVE.slottskajenN - 0.3, Math.PI], [30, PAVE.slottskajenN - 0.3, Math.PI],
    [-6.6, -122, -Math.PI / 2], [6.6, -128, Math.PI / 2], [-17.5, 112, -Math.PI / 2], [-50, 158.2, Math.PI], [-20, 158.2, Math.PI], [-86, 158.2, Math.PI],
    [-15, -160, Math.PI / 2], [15, -184, -Math.PI / 2], [-6, -141.4, 0],
  ] as const) pastimes.push({ kind: 'view', x, z, yaw });

  // Who is out: a winter city's crowd from the shared wardrobe (coats and puffers, knitted hats where
  // the hair takes one, scarves, mittens; children in puffers), the same people for the same seed.
  const PEOPLE = 36;
  // Passers-by go without the mittens: two more skinned pieces each that nobody sees at a lane's
  // length, and the square at its fullest is where the frame is tightest. Hands stay in pockets' colour.
  const looks = winterCrowd('stockholm', 1224, PEOPLE).map((l) => ({ ...l, wear: l.wear.filter((g) => g !== 'mittens') }));
  const bodies = crowdBodies('stockholm', 1224, PEOPLE);
  const wardrobe = new Wardrobe(b.kit, b.own);
  const dress = dresser(wardrobe, looks);
  const crowd = await Crowd.load({ cast: b.cast, scene: b.scene, camera: b.stage.camera }, {
    network: crowdNetwork(), pastimes, bodies, count: { 'sth-day': 24, 'sth-blue': 23, 'sth-night': 22 }, seed: 1224,
    // The market, the long shopping lane and the rink are lived in before Saga gets there. The
    // market's standing people are the extras (townsfolk.ts): the crowd is who walks through it.
    scatter: { share: 0.5, spots: [{ x: 1, z: -14, r: 20, weight: 2 }, { x: -40, z: 20, r: 26, weight: 1.2 }, { x: 45, z: 20, r: 26, weight: 0.8 }, { x: 6, z: -150, r: 22, weight: 1.2 }] },
    ground, onRoad, seats,
    free: (x, z, rr) => b.world.isFree(x, z, rr),
    resolve: (p, rr) => { b.world.resolve(p, rr); },
    signal: (id, axis, now) => crowdSignal(id, axis, now),
    likes: {
      'sth-day': { wander: 9, stall: 1, window: 2, view: 1, sit: 1, look: 1, phone: 0, talk: 1 },
      'sth-blue': { wander: 9, stall: 1, window: 2, view: 1, sit: 1, look: 1, phone: 0, talk: 1 },
      'sth-night': { wander: 10, stall: 1, window: 2, view: 1, sit: 0, look: 1, phone: 0, talk: 1 },
    },
    talks: { 'sth-day': 2, 'sth-blue': 3, 'sth-night': 2 },
    dress: (person) => { try { dress(person); } catch { /* the body as it is */ } },
  });
  b.own.add(crowd);
  return { crowd, seats };
}
