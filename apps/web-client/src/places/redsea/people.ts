import type { OpenBuild } from '../../open/build';
import type { Wardrobe } from '../../open/clothing';
import type { Look } from '../../open/clothing-outfits';
import { Extras, type ExtraGroup, type ExtraSeat } from '../../open/extras';
import type { SeatBook } from '../../open/seats';
import type { Point } from '../../open/types';
import type { Neighbours } from './balad';
import type { Beach } from './beach';
import { ground, PLAN, SEA_Y } from './plan';

/**
 * The town's people beyond the walking crowd (open/extras): who sits, stands and browses where,
 * by the hour. Morning is the fish market and the quay, the yard at work, old men at their tea;
 * the afternoon is the beach and the pitch; the evening is the busiest, the ahwa full, families
 * along the Mamsha, neighbours out on their benches in El Balad, boys at football.
 *
 * Nobody is put where a story walks or waits: the slip and the bollard on the quay, Baba's table
 * and the terrace's edge, the trestle and the yard gate, the juice stand and the sweet-potato cart,
 * the sea wall and the knot wall, the hut, the sandal's post, the lifeguard's chair, the lagoon.
 */

const MORNING = ['sea-morning'] as const;
const AFTERNOON = ['sea-afternoon'] as const;
const NIGHT = ['sea-night'] as const;

/** Where stories need the ground: no extra stands within `r` of these. */
const KEEP: readonly (Point & { r: number })[] = [
  { x: 57, z: -40, r: 6 }, { x: 57, z: -30, r: 5 }, { x: 43.5, z: -52.6, r: 2.6 }, { x: 44, z: -45, r: 2.5 },
  { x: 52.5, z: 26, r: 4 }, { x: 30, z: 20, r: 3 }, { x: 27, z: 130, r: 5 }, { x: 26, z: 118, r: 4 },
  { x: 29, z: 148, r: 4 }, { x: 66, z: 68, r: 6 }, { x: 70, z: 126, r: 3 }, { x: 84, z: 112, r: 4 },
  { x: -22, z: -116, r: 4 }, { x: -60, z: -116, r: 3 }, { x: -40, z: -93, r: 5 }, { x: 26, z: -108, r: 3 },
];
const kept = (x: number, z: number): boolean => KEEP.some((k) => Math.hypot(x - k.x, z - k.z) < k.r);

/** Bathers in what people here wear to the sea: a swim tunic over leggings, or a top and light trousers. */
const BEACH: readonly (Look | string)[] = [
  'floater', 'friend',
  { body: 'mara', wear: ['headscarf', 'swim-tunic', 'leggings'], colour: { headscarf: 0x7a2f4a, 'swim-tunic': 0x1d3550, leggings: 0x16263a } },
  { body: 'child_a', wear: [], child: true },
];

/** How far out from the beach the water is `depth` deep along the row z (the first x past the shore where it is). */
const outTo = (z: number, depth: number): number => {
  for (let x = 86; x < 140; x += 0.25) if (SEA_Y - ground(x, z) >= depth) return x;
  return 140;
};

