import type { Mesh } from 'three';
import type { OpenBuild } from '../../open/build';
import { Wardrobe } from '../../open/clothing';
import { crowd as looksOf, crowdBodies, dresser, type Look } from '../../open/clothing-outfits';
import { Crowd, type CrowdLink, type Pastime } from '../../open/crowd';
import { SeatBook, seatAt, type SeatSpot } from '../../open/seats';
import type { Axis, Point } from '../../open/types';
import { rng } from './kit';
import { CROWD_COUNT, ground, inRect, onRoad, ROAD_RECTS, SPOTS } from './plan';

/**
 * The people of Marsa Sadaf going about their day: along the Mamsha and the corniche, down the
 * souk street and through the covered lane, on the quay among the nets, on the plaza after
 * prayers, in the ahwa at the tables, at the juice stand on plastic chairs, on the sea wall,
 * under the parasols and at the water's edge. Women mostly in headscarves, fishermen in caps.
 */

interface Net { nodes: Point[]; links: CrowdLink[] }

/** Build a network from chains of points, linking chain ends to the nearest node of another chain where asked. */
export function network(): Net {
  const nodes: Point[] = [];
  const links: CrowdLink[] = [];
  const key = new Map<string, number>();
  const node = (x: number, z: number): number => {
    const k = `${x.toFixed(1)},${z.toFixed(1)}`;
    let i = key.get(k);
    if (i === undefined) { i = nodes.length; nodes.push({ x, z }); key.set(k, i); }
    return i;
  };
  const chain = (pts: [number, number][], cross?: CrowdLink['cross']): void => {
    for (let i = 1; i < pts.length; i++) links.push({ a: node(...pts[i - 1]), b: node(...pts[i]), ...(cross ? { cross } : {}) });
  };
  const line = (x0: number, z0: number, x1: number, z1: number, step: number): [number, number][] => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / step));
    return Array.from({ length: n + 1 }, (_, i) => [+(x0 + ((x1 - x0) * i) / n).toFixed(1), +(z0 + ((z1 - z0) * i) / n).toFixed(1)] as [number, number]);
  };
  // The Mamsha, end to end, and the corniche's town-side pavement.
  chain(line(27, -164, 27, 176, 17));
  chain(line(15.1, -116, 15.1, 96, 21.2));
  // Crossings of the corniche (its traffic runs along z).
  for (const z of [-116, -95, -63.6, -21.2, 41, 96]) chain([[15.1, +z.toFixed(1)], [27, +z.toFixed(1)]], { axis: 'z' });
  // Sharia El Souk, both pavements, and crossings.
  chain(line(-136, -116.6, 12, -116.6, 18.5));
  chain(line(-136, -123.5, 12, -123.5, 18.5));
  chain([[12, -116.6], [15.1, -116]]);
  for (const x of [-117.5, -62.5, -7.5]) chain([[x, -123.5], [x, -116.6]], { axis: 'x' });
  // The covered lane, and its mouth onto the corniche.
  chain(line(-80, -95, 10, -95, 15));
  chain([[10, -95], [15.1, -95]]);
  chain([[-80, -95], [-96.5, -95]]);
  // El Balad's lanes.
  for (const z of [-63.6, -43, -21.2]) { chain(line(-92, z, 12, z, 17.3)); chain([[12, z], [15.1, z]]); chain([[-92, z], [-96.5, z]]); }
  // Sharia El Madrasa's east pavement, Tariq El Gabal's north pavement.
  chain(line(-96.5, -116.6, -96.5, 96, 21.3));
  chain(line(-146, 96, 15.1, 96, 20));
  // The quay, the plaza, the boatyard.
  chain([[27, -110], [44, -112], [58, -112]]);
  chain([[27, -98.4], [57, -98.4], [57, -70], [51, -66], ...line(51, -66, 51, -10, 14).slice(1), [27, -10.2]]);
  // Through the fish market: the aisle between the counter rows, in from the Mamsha and out to the quay.
  chain([[27, -85], [31, -85], [41, -85], [51, -85], [57, -85]]);
  chain([[47.8, -85], [47.8, -76], [51, -70]]);
  chain([[27, 20.8], [36, 20], [50, 16], [66, 13]]);
  // The beach: down the steps, along the top of the sand and along the waterline.
  for (const z of [58, 92, 118, 140, 166]) chain([[27, +(z < 0 ? z : z).toFixed(1)], [34, z]]);
  chain(line(34, 58, 34, 166, 18));
  chain(line(46, 58, 46, 184, 18));
  chain(line(86, 60, 86, 186, 18));
  for (const z of [58, 94, 130, 166]) chain([[34, z], [46, z], [66, z], [86, z]]);
  // Out to the lookout.
  chain([[-136, 96], [-138, 120], [-138, 146]]);
  return { nodes, links };
}

