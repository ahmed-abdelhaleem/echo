import { Vector3, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { Owned } from '../src/open/dispose';
import { GROUND_GLSL, MARKS, Trail, TRAIL_GLSL, TrailWindow, type Marker, type TexelRect } from '../src/open/trail';

/** The picture as the graphics card would hold it, one number a texel, for a small window. */
class Raster {
  readonly cells: Float32Array;
  constructor(readonly w: TrailWindow) { this.cells = new Float32Array(w.res * w.res); }
  /** Where world (x, z) lands in the wrapped picture. */
  index(x: number, z: number): number {
    const n = this.w.res;
    const i = ((Math.floor(x / this.w.texel) % n) + n) % n;
    const j = ((Math.floor(z / this.w.texel) % n) + n) % n;
    return j * n + i;
  }
  stamp(x: number, z: number): void { if (this.w.contains(x, z)) this.cells[this.index(x, z)] = 1; }
  read(x: number, z: number): number { return this.w.contains(x, z) ? this.cells[this.index(x, z)] : 0; }
  clear(rects: TexelRect[]): void {
    const n = this.w.res;
    for (const r of rects) for (let j = r.y0; j < r.y1; j++) for (let i = r.x0; i < r.x1; i++) this.cells[j * n + i] = 0;
  }
  follow(x: number, z: number): void { this.clear(this.w.follow(x, z)); }
}

describe('trail window', () => {
  it('clears the whole picture the first time and after a jump longer than itself', () => {
    const w = new TrailWindow(64, 64);
    expect(w.follow(0, 0)).toEqual([{ x0: 0, y0: 0, x1: 64, y1: 64 }]);
    expect(w.follow(3, 0).length).toBe(1);
    expect(w.follow(200, 0)).toEqual([{ x0: 0, y0: 0, x1: 64, y1: 64 }]);
  });

  it('clears only the strips that come into the window, wrapped round the picture', () => {
    const w = new TrailWindow(64, 64);
    w.follow(0.4, 0.4);
    // Three metres east: the three columns that now hold the east edge.
    const east = w.follow(3.4, 0.4);
    expect(east).toHaveLength(1);
    const cols = east[0].x1 - east[0].x0;
    expect(cols).toBe(3);
    expect(east[0].y1 - east[0].y0).toBe(64);
    // A move that crosses the picture's edge is split in two.
    const w2 = new TrailWindow(64, 64);
    w2.follow(-30.6, 0);
    const across = w2.follow(-27.6, -2);
    const columns = across.filter((r) => r.y1 - r.y0 === 64 && r.x1 - r.x0 < 64);
    const rows = across.filter((r) => r.x1 - r.x0 === 64 && r.y1 - r.y0 < 64);
    expect(columns.reduce((s, r) => s + r.x1 - r.x0, 0)).toBe(3);
    expect(rows.reduce((s, r) => s + r.y1 - r.y0, 0)).toBe(2);
    for (const r of across) { expect(r.x0).toBeGreaterThanOrEqual(0); expect(r.x1).toBeLessThanOrEqual(64); expect(r.y0).toBeGreaterThanOrEqual(0); expect(r.y1).toBeLessThanOrEqual(64); }
  });

  it('keeps a mark for as long as the window holds it, over a 64 m walk, and never shows it anywhere else', () => {
    const w = new TrailWindow(64, 64);
    const r = new Raster(w);
    r.follow(0, 0);
    r.stamp(5.5, 2.5);
    let x = 0;
    // Walk 64 m east in uneven steps, stamping a print at every step.
    const prints: [number, number][] = [];
    for (let k = 0; x < 64; k++) {
      x += 0.35 + (k % 5) * 0.4;
      r.follow(x, 0.7 * Math.sin(k));
      r.stamp(x, 0);
      prints.push([x, 0]);
      const held = w.contains(5.5, 2.5);
      expect(r.read(5.5, 2.5)).toBe(held ? 1 : 0);
    }
    // The first mark left the window half way; whatever now lies where it was in the picture is new ground.
    expect(w.contains(5.5, 2.5)).toBe(false);
    expect(r.cells[r.index(5.5, 2.5)]).toBe(0);
    // Every print still inside the window is still there; nothing else is marked.
    let marked = 0;
    for (const [px, pz] of prints) if (w.contains(px, pz)) { expect(r.read(px, pz)).toBe(1); marked++; }
    expect(marked).toBeGreaterThan(10);
    const inside = prints.filter(([px, pz]) => w.contains(px, pz)).map(([px, pz]) => r.index(px, pz));
    expect([...r.cells].filter((v, i) => v === 1 && !inside.includes(i))).toEqual([]);
    // Walking back 64 m brings no ghosts: the old ground is empty where nothing was stamped since.
    for (let k = 0; k < 40; k++) { x -= 1.6; r.follow(x, 0); }
    expect(r.read(5.5, 2.5)).toBe(0);
  });

  it('is centred on whom it follows, in whole texels', () => {
    const w = new TrailWindow(64, 2048);
    w.follow(10.01, -7.3);
    expect(Math.abs(w.centre.x - 10.01)).toBeLessThanOrEqual(w.texel);
    expect(Math.abs(w.centre.z + 7.3)).toBeLessThanOrEqual(w.texel);
    expect(w.contains(10 + 31.9, -7.3)).toBe(true);
    expect(w.contains(10 + 32.2, -7.3)).toBe(false);
  });
});

/** Just enough of a renderer to watch what the trail asks of it. */
function fakeRenderer(): WebGLRenderer & { log: string[] } {
  const log: string[] = [];
  let target: unknown = null;
  return {
    log, autoClear: true,
    getRenderTarget: () => target,
    setRenderTarget: (t: unknown) => { target = t; log.push(t ? 'target' : 'screen'); },
    clear: () => log.push('clear'),
    render: () => log.push('render'),
    getClearColor: (c: unknown) => c,
    getClearAlpha: () => 1,
    setClearColor: () => undefined,
  } as unknown as WebGLRenderer & { log: string[] };
}

describe('trail', () => {
  it('draws the marks made since the last frame in one draw, and clears only new ground', () => {
    const r = fakeRenderer();
    const own = new Owned();
    const t = new Trail(r, own);
    // Nothing is marked before the window knows where it is.
    t.stamp(10, 10, 'foot', 0);
    expect(t.pending).toBe(0);
    // Away from the picture's seam (world multiples of 64 m), where a mark is drawn twice.
    t.update(new Vector3(10, 0, 10));
    expect(r.log.filter((x) => x === 'clear')).toHaveLength(1);
    expect(r.log).not.toContain('render');
    r.log.length = 0;
    t.stamp(11, 11, 'foot', 0.3);
    t.stamp(12, 11, 'foot', 0.3);
    t.drag('w', 10, 13, 'wheel');
    t.drag('w', 10.5, 13, 'wheel');
    expect(t.pending).toBe(3);
    t.update(new Vector3(10, 0, 10));
    expect(r.log.filter((x) => x === 'render')).toHaveLength(1);
    expect(r.log.filter((x) => x === 'clear')).toHaveLength(0);
    expect(t.drawn).toBe(3);
    // It leaves the renderer drawing where it was.
    expect(r.log[r.log.length - 1]).toBe('screen');
    r.log.length = 0;
    t.update(new Vector3(10, 0, 10));
    expect(r.log).toEqual([]);
    own.dispose();
    t.stamp(11, 11, 'foot', 0);
    expect(t.pending).toBe(0);
  });

  it('stamps a mark near the picture edge on both sides of it', () => {
    const t = new Trail(fakeRenderer(), new Owned(), { size: 64, res: 1024 });
    t.update(new Vector3(64, 0, 64));
    t.stamp(64.02, 80, 'foot', 0);
    expect(t.pending).toBe(2);
    t.stamp(64.02, 64.03, 'foot', 0);
    expect(t.pending).toBe(6);
  });

  it('joins a rolling wheel into one rut and starts afresh after a jump', () => {
    const t = new Trail(fakeRenderer(), new Owned());
    t.update(new Vector3(10, 0, 10));
    t.drag('a', 5, 10, 'wheel');
    t.drag('a', 5.05, 10, 'wheel');
    expect(t.pending).toBe(0);
    t.drag('a', 5.5, 10, 'wheel');
    expect(t.pending).toBe(1);
    t.drag('a', 14, 10, 'wheel');
    expect(t.pending).toBe(1);
    t.lift('a');
    t.drag('a', 14.5, 10, 'wheel');
    expect(t.pending).toBe(1);
  });

  it('hears the feet of the player and the nearest eight, and lets go of the rest', () => {
    const t = new Trail(fakeRenderer(), new Owned());
    t.update(new Vector3(10, 0, 10));
    const listening = new Set<number>();
    const people: (Marker & { id: number; step(): void })[] = Array.from({ length: 14 }, (_, id) => {
      let fn: ((side: 'L' | 'R', s: number, at: Vector3) => void) | null = null;
      const position = new Vector3(10 + id * 2, 0, 10);
      return {
        id, position,
        feet: { listen: (f) => { fn = f; listening.add(id); return () => { listening.delete(id); fn = null; }; } },
        forward: (out: Vector3) => out.set(0, 0, 1),
        step: () => fn?.('L', 1, position),
      };
    });
    // The player is far off; the others are nearest to the focus at the origin.
    people[0].position.set(30, 0, 10);
    t.watch(people, new Vector3(10, 0, 10));
    expect(listening.size).toBe(9);
    expect(listening.has(0)).toBe(true);
    expect(listening.has(13)).toBe(false);
    people[1].step();
    expect(t.pending).toBe(1);
    people[1].position.set(100, 0, 10);
    t.watch(people, new Vector3(10, 0, 10));
    expect(listening.has(1)).toBe(false);
    expect(listening.size).toBe(9);
    t.dispose();
    expect(listening.size).toBe(0);
  });

  it('has a shape for every kind of mark and the code materials read', () => {
    for (const m of Object.values(MARKS)) { expect(m.half[0]).toBeGreaterThan(0); expect(m.strength).toBeGreaterThan(0); }
    expect(TRAIL_GLSL).toContain('vec4 trailSample( vec2 p )');
    expect(GROUND_GLSL).toContain('#ifndef OG_GROUND');
    expect(GROUND_GLSL).toContain('float ogGlint(');
  });
});
