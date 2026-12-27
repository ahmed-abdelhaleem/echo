import { Group, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Person, Seat } from '../src/character/person';
import { BUDGET, CLEARANCE, Crowd, CROWD_CLIPS, NETWORK_KEPT, networkWarning, type CrowdLink, type CrowdSpec, type NetworkLoss, type Pastime } from '../src/open/crowd';
import { benchSeats, SeatBook } from '../src/open/seats';
import type { Point } from '../src/open/types';

/**
 * A made-up street for the crowd: one road along x (|z| < 3.5) with a plain crossing at
 * x = -20 and one with lights at x = 20, pavements either side, a back lane each side, two
 * buildings, benches, and places to stop. Bodies are stand-ins that move where they are put,
 * so the crowd's own walking is what is tested.
 */
class StandIn {
  readonly object = new Group();
  yaw = 0;
  speed = 0;
  seat: Seat | null = null;
  seated = 0;
  lookTarget: Vector3 | null = null;
  lookStrength = 1;
  ground: (x: number, z: number) => number = () => 0;
  readonly clips = { get: (name: string) => { if (!CROWD_CLIPS.includes(name)) throw new Error(`clip ${name} is not in CROWD_CLIPS`); return { duration: 4 }; } };
  constructor(readonly style: 'f' | 'm') {}
  get position(): Vector3 { return this.object.position; }
  place(x: number, z: number, yaw: number): void { this.object.position.set(x, this.ground(x, z), z); this.yaw = yaw; this.speed = 0; }
  play(name: string): number { return this.clips.get(name).duration; }
  stopActs(): void {}
  wave(): number { return 2; }
  nod(): number { return 1; }
  setTint(): void {}
  update(): void {
    this.seated = this.seat ? 1 : 0;
    // A real body is carried onto its seat by `Person`; the stand-in jumps there.
    if (this.seat) this.object.position.set(this.seat.hip.x, this.seat.hip.y, this.seat.hip.z);
  }
}

const BUILDINGS = [{ x0: 5, x1: 25, z0: 10, z1: 20 }, { x0: -30, x1: -10, z0: -20, z1: -10 }];
const onRoad = (x: number, z: number): boolean => Math.abs(z) < 3.5 && Math.abs(x) <= 60;
const free = (x: number, z: number, r: number): boolean =>
  Math.abs(x) < 58 && Math.abs(z) < 58 && !BUILDINGS.some((b) => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r);
const nearCrossing = (x: number): boolean => Math.abs(x + 20) < 1.6 || Math.abs(x - 20) < 1.6;
const ground = (): number => 0;
/** Traffic along x has green for 10 s, then red for 10 s. */
const signal = (_node: string, _axis: 'x' | 'z', now: number): 'green' | 'red' => (Math.floor(now / 10) % 2 === 0 ? 'green' : 'red');

