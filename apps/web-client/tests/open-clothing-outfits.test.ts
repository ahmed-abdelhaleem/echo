import { existsSync } from 'node:fs';
import { Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { Person } from '../src/character/person';
import { GARMENTS, Wardrobe } from '../src/open/clothing';
import { crowd, crowdBodies, dresser, outfit, OUTFITS, type CrowdPlace } from '../src/open/clothing-outfits';
import { Owned } from '../src/open/dispose';
import { styleOf } from '../src/play/cast';
import { PEOPLE, loadClips, loadModel } from './support/body';

const KIT = { texture: async (): Promise<Texture> => new Texture() };
const PLACES: CrowdPlace[] = ['redsea', 'siwa', 'stockholm'];

const triangles = (person: Person): number => {
  let n = 0;
  person.object.traverse((o) => {
    const g = (o as unknown as { isMesh?: boolean; visible: boolean; geometry?: { index: { count: number } | null; attributes: { position: { count: number } } } });
    if (g.isMesh && g.visible && g.geometry) n += (g.geometry.index?.count ?? g.geometry.attributes.position.count) / 3;
  });
  return n;
};

describe('ready-made outfits', () => {
  it('has every named person of the three journeys, each on a body that is shipped, in garments there are', () => {
    for (const name of ['yara', 'yara-swim', 'baba', 'karim', 'omar', 'geddi', 'hamza', 'yahya', 'saga', 'saga-skates', 'yusuf', 'goran', 'ingrid', 'bertil', 'marta', 'sune', 'alva']) expect(OUTFITS, name).toContain(name);
    for (const name of OUTFITS) {
      const look = outfit(name);
      expect(existsSync(`${PEOPLE}${look.body}.glb`), `${name}: ${look.body}`).toBe(true);
      for (const g of look.wear) expect(GARMENTS, `${name}: ${g}`).toContain(g);
    }
    expect(outfit('Saga')).toBe(outfit('saga'));
    expect(() => outfit('nobody')).toThrow(/saga/);
  });

  it('Yara wears the modelled headscarf and tunic repainted, and her swim things are the same cut with nothing made', () => {
    expect(outfit('yara').body).toBe('town_b');
    expect(outfit('yara-swim').body).toBe('town_b');
    expect(outfit('yara-swim').wear).toEqual([]);
    expect(outfit('yara-swim').paint?.length).toBeGreaterThan(2);
  });

  it('Seif is a boy; the baker and the juice seller wear aprons; no shopkeeper stands in a leather jacket', () => {
    expect(outfit('seif').body).toBe('child_b');
    expect(outfit('seif').child).toBe(true);
    expect(outfit('sobhy').wear).toEqual(expect.arrayContaining(['apron', 'cap']));
    expect(outfit('hamdi').wear).toContain('apron');
    expect(outfit('juice-seller')).toEqual(outfit('hamdi'));
    // The bodies modelled in leather (`mara`'s jacket, `town_a`'s work jacket) keep shop only under a robe or a coat.
    for (const name of ['sobhy', 'hamdi', 'juice-seller', 'ramzy', 'mansour', 'goran', 'yusuf']) {
      const l = outfit(name);
      const covered = l.wear.some((g) => g === 'galabeya' || g === 'coat' || g === 'puffer');
      expect(covered || !['mara', 'town_a'].includes(l.body), name).toBe(true);
    }
  });

  it('the trawlerman\'s gloves and sea boots are painted out wherever he is seen ashore', () => {
    for (const place of PLACES) for (const l of crowd(place, 3, 40)) {
      const hands = l.paint?.some((p) => p.on?.includes('hand')) ?? false;
      expect(hands, `${place} ${l.body}`).toBe(l.body === 'town_a');
    }
    expect(outfit('fathy').paint?.some((p) => p.on?.includes('hand'))).toBe(true);
    // Nobody else's hands are ever asked for: a sleeve's dye stays off them (clothing-paint spares a hand's skin).
    for (const name of OUTFITS) if (outfit(name).body !== 'town_a') expect(outfit(name).paint?.some((p) => p.on?.includes('hand')) ?? false, name).toBe(false);
  });

  it('Saga wears a coat, a scarf and a hat; she skates in the same', () => {
    expect(outfit('saga').wear).toEqual(expect.arrayContaining(['coat', 'scarf', 'beanie']));
    expect(outfit('saga-skates').wear).toEqual(expect.arrayContaining(['coat', 'scarf', 'beanie', 'skates']));
    expect(outfit('saga-skates').body).toBe(outfit('saga').body);
  });

  for (const place of PLACES) {
    it(`a ${place} crowd is the same for the same seed, differs between seeds, and is varied`, () => {
      const a = crowd(place, 4, 8);
      expect(crowd(place, 4, 8)).toEqual(a);
      expect(crowd(place, 5, 8)).not.toEqual(a);
      expect(a.length).toBe(8);
      expect(new Set(a.map((l) => l.body)).size).toBeGreaterThanOrEqual(place === 'siwa' ? 4 : 5);
      // Nobody stands next to their double.
      for (let i = 1; i < a.length; i++) expect(JSON.stringify(a[i]), `${place} ${i}`).not.toBe(JSON.stringify(a[i - 1]));
      for (const l of a) {
        expect(existsSync(`${PEOPLE}${l.body}.glb`), l.body).toBe(true);
        for (const g of l.wear) expect(GARMENTS).toContain(g);
      }
      expect(crowdBodies(place, 4, 8).map((b) => b.body)).toEqual(a.map((l) => l.body));
    });
  }

  it('a winter crowd is dressed for winter and a Siwan one mostly robed', () => {
    const winter = crowd('stockholm', 9, 24);
    expect(winter.every((l) => l.wear.includes('coat') || l.wear.includes('puffer'))).toBe(true);
    expect(winter.filter((l) => l.wear.includes('scarf')).length).toBeGreaterThan(8);
    // Hats only where they fit: never over a modelled cap or hood, or a ponytail they cannot cover.
    for (const l of winter) if (['teen', 'town_c', 'town_b', 'mara', 'amira'].includes(l.body)) expect(l.wear.some((g) => g.includes('beanie')), l.body).toBe(false);
    const siwa = crowd('siwa', 9, 24);
    expect(siwa.filter((l) => l.body === 'galabeya' || l.wear.includes('galabeya')).length).toBeGreaterThan(12);
    expect(siwa.some((l) => l.body === 'town_b')).toBe(false);
  });

  it('every look of every crowd costs one more mesh and under 1.4 times its plain body', async () => {
    const own = new Owned();
    const w = new Wardrobe(KIT, own);
    const seen = new Set<string>();
    for (const place of PLACES) for (const look of crowd(place, 2, 10)) {
      const key = `${look.body}|${[...look.wear].sort().join()}|${look.cut ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const person = new Person(await loadModel(look.body), loadClips(), styleOf(look.body));
      const plain = triangles(person);
      const d = w.dressNow(person, look);
      expect(d.pieces.length, key).toBeLessThanOrEqual(1);
      expect(triangles(person) / plain, key).toBeLessThanOrEqual(1.4);
    }
    own.dispose();
  }, 120_000);

  it('a crowd dresses each person it makes in the look meant for that body', async () => {
    const looks = crowd('stockholm', 3, 4);
    const own = new Owned();
    const w = new Wardrobe(KIT, own);
    const dress = dresser(w, looks);
    for (const look of looks) {
      const person = new Person(await loadModel(look.body), loadClips(), styleOf(look.body));
      const plain = triangles(person);
      dress(person);
      expect(triangles(person), look.body).not.toBe(plain);
    }
    own.dispose();
  }, 60_000);
});

describe('faces in the crowd', () => {
  it('no named man is on the robed man\'s body, and the robed men of a town are many faces', () => {
    for (const name of OUTFITS) expect(outfit(name).body, name).not.toBe('galabeya');
    for (const place of ['redsea', 'siwa'] as const) {
      const robed = crowd(place, 3, 40).filter((l) => l.wear.includes('galabeya') || l.body === 'galabeya');
      expect(new Set(robed.map((l) => l.body)).size, place).toBeGreaterThanOrEqual(5);
      expect(robed.filter((l) => l.body === 'galabeya').length / robed.length, place).toBeLessThan(0.25);
    }
    // Veiled women of more than one face in the Red Sea town.
    const veiled = crowd('redsea', 3, 40).filter((l) => l.body === 'town_b' || l.wear.includes('headscarf'));
    expect(new Set(veiled.map((l) => l.body)).size).toBeGreaterThanOrEqual(2);
  });
});

