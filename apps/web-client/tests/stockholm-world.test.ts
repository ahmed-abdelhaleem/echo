import { describe, expect, it } from 'vitest';
import { crowdNetwork } from '../src/places/stockholm/people';
import { HUT, HUTS, ICE, RINK, SPOTS, walkable } from '../src/places/stockholm/plan';
import { LOOKS, SLOT } from '../src/places/stockholm/sky';
import { Batch, Frame } from '../src/places/stockholm/batch';
import { drift } from '../src/places/stockholm/snowy';
import { MeshStandardMaterial } from 'three';

/** Gamla stan's world: the paths its people walk, its light, and what the stories stand on. */
describe('stockholm world', () => {
  const net = crowdNetwork();

  it('walks its people only on free ground', () => {
    expect(net.nodes.length).toBeGreaterThan(120);
    for (const [i, n] of net.nodes.entries()) expect(walkable(n.x, n.z), `node ${i} at ${n.x},${n.z}`).toBe(true);
    for (const l of net.links) {
      const a = net.nodes[l.a];
      const b = net.nodes[l.b];
      const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5);
      for (let k = 1; k < n; k++) {
        const x = a.x + ((b.x - a.x) * k) / n;
        const z = a.z + ((b.z - a.z) * k) / n;
        expect(walkable(x, z), `link ${l.a}-${l.b} at ${x.toFixed(1)},${z.toFixed(1)}`).toBe(true);
      }
    }
  });

  it('joins every path into one network, from the rink to the cliff path', () => {
    const next = new Map<number, number[]>();
    for (const l of net.links) {
      next.set(l.a, [...(next.get(l.a) ?? []), l.b]);
      next.set(l.b, [...(next.get(l.b) ?? []), l.a]);
    }
    const seen = new Set([0]);
    const todo = [0];
    while (todo.length) for (const n of next.get(todo.pop()!) ?? []) if (!seen.has(n)) { seen.add(n); todo.push(n); }
    const lost = net.nodes.filter((_, i) => !seen.has(i));
    expect(lost, JSON.stringify(lost.slice(0, 6))).toEqual([]);
    const near = (p: { x: number; z: number }): boolean => net.nodes.some((n) => Math.hypot(n.x - p.x, n.z - p.z) < 12);
    for (const id of ['rinkGate', 'cliffView', 'tree', 'ferryBerth', 'homeDoor', 'slussenSteps'] as const) expect(near(SPOTS[id]), id).toBe(true);
  });

  it('keeps the walkers off the ice and out of the huts', () => {
    for (const n of net.nodes) {
      expect(n.x > ICE.x0 && n.x < ICE.x1 && n.z > ICE.z0 && n.z < ICE.z1, `${n.x},${n.z}`).toBe(false);
      for (const h of HUTS) expect(Math.abs(n.x - h.x) < HUT.depth / 2 && Math.abs(n.z - h.z) < HUT.width / 2, `${n.x},${n.z} in ${h.id}`).toBe(false);
    }
    expect(RINK.x1 - RINK.x0).toBeGreaterThan(ICE.x1 - ICE.x0);
  });

  it('heaps snow against a wall as one whole, soft surface, clear of the door', () => {
    // The drifts were once loose facets, every corner drawn afresh: cracks between them, and a look of dropped cardboard.
    const batch = new Batch({ snow: new MeshStandardMaterial() }, new Set());
    const F = new Frame(batch, 0, 0, 0, 0);
    drift(F, 6, 0.6, 0.24, 77, [[2.2, 3.8]]);
    const b = batch.bucket('snow', 0, 0);
    const corners = b.pos.length / 3;
    expect(corners).toBeGreaterThan(60);
    const uses = new Map<string, { n: number; normals: Set<string> }>();
    for (let i = 0; i < corners; i++) {
      const key = [b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2]].map((v) => v.toFixed(4)).join(',');
      const u = uses.get(key) ?? { n: 0, normals: new Set<string>() };
      u.n++;
      u.normals.add([b.nor[i * 3], b.nor[i * 3 + 1], b.nor[i * 3 + 2]].map((v) => v.toFixed(3)).join(','));
      uses.set(key, u);
      // Nothing stands in the doorway, and nothing is higher than the heap may be.
      const x = b.pos[i * 3];
      if (x > 2.3 && x < 3.7) expect(b.pos[i * 3 + 1]).toBeLessThan(0.03);
      expect(b.pos[i * 3 + 1]).toBeLessThan(0.24 * 1.4 * 1.1 + 0.01);
    }
    // Shared corners (most are used by several faces), each with one normal: no cracks, no facets.
    expect(uses.size).toBeLessThan(corners / 3);
    for (const u of uses.values()) expect(u.normals.size).toBe(1);
  });

  it('lights each stretch as the design says: low sun, blue hour, night under cloud', () => {
    expect(SLOT).toEqual({ 'sth-day': 'golden', 'sth-blue': 'night', 'sth-night': 'late' });
    expect(LOOKS['sth-blue'].zenith).toBe(0x1f3560);
    // The noon sun stands about 7 degrees up, due south.
    const [x, y, z] = LOOKS['sth-day'].sun;
    expect(Math.asin(y / Math.hypot(x, y, z)) * 180 / Math.PI).toBeGreaterThan(5);
    expect(Math.asin(y / Math.hypot(x, y, z)) * 180 / Math.PI).toBeLessThan(9);
    expect(z).toBeGreaterThan(0.9);
    // Snow washes out under a strong fill: the night's is lower than the day's.
    expect(LOOKS['sth-night'].fill).toBeLessThan(LOOKS['sth-day'].fill);
  });
});
