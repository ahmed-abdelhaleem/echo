import { BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { openBuild } from '../src/open/build';
import { Owned } from '../src/open/dispose';
import type { PlaceContext } from '../src/places/place';
import { buildBeach } from '../src/places/redsea/beach';
import { buildBoatyard } from '../src/places/redsea/boatyard';
import { allHouses } from '../src/places/redsea/houses';
import { Batch, palette } from '../src/places/redsea/kit';
import { ahwa, bakery, fishMarket, harbourLight, home, hotel, mosque, school } from '../src/places/redsea/landmarks';
import { streetLamps } from '../src/places/redsea/light';
import { fitted, network } from '../src/places/redsea/life';
import { onRoad, PLAN, SPOTS, STRETCHES } from '../src/places/redsea/plan';
import { buildSouk } from '../src/places/redsea/souk';
import { styleOf } from '../src/play/cast';
import { Timeline } from '../src/play/timeline';
import type { Kit } from '../src/world/kit';
import { loadPerson } from './support/body';

/** A Kit that needs no files: one material per surface and options. */
function context(own: Owned): PlaceContext {
  const made = new Map<string, MeshStandardMaterial>();
  const kit = {
    surface: async (id: string, options: object = {}) => {
      const key = id + JSON.stringify(options);
      if (!made.has(key)) made.set(key, new MeshStandardMaterial({ name: id }));
      return made.get(key)!;
    },
  } as unknown as Kit;
  return { kit, cast: { person: (n) => loadPerson(n, styleOf(n)) }, time: new Timeline(), stage: {} as never, own };
}

/** The town's buildings, assembled without a renderer: houses, landmarks, the souk, the yard, the beach, the lamps. */
async function town(): Promise<{ b: ReturnType<typeof openBuild>; tris: number; meshes: Mesh[] }> {
  const b = openBuild(context(new Owned()), PLAN);
  const batch = new Batch(await palette(b));
  allHouses(batch, b);
  for (const f of [mosque, fishMarket, harbourLight, school, hotel, bakery, home]) f(batch, b);
  ahwa(batch, b);
  buildSouk(batch, b);
  buildBoatyard(batch, b);
  buildBeach(batch, b);
  streetLamps(batch, b);
  batch.finish(b);
  const meshes: Mesh[] = [];
  b.scene.traverse((o) => { if ((o as Mesh).isMesh && o.name.startsWith('houses rs-')) meshes.push(o as Mesh); });
  let tris = 0;
  for (const m of meshes) { const g = m.geometry as BufferGeometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3; }
  return { b, tris, meshes };
}

describe('redsea world', () => {
  it('builds the town into few batched meshes, well inside the triangle budget', async () => {
    const { tris, meshes } = await town();
    expect(meshes.length).toBeGreaterThan(5);
    // Architecture 6: 2.5 M triangles for the whole frame; the buildings take well under half.
    expect(tris).toBeLessThan(1_000_000);
    expect(tris).toBeGreaterThan(50_000);
    for (const m of meshes) {
      expect(m.name.startsWith('houses ')).toBe(true);
      expect(Array.isArray(m.material)).toBe(true);
      expect((m.geometry as BufferGeometry).attributes.color).toBeDefined();
    }
  });

  it('is the same town every time', async () => {
    const a = await town();
    const c = await town();
    expect(a.tris).toBe(c.tris);
    expect(a.b.world.isFree(-40, -120, 0.3)).toBe(c.b.world.isFree(-40, -120, 0.3));
  });

  it('leaves every place someone stands free to stand in', async () => {
    const { b } = await town();
    const stand = ['homeStreet', 'bakeryWindow', 'bikeRack', 'mosquePlaza', 'ahwaTerraceEdge', 'slip', 'sayed', 'baba', 'karimArrives', 'boatyardGate', 'visitor', 'pitch', 'lookout', 'beachShowers'] as const;
    const blocked = stand.filter((id) => !b.world.isFree(SPOTS[id].x, SPOTS[id].z, 0.25));
    expect(blocked).toEqual([]);
    // The cart man beside his cart, the customer at the juice counter, the lane's two ends.
    expect(b.world.isFree(SPOTS.batataCart.x + 0.9, SPOTS.batataCart.z, 0.22)).toBe(true);
    expect(b.world.isFree(SPOTS.juiceCounter.x, SPOTS.juiceCounter.z - 0.6, 0.22)).toBe(true);
    expect(b.world.isFree(SPOTS.juiceCounter.x, 131.6, 0.22)).toBe(true);
    for (const s of Object.values(STRETCHES)) {
      expect(b.world.isFree(s.spawn.x, s.spawn.z, 0.3)).toBe(true);
      expect(b.world.isFree(s.exit.stand.x, s.exit.stand.z, 0.3)).toBe(true);
    }
  });

  it('closes the houses: no one walks into the souk street\'s fronts', async () => {
    const { b } = await town();
    // Inside the house rows, behind the shop rooms.
    expect(b.world.isFree(-120, -110, 0.3)).toBe(false);
    expect(b.world.isFree(-120, -130, 0.3)).toBe(false);
    // The street between them is open.
    expect(b.world.isFree(-120, -120, 0.3)).toBe(true);
    // The covered lane is open end to end.
    for (let x = -78; x <= 8; x += 4) expect(b.world.isFree(x, -95, 0.3), `lane at ${x}`).toBe(true);
  });

  it('lights the town at night: lamps and lit windows', async () => {
    const { b } = await town();
    expect(b.lamps.length).toBeGreaterThan(40);
    expect(b.glows.length).toBeGreaterThan(0);
  });
});

describe('redsea walking network', () => {
  /** How many of the ways as drawn (the first `drawn` nodes) are outside the largest connected part: the crowd would lose them. */
  const lost = (net: { nodes: { x: number; z: number }[]; links: { a: number; b: number }[] }, drawn = network().nodes.length): number => {
    const next = net.nodes.map(() => [] as number[]);
    for (const l of net.links) { next[l.a].push(l.b); next[l.b].push(l.a); }
    const part = new Int32Array(net.nodes.length).fill(-1);
    const size = new Map<number, number>();
    for (let i = 0; i < net.nodes.length; i++) {
      if (part[i] >= 0) continue;
      let n = 0;
      const stack = [i];
      part[i] = i;
      while (stack.length) { const k = stack.pop()!; n++; for (const j of next[k]) if (part[j] < 0) { part[j] = i; stack.push(j); } }
      size.set(i, n);
    }
    const best = [...size.entries()].sort((p, q) => q[1] - p[1])[0][0];
    let out = 0;
    for (let i = 0; i < drawn; i++) if (part[i] !== best) out++;
    return out;
  };

  it('is one town: every way drawn joins the rest, on open ground', () => {
    const failed: string[] = [];
    const net = fitted(network(), () => true, failed);
    expect(failed).toEqual([]);
    expect(lost(net)).toBe(0);
    // Home, the lane, the quay, the yard and the beach are all on it.
    for (const [x, z] of [[-62, -116.6], [-35, -95], [51, -38], [50, 16], [86, 114]]) expect(net.nodes.some((n) => Math.hypot(n.x - x, n.z - z) < 1.5)).toBe(true);
  });

  it('crosses roads only on crossings', () => {
    const net = fitted(network(), () => true);
    for (const l of net.links) {
      if (l.cross) continue;
      const a = net.nodes[l.a]; const b = net.nodes[l.b];
      for (let i = 1; i < 10; i++) expect(onRoad(a.x + ((b.x - a.x) * i) / 10, a.z + ((b.z - a.z) * i) / 10)).toBe(false);
    }
  });

  it('stays one town among the real walls, posts, stalls and counters (the ground and harbour edges aside)', async () => {
    const { b } = await town();
    const failed: string[] = [];
    const net = fitted(network(), (x, z, r) => b.world.isFree(x, z, r), failed);
    expect(failed).toEqual([]);
    // Nodes the crowd would drop (inside something, or on a road) are none, and nothing is cut off.
    expect(net.nodes.filter((n) => !b.world.isFree(n.x, n.z, 0.3) || onRoad(n.x, n.z))).toEqual([]);
    expect(lost(net)).toBe(0);
  });

  it('lets her in at the boatyard gate from the Mamsha', async () => {
    const { b } = await town();
    for (let x = 27; x <= 36; x += 0.25) expect(b.world.isFree(x, 20, 0.3)).toBe(true);
  });

  it('bends round a post set down in a way, and stays one town', () => {
    // A post on the Mamsha's line and one on a lane's.
    const posts = [[27, 40], [-40, -63.6], [34, 100]];
    const free = (x: number, z: number, r: number): boolean => posts.every(([px, pz]) => Math.hypot(x - px, z - pz) > 0.3 + r);
    const failed: string[] = [];
    const net = fitted(network(), free, failed);
    expect(failed).toEqual([]);
    expect(lost(net)).toBe(0);
  });
});