/**
 * The network as drawn above, made to fit the world as built: a node inside something is moved
 * to free ground beside it, a way that runs over a road becomes a crossing from kerb to kerb,
 * and a way with a stall, a post or a palm in it bends round it. Without this one chair set
 * down on a pavement cuts the town in two and the crowd keeps only the larger half.
 */
export function fitted(raw: Net, free: (x: number, z: number, r: number) => boolean, failed: string[] = []): Net {
  const nodes: Point[] = raw.nodes.map((n) => ({ x: n.x, z: n.z }));
  const links: CrowdLink[] = [];
  const good = (x: number, z: number): boolean => free(x, z, 0.3) && !onRoad(x, z);
  for (const n of nodes) {
    if (good(n.x, n.z)) continue;
    search: for (const d of [0.6, 1, 1.5, 2.2, 3]) for (let k = 0; k < 8; k++) {
      const x = n.x + Math.sin((k * Math.PI) / 4) * d;
      const z = n.z + Math.cos((k * Math.PI) / 4) * d;
      if (good(x, z)) { n.x = x; n.z = z; break search; }
    }
  }
  const axisAt = (x: number, z: number): Axis | null => {
    const r = ROAD_RECTS.find((q) => inRect(q, x, z));
    return r ? (r.x1 - r.x0 > r.z1 - r.z0 ? 'x' : 'z') : null;
  };
  const node = (x: number, z: number): number => nodes.push({ x, z }) - 1;
  const STEP = 0.4;
  const add = (a: number, b: number, cross: CrowdLink['cross'] | undefined, depth: number): void => {
    const A = nodes[a]; const B = nodes[b];
    const len = Math.hypot(B.x - A.x, B.z - A.z);
    if (len < 0.05) return;
    const steps = Math.max(1, Math.ceil(len / STEP));
    const at = (i: number): Point => ({ x: A.x + ((B.x - A.x) * i) / steps, z: A.z + ((B.z - A.z) * i) / steps });
    if (!cross) {
      // Over a road: walk to the kerb, cross, walk on.
      let i0 = -1; let i1 = -1;
      for (let i = 1; i < steps; i++) { const p = at(i); if (onRoad(p.x, p.z)) { if (i0 < 0) i0 = i; i1 = i; } else if (i0 >= 0) break; }
      if (i0 >= 0 && depth < 4) {
        const mid = at((i0 + i1) / 2);
        const axis = axisAt(mid.x, mid.z) ?? 'x';
        const p0 = at(Math.max(0, i0 - 2)); const p1 = at(Math.min(steps, i1 + 2));
        const n0 = i0 - 2 <= 0 ? a : node(p0.x, p0.z);
        const n1 = i1 + 2 >= steps ? b : node(p1.x, p1.z);
        if (n0 !== a) add(a, n0, undefined, depth + 1);
        links.push({ a: n0, b: n1, cross: { axis } });
        if (n1 !== b) add(n1, b, undefined, depth + 1);
        return;
      }
    }
    let j0 = -1; let j1 = -1;
    for (let i = 1; i < steps; i++) { const p = at(i); if (!free(p.x, p.z, 0.2)) { if (j0 < 0) j0 = i; j1 = i; } else if (j0 >= 0) break; }
    if (j0 < 0) { links.push({ a, b, ...(cross ? { cross } : {}) }); return; }
    if (depth >= 4) { failed.push(`${A.x.toFixed(1)},${A.z.toFixed(1)} > ${B.x.toFixed(1)},${B.z.toFixed(1)} at ${at(j0).x.toFixed(1)},${at(j0).z.toFixed(1)}`); return; }
    // Round whatever stands in the way: a point beside its middle, then both halves again.
    const c = at((j0 + j1) / 2);
    const px = -(B.z - A.z) / len; const pz = (B.x - A.x) / len;
    for (const off of [0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.3, -2.3, 3.2, -3.2, 4.4, -4.4]) {
      const x = c.x + px * off; const z = c.z + pz * off;
      if (!free(x, z, 0.3) || (!cross && onRoad(x, z)) || (cross && onRoad(x, z))) continue;
      const q = node(x, z);
      const before = links.length;
      add(a, q, cross, depth + 1);
      const half = links.length;
      add(q, b, cross, depth + 1);
      if (half > before && links.length > half) return;
      links.length = before;
      nodes.length = q;
    }
    failed.push(`${A.x.toFixed(1)},${A.z.toFixed(1)} > ${B.x.toFixed(1)},${B.z.toFixed(1)} at ${c.x.toFixed(1)},${c.z.toFixed(1)}`);
  };
  // A way that passes through another way's node meets it there: the chains above are drawn
  // one by one and only share a node where their numbers happen to agree.
  const count = nodes.length;
  // Two ends drawn within a step of each other are one corner.
  for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) if (Math.hypot(nodes[i].x - nodes[j].x, nodes[i].z - nodes[j].z) < 0.8) add(i, j, undefined, 0);
  for (const l of raw.links) {
    const A = nodes[l.a]; const B = nodes[l.b];
    const len = Math.hypot(B.x - A.x, B.z - A.z);
    const on: [number, number][] = [];
    if (len > 1) for (let i = 0; i < count; i++) {
      if (i === l.a || i === l.b) continue;
      const t = ((nodes[i].x - A.x) * (B.x - A.x) + (nodes[i].z - A.z) * (B.z - A.z)) / (len * len);
      if (t * len < 0.5 || (1 - t) * len < 0.5) continue;
      if (Math.hypot(A.x + (B.x - A.x) * t - nodes[i].x, A.z + (B.z - A.z) * t - nodes[i].z) < 0.7) on.push([t, i]);
    }
    on.sort((p, q) => p[0] - q[0]);
    const stops = [l.a, ...on.map((o) => o[1]), l.b];
    for (let i = 1; i < stops.length; i++) add(stops[i - 1], stops[i], l.cross, 0);
  }
  return { nodes, links };
}

