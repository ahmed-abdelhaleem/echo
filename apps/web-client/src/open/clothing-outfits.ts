import type { Person } from '../character/person';
import { seeded } from '../world/models';
import type { Garment, Outfit } from './clothing';
import type { Paint } from './clothing-paint';

/*
 * Ready-made people: which body and which outfit for every named person of the three
 * journeys (design.md), and dressed crowds for a Red Sea town, a Siwan town and a winter city.
 *
 *   const look = outfit('saga');                     // { body: 'volunteer', wear: [...], colour, paint }
 *   const person = await cast.person(look.body);
 *   const dressed = await wardrobe.dress(person, look);
 *
 *   crowd('stockholm', seed, 12)                     // twelve looks, varied from the seed
 *
 * Two rules decide every choice here. What a body already wears well is kept and repainted
 * (a real headscarf and tunic, real jackets, the real robe): it costs nothing to draw and no
 * code-made cloth matches it. Garments are made only where nothing modelled exists: winter
 * coats, puffer jackets, scarves, hats, mittens, a robe on an old man's body, skates, a mask.
 * Hats go on short hair or over hair they can cover; a body with a modelled cap or hood keeps it.
 * Veiled women are mostly the body that has a modelled headscarf (`town_b`), in several dyes, and
 * some of other faces in the made `headscarf` over their own long-sleeved tops. Robed men are
 * several bodies in the made robe: the robed man's own body (`galabeya`) is one face and has no
 * back to its head (a cap or turban on it brings cut hair to close it), so it is seen rarely.
 */

/** A body and what it wears. An `Outfit` with the body it is for: pass it to `Wardrobe.dress` as it is. */
export interface Look extends Outfit {
  body: string;
  /** Children and old people, for a crowd's gait. */
  child?: boolean;
  old?: boolean;
}

const top = (to: number, skin = false): Paint => ({ on: ['torso', 'arm'], to, skin });
const legs = (to: number, skin = false): Paint => ({ on: ['leg'], to, skin, contrast: 0.55 });
/** A T-shirt on bare arms: only the chest's island, so no skin is dyed. */
const tee = (to: number): Paint => ({ on: ['torso'], to, skin: true });
/** A printed T-shirt whose own colour is warm (an orange one reads as skin to `tee`, and came out in blotches): the whole chest island. */
const shirt = (to: number): Paint => ({ on: ['torso'], to });
const shoes = (to: number): Paint => ({ on: ['foot'], to });
/** The modelled headscarf of `town_b`, and its tunic and trousers. */
const veil = (to: number): Paint => ({ part: 'head', to, only: 'white' });
const robe = (to: number): Paint => ({ on: ['torso', 'arm', 'leg'], to });

/**
 * `town_a` is modelled in green rubber gloves and yellow sea boots: a man off a trawler. Anywhere
 * else his gloves are painted as hands and his boots as dark shoes.
 */
const ASHORE: readonly Paint[] = [{ on: ['hand'], to: 0xb08462, contrast: 0.6 }, { on: ['foot'], to: 0x3a2e26, contrast: 0.7 }];
const ashore = (l: Look): Look => (l.body === 'town_a' ? { ...l, paint: [...(l.paint ?? []), ...ASHORE] } : l);

const look = (body: string, wear: readonly Garment[] = [], colour: Outfit['colour'] = {}, paint: readonly Paint[] = [], more: Partial<Look> = {}): Look => ({ body, wear, colour, paint, ...more });

const NAVY = 0x27324a;
/** A darker shade of a colour, for a scarf's end bands. */
const shade = (c: number): number => (((c >> 16) * 0.72) << 16) | ((((c >> 8) & 255) * 0.72) << 8) | ((c & 255) * 0.72);
/** A plain shawl: the scarf's ends in its own colour, not banded. */
const shawled = (l: Look): Look => ({ ...l, trim: { ...l.trim, scarf: l.colour?.scarf } });


