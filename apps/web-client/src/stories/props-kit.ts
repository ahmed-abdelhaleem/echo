import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Euler, Float32BufferAttribute, Frustum, Group, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, Sphere, SphereGeometry, SplineCurve, TorusGeometry, Vector2, Vector3, type Camera,
} from 'three';
import { BODY_RADIUS } from '../play/walker';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { carModel, type CarKind, type CarModel } from '../drive/car-model';
import { restOnGround } from '../drive/road-state';
import type { Actor, Stand } from '../places/place';
import { groundAt, onRoad } from '../places/town-plan';
import { grip, Item, type Grip, type HoldPose, type ItemSpec } from '../play/item';
import type { Loan, MomentStage } from '../play/moment';
import type { Blocker, CollisionWorld } from '../world/collision';
import { aside as asideOn, flat, walk as walkOn, yawTo } from './shared/kit';

/*
 * Small things the town stories share: props drawn as one mesh each (vertex colours on one
 * shared material, so a prop is one draw call), and the few moves every story makes.
 */

const SHARED = new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, envMapIntensity: 0.6 });
const GLOW = new MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: 0xffd9a0, emissiveIntensity: 0.6 });

type Part = [BufferGeometry, number];
const m4 = new Matrix4();
const eu = new Euler();

/** A piece of a prop: geometry moved into place and painted one colour. */
export function part(g: BufferGeometry, hex: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): Part {
  g.applyMatrix4(m4.makeRotationFromEuler(eu.set(rx, ry, rz)).setPosition(x, y, z));
  return [g, hex];
}

/** Join the parts into one mesh with its colours baked into the vertices. */
export function solid(parts: Part[], glow = false): Mesh {
  const c = new Color();
  const gs = parts.map(([g, hex]) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    c.set(hex);
    const a = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    n.setAttribute('color', new Float32BufferAttribute(a, 3));
    return n;
  });
  const mesh = new Mesh(mergeGeometries(gs), glow ? GLOW : SHARED);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const box = (w: number, h: number, d: number): BoxGeometry => new BoxGeometry(w, h, d);
const cyl = (rt: number, rb: number, h: number, seg = 12): CylinderGeometry => new CylinderGeometry(rt, rb, h, seg);

// ------------------------------------------------------------------ props

/** A worn leather wallet, lying flat. Picked up from above. */
export function wallet(): ItemSpec {
  const g = new Group();
  g.add(solid([part(box(0.105, 0.018, 0.085), 0x5a3420, 0, 0.009), part(box(0.1, 0.004, 0.003), 0x3a2014, 0, 0.012, 0.042)]));
  return {
    id: 'wallet', object: g, zoom: 30, shape: { kind: 'box', min: [-0.053, 0, -0.043], max: [0.053, 0.018, 0.043] },
    // The palm stays a few centimetres up; fingertips close on the edges.
    main: grip([0.01, 0.075, 0], [0, 0, -1], [0, -1, 0], 'plate', [0, 1, 0]),
    inspect: { right: 0.03, up: -0.06, forward: 0.3, pitch: 0.9 },
    carry: { right: 0.2, up: -0.42, forward: 0.12, pitch: 1.2 },
  };
}
/** Where somebody else takes the wallet: the other end, from the side. */
export const WALLET_TAKE: Grip = grip([-0.04, 0.009, 0], [0, 0, -1], [1, 0, 0], 'plate', [-1, 0, 0]);
export const WALLET_HELD: HoldPose = { right: 0.12, up: -0.3, forward: 0.26, pitch: 0.4 };

