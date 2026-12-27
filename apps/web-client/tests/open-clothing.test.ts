import { Box3, Matrix4, Texture, Vector3, type BufferAttribute, type SkinnedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { Person } from '../src/character/person';
import { Owned } from '../src/open/dispose';
import { GARMENTS, Wardrobe, pokeThrough, standOff, type Garment } from '../src/open/clothing';
import { loadClips, loadModel } from './support/body';

// No kit in node: a blank texture stands in for every fabric map.
const KIT = { texture: async (): Promise<Texture> => new Texture() };

type Pose = 'walk' | 'sit' | 'reach';

/** Put a person in a pose the way the clothing lab does, then let it settle for 40 frames. */
function pose(person: Person, p: Pose): void {
  if (p === 'walk') person.speed = 1.25;
  if (p === 'sit') person.seat = { hip: new Vector3(0, 0.5, 0), yaw: person.yaw, fade: 0.01 };
  if (p === 'reach') {
    for (const [side, s] of [['L', 1], ['R', -1]] as const) {
      person.arms[side].palm.copy(new Matrix4().setPosition(0.16 * s, 0.85, 0.42));
      person.arms[side].weight = 1;
    }
    person.lean = 0.35;
  }
  for (let i = 0; i < 40; i++) person.update(1 / 30);
}

async function dressed(body: string, style: 'f' | 'm', wear: Garment[]) {
  const person = new Person(await loadModel(body), loadClips(), style);
  const own = new Owned();
  const d = await new Wardrobe(KIT, own).dress(person, { wear });
  return { person, d, own };
}

// The skin-tight shells: these must hug the body in every pose. Robes, coats and puffers hang
// or stand off by design and are checked for poke-through instead.
const TIGHT: [string, 'f' | 'm', Garment[]][] = [
  ['mara', 'f', ['leggings', 'mittens']],
  ['child_a', 'f', ['leggings', 'skates']],
  ['teen', 'm', ['leggings', 'mittens']],
];

describe('clothing', () => {
  it('lists every garment once', () => {
    expect(new Set(GARMENTS).size).toBe(GARMENTS.length);
    expect(GARMENTS.length).toBe(17);
  });

  for (const [body, style, wear] of TIGHT) {
    for (const p of ['walk', 'sit', 'reach'] as const) {
      it(`${wear.join('+')} on ${body} stays within 3 cm of the body when ${p === 'sit' ? 'sitting' : p + 'ing'}`, async () => {
        const { person, d, own } = await dressed(body, style, wear);
        pose(person, p);
        for (const g of wear) {
          const s = standOff(person, d, g);
          expect(s.count, g).toBeGreaterThan(50);
          expect(s.p95, g).toBeLessThan(0.03);
          expect(s.worst, g).toBeLessThan(0.05);
        }
        own.dispose();
      }, 60_000);
    }
  }

  it('the swim tunic keeps to the body through walk, sit and reach', async () => {
    const { person, d, own } = await dressed('mara', 'f', ['swim-tunic', 'leggings', 'swim-cap']);
    for (const p of ['walk', 'sit', 'reach'] as const) {
      pose(person, p);
      const s = standOff(person, d, 'swim-tunic');
      // Half the tunic is a short skirt, which stands off; its body hugs.
      expect(s.median, p).toBeLessThan(0.03);
      expect(s.worst, p).toBeLessThan(0.2);
    }
    own.dispose();
  }, 60_000);

  it('a galabeya and turban hide the body: little pokes through at walk, sit and reach', async () => {
    const { person, d, own } = await dressed('teen', 'm', ['galabeya', 'turban']);
    for (const p of ['walk', 'sit', 'reach'] as const) {
      pose(person, p);
      const poke = pokeThrough(person, d);
      // What the robe hides outright cannot poke through; what is still drawn at its edges is measured.
      expect(poke.checked + poke.hidden, p).toBeGreaterThan(200);
      expect(poke.hidden, p).toBeGreaterThan(500);
      // As before, the share of covered vertices that poke through; those hidden outright are covered and cannot.
      expect(poke.count / (poke.checked + poke.hidden), p).toBeLessThan(0.05);
      expect(poke.count, p).toBeLessThan(10);
    }
    own.dispose();
  }, 60_000);

  it('dressing twice gives the same garments, and remove takes them off', async () => {
    const person = new Person(await loadModel('mara'), loadClips(), 'f');
    const own = new Owned();
    const w = new Wardrobe(KIT, own);
    const a = await w.dress(person, { wear: ['coat', 'scarf', 'beanie'] });
    expect(a.pieces.length).toBe(1);
    const counts = a.pieces.map((o) => (o as unknown as { geometry: { attributes: { position: { count: number } } } }).geometry.attributes.position.count);
    a.remove();
    expect(a.pieces.every((o) => o.parent === null)).toBe(true);
    const b = await w.dress(person, { wear: ['coat', 'scarf', 'beanie'] });
    expect(b.pieces.map((o) => (o as unknown as { geometry: { attributes: { position: { count: number } } } }).geometry.attributes.position.count)).toEqual(counts);
    own.dispose();
  }, 60_000);
});

describe('dressing somebody who is already about', () => {
  it('fits a body that has been placed and has moved exactly as it fits one fresh from the cast', async () => {
    // three rewrites a skinned mesh's inverse bind matrix from its world matrix every frame;
    // reading the body through it measured a moved body from the wrong place and found no skin.
    const fresh = await dressed('teen', 'm', ['swim-tunic', 'leggings']);
    const person = new Person(await loadModel('teen'), loadClips(), 'm');
    person.place(-20, -20, 1.2);
    for (let i = 0; i < 5; i++) person.update(1 / 60);
    const own = new Owned();
    const d = await new Wardrobe(KIT, own).dress(person, { wear: ['swim-tunic', 'leggings'] });
    const count = (pieces: readonly { traverse(fn: (o: unknown) => void): void }[]): number[] => {
      const out: number[] = [];
      for (const p of pieces) p.traverse((o) => { const g = (o as { geometry?: { attributes: { position: { count: number } } } }).geometry; if (g) out.push(g.attributes.position.count); });
      return out;
    };
    expect(count(d.pieces)).toEqual(count(fresh.d.pieces));
    expect(count(d.pieces).length).toBeGreaterThan(0);
    own.dispose();
    fresh.own.dispose();
  });
});

/** Triangles of everything a person is drawn with. */
function triangles(person: Person): number {
  let n = 0;
  person.object.traverse((o) => {
    const g = (o as unknown as { isMesh?: boolean; visible: boolean; geometry?: { index: { count: number } | null; attributes: { position: { count: number } } } });
    if (g.isMesh && g.visible && g.geometry) n += (g.geometry.index?.count ?? g.geometry.attributes.position.count) / 3;
  });
  return n;
}

describe('made garments', () => {
  it('a full winter outfit is one more mesh, and under 1.4 times the plain body', async () => {
    for (const body of ['volunteer', 'owner', 'berk', 'child_a'] as const) {
      const person = new Person(await loadModel(body), loadClips(), body === 'owner' || body === 'berk' ? 'm' : 'f');
      const plain = triangles(person);
      const own = new Owned();
      const d = await new Wardrobe(KIT, own).dress(person, { wear: ['puffer', 'scarf', 'bobble-beanie', 'mittens'] });
      expect(d.pieces.length, body).toBe(1);
      expect(triangles(person) / plain, body).toBeLessThan(1.4);
      d.remove();
      expect(triangles(person), body).toBe(plain);
      own.dispose();
    }
  }, 60_000);

  it('a coat hides what is under it: the body there is not drawn at all, and little is left to poke through at its edges', async () => {
    const { person, d, own } = await dressed('mara', 'f', ['coat', 'scarf']);
    for (const p of ['walk', 'sit', 'reach'] as const) {
      pose(person, p);
      const poke = pokeThrough(person, d);
      expect(poke.hidden, p).toBeGreaterThan(800);
      expect(poke.count, p).toBeLessThan(12);
    }
    own.dispose();
  }, 60_000);

  it('a coat and a robe go with the body: their cloth stays near it through walk, sit and reach', async () => {
    for (const [body, style, g] of [['mara', 'f', 'coat'], ['visitor', 'm', 'galabeya'], ['teen', 'm', 'puffer']] as const) {
      const { person, d, own } = await dressed(body, style, [g]);
      const still = standOff(person, d, g);
      for (const p of ['walk', 'sit', 'reach'] as const) {
        pose(person, p);
        const s = standOff(person, d, g);
        // The cloth hangs clear of the body by design; it must not be left behind when the body moves.
        expect(s.median, `${g} ${p}`).toBeLessThan(still.median + 0.03);
        expect(s.p95, `${g} ${p}`).toBeLessThan(0.16);
      }
      own.dispose();
    }
  }, 60_000);

  it('an apron lies on the front of what is under it and goes with the body, over a shirt and over a robe', async () => {
    // Over a robe: measured against the body the robe covers, it stays as near through a stride and a reach.
    const robed = await dressed('berk', 'm', ['galabeya', 'apron']);
    expect(robed.d.pieces.length).toBe(1);
    const still = standOff(robed.person, robed.d, 'apron');
    expect(still.count).toBeGreaterThan(200);
    expect(still.median).toBeLessThan(0.09);
    for (const p of ['walk', 'reach'] as const) {
      pose(robed.person, p);
      const s = standOff(robed.person, robed.d, 'apron');
      expect(s.median, p).toBeLessThan(still.median + 0.03);
      expect(s.p95, p).toBeLessThan(0.2);
    }
    robed.own.dispose();
    // Over a shirt it hides nothing of the body, is one more mesh, and is in front of him from chest to above the knee.
    const { person, d, own } = await dressed('cyclist', 'm', ['apron']);
    expect(d.pieces.length).toBe(1);
    const mesh = d.pieces[0] as SkinnedMesh;
    const box = new Box3().setFromBufferAttribute(mesh.geometry.attributes.position as BufferAttribute);
    // Bind space: z up, -y forward. Chest to above the knee, and no wider than the hips and the ties round them.
    expect(box.max.z).toBeGreaterThan(1.2);
    expect(box.max.z).toBeLessThan(1.6);
    expect(box.min.z).toBeGreaterThan(0.45);
    expect(box.min.z).toBeLessThan(0.75);
    expect(box.max.x - box.min.x).toBeLessThan(0.5);
    for (const part of d.covered.values()) expect(Math.max(...part)).toBe(0);
    pose(person, 'walk');
    expect(mesh.geometry.attributes.position.count).toBeGreaterThan(300);
    own.dispose();
  }, 60_000);

  it('a scarf sits on the collar and the chest, and stays there', async () => {
    const { person, d, own } = await dressed('volunteer', 'f', ['coat', 'scarf']);
    for (const p of ['walk', 'sit', 'reach'] as const) {
      pose(person, p);
      const s = standOff(person, d, 'scarf');
      expect(s.count, p).toBeGreaterThan(200);
      // Over a coat's collar, a few centimetres off the body under it; never floating a hand's width away.
      expect(s.median, p).toBeLessThan(0.05);
      expect(s.worst, p).toBeLessThan(0.11);
    }
    own.dispose();
  }, 60_000);

  it('a second person of the same body is dressed as the first, whatever the first has on', async () => {
    const own = new Owned();
    const w = new Wardrobe(KIT, own);
    const model = await loadModel('volunteer');
    const a = new Person(model, loadClips(), 'f');
    // As the cast does it: two people from the one cached model, sharing its geometry.
    const b = new Person(model, loadClips(), 'f');
    const da = await w.dress(a, { wear: ['coat'] });
    const db = await w.dress(b, { wear: ['puffer', 'beanie'] });
    expect(pokeThrough(a, da).hidden).toBeGreaterThan(1000);
    expect(pokeThrough(b, db).hidden).toBeGreaterThan(500);
    own.dispose();
  }, 60_000);

  it('a hat can come off again while the coat stays on', async () => {
    const person = new Person(await loadModel('elder'), loadClips(), 'f');
    const plain = triangles(person);
    const own = new Owned();
    const w = new Wardrobe(KIT, own);
    const coat = await w.dress(person, { wear: ['coat', 'scarf'] });
    const withCoat = triangles(person);
    const hat = await w.dress(person, { wear: ['beanie'] });
    expect(triangles(person)).toBeGreaterThan(withCoat);
    hat.remove();
    expect(triangles(person)).toBe(withCoat);
    coat.remove();
    expect(triangles(person)).toBe(plain);
    own.dispose();
  }, 60_000);
});

/** The clothes mesh of a dressed person, and its vertices in bind space for one garment. */
function clothes(d: { pieces: readonly unknown[] }): { geometry: { attributes: Record<string, { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number; array: ArrayLike<number> }> }; getVertexPosition(i: number, v: Vector3): Vector3; userData: { ranges: Map<Garment, [number, number][]> }; skeleton: { bones: { name: string }[] } } {
  return d.pieces.find((o) => (o as { name: string }).name === 'clothes') as never;
}

describe('faults that were seen and mended', () => {
  it('the back seam of a coat and a robe stays closed when the legs move: seam vertices go where their twins go', async () => {
    for (const [body, style, g] of [['volunteer', 'f', 'coat'], ['visitor', 'm', 'galabeya']] as const) {
      const { person, d, own } = await dressed(body, style, [g]);
      pose(person, 'walk');
      person.object.updateMatrixWorld(true);
      const m = clothes(d);
      const pos = m.geometry.attributes.position;
      const seen = new Map<string, Vector3>();
      let worst = 0;
      const v = new Vector3();
      for (let i = 0; i < pos.count; i++) {
        const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((x) => Math.round(x * 2000)).join(',');
        m.getVertexPosition(i, v);
        const twin = seen.get(key);
        if (twin) worst = Math.max(worst, twin.distanceTo(v)); else seen.set(key, v.clone());
      }
      expect(worst, `${g} on ${body}`).toBeLessThan(0.002);
      own.dispose();
    }
  }, 60_000);

  it('mittens are one pocket for the four fingers: beyond the palm nothing bends with the index, ring or little finger', async () => {
    const { d, own } = await dressed('mara', 'f', ['mittens']);
    const m = clothes(d);
    const si = m.geometry.attributes.skinIndex.array;
    const sw = m.geometry.attributes.skinWeight.array;
    let others = 0;
    let middle = 0;
    for (let i = 0; i < si.length; i++) {
      const name = m.skeleton.bones[si[i]]?.name ?? '';
      if (sw[i] < 0.05) continue;
      if (/_Finger[134]\d?$/.test(name)) others++;
      if (/_Finger2\d?$/.test(name)) middle++;
    }
    expect(middle).toBeGreaterThan(100);
    expect(others).toBe(0);
    own.dispose();
  }, 60_000);

  it('a scarf is wound to the wearer\'s size: on a child it is narrower and lower than on a grown-up', async () => {
    const height = async (body: string, style: 'f' | 'm'): Promise<number> => {
      const { d, own } = await dressed(body, style, ['puffer', 'scarf']);
      const m = clothes(d);
      const [from, to] = m.userData.ranges.get('scarf')![0];
      const pos = m.geometry.attributes.position;
      // The coil: the part above the chest, its height from bottom to top.
      const zs: number[] = [];
      for (let i = from; i < to; i++) zs.push(pos.getZ(i));
      zs.sort((a, b) => a - b);
      own.dispose();
      return zs[Math.floor(zs.length * 0.98)] - zs[Math.floor(zs.length * 0.6)];
    };
    expect(await height('child_a', 'f')).toBeLessThan((await height('volunteer', 'f')) * 0.9);
  }, 60_000);

  it('the robed man\'s body, whose head has no back, gets cut hair under a cap: the head is closed from behind', async () => {
    const behind = async (body: string): Promise<number> => {
      const { person, d, own } = await dressed(body, 'm', ['galabeya', 'cap']);
      const m = clothes(d);
      const pos = m.geometry.attributes.position;
      // Bind space: +y is behind. Cloth behind the head, between the ears and the nape.
      const head = person.object.getObjectByName('Bip01_Head')!;
      void head;
      let n = 0;
      let top = -Infinity;
      for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getZ(i));
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.06 && pos.getZ(i) > top - 0.2 && pos.getZ(i) < top - 0.08) n++;
      own.dispose();
      return n;
    };
    expect(await behind('galabeya')).toBeGreaterThan(40);
  }, 60_000);

  it('the made headscarf hides the hair and frames the face, and little pokes through it at walk, sit and reach', async () => {
    for (const [body, style] of [['mara', 'f'], ['town_b', 'f']] as const) {
      const person = new Person(await loadModel(body), loadClips(), style);
      const plain = triangles(person);
      const own = new Owned();
      const d = await new Wardrobe(KIT, own).dress(person, { wear: ['galabeya', 'headscarf'] });
      expect(triangles(person) / plain, body).toBeLessThan(1.4);
      for (const p of ['walk', 'sit', 'reach'] as const) {
        pose(person, p);
        const poke = pokeThrough(person, d);
        expect(poke.count / Math.max(1, poke.checked + poke.hidden), `${body} ${p}`).toBeLessThan(0.05);
      }
      // The face is still drawn: some of the head is kept.
      let headTris = 0;
      person.object.traverse((o) => {
        const mesh = o as unknown as { isMesh?: boolean; visible: boolean; material?: { name?: string }; geometry?: { index: { count: number } | null } };
        if (mesh.isMesh && mesh.visible && /(^|_)head$/.test(mesh.material?.name ?? '')) headTris += (mesh.geometry?.index?.count ?? 0) / 3;
      });
      expect(headTris, body).toBeGreaterThan(200);
      own.dispose();
    }
  }, 120_000);
});

