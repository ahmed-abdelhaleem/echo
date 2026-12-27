import { BufferGeometry, Color, Float32BufferAttribute, Mesh, type Material } from 'three';
import type { OpenBuild } from '../../open/build';
import { bankGeometry, type Snow } from '../../open/snow';
import type { Point, Rect } from '../../open/types';
import { Frame, rng, type Batch } from './batch';
import { INK, type Palette } from './materials';
import { clod } from './snowy';
import { spruce } from './spruce';
import { patch } from '../../open/patch';
import { icicleGeometry } from '../../open/snow';
import {
  AREA, BANK, BLOCKS, BRIDGE_NORTH, BRIDGE_SOUTH, CLIFF, CLIFF_PATH, ISLAND, ROADS, SHORES, SLOPE, SQUARE, STEPS_KAK, STEPS_SLUSSEN, STEPS_TROTZIG,
  ground, inWater, onRoad, type Stair,
} from './plan';
import { dressSlussen, dressTrotzig } from './steps';

/**
 * The ground: granite setts in the lanes and on the square, wet black tarmac on the ring road
 * with plough banks of grey snow at its kerbs, quay walls of granite down to the black water,
 * steps, the two bridges, snow in the parks, and the cliff under Södermalm.
 */

const inR = (r: Rect, x: number, z: number, pad = 0): boolean => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;
const stairs: readonly Stair[] = [STEPS_TROTZIG, STEPS_KAK, STEPS_SLUSSEN.first, STEPS_SLUSSEN.second, STEPS_SLUSSEN.third];
const LANDINGS: readonly Rect[] = [STEPS_SLUSSEN.landing, STEPS_SLUSSEN.turn, STEPS_SLUSSEN.top];

