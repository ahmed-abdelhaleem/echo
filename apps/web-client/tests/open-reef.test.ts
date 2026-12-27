import { BufferGeometry, InstancedMesh, Material, Matrix4, Mesh, Object3D, PerspectiveCamera, Texture, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Owned } from '../src/open/dispose';
import { ANTHIAS, CLAM, Clams, CORAL_SHAPES, coralShape, fromAbove, LOD, nextHead, REEF_KINDS, reef, scatter, Shoal, SIGHT, spot, type ReefKind, type ReefOptions } from '../src/open/reef';
import { PALETTES, random, water } from '../src/open/water';

/** A flat crest 2 m down between x 0 and 20, with a wall beyond it. */
const bed = (x: number, _z = 0): number => (x < 20 ? -2 : -2 - (x - 20) * 0.8);
const AREA = { x0: 0, x1: 30, z0: 0, z1: 30 };

function build(own: Owned, extra: Partial<ReefOptions> = {}): ReturnType<typeof reef> {
  const w = water({ mode: 'sea', level: 0, depth: (x, z) => -bed(x, z), area: { x0: -50, x1: 80, z0: -50, z1: 80 }, palette: PALETTES.reef, own });
  return reef({
    water: w, bed, cover: (x) => (x < 26 ? 0.9 : 0), area: AREA, heads: 120, rock: 60, clams: 4,
    anemone: { x: 10, z: 10 }, ray: { x: 5, z: 25 }, turtle: [{ x: 24, y: -4, z: 5 }, { x: 24, y: -4, z: 25 }],
    seed: 7, own, ...extra,
  });
}

describe('seen(): what counts as seen on the reef', () => {
  const at = (kind: ReefKind, x: number, y: number, z: number): { kind: ReefKind; at: Vector3 } => ({ kind, at: new Vector3(x, y, z) });
  const eye = new Vector3(0, -1, 0);
  const north = new Vector3(0, 0, -1);

  it('counts only with the face in the water', () => {
    const things = [at('anthias', 0, -1, -3)];
    expect(spot(things, eye, north, false, new Set())).toEqual([]);
    expect(spot(things, eye, north, true, new Set())).toEqual(['anthias']);
  });

  it('counts within 7 m and in front, not behind or too far', () => {
    expect(SIGHT.reach).toBe(7);
    const things = [at('anthias', 0, -1, -6.9), at('parrotfish', 0, -1, -7.1), at('hawksbill', 0, -1, 4), at('sea-fan', 6, -1, -1)];
    expect(spot(things, eye, north, true, new Set())).toEqual(['anthias']);
  });

  it('counts something right beside the eye whichever way it looks', () => {
    expect(spot([at('giant-clam', 0.3, -1.2, 0.2)], eye, north, true, new Set())).toEqual(['giant-clam']);
  });

  it('lists each kind once and skips kinds already seen', () => {
    const things = [at('anthias', 0, -1, -3), at('anthias', 1, -1, -3), at('clownfish', 0, -1, -2)];
    expect(spot(things, eye, north, true, new Set())).toEqual(['anthias', 'clownfish']);
    expect(spot(things, eye, north, true, new Set<ReefKind>(['anthias']))).toEqual(['clownfish']);
  });

  it('reef.seen() grows in the order things come into view, only while looking under', () => {
    const own = new Owned();
    const r = build(own);
    const cam = new PerspectiveCamera();
    // Over the anemone, looking down at it, face out of the water: nothing.
    cam.position.set(10, -0.6, 11.5);
    cam.lookAt(10, -2, 10);
    cam.updateMatrixWorld();
    r.update(0.3, 1, cam, null, false);
    expect(r.seen()).toEqual([]);
    r.update(0.3, 1.3, cam, null, true);
    const first = r.seen();
    expect(first).toContain('anemone');
    // A copy: changing it changes nothing inside.
    first.push('hawksbill');
    expect(r.seen()).not.toContain('hawksbill');
    // Turn to the ray: it is added after.
    cam.position.set(5, -1, 22);
    cam.lookAt(5, -2, 25);
    cam.updateMatrixWorld();
    r.update(0.3, 1.6, cam, null, true);
    const seen = r.seen();
    expect(seen.indexOf('blue-spotted-ray')).toBeGreaterThan(seen.indexOf('anemone'));
    expect(new Set(seen).size).toBe(seen.length);
    for (const k of seen) expect(REEF_KINDS).toContain(k);
    own.dispose();
  });
});