/** A paper takeaway cup with a lid. */
export function cup(id = 'coffee'): ItemSpec {
  const g = new Group();
  g.add(solid([part(cyl(0.044, 0.033, 0.11, 14), 0xf2ece0, 0, 0.055), part(cyl(0.045, 0.045, 0.034, 14), 0xb8875a, 0, 0.06), part(cyl(0.046, 0.046, 0.012, 14), 0x2a2a2a, 0, 0.116)]));
  return {
    id, object: g, zoom: 30, shape: { kind: 'cylinder', radius: 0.042, y0: 0, y1: 0.12 },
    main: grip([0.047, 0.06, 0], [0, 0.1, -1], [-1, 0, 0], 'mug', [1, 0, 0]),
    inspect: { right: 0.06, up: 0.0, forward: 0.32, pitch: 0, yaw: -0.4 },
    carry: { right: 0.16, up: -0.22, forward: 0.3, pitch: 0, yaw: -0.6 },
  };
}
export const CUP_TAKE: Grip = grip([-0.047, 0.06, 0], [0, 0.1, 1], [1, 0, 0], 'mug', [-1, 0, 0]);
export const CUP_HELD: HoldPose = { right: 0.12, up: -0.2, forward: 0.3, pitch: 0, yaw: Math.PI - 0.5 };

/** A warm roll in a paper napkin. */
export function roll(): ItemSpec {
  const g = new Group();
  const bun = new SphereGeometry(0.055, 12, 8);
  bun.scale(1.2, 0.7, 1);
  g.add(solid([part(box(0.17, 0.004, 0.17), 0xf2eee4, 0, 0.002, 0, 0, 0.6), part(bun, 0xc0843e, 0, 0.034)]));
  return {
    id: 'roll', object: g, zoom: 30, shape: { kind: 'box', min: [-0.07, 0, -0.06], max: [0.07, 0.07, 0.06] },
    main: grip([0, -0.004, 0], [0, 0, -1], [0, 1, 0], 'plate', [0, -1, 0]),
    inspect: { right: 0.04, up: -0.05, forward: 0.32, pitch: 0 },
    carry: { right: 0.14, up: -0.2, forward: 0.3, pitch: 0 },
  };
}
export const ROLL_TAKE: Grip = grip([0.03, -0.004, 0], [0, 0, 1], [0, 1, 0], 'plate', [0, -1, 0]);
export const ROLL_HELD: HoldPose = { right: 0.06, up: -0.12, forward: 0.33, pitch: 0, yaw: Math.PI };

/** A heavy paper shopping bag with rope handles, held by the handles. */
export function bag(id = 'bag', tint = 0xc9a878): ItemSpec {
  const g = new Group();
  const handle = new TorusGeometry(0.06, 0.006, 6, 12, Math.PI);
  const handle2 = handle.clone();
  g.add(solid([
    part(box(0.3, 0.32, 0.15), tint, 0, 0.16), part(box(0.28, 0.06, 0.13), 0x6a8a3a, 0, 0.34),
    part(handle, 0x3a2a1a, 0, 0.32, 0.06), part(handle2, 0x3a2a1a, 0, 0.32, -0.06),
  ]));
  return {
    id, object: g, burden: 0.72, zoom: 40, liftHeight: 0.02, shape: { kind: 'box', min: [-0.02, 0.36, -0.07], max: [0.02, 0.4, 0.07] },
    main: grip([0, 0.39, 0], [1, 0, 0], [0, -1, 0], 'wrap', [0, 1, 0]),
    inspect: { right: 0.24, up: -0.72, forward: 0.06, pitch: 0, yaw: Math.PI / 2 },
    carry: { right: 0.24, up: -0.72, forward: 0.06, pitch: 0, yaw: Math.PI / 2 },
  };
}
export const BAG_TAKE: Grip = grip([0, 0.39, 0], [1, 0, 0], [0, -1, 0], 'wrap', [0, 1, 0]);
export const BAG_HELD: HoldPose = { right: 0.24, up: -0.72, forward: 0.06, pitch: 0, yaw: Math.PI / 2 };

/** A folded note, for under a wiper. */
export function note(): Mesh {
  return solid([part(box(0.1, 0.003, 0.07), 0xf6f2e6), part(box(0.07, 0.0035, 0.004), 0x30406a, 0, 0, -0.01), part(box(0.05, 0.0035, 0.004), 0x30406a, 0, 0, 0.008)]);
}