/** A height-field over `area`, a cell every `step` metres, leaving out cells `skip` says no to. Colours per vertex from `tint`. */
export function sheet(area: Rect, step: number, height: (x: number, z: number) => number, skip: (x: number, z: number) => boolean, tint: (x: number, z: number) => Color): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const e = Math.min(0.25, step / 2);
  const vert = (x: number, z: number): void => {
    const y = height(x, z);
    const gx = (height(x + e, z) - height(x - e, z)) / (2 * e);
    const gz = (height(x, z + e) - height(x, z - e)) / (2 * e);
    const l = Math.hypot(gx, 1, gz);
    pos.push(x, y, z);
    nor.push(-gx / l, 1 / l, -gz / l);
    uv.push(x, z);
    const c = tint(x, z);
    col.push(c.r, c.g, c.b);
  };
  for (let z = area.z0; z < area.z1 - 1e-6; z += step) {
    for (let x = area.x0; x < area.x1 - 1e-6; x += step) {
      const x1 = Math.min(x + step, area.x1);
      const z1 = Math.min(z + step, area.z1);
      if (skip((x + x1) / 2, (z + z1) / 2)) continue;
      vert(x, z); vert(x, z1); vert(x1, z);
      vert(x1, z); vert(x, z1); vert(x1, z1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

const inBlockCore = (x: number, z: number): boolean => BLOCKS.some((b) => inR(b.rect, x, z, -1.2));
const onStairs = (x: number, z: number): boolean => stairs.some((s) => inR(s.rect, x, z, -0.02)) || LANDINGS.some((l) => inR(l, x, z, -0.02));

/** On the stairs or within a cell of them: the rock's ledges must not poke up through a tread's end. */
const nearStairs = (x: number, z: number): boolean => stairs.some((s) => inR(s.rect, x, z, 0.7)) || LANDINGS.some((l) => inR(l, x, z, 0.7));

export interface Ground { banks: number }

export async function buildGround(b: OpenBuild, pal: Palette, snow: Snow): Promise<Ground> {
  const { scene, own } = b;
  const r = rng(77);
  const sett = new Color(0xa29a90);
  const settDark = new Color(0x8a8379);
  const quay = new Color(0xb3aea5);
  const c = new Color();
  const tint = (x: number, z: number): Color => {
    // Lanes a little darker and browner than the square; worn paler down the middle of a lane.
    const n = Math.sin(x * 0.37 + z * 0.21) * 0.5 + Math.sin(x * 0.11 - z * 0.29) * 0.5;
    c.copy(inR(SQUARE, x, z) ? sett : settDark).multiplyScalar(0.94 + n * 0.05);
    if (x > 84 || x < -86 || z < -103 || z > 99) c.copy(quay).multiplyScalar(0.92 + n * 0.05);
    return c;
  };
  // ---- the island: setts, leaving out what is under houses, on the road and on stairs.
  const island = new Mesh(own.add(sheet(ISLAND, 1, ground, (x, z) => inBlockCore(x, z) || onRoad(x, z) || onStairs(x, z) || inR(BRIDGE_NORTH, x, z) || inR(BRIDGE_SOUTH, x, z), tint)), pal.m.setts);
  island.receiveShadow = true;
  island.name = 'sth setts';
  scene.add(island);

  // ---- the ring road: wet tarmac.
  const asphalt = await b.kit.surface('asphalt_02', { size: 3.2, grey: true, normal: 0.7, roughness: 0.5 });
  const road = own.add(snow.lying(tintedCopy(asphalt), { cover: 0.12, drift: 0.9, dirt: 0.8, prints: 0, joints: 0.2 }));
  road.roughness = 0.32;
  const roadGeo = sheet(ISLAND, 1, ground, (x, z) => !onRoad(x, z), () => new Color(0x6c6a68));
  const roads = new Mesh(own.add(roadGeo), road);
  roads.receiveShadow = true;
  roads.name = 'sth road';
  scene.add(roads);

  // ---- north land, Södermalm: paths and pavements of setts, parks and slopes of snow.
  const snowGround = own.add(snow.material({ dirt: 0.05, prints: 0.07 }));
  const park = (x: number, z: number): boolean => (z < SHORES.north && Math.abs(x) < 44 && z > -197 && !(x > 14 && x < 30 && z > -172 && z < -146)) || inR(SLOPE, x, z) || inR(BANK, x, z) || (z >= CLIFF.z1 && z < 178 && x < 10 && !inR(CLIFF_PATH, x, z, -2.5));
  const north = { x0: AREA.x0, x1: AREA.x1, z0: AREA.z0, z1: SHORES.north };
  const soder = { x0: AREA.x0, x1: AREA.x1, z0: SHORES.soder, z1: AREA.z1 };
  for (const [area, step] of [[north, 1], [soder, 1]] as const) {
    const paved = new Mesh(own.add(sheet(area, step, ground, (x, z) => park(x, z) || inBlockCore(x, z) || onStairs(x, z) || inR(CLIFF, x, z), tint)), pal.m.setts);
    paved.receiveShadow = true;
    scene.add(paved);
    const white = new Mesh(own.add(sheet(area, step, ground, (x, z) => !park(x, z) || inBlockCore(x, z) || onStairs(x, z) || inR(CLIFF, x, z), () => new Color(1, 1, 1))), snowGround);
    white.receiveShadow = true;
    scene.add(white);
  }

  // ---- the cliff: a face of dark granite in steep broken risers, snow lying only on the narrow
  // ledges between them, bushes and icicles on the ledges (`cliffFace`).
  const rockKit = await b.kit.surface('dark_rock', { size: 3.2, grey: true });
  const rockBase = patch(rockKit, 'sth-rock-tint', 1, () => undefined);
  rockBase.vertexColors = true;
  rockBase.color.set(0xffffff);
  const rock = own.add(snow.lying(rockBase, { cover: 0.56, drift: 0.5, prints: 0 }));
  rockBase.dispose();
  const face = cliffFace();
  const cliff = new Mesh(own.add(face.geometry), rock);
  cliff.receiveShadow = true;
  cliff.castShadow = true;
  cliff.name = 'sth cliff';
  scene.add(cliff);
  // Nobody walks up the face. Every wall here laps over its neighbours: a hand's width of free
  // cliff between two of them is a way through for a path finder, and a place where the ground
  // jumps under the feet.
  const sl = STEPS_SLUSSEN;
  const wall = (id: string, x0: number, x1: number, z0: number, z1: number): void => { b.world.box(`steps-${id}`, (x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, { y1: 40, camera: true }); };
  // The face west of the steps' head and east of the last flight, whole.
  wall('face-w', CLIFF.x0, sl.top.x0, CLIFF.z0, CLIFF.z1);
  wall('face-e', sl.first.rect.x1, CLIFF.x1, CLIFF.z0, CLIFF.z1 + 0.05);
  // Below the upper flight and its head; below the lower flight; above the lower flight.
  wall('under-third', sl.top.x0 - 0.2, sl.turn.x0, CLIFF.z0, sl.third.rect.z0);
  wall('under-second', sl.turn.x0 - 0.2, sl.first.rect.x0, CLIFF.z0, sl.second.rect.z0);
  wall('over-second', sl.turn.x1, sl.first.rect.x1 + 0.2, sl.second.rect.z1, CLIFF.z1 + 0.05);
  // Either side of the flight down to the bridge, on the low ground.
  wall('rail-w', sl.first.rect.x0 - 0.4, sl.first.rect.x0, sl.first.rect.z0, CLIFF.z0 + 0.2);
  wall('rail-e', sl.first.rect.x1, sl.first.rect.x1 + 0.4, sl.first.rect.z0, CLIFF.z0 + 0.2);
  // The bank between the plateau and the park.
  b.world.box('park-bank', (BANK.x0 + BANK.x1) / 2, (BANK.z0 + BANK.z1) / 2, BANK.x1 - BANK.x0, BANK.z1 - BANK.z0, { y1: 40, camera: true });

  const batch = pal.batch();
  const F = new Frame(batch, 0, 0, 0, 0);
  buildQuays(F, b);
  buildStairs(F);
  dressSlussen(b, F);
  dressTrotzig(b, F);
  buildBridges(F, b);
  const banks = buildKerbs(F, batch, b, r);
  dressLedges(F, face.ledges, r);
  batch.finish(b);
  // Plough banks: one mesh of dirty snow.
  const bankMat = own.add(snow.material({ dirt: 0.38, prints: 0.03, trodden: 0 }));
  const bankGeo = banks.length ? mergeAll(banks) : null;
  if (bankGeo) {
    const m = new Mesh(own.add(bankGeo), bankMat);
    m.receiveShadow = true;
    m.name = 'sth plough banks';
    scene.add(m);
  }
  return { banks: banks.length };
}

function tintedCopy<M extends Material>(m: M): M { return m; }

function mergeAll(list: BufferGeometry[]): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const p = g.attributes.position;
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    if (g !== g0) g.dispose();
    g0.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  return out;
}

/** Granite quay walls round the island and along the two far shores, with a coping, bollards and rings. */
function buildQuays(F: Frame, b: OpenBuild): void {
  const runs: { a: Point; b: Point; n: Point }[] = [
    { a: { x: ISLAND.x0, z: ISLAND.z0 }, b: { x: BRIDGE_NORTH.x0, z: ISLAND.z0 }, n: { x: 0, z: -1 } },
    { a: { x: BRIDGE_NORTH.x1, z: ISLAND.z0 }, b: { x: ISLAND.x1, z: ISLAND.z0 }, n: { x: 0, z: -1 } },
    { a: { x: ISLAND.x1, z: ISLAND.z0 }, b: { x: ISLAND.x1, z: ISLAND.z1 }, n: { x: 1, z: 0 } },
    { a: { x: ISLAND.x0, z: ISLAND.z1 }, b: { x: BRIDGE_SOUTH.x0, z: ISLAND.z1 }, n: { x: 0, z: 1 } },
    { a: { x: BRIDGE_SOUTH.x1, z: ISLAND.z1 }, b: { x: ISLAND.x1, z: ISLAND.z1 }, n: { x: 0, z: 1 } },
    { a: { x: ISLAND.x0, z: ISLAND.z0 }, b: { x: ISLAND.x0, z: ISLAND.z1 }, n: { x: -1, z: 0 } },
    { a: { x: AREA.x0, z: SHORES.north }, b: { x: BRIDGE_NORTH.x0, z: SHORES.north }, n: { x: 0, z: 1 } },
    { a: { x: BRIDGE_NORTH.x1, z: SHORES.north }, b: { x: AREA.x1, z: SHORES.north }, n: { x: 0, z: 1 } },
    { a: { x: AREA.x0, z: SHORES.soder }, b: { x: BRIDGE_SOUTH.x0, z: SHORES.soder }, n: { x: 0, z: -1 } },
    { a: { x: BRIDGE_SOUTH.x1, z: SHORES.soder }, b: { x: AREA.x1, z: SHORES.soder }, n: { x: 0, z: -1 } },
  ];
  for (const [i, q] of runs.entries()) {
    const len = Math.hypot(q.b.x - q.a.x, q.b.z - q.a.z);
    const tx = (q.b.x - q.a.x) / len;
    const tz = (q.b.z - q.a.z) / len;
    const step = 4;
    for (let s = 0; s < len - 0.01; s += step) {
      const s1 = Math.min(s + step, len);
      const x0 = q.a.x + tx * s;
      const z0 = q.a.z + tz * s;
      const x1 = q.a.x + tx * s1;
      const z1 = q.a.z + tz * s1;
      const y0 = ground(x0 - q.n.x * 0.3, z0 - q.n.z * 0.3);
      const y1 = ground(x1 - q.n.x * 0.3, z1 - q.n.z * 0.3);
      // The wall face, toward the water, from the coping down into it.
      const ox = q.n.x * 0.02;
      const oz = q.n.z * 0.02;
      const face = (q.n.x * tz - q.n.z * tx) > 0;
      const A: [number, number, number] = [x0 + ox, -1.2, z0 + oz];
      const B: [number, number, number] = [x1 + ox, -1.2, z1 + oz];
      const C: [number, number, number] = [x1 + ox, y1 - 0.12, z1 + oz];
      const D: [number, number, number] = [x0 + ox, y0 - 0.12, z0 + oz];
      if (face) F.quad('stone', B, A, D, C, 0x8d8780); else F.quad('stone', A, B, C, D, 0x8d8780);
      // The coping: a granite kerb a little proud, its top under snow.
      const mx = (x0 + x1) / 2;
      const mz = (z0 + z1) / 2;
      const yaw = Math.atan2(tx, tz);
      F.box('stone', mx + q.n.x * 0.05, (y0 + y1) / 2 - 0.05, mz + q.n.z * 0.05, 0.6, 0.22, s1 - s + 0.02, INK.granite, yaw);
    }
    // Bollards and iron rings every 14 m.
    F.batch.small(70, () => {
      for (let s = 7; s < len - 2; s += 14) {
        const x = q.a.x + tx * s - q.n.x * 0.55;
        const z = q.a.z + tz * s - q.n.z * 0.55;
        const y = ground(x, z);
        F.cylinder('iron', x, y, z, 0.16, 0.55, 0x2a2b2d, 8, 0.12);
        F.cylinder('iron', x, y + 0.55, z, 0.2, 0.08, 0x2a2b2d, 8, 0.2);
      }
    });
    // Nobody walks off the quay: a low invisible kerb along the edge.
    const midx = (q.a.x + q.b.x) / 2 + q.n.x * 0.6;
    const midz = (q.a.z + q.b.z) / 2 + q.n.z * 0.6;
    b.world.box(`quay-${i}`, midx, midz, Math.abs(tx) * len + Math.abs(q.n.x) * 1.2, Math.abs(tz) * len + Math.abs(q.n.z) * 1.2, { y1: 1, camera: false });
  }
}

/** Stone steps where the plan has stairs: each tread a box, the risers seen from below. */
function buildStairs(F: Frame): void {
  for (const s of stairs) {
    const n = s.steps;
    for (let k = 0; k < n; k++) {
      const t0 = k / n;
      const t1 = (k + 1) / n;
      const a = s.from + (s.to - s.from) * t0;
      const c = s.from + (s.to - s.from) * t1;
      const mid = (a + c) / 2;
      const across = s.along === 'x' ? (s.rect.z0 + s.rect.z1) / 2 : (s.rect.x0 + s.rect.x1) / 2;
      const x = s.along === 'x' ? mid : across;
      const z = s.along === 'x' ? across : mid;
      const y = ground(x, z);
      const lenAlong = Math.abs(c - a) + 0.02;
      const width = s.along === 'x' ? s.rect.z1 - s.rect.z0 : s.rect.x1 - s.rect.x0;
      const depthBelow = 0.6;
      F.box('stone', x, y - depthBelow / 2, z, s.along === 'x' ? lenAlong : width, depthBelow, s.along === 'x' ? width : lenAlong, k % 2 ? 0x9a948b : 0x948e85);
    }
  }
  // The landings of the Slussen steps.
  for (const r of LANDINGS) {
    const x = (r.x0 + r.x1) / 2;
    const z = (r.z0 + r.z1) / 2;
    const y = ground(x, z);
    F.box('stone', x, y - 0.5, z, r.x1 - r.x0, 1, r.z1 - r.z0, 0x8f8a82);
  }
  // Walls: either side of the flight from the bridge; a parapet on the open side of the two
  // flights along the face, on a retaining wall down the cliff; the cut rock behind them faced in stone.
  const sl = STEPS_SLUSSEN;
  const f = sl.first.rect;
  const stone = 0x7f7a72;
  for (const x of [f.x0 - 0.2, f.x1 + 0.2]) {
    const n = 5;
    for (let k = 0; k < n; k++) {
      const z0 = f.z0 + ((f.z1 - f.z0) * k) / n;
      const z1 = f.z0 + ((f.z1 - f.z0) * (k + 1)) / n;
      const top = ground((f.x0 + f.x1) / 2, z1 - 0.05) + 1.05;
      F.box('stone', x, (2 + top) / 2, (z0 + z1) / 2, 0.4, top - 2, z1 - z0 + 0.02, stone);
      F.box('stone', x, top + 0.05, (z0 + z1) / 2, 0.5, 0.1, z1 - z0 + 0.02, 0x9a948b);
    }
  }
  const along = (r: Rect, z: number, north: boolean, from: number): void => {
    const n = Math.ceil((r.x1 - r.x0) / 3.6);
    for (let k = 0; k < n; k++) {
      const x0 = r.x0 + ((r.x1 - r.x0) * k) / n;
      const x1 = r.x0 + ((r.x1 - r.x0) * (k + 1)) / n;
      const zc = (r.z0 + r.z1) / 2;
      const hi = Math.max(ground(x0 + 0.05, zc), ground(x1 - 0.05, zc));
      // The open side: a wall from below up to a parapet a metre over the treads. The rock side: up to the path.
      const top = north ? hi + 1.05 : TOP_Y + 0.02;
      F.box('stone', (x0 + x1) / 2, (from + top) / 2, z, x1 - x0 + 0.02, top - from, 0.4, north ? stone : 0x6f6a63);
      if (north) F.box('stone', (x0 + x1) / 2, top + 0.05, z, x1 - x0 + 0.02, 0.1, 0.5, 0x9a948b);
    }
  };
  const TOP_Y = ground((sl.top.x0 + sl.top.x1) / 2, (sl.top.z0 + sl.top.z1) / 2);
  along({ ...sl.third.rect, x0: sl.top.x0 }, sl.third.rect.z0 - 0.2, true, 12);
  along({ ...sl.second.rect, x0: sl.turn.x0, x1: sl.landing.x1 }, sl.second.rect.z0 - 0.2, true, 4);
  along({ ...sl.second.rect, x0: sl.turn.x1, x1: sl.landing.x1 + 0.4 }, sl.second.rect.z1 + 0.2, false, 11);
  along(sl.third.rect, sl.third.rect.z1 + 0.2, false, 20);
  // The ends: west of the head, east of the middle landing's upper half and west of its lower, east of the last landing.
  F.box('stone', sl.top.x0 - 0.2, 22, (sl.top.z0 + CLIFF.z1) / 2, 0.4, 18.1, CLIFF.z1 - sl.top.z0 + 0.4, stone);
  F.box('stone', sl.turn.x1 + 0.2, 25.5, (sl.third.rect.z0 + sl.turn.z1) / 2, 0.4, 9.05, sl.turn.z1 - sl.third.rect.z0 + 0.4, 0x6f6a63);
  F.box('stone', sl.turn.x0 - 0.2, 13, (sl.turn.z0 + sl.second.rect.z1) / 2, 0.4, 18.1, sl.second.rect.z1 - sl.turn.z0, stone);
  F.box('stone', sl.landing.x1 + 0.2, 13, (sl.landing.z0 + sl.landing.z1) / 2 + 0.1, 0.4, 22, sl.landing.z1 - sl.landing.z0 + 0.6, stone);
}

/** The two bridges: a granite deck on arches, parapets with iron railings, lamps. */
function buildBridges(F: Frame, b: OpenBuild): void {
  for (const [id, br, along] of [['north', BRIDGE_NORTH, 'z'], ['south', BRIDGE_SOUTH, 'z']] as const) {
    const w = br.x1 - br.x0;
    const len = br.z1 - br.z0;
    // Deck surface in slices, following the ground's arch.
    const n = Math.ceil(len / 2);
    for (let k = 0; k < n; k++) {
      const z0 = br.z0 + (len * k) / n;
      const z1 = br.z0 + (len * (k + 1)) / n;
      const y0 = ground(0, z0);
      const y1 = ground(0, z1);
      F.quad('setts', [br.x0, y0, z0], [br.x0, y1, z1], [br.x1, y1, z1], [br.x1, y0, z0], 0x9c958b);
      // The sides of the deck.
      F.quad('stone', [br.x0, y0, z0], [br.x0, -0.5, z0], [br.x0, -0.5, z1], [br.x0, y1, z1], 0x8a847c);
      F.quad('stone', [br.x1, y1, z1], [br.x1, -0.5, z1], [br.x1, -0.5, z0], [br.x1, y0, z0], 0x8a847c);
      // Parapets of granite with snow on top.
      for (const x of [br.x0 + 0.25, br.x1 - 0.25]) {
        const ym = (y0 + y1) / 2;
        F.box('stone', x, ym + 0.5, (z0 + z1) / 2, 0.5, 1.0, z1 - z0 + 0.01, INK.granite, Math.atan2(0, 1) + 0 * Math.atan2(y1 - y0, z1 - z0));
      }
    }
    // Arches under it: a dark opening shape on each side, piers.
    for (let k = 1; k < 3; k++) {
      const z = br.z0 + (len * k) / 3;
      F.box('stone', (br.x0 + br.x1) / 2, -0.8, z, w - 1, 2.6, 2.2, 0x7d776f);
    }
    for (const side of [br.x0 + 0.25, br.x1 - 0.25]) {
      b.world.box(`bridge-${id}-${side}`, side, (br.z0 + br.z1) / 2, 0.5, len, { y1: 1.2 });
    }
    void along;
  }
}

/** Kerbs along the ring road, plough banks of grey snow outside them, broken at crossings and lane mouths. */
function buildKerbs(F: Frame, _batch: Batch, b: OpenBuild, r: () => number): BufferGeometry[] {
  const banks: BufferGeometry[] = [];
  for (const road of ROADS) {
    const [a, c] = road.points;
    const len = Math.hypot(c.x - a.x, c.z - a.z);
    const tx = (c.x - a.x) / len;
    const tz = (c.z - a.z) / len;
    const nx = -tz;
    const nz = tx;
    for (const sgn of [-1, 1]) {
      const off = road.width / 2;
      let s = 0;
      while (s < len) {
        const s1 = Math.min(s + 6, len);
        const mx = a.x + tx * (s + s1) / 2 + nx * off * sgn;
        const mz = a.z + tz * (s + s1) / 2 + nz * off * sgn;
        if (!inWater(mx + nx * sgn * 0.5, mz + nz * sgn * 0.5)) {
          const y = ground(mx + nx * sgn * 0.4, mz + nz * sgn * 0.4);
          F.box('stone', mx, y - 0.05, mz, 0.22, 0.24, s1 - s + 0.01, INK.granite, Math.atan2(tx, tz));
        }
        s = s1;
      }
      // Banks: in pieces of 6 to 14 m with gaps; never where a lane meets the road.
      let p = 3 + r() * 6;
      while (p < len - 4) {
        const l = 6 + r() * 8;
        const e = Math.min(p + l, len - 3);
        const pts: Point[] = [];
        for (let q = p; q <= e; q += 1) pts.push({ x: a.x + tx * q + nx * (off - 0.6) * sgn, z: a.z + tz * q + nz * (off - 0.6) * sgn });
        const clear = pts.every((pt) => {
          const ox = pt.x + nx * sgn * 1.8;
          const oz = pt.z + nz * sgn * 1.8;
          return !inWater(ox, oz) && Math.hypot(pt.x - 80, pt.z - 20) > 9 && Math.hypot(pt.x, pt.z - 96) > 10 && BLOCKS.some((bl) => inR(bl.rect, ox + nx * sgn * 3, oz + nz * sgn * 3));
        });
        if (clear && pts.length > 2) {
          banks.push(bankGeometry(pts, { width: 1.05, height: 0.5, seed: Math.floor(p * 7 + sgn * 13), ground }));
          // Broken up by the blade: clods of a hand's size to a foot's heaped on it and fallen
          // off its sides, the cleaner ones on top, grey grit-stained ones lower down.
          for (let q = 1; q < pts.length - 1; q++) {
            for (let k = 0; k < 4; k++) {
              const a = (r() - 0.5) * 2;
              const along = r();
              const px = pts[q].x + (pts[q + 1].x - pts[q].x) * along + nx * sgn * a * 0.6;
              const pz = pts[q].z + (pts[q + 1].z - pts[q].z) * along + nz * sgn * a * 0.6;
              const hgt = 0.42 * Math.pow(Math.max(0, 1 - a * a), 0.55);
              const size = 0.07 + 0.17 * r() * r() + (Math.abs(a) > 0.8 ? 0.05 : 0);
              const dirty = Math.abs(a) > 0.55 && r() < 0.6;
              clod(F, dirty ? 'stone' : 'snow', px, ground(px, pz) + hgt + size * 0.1, pz, size, r, dirty ? 0x8e8a84 : 0xffffff);
            }
          }
        }
        p = e + 4 + r() * 10;
      }
    }
  }
  void b;
  return banks;
}

/** A point on a ledge of the cliff: where it is, and which way is out (toward the water, -z). */
interface Ledge { x: number; y: number; z: number }

/**
 * The cliff under the path as a face, not a height field: columns every half metre along x,
 * rows up the face band by band. Each band is a steep riser of broken rock and, at its top, a
 * ledge a hand to a stride deep where the snow lies; the bands wander up and down along the
 * cliff and the rock bulges and cracks, so from across the water it reads as rock, not stripes.
 */
function cliffFace(): { geometry: BufferGeometry; ledges: Ledge[] } {
  const bands = 6;
  const rowsPer = [0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.84, 0.9, 0.96];
  const x0 = CLIFF.x0;
  const x1 = CLIFF.x1;
  const step = 0.5;
  const cols = Math.round((x1 - x0) / step);
  const n = (x: number, y: number, f: number, o = 0): number => Math.sin(x * f + o) * Math.cos(y * f * 1.3 - o * 0.7) * 0.5 + Math.sin(x * f * 2.1 - y * f * 0.7 + o * 2.3) * 0.3 + Math.sin(y * f * 3.7 + x * f * 0.4 + o) * 0.2;
  const pos: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const ledges: Ledge[] = [];
  const rows: number[] = [];
  const zBot = CLIFF.z0 - 1;
  const zTop = CLIFF.z1 + 0.5;
  for (let i = 0; i <= cols; i++) {
    const x = x0 + i * step;
    const yLow = ground(x, zBot) - 0.3;
    const yTop = ground(x, zTop) - 0.05;
    // Where each band's ledge lies up the face, wandering along the cliff.
    const edge = (k: number): number => (k <= 0 ? 0 : k >= bands ? 1 : (k + 0.32 * Math.sin(x * 0.09 + k * 2.1) + 0.18 * Math.sin(x * 0.31 + k * 5.3)) / bands);
    const run = (k: number): number => (k <= 0 ? 0 : k >= bands ? 1 : (k + 0.12 * Math.sin(x * 0.13 + k * 1.7)) / bands);
    let rowCount = 0;
    for (let k = 0; k < bands; k++) {
      // The ledge: from 10 cm to 70 cm deep, here and there next to nothing.
      // How much of a ledge there is here: often a real shelf, in long stretches none at all.
      const shelf = Math.min(1, Math.max(0, n(x, k * 3.1, 0.17, k) * 2.2 + 0.2));
      const deep = 0.12 + 0.55 * shelf;
      for (const [ri, f] of rowsPer.entries()) {
        if (k > 0 && ri === 0) continue;
        const ledgeY = f < 0.84 ? (f / 0.84) * 0.96 : 0.96 + ((f - 0.84) / 0.16) * 0.04;
        const hy = f + (ledgeY - f) * shelf;
        const e0 = edge(k);
        const e1 = edge(k + 1);
        const y = yLow + (yTop - yLow) * (e0 + (e1 - e0) * hy);
        const zr0 = zBot + (zTop - zBot) * run(k);
        const zr1 = zBot + (zTop - zBot) * run(k + 1);
        // The riser climbs most of the band's run; the ledge takes `deep` metres of it.
        const zRiser = zr1 - Math.min(deep, (zr1 - zr0) * 0.5);
        let z = f < 0.84 ? zr0 + (zRiser - zr0) * (f / 0.84) : zRiser + (zr1 - zRiser) * ((f - 0.84) / 0.16);
        // Bulges and hollows, cracks: none at the foot and the brow.
        const inner = Math.min(1, (y - yLow) / 2.5, (yTop - y) / 1.5);
        // Jointed granite: big buttresses and gullies, blocks stepped out of the face, small knobs.
        const block = Math.floor(n(x * 0.7, y * 0.9, 0.45, 2.7) * 3 + 0.5) / 3;
        const bulge = (n(x, y * 0.4, 0.13, 1.3) * 1.3 + block * 0.45 + n(x, y, 0.55, 4.1) * 0.3 + n(x, y, 1.9, 2.2) * 0.1) * Math.max(0, inner);
        z -= bulge * (f < 0.84 ? 1 : 0.4);
        pos.push(x, y, z);
        uv.push(x / 1.0, y / 1.0);
        const crack = Math.max(0, -n(x * 1.3, y * 0.6, 0.9, 7.7));
        const tone = (1.55 + 0.3 * n(x, y, 0.07, 3.3) + 0.16 * bulge) * (1 - 0.5 * crack) * (f >= 0.84 ? 1.05 : 1);
        // Grey granite, a little pink in places, streaked darker where water runs down it.
        const pink = 0.04 * Math.max(0, n(x, y, 0.05, 9.1));
        const streak = 1 - 0.18 * Math.max(0, Math.sin(x * 1.7 + n(x, 0, 0.3, 1) * 3) - 0.6) * 2.5;
        col.push(tone * (1.0 + pink) * streak, tone * 0.97 * streak, tone * (0.94 - pink) * streak);
        if (ri === 7 && i % 3 === 0 && shelf > 0.5) ledges.push({ x, y, z });
        rowCount++;
      }
    }
    rows.push(rowCount);
  }
  const per = rows[0];
  const index: number[] = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j + 1 < per; j++) {
      const a = i * per + j;
      const b2 = a + per;
      const cx = (pos[a * 3] + pos[b2 * 3]) / 2;
      const cz = (pos[a * 3 + 2] + pos[(a + 1) * 3 + 2]) / 2;
      if (nearStairs(cx, cz) || inR(STEPS_SLUSSEN.top, cx, cz, 0.7)) continue;
      // Wound to face the water (-z).
      index.push(a, a + 1, b2, a + 1, b2 + 1, b2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return { geometry: g, ledges: ledges.filter((l) => !nearStairs(l.x, l.z) && !inR(STEPS_SLUSSEN.top, l.x, l.z, 1)) };
}

/** Bushes of bare twigs with snow on them on some ledges, icicles hanging from others. */
function dressLedges(F: Frame, ledges: readonly Ledge[], r: () => number): void {
  for (const l of ledges) {
    const roll = r();
    if (roll < 0.14) {
      // A young spruce or juniper rooted in a crack of the ledge, snow on it.
      spruce(F, l.x, l.y - 0.05, l.z + 0.2, { h: 0.9 + 1.5 * r(), seed: Math.floor(l.x * 31 + l.y * 7), snow: 1, spread: 0.42 });
    } else if (roll < 0.42) {
      // Icicles from the ledge's lip, where water seeps out of the rock and freezes.
      const len = 0.6 + 1.6 * r();
      F.geometry('ice', icicleGeometry({ x: l.x - len / 2, y: l.y - 0.04, z: l.z - 0.06 }, { x: l.x + len / 2, y: l.y - 0.04, z: l.z - 0.06 }, { perMetre: 6, longest: 0.5 + 0.9 * r(), seed: Math.floor(l.x * 13 + l.y * 3) }));
    }
  }
}