describe('giant clams close when a hand waves within 1.5 m', () => {
  it('closes the near ones only, and counts them', () => {
    const c = new Clams([new Vector3(0, 0, 0), new Vector3(1.4, 0, 0), new Vector3(1.6, 0, 0)]);
    expect(CLAM.reach).toBe(1.5);
    expect(c.wave(new Vector3(0, 0, 0))).toBe(2);
    c.update(CLAM.close);
    expect(c.open[0]).toBe(0);
    expect(c.open[1]).toBe(0);
    expect(c.open[2]).toBe(1);
  });

  it('stays shut while waved at, reopens slowly about 5 s after the last wave', () => {
    const c = new Clams([new Vector3(0, 0, 0)]);
    c.wave(new Vector3(0.5, 0, 0));
    for (let t = 0; t < 3; t += 0.1) c.update(0.1);
    expect(c.open[0]).toBe(0);
    // Waving again while shut does not count as a new close, and restarts the wait.
    expect(c.wave(new Vector3(0.5, 0, 0))).toBe(0);
    for (let t = 0; t < 4.5; t += 0.1) c.update(0.1);
    expect(c.open[0]).toBe(0);
    for (let t = 0; t < 1.5; t += 0.1) c.update(0.1);
    expect(c.open[0]).toBeGreaterThan(0);
    expect(c.open[0]).toBeLessThan(1);
    for (let t = 0; t < CLAM.open; t += 0.1) c.update(0.1);
    expect(c.open[0]).toBe(1);
  });

  it('reef.wave reaches the reef\'s own clams', () => {
    const own = new Owned();
    const r = build(own);
    const clams = r.census.filter((x) => x.kind === 'giant-clam');
    expect(clams.length).toBe(4);
    expect(r.wave(clams[0].at.clone().add(new Vector3(0, 0.5, 0)))).toBeGreaterThanOrEqual(1);
    expect(r.wave(new Vector3(-100, 0, -100))).toBe(0);
    own.dispose();
  });
});

describe('fish keep away from a swimmer', () => {
  it('a shoal slides to at least 1.2 m beyond its spread from the swimmer, and stays below her', () => {
    const s = new Shoal('anthias', new Vector3(0, -2, 0), 0.9, 40, 1, 0.6);
    const swimmer = new Vector3(0, -0.3, 0);
    s.update(10, swimmer);
    expect(Math.hypot(s.at.x - swimmer.x, s.at.z - swimmer.z)).toBeGreaterThanOrEqual(0.9 + 1.2 - 1e-6);
    expect(s.at.y).toBeLessThanOrEqual(swimmer.y - 0.6);
  });

  it('is deterministic for the same time', () => {
    const a = new Shoal('parrotfish', new Vector3(3, -2, 3), 0.7, 2, 5, 7);
    const b = new Shoal('parrotfish', new Vector3(3, -2, 3), 0.7, 2, 5, 7);
    a.update(12.5, null);
    b.update(12.5, null);
    expect(a.at.equals(b.at)).toBe(true);
  });
});