function town(count = 12): { spec: CrowdSpec; seats: SeatBook } {
  const nodes: Point[] = [];
  const links: CrowdLink[] = [];
  const node = (x: number, z: number): number => {
    const i = nodes.findIndex((n) => n.x === x && n.z === z);
    if (i >= 0) return i;
    nodes.push({ x, z });
    return nodes.length - 1;
  };
  const line = (z: number): void => { for (let x = -55; x < 55; x += 5) links.push({ a: node(x, z), b: node(x + 5, z) }); };
  for (const z of [-5, 5, -25, 25]) line(z);
  for (const x of [-50, 0, 50]) { links.push({ a: node(x, 5), b: node(x, 25) }, { a: node(x, -5), b: node(x, -25) }); }
  links.push({ a: node(-20, -5), b: node(-20, 5), cross: { axis: 'x' } });
  links.push({ a: node(20, -5), b: node(20, 5), cross: { axis: 'x', node: 'j' } });
  // Two that must be dropped: along the road without a crossing, and into a building.
  links.push({ a: node(0, -5), b: node(0, 5) });
  links.push({ a: node(15, 5), b: node(15, 15) });
  const seats = new SeatBook([
    ...benchSeats({ id: 'bench-w', x: -40, z: 7.5, yaw: Math.PI }, ground),
    ...benchSeats({ id: 'bench-e', x: 40, z: -7.5, yaw: 0 }, ground),
  ]);
  const pastimes: Pastime[] = [
    ...seats.all.map((s) => ({ kind: 'sit' as const, x: s.x, z: s.z, yaw: s.yaw, seat: s.id })),
    { kind: 'talk', x: -5, z: 8, yaw: 0 }, { kind: 'talk', x: 35, z: -8, yaw: 0 }, { kind: 'talk', x: -35, z: 22, yaw: 0 },
    { kind: 'window', x: 10, z: 8.6, yaw: 0 }, { kind: 'window', x: 16, z: 8.6, yaw: 0 }, { kind: 'stall', x: -15, z: -8.6, yaw: Math.PI },
    { kind: 'view', x: 45, z: 27, yaw: 0 }, { kind: 'phone', x: -45, z: -6.5, yaw: 0 }, { kind: 'look', x: 30, z: 6.5, yaw: 0 },
    // On the road: never used.
    { kind: 'look', x: 0, z: 0, yaw: 0 },
  ];
  const names = ['town_a', 'town_b', 'town_c', 'tourist', 'cyclist', 'volunteer', 'teen', 'fisher', 'elder', 'passerby', 'owner', 'visitor'];
  const bodies = [...names, ...names, { body: 'child_a', child: true }, { body: 'child_b', child: true }, { body: 'elder', old: true }, { body: 'fisher', old: true }];
  return {
    seats,
    spec: {
      network: { nodes, links }, pastimes, bodies, count: { 'siwa-morning': count, 'siwa-night': 3 }, seed: 7,
      ground, onRoad, free, seats, signal, talks: { 'siwa-morning': 2 },
    },
  };
}

function run(o: { count?: number; frames?: number; each?: (c: Crowd, frame: number, now: number, seats: SeatBook, player: Vector3) => void } = {}) {
  const { spec, seats } = town(o.count);
  const people = spec.bodies.map((b, i) => new StandIn(['town_b', 'tourist', 'volunteer', 'child_a', 'elder'].includes(typeof b === 'string' ? b : b.body) || i % 5 === 0 ? 'f' : 'm') as unknown as Person);
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 400);
  const scene = new Group();
  const crowd = new Crowd(spec, people, scene, camera);
  const player = new Vector3(-30, 0, 5.5);
  const look = (): void => { camera.position.set(player.x - 4, 2.2, player.z - 3); camera.lookAt(player.x + 2, 1.2, player.z); camera.updateMatrixWorld(); };
  look();
  crowd.begin('siwa-morning', player);
  const dt = 1 / 60;
  let now = 0;
  for (let f = 0; f < (o.frames ?? 600); f++) {
    now += dt;
    // The player strolls east along the north pavement and back.
    player.x = -30 + 60 * Math.abs(((now / 50) % 2) - 1);
    look();
    crowd.update(dt, now, camera.position, player);
    o.each?.(crowd, f, now, seats, player);
  }
  return { crowd, seats, scene, player };
}

const snapshot = (c: Crowd): string => JSON.stringify(c.census().map((p) => [p.body, p.state, +p.person.position.x.toFixed(6), +p.person.position.z.toFixed(6), +p.person.yaw.toFixed(6)]));

