import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AUDIENCE, CLEARANCE, LIFE_CLIPS } from '../src/places/town-life';
import { SPOTS } from '../src/places/town-plan';

const clips = new Set((JSON.parse(readFileSync('public/assets/people/clips.json', 'utf8')) as { clips: { name: string }[] }).clips.map((c) => c.name));

describe('town life', () => {
  it('only plays clips that were converted', () => {
    for (const name of LIFE_CLIPS) expect(clips.has(name), name).toBe(true);
  });

  it('keeps the agreed room round the player and story people', () => {
    expect(CLEARANCE).toBeGreaterThanOrEqual(0.8);
  });

  it('puts the busker audience in front of him (he faces north), apart from each other', () => {
    for (const a of AUDIENCE) {
      const d = Math.hypot(a.x - SPOTS.busker.x, a.z - SPOTS.busker.z);
      expect(d).toBeGreaterThan(2.5);
      expect(d).toBeLessThan(5);
      expect(a.z).toBeLessThan(SPOTS.busker.z - 1);
    }
    for (let i = 0; i < AUDIENCE.length; i++) for (let j = i + 1; j < AUDIENCE.length; j++) expect(Math.hypot(AUDIENCE[i].x - AUDIENCE[j].x, AUDIENCE[i].z - AUDIENCE[j].z)).toBeGreaterThan(0.9);
  });
});

describe('traffic lights', async () => {
  const { CYCLE, GREEN, signalAt, untilGreen, walkAt } = await import('../src/places/town-lights');
  const j = { x: -60, z: 48 };
  it('never shows green both ways at once, and lets people cross only on red', () => {
    for (let t = 0; t < CYCLE * 2; t += 0.25) {
      expect(signalAt(j, 'x', t) === 'green' && signalAt(j, 'z', t) === 'green').toBe(false);
      expect(walkAt(j, 'x', t)).toBe(signalAt(j, 'x', t) === 'red');
    }
  });
  it('counts down to green', () => {
    expect(untilGreen(j, 'x', 0)).toBe(0);
    expect(untilGreen(j, 'x', GREEN + 0.5)).toBeCloseTo(CYCLE - GREEN - 0.5, 5);
  });
});

describe('room for others', async () => {
  const { reserveSeat, seatReserved } = await import('../src/places/town-seats');
  const paths = await import('../src/places/town-life-paths');
  const { STALLS, STALL_Z } = await import('../src/places/town-market');
  it('keeps a seat while anyone holds a claim, and a bench id keeps both seats', () => {
    reserveSeat('prom-4a', true);
    reserveSeat('prom-4a', true);
    reserveSeat('prom-4a', false);
    expect(seatReserved('prom-4a')).toBe(true);
    reserveSeat('prom-4a', false);
    expect(seatReserved('prom-4a')).toBe(false);
    reserveSeat('park-2', true);
    expect(seatReserved('park-2a') && seatReserved('park-2b')).toBe(true);
    reserveSeat('park-2', false);
    expect(seatReserved('park-2a') || seatReserved('park-2b')).toBe(false);
  });
  it('never sends anyone to stand on the busker\'s case, and knows where the stalls are', () => {
    expect(paths.MARKET_STALLS).toEqual(STALLS);
    expect(paths.STALL_FRONT).toBe(STALL_Z);
    for (const q of paths.pastimes()) expect(Math.hypot(q.x - paths.BUSKER_CASE.x, q.z - paths.BUSKER_CASE.z)).toBeGreaterThan(paths.BUSKER_CASE.r + 0.9);
    expect(paths.pastimes().filter((q) => q.kind === 'stall').length).toBeGreaterThan(8);
  });
  it('brings people in just out of view and keeps them round the player', () => {
    expect(paths.SPAWN.far).toBeLessThanOrEqual(50);
    expect(paths.maySwap(paths.SPAWN.near + 1, false)).toBe(true);
    expect(paths.maySwap(paths.SPAWN.near + 1, true)).toBe(false);
    expect(paths.maySwap(paths.SPAWN.near - 1, false)).toBe(false);
  });
  it('crosses at the lights on every zebra drawn there', async () => {
    const { signalCrossings } = await import('../src/places/town-land-roads');
    const net = paths.network();
    for (const c of signalCrossings()) {
      const hit = net.nodes.some((n) => n.edges.some((e) => e.cross?.lights && Math.abs(e.cross.x - c.x) + Math.abs(e.cross.z - c.z) < 0.6 || (e.cross?.lights && Math.hypot((n.x + net.nodes[e.to].x) / 2 - c.x, (n.z + net.nodes[e.to].z) / 2 - c.z) < 0.6)));
      expect(hit, `${c.x},${c.z}`).toBe(true);
    }
  });
});
