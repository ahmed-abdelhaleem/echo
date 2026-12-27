import { BoxGeometry, Color, CylinderGeometry, Float32BufferAttribute, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry, type Object3D } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { carModel, type CarKind } from '../../drive/car-model';
import { terrainOf, playerCar } from '../../drive/car';
import { bicycle } from '../../drive/bicycle';
import { graphFrom } from '../../drive/lanes';
import { traffic, type Traffic } from '../../drive/traffic';
import type { Terrain } from '../../drive/car-physics';
import type { OpenBuild } from '../../open/build';
import { Cart, Donkey, DONKEY, loadDonkey } from '../../open/animals';
import type { Crowd } from '../../open/crowd';
import type { Stand } from '../../open/types';
import type { Vehicle } from '../../play/vehicle';
import { BANK_DONKEY } from './banks';
import { BIKE, PARKED, PLAYER_CAR, ROAD, ground, onRoad, soft, surface } from './plan';

/**
 * What moves on wheels: tuk-tuks and a pick-up going round the ring of Market Road, East Lane,
 * North Lane and Matruh Road; a donkey cart at walking pace on Market Road and Garden Track;
 * the family's white Land Cruiser pick-up (in the yard by day, beside the camp at night); the
 * bicycle in its rack by the square. Nothing is ever parked in the road.
 */

export interface Wheels {
  traffic: Traffic;
  toyota: Vehicle;
  bike: Vehicle;
  carts: CartRoute[];
  /** The Toyota's tyres let down for the sand (design 2.5); true once air was let out. */
  aired: { value: boolean };
  /** Runs every frame after the cars move (the air-out prompts follow the Toyota). */
  watch: () => void;
  /** Put the Toyota where the stretch has it. */
  place(beat: string): void;
  /** Stand the Toyota somewhere else, empty and still (the tools use it to start a drive at the dunes). */
  park(at: Stand): void;
  update(dt: number, now: number, camera: Vector3, focus: Vector3): void;
  reset(): void;
}

/** A donkey cart going back and forth along a route at walking pace, stopping for whoever stands in its way. */
export class CartRoute {
  private s = 0;
  private dir = 1;
  private wait = 0;
  readonly length: number;
  constructor(readonly donkey: Donkey, readonly cart: Cart, readonly points: readonly { x: number; z: number }[], private readonly start: number, readonly blocker: { x: number; z: number; enabled: boolean; yaw: number }) {
    let l = 0;
    for (let i = 1; i < points.length; i++) l += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    this.length = l;
    this.reset();
  }
  reset(): void { this.s = this.start * this.length; this.dir = 1; this.wait = 0; this.place(); }
  private at(s: number): { x: number; z: number; yaw: number } {
    let left = Math.max(0, Math.min(this.length, s));
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1];
      const b = this.points[i];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      if (left <= l || i === this.points.length - 1) {
        const t = Math.min(1, left / l);
        return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2((b.x - a.x) * this.dir, (b.z - a.z) * this.dir) };
      }
      left -= l;
    }
    return { x: this.points[0].x, z: this.points[0].z, yaw: 0 };
  }
  private place(): void {
    const p = this.at(this.s);
    this.donkey.position.x = p.x;
    this.donkey.position.z = p.z;
    this.donkey.yaw = p.yaw;
  }
  update(dt: number, ahead: (x: number, z: number) => boolean): void {
    if (this.wait > 0) this.wait -= dt;
    else {
      const p = this.at(this.s);
      const fx = Math.sin(p.yaw);
      const fz = Math.cos(p.yaw);
      // Somebody in front: stand and wait.
      if (!ahead(p.x + fx * 2.2, p.z + fz * 2.2)) { this.donkey.update(dt); this.cart.update(dt); return; }
      this.s += this.dir * DONKEY.walk * dt;
      if (this.s >= this.length || this.s <= 0) { this.dir = -this.dir; this.wait = 6; this.s = Math.max(0, Math.min(this.length, this.s)); }
      this.place();
    }
    this.blocker.x = this.cart.object.position.x;
    this.blocker.z = this.cart.object.position.z;
    this.blocker.yaw = this.donkey.yaw;
    this.donkey.update(dt);
    this.cart.update(dt);
  }
}

