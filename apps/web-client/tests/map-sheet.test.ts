import { describe, expect, it } from 'vitest';
import type { Road } from '../src/open/types';
import { HARBOR_SHEET, MAP_AREA, mapFrame, whereIs } from '../src/ui/map';
import { frameFor, roadLabel, sheetFrom, whereFrom, type SheetData } from '../src/ui/map-sheet';

/** A canvas context that only writes down what was asked of it. */
function recorder(): { ctx: CanvasRenderingContext2D; calls: { name: string; args: unknown[] }[] } {
  const calls: { name: string; args: unknown[] }[] = [];
  const gradient = { addColorStop: () => {} };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (store, name: string) => {
      if (name in store) return store[name];
      if (name.startsWith('create')) return () => gradient;
      return (...args: unknown[]) => { calls.push({ name, args }); };
    },
    set: (store, name: string, value) => { store[name] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

const quay: Road = { id: 'quay', name: 'Quay Road', kind: 'street', width: 7, pavement: 2, points: [{ x: -50, z: 0 }, { x: 50, z: 0 }] };
const track: Road = { id: 'track', name: '', kind: 'coast', width: 4, pavement: 0, points: [{ x: 0, z: 10 }, { x: 10, z: 40 }, { x: 0, z: 80 }] };
const data = (): SheetData => ({
  name: 'Map of Somewhere', area: { x0: -100, x1: 100, z0: -50, z1: 100 },
  title: { text: 'Somewhere', x: 0, z: 90 },
  washes: [
    { shape: { x0: 60, x1: 100, z0: -50, z1: 100 }, fill: '#16283a', texture: 'waves' },
    { shape: [{ x: -90, z: 20 }, { x: -40, z: 20 }, { x: -60, z: 60 }], fill: '#26382a', edge: '#a7c79a66', texture: 'dots' },
    { shape: { x0: -40, x1: 40, z0: -40, z1: -10 }, fill: '#332e29', texture: 'hatch' },
  ],
  roads: [quay, track],
  labels: [{ text: 'Gardens', x: -65, z: 35 }, { text: 'Old town', x: 0, z: -25, big: true }],
  pins: [{ text: 'Home', x: 10, z: -8 }],
  where: {
    roads: [quay, track],
    areas: [{ shape: { x0: -90, x1: -40, z0: 20, z1: 60 }, phrase: 'in the gardens' }],
    landmarks: [{ x: 0, z: 80, name: 'the spring' }, { x: -80, z: -40, name: 'the gate', reach: 5 }],
    water: (x) => x > 60, afloat: 'out on the lake', nowhere: 'out in the sand',
  },
});

describe('map frame', () => {
  it('fits any area into a canvas, keeping its shape and a margin', () => {
    const area = { x0: -100, x1: 100, z0: -50, z1: 100 };
    const f = frameFor(area, 420, 300, 10);
    expect(f.scale).toBeCloseTo(Math.min(400 / 200, 280 / 150));
    // The whole area is inside the margin, centred on the longer side.
    expect(f.y(-50)).toBeCloseTo(10);
    expect(f.y(100)).toBeCloseTo(290);
    expect(f.x(-100)).toBeGreaterThanOrEqual(10);
    expect(f.x(100)).toBeLessThanOrEqual(410);
    expect(f.x(-100) - 0).toBeCloseTo(420 - f.x(100));
  });

  it("is what Harbor's frame has always been", () => {
    const a = mapFrame(640, 400);
    const b = frameFor(MAP_AREA, 640, 400, 10);
    expect([a.scale, a.x(12), a.y(-30)]).toEqual([b.scale, b.x(12), b.y(-30)]);
  });
});

describe('where a point is, in words', () => {
  const where = whereFrom(data().where);
  it('says the road underfoot first, then named ground, a landmark, water, a road near by', () => {
    expect(where(0, 0)).toBe('on Quay Road');
    expect(where(10, 5)).toBe('on Quay Road');
    expect(where(-65, 35)).toBe('in the gardens');
    expect(where(-8, 72)).toBe('near the spring');
    expect(where(80, 60)).toBe('out on the lake');
    expect(where(-20, 14)).toBe('near Quay Road');
    expect(where(-80, -20)).toBe('out in the sand');
  });
  it("keeps to a landmark's own reach, and never names a road that has no name", () => {
    expect(where(-80, -37)).toBe('near the gate');
    expect(where(-80, -30)).toBe('out in the sand');
    // On the unnamed track, well away from everything else.
    expect(where(10, 40)).toBe('out in the sand');
  });
  it('says something everywhere, with no roads at all', () => {
    expect(whereFrom({ roads: [], nowhere: 'on the ice' })(3, 4)).toBe('on the ice');
  });
});

describe('a sheet drawn from data', () => {
  it('writes every name on a large chart and leaves the big-only ones and the pins off a small one', () => {
    const sheet = sheetFrom(data());
    expect(sheet.name).toBe('Map of Somewhere');
    expect(sheet.whereIs(0, 0)).toBe('on Quay Road');
    const text = (w: number, h: number): string[] => {
      const { ctx, calls } = recorder();
      sheet.draw(ctx, frameFor(sheet.area, w, h));
      return calls.filter((c) => c.name === 'fillText').map((c) => String(c.args[0]));
    };
    const large = text(900, 600);
    for (const t of ['Quay Road', 'Gardens', 'Old town', 'Home', 'SOMEWHERE', 'N']) expect(large).toContain(t);
    const small = text(300, 200);
    expect(small).toContain('Gardens');
    expect(small).toContain('Quay Road');
    expect(small).not.toContain('Old town');
    expect(small).not.toContain('Home');
  });

  it('draws the same thing every time: nothing on a chart is random', () => {
    const sheet = sheetFrom(data());
    const run = (): string => { const { ctx, calls } = recorder(); sheet.draw(ctx, frameFor(sheet.area, 640, 420)); return JSON.stringify(calls); };
    expect(run()).toBe(run());
  });

  it('keeps every stroke on finite coordinates', () => {
    const { ctx, calls } = recorder();
    const sheet = sheetFrom(data());
    sheet.draw(ctx, frameFor(sheet.area, 640, 420));
    for (const c of calls) for (const a of c.args) if (typeof a === 'number') expect(Number.isFinite(a), c.name).toBe(true);
    expect(calls.filter((c) => c.name === 'lineTo').length).toBeGreaterThan(50);
  });

  it('turns a road name to lie along its road, never upside down', () => {
    const down: Road = { ...quay, points: [{ x: 0, z: 0 }, { x: -40, z: 40 }] };
    const l = roadLabel(down);
    expect(l).toMatchObject({ x: -20, z: 20 });
    expect(Math.abs(l.angle)).toBeLessThanOrEqual(Math.PI / 2);
    expect(roadLabel(quay, 0.25)).toMatchObject({ x: -25, z: 0, angle: 0 });
  });
});

describe("Harbor's chart behind the same interface", () => {
  it('is the functions the journal always used', () => {
    expect(HARBOR_SHEET.name).toBe('Map of Harbor');
    expect(HARBOR_SHEET.area).toBe(MAP_AREA);
    expect(HARBOR_SHEET.whereIs).toBe(whereIs);
    expect(HARBOR_SHEET.whereIs(-20, 90)).toBe('on the pier');
  });
});