/** A baker's tray with rolls, carried in two hands. */
export function tray(): Mesh {
  const parts: Part[] = [part(box(0.6, 0.025, 0.4), 0x8a8e92, 0, 0.012)];
  for (let i = 0; i < 12; i++) {
    const s = new SphereGeometry(0.045, 8, 6);
    s.scale(1.2, 0.7, 1);
    parts.push(part(s, 0xb87a3a, -0.23 + (i % 4) * 0.155, 0.045, -0.12 + Math.floor(i / 4) * 0.12));
  }
  return solid(parts);
}

/** A football: two tones, 0.11 m radius, its origin at the centre. */
export function football(): Mesh {
  const g = new SphereGeometry(0.11, 16, 12).toNonIndexed();
  const p = g.attributes.position;
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    // Each face light or dark by where it points, so it reads as patched and shows its spin.
    const x = p.getX(i) + p.getX(i + 1) + p.getX(i + 2);
    const y = p.getY(i) + p.getY(i + 1) + p.getY(i + 2);
    const z = p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2);
    const dark = Math.sin(x * 40) * Math.sin(y * 40) * Math.sin(z * 40) > 0.08;
    for (let k = 0; k < 9; k++) a[i * 3 + k] = dark ? 0.03 : 0.85;
  }
  g.deleteAttribute('uv');
  g.setAttribute('color', new Float32BufferAttribute(a, 3));
  const m = new Mesh(g, SHARED);
  m.castShadow = true;
  return m;
}

/** A town bicycle, side on along +Z, wheels on the ground. One mesh. */
export function bicycle(tint = 0x2f5d7a): Mesh {
  const wheel = (z: number): Part[] => [part(new TorusGeometry(0.33, 0.02, 6, 24), 0x1a1a1a, 0, 0.35, z, 0, Math.PI / 2), part(cyl(0.025, 0.025, 0.06, 6), 0x888888, 0, 0.35, z, 0, 0, Math.PI / 2)];
  const tube = (len: number, x: number, y: number, z: number, rx: number): Part => part(cyl(0.017, 0.017, len, 6), tint, x, y, z, rx);
  return solid([
    ...wheel(-0.52), ...wheel(0.52),
    tube(0.62, 0, 0.62, 0.02, Math.PI / 2.1), tube(0.6, 0, 0.5, -0.22, -0.55), tube(0.55, 0, 0.5, 0.3, 0.5),
    tube(0.5, 0, 0.36, -0.28, Math.PI / 2), tube(0.4, 0, 0.6, 0.47, -0.25), tube(0.4, 0, 0.55, -0.48, 0.5),
    part(box(0.12, 0.04, 0.24), 0x2a2018, 0, 0.84, -0.3), part(cyl(0.012, 0.012, 0.5, 6), 0x777777, 0, 0.92, 0.5, 0, 0, Math.PI / 2),
    part(cyl(0.08, 0.08, 0.02, 10), 0x555555, 0, 0.36, 0.0, 0, 0, Math.PI / 2),
  ]);
}

/** A plain bench for places that have none, seat 0.45 m up, facing +Z. */
export function bench(): Mesh {
  const parts: Part[] = [part(box(1.6, 0.05, 0.42), 0x7a5a3a, 0, 0.45), part(box(1.6, 0.36, 0.04), 0x7a5a3a, 0, 0.7, -0.2, -0.12)];
  for (const x of [-0.7, 0.7]) parts.push(part(box(0.06, 0.45, 0.4), 0x2a2c2e, x, 0.225));
  return solid(parts);
}

/**
 * A small wooden veg crate with a rope handle across the top, carried by the handle at the
 * side like a bag. The handle runs along X; its top is 0.27 m up.
 */
