import { BoxGeometry, Group, LineSegments, Mesh, MeshBasicMaterial, MeshStandardMaterial, ShaderMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { Owned } from '../src/open/dispose';
import { Fire, fireGlow } from '../src/open/fire';
import { PALETTES, water } from '../src/open/water';
import { PHONE_BIAS } from '../src/stories/shared/camera';

describe('the shared fire', () => {
  it('is three draws at most, flames and sparks, and all of it is freed with its owner', () => {
    const own = new Owned();
    const fire = new Fire(own, { seed: 3 });
    const kinds = fire.object.children.map((c) => c.name);
    expect(kinds).toEqual(['flames', 'sparks']);
    expect(fire.object.children[1]).toBeInstanceOf(LineSegments);
    expect(own.size).toBe(4);
    expect(new Fire(own, { sparks: 0 }).object.children.map((c) => c.name)).toEqual(['flames']);
    own.dispose();
  });

  it('burns the same for the same clock, flickers between 0.72 and 1, and can be let die', () => {
    const own = new Owned();
    const [a, b] = [new Fire(own, { seed: 2 }), new Fire(own, { seed: 2 })];
    let low = Infinity;
    let high = -Infinity;
    for (let t = 0; t < 20; t += 1 / 60) {
      const g = a.update(t);
      expect(b.update(t)).toBe(g);
      expect(g).toBe(fireGlow(t, 2));
      low = Math.min(low, g);
      high = Math.max(high, g);
    }
    expect(low).toBeGreaterThanOrEqual(0.72);
    expect(high).toBeLessThanOrEqual(1);
    expect(high - low).toBeGreaterThan(0.15);
    expect(a.update(3, 0)).toBe(0);
    expect(a.object.visible).toBe(false);
    expect(a.update(3, 0.5)).toBeCloseTo(fireGlow(3, 2) * 0.5, 9);
    expect(a.object.visible).toBe(true);
    const flames = (a.object.children[0] as Mesh).material as ShaderMaterial;
    expect(flames.uniforms.uTime.value).toBe(3);
    own.dispose();
  });
});

describe('the water line on a body', () => {
  it('changes a body\'s solid materials for copies, one per material, and gives them back', () => {
    const own = new Owned();
    const w = water({ mode: 'still', level: 0, depth: () => 1, area: { x0: -10, x1: 10, z0: -10, z1: 10 }, palette: PALETTES.spring, own });
    const skin = new MeshStandardMaterial();
    const cloth = new MeshStandardMaterial();
    const lens = new MeshStandardMaterial({ transparent: true });
    const flat = new MeshBasicMaterial();
    const g = new BoxGeometry();
    const body = new Group();
    const parts = [skin, skin, cloth, lens, flat].map((m) => new Mesh(g, m));
    body.add(...parts);
    const undo = w.body(body);
    expect(parts[0].material).not.toBe(skin);
    expect(parts[1].material).toBe(parts[0].material);
    expect(parts[2].material).not.toBe(cloth);
    expect(parts[3].material).toBe(lens);
    expect(parts[4].material).toBe(flat);
    // Her own materials are never touched, and a second body shares the copies.
    expect(skin.customProgramCacheKey()).not.toContain('water-body');
    expect((parts[0].material as MeshStandardMaterial).customProgramCacheKey()).toContain('water-body');
    const other = new Group().add(new Mesh(g, skin));
    const undo2 = w.body(other);
    expect((other.children[0] as Mesh).material).toBe(parts[0].material);
    undo();
    undo2();
    expect(parts.map((p) => p.material)).toEqual([skin, skin, cloth, lens, flat]);
    undo();
    expect(parts[0].material).toBe(skin);
    own.dispose();
  });
});

describe('the phone', () => {
  it('is always at hand: its prompt counts further off than it is', () => {
    expect(PHONE_BIAS).toBe(-0.3);
  });
});