describe('the reef itself', () => {
  it('has the nine coral shapes, each standing on y = 0 and about a metre or less across', () => {
    expect(CORAL_SHAPES.length).toBe(9);
    for (const k of CORAL_SHAPES) {
      const g = coralShape(k, random(3));
      g.computeBoundingBox();
      const b = g.boundingBox!;
      expect(b.min.y, k).toBeGreaterThan(-0.35);
      expect(b.max.y, k).toBeGreaterThan(0.1);
      expect(Math.max(b.max.x - b.min.x, b.max.z - b.min.z), k).toBeLessThan(1.6);
      expect(g.getAttribute('tip'), k).toBeDefined();
      g.dispose();
    }
  });

  it('keeps every coral at least 0.6 m below the surface, so a swimmer always clears it', () => {
    const own = new Owned();
    const r = build(own);
    const top = new Vector3();
    const m = new Matrix4();
    let heads = 0;
    r.group.traverse((o: Object3D) => {
      const mesh = o as InstancedMesh;
      if (!mesh.isInstancedMesh || !mesh.name.startsWith('coral ')) return;
      mesh.geometry.computeBoundingBox();
      const box = mesh.geometry.boundingBox!;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        // The highest corner of the shape's box, placed.
        let y = -Infinity;
        for (const cx of [box.min.x, box.max.x]) for (const cz of [box.min.z, box.max.z]) y = Math.max(y, top.set(cx, box.max.y, cz).applyMatrix4(m).y);
        expect(y).toBeLessThanOrEqual(-0.6 + 0.15);
        heads++;
      }
    });
    expect(heads).toBeGreaterThan(60);
    own.dispose();
  });

  it('holds every kind the journal can list', () => {
    const own = new Owned();
    const r = build(own);
    const kinds = new Set(r.census.map((c) => c.kind));
    for (const k of ['anthias', 'sergeant-major', 'parrotfish', 'clownfish', 'anemone', 'giant-clam', 'blue-spotted-ray', 'hawksbill'] as const) expect(kinds, k).toContain(k);
    for (const k of ['brain', 'table', 'staghorn', 'fan'] as const) expect(kinds, k).toContain(k);
    own.dispose();
  });

  it('is hidden far from its area and shown near it', () => {
    const own = new Owned();
    const r = build(own);
    const cam = new PerspectiveCamera();
    cam.position.set(200, 2, 200);
    r.update(0.016, 1, cam, null, false);
    expect(r.group.visible).toBe(false);
    cam.position.set(10, 2, 10);
    r.update(0.016, 1, cam, null, false);
    expect(r.group.visible).toBe(true);
    own.dispose();
  });

  it('is built the same every time from the same seed', () => {
    const a = new Owned();
    const b = new Owned();
    const ra = build(a);
    const rb = build(b);
    expect(ra.census.map((c) => `${c.kind}:${c.at.x.toFixed(4)},${c.at.z.toFixed(4)}`)).toEqual(rb.census.map((c) => `${c.kind}:${c.at.x.toFixed(4)},${c.at.z.toFixed(4)}`));
    a.dispose();
    b.dispose();
  });

  it('registers every geometry, material and texture it makes in own', () => {
    const own = new Owned();
    const r = build(own);
    const things = new Set<{ addEventListener(t: 'dispose', f: () => void): void }>();
    r.group.traverse((o: Object3D) => {
      const m = o as Mesh;
      if (m.geometry) things.add(m.geometry as BufferGeometry);
      if (m.material) things.add(m.material as Material);
      for (const v of Object.values((m.material as unknown as { uniforms?: Record<string, { value: unknown }> })?.uniforms ?? {})) if ((v?.value as Texture)?.isTexture) things.add(v.value as Texture);
    });
    expect(things.size).toBeGreaterThan(15);
    const freed = new Set<object>();
    for (const t of things) t.addEventListener('dispose', () => freed.add(t));
    own.dispose();
    expect([...things].filter((t) => !freed.has(t)).map((t) => (t as { type?: string }).type)).toEqual([]);
  });
});