export function crate(id = 'crate', label = 0xe8dcc0): ItemSpec {
  const g = new Group();
  const handle = new TorusGeometry(0.07, 0.007, 6, 12, Math.PI);
  const parts: Part[] = [part(box(0.32, 0.012, 0.2), 0xa88a5e, 0, 0.006)];
  for (const z of [-0.096, 0.096]) for (const y of [0.04, 0.12]) parts.push(part(box(0.32, 0.05, 0.012), 0xb8966a, 0, y, z));
  for (const x of [-0.154, 0.154]) parts.push(part(box(0.012, 0.16, 0.2), 0x9a7a52, x, 0.08));
  // Greens showing over the top, and a paper label on one side.
  parts.push(part(box(0.26, 0.05, 0.15), 0x5a7a3a, 0, 0.15), part(box(0.1, 0.06, 0.002), label, 0.06, 0.08, 0.103));
  parts.push(part(handle, 0x6a5a40, 0, 0.2, 0), part(cyl(0.006, 0.006, 0.06, 5), 0x6a5a40, -0.07, 0.17, 0), part(cyl(0.006, 0.006, 0.06, 5), 0x6a5a40, 0.07, 0.17, 0));
  g.add(solid(parts));
  return {
    id, object: g, burden: 0.8, zoom: 40, liftHeight: 0.02, shape: { kind: 'box', min: [-0.02, 0.25, -0.01], max: [0.02, 0.28, 0.01] },
    main: CRATE_GRIP, inspect: CRATE_HELD, carry: CRATE_HELD,
  };
}
/** Fingers round the top of the handle, palm down. */
export const CRATE_GRIP: Grip = grip([0, 0.27, 0], [1, 0, 0], [0, -1, 0], 'wrap', [0, 1, 0]);
/** Hanging from the hand at the side, its long side along the leg. */
export const CRATE_HELD: HoldPose = { right: 0.26, up: -0.66, forward: 0.06, pitch: 0, yaw: Math.PI / 2 };

/** An apple, held out on a flat palm like the baker's roll. */
export function apple(): ItemSpec {
  const g = new Group();
  const a = new SphereGeometry(0.038, 12, 9);
  a.scale(1, 0.92, 1);
  g.add(solid([part(a, 0x9a2a1e, 0, 0.036), part(cyl(0.003, 0.002, 0.018, 4), 0x4a3a20, 0, 0.074, 0, 0.3)]));
  return {
    id: 'apple', object: g, zoom: 30, shape: { kind: 'box', min: [-0.04, 0, -0.04], max: [0.04, 0.07, 0.04] },
    main: grip([0, -0.004, 0], [0, 0, -1], [0, 1, 0], 'plate', [0, -1, 0]),
    inspect: { right: 0.04, up: -0.05, forward: 0.32, pitch: 0 },
    carry: { right: 0.14, up: -0.2, forward: 0.3, pitch: 0 },
  };
}

/** A waist-high wooden stand by a gate or a door, for leaving things on: its top is 0.85 m up. */
export function stand(): Mesh {
  const parts: Part[] = [part(box(0.7, 0.05, 0.5), 0x7a6040, 0, 0.825)];
  for (const x of [-0.3, 0.3]) for (const z of [-0.2, 0.2]) parts.push(part(box(0.06, 0.8, 0.06), 0x5a4630, x, 0.4, z));
  return solid(parts);
}
export const STAND_TOP = 0.85;

/** A log on its side to sit on, 0.42 m up, lying along X. */
export function log(): Mesh {
  return solid([part(cyl(0.21, 0.22, 1.3, 10), 0x5a4232, 0, 0.21, 0, 0, 0, Math.PI / 2), part(cyl(0.18, 0.18, 0.005, 10), 0xb89a70, 0.651, 0.21, 0, 0, 0, Math.PI / 2), part(cyl(0.18, 0.18, 0.005, 10), 0xb89a70, -0.651, 0.21, 0, 0, 0, Math.PI / 2)]);
}

/** A flat rock to sit on by the road, 0.44 m high. */
export function rock(): Mesh {
  const g = new SphereGeometry(0.5, 9, 6);
  g.scale(1.1, 0.5, 0.8);
  return solid([part(g, 0x7a7870, 0, 0.2)]);
}