const NAMED: Readonly<Record<string, Look>> = {
  // ---- Marsa Sadaf
  yara: look('town_b', [], {}, [veil(0xd9a7a0), top(0x2f6f73), legs(0x2b3440), shoes(0x6a4a3a)]),
  // Her swim things, in the same cut: the tunic and trousers in dark swim cloth, the scarf tied close in the same.
  'yara-swim': look('town_b', [], {}, [veil(0x1d3550), top(0x1d3550), legs(0x16263a), shoes(0x16263a)]),
  'yara-dive': look('town_b', ['mask'], {}, [veil(0x1d3550), top(0x1d3550), legs(0x16263a), shoes(0x16263a)]),
  baba: look('fisher', ['cap'], { cap: 0xe8e2d2 }, [top(0x6d7f8a), legs(0x4a443c)], { old: true }),
  karim: look('passerby', [], {}, [top(0x3f5146), legs(0x2e3440)]),
  fathy: ashore(look('town_a', ['galabeya', 'turban'], { galabeya: 0x6f7f8c, turban: 0xf1ede4 })),
  sayed: look('owner', [], {}, [top(0x8a3b2e), legs(0x3a4250)]),
  gaber: look('visitor', ['galabeya', 'turban'], { galabeya: 0x8c8679, turban: 0xe9e4d8 }, [], { old: true }),
  ramzy: look('berk', [], {}, [top(0x5d6b4f), legs(0x4b4640)], { old: true }),
  mina: look('passerby', [], {}, [top(0xdad6cc), legs(0x22262c)]),
  mahmoud: look('owner', [], {}, [top(0xdad6cc), legs(0x22262c)]),
  // Seif is ten: a boy's body, his own shirt in a washed blue.
  seif: look('child_b', [], {}, [shirt(0x4a6a8a)], { child: true }),
  // Amm Sobhy the baker: a pale robe with the sleeves' worth of flour on it, a white cap, a white apron.
  sobhy: look('berk', ['galabeya', 'cap', 'apron'], { galabeya: 0x9aa3a8, cap: 0xf4f1ea, apron: 0xf4f1ea }, [], { old: true }),
  // Hamdi at the juice stand: shirt sleeves, and a striped apron's plain cousin in red.
  hamdi: look('cyclist', ['apron'], { apron: 0x8a2f2a }, [tee(0xe6e0d2), legs(0x2e3440, true)]),
  'juice-seller': look('cyclist', ['apron'], { apron: 0x8a2f2a }, [tee(0xe6e0d2), legs(0x2e3440, true)]),
  // ---- Siwa
  omar: look('teen', [], {}, [top(0x8a7a5c), legs(0x3d4452)]),
  geddi: shawled(look('visitor', ['galabeya', 'turban', 'scarf'], { galabeya: 0xe4dfd2, turban: 0xf1ede4, scarf: 0x8b8473 }, [], { old: true })),
  yahya: look('child_b', ['galabeya'], { galabeya: 0xcfd6d8 }, [], { child: true }),
  hamza: look('child_b', ['galabeya', 'cap'], { galabeya: 0x7d7466, cap: 0xe8e2d2 }, [], { child: true }),
  mansour: look('fisher', ['galabeya', 'cap'], { galabeya: 0xe4dfd2, cap: 0xf1ede4 }),
  abdelrahman: look('passerby', [], {}, [top(0x5a5148), legs(0x3a3a3e)]),
  suleiman: look('berk', ['galabeya', 'turban'], { galabeya: 0x5f5a52, turban: 0xe9e4d8 }, [], { old: true }),
  idris: look('owner', ['galabeya', 'turban'], { galabeya: 0x7d6b55, turban: 0xd9d2c2 }),
  dina: look('mara', [], {}, [top(0x7a4a5a), legs(0x2f3a4a)]),
  jonas: look('cyclist', [], {}, [tee(0x4f6a55)]),
  leila: look('amira', ['scarf'], { scarf: 0xc27a2a }, [tee(0x3a4a66)]),
  // Abu Bakr, Hagg Idris's neighbour across the channel: an older man in a brown galabeya and a white cap.
  abubakr: ashore(look('town_a', ['galabeya', 'cap'], { galabeya: 0x8a8070, cap: 0xebe6da }, [], { old: true })),
  // Amm Saleh, the salt works' foreman: a work galabeya gone grey with salt, a white cap.
  saleh: look('owner', ['galabeya', 'cap'], { galabeya: 0x9a9384, cap: 0xf1ede4 }),
  // The visitor floating in the third pool: bathing clothes, a teal swim tunic over dark leggings, never jeans.
  floater: look('tourist', ['swim-tunic', 'leggings'], { 'swim-tunic': 0x2a6f8a, leggings: 0x1d2a3a }),
  // Her friend on the edge, dressed for the sun: a pale top and light trousers.
  friend: look('volunteer', [], {}, [top(0xe7e0d0), legs(0x9a9080)]),
  // ---- Stockholm
  saga: look('volunteer', ['coat', 'scarf', 'beanie', 'mittens'], { coat: 0x2f4a40, scarf: 0xc9a13b, beanie: 0xd8cfbd, mittens: 0xc9a13b }, [legs(0x2a2f3a), shoes(0x3a2a22)]),
  'saga-skates': look('volunteer', ['coat', 'scarf', 'beanie', 'mittens', 'skates'], { coat: 0x2f4a40, scarf: 0xc9a13b, beanie: 0xd8cfbd, mittens: 0xc9a13b }, [legs(0x2a2f3a)]),
  aunt: look('noor', ['coat', 'scarf', 'beanie'], { coat: 0x6a3038, scarf: 0xd8cfbd, beanie: 0x3a3a3c }, [legs(0x26282e)]),
  goran: look('fisher', ['puffer', 'beanie', 'mittens'], { puffer: 0x2b3446, beanie: 0xa8332d, mittens: 0x2b2b2e }, [legs(0x3a3530)], { old: true }),
  yusuf: look('owner', ['puffer', 'beanie', 'scarf'], { puffer: 0x8a6f2f, beanie: 0x2b2b2e, scarf: 0x7a8a99 }, [legs(0x2a2f3a)]),
  bertil: look('berk', ['coat', 'scarf', 'beanie'], { coat: 0x5b4a3a, scarf: 0x3f6b4f, beanie: 0x4b4f58 }, [legs(0x3a3a3e)], { old: true }),
  marta: look('elder', ['coat', 'scarf', 'bobble-beanie', 'mittens'], { coat: 0x5a2a3e, scarf: 0xd8cfbd, 'bobble-beanie': 0x7a8a99, mittens: 0x2b2b2e }, [legs(0x33363c)], { old: true }),
  sune: look('visitor', ['coat', 'scarf', 'beanie', 'mittens'], { coat: 0x3a3a3c, scarf: 0x6a3d5f, beanie: 0x2b3446, mittens: 0x3a2a22 }, [], { old: true }),
  alva: look('tourist', ['puffer', 'bobble-beanie', 'mittens', 'skates'], { puffer: 0xb8bcc2, 'bobble-beanie': 0xa8332d, mittens: 0xa8332d }, [legs(0x2f3a55)]),
  ingrid: look('mara', ['coat', 'scarf', 'mittens'], { coat: 0x8a6f4d, scarf: 0x2c4f72, mittens: 0x2c4f72 }, [legs(0x2a2c33)]),
  'queue-child': look('child_a', ['puffer', 'bobble-beanie', 'mittens'], { puffer: 0xc9572f, 'bobble-beanie': 0x2c4f72, mittens: 0x2c4f72 }, [], { child: true }),
  'queue-parent': look('passerby', ['coat', 'scarf'], { coat: NAVY, scarf: 0x8a8f96 }, [legs(0x2a2c33)]),
};