export async function wheels(b: OpenBuild, crowd: Crowd | null): Promise<Wheels> {
  const aired = { value: false };
  const drive = { ground, onRoad, surface };
  // ---- the ring
  const node = (id: string, x: number, z: number): { id: string; x: number; z: number; lights: boolean } => ({ id, x, z, lights: false });
  const graph = graphFrom({
    nodes: [node('sw', -60, 0), node('se', 60, 0), node('ne', 60, -140), node('nw', -60, -140), node('east', 158, 0), node('south', -60, 98)],
    edges: [
      { id: 'souq', a: 'sw', b: 'se', points: [{ x: -60, z: 0 }, { x: 60, z: 0 }], top: 9 },
      { id: 'souq-east', a: 'se', b: 'east', points: [{ x: 60, z: 0 }, { x: 158, z: 0 }], top: 10, minor: true },
      { id: 'sharq', a: 'se', b: 'ne', points: [...ROAD.sharq.points].reverse(), top: 9 },
      { id: 'shimal', a: 'ne', b: 'nw', points: [...ROAD.shimal.points].reverse(), top: 10 },
      { id: 'matruh', a: 'nw', b: 'sw', points: [{ x: -60, z: -140 }, { x: -60, z: 0 }], top: 11 },
      { id: 'matruh-south', a: 'sw', b: 'south', points: [{ x: -60, z: 0 }, { x: -60, z: 98 }], top: 11, minor: true },
    ],
    ring: ['souq', 'sharq', 'shimal', 'matruh'],
  });
  const cars = await traffic(b, {
    graph,
    parked: PARKED.map((q, i) => ({ id: q.id, x: q.x, z: q.z, yaw: q.yaw, kind: q.kind, colour: q.kind === 'cruiser' ? 0xd9d4c4 : q.kind === 'microbus' ? 0xe8e6df : [0xc8321e, 0x2a5aa8, 0xd9a23a][i % 3] })),
    ground,
    byBeat: {
      'siwa-morning': { cars: 2, ring: 2, seed: 11, lights: false },
      'siwa-afternoon': { cars: 2, ring: 3, seed: 13, lights: false },
      'siwa-night': { cars: 0, ring: 1, seed: 17, lights: true },
    },
    kinds: ['tuktuk', 'tuktuk', 'cruiser', 'tuktuk'],
    colours: [0xc8321e, 0x2a5aa8, 0xe8e6df, 0xd9a23a, 0x1e7a4a],
    // Every car on the ring the shared one of its kind (the tuk-tuk is the drive's own now), on Egyptian plates.
    make: (kind, look) => carModel(look.colour, look.seed, { simple: look.simple, kind: kind as CarKind, plate: look.plate, plates: 'egypt', far: look.far }),
    top: { tuktuk: 8, cruiser: 11 },
    crowd, player: b.plan.playerBody ?? b.plan.playerName,
  });

  // ---- the player's own
  const start: Stand = { ...PLAYER_CAR.day };
  const terrain: Terrain = { ...terrainOf(drive), soft, aired: () => aired.value };
  const toyota = await playerCar(b, start, { ...drive, id: PLAYER_CAR.id, name: 'omar', colour: PLAYER_CAR.colour, kind: 'cruiser', watch: null, terrain, plates: 'egypt' });
  roofRack(b, toyota.object);
  // The salt works' old pick-up, backed up to the flat's east edge with a load of sacks in the bed.
  {
    const truck = carModel(0xcfd2cc, 21, { simple: true, kind: 'cruiser', plates: 'egypt' });
    const at = { x: -76.6, z: 129, yaw: Math.PI };
    truck.object.position.set(at.x, ground(at.x, at.z), at.z);
    truck.object.rotation.y = at.yaw;
    truck.object.name = 'salt works pick-up';
    const sacks: BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const g = new SphereGeometry(0.3, 8, 5).scale(1, 0.55, 1.4).translate(-0.38 + (i % 2) * 0.76, 1.08 + Math.floor(i / 4) * 0.25, -1.4 - (Math.floor(i / 2) % 2) * 0.6);
      sacks.push(g.toNonIndexed());
      g.dispose();
    }
    const sg = mergeGeometries(sacks);
    for (const g of sacks) g.dispose();
    if (sg) {
      const sm = new MeshStandardMaterial({ color: 0xeeebe2, roughness: 0.95 });
      sm.name = 'salt sacks';
      const mesh = new Mesh(sg, sm);
      mesh.castShadow = true;
      truck.object.add(mesh);
      b.own.add(sg);
      b.own.add(sm);
    }
    b.scene.add(truck.object);
    b.world.box('salt-truck', at.x, at.z, truck.width + 0.1, truck.length + 0.1, { yaw: at.yaw, y1: 1.9 });
  }
  const bike = await bicycle(b, BIKE.at, { ...drive, id: BIKE.id, name: 'omar' });

  // ---- donkey carts
  const model = b.own.add(await loadDonkey());
  const routes: { pts: { x: number; z: number }[]; start: number }[] = [
    { pts: [{ x: -54, z: 1.6 }, { x: 98, z: 1.6 }, { x: 100.4, z: 6 }, { x: 100.4, z: 60 }], start: 0.25 },
    { pts: [{ x: 156, z: -1.6 }, { x: 64, z: -1.6 }], start: 0.6 },
  ];
  const carts = routes.map((r, i) => {
    const donkey = b.own.add(new Donkey(model, { seed: 3 + i }));
    donkey.ground = ground;
    const cart = b.own.add(new Cart());
    cart.ground = ground;
    cart.hitchTo(donkey);
    b.scene.add(donkey.object, cart.object);
    const blocker = b.world.box(`cart-${i}`, r.pts[0].x, r.pts[0].z, 1.6, 2.6, { moving: true, y1: 1.4 });
    return new CartRoute(donkey, cart, r.pts, r.start, blocker);
  });
  // A donkey tethered on the channel bank behind the houses, at its post and its heap of clover: it shifts its weight and looks about.
  const tethered = b.own.add(new Donkey(model, { seed: 9 }));
  tethered.ground = ground;
  tethered.place(BANK_DONKEY.x, BANK_DONKEY.z, BANK_DONKEY.yaw);
  b.scene.add(tethered.object);
  b.hearing.donkey(tethered);
  b.world.box('bank-donkey', BANK_DONKEY.x, BANK_DONKEY.z, 0.7, 1.9, { yaw: BANK_DONKEY.yaw, y1: 1.3 });
  const look = new Vector3();
  const clear = (x: number, z: number): boolean => {
    const out: { x: number; z: number }[] = [];
    if (crowd) crowd.peopleNear(x, z, 1.6, out as never);
    return out.length === 0 && b.world.blockers.every((q) => !q.name.startsWith('car:') || Math.hypot(q.x - x, q.z - z) > 2.5);
  };

  const out: Wheels = {
    traffic: cars, toyota, bike, carts, aired, watch: () => {},
    place: (beat) => {
      Object.assign(start, beat === 'siwa-night' ? PLAYER_CAR.night : PLAYER_CAR.day);
      toyota.reset();
      aired.value = false;
    },
    park: (at) => { Object.assign(start, at); toyota.reset(); },
    update: (dt, now, camera, _focus) => {
      cars.update(dt, now, camera);
      for (const c of carts) c.update(dt, clear);
      // Head down to the clover, then up to look along the bank, and down again.
      const t = now * 0.21;
      const up = Math.sin(t) > 0.3;
      tethered.lookTarget = look.set(BANK_DONKEY.x + Math.sin(BANK_DONKEY.yaw + Math.sin(t * 1.7) * 0.8) * 4, up ? 1.2 : 0.1, BANK_DONKEY.z + Math.cos(BANK_DONKEY.yaw + Math.sin(t * 1.7) * 0.8) * 4);
      tethered.update(dt);
      out.watch();
    },
    reset: () => {
      cars.reset();
      for (const c of carts) c.reset();
    },
  };
  return out;
}