/** Flames add light to what is behind them; brighter than white, so they bloom. */
const flameMaterial = (r: number, g: number, b: number): MeshBasicMaterial =>
  new MeshBasicMaterial({ color: new Color(r, g, b), transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });

/** One tongue of flame, a drop drawn out to a point, its foot at the origin and 1 m tall. */
function tongue(): LatheGeometry {
  const at: [number, number][] = [[0, 0], [0.13, 0.08], [0.17, 0.2], [0.13, 0.42], [0.07, 0.68], [0.025, 0.88], [0, 1]];
  return new LatheGeometry(new SplineCurve(at.map(([r, y]) => new Vector2(r, y))).getPoints(12).map((p) => p.setX(Math.max(p.x, 0))), 14);
}

/**
 * A burning fire for a ring of stones that is already there: sticks in a cone, embers, and
 * tongues of flame that lick and lean. `flicker` moves them and says how bright the fire is, 0 to 1.
 */
export function fire(): { group: Group; flicker(t: number): number } {
  const group = new Group();
  const sticks: Part[] = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    sticks.push(part(cyl(0.028, 0.035, 0.66, 6), 0x3a2a1e, Math.sin(a) * 0.17, 0.22, Math.cos(a) * 0.17, Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5));
  }
  group.add(solid(sticks));
  const embers = new Mesh(cyl(0.24, 0.3, 0.05, 12), new MeshBasicMaterial({ color: new Color(1.9, 0.42, 0.08) }));
  embers.position.y = 0.045;
  group.add(embers);
  const shape = tongue();
  const outer = flameMaterial(0.85, 0.2, 0.025);
  const inner = flameMaterial(1.0, 0.42, 0.08);
  // Foot, height and width of each tongue; the last two are the hot heart of it.
  const plan: [number, number, number, number, MeshBasicMaterial][] = [
    [0, 0, 0.82, 1.15, outer], [0.11, 0.05, 0.6, 0.9, outer], [-0.1, 0.07, 0.56, 0.95, outer], [0.02, -0.11, 0.64, 0.9, outer],
    [0.01, 0.01, 0.52, 0.72, inner], [-0.04, -0.03, 0.4, 0.6, inner],
  ];
  const flames = plan.map(([x, z, , , material]) => {
    const f = new Mesh(shape, material);
    f.position.set(x, 0.05, z);
    group.add(f);
    return f;
  });
  return {
    group,
    flicker(t) {
      const wave = (a: number, b: number, i: number): number => Math.sin(t * a + i * 1.7) * 0.6 + Math.sin(t * b + i * 2.9) * 0.4;
      flames.forEach((f, i) => {
        const [, , tall, wide] = plan[i];
        const k = 1 + 0.2 * wave(9.1 + i, 14.3, i);
        f.scale.set(wide * (1.06 - 0.12 * k), tall * k, wide * (1.06 - 0.12 * k));
        f.rotation.set(0.1 * wave(4.3, 7.7, i + 3), t * 0.4 + i, 0.1 * wave(5.1, 6.9, i + 7));
      });
      return 0.86 + 0.14 * wave(8.3, 13.1, 0);
    },
  };
}

/**
 * A car left by the road for a story: resting on its four wheels, solid to walk and drive
 * into, detailed near the camera and plain beyond 40 m, hidden past `far`. Its hazard
 * lights can blink, which shows a long way off at dusk.
 */
