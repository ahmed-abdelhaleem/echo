import { BufferGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { Company } from '../src/play/cast';
import { Kit } from '../src/world/kit';

/**
 * Architecture 3.6: who owns a cached thing. Kit and Company hand each place a view that
 * notes who asked, hits included; dropping a place frees only what no place still loaded
 * asked for; and `owns` tells the scene sweep what to leave (clones are not owned).
 */

/** A kit whose files "load" at once and say when they are freed. */
function kit(): { kit: Kit; freed: string[] } {
  const k = new Kit('assets/');
  const freed: string[] = [];
  const inner = k as unknown as { loader: unknown; gltf: unknown };
  inner.loader = { loadAsync: async (url: string) => { const t = new Texture(); t.name = url; t.addEventListener('dispose', () => freed.push(url.replace(/^.*\//, ''))); return t; } };
  inner.gltf = { loadAsync: async (url: string) => {
    const scene = new Group();
    const mesh = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ map: new Texture() }));
    mesh.geometry.addEventListener('dispose', () => freed.push(url.replace(/^.*\//, '')));
    scene.add(mesh);
    return { scene };
  } };
  return { kit: k, freed };
}

const settle = (): Promise<void> => new Promise((r) => setTimeout(r));

describe('Kit views', () => {
  it('shares one cache between views and notes every asker, hits included', async () => {
    const { kit: k } = kit();
    const town = k.for('town');
    const cafe = k.for('cafe');
    const a = await town.surface('asphalt_02');
    const b = await cafe.surface('asphalt_02');
    expect(b).toBe(a);
    expect(k.census().users).toEqual({ town: 4, cafe: 4 });
    expect(k.census().surfaces).toBe(1);
  });

  it('owns what it caches and not the clones made from it', async () => {
    const { kit: k } = kit();
    const m = await k.for('town').surface('asphalt_02');
    expect(k.owns(m)).toBe(true);
    expect(k.owns(m.map!)).toBe(true);
    expect(k.owns(m.clone())).toBe(false);
    expect(k.owns(m.map!.clone())).toBe(false);
    const chair = await k.for('town').model('chair');
    const mesh = chair.children[0] as Mesh;
    // The copy handed out shares the cached geometry and material: the sweep must leave them.
    expect(k.owns(mesh.geometry)).toBe(true);
    expect(k.owns(mesh.material as MeshStandardMaterial)).toBe(true);
    expect(k.owns((mesh.material as MeshStandardMaterial).map!)).toBe(true);
  });

  it('frees on drop only what no place still loaded asked for', async () => {
    const { kit: k, freed } = kit();
    const town = k.for('town');
    const cafe = k.for('cafe');
    await town.surface('asphalt_02');
    await town.surface('dark_rock');
    await cafe.surface('asphalt_02');
    await town.model('lamp');
    expect(k.drop('town', new Set(['cafe']))).toBe(5);
    await settle();
    // Harbor's own rock and lamp go; the tarmac the café still shows stays.
    expect(freed.sort()).toEqual(['dark_rock_arm.webp', 'dark_rock_color.webp', 'dark_rock_normal.webp', 'lamp.glb']);
    expect(k.census().surfaces).toBe(1);
    expect(k.census().models).toBe(0);
    // Asked for again, it is loaded again, and is a new object.
    const again = await k.for('siwa').surface('dark_rock');
    expect(k.owns(again)).toBe(true);
    expect(k.census().users).toEqual({ cafe: 4, siwa: 4 });
  });

  it('does not free something that a place not in `alive` asked for if the kit itself did too', async () => {
    const { kit: k, freed } = kit();
    await k.surface('asphalt_02');
    await k.for('town').surface('asphalt_02');
    expect(k.drop('town', new Set())).toBe(0);
    await settle();
    expect(freed).toEqual([]);
  });

  it('frees a thing still loading once it arrives', async () => {
    const { kit: k, freed } = kit();
    void k.for('town').texture('late_color', true);
    k.drop('town', new Set());
    await settle();
    expect(freed).toEqual(['late_color.webp']);
  });

  it('shows in the fingerprint when a shared material is changed in place', async () => {
    const { kit: k } = kit();
    const m = await k.for('town').surface('asphalt_02');
    const before = k.fingerprint();
    expect(k.fingerprint()).toEqual(before);
    m.onBeforeCompile = () => {};
    m.customProgramCacheKey = () => 'changed';
    const after = k.fingerprint();
    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect(Object.values(after)[0]).not.toBe(Object.values(before)[0]);
    expect(Object.values(after)[0]).toContain('changed');
  });
});

describe('Company views', () => {
  /** A company whose bodies are a mesh each, without files. */
  function company(): { cast: Company; freed: string[]; ask(view: Company, name: string): Promise<void> } {
    const cast = new (Company as unknown as new (base: string, clips: unknown) => Company)('assets/people/', {});
    const freed: string[] = [];
    const inner = cast as unknown as { models: Map<string, Promise<unknown>>; users: Map<string, Set<string>>; user: string };
    // `person()` would load a file and build a body; the bookkeeping is what is under test.
    const ask = async (view: Company, name: string): Promise<void> => {
      const v = view as unknown as typeof inner;
      if (!inner.models.has(name)) {
        const scene = new Group();
        const mesh = new Mesh(new BufferGeometry(), new MeshStandardMaterial());
        mesh.geometry.addEventListener('dispose', () => freed.push(name));
        scene.add(mesh);
        inner.models.set(name, Promise.resolve({ name, scene }));
      }
      if (!inner.users.has(name)) inner.users.set(name, new Set());
      inner.users.get(name)!.add(v.user);
    };
    return { cast, freed, ask };
  }

  it('frees on drop only the bodies no loaded place asked for', async () => {
    const { cast, freed, ask } = company();
    await ask(cast.for('town'), 'noor');
    await ask(cast.for('town'), 'fisher');
    await ask(cast.for('bedroom'), 'noor');
    expect(cast.drop('town', new Set(['bedroom']))).toBe(1);
    await settle();
    expect(freed).toEqual(['fisher']);
    expect(cast.census().bodies).toEqual(['noor']);
    expect(cast.drop('bedroom', new Set())).toBe(1);
    await settle();
    expect(freed).toEqual(['fisher', 'noor']);
  });
});
