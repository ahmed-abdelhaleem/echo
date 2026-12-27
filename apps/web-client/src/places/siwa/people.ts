import { Vector3 } from 'three';
import type { Person } from '../../character/person';
import type { OpenBuild } from '../../open/build';
import { Wardrobe, type Garment, type Outfit } from '../../open/clothing';
import { Crowd, type CrowdLink, type Pastime } from '../../open/crowd';
import { benchSeats, SeatBook, seatAt, type SeatSpot } from '../../open/seats';
import type { Point } from '../../open/types';
import { hashed, type Mason } from './mason';
import type { Palette } from './materials';
import { BLOCKS, SPOTS, SPRING, ground, onRoad } from './plan';

/**
 * The people of the oasis going about their day: men in galabeyas with a jacket or a vest over
 * them in the cold, white skull caps and wrapped scarves, younger men in jeans and puffers, boys,
 * a few women covered head to foot going about their errands (never spoken to, photographed or
 * made a scene of), and some visitors. They walk Market Road's walks, the square, the lanes
 * into the palms and Garden Track; they sit on the square's benches and outside the tea houses,
 * stop at the shops and at the spring.
 */

/** Seats the moments hold for their own people: the crowd never takes them. */
export const HELD_SEATS = ['barber'] as const;

export interface People { crowd: Crowd; seats: SeatBook; wardrobe: Wardrobe }

const n = (x: number, z: number): Point => ({ x, z });

/** The walking network: nodes and the ways between them. */
export function network(): { nodes: Point[]; links: CrowdLink[] } {
  const nodes: Point[] = [];
  const links: CrowdLink[] = [];
  const add = (p: Point): number => { nodes.push(p); return nodes.length - 1; };
  const chain = (pts: Point[]): number[] => {
    const ids = pts.map(add);
    for (let i = 1; i < ids.length; i++) links.push({ a: ids[i - 1], b: ids[i] });
    return ids;
  };
  const near = (x: number, z: number): number => {
    let best = 0;
    let d = Infinity;
    nodes.forEach((q, i) => { const e = Math.hypot(q.x - x, q.z - z); if (e < d) { d = e; best = i; } });
    return best;
  };
  const link = (a: number, b: number, cross?: CrowdLink['cross']): void => { links.push({ a, b, ...(cross ? { cross } : {}) }); };

  // Market Road's two walks.
  const north = chain([-54, -40, -24, -12, -2, 8, 18, 30, 42, 54, 64, 76, 90, 104, 118, 132, 146, 156].map((x) => n(x, -3.9)));
  const south = chain([-54, -40, -28, -12, 4, 20, 34, 40, 52, 64, 80, 92, 100, 106, 120, 134, 148, 156].map((x) => n(x, 3.9)));
  // Crossings over Market Road.
  for (const x of [-12, 64, 104]) link(near(x, -3.9), near(x, 3.9), { axis: 'x' });
  void north; void south;
  // The square: a loose grid joined to the north walk.
  const sq = BLOCKS.square;
  const grid: number[][] = [];
  for (const z of [-12, -22, -32, -41]) grid.push([-18, -6, 6, 16].map((x) => add(n(x, z))));
  for (let j = 0; j < grid.length; j++) for (let i = 0; i < grid[j].length; i++) {
    if (i > 0) link(grid[j][i - 1], grid[j][i]);
    if (j > 0) link(grid[j - 1][i], grid[j][i]);
  }
  link(grid[0][0], near(-18, -3.9));
  link(grid[0][1], near(-2, -3.9));
  link(grid[0][2], near(8, -3.9));
  link(grid[0][3], near(18, -3.9));
  // The foot of Shali's path.
  link(grid[3][2], add(n(8, -48.6)));
  void sq;
  // Lanes into the palms from the south walk, and paths through the groves.
  const lanes = [-34, -12, 40, 64];
  const groveRows = [30, 52, 74, 90];
  const lanesIds = lanes.map((x) => chain([n(x, 6.2), ...groveRows.map((z) => n(x, z))]));
  lanesIds.forEach((ids, i) => link(ids[0], near(lanes[i], 3.9)));
  for (let r = 0; r < groveRows.length; r++) for (let i = 1; i < lanes.length; i++) link(lanesIds[i - 1][r + 1], lanesIds[i][r + 1]);
  // Garden Track, the gate, through Grandfather's garden, to the spring.
  // People keep to the track's west verge and stop short of the dune gate, so the track itself stays clear for the Toyota.
  const track = chain([100, 16, 30, 42, 60, 84, 100, 114].map((z, i) => (i === 0 ? n(98.5, 6.4) : n(98.5, z))));
  link(track[0], near(100, 3.9));
  const inGarden = chain([n(106, 42), n(112, 50), n(124, 50), n(136, 52), n(146, 56)]);
  link(track[3], inGarden[0]);
  link(near(112, 50), add(n(112, 55.6)));
  const spring = chain([n(110, 92), n(120, 88.4), n(128, 87.8), n(136, 88.4), n(142, 94), n(141, 106), n(128, 112.2), n(115, 106)]);
  link(spring[0], track[6]);
  link(spring[spring.length - 1], spring[0]);
  // The grove lanes reach the track by the channel bank.
  link(lanesIds[3][1], add(n(80, 28.6)));
  link(near(80, 28.6), add(n(92, 26)));
  link(near(92, 26), track[2]);
  return { nodes, links };
}

