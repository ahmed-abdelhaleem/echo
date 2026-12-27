import { BoxGeometry, Mesh, MeshStandardMaterial, PlaneGeometry, Scene, Vector3 } from 'three';
import type { Person } from '../character/person';
import { Wardrobe } from '../open/clothing';
import { crowd, type CrowdPlace } from '../open/clothing-outfits';
import { Extras, type ExtraGroup, type ExtraSeat } from '../open/extras';
import { labCamera, type LabStart } from '../open/lab';
import { lampLitAll } from '../places/town-sky-lamps';
import { plainSky } from '../open/stub';
import { CollisionWorld } from '../world/collision';
import type { BeatId } from '../play/beats';

/**
 * The extras on a plain square: `/?lab=extras&place=stockholm`.
 *
 * A knot of cold people, a row at a stall, rings of talkers, a coffee house of sixteen chairs, a
 * wall to sit on, a path with walkers, a patch of sand and children: about 60 people.
 * `times=2` lays the square out twice, the second 24 m behind the first (120), `times=0` leaves it empty, to time the difference.
 * `level=1` draws everyone at that level of detail.
 * `people=0` keeps the furniture and leaves the people out, to time the difference.
 * `compare=1` stands three of the crowd's full people in front, in the first three looks.
 * `player=x,z` puts the unseen player there (heads turn, walkers stop); left out, she walks the
 * path. `only=cold,sit` keeps those kinds. `eye=x,y,z&at=x,y,z` fixes the camera.
 */