describe('corals are shared out by how thickly they grow', () => {
  it('gives a small patch out in the sand its share, and bare ground nothing', () => {
    // A crest 20 m wide and one head 3 m across, 30 m away from it.
    const cover = (x: number, z: number): number => (x > 40 ? 0.9 : Math.hypot(x - 8, z - 15) < 1.5 ? 0.9 : 0);
    const at: [number, number][] = [];
    scatter({ x0: 0, x1: 60, z0: 0, z1: 30 }, cover, 600, random(5), (x, z) => at.push([x, z]));
    expect(at.length).toBeGreaterThan(520);
    expect(at.length).toBeLessThan(680);
    const onPatch = at.filter(([x, z]) => Math.hypot(x - 8, z - 15) < 1.5).length;
    // The patch is 7 m2 of 607 m2 of cover: about 7 heads.
    expect(onPatch).toBeGreaterThanOrEqual(3);
    expect(onPatch).toBeLessThanOrEqual(14);
    for (const [x, z] of at) expect(cover(x, z)).toBeGreaterThan(0);
  });

  it('leaves no bare stretch on an even crest: every 5 m square of it holds some', () => {
    const at: [number, number][] = [];
    scatter({ x0: 0, x1: 30, z0: 0, z1: 30 }, () => 0.8, 450, random(9), (x, z) => at.push([x, z]));
    for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) {
      expect(at.filter(([x, z]) => Math.floor(x / 5) === i && Math.floor(z / 5) === j).length, `${i},${j}`).toBeGreaterThan(3);
    }
  });

  it('is the same every time from the same seed', () => {
    const run = (): string => { const out: string[] = []; scatter(AREA, (x) => (x < 26 ? 0.9 : 0), 100, random(3), (x, z) => out.push(`${x.toFixed(5)},${z.toFixed(5)}`)); return out.join(' '); };
    expect(run()).toBe(run());
  });
});

describe('a clam at an exact point', () => {
  it('is the first clam, stands exactly there on the reef\'s own ground or at the height given, with no coral on top of it', () => {
    const own = new Owned();
    const r = build(own, { clamsAt: [{ x: 12.25, z: 14.5 }, { x: 6, z: 6, y: -1.4 }] });
    const clams = r.census.filter((c) => c.kind === 'giant-clam');
    expect(clams.length).toBe(4 + 2);
    expect(clams[0].at.x).toBe(12.25);
    expect(clams[0].at.z).toBe(14.5);
    expect(clams[0].at.y).toBeGreaterThanOrEqual(-2.2);
    expect(clams[0].at.y).toBeLessThan(-1);
    expect(clams[1].at.toArray()).toEqual([6, -1.4, 6]);
    for (const c of r.census) {
      if ((CORAL_SHAPES as readonly string[]).includes(c.kind)) for (const k of clams.slice(0, 2)) expect(Math.hypot(c.at.x - k.at.x, c.at.z - k.at.z)).toBeGreaterThanOrEqual(0.75);
    }
    // And it closes like any other.
    expect(r.wave(clams[0].at.clone().add(new Vector3(0, 0.4, 0)))).toBeGreaterThanOrEqual(1);
    own.dispose();
  });
});