/** Every named person there is an outfit for. */
export const OUTFITS: readonly string[] = Object.keys(NAMED);

/** The body and outfit of a named person. Throws, listing the names, for one it does not know. */
export function outfit(name: string): Look {
  const found = NAMED[name.toLowerCase()];
  if (!found) throw new Error(`No outfit for "${name}". There are: ${OUTFITS.join(', ')}`);
  return found;
}

export type CrowdPlace = 'redsea' | 'siwa' | 'stockholm';

const ROBES = [0xe9e4d8, 0xd9d2c0, 0xb9b3a6, 0x8c8679, 0x6f7f8c, 0x5f5a52, 0x7d6b55, 0x4b5a4a, 0x3d4a5c];
const SHIRTS = [0xdad6cc, 0x6d7f8a, 0x8a3b2e, 0x3f5146, 0x5a5148, 0x8a7a5c, 0x34506a, 0x7a4a5a, 0xb9a06a];
const TROUSERS = [0x22262c, 0x2e3440, 0x4a443c, 0x3d4452, 0x4b4640, 0x5a5148];
const VEILS: [number, number][] = [[0xd9a7a0, 0x2f6f73], [0xe6dcc6, 0x6a3d5f], [0x2b2b2e, 0x2b2b2e], [0x9fb3c8, 0x34506a], [0xc9a13b, 0x4a443c], [0x7a4a5a, 0x8c8679], [0xdfe3e6, 0x5a6a5c]];
const COATS = [NAVY, 0x3a3a3c, 0x4a3b33, 0x5b4a3a, 0x8a6f4d, 0x2f4034, 0x5a2a2e, 0x6b6f76];
const PUFFERS = [0x1d1f24, 0x2f4a3c, 0x27405e, 0x8a2b2b, 0xb8924a, 0x4b4f58, 0x6a4a6e, 0xb8bcc2];
const KNITS = [0xa8332d, 0x2c4f72, 0xd8cfbd, 0x3f6b4f, 0xc27a2a, 0x6a3d5f, 0x2b2b2e, 0x7a8a99];