export type { Object3D };

/**
 * The desert pick-up's roof rack (design 2: "dusty, a rack on the roof"): a frame of steel tube
 * over the cab roof with cross bars, a rolled rug and two jerry cans strapped on, and in the bed a
 * spare wheel and a sack. On the body, so it rocks with the suspension; one mesh per material.
 */
function roofRack(b: OpenBuild, car: Object3D): void {
  const body = car.children[0] ?? car;
  const metal: BufferGeometry[] = [];
  const load: BufferGeometry[] = [];
  const tube = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number): void => {
    const a = new Vector3(ax, ay, az);
    const c = new Vector3(bx, by, bz);
    const len = a.distanceTo(c);
    const g = new CylinderGeometry(r, r, len, 6);
    g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), c.clone().sub(a).normalize()));
    g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    metal.push(g.toNonIndexed());
    g.dispose();
  };
  const box = (list: BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number, col: number, yaw = 0): void => {
    const g = new BoxGeometry(w, h, d).rotateY(yaw).translate(x, y, z).toNonIndexed();
    paint(g, col);
    list.push(g);
  };
  const paint = (g: BufferGeometry, col: number): void => {
    const c = new Color(col);
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new Float32BufferAttribute(a, 3));
    g.deleteAttribute('uv');
  };
  // Inner frame = car frame, less the body's lift.
  const y0 = 1.9 + 0.08 - 0.4;
  const x = 0.74;
  const zF = 0.86;
  const zR = -0.2;
  for (const s of [-1, 1]) {
    tube(s * x, y0, zR, s * x, y0, zF, 0.018);
    tube(s * x, y0 + 0.12, zR + 0.04, s * x, y0 + 0.12, zF - 0.04, 0.014);
    for (const z of [zR, (zR + zF) / 2, zF]) tube(s * x, y0 - 0.08, z, s * x, y0 + 0.12, z, 0.014);
  }
  for (let i = 0; i <= 4; i++) {
    const z = zR + ((zF - zR) * i) / 4;
    tube(-x, y0, z, x, y0, z, 0.014);
  }
  for (const g of metal) paint(g, 0x2a2a2a);
  // A rolled rug, two jerry cans.
  const rug = new CylinderGeometry(0.11, 0.11, 1.3, 10).rotateZ(Math.PI / 2).translate(0, y0 + 0.13, zR + 0.25).toNonIndexed();
  paint(rug, 0x8a2a22);
  load.push(rug);
  for (const s of [-0.28, 0.06]) box(load, 0.18, 0.32, 0.46, s, y0 + 0.17, zF - 0.32, 0x3f5a2a);
  // In the bed: the spare wheel lying flat, a sack.
  const tyre = new TorusGeometry(0.28, 0.1, 6, 14).rotateX(Math.PI / 2).translate(-0.35, 0.92 - 0.4 + 0.11, -1.6).toNonIndexed();
  paint(tyre, 0x1c1c1c);
  load.push(tyre);
  box(load, 0.5, 0.3, 0.4, 0.4, 0.92 - 0.4 + 0.15, -1.9, 0xc9b48a, 0.3);
  const merged = mergeGeometries([...metal, ...load]);
  for (const g of [...metal, ...load]) g.dispose();
  if (!merged) return;
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 });
  mat.name = 'siwa toyota rack';
  const mesh = new Mesh(merged, mat);
  mesh.name = 'toyota rack';
  mesh.castShadow = true;
  body.add(mesh);
  b.own.add(merged);
  b.own.add(mat);
}