describe('open crowd', () => {
  it('builds its walking network without the links along the road or into a building', () => {
    const { spec } = town();
    const nodes = Crowd.network(spec);
    const at = (x: number, z: number): number => nodes.findIndex((n) => n.x === x && n.z === z);
    expect(at(15, 15)).toBe(-1);
    // The plain stretch over the road at x 0 is gone; the two crossings stay.
    expect(nodes[at(0, -5)].edges.some((e) => e.to === at(0, 5))).toBe(false);
    expect(nodes[at(-20, -5)].edges.find((e) => e.to === at(-20, 5))?.cross).toBeTruthy();
    expect(nodes[at(20, -5)].edges.find((e) => e.to === at(20, 5))?.cross?.node).toBe('j');
  });

  it('says so, while it is built, when the largest part of its network keeps under 80 percent of the nodes', () => {
    const build = (cut: boolean): { warned: string[]; nodes: number; asked: number } => {
      const { spec } = town();
      // Both crossings shut: the two pavements are no longer one network, and the south one is dropped without a word.
      const links = cut ? spec.network.links.filter((l) => !l.cross) : spec.network.links;
      const cutSpec = { ...spec, network: { nodes: spec.network.nodes, links } };
      const people = cutSpec.bodies.map(() => new StandIn('m') as unknown as Person);
      const warned: string[] = [];
      const warn = vi.spyOn(console, 'warn').mockImplementation((m: unknown) => { warned.push(String(m)); });
      try {
        const crowd = new Crowd(cutSpec, people, new Group(), new PerspectiveCamera());
        crowd.dispose();
      } finally { warn.mockRestore(); }
      return { warned, nodes: Crowd.network(cutSpec).length, asked: spec.network.nodes.length };
    };
    const whole = build(false);
    expect(whole.nodes / whole.asked).toBeGreaterThanOrEqual(NETWORK_KEPT);
    expect(whole.warned).toEqual([]);
    const cut = build(true);
    expect(cut.nodes / cut.asked).toBeLessThan(NETWORK_KEPT);
    expect(cut.warned.length).toBe(1);
    expect(cut.warned[0]).toMatch(/walking network keeps \d+ of \d+ nodes/);
    // It names where the dropped part is, so somebody can go and look.
    expect(cut.warned[0]).toMatch(/the others: \d+ at \(-?\d+, -?\d+\)/);
    const told: NetworkLoss = { asked: 0, kept: 0, blocked: 0, parts: [] };
    const { spec } = town();
    Crowd.network({ ...spec, network: { nodes: spec.network.nodes, links: spec.network.links.filter((l) => !l.cross) } }, told);
    expect(told.kept).toBe(cut.nodes);
    expect(told.parts.length).toBeGreaterThanOrEqual(2);
    expect(told.parts[0].nodes).toBe(told.kept);
    expect(networkWarning(told)).toBe(cut.warned[0]);
  });

  it('gives the same day twice from one seed: same census after 600 fixed frames', () => {
    const a = snapshot(run().crowd);
    const b = snapshot(run().crowd);
    expect(a).toBe(b);
    expect(JSON.parse(a).length).toBe(12);
  });

  it('keeps everyone out of buildings, off the road but on a crossing, and clear of the player', () => {
    const bad: string[] = [];
    let closest = Infinity;
    run({
      frames: 1800,
      each: (c, f, _now, _seats, player) => {
        for (const p of c.census()) {
          const { x, z } = p.person.position;
          if (!free(x, z, 0.05)) bad.push(`${f} ${p.body} in a building at ${x.toFixed(2)},${z.toFixed(2)}`);
          if (onRoad(x, z) && !nearCrossing(x)) bad.push(`${f} ${p.body} on the road at ${x.toFixed(2)},${z.toFixed(2)} (${p.state})`);
          if (p.state !== 'sit' && p.state !== 'talk') closest = Math.min(closest, Math.hypot(x - player.x, z - player.z));
        }
      },
    });
    expect(bad.slice(0, 5)).toEqual([]);
    expect(closest).toBeGreaterThan(CLEARANCE - 0.05);
  });

  it('crosses at the lights only when traffic has red', () => {
    const on = new Map<string, boolean>();
    const wrong: string[] = [];
    let crossings = 0;
    run({
      frames: 3600,
      each: (c, f, now) => {
        for (const p of c.census()) {
          const { x, z } = p.person.position;
          const id = `${p.body}:${c.census().indexOf(p)}`;
          const here = onRoad(x, z) && Math.abs(x - 20) < 1.6;
          if (here && !on.get(id)) {
            crossings++;
            if (p.state !== 'follow' && signal('j', 'x', now) !== 'red') wrong.push(`${f} ${id}`);
          }
          on.set(id, here);
        }
      },
    });
    expect(wrong).toEqual([]);
    expect(crossings).toBeGreaterThan(0);
  });

  it('sits only on free seats, one to a seat, and gets up when a seat is kept for somebody', () => {
    let onKept = 0;
    let shared = 0;
    let sat = 0;
    run({
      count: 16,
      frames: 5400,
      each: (c, f, _now, seats) => {
        const seated = c.census().filter((p) => p.state === 'sit');
        if (seated.some((p) => !p.person.seat)) throw new Error(`frame ${f}: sitting with no seat`);
        sat = Math.max(sat, seated.length);
        const spots = seated.map((p) => `${p.person.seat!.hip.x.toFixed(2)},${p.person.seat!.hip.z.toFixed(2)}`);
        if (new Set(spots).size !== spots.length) shared++;
        if (f === 2400) for (const id of ['bench-w', 'bench-e']) seats.reserve(id, true);
        // Ten seconds to get up and go.
        if (f > 2400 + 600) onKept += seated.length;
      },
    });
    expect(shared).toBe(0);
    expect(sat).toBeGreaterThan(0);
    expect(onKept).toBe(0);
  });

  it('stays within the drawing budget with a full crowd', () => {
    let over = '';
    run({
      count: 28,
      frames: 900,
      each: (c, f) => {
        const s = c.stats;
        if (s.drawn > BUDGET.drawn || s.full > BUDGET.full || s.shadows > BUDGET.shadows) over ||= `${f} ${JSON.stringify(s)}`;
      },
    });
    expect(over).toBe('');
  });

  it('lets a story keep a patch of ground clear and take bodies out of the crowd', () => {
    const patch = { x: -10, z: 5.2, r: 1.2 };
    let inside = 0;
    const { crowd, scene } = run({
      frames: 1800,
      each: (c, f) => {
        if (f === 0) { c.keepClear('case', patch); c.reserve('cyclist'); c.reset(new Vector3(-30, 0, 5.5)); }
        for (const p of c.census()) if (Math.hypot(p.person.position.x - patch.x, p.person.position.z - patch.z) < patch.r) inside++;
      },
    });
    expect(inside).toBe(0);
    const near = crowd.peopleNear(0, 0, 200);
    expect(near.length).toBe(crowd.census().length);
    crowd.dispose();
    expect(scene.children.length).toBe(0);
  });

  it('scatters the first people of a stretch at named spots far from the player, and keeps them there', () => {
    const at = (spot: { x: number; z: number; r: number }, c: Crowd): number => c.census().filter((p) => Math.hypot(p.person.position.x - spot.x, p.person.position.z - spot.z) < spot.r + 15).length;
    const square = { x: 45, z: 25, r: 8, weight: 3 };
    const lane = { x: 45, z: -25, r: 8 };
    const day = (scatter: boolean): { start: number; after: number; lane: number; census: string; total: number } => {
      const { spec } = town(12);
      if (scatter) spec.scatter = { spots: [square, lane], share: 0.5 };
      const people = spec.bodies.map((_, i) => new StandIn(i % 2 ? 'f' : 'm') as unknown as Person);
      const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 400);
      const crowd = new Crowd(spec, people, new Group(), camera);
      // The player at the far west end, looking west: the square is 90 m off and unseen.
      const player = new Vector3(-45, 0, 5.5);
      camera.position.set(-41, 2.2, 5.5);
      camera.lookAt(-60, 1.2, 5.5);
      camera.updateMatrixWorld();
      crowd.begin('siwa-morning', player);
      const start = at(square, crowd);
      const lanes = at(lane, crowd);
      for (let f = 0; f < 60 * 40; f++) crowd.update(1 / 60, f / 60, camera.position, player);
      return { start, after: at(square, crowd), lane: lanes, census: snapshot(crowd), total: crowd.census().length };
    };
    const plain = day(false);
    const scattered = day(true);
    // Without it, nobody starts that far off; with it, the square has most of six, the lane the rest.
    expect(plain.start).toBe(0);
    expect(scattered.start + scattered.lane).toBeGreaterThanOrEqual(5);
    expect(scattered.start).toBeGreaterThan(scattered.lane);
    // Forty seconds on they are still about the square, and the stretch still has its count.
    expect(scattered.after).toBeGreaterThanOrEqual(Math.min(3, scattered.start));
    expect(scattered.total).toBe(12);
    expect(day(true).census).toBe(scattered.census);
  });
});