describe('near and far versions of the reef', () => {
  const tris = (g: BufferGeometry): number => g.index!.count / 3;

  it('every far coral is the same coral in at most 30% of the triangles and never more than 200, no taller', () => {
    for (const k of CORAL_SHAPES) {
      const near = coralShape(k, random(21));
      const far = coralShape(k, random(21), 'far');
      expect(tris(far) / tris(near), k).toBeLessThanOrEqual(0.3);
      expect(tris(far), k).toBeLessThanOrEqual(200);
      near.computeBoundingBox();
      far.computeBoundingBox();
      expect(far.boundingBox!.max.y, k).toBeLessThanOrEqual(near.boundingBox!.max.y + 0.03);
      expect(far.boundingBox!.max.y, k).toBeGreaterThan(near.boundingBox!.max.y * 0.6);
      for (const name of ['position', 'normal', 'tip', 'shade', 'grow']) expect(far.getAttribute(name), `${k} ${name}`).toBeDefined();
      near.dispose();
      far.dispose();
    }
  });

  it('draws in full only the heads within about 12 m of the eye, and every head exactly once', () => {
    const own = new Owned();
    const r = build(own, { heads: 300 });
    const cam = new PerspectiveCamera();
    const count = (): { near: number; far: number; furthestNear: number; nearestFar: number } => {
      const out = { near: 0, far: 0, furthestNear: 0, nearestFar: Infinity };
      const m = new Matrix4();
      const p = new Vector3();
      r.group.traverse((o: Object3D) => {
        const mesh = o as InstancedMesh;
        if (!mesh.isInstancedMesh || !mesh.name.startsWith('coral ')) return;
        const far = mesh.name.endsWith(' far');
        for (let i = 0; i < mesh.count; i++) {
          mesh.getMatrixAt(i, m);
          const d = p.setFromMatrixPosition(m).distanceTo(cam.position);
          if (far) { out.far++; out.nearestFar = Math.min(out.nearestFar, d); } else { out.near++; out.furthestNear = Math.max(out.furthestNear, d); }
        }
      });
      return out;
    };
    const heads = r.census.filter((c) => (CORAL_SHAPES as readonly string[]).includes(c.kind)).length;
    // Before the first frame everything is the far version.
    expect(count().near).toBe(0);
    expect(count().far).toBe(heads);
    cam.position.set(10, -1, 10);
    r.update(0.016, 1, cam, null, false);
    const a = count();
    expect(a.near + a.far).toBe(heads);
    expect(a.near).toBeGreaterThan(20);
    expect(a.far).toBeGreaterThan(20);
    expect(a.furthestNear).toBeLessThanOrEqual(13);
    expect(a.nearestFar).toBeGreaterThanOrEqual(11);
    // Half a metre on, nothing is sorted again; three metres on it is, and still every head once.
    cam.position.set(13, -1, 10);
    r.update(0.016, 1.1, cam, null, false);
    const b = count();
    expect(b.near + b.far).toBe(heads);
    expect(b.furthestNear).toBeLessThanOrEqual(13);
    expect(b.nearestFar).toBeGreaterThanOrEqual(11);
    own.dispose();
  });
});

describe('anthias where the swimmer is', () => {
  it('picks a free head between 1.6 and 5 m from her, ahead rather than behind', () => {
    const me = new Vector3(0, -0.3, 0);
    const ahead = new Vector3(1, 0, 0);
    const tops = [new Vector3(1, -1, 0), new Vector3(-2.6, -1, 0), new Vector3(2.6, -1, 0.2), new Vector3(9, -1, 0)];
    expect(nextHead(tops, me, ahead, [])).toBe(tops[2]);
    // Taken already: the next best is the one behind her.
    expect(nextHead(tops, me, ahead, [new Vector3(2.6, -0.7, 0.2)])).toBe(tops[1]);
    expect(nextHead([tops[0], tops[3]], me, ahead, [])).toBeNull();
  });

  it('a cloud that settles on a new head comes up out of it over two seconds', () => {
    const s = new Shoal('anthias', new Vector3(40, -2, 0), 1, 75, 1, 0.6);
    s.update(5, null);
    expect(s.grown).toBe(1);
    s.settle(new Vector3(3, -1.2, 0), 5);
    s.update(5, null);
    expect(s.grown).toBe(0);
    expect(Math.hypot(s.at.x - 3, s.at.z)).toBeLessThan(1.2);
    s.update(6, null);
    expect(s.grown).toBeCloseTo(0.5, 6);
    s.update(8, null);
    expect(s.grown).toBe(1);
  });

  it('within a few seconds of her swimming over the reef, clouds of anthias are within 3 m of her and never nearer than 1.2 m', () => {
    const own = new Owned();
    const r = build(own, { heads: 300 });
    const cam = new PerspectiveCamera();
    const me = new Vector3(11, -0.3, 16);
    cam.position.set(9, -0.8, 16);
    cam.lookAt(14, -1.2, 16);
    cam.updateMatrixWorld();
    for (let i = 0; i < 300; i++) r.update(1 / 60, 10 + i / 60, cam, me, true);
    const clouds = r.census.filter((c) => c.kind === 'anthias').map((c) => Math.hypot(c.at.x - me.x, c.at.z - me.z));
    const near = clouds.filter((d) => d <= ANTHIAS.to + 1.5);
    expect(near.length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...clouds)).toBeLessThanOrEqual(3.3);
    for (const d of clouds) expect(d).toBeGreaterThanOrEqual(1 + 1.2 - 1e-6);
    own.dispose();
  });
});