export interface Life {
  crowd: Crowd;
  seats: SeatBook;
  /** The crowd's wardrobe and looks: the extras are drawn from them, so no picture is painted twice. */
  wardrobe: Wardrobe;
  looks: Look[];
}

export async function buildLife(b: OpenBuild, o: { ahwaChairs: { x: number; z: number; yaw: number }[]; beachChairs: { id: string; x: number; z: number; yaw: number; kind: 'chair' | 'bench' | 'wall' }[] }): Promise<Life> {
  const r = rng(616);
  // ---- seats: the ahwa's and the Mamsha's plastic chairs are the kit's monobloc model.
  const chair = await b.kit.model('plastic_monobloc_chair_01');
  const spots: SeatSpot[] = [];
  const place = (id: string, x: number, z: number, yaw: number): void => {
    const c = chair.clone();
    c.position.set(x, ground(x, z), z);
    c.rotation.y = yaw;
    // Beach chairs stand in the open sun far from the walks: their shadow pass is not worth 3.4 k triangles each.
    const shade = !id.startsWith('beach-');
    c.traverse((m) => { if ((m as Mesh).isMesh) { m.castShadow = shade; m.receiveShadow = true; } });
    b.fixed.add(c);
    spots.push(seatAt(id, x, z, yaw, 'chair', ground));
    b.world.post(`chair-${id}`, x, z, 0.22, 0.9);
  };
  o.ahwaChairs.forEach((c, i) => place(`ahwa-${i}`, c.x, c.z, c.yaw));
  for (const c of o.beachChairs) {
    if (c.id.startsWith('mamsha') || c.id.startsWith('beach-')) place(c.id, c.x, c.z, c.yaw);
    else if (c.kind === 'wall') spots.push(seatAt(c.id, c.x, c.z, c.yaw, 'wall', ground, c.id.startsWith('mosque-step') ? 0.34 : 0.47));
    else if (c.kind === 'bench') spots.push(seatAt(c.id, c.x, c.z, c.yaw, 'bench', ground));
    else spots.push(seatAt(c.id, c.x, c.z, c.yaw, 'chair', ground));
  }
  const seats = new SeatBook(spots);
  // The story's own people sit here; nobody from the crowd takes them.
  const held = spots.filter((s) => s.id === 'hut-bench' || Math.hypot(s.x - SPOTS.seaWall.x, s.z - SPOTS.seaWall.z) < 1.8).map((s) => s.id);
  for (const id of held) seats.reserve(id, true);

  // ---- what people stop to do
  const pastimes: Pastime[] = [
    ...spots.filter((s) => !held.includes(s.id)).map((s) => ({ kind: 'sit' as const, x: s.x, z: s.z, yaw: s.yaw, seat: s.id })),
    // Standing talking: plaza after prayers, the quay, corners, the beach.
    { kind: 'talk', x: 40, z: -108, yaw: 0 }, { kind: 'talk', x: 46, z: -104, yaw: 2 }, { kind: 'talk', x: 50, z: -54, yaw: 1 },
    { kind: 'talk', x: -80, z: -117, yaw: Math.PI }, { kind: 'talk', x: -30, z: -123, yaw: 0 }, { kind: 'talk', x: 27, z: 60, yaw: 1.4 },
    { kind: 'talk', x: 27, z: -40, yaw: -1.4 }, { kind: 'talk', x: 60, z: 104, yaw: 1 }, { kind: 'talk', x: 52, z: 132, yaw: 2 },
    { kind: 'talk', x: 42, z: 22, yaw: 1 }, { kind: 'talk', x: -50, z: -95, yaw: 0 }, { kind: 'talk', x: -96, z: 60, yaw: Math.PI / 2 },
    // The fish market: sellers behind their counters (north of each), buyers in front.
    ...[33.3, 38.8, 44.3].flatMap((x) => [-89.5, -80.5].flatMap((z) => [
      { kind: 'stall' as const, x: x + 0.4, z: z - 1.15, yaw: 0 },
      { kind: 'stall' as const, x: x + 1.6, z: z + 1.2, yaw: Math.PI },
    ])),
    { kind: 'talk', x: 41, z: -85, yaw: 1.2 }, { kind: 'talk', x: 49, z: -76.5, yaw: -2 },
    // On the Mamsha and at the quay's edge, where she walks.
    { kind: 'talk', x: 27.5, z: -76, yaw: 1 }, { kind: 'talk', x: 26.6, z: 4, yaw: 2 }, { kind: 'talk', x: 27.4, z: 104, yaw: 0.4 }, { kind: 'talk', x: 27, z: 152, yaw: -1 },
    { kind: 'view', x: 58.4, z: -22, yaw: Math.PI / 2 }, { kind: 'view', x: 58.4, z: -52, yaw: Math.PI / 2 }, { kind: 'phone', x: 28.6, z: 126, yaw: -Math.PI / 2 },
    { kind: 'view', x: 29.2, z: -20, yaw: Math.PI / 2 }, { kind: 'view', x: 88, z: 122, yaw: Math.PI / 2 }, { kind: 'talk', x: 74, z: 98, yaw: 2 },
    // Looking at shop fronts in the souk street and the lane.
    ...[-120, -100, -76, -48, -12].map((x) => ({ kind: 'stall' as const, x, z: -117, yaw: Math.PI })),
    ...[-120, -92, -70, -30, 2].map((x) => ({ kind: 'stall' as const, x, z: -123, yaw: 0 })),
    ...[-72, -58, -28, -14, 4].map((x, i) => ({ kind: 'stall' as const, x, z: i % 2 ? -95.8 : -94.2, yaw: i % 2 ? Math.PI : 0 })),
    // Looking out to sea from the wall and the plaza's railing, at the boats from the quay.
    { kind: 'view', x: 29, z: 72, yaw: Math.PI / 2 }, { kind: 'view', x: 29, z: 104, yaw: Math.PI / 2 }, { kind: 'view', x: 29, z: 172, yaw: Math.PI / 2 },
    { kind: 'view', x: 61, z: -116, yaw: Math.PI / 2 }, { kind: 'view', x: 61, z: -140, yaw: Math.PI / 2 }, { kind: 'view', x: 58.6, z: -78, yaw: Math.PI / 2 },
    { kind: 'view', x: 90, z: 80, yaw: Math.PI / 2 }, { kind: 'view', x: 91, z: 150, yaw: Math.PI / 2 }, { kind: 'view', x: -136, z: 150, yaw: Math.PI / 2 },
    { kind: 'phone', x: 26, z: 88, yaw: -Math.PI / 2 },
    // Chatting in twos and threes on the beach and the pitch's edge, children at the waterline, men at the yard's work.
    { kind: 'talk', x: 58, z: 142, yaw: -1.2 }, { kind: 'talk', x: 59, z: 141, yaw: 2 }, { kind: 'talk', x: 80, z: 140, yaw: 1.6 },
    { kind: 'talk', x: 70, z: 96, yaw: -2 }, { kind: 'talk', x: 52, z: 80, yaw: 0.5 }, { kind: 'look', x: 89, z: 132, yaw: Math.PI / 2 },
    { kind: 'look', x: 89.5, z: 160, yaw: Math.PI / 2 }, { kind: 'look', x: 62, z: 160, yaw: 0 },
    { kind: 'stall', x: 70, z: 29.4, yaw: 0 }, { kind: 'stall', x: 75.4, z: 19.4, yaw: Math.PI }, { kind: 'talk', x: 62, z: 12, yaw: 2.4 },
    { kind: 'talk', x: 44, z: -114, yaw: 1 }, { kind: 'talk', x: 45, z: -115, yaw: -2 }, { kind: 'talk', x: -50, z: -117, yaw: Math.PI }, { kind: 'phone', x: 16, z: -30, yaw: Math.PI }, { kind: 'phone', x: 30, z: -112, yaw: 0 },
  ];

  // ---- who is out
  // The line-up of a working Red Sea town (open/clothing-outfits): robes and shirts, headscarves, children, a few visitors.
  const LINE_UP = 40;
  const looks = looksOf('redsea', 23, LINE_UP);
  const bodies = crowdBodies('redsea', 23, LINE_UP);
  const wardrobe = new Wardrobe(b.kit, b.own);
  const dress = dresser(wardrobe, looks);
  const crowd = await Crowd.load({ cast: b.cast, scene: b.scene, camera: b.stage.camera }, {
    network: fitted(network(), (x, z, rr) => b.world.isFree(x, z, rr)), pastimes, bodies, count: CROWD_COUNT, seed: 23,
    ground, onRoad, seats,
    free: (x, z, rr) => b.world.isFree(x, z, rr),
    resolve: (p, rr) => { b.world.resolve(p, rr); },
    likes: {
      'sea-morning': { wander: 5, talk: 2, stall: 2, sit: 2, view: 1, phone: 1 },
      'sea-afternoon': { wander: 4, sit: 3, view: 2, talk: 2, stall: 1, phone: 1 },
      'sea-night': { wander: 5, sit: 4, talk: 3, stall: 2, view: 1, phone: 1 },
    },
    talks: { 'sea-morning': 2, 'sea-afternoon': 3, 'sea-night': 4 },
    dress: (person) => dress(person),
    // Each stretch starts with people already at the souk, along the Mamsha, on the plaza, the beach and the quay, wherever Yara is.
    scatter: {
      spots: [
        { x: -60, z: -118, r: 30, weight: 1.2 }, { x: -30, z: -95, r: 22, weight: 0.8 },
        { x: 27, z: -20, r: 40, weight: 1 }, { x: 27, z: 120, r: 30, weight: 1.2 },
        { x: 44, z: -112, r: 14, weight: 0.8 }, { x: 60, z: 110, r: 35, weight: 1.2 }, { x: 50, z: -50, r: 22, weight: 0.8 },
      ],
      share: 0.6,
    },
  });
  b.own.add(crowd);
  void r;
  return { crowd, seats, wardrobe, looks };
}
