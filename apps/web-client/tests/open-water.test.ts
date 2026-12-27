import { BufferGeometry, Material, Mesh, MeshStandardMaterial, Object3D, Texture, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Owned } from '../src/open/dispose';
import { DEPTHS, nextMedium, PALETTES, seaMap, water, type Medium, type WaterOptions, type WaterPalette } from '../src/open/water';

/** A shelving beach: dry west of x = 0, 1 m deeper every 10 m east of it. */
const shelf = (x: number): number => x / 10;
const AREA = { x0: -20, x1: 80, z0: -40, z1: 40 };

function sea(own = new Owned(), extra: Partial<WaterOptions> = {}): { own: Owned; w: ReturnType<typeof water> } {
  const w = water({
    mode: 'sea', level: 0, depth: (x) => shelf(x), area: AREA, palette: PALETTES.reef,
    swell: { height: 0.4, length: 20, toward: [-1, 0] }, own, ...extra,
  });
  return { own, w };
}

describe('medium at the design thresholds (design 1.2)', () => {
  it('is ground when dry and up to just under wading depth', () => {
    expect(nextMedium(0, false, 'ground')).toBe('ground');
    expect(nextMedium(-1, false, 'wade')).toBe('ground');
    expect(nextMedium(DEPTHS.wade - 0.01, false, 'ground')).toBe('ground');
  });

  it('wades from 0.45 m and swims only past 1.05 m on the way in', () => {
    expect(DEPTHS.wade).toBe(0.45);
    expect(DEPTHS.swim).toBe(1.05);
    expect(nextMedium(0.45, false, 'ground')).toBe('wade');
    expect(nextMedium(1.05, false, 'wade')).toBe('wade');
    expect(nextMedium(1.06, false, 'wade')).toBe('swim');
  });

  it('keeps swimming down to 0.95 m on the way out, so she does not flicker between the two', () => {
    expect(DEPTHS.stand).toBe(0.95);
    expect(nextMedium(1.0, false, 'swim')).toBe('swim');
    expect(nextMedium(0.95, false, 'swim')).toBe('swim');
    expect(nextMedium(0.94, false, 'swim')).toBe('wade');
    // Between the two thresholds the answer depends only on what she is doing now.
    const between = 1.0;
    expect(nextMedium(between, false, 'wade')).toBe('wade');
    expect(nextMedium(between, false, 'swim')).toBe('swim');
  });

  it('over living reef she swims from wading depth and never stands again once swimming', () => {
    expect(nextMedium(0.5, true, 'wade')).toBe('swim');
    expect(nextMedium(0.3, true, 'ground')).toBe('ground');
    expect(nextMedium(0.3, true, 'swim')).toBe('swim');
    expect(nextMedium(0, true, 'swim')).toBe('swim');
  });

  it('walking in step by step goes ground, wade, swim; walking out goes swim, wade, ground', () => {
    const steps = Array.from({ length: 31 }, (_, i) => i * 0.05);
    let m: Medium = 'ground';
    const seenIn: Medium[] = [];
    for (const d of steps) { m = nextMedium(d, false, m); if (seenIn.at(-1) !== m) seenIn.push(m); }
    expect(seenIn).toEqual(['ground', 'wade', 'swim']);
    const seenOut: Medium[] = [];
    for (const d of [...steps].reverse()) { m = nextMedium(d, false, m); if (seenOut.at(-1) !== m) seenOut.push(m); }
    expect(seenOut).toEqual(['swim', 'wade', 'ground']);
  });

  it('water.medium reads the depth and the reef there', () => {
    const { own, w } = sea(new Owned(), { alwaysSwim: (x) => x > 50 });
    expect(w.medium(-5, 0)).toBe('ground');
    expect(w.medium(5, 0)).toBe('wade');
    expect(w.medium(20, 0)).toBe('swim');
    expect(w.medium(9.8, 0, 'swim')).toBe('swim');
    expect(w.medium(9.0, 0, 'swim')).toBe('wade');
    expect(w.medium(60, 0, 'swim')).toBe('swim');
    own.dispose();
  });
});