/** Who is seen in each place, and how often: a body, and a way of dressing it. */
type Maker = (pick: <T>(from: readonly T[]) => T, chance: (p: number) => boolean) => Look;

const robed = (body: string, old = false): Maker => (pick, chance) => {
  const head: Garment = chance(old ? 0.75 : 0.4) ? 'turban' : 'cap';
  const colour = pick(ROBES);
  return body === 'galabeya'
    ? look(body, [head], { [head]: pick([0xf1ede4, 0xe9e4d8, 0xd9d2c2]) }, colour === ROBES[0] ? [] : [robe(colour)])
    : shawled(look(body, chance(0.3) ? ['galabeya', head, 'scarf'] : ['galabeya', head], { galabeya: colour, [head]: pick([0xf1ede4, 0xe9e4d8, 0xd9d2c2]), scarf: pick([0x8b8473, 0x5f5a52, 0xd9d2c0]) }, [], { old }));
};
const shirted = (body: string, skin: boolean | 'print' = false, more: Partial<Look> = {}): Maker => (pick) => look(body, [], {}, skin === 'print' ? [shirt(pick(SHIRTS))] : skin ? [tee(pick(SHIRTS))] : [top(pick(SHIRTS)), legs(pick(TROUSERS))], more);
const veiled: Maker = (pick) => { const [v, t] = pick(VEILS); return look('town_b', [], {}, [veil(v), top(t), legs(pick(TROUSERS))]); };
const asIs = (body: string, more: Partial<Look> = {}): Maker => () => look(body, [], {}, [], more);
/** A woman of another face in the made headscarf over her own long-sleeved top, its colours dyed. */
const scarved = (body: string): Maker => (pick) => { const [v, t] = pick(VEILS); return look(body, ['headscarf'], { headscarf: v }, [top(t), legs(pick(TROUSERS))]); };

/** Winter: a coat or a puffer, and whatever of hat, scarf and mittens the body can take. */
const wintry = (body: string, o: { hat?: boolean; coat?: number; more?: Partial<Look> } = {}): Maker => (pick, chance) => {
  const coat: Garment = chance(o.coat ?? 0.5) ? 'coat' : 'puffer';
  const wear: Garment[] = [coat];
  const knit = pick(KNITS);
  if (o.hat !== false && chance(0.8)) wear.push(chance(0.3) ? 'bobble-beanie' : 'beanie');
  if (chance(0.7)) wear.push('scarf');
  if (chance(0.6)) wear.push('mittens');
  const cut = chance(0.3) ? (coat === 'coat' ? 'short' : 'long') : undefined;
  const scarfColour = chance(0.5) ? knit : pick(KNITS);
  return look(body, wear, { [coat]: pick(coat === 'coat' ? COATS : PUFFERS), beanie: knit, 'bobble-beanie': knit, scarf: scarfColour, mittens: chance(0.5) ? knit : 0x2b2b2e }, chance(0.4) ? [legs(pick(TROUSERS))] : [], { ...o.more, cut, trim: { scarf: chance(0.35) ? pick(KNITS) : shade(scarfColour), 'bobble-beanie': chance(0.5) ? 0xe8e0d0 : shade(knit) } });
};