/** Benches in the square, chairs at the tea houses, the spring's rim. */
export function seating(m: Mason, p: Palette, b: OpenBuild): SeatBook {
  const spots: SeatSpot[] = [];
  const benches = [
    { id: 'sq-1', x: -12, z: -36, yaw: Math.PI / 2 },
    { id: 'sq-2', x: 22, z: -30, yaw: -Math.PI / 2 },
    { id: 'sq-3', x: 1.8, z: -23.6, yaw: Math.PI },
    { id: 'sq-4', x: -16, z: -18, yaw: Math.PI / 2 },
    { id: 'rd-1', x: 30, z: 4.6, yaw: Math.PI },
    { id: 'rd-2', x: 120, z: -4.6, yaw: 0 },
  ];
  for (const s of benches) {
    spots.push(...benchSeats(s, ground));
    bench(m, p, b, s.x, s.z, s.yaw, s.id);
  }
  // Hagg Suleiman's bench outside the barber's: held for the moment.
  const barber = SPOTS.barberBench;
  spots.push(...benchSeats({ id: 'barber', ...barber }, ground));
  bench(m, p, b, barber.x, barber.z, barber.yaw, 'barber');
  // Tea house chairs on the pavement (low plastic chairs round little tables).
  const tea = [{ x: 26.6, z: -27.4 }, { x: 26.6, z: -24.4 }, { x: 13, z: 9.8 }];
  tea.forEach((t, i) => {
    for (const [dx, dz, yaw] of [[-0.6, 0, Math.PI / 2], [0.6, 0, -Math.PI / 2]] as const) {
      const id = `tea-${i}-${dx > 0 ? 'e' : 'w'}`;
      spots.push(seatAt(id, t.x + dx, t.z + dz, yaw, 'chair', ground));
      m.box(p.paint, 0xe8e4dc, t.x + dx, 0.22, t.z + dz, 0.44, 0.04, 0.44);
      m.box(p.paint, 0xe8e4dc, t.x + dx + (dx > 0 ? 0.2 : -0.2), 0.5, t.z + dz, 0.04, 0.55, 0.44);
      for (const [a, c] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) m.box(p.paint, 0xe8e4dc, t.x + dx + a, 0.11, t.z + dz + c, 0.03, 0.22, 0.03);
    }
    m.box(p.metal, 0x8a8a8a, t.x, 0.35, t.z, 0.05, 0.7, 0.05);
    m.box(p.paint, 0xe2dccf, t.x, 0.71, t.z, 0.6, 0.03, 0.6);
    m.box(p.glass, 0xb5602a, t.x + 0.1, 0.76, t.z, 0.05, 0.08, 0.05);
    b.world.post('tea-table', t.x, t.z, 0.32, 0.75);
  });
  // The rim of the square's palm bed, facing out.
  for (let i = 0; i < 5; i++) {
    const a = i * 1.25 + 0.4;
    spots.push(seatAt(`bed-${i}`, 1.8 + Math.sin(a) * 3.5, -27.8 + Math.cos(a) * 3.5, a, 'wall', ground, 0.5));
  }
  // The spring's rim, a wall to sit on facing the water.
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * 0.15 + i * 0.5;
    const r = SPRING.r + 0.35;
    spots.push(seatAt(`spring-${i}`, SPRING.x + Math.cos(a) * r, SPRING.z + Math.sin(a) * r, Math.atan2(-Math.cos(a), -Math.sin(a)), 'wall', ground, 0.47));
  }
  const book = new SeatBook(spots);
  for (const id of HELD_SEATS) book.reserve(id, true);
  return book;
}