export class StoryCar {
  /** Drawn only where there is a page to draw number plates on; headless tests keep just the solid box. */
  readonly near: CarModel | null = null;
  readonly plain: CarModel | null = null;
  readonly position: Vector3;
  hazards = false;
  private blink = 0;
  private close = true;
  constructor(scene: Object3D, world: CollisionWorld, name: string, at: Stand, colour: number, kind: CarKind, private readonly far = 260) {
    this.position = new Vector3(at.x, groundAt(at.x, at.z), at.z);
    const length = kind === 'van' ? 4.8 : 4.3;
    let width = 1.78;
    if (typeof document !== 'undefined') {
      this.near = carModel(colour, 70, { simple: true, kind, plate: 90 });
      this.plain = carModel(colour, 70, { simple: true, kind, plate: 90, far: true });
      for (const m of [this.near, this.plain]) {
        restOnGround(m.object, at.x, at.z, at.yaw, m.wheelBase, m.track, groundAt);
        m.roll(0, 0.15);
        scene.add(m.object);
      }
      this.plain.object.visible = false;
      this.position.copy(this.near.object.position);
      width = this.near.width;
      world.box(name, at.x, at.z, width, this.near.length, { yaw: at.yaw, y1: 1.4 });
    } else world.box(name, at.x, at.z, width, length, { yaw: at.yaw, y1: 1.4 });
  }
  /** Lamps on for the dark. */
  lights(on: boolean): void { this.near?.lights(on); this.plain?.lights(on); }
  update(dt: number, camera: Vector3): void {
    if (!this.near || !this.plain) return;
    const d = this.position.distanceTo(camera);
    const close = d < (this.close ? 40 : 36);
    this.close = close;
    this.near.object.visible = close;
    this.plain.object.visible = !close && d < this.far;
    this.blink = (this.blink + dt) % 0.9;
    const on = this.hazards && this.blink < 0.45;
    const m = close ? this.near : this.plain;
    m.indicate(on, on);
  }
}

// ------------------------------------------------------------------ moves

export { face, flat, yawTo } from './shared/kit';

/**
 * Walk somewhere, then face `yaw` (or the way of walking). Somebody this walker gives way to
 * standing right on the line (see `giveWay`) is passed by a step to the side, not walked into.
 */
export const walk = (a: Actor, to: { x: number; z: number; yaw?: number }, pace = 1.4): Promise<void> => walkOn(a, to, pace, onRoad);

/** A point beside whoever stands in the way from `a` to `to`, or null when the way is clear. Never out into Harbor's roads. */
export const aside = (a: Actor, to: { x: number; z: number }): { x: number; z: number } | null => asideOn(a, to, onRoad);

/** Nobody can tell a body from a bush beyond this; hide it so it costs nothing. */
export function hideFar(actors: readonly Actor[], camera: Vector3, r = 70): void {
  for (const a of actors) a.person.object.visible = a.person.position.distanceToSquared(camera) < r * r;
}

export { Gaze } from './shared/kit';

/** Put an item at rest in the world and remember it as home. */
export function rest(item: Item, x: number, y: number, z: number, yaw = 0): Item {
  item.object.position.set(x, y, z);
  item.object.rotation.set(0, yaw, 0);
  item.object.updateMatrixWorld(true);
  item.captureRest();
  item.home.copy(item.rest);
  return item;
}

/** An Item from a spec, already in the scene, resting at a point. */
export function prop(scene: Object3D, spec: ItemSpec, x: number, y: number, z: number, yaw = 0): Item {
  scene.add(spec.object);
  return rest(new Item(spec), x, y, z, yaw);
}

/** Take an item back from whoever holds it and put it home. Safe to call any time. */
export function recall(item: Item, hands: { item: Item | null; detach(): unknown }[]): void {
  for (const h of hands) if (h.item === item) h.detach();
  item.held = false;
  item.setWorld(item.home);
  item.captureRest();
}