export async function buildExtras(b: OpenBuild, o: { wardrobe: Wardrobe; looks: readonly Look[]; seats: SeatBook; neighbours: Neighbours; shore: Pick<Beach, 'parasols' | 'loose'> }): Promise<Extras> {
  // ---- the ahwa's chairs: the extras' share is reserved in the crowd's book, so nobody sits on anybody.
  const ahwa = o.seats.all.filter((s) => s.id.startsWith('ahwa-') && !kept(s.x, s.z));
  const chair = (s: { x: number; z: number; yaw: number }): ExtraSeat => ({ x: s.x, z: s.z, yaw: s.yaw, height: 0.44, kind: 'chair' });
  // Every other chair in the evening (the terrace is full), a third of them in the morning, a few in the afternoon.
  const night = ahwa.filter((_, i) => i % 3 !== 2);
  const morning = ahwa.filter((_, i) => i % 3 === 0).slice(0, 8);
  const afternoon = ahwa.filter((_, i) => i % 3 === 1).slice(0, 6);
  for (const s of new Set([...night, ...morning, ...afternoon])) o.seats.reserve(s.id, true);
  const lane = o.neighbours.seats.filter((s) => !kept(s.x, s.z)).map((s) => ({ ...s, kind: s.kind } as ExtraSeat));
  const laneNight = lane.filter((_, i) => i % 4 !== 3);
  const laneDay = lane.filter((_, i) => i % 2 === 0);
  const talkLane = o.neighbours.talk.filter((t) => !kept(t.x, t.z));
  // The afternoon beach as it is seen from the hut, the waterline and the Mamsha: families in the
  // parasols' shade (on the drawn chairs and on the sand beside them), people standing and talking
  // waist-deep a few metres out, children at the water's edge. (The swimmers keep off the lines Yara
  // swims out on, z 70..80 and 103..114.)
  const shade = o.shore.loose.filter((c) => !kept(c.x, c.z)).map((c): ExtraSeat => ({ x: c.x, z: c.z, yaw: c.yaw, height: 0.44, kind: 'chair' }));
  const families = o.shore.parasols.filter((p) => !kept(p.x - 1.6, p.z)).map((p) => ({ x: p.x - 1.6, z: p.z + 0.4 }));
  const swim = [88, 95, 99, 117, 134, 146, 160, 172].map((z, i) => ({ x: outTo(z, 0.75 + (i % 3) * 0.12), z }));
  const edge = [90, 100, 138, 164].map((z) => ({ x: outTo(z, 0.12), z }));

  const groups: ExtraGroup[] = [
    // ---- morning: fishermen and buyers, the yard, tea
    // Buyers in front of the fish counters (each counter's sellers are the crowd's), and two sellers behind the far ones.
    ...[33.3, 38.8, 44.3].flatMap((x, i) => [
      { kind: 'browse' as const, at: { x: x + 0.3, z: -87.9 }, yaw: Math.PI, n: 3 + (i % 2), beats: MORNING },
      { kind: 'browse' as const, at: { x: x + 0.3, z: -78.9 }, yaw: Math.PI, n: 3 + ((i + 1) % 2), beats: MORNING },
    ]),
    { kind: 'talk', at: { x: 49, z: -62 }, n: 4, r: 1.6, beats: MORNING },
    // Buyers waiting their turn and weighing up the catch in the hall's aisle.
    { kind: 'talk', at: { x: 34.5, z: -84.6 }, n: 3, r: 1.1, beats: MORNING },
    { kind: 'talk', at: { x: 43.2, z: -84.6 }, n: 2, r: 1.0, beats: MORNING },
    { kind: 'talk', at: { x: 50, z: -18 }, n: 3, r: 1.4, beats: MORNING },
    { kind: 'talk', at: { x: 54, z: -92 }, n: 3, r: 1.4, beats: [...MORNING, ...AFTERNOON] },
    // At the hull: two men looking over the work from its east side, one at the shed's bench.
    { kind: 'browse', at: { x: 62.6, z: 21 }, yaw: -Math.PI / 2, n: 2, beats: MORNING },
    { kind: 'browse', at: { x: 40, z: 38 }, yaw: Math.PI, n: 1, beats: MORNING },
    { kind: 'sit', seats: morning.map(chair), n: morning.length, beats: MORNING, sip: 2, block: false },
    // On the plaza after the dawn prayer, men in twos and threes.
    { kind: 'talk', at: { x: 42, z: -112 }, n: 4, r: 1.8, beats: MORNING },
    // The covered lane's shoppers, before the day's heat.
    { kind: 'browse', at: { x: -58, z: -95.9 }, yaw: Math.PI, n: 2, beats: MORNING },
    { kind: 'browse', at: { x: -14, z: -94.1 }, yaw: 0, n: 2, beats: MORNING },
    { kind: 'sit', seats: laneDay, n: Math.min(6, laneDay.length), beats: MORNING, sip: 0.5, block: false },
    { kind: 'stroll', path: [{ x: 26.6, z: -90 }, { x: 26.6, z: -20 }, { x: 26.6, z: 50 }], n: 4, beats: MORNING },

    // ---- afternoon: the beach and the pitch
    { kind: 'beach', at: { x: 52, z: 92 }, yaw: Math.PI / 2, n: 6, r: 5, beats: AFTERNOON, looks: BEACH },
    { kind: 'beach', at: { x: 58, z: 104 }, yaw: Math.PI / 2, n: 5, r: 4, beats: AFTERNOON, looks: BEACH },
    { kind: 'beach', at: { x: 72, z: 150 }, yaw: Math.PI / 2, n: 6, r: 5, beats: AFTERNOON, looks: BEACH },
    { kind: 'beach', at: { x: 66, z: 178 }, yaw: Math.PI / 2, n: 5, r: 5, beats: AFTERNOON, looks: BEACH },
    { kind: 'play', at: { x: 89, z: 142 }, n: 3, beats: AFTERNOON, looks: BEACH },
    { kind: 'play', at: { x: 89, z: 170 }, n: 3, beats: AFTERNOON, looks: BEACH },
    { kind: 'play', at: { x: 46, z: 150 }, n: 6, r: 5, beats: [...AFTERNOON, ...NIGHT] },
    { kind: 'talk', at: { x: 40, z: 136 }, n: 3, r: 1.3, beats: AFTERNOON },
    { kind: 'sit', seats: afternoon.map(chair), n: afternoon.length, beats: AFTERNOON, sip: 2, block: false },
    { kind: 'stroll', path: [{ x: 26.6, z: -40 }, { x: 26.6, z: 40 }, { x: 26.6, z: 110 }], n: 5, beats: AFTERNOON },
    { kind: 'sit', seats: laneDay, n: Math.min(4, laneDay.length), beats: AFTERNOON, sip: 0.5, block: false },
    { kind: 'sit', seats: shade, n: shade.length, beats: AFTERNOON, sip: 1.5, block: false },
    ...families.map((at, i) => ({ kind: 'beach' as const, at, yaw: Math.PI / 2, n: 2 + (i % 3 === 0 ? 1 : 0), r: 1.2, beats: AFTERNOON, ...(i % 2 ? { looks: BEACH } : {}) })),
    ...swim.map((at, i) => ({ kind: 'talk' as const, at, n: 2 + (i % 2), r: 1.1, beats: AFTERNOON, looks: BEACH })),
    ...edge.map((at) => ({ kind: 'play' as const, at, n: 2, r: 1.4, beats: AFTERNOON, looks: BEACH })),
    // The yard after lunch: the men back at the hull, two at its east side, one at the west, two at the bow.
    { kind: 'browse', at: { x: 62.6, z: 17.5 }, yaw: -Math.PI / 2, n: 2, beats: [...MORNING, ...AFTERNOON] },
    { kind: 'browse', at: { x: 53.4, z: 20 }, yaw: Math.PI / 2, n: 1, beats: [...MORNING, ...AFTERNOON] },
    { kind: 'browse', at: { x: 58, z: 30.4 }, yaw: Math.PI, n: 2, beats: AFTERNOON },
    { kind: 'browse', at: { x: 58.5, z: 13.6 }, yaw: 0, n: 2, beats: [...MORNING, ...AFTERNOON] },
    { kind: 'talk', at: { x: 41, z: 29 }, n: 2, r: 0.9, beats: AFTERNOON },
    // The fish market's late buyers: what is left goes cheap.
    { kind: 'browse', at: { x: 39.1, z: -78.9 }, yaw: Math.PI, n: 2, beats: AFTERNOON },
    { kind: 'browse', at: { x: 44.6, z: -87.9 }, yaw: Math.PI, n: 1, beats: AFTERNOON },

    // ---- evening: the busiest
    { kind: 'sit', seats: night.map(chair), n: night.length, beats: NIGHT, sip: 3, block: false },
    // Families walking the Mamsha both ways, in the white light; more of them toward the bulbs by the beach.
    { kind: 'stroll', path: [{ x: 26.4, z: -100 }, { x: 26.4, z: -30 }, { x: 26.4, z: 40 }], n: 6, beats: NIGHT },
    { kind: 'stroll', path: [{ x: 27.6, z: 20 }, { x: 27.6, z: 100 }, { x: 27.6, z: 112 }], n: 5, beats: NIGHT },
    { kind: 'stroll', path: [{ x: 26.2, z: 136 }, { x: 26.2, z: 172 }], n: 4, beats: NIGHT },
    { kind: 'talk', at: { x: 26.8, z: 96 }, n: 4, r: 1.5, beats: NIGHT },
    { kind: 'talk', at: { x: 26.8, z: 58 }, n: 3, r: 1.3, beats: NIGHT },
    { kind: 'talk', at: { x: 27, z: -6 }, n: 4, r: 1.5, beats: NIGHT },
    // The plaza: men after the evening prayer, children running about.
    { kind: 'talk', at: { x: 40, z: -110 }, n: 5, r: 2, beats: NIGHT },
    { kind: 'talk', at: { x: 52, z: -104 }, n: 3, r: 1.4, beats: NIGHT },
    { kind: 'play', at: { x: 46, z: -114 }, n: 3, beats: NIGHT },
    // Families sitting on the sand under the strings of bulbs.
    { kind: 'beach', at: { x: 46, z: 100 }, yaw: Math.PI / 2, n: 6, r: 4, beats: NIGHT },
    { kind: 'beach', at: { x: 44, z: 124 }, yaw: Math.PI / 2, n: 5, r: 4, beats: NIGHT },
    // El Balad: neighbours out on their benches and at their doors.
    { kind: 'sit', seats: laneNight, n: laneNight.length, beats: NIGHT, sip: 1, block: false },
    ...talkLane.map((t) => ({ kind: 'talk' as const, at: t, n: 3, r: 1.1, beats: NIGHT })),
  ];
  // Every group is checked against the story ground once more, so a moved spot never lands on one.
  const safe = groups.filter((g) => !g.at || !kept(g.at.x, g.at.z));
  const extras = await Extras.load(
    { cast: b.cast, kit: b.kit, stage: b.stage, own: b.own, world: b.world, ground, wardrobe: o.wardrobe },
    'redsea', safe, { seed: PLAN.seed + 5, looks: o.looks.slice(0, 8) },
  );
  b.scene.add(extras.object);
  b.own.add(extras);
  return extras;
}