function bench(m: Mason, p: Palette, b: OpenBuild, x: number, z: number, yaw: number, id: string): void {
  // Concrete legs, a palm-wood seat and back: the bench of the square.
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  m.box(p.wood, 0x8a6a48, x, 0.43, z, 1.7, 0.06, 0.42, yaw + Math.PI / 2 * 0);
  m.box(p.wood, 0x8a6a48, x - fx * 0.22, 0.75, z - fz * 0.22, 1.7, 0.36, 0.05, yaw);
  for (const s of [-0.7, 0.7]) m.box(p.stone, 0xb8ab94, x + Math.cos(yaw) * s, 0.2, z - Math.sin(yaw) * s, 0.12, 0.4, 0.42, yaw);
  b.world.box(`bench-${id}`, x, z, 1.7, 0.45, { yaw, y1: 0.5 });
}

/** What everybody wears (egypt.md B6). Siwan men: galabeya, a jacket or vest over it, a white cap or a wrapped scarf. */
const MEN_GALABEYA = [0xf2efe6, 0xe9e4d6, 0xc8c2b4, 0x8a8f96, 0x6b5a48, 0xdcd6c6, 0x9aa3a8];
const SCARF = [0xf2efe6, 0xe6dfcf, 0x8a3a2a, 0x3a4a5a];
const PUFFER = [0x22262b, 0x3a4a6a, 0x5a2a2a, 0x2f4a3a, 0x6a6a6a];

export function dressFor(w: Wardrobe): (person: Person, seed: number) => void {
  return (person, seed) => {
    const r = hashed(seed);
    const body = person.object.name;
    const women = new Set(['town_b', 'elder']);
    const visitors = new Set(['tourist', 'visitor', 'cyclist']);
    let o: Outfit;
    if (women.has(body)) {
      // Covered head to foot: a dark long dress and a large scarf in the blue-and-white of the shawl.
      o = { wear: ['galabeya', 'headscarf'], colour: { galabeya: r() < 0.5 ? 0x1c1e26 : 0x2a2f3c, headscarf: r() < 0.6 ? 0x4a6fa5 : 0x22252c }, trim: { headscarf: 0xe8e4da } };
    } else if (visitors.has(body)) {
      o = { wear: r() < 0.5 ? ['puffer', 'scarf'] : ['coat'], colour: { puffer: PUFFER[Math.floor(r() * PUFFER.length)], scarf: 0xc9a86a, coat: 0x6a5a48 } };
    } else if (body === 'teen' || body === 'town_c' || body === 'cyclist') {
      const wear: Garment[] = r() < 0.6 ? ['puffer'] : ['galabeya', 'puffer'];
      o = { wear, colour: { puffer: PUFFER[Math.floor(r() * PUFFER.length)], galabeya: MEN_GALABEYA[Math.floor(r() * MEN_GALABEYA.length)] } };
    } else {
      const head: Garment = r() < 0.55 ? 'cap' : 'turban';
      const wear: Garment[] = ['galabeya', head];
      if (r() < 0.45) wear.push('scarf');
      o = { wear, colour: { galabeya: MEN_GALABEYA[Math.floor(r() * MEN_GALABEYA.length)], cap: 0xf4f1ea, turban: SCARF[Math.floor(r() * SCARF.length)], scarf: SCARF[Math.floor(r() * SCARF.length)] } };
    }
    void w.dress(person, o);
  };
}