describe('the reef from above, for the mirror under the surface', () => {
  it('is handed to the sea, shows something where coral stands and nothing over bare sand', () => {
    const own = new Owned();
    const w = water({ mode: 'sea', level: 0, depth: (x, z) => -bed(x, z), area: { x0: -50, x1: 80, z0: -50, z1: 80 }, palette: PALETTES.reef, own });
    let got: { picture: Texture; area: { x0: number } } | null = null;
    const mirror = w.mirror!;
    w.mirror = (picture, area) => { got = { picture, area }; mirror(picture, area); };
    reef({ water: w, bed, cover: (x) => (x < 14 ? 0.9 : 0), area: AREA, heads: 200, rock: 60, clams: 2, anemone: { x: 10, z: 10 }, ray: { x: 5, z: 25 }, turtle: null, seed: 7, own });
    expect(got).not.toBeNull();
    const t = got!.picture as unknown as { image: { data: Uint8Array; width: number; height: number } };
    const { data, width, height } = t.image;
    let covered = 0;
    let bare = 0;
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      const a = data[(j * width + i) * 4 + 3];
      if (i < width * (13 / 30)) covered += a > 0 ? 1 : 0;
      if (i > width * (17 / 30)) bare += a;
    }
    expect(covered).toBeGreaterThan(width * height * 0.05);
    expect(bare).toBe(0);
    own.dispose();
  });

  it('an empty reef gives a clear picture', () => {
    const t = fromAbove(AREA, [], Object.fromEntries(CORAL_SHAPES.map((k) => [k, []])) as never);
    expect(Array.from(t.image.data as Uint8Array).every((v) => v === 0)).toBe(true);
    t.dispose();
  });
});

describe('under water nothing is drawn past what can be seen', () => {
  it('an eye under the surface gets only the heads within 45 m; above it, all of them again', () => {
    const own = new Owned();
    const long = { x0: 0, x1: 20, z0: 0, z1: 160 };
    const w = water({ mode: 'sea', level: 0, depth: () => 2, area: { x0: -50, x1: 80, z0: -50, z1: 220 }, palette: PALETTES.reef, own });
    const r = reef({ water: w, bed: () => -2, cover: () => 0.8, area: long, heads: 400, rock: 0, clams: 0, anemone: { x: 10, z: 10 }, ray: { x: 5, z: 25 }, turtle: null, seed: 4, own });
    const heads = r.census.filter((c) => (CORAL_SHAPES as readonly string[]).includes(c.kind)).length;
    const cam = new PerspectiveCamera();
    const drawn = (): { n: number; furthest: number } => {
      let n = 0;
      let furthest = 0;
      const m = new Matrix4();
      const p = new Vector3();
      r.group.traverse((o: Object3D) => {
        const mesh = o as InstancedMesh;
        if (!mesh.isInstancedMesh || !mesh.name.startsWith('coral ') || !mesh.visible) return;
        for (let i = 0; i < mesh.count; i++) { mesh.getMatrixAt(i, m); furthest = Math.max(furthest, p.setFromMatrixPosition(m).distanceTo(cam.position)); n++; }
      });
      return { n, furthest };
    };
    cam.position.set(10, -1, 10);
    w.update(0.016, 1, cam.position);
    expect(w.view.under).toBe(true);
    r.update(0.016, 1, cam, null, true);
    const under = drawn();
    expect(under.furthest).toBeLessThanOrEqual(LOD.sight);
    expect(under.n).toBeLessThan(heads * 0.5);
    expect(under.n).toBeGreaterThan(40);
    // Her head comes up: without moving a metre, the whole reef is there again.
    cam.position.set(10, 0.6, 10);
    w.update(0.016, 1.1, cam.position);
    r.update(0.016, 1.1, cam, null, false);
    expect(drawn().n).toBe(heads);
    own.dispose();
  });
});