describe('water surface and depth', () => {
  it('depthAt is never negative and follows the bed', () => {
    const { own, w } = sea();
    expect(w.depthAt(-10, 0)).toBe(0);
    expect(w.depthAt(30, 0)).toBeCloseTo(3, 6);
    own.dispose();
  });

  it('the swell is flat at the water line, within its height out deep, and moves with time', () => {
    const { own, w } = sea();
    expect(w.surfaceY(-5, 0, 3)).toBe(0);
    expect(w.surfaceY(0, 0, 3)).toBe(0);
    let lo = Infinity;
    let hi = -Infinity;
    for (let t = 0; t < 20; t += 0.1) { const y = w.surfaceY(70, 5, t); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    expect(hi).toBeLessThanOrEqual(0.4 + 1e-6);
    expect(lo).toBeGreaterThanOrEqual(-0.4 - 1e-6);
    expect(hi - lo).toBeGreaterThan(0.1);
    // Less swell over the lagoon than over deep water.
    const range = (x: number): number => { let a = Infinity; let b = -Infinity; for (let t = 0; t < 20; t += 0.1) { const y = w.surfaceY(x, 5, t); a = Math.min(a, y); b = Math.max(b, y); } return b - a; };
    expect(range(8)).toBeLessThan(range(70));
    own.dispose();
  });

  it('still and flowing water lie flat at their level', () => {
    const own = new Owned();
    const still = water({ mode: 'still', level: 2, depth: () => 1, area: AREA, palette: PALETTES.salt, crust: 0.3, own });
    expect(still.surfaceY(3, 3, 10)).toBe(2);
    const flow = water({ mode: 'flow', level: 1, depth: () => 0.3, area: AREA, palette: PALETTES.channel, own, channels: [{ points: [{ x: 0, y: 1, z: 0 }, { x: 10, y: 0.8, z: 0 }], width: 1, speed: 0.5 }] });
    expect(flow.surfaceY(3, 3, 10)).toBe(1);
    own.dispose();
  });

  it('the camera is under only below the surface over water', () => {
    const { own, w } = sea();
    w.update(1 / 60, 0, new Vector3(30, 2, 0));
    expect(w.view.under).toBe(false);
    w.update(1 / 60, 0, new Vector3(30, -1.5, 0));
    expect(w.view.under).toBe(true);
    expect(w.view.below).toBeGreaterThan(1);
    own.dispose();
  });
});

describe('seaMap', () => {
  it('stores depth over 16 m in red and the signed distance to the shore in green', () => {
    const area = { x0: -32, x1: 32, z0: -32, z1: 32 };
    const m = seaMap((x) => x / 4, area, 64);
    const at = (x: number): number => Math.floor(((x - area.x0) / (area.x1 - area.x0)) * 64);
    // Depths are sampled at cell centres.
    expect(m.depths[at(20)]).toBeCloseTo((20 + 0.5) / 4, 5);
    // Out to sea the shore is ahead (positive), ashore it is behind (negative), and it grows with distance.
    expect(m.shore[at(10)]).toBeGreaterThan(0);
    expect(m.shore[at(-10)]).toBeLessThan(0);
    expect(m.shore[at(20)]).toBeGreaterThan(m.shore[at(10)]);
    const data = m.texture.image.data as Uint8Array;
    expect(data[at(8) * 4]).toBeGreaterThan(data[at(4) * 4]);
    m.texture.dispose();
  });
});

describe('everything water makes is registered in own', () => {
  it.each(['sea', 'still', 'flow', 'ice'] as const)('%s: dispose frees every geometry, material and texture under the group', (kind) => {
    const own = new Owned();
    const bed = own.add(new MeshStandardMaterial());
    const floe = own.add(new MeshStandardMaterial());
    const w = kind === 'sea'
      ? water({ mode: 'sea', level: 0, depth: (x) => shelf(x), area: AREA, palette: PALETTES.reef, swell: { height: 0.4, length: 20, toward: [-1, 0] }, own, bed: { material: bed, cell: 2 } })
      : kind === 'flow'
        ? water({ mode: 'flow', level: 1, depth: () => 0.3, area: AREA, palette: PALETTES.channel, own, channels: [{ points: [{ x: 0, y: 1, z: 0 }, { x: 10, y: 0.8, z: 3 }, { x: 20, y: 0.7, z: 0 }], width: 1, speed: 0.5 }] })
        : water({
          mode: 'still', level: 0, depth: () => 3, area: AREA, own, palette: kind === 'ice' ? PALETTES.winter : PALETTES.salt, crust: kind === 'ice' ? undefined : 0.3,
          bed: { material: bed, cell: 4 },
          floes: kind === 'ice' ? { count: 40, size: [0.3, 3], current: [0.05, 0], seed: 4, material: floe } : undefined,
        });
    // Something drawn under the water, as callers do.
    const tinted = w.under(new MeshStandardMaterial());
    own.add(tinted);
    w.update(1 / 60, 1, new Vector3(10, -1, 0));
    const freed = new Set<object>();
    const things = new Set<{ addEventListener(t: 'dispose', f: () => void): void }>();
    w.group.traverse((o: Object3D) => {
      const m = o as Mesh;
      if (m.geometry) things.add(m.geometry as BufferGeometry);
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      for (const x of mats as Material[]) {
        things.add(x);
        for (const v of Object.values((x as unknown as { uniforms?: Record<string, { value: unknown }> }).uniforms ?? {})) if ((v?.value as Texture)?.isTexture) things.add(v.value as Texture);
      }
    });
    for (const v of Object.values(w.tint.uniforms)) if ((v.value as Texture)?.isTexture) things.add(v.value as Texture);
    expect(things.size).toBeGreaterThan(3);
    for (const t of things) t.addEventListener('dispose', () => freed.add(t));
    own.dispose();
    const left = [...things].filter((t) => !freed.has(t)).map((t) => (t as { type?: string; name?: string }).type ?? (t as { name?: string }).name);
    expect(left).toEqual([]);
  });
});

describe('optional parts added for the new places', () => {
  it('only the sea can be handed a picture to mirror from below', () => {
    const { own, w } = sea();
    expect(typeof w.mirror).toBe('function');
    const still = water({ mode: 'still', level: 0, depth: () => 1, area: AREA, palette: PALETTES.salt, own, crust: 0.3 });
    expect(still.mirror).toBeUndefined();
    own.dispose();
  });

  it('small clear pools mirror the sky less than a wide dark water does; the harbour and the channel are as they were', () => {
    const mirrors = (p: WaterPalette): number => p.mirror ?? 1;
    expect(mirrors(PALETTES.salt)).toBeLessThan(0.5);
    expect(mirrors(PALETTES.spring)).toBeLessThan(0.5);
    expect(mirrors(PALETTES.winter)).toBe(1);
    expect(mirrors(PALETTES.channel)).toBe(1);
    expect(mirrors(PALETTES.reef)).toBe(1);
  });

  it('the map can keep a narrower band round the water line, for a salt rim a hand wide', () => {
    const wide = seaMap((x) => shelf(x), AREA, 64);
    const fine = seaMap((x) => shelf(x), AREA, 64, 3);
    // Ten metres into the water: far past a 3 m band (full), well inside a 24 m one.
    const k = (32 * 64 + Math.round(((10 - AREA.x0) / (AREA.x1 - AREA.x0)) * 64)) * 4 + 1;
    expect((fine.texture.image.data as Uint8Array)[k]).toBe(255);
    expect((wide.texture.image.data as Uint8Array)[k]).toBeLessThan(220);
    expect((wide.texture.image.data as Uint8Array)[k]).toBeGreaterThan(150);
    // The distances themselves are the same.
    expect(Array.from(fine.shore)).toEqual(Array.from(wide.shore));
    wide.texture.dispose();
    fine.texture.dispose();
  });

  it('by night the water under the surface is dimmed to two fifths, by a high sun not at all', async () => {
    const { AIR } = await import('../src/places/town-sky-dome');
    const { own, w } = sea();
    const kept = { c: AIR.uLightColor.value.clone(), l: AIR.uLight.value.clone() };
    AIR.uLight.value.set(0, 1, 0);
    AIR.uLightColor.value.setRGB(0.15, 0.2, 0.3);
    w.update(0.016, 1, new Vector3(10, 2, 0));
    expect(w.tint.uniforms.uWDim.value).toBeCloseTo(0.4, 6);
    AIR.uLightColor.value.setRGB(5, 5, 5);
    w.update(0.016, 1, new Vector3(10, 2, 0));
    expect(w.tint.uniforms.uWDim.value).toBeCloseTo(1, 6);
    AIR.uLightColor.value.copy(kept.c);
    AIR.uLight.value.copy(kept.l);
    own.dispose();
  });
});