/** The player picks an item up with the borrowed body; true once it is in hand. */
export async function pickUpWith(s: MomentStage, loan: Loan, item: Item, avoid?: { x: number; z: number }): Promise<boolean> {
  const p = s.player;
  const at = item.position(new Vector3());
  // Face the way the fingers will point, so the wrist is not twisted round; for a grip
  // straight up or down, face it from where the body is.
  const along = new Vector3().setFromMatrixColumn(item.spec.main.matrix, 1).transformDirection(item.object.matrixWorld);
  let yaw = Math.hypot(along.x, along.z) > 0.3 ? Math.atan2(along.x, along.z) : yawTo(p.person.position, at);
  // Not standing in somebody who is right beside it: come at it from their far side.
  if (avoid && Math.hypot(at.x - Math.sin(yaw) * 0.5 - avoid.x, at.z - Math.cos(yaw) * 0.5 - avoid.z) < 0.9) yaw += Math.PI;
  // A first stand half a metre short of it, then the hand's own working spot from there.
  const stand = p.walker.workSpot({ x: at.x - Math.sin(yaw) * 0.5, z: at.z - Math.cos(yaw) * 0.5, yaw }, at, 'R', avoid);
  if (!(await loan.walkTo(stand, at)) || loan.left()) return false;
  if (p.hands.item) return false;
  await p.hands.pickUp(item, item.spec.carry);
  if (p.hands.item !== item) return false;
  s.carry(item);
  return true;
}

/**
 * Where to stand to face someone at arm's length. Straight in front when there is room; by a
 * rail or a wall, the free place nearest to that, so nobody ends up squeezed against them.
 */
export function before(other: Actor, gap = 0.85): Stand {
  const o = other.person.position;
  const { world } = other.walker;
  const at = (turn: number): Stand => {
    const yaw = other.person.yaw + turn;
    return { x: o.x + Math.sin(yaw) * gap, z: o.z + Math.cos(yaw) * gap, yaw: yaw + Math.PI };
  };
  for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.2, -2.2]) {
    const s = at(turn);
    if (world.isFree(s.x, s.z, BODY_RADIUS)) return s;
  }
  return at(0);
}

/**
 * A body the traffic must let by: a thin post that follows a person around. It is off
 * unless switched on, since it would push its own walker aside; use it while the person
 * is moved by hand (actor.manual) or stands still.
 */
export class Post {
  readonly b: Blocker;
  constructor(world: CollisionWorld, name: string) {
    this.b = world.post(name, 0, -9999, 0.3, 1.7);
    this.b.moving = true;
    this.b.enabled = false;
  }
  at(x: number, z: number): void { this.b.x = x; this.b.z = z; this.b.enabled = true; }
  off(): void { this.b.enabled = false; this.b.z = -9999; }
}

/** Ground height under a point, for props. */
export const floorAt = (x: number, z: number): number => groundAt(x, z);

/**
 * Somewhere a person is going after the story is over. The director stops every walk when
 * a moment ends, so this starts it again until they get there.
 */
export class Errand {
  private to: { x: number; z: number; yaw?: number } | null = null;
  private pace = 1.3;
  constructor(private readonly a: Actor) {}
  go(to: { x: number; z: number; yaw?: number }, pace = 1.3): void { this.to = to; this.pace = pace; void walk(this.a, to, pace); }
  stop(): void { this.to = null; }
  get going(): boolean { return this.to !== null; }
  update(): void {
    if (!this.to || this.a.walker.busy || this.a.person.seat) return;
    if (flat(this.a.person.position, this.to) < 0.4) { this.to = null; return; }
    void walk(this.a, this.to, this.pace);
  }
}

/** Put an item where someone's right hand already is, then close the hand on it and lift it. */
export async function holdNow(who: Actor, it: Item, pose: HoldPose): Promise<void> {
  it.object.visible = true;
  who.person.object.updateMatrixWorld(true);
  const palm = who.person.right.palmWorld(new Matrix4());
  it.setWorld(palm.multiply(new Matrix4().copy(it.spec.main.matrix).invert()));
  it.captureRest();
  await who.hands.pickUp(it, pose);
}

/** A cup raised to the mouth, relative to the chest. */
export const DRINK = { right: 0.03, up: 0.06, forward: 0.2, pitch: -0.5, yaw: -0.2 };

