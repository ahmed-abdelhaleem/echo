import { Mesh, MeshStandardMaterial, PlaneGeometry, Scene, Vector3 } from 'three';
import { Crowd, type CrowdLink, type Pastime } from '../open/crowd';
import type { LabStart } from '../open/lab';
import { benchSeats, SeatBook } from '../open/seats';
import { plainSky } from '../open/stub';
import type { Point } from '../open/types';
import { slab } from '../world/kit';

/**
 * The open crowd on a plain street: `/?lab=crowd&n=24&beat=siwa-morning`.
 *
 * One road along x with a zebra at x -20 and lights at x 20 (traffic along x has green for 10 s,
 * then red), pavements, two buildings, four benches and places to stop. An unseen player walks
 * the north pavement and back so people make way round them. `eye=x,y,z&at=x,y,z` fixes the
 * camera relative to that player; `follow=0` makes it absolute.
 */
const start: LabStart = async ({ stage, cast, params, own }) => {
  const scene = new Scene();
  plainSky(scene, { sky: 0xa9c4d8, sun: 0xfff0dc, reach: 40, from: [20, 30, 12] });
  const mat = (color: number, roughness = 0.9): MeshStandardMaterial => own.add(new MeshStandardMaterial({ color, roughness }));
  const plane = (w: number, d: number, x: number, z: number, y: number, m: MeshStandardMaterial): void => {
    const p = new Mesh(own.add(new PlaneGeometry(w, d).rotateX(-Math.PI / 2)), m);
    p.position.set(x, y, z);
    p.receiveShadow = true;
    scene.add(p);
  };
  plane(140, 140, 0, 0, -0.01, mat(0xb9a687));
  plane(120, 7, 0, 0, 0, mat(0x3d3b39, 0.8));
  for (const x of [-20, 20]) for (let i = -3; i <= 3; i++) plane(2.6, 0.45, x, i, 0.005, mat(0xd8d4cc, 0.7));
  const buildings = [{ x0: 5, x1: 25, z0: 10, z1: 20 }, { x0: -30, x1: -10, z0: -20, z1: -10 }];
  for (const b of buildings) {
    const m = slab(b.x1 - b.x0, 7, b.z1 - b.z0, mat(0xd8c3a0, 0.85));
    m.position.set((b.x0 + b.x1) / 2, 3.5, (b.z0 + b.z1) / 2);
    own.add(m.geometry);
    scene.add(m);
  }
  const ground = (): number => 0;
  const onRoad = (x: number, z: number): boolean => Math.abs(z) < 3.5 && Math.abs(x) <= 60;
  const free = (x: number, z: number, r: number): boolean =>
    Math.abs(x) < 58 && Math.abs(z) < 58 && !buildings.some((b) => x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r);

  const nodes: Point[] = [];
  const links: CrowdLink[] = [];
  const node = (x: number, z: number): number => {
    const i = nodes.findIndex((n) => n.x === x && n.z === z);
    if (i >= 0) return i;
    nodes.push({ x, z });
    return nodes.length - 1;
  };
  for (const z of [-5, 5, -25, 25]) for (let x = -55; x < 55; x += 5) links.push({ a: node(x, z), b: node(x + 5, z) });
  for (const x of [-50, 0, 50]) links.push({ a: node(x, 5), b: node(x, 25) }, { a: node(x, -5), b: node(x, -25) });
  links.push({ a: node(-20, -5), b: node(-20, 5), cross: { axis: 'x' } }, { a: node(20, -5), b: node(20, 5), cross: { axis: 'x', node: 'j' } });

  const benches = [{ id: 'b1', x: -40, z: 7.5, yaw: Math.PI }, { id: 'b2', x: 40, z: -7.5, yaw: 0 }, { id: 'b3', x: -2, z: 27.5, yaw: Math.PI }, { id: 'b4', x: 30, z: -27.5, yaw: 0 }];
  const seats = new SeatBook(benches.flatMap((b) => benchSeats(b, ground)));
  const wood = mat(0x7b5a3c, 0.7);
  for (const b of benches) {
    const m = slab(1.7, 0.06, 0.45, wood);
    m.position.set(b.x, 0.42, b.z);
    m.rotation.y = b.yaw;
    own.add(m.geometry);
    scene.add(m);
  }
  const pastimes: Pastime[] = [
    ...seats.all.map((s) => ({ kind: 'sit' as const, x: s.x, z: s.z, yaw: s.yaw, seat: s.id })),
    { kind: 'talk', x: -5, z: 8, yaw: 0 }, { kind: 'talk', x: 35, z: -8, yaw: 0 }, { kind: 'talk', x: -35, z: 22, yaw: 0 },
    { kind: 'window', x: 10, z: 8.6, yaw: 0 }, { kind: 'window', x: 16, z: 8.6, yaw: 0 }, { kind: 'window', x: 22, z: 8.6, yaw: 0 },
    { kind: 'stall', x: -15, z: -8.6, yaw: Math.PI }, { kind: 'view', x: 45, z: 27, yaw: 0 }, { kind: 'phone', x: -45, z: -6.5, yaw: 0 },
    { kind: 'look', x: 30, z: 6.5, yaw: 0 },
  ];
  const names = ['town_a', 'town_b', 'town_c', 'tourist', 'cyclist', 'volunteer', 'teen', 'fisher', 'elder', 'passerby', 'owner', 'visitor'];
  const n = Number(params.get('n') ?? 20);
  const bodies = [...names, ...names, ...names].slice(0, Math.max(n + 4, 8)).map((b) => b as string | { body: string; child?: boolean });
  bodies.push({ body: 'child_a', child: true }, { body: 'child_b', child: true });
  const beat = (params.get('beat') ?? 'siwa-morning') as 'siwa-morning';
  const crowd = await Crowd.load({ cast, scene, camera: stage.camera }, {
    network: { nodes, links }, pastimes, bodies, count: { [beat]: n }, seed: Number(params.get('seed') ?? 7),
    ground, onRoad, free, seats, signal: (_node, _axis, now) => (Math.floor(now / 10) % 2 === 0 ? 'green' : 'red'),
  });
  own.add(crowd);
  stage.show(scene, { exposure: 1, bloom: 0.2, vignette: 0.25 }, 600);

  const nums = (key: string, fallback: number[]): number[] => {
    const v = (params.get(key) ?? '').split(',').map(Number);
    return v.length === 3 && v.every(Number.isFinite) ? v : fallback;
  };
  const eye = nums('eye', [-7, 2.6, -1.8]);
  const at = nums('at', [8, 1.1, 0.6]);
  const follow = params.get('follow') !== '0';
  const player = new Vector3(-30, 0, 5.5);
  const look = new Vector3();
  const place = (): void => {
    const o = follow ? player : look.set(0, 0, 0);
    stage.camera.position.set(o.x + eye[0], eye[1], o.z + eye[2]);
    stage.camera.lookAt(o.x + at[0], at[1], o.z + at[2]);
    stage.camera.updateMatrixWorld();
  };
  place();
  crowd.begin(beat, player);
  return {
    update(dt, now) {
      player.x = -30 + 60 * Math.abs(((now / 50) % 2) - 1);
      place();
      crowd.update(dt, now, stage.camera.position, player);
    },
    stats: () => ({ crowdMs: +crowd.stats.ms.toFixed(3), alive: crowd.stats.alive, drawn: crowd.stats.drawn, full: crowd.stats.full, shadows: crowd.stats.shadows }),
  };
};

export default start;