export async function people(b: OpenBuild, m: Mason, p: Palette, extraPastimes: Pastime[]): Promise<People> {
  const seats = seating(m, p, b);
  const net = network();
  const pastimes: Pastime[] = [
    ...seats.all.filter((s) => !HELD_SEATS.some((h) => s.id.startsWith(h))).map((s) => ({ kind: 'sit' as const, x: s.x, z: s.z, yaw: s.yaw, seat: s.id })),
    ...extraPastimes,
    { kind: 'talk', x: -2, z: -30, yaw: 0 }, { kind: 'talk', x: 10, z: -18, yaw: 2 }, { kind: 'talk', x: -46, z: 4.1, yaw: 1.5 },
    { kind: 'talk', x: 110, z: -4.1, yaw: -1.5 }, { kind: 'talk', x: 98.3, z: 20, yaw: 0 },
    { kind: 'view', x: 128, z: 89, yaw: 0 }, { kind: 'view', x: 8, z: -48.4, yaw: Math.PI }, { kind: 'view', x: 140, z: 96, yaw: -2.2 },
    { kind: 'phone', x: 50, z: -4.2, yaw: 0 }, { kind: 'phone', x: -30, z: -12, yaw: 1 }, { kind: 'look', x: 36, z: 4.2, yaw: Math.PI },
  ];
  const wardrobe = new Wardrobe(b.kit, b.own);
  const bodies = [
    'galabeya', 'galabeya', 'galabeya', 'town_a', 'fisher', 'owner', 'passerby', 'town_c', 'teen', 'visitor',
    { body: 'child_b', child: true }, { body: 'fisher', old: true }, 'galabeya', 'town_b', 'elder', 'tourist', 'cyclist', 'town_a', 'owner', 'passerby',
  ];
  const crowd = await Crowd.load({ cast: b.cast, scene: b.scene, camera: b.stage.camera }, {
    network: net, pastimes, bodies,
    count: { 'siwa-morning': 22, 'siwa-afternoon': 24, 'siwa-night': 8 },
    // The square is where the town is in the morning: most begin there, the rest on Market Road and round the spring.
    scatter: { spots: [{ x: 2, z: -27, r: 14, weight: 4 }, { x: -20, z: -2, r: 10, weight: 1 }, { x: 60, z: -2, r: 10, weight: 1 }, { x: 128, z: 98, r: 10, weight: 1 }], share: 0.6 },
    likes: {
      'siwa-morning': { wander: 3, stall: 3, talk: 1, sit: 1, look: 1 },
      'siwa-afternoon': { wander: 2, sit: 3, talk: 2, stall: 1, view: 1, phone: 1 },
      'siwa-night': { wander: 2, sit: 2, talk: 2 },
    },
    talks: { 'siwa-morning': 2, 'siwa-afternoon': 3, 'siwa-night': 1 },
    seed: 91, ground, onRoad, seats,
    free: (x, z, r) => b.world.isFree(x, z, r),
    resolve: (q, r) => { b.world.resolve(q, r); },
    dress: dressFor(wardrobe),
  });
  b.own.add(crowd);
  void Vector3;
  return { crowd, seats, wardrobe };
}