/** A cup or a roll goes into a coat pocket: the hand drops to the hip and comes back empty. */
export async function pocket(who: Actor, it: Item): Promise<void> {
  if (who.hands.item !== it) return;
  await who.hands.moveTo({ right: 0.2, up: -0.42, forward: 0.08, pitch: 0 }, { seconds: 0.6 });
  if (who.hands.item !== it) return;
  it.object.visible = false;
  who.hands.release();
}

/**
 * Stop whatever a body is playing without a zero fade: an act started this very frame and
 * stopped with fade 0 divides nothing by nothing and fills the skeleton with NaN.
 */
export function stillNow(a: Actor): void { a.person.stopActs(0.05); }

/** Keep a story's people from walking through the player. */
export function giveWay(actors: readonly Actor[], player: Actor): void {
  for (const a of actors) if (!a.walker.others.includes(player.walker)) a.walker.others = [...a.walker.others, player.walker];
}

const frustum = new Frustum();
const viewProj = new Matrix4();
const sphere = new Sphere(new Vector3(), 1.1);
/** No one is put back where they started in front of the player: only this far off, or out of view. */
export const OUT_OF_SIGHT = 45;

/**
 * People going back to where a story starts. Nobody vanishes and reappears in view: a reset
 * sends them walking back, and they are only placed there (and seated, if they sit) once the
 * camera is looking elsewhere or is more than 45 m away, or when they get there on foot.
 */
export class Homes {
  private readonly spots = new Map<Actor, { x: number; z: number; yaw: number; put: () => void }>();
  private readonly pending = new Set<Actor>();
  constructor(private readonly camera: Camera | { position: Vector3 }) {}

  /** `put` places the person there at once (usually `someone().home`, plus whatever they hold or sit on). */
  add(a: Actor, spot: { x: number; z: number; yaw: number }, put: () => void): void { this.spots.set(a, { ...spot, put }); }

  /** Back to the start, when nobody sees it. Walks there meanwhile, never through a wall. */
  later(a: Actor): void {
    const s = this.spots.get(a);
    if (!s) return;
    this.pending.add(a);
    a.manual = false;
    stillNow(a);
    a.person.lookTarget = null;
    if (!a.person.seat && flat(a.person.position, s) > 0.4) void a.walker.goTo(s.x, s.z, s.yaw, 1.2);
  }

  /** At once, whoever might see. */
  now(a: Actor): void { this.pending.delete(a); this.spots.get(a)?.put(); stillNow(a); }

  waiting(a: Actor): boolean { return this.pending.has(a); }
  get idle(): boolean { return this.pending.size === 0; }

  /** Whether the camera could see this person right now. */
  seen(a: Actor): boolean { return a.person.object.visible && this.sees(a.person.position, 0.9); }

  /** Whether the camera could see a point (raised by `up`) within 45 m. */
  sees(p: Vector3, up = 0): boolean {
    const cam = this.camera as Camera;
    if (cam.position.distanceToSquared(p) > OUT_OF_SIGHT * OUT_OF_SIGHT || !cam.isCamera) return false;
    viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProj);
    sphere.center.set(p.x, p.y + up, p.z);
    return frustum.intersectsSphere(sphere);
  }

  /** Each frame: place whoever is out of sight or has walked home. */
  update(): void {
    if (this.pending.size === 0) return;
    for (const a of this.pending) {
      const s = this.spots.get(a)!;
      const there = !a.walker.busy && flat(a.person.position, s) < 0.4;
      if (there || !this.seen(a)) { this.pending.delete(a); s.put(); stillNow(a); continue; }
      // Called off by somebody (the director stops walks when a story ends): set off again.
      if (!a.walker.busy && !a.person.seat) void a.walker.goTo(s.x, s.z, s.yaw, 1.2);
    }
  }

  /** Before a story begins again: wait for everyone to be back, placing them at the end of it. */
  async ready(s: MomentStage, seconds = 25): Promise<void> {
    if (this.pending.size === 0) return;
    await s.time.until(() => this.pending.size === 0, seconds);
    for (const a of [...this.pending]) this.now(a);
  }
}