const start: LabStart = async ({ stage, cast, kit, params, own, input }) => {
  const scene = new Scene();
  plainSky(scene, { sky: 0xa9c4d8, sun: 0xfff0dc, reach: 34, from: [18, 30, -14] });
  const mat = (color: number, roughness = 0.9): MeshStandardMaterial => own.add(new MeshStandardMaterial({ color, roughness }));
  // The square is laid out again `times` times, each 24 m behind the last.
  let oz = 0;
  const floor = new Mesh(own.add(new PlaneGeometry(200, 200).rotateX(-Math.PI / 2)), mat(0xb9ad98));
  floor.receiveShadow = true;
  scene.add(floor);
  const box = (w: number, h: number, d: number, x: number, z: number, m: MeshStandardMaterial, y = h / 2): void => {
    const b = new Mesh(own.add(new BoxGeometry(w, h, d)), m);
    b.position.set(x, y, z + oz);
    b.castShadow = b.receiveShadow = true;
    scene.add(b);
  };
  const place = (params.get('place') ?? 'stockholm') as CrowdPlace;
  const times = Number(params.get('times') ?? 1);
  const only = params.get('only')?.split(',') ?? null;
  const beat = (params.get('beat') ?? 'sth-day') as BeatId;
  const wood = mat(0x7b5a3c, 0.7);
  const red = mat(0x8a2f2a, 0.8);
  const world = new CollisionWorld({ x0: -100, x1: 100, z0: -100, z1: 100 });
  const groups: ExtraGroup[] = [];
  for (let k = 0; k < times; k++) {
    const ox = 0;
    oz = k * 24;
    const first = groups.length;
    // A stall, its front along x at z 7.
    box(5, 2.3, 1.4, ox + 8, 7.9, red);
    box(5, 0.9, 0.5, ox + 8, 6.95, wood);
    world.box('stall', ox + 8, 7.6 + oz, 5, 2);
    // Sixteen chairs at four tables.
    const seats: ExtraSeat[] = [];
    for (let t = 0; t < 4; t++) {
      const tx = ox - 9 + (t % 2) * 3.2, tz = 15 + Math.floor(t / 2) * 3.2;
      box(0.8, 0.04, 0.8, tx, tz, wood, 0.72);
      box(0.08, 0.7, 0.08, tx, tz, wood);
      for (let s = 0; s < 4; s++) {
        const a = (s / 4) * Math.PI * 2;
        const x = tx + Math.sin(a) * 0.78, z = tz + Math.cos(a) * 0.78;
        box(0.42, 0.04, 0.42, x, z, wood, 0.43);
        box(0.36, 0.41, 0.36, x, z, mat(0x5b4631, 0.8));
        seats.push({ x, z, yaw: a + Math.PI, height: 0.45, kind: 'chair' });
      }
    }
    // A low wall.
    box(3.2, 0.5, 0.45, ox - 1, 21, mat(0xb8b0a0));
    const wall: ExtraSeat[] = [-1, 0, 1].map((i) => ({ x: ox - 1 + i * 0.8, z: 20.9, yaw: Math.PI, height: 0.5, kind: 'wall' }));
    // Sand.
    const sand = new Mesh(own.add(new PlaneGeometry(12, 9).rotateX(-Math.PI / 2)), mat(0xe2cf9f, 1));
    sand.position.set(ox + 11, 0.004, 18 + oz);
    sand.receiveShadow = true;
    scene.add(sand);
    groups.push(
      { kind: 'cold', at: { x: ox, z: 8 }, n: 10, r: 2.6 },
      { kind: 'browse', at: { x: ox + 8, z: 6.1 }, yaw: 0, n: 6 },
      { kind: 'talk', at: { x: ox - 8, z: 8 }, n: 9, r: 3.6 },
      { kind: 'sit', seats, n: 14 },
      { kind: 'sit', seats: wall, sip: 0 },
      { kind: 'stroll', path: [{ x: ox - 16, z: 3 }, { x: ox + 2, z: 3.6 }, { x: ox + 17, z: 3 }, { x: ox + 18, z: 22 }], n: 8 },
      { kind: 'beach', at: { x: ox + 11, z: 18 }, yaw: Math.PI / 2, n: 8, r: 4 },
      { kind: 'play', at: { x: ox + 2, z: 15 }, n: 3 },
    );
    for (const g of groups.slice(first)) {
      if (g.at) g.at = { x: g.at.x, z: g.at.z + oz };
      if (g.seats) g.seats = g.seats.map((q) => ({ ...q, z: q.z + oz }));
      if (g.path) g.path = g.path.map((q) => ({ x: q.x, z: q.z + oz }));
    }
  }
  const wardrobe = new Wardrobe(kit, own);
  const seed = Number(params.get('seed') ?? 7);
  const variety = Number(params.get('variety') ?? 8);
  const t0 = performance.now();
  const extras = await Extras.load({ cast, kit, stage, own, world, wardrobe }, place, groups.filter((g) => params.get('people') !== '0' && (!only || only.includes(g.kind))), { seed, variety });
  const loadMs = performance.now() - t0;
  own.add(extras);
  // For a tool to ask: `lab.stage.camera.userData.extras.census()`.
  stage.camera.userData.extras = extras;
  stage.camera.userData.world = world;
  scene.add(extras.object);
  extras.set(beat);
  if (params.has('level')) extras.level = Number(params.get('level')) as 0 | 1 | 2;
  // `lamps=1`: with the lamp light's shader code, as in a place at night (no lamps here: the picture must not change).
  if (params.get('lamps') === '1') lampLitAll(extras.object);

  // Full people of the crowd beside them, to compare.
  const full: Person[] = [];
  if (params.get('compare') === '1') {
    const looks = crowd(place, seed, variety).slice(0, 3);
    for (const [i, look] of looks.entries()) {
      const p = await cast.person(look.body);
      wardrobe.dressNow(p, look);
      p.place(-1.6 + i * 1.6, 5.2, Math.PI);
      scene.add(p.object);
      full.push(p);
    }
  }
  stage.show(scene, { exposure: 1, bloom: 0.2, vignette: 0.25 }, 400);

  const fly = labCamera({ stage, input, params }, [2, 4.5, -9], [2, 1, 9]);
  const fixed = (params.get('player') ?? '').split(',').map(Number);
  const player = new Vector3(-16, 0, 3.4);
  return {
    update(dt, now) {
      if (fixed.length === 2 && fixed.every(Number.isFinite)) player.set(fixed[0], 0, fixed[1]);
      else player.x = -16 + 32 * Math.abs(((now / 40) % 2) - 1);
      fly(dt);
      // A tool may put the camera somewhere else between pictures: `lab.stage.camera.userData.view = { eye, at }`.
      const view = stage.camera.userData.view as { eye: [number, number, number]; at: [number, number, number] } | undefined;
      if (view) { stage.camera.position.set(...view.eye); stage.camera.lookAt(...view.at); }
      stage.camera.updateMatrixWorld();
      for (const p of full) p.update(dt);
      extras.update(dt, now, stage.camera.position, player);
    },
    stats: () => ({
      extrasMs: +extras.stats.ms.toFixed(3), on: extras.stats.on, drawn: extras.stats.drawn, near: extras.stats.near, mid: extras.stats.mid, far: extras.stats.far,
      extraCalls: extras.stats.calls, looks: extras.stats.looks, loadMs: Math.round(loadMs), rows: extras.stats.rows, triangles: extras.stats.triangles,
      tri0: extras.stats.levels[0], tri1: extras.stats.levels[1], tri2: extras.stats.levels[2],
      castMs: Math.round(extras.stats.castMs), weldMs: Math.round(extras.stats.weldMs), bakeMs: Math.round(extras.stats.bakeMs), simplifyMs: Math.round(extras.stats.simplifyMs),
    }),
  };
};

export default start;