const CROWDS: Readonly<Record<CrowdPlace, readonly [number, Maker][]>> = {
  // A working town: men in robes and in shirts, women in headscarves and without, children, a few visitors.
  redsea: [
    [1.2, robed('town_a')], [1, robed('town_c')], [0.8, robed('fisher', true)], [0.6, robed('owner')], [0.5, robed('galabeya')],
    [1, robed('visitor', true)], [1, robed('berk', true)],
    [2, veiled], [0.8, scarved('mara')], [0.8, scarved('noor')], [1, shirted('passerby')], [1, shirted('owner')], [1, shirted('teen')], [1, shirted('fisher', false, { old: true })],
    [1, shirted('town_a', false, { old: true })], [1, shirted('child_b', 'print', { child: true })], [1, asIs('child_a', { child: true })],
    [1, shirted('elder', false, { old: true })], [1, shirted('mara')], [0.6, shirted('tourist', true)], [0.6, shirted('cyclist', true)], [0.5, asIs('busker')],
  ],
  // Mostly men, mostly in robes; boys; a few visitors. Siwan women are not shown (design 2).
  siwa: [
    [1.5, robed('town_a')], [1.2, robed('town_c')], [0.8, robed('teen')], [0.8, robed('galabeya')], [1.5, robed('visitor', true)], [1.5, robed('berk', true)], [1, robed('fisher', true)], [1, robed('owner')], [1, robed('passerby')],
    [1, robed('child_b')], [1, shirted('teen')], [0.8, shirted('town_a', false, { old: true })], [0.7, shirted('child_b', 'print', { child: true })],
    [0.5, shirted('mara')], [0.4, shirted('cyclist', true)], [0.4, shirted('tourist', true)],
  ],
  stockholm: [
    [1.2, wintry('volunteer')], [1.2, wintry('tourist')], [1, wintry('noor')], [1, wintry('elder', { coat: 0.8, more: { old: true } })], [1, wintry('mara', { hat: false, coat: 0.7 })],
    [1, wintry('amira', { hat: false })], [1, wintry('berk', { coat: 0.7, more: { old: true } })], [1, wintry('visitor', { coat: 0.8, more: { old: true } })], [1, wintry('fisher', { more: { old: true } })],
    [1, wintry('passerby')], [1, wintry('owner')], [1, wintry('cyclist')], [0.8, wintry('teen', { hat: false, coat: 0 })], [0.8, wintry('town_a', { coat: 0.3, more: { old: true } })],
    [0.8, wintry('child_a', { coat: 0, more: { child: true } })], [0.8, wintry('child_b', { coat: 0, more: { child: true } })], [0.5, wintry('town_c', { hat: false, coat: 0 })], [0.4, wintry('town_b', { hat: false, coat: 1 })],
  ],
};

/**
 * `count` looks for a place's crowd, the same for the same seed. Bodies come in proportion to
 * how often each is seen there and none twice running; colours are drawn per person.
 */
export function crowd(place: CrowdPlace, seed: number, count = 8): Look[] {
  const rand = seeded(seed * 7919 + place.length * 131 + 3);
  // Nothing is picked twice from one list until the whole list has been out.
  const bags = new Map<readonly unknown[], unknown[]>();
  const pick = <T>(from: readonly T[]): T => {
    let bag = bags.get(from) as T[] | undefined;
    if (!bag?.length) bags.set(from, bag = [...from]);
    return bag.splice(Math.floor(rand() * bag.length) % bag.length, 1)[0];
  };
  const chance = (p: number): boolean => rand() < p;
  const table = CROWDS[place];
  const out: Look[] = [];
  const used = new Map<Maker, number>();
  let last: Maker | null = null;
  for (let i = 0; i < count; i++) {
    // Whoever has been seen least, for their share, comes next: variety first, chance second.
    let best: Maker = table[0][1];
    let most = -Infinity;
    for (const [share, maker] of table) {
      if (maker === last) continue;
      const score = share / ((used.get(maker) ?? 0) + 1) * (0.6 + rand() * 0.8);
      if (score > most) { most = score; best = maker; }
    }
    used.set(best, (used.get(best) ?? 0) + 1);
    last = best;
    out.push(ashore(best(pick, chance)));
  }
  return out;
}

/** The bodies a place's crowd is drawn from, for `CrowdSpec.bodies`. */
export function crowdBodies(place: CrowdPlace, seed: number, count = 8): { body: string; child?: boolean; old?: boolean }[] {
  return crowd(place, seed, count).map((l) => ({ body: l.body, child: l.child, old: l.old }));
}



/**
 * For `CrowdSpec.dress`: each person the crowd makes gets the first look not yet given out
 * that is for their body. Use with `bodies: crowdBodies(...)` from the same place, seed and count.
 */
export function dresser(wardrobe: { dressNow(person: Person, outfit: Outfit): unknown }, looks: readonly Look[]): (person: Person) => void {
  const left = [...looks];
  return (person) => {
    const i = left.findIndex((l) => l.body === person.model.name);
    if (i < 0) return;
    wardrobe.dressNow(person, left.splice(i, 1)[0]);
  };
}
