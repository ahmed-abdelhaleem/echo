import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, CatmullRomCurve3, Matrix4, SkinnedMesh, TubeGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Object3D, Quaternion, RepeatWrapping,
  SphereGeometry, SRGBColorSpace, TextureLoader, TorusGeometry, Vector3, type Bone, type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneRig } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { angleTo, clamp, damp } from '../character/clips';
import type { Seat } from '../character/person';
import { slab } from '../world/kit';

/**
 * The donkey of Siwa and the karetta it pulls.
 *
 * The body is `people/donkey.glb` (a 39-bone quadruped rig with no clips); everything it
 * does is made here: walk, trot and standing about, the head nodding with the forefeet, ears
 * that turn and flick, a tail that hangs and swishes. Hooves stick: a hoof that carries
 * weight is held at its spot on the ground until it lifts, as people's feet are (README rule 1),
 * and each leg reaches it through its own joints.
 *
 * All leg and neck movement turns about the body's own sideways axis, so a leg is worked out
 * in the side view (y up, z forward) and turned back into bone rotations at the end.
 *
 * Model space: metres, the donkey faces +Z, hooves on y = 0, withers about 1.07 m.
 */

export type Gait = 'idle' | 'walk' | 'trot';
export type Leg = 'LH' | 'LF' | 'RH' | 'RF';
export const LEGS: readonly Leg[] = ['LH', 'LF', 'RH', 'RF'];

/**
 * Where in one stride each hoof comes down, as a fraction of the stride. The walk is the
 * lateral sequence of every four-footed walker (left hind, left fore, right hind, right fore,
 * evenly spaced); the trot sets diagonal pairs down together. RF's trot value is 1, not 0, so
 * blending from the walk moves it forward and never back across the whole stride.
 */
export const PHASE: Readonly<Record<'walk' | 'trot', Readonly<Record<Leg, number>>>> = {
  walk: { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 },
  trot: { LH: 0, RF: 1, RH: 0.5, LF: 0.5 },
};

/** Speeds, metres a second. A donkey walks at about 1.2 and trots at 2.5 to 3.5. */
export const DONKEY = { walk: 1.25, trot: 3, trotFrom: 1.7, trotFull: 2.3 } as const;

const smooth = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const frac = (x: number): number => x - Math.floor(x);

/** How much of a trot the legs are doing at this speed, 0 (walk) .. 1 (trot). */
export const trotness = (speed: number): number => smooth(DONKEY.trotFrom, DONKEY.trotFull, Math.abs(speed));
export const gaitFor = (speed: number): Gait => (Math.abs(speed) < 0.05 ? 'idle' : trotness(speed) < 0.5 ? 'walk' : 'trot');
/** Where in the stride this leg's hoof comes down, blended between walk and trot. */
export const phaseOf = (leg: Leg, trot: number): number => PHASE.walk[leg] + (PHASE.trot[leg] - PHASE.walk[leg]) * trot;
/** Share of the stride a hoof is on the ground: two thirds at a walk, under half at a trot (a moment with all four up). */
export const dutyOf = (trot: number): number => 0.66 + (0.42 - 0.66) * trot;
/** Strides a second. Short legs take quick steps: about 1.6 at a walk, 2.3 at a trot. */
export const cadence = (speed: number, trot: number): number => {
  const s = Math.abs(speed);
  return Math.max(0.9, (1.05 + 0.42 * s) * (1 - trot) + (1.7 + 0.2 * s) * trot);
};

/** The order hooves come down in one stride, starting from left hind. Pure, for tests and sound. */
export function footfalls(trot: number): Leg[] {
  return [...LEGS].sort((a, b) => frac(phaseOf(a, trot)) - frac(phaseOf(b, trot)) || LEGS.indexOf(a) - LEGS.indexOf(b));
}

/** A point in the side view: up and forward. */
export interface Side { y: number; z: number }
/** Angle of a side-view direction; turning about +X adds to it. */
const ang = (y: number, z: number): number => Math.atan2(z, y);

/**
 * Two bones in the side view from `root` reaching for `target`. `bend` (+1 or -1) is the
 * side the middle joint goes, kept from the rest pose so a knee never bends the wrong way.
 * Returns the two bones' directions and how far the target was out of reach (0 when reached).
 */
export function reach2(root: Side, l0: number, l1: number, target: Side, bend: number): { a0: number; a1: number; short: number } {
  const dy = target.y - root.y;
  const dz = target.z - root.z;
  const d = Math.hypot(dy, dz) || 1e-6;
  const most = l0 + l1 - 1e-4;
  const least = Math.abs(l0 - l1) + 1e-4;
  const dc = clamp(d, least, most);
  const base = ang(dy, dz);
  const open = Math.acos(clamp((l0 * l0 + dc * dc - l1 * l1) / (2 * l0 * dc), -1, 1));
  const a0 = base + bend * open;
  const ey = root.y + Math.cos(a0) * l0;
  const ez = root.z + Math.sin(a0) * l0;
  const ty = root.y + (dy / d) * dc;
  const tz = root.z + (dz / d) * dc;
  return { a0, a1: ang(ty - ey, tz - ez), short: Math.max(0, d - most) };
}

/** A loaded donkey body: one per page is enough, every donkey is a clone of it. */
export interface DonkeyModel {
  scene: Group;
  /** Frees the shared mesh, material and textures. Only when no donkey made from it is drawn any more. */
  dispose(): void;
}

/** Builds a body from the file's bytes. Without textures (tests, or before they load) the coat is plain grey. */
export async function parseDonkey(data: ArrayBuffer, maps: { map?: Texture | null; bump?: Texture | null } = {}): Promise<DonkeyModel> {
  const gltf = await new GLTFLoader().parseAsync(data, '');
  // Short dull coat: no shine at all, the bump map gives the hair.
  const coat = new MeshStandardMaterial({ name: 'donkey', color: maps.map ? 0xffffff : 0x8d8478, map: maps.map ?? null, bumpMap: maps.bump ?? null, bumpScale: 1.6, roughness: 0.93, metalness: 0, envMapIntensity: 0.5 });
  const owned: { dispose(): void }[] = [coat];
  if (maps.map) owned.push(maps.map);
  if (maps.bump) owned.push(maps.bump);
  gltf.scene.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    (m.material as MeshStandardMaterial).dispose();
    m.material = coat;
    m.castShadow = true;
    m.receiveShadow = true;
    // Skinned: its bounds do not follow the bones.
    m.frustumCulled = false;
    owned.push(m.geometry);
  });
  return { scene: gltf.scene as Group, dispose: () => { for (const x of owned) x.dispose(); } };
}

/** Loads `donkey.glb` and its coat from the people folder. */
export async function loadDonkey(base = 'assets/people/'): Promise<DonkeyModel> {
  const textures = new TextureLoader();
  const tex = async (file: string, colour: boolean): Promise<Texture | null> => {
    try {
      const t = await textures.loadAsync(`${base}${file}`);
      if (colour) t.colorSpace = SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    } catch { return null; }
  };
  const [data, map, bump] = await Promise.all([
    fetch(`${base}donkey.glb`).then((r) => { if (!r.ok) throw new Error(`donkey.glb: ${r.status}`); return r.arrayBuffer(); }),
    tex('donkey_color.webp', true), tex('donkey_bump.webp', false),
  ]);
  return parseDonkey(data, { map, bump });
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

interface Joint { bone: Bone; rest: Quaternion; world: Quaternion; inverse: Quaternion; /** Model-space matrix at rest. */ matrix: Matrix4 }

interface LegRig {
  leg: Leg;
  front: boolean;
  joints: Joint[];
  /** Rest positions of the joints and the hoof, side view, model space. */
  at: Side[];
  x: number;
  /** Rest direction and length of each segment. */
  dir: number[];
  len: number[];
  bend: number;
  /** World point the hoof stands on while it carries weight. */
  planted: Vector3;
  down: boolean;
  /** Model-space hoof where it lifted, the start of its swing. */
  lift: Side;
  /** Hoof target this frame (model space) and how far out of reach it was. */
  hoof: Side;
  short: number;
  /** Fold of the cannon and pastern this frame, radians. */
  flexLow: number;
  flexPastern: number;
}

/** Seeded, so two donkeys do not flick their ears together and a test sees the same every time. */
function seeded(seed: number): () => number {
  let s = (Math.floor(seed) % 2147483646) + 1;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

/**
 * One donkey. Whoever moves it sets `position` (x, z) and `yaw` and calls `update(dt)`; the
 * legs work out the gait from how far the body really went, as `Person` does. Faces +Z at yaw 0.
 */
export class Donkey {
  readonly object = new Group();
  /** Ground height under a point; the body stands on it and each hoof finds its own. */
  ground: (x: number, z: number) => number = () => 0;
  yaw = 0;
  /** Something to look at (a person offering a date), or null to look ahead. */
  lookTarget: Vector3 | null = null;
  /** Count of hooves that came down, by leg, for sound and tests. */
  readonly steps: Record<Leg, number> = { LH: 0, LF: 0, RH: 0, RF: 0 };
  /** Called as each hoof comes down, with where it is. */
  onStep: ((leg: Leg, at: Vector3, strength: number) => void) | null = null;

  private readonly body: Object3D;
  private readonly skin: Float32Array;
  private readonly faces: Uint32Array;
  private readonly joints = new Map<string, Joint>();
  private readonly legs: LegRig[];
  private readonly root: Bone;
  private readonly rootY: number;
  private readonly rand: () => number;
  private readonly last = new Vector3();
  private lastYaw = 0;
  private moved = false;
  /** Smoothed forward speed, m/s, and turning speed, rad/s. */
  private pace = 0;
  private turn = 0;
  private trot = 0;
  private cycle = 0;
  private bob = 0;
  private time = 0;
  private headDown = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private readonly ears = { L: { turn: 0, want: 0, flick: 0, next: 2 }, R: { turn: 0, want: 0, flick: 0, next: 3.5 } };
  private swish = 0;
  private swishIn = 4;
  private chew = 0;
  /** Standing hip-shot: which hind leg rests on its toe, and for how long yet. */
  private rest: { leg: Leg | null; amount: number; next: number } = { leg: null, amount: 0, next: 8 };
  private graze = { amount: 0, next: 12 };
  private readonly q = new Quaternion();
  private readonly q2 = new Quaternion();
  private readonly v = new Vector3();

  constructor(model: DonkeyModel, options: { seed?: number } = {}) {
    this.body = cloneRig(model.scene);
    this.object.add(this.body);
    this.object.name = 'donkey';
    this.rand = seeded(options.seed ?? 1);
    this.body.updateMatrixWorld(true);
    this.body.traverse((o) => {
      if (!(o as Bone).isBone && !o.name.startsWith('donkey_')) return;
      const world = o.getWorldQuaternion(new Quaternion());
      this.joints.set(o.name.replace(/^donkey_/, ''), { bone: o as Bone, rest: o.quaternion.clone(), world, inverse: world.clone().invert(), matrix: o.matrixWorld.clone() });
    });
    // Where the skin is at rest, model space: straps and the saddle pad are fitted to it.
    let skinned: SkinnedMesh | null = null;
    this.body.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) skinned = o as SkinnedMesh; });
    const mesh = skinned as SkinnedMesh | null;
    if (!mesh) throw new Error('donkey.glb has no skinned mesh');
    mesh.skeleton.update();
    const count = mesh.geometry.attributes.position.count;
    this.skin = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) mesh.getVertexPosition(i, this.v).applyMatrix4(mesh.matrixWorld).toArray(this.skin, i * 3);
    const index = mesh.geometry.index;
    this.faces = index ? Uint32Array.from(index.array) : Uint32Array.from({ length: count }, (_, i) => i);
    const root = this.body.getObjectByName('Bip01') as Bone | undefined;
    if (!root) throw new Error('donkey.glb has no Bip01');
    this.root = root;
    this.rootY = root.position.y;
    const make = (leg: Leg): LegRig => {
      const s = leg[0];
      const front = leg[1] === 'F';
      const names = front ? [`${s}_Clavicle`, `${s}_UpperArm`, `${s}_Forearm`, `${s}_Hand`, `${s}_Finger0`, `${s}_Finger01`] : [`${s}_Thigh`, `${s}_Calf`, `${s}_Foot`, `${s}_Toe0`, `${s}_Toe01`];
      const joints = names.map((n) => this.joint(n));
      const at = joints.map((j) => { j.bone.getWorldPosition(this.v); return { y: this.v.y, z: this.v.z }; });
      const x = joints[joints.length - 1].bone.getWorldPosition(this.v).x;
      const dir: number[] = [];
      const len: number[] = [];
      for (let i = 0; i + 1 < at.length; i++) { dir.push(ang(at[i + 1].y - at[i].y, at[i + 1].z - at[i].z)); len.push(Math.hypot(at[i + 1].y - at[i].y, at[i + 1].z - at[i].z)); }
      // The two bones the reach is solved on: upper arm and forearm in front, thigh and shank behind.
      const k = front ? 1 : 0;
      const base = ang(at[k + 2].y - at[k].y, at[k + 2].z - at[k].z);
      const bend = Math.sign(angleTo(base, dir[k])) || 1;
      const hoof = { ...at[at.length - 1] };
      return { leg, front, joints, at, x, dir, len, bend, planted: new Vector3(x, hoof.y, hoof.z), down: true, lift: { ...hoof }, hoof, short: 0, flexLow: 0, flexPastern: 0 };
    };
    this.legs = LEGS.map(make);
  }

  get position(): Vector3 { return this.object.position; }

  /**
   * The outline of the skin where a plane cuts it, at rest, model space, `lift` metres outside
   * it, counting only skin `within` metres of `at`: a strap laid round the body there. `n` points evenly round the centre of the cut, from
   * the plane's `u` axis (model X projected onto it) toward `v = normal x u`, between the angles
   * `from` and `to` (a whole ring by default). `keep` leaves out skin that is not to be wrapped (ears).
   */
  contour(at: Vector3, normal: Vector3, o: { n?: number; lift?: number; within?: number; from?: number; to?: number; keep?: (p: Vector3) => boolean } = {}): Vector3[] {
    const n = o.n ?? 32;
    const nn = normal.clone().normalize();
    const u = X.clone().addScaledVector(nn, -nn.dot(X));
    if (u.lengthSq() < 1e-4) u.copy(Y).addScaledVector(nn, -nn.dot(Y));
    u.normalize();
    const w = new Vector3().crossVectors(nn, u);
    const pts: [number, number][] = [];
    // The low-poly skin has few vertices on any one cut: cut its triangles' edges instead.
    const a = new Vector3();
    const b = new Vector3();
    const p = new Vector3();
    const within = o.within ?? 0.45;
    for (let f = 0; f < this.faces.length; f += 3) {
      for (let e = 0; e < 3; e++) {
        a.fromArray(this.skin, this.faces[f + e] * 3);
        b.fromArray(this.skin, this.faces[f + ((e + 1) % 3)] * 3);
        const da = a.clone().sub(at).dot(nn);
        const db = b.clone().sub(at).dot(nn);
        if ((da > 0) === (db > 0) || da === db) continue;
        p.copy(a).lerp(b, da / (da - db));
        if (p.distanceTo(at) > within || (o.keep && !o.keep(p))) continue;
        const d = p.sub(at);
        pts.push([d.dot(u), d.dot(w)]);
      }
    }
    if (pts.length < 3) return [];
    let cu = 0;
    let cw = 0;
    for (const [a, b] of pts) { cu += a; cw += b; }
    cu /= pts.length; cw /= pts.length;
    // Farthest skin in each direction round the centre; gaps filled from both sides.
    const bins = 48;
    const far = new Float64Array(bins).fill(-1);
    for (const [a, b] of pts) {
      const k = Math.floor(((Math.atan2(b - cw, a - cu) + Math.PI) / (Math.PI * 2)) * bins) % bins;
      far[k] = Math.max(far[k], Math.hypot(a - cu, b - cw));
    }
    for (let k = 0; k < bins; k++) {
      if (far[k] >= 0) continue;
      let l = k; let r = k;
      while (far[(l + bins) % bins] < 0) l--;
      while (far[r % bins] < 0) r++;
      const t = (k - l) / (r - l);
      far[k] = far[(l + bins) % bins] * (1 - t) + far[r % bins] * t;
    }
    const radius = (angle: number): number => {
      const x = ((angle + Math.PI) / (Math.PI * 2)) * bins - 0.5;
      const k = Math.floor(x);
      const t = x - k;
      // Smoothed over neighbours: a strap lies over hollows, it does not follow every one.
      const at = (j: number): number => { const i = ((j % bins) + bins) % bins; return (far[(i + bins - 1) % bins] + 2 * far[i] + far[(i + 1) % bins]) / 4; };
      return at(k) * (1 - t) + at(k + 1) * t;
    };
    const from = o.from ?? -Math.PI;
    const to = o.to ?? Math.PI;
    const whole = o.from === undefined && o.to === undefined;
    const out: Vector3[] = [];
    for (let i = 0; i < n; i++) {
      const a = from + ((to - from) * i) / (whole ? n : n - 1);
      const r = radius(a) + (o.lift ?? 0.012);
      out.push(at.clone().addScaledVector(u, cu + Math.cos(a) * r).addScaledVector(w, cw + Math.sin(a) * r));
    }
    return out;
  }
  /** Forward speed, m/s, smoothed. */
  get speed(): number { return this.pace; }
  get gait(): Gait { return gaitFor(this.pace); }
  /**
   * Hangs `o` on one of the donkey's bones, given where it should be on the donkey standing at
   * rest (model space), so it moves with that part of the body from then on.
   */
  attach(boneName: string, o: Object3D, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    const j = this.joint(boneName);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.updateMatrix();
    o.matrix.premultiply(new Matrix4().copy(j.matrix).invert());
    o.matrix.decompose(o.position, o.quaternion, o.scale);
    j.bone.add(o);
  }

  place(x: number, z: number, yaw: number): void {
    this.object.position.set(x, this.ground(x, z), z);
    this.yaw = yaw;
    this.object.rotation.y = yaw;
    this.object.updateMatrixWorld(true);
    this.last.copy(this.object.position);
    this.lastYaw = yaw;
    this.pace = this.turn = this.trot = this.bob = 0;
    this.moved = true;
    for (const l of this.legs) {
      const hoof = l.at[l.at.length - 1];
      l.down = true;
      l.hoof = { ...hoof };
      this.toWorld(l.x, hoof.y, hoof.z, l.planted);
      l.planted.y = this.ground(l.planted.x, l.planted.z) + hoof.y;
    }
  }

  /** Turn the ears toward a sound for a moment. */
  hear(x: number, z: number): void {
    const p = this.object.position;
    const side = angleTo(this.yaw, Math.atan2(x - p.x, z - p.z));
    for (const [k, e] of Object.entries(this.ears)) {
      const mine = k === 'L' ? 1 : -1;
      // An ear turns toward its own side readily, across the head hardly at all.
      e.want = clamp(side * mine, -0.3, 1.2);
      e.next = 1.5 + this.rand() * 1.5;
    }
  }

  /**
   * Where the shafts of a cart rest on the saddle, world space: the middle point between the
   * two tugs. The cart pivots on its axle so its shafts pass through it.
   */
  hitch(out: Vector3): Vector3 { return this.toWorld(0, HITCH.y + this.bob, HITCH.z, out); }

  update(dt: number): void {
    if (!this.moved) this.place(this.object.position.x, this.object.position.z, this.yaw);
    const p = this.object.position;
    p.y = this.ground(p.x, p.z);
    this.object.rotation.y = this.yaw;
    this.time += dt;
    if (dt > 0) {
      const fx = Math.sin(this.yaw);
      const fz = Math.cos(this.yaw);
      const v = ((p.x - this.last.x) * fx + (p.z - this.last.z) * fz) / dt;
      // A jump (placed somewhere else) is not walking.
      this.pace = Math.abs(v) > 12 ? 0 : damp(this.pace, v, 9, dt);
      this.turn = damp(this.turn, angleTo(this.lastYaw, this.yaw) / dt, 9, dt);
    }
    this.last.copy(p);
    this.lastYaw = this.yaw;
    this.object.updateMatrixWorld(true);

    const speed = Math.abs(this.pace);
    this.trot = damp(this.trot, trotness(speed), 4, dt);
    const duty = dutyOf(this.trot);
    const rate = cadence(speed, this.trot);
    // Turning on the spot needs steps too: the hooves would be left twisted under the body.
    const strain = Math.max(...this.legs.map((l) => (l.down ? this.drift(l) : 1)));
    const stepping = speed > 0.04 || Math.abs(this.turn) > 0.15 || strain > 0.14 || this.legs.some((l) => !l.down);
    if (stepping) this.cycle += rate * dt;
    const stride = speed / rate;
    const lift = (0.09 + 0.06 * this.trot) * clamp(speed / 0.6, 0.35, 1);

    // Standing about: now and then a hind leg is rested on the toe of its hoof, and the head goes down.
    this.idle(dt, speed);
    let low = 0;
    for (const l of this.legs) {
      const local = frac(this.cycle - phaseOf(l.leg, this.trot));
      const stance = !stepping ? l.down : local < duty;
      const hoofRest = l.at[l.at.length - 1];
      // Middle of the stance. A fore leg swings from the top of its shoulder blade, which lies
      // behind the hoof at rest: centring the stride under it keeps the reach even fore and aft.
      const reachZ = hoofRest.z + (l.front ? -0.075 : 0.01) * clamp(speed / 0.6, 0, 1);
      const land = reachZ + (stride * duty) / 2;
      if (stance && !l.down) {
        // Touch-down: the hoof is held where it lands until it lifts again.
        l.down = true;
        this.toWorld(l.x, hoofRest.y, land, l.planted);
        l.planted.y = this.ground(l.planted.x, l.planted.z) + hoofRest.y;
        this.steps[l.leg]++;
        this.onStep?.(l.leg, l.planted, clamp(0.4 + speed * 0.25, 0, 1));
      } else if (!stance && l.down) {
        l.down = false;
        l.lift = { ...l.hoof };
      }
      l.flexLow = 0;
      l.flexPastern = 0;
      if (l.down) {
        this.toModel(l.planted, this.v);
        l.hoof = { y: this.v.y, z: this.v.z };
        // Pulled too far from under the body (pushed, turned hard): pick it up next stride.
        if (this.drift(l) > 0.5) { l.down = false; l.lift = { ...l.hoof }; }
        if (this.rest.leg === l.leg) {
          // Resting a hind leg: the hoof tips onto its toe, the hock drops.
          const r = this.rest.amount;
          l.hoof = { y: l.hoof.y + 0.05 * r, z: l.hoof.z + 0.06 * r };
          l.flexLow = 0.32 * r;
          l.flexPastern = 1.0 * r;
        }
      } else {
        const s = clamp((local - duty) / (1 - duty), 0, 1);
        const e = s * s * s * (s * (6 * s - 15) + 10);
        const up = Math.sin(Math.PI * s);
        const gx = this.toWorld(l.x, 0, land, this.v);
        const groundY = this.ground(gx.x, gx.z) - p.y + hoofRest.y;
        l.hoof = { y: l.lift.y + (groundY - l.lift.y) * e + lift * up, z: l.lift.z + (land - l.lift.z) * e };
        // Knee and fetlock fold through the swing; more at a trot.
        const fold = Math.sin(Math.PI * Math.min(1, s * 1.15)) * clamp(speed / 0.5, 0.3, 1);
        l.flexLow = (l.front ? 0.85 + 0.45 * this.trot : 0.35 + 0.2 * this.trot) * fold;
        l.flexPastern = (l.front ? 0.55 : 0.6) * fold;
      }
      // A hoof about to land counts too, so the body starts to settle before it is needed.
      if (l.down) low = Math.max(low, this.solve(l, true));
      else if (stepping) low = Math.max(low, this.solve(l, true) * smooth(0.55, 1, (local - duty) / (1 - duty)));
    }
    // Body height: a little rise and fall twice a stride, and lower wherever a hoof on the
    // ground would otherwise be out of reach, so a planted hoof is never pulled off its spot.
    const rhythm = Math.cos(this.cycle * Math.PI * 4) * (0.008 + 0.012 * this.trot) * clamp(speed / 0.8, 0, 1);
    const want = low > 0 ? Math.min(rhythm, this.bob - low * 1.05) : rhythm;
    this.bob = want < this.bob ? want : damp(this.bob, want, 4, dt);
    this.root.position.y = this.rootY + this.bob;
    for (const l of this.legs) l.short = this.solve(l, false);
    this.head(dt, speed);
    this.earsAndTail(dt, speed);
  }

  /** How far a planted hoof is from where it would stand under the body now, metres. */
  private drift(l: LegRig): number {
    this.toModel(l.planted, this.v);
    const rest = l.at[l.at.length - 1];
    return Math.hypot(this.v.x - l.x, this.v.z - rest.z);
  }

  /**
   * Works out one leg for its hoof target and, unless `dry`, poses the bones. Returns how far
   * the hoof was out of reach. Front: the shoulder blade swings toward the hoof and the upper
   * arm and forearm reach the knee. Hind: thigh and shank reach the hock. Below that the
   * cannon and pastern follow the fold of the swing.
   */
  private solve(l: LegRig, dry: boolean): number {
    const n = l.at.length;
    const bob = this.bob;
    const k = l.front ? 1 : 0;
    // Cannon and pastern directions: rest, plus the fold.
    const aLow = l.dir[k + 2] + l.flexLow;
    const aPas = l.dir[k + 3] + l.flexPastern;
    const knee = {
      y: l.hoof.y - Math.cos(aPas) * l.len[k + 3] - Math.cos(aLow) * l.len[k + 2],
      z: l.hoof.z - Math.sin(aPas) * l.len[k + 3] - Math.sin(aLow) * l.len[k + 2],
    };
    const top = { y: l.at[0].y + bob, z: l.at[0].z };
    let root = top;
    let scap = 0;
    if (l.front) {
      // The shoulder blade swings about its top so the leg points at the knee: most of a fore
      // leg's stride is this swing, the rest is the elbow.
      const restKnee = l.at[3];
      scap = 0.9 * angleTo(ang(restKnee.y - l.at[0].y, restKnee.z - l.at[0].z), ang(knee.y - top.y, knee.z - top.z));
      scap = clamp(scap, -0.45, 0.45);
      const a = l.dir[0] + scap;
      root = { y: top.y + Math.cos(a) * l.len[0], z: top.z + Math.sin(a) * l.len[0] };
    }
    const r = reach2(root, l.len[k], l.len[k + 1], knee, l.bend);
    if (dry) return r.short;
    // World directions of every segment, then each bone's turn relative to its parent's.
    const world = l.front ? [l.dir[0] + scap, r.a0, r.a1, aLow, aPas] : [r.a0, r.a1, aLow, aPas];
    let parent = 0;
    for (let i = 0; i < n - 1; i++) {
      const delta = angleTo(l.dir[i], world[i]);
      this.turnX(l.joints[i], delta - parent);
      parent = delta;
    }
    return r.short;
  }

  private idle(dt: number, speed: number): void {
    const still = speed < 0.05 && Math.abs(this.turn) < 0.1;
    const r = this.rest;
    if (still) {
      r.next -= dt;
      if (r.next <= 0) {
        r.leg = r.leg ? null : this.rand() < 0.5 ? 'LH' : 'RH';
        r.next = r.leg ? 9 + this.rand() * 12 : 5 + this.rand() * 8;
      }
    } else { r.leg = null; r.next = 4 + this.rand() * 6; }
    r.amount = damp(r.amount, r.leg && still ? 1 : 0, 2.5, dt);
    if (r.amount < 0.02 && !r.leg) r.amount = 0;
    const g = this.graze;
    if (still) {
      g.next -= dt;
      if (g.next <= 0) { g.next = g.amount > 0.5 ? 10 + this.rand() * 14 : 5 + this.rand() * 6; g.amount = g.amount > 0.5 ? 0 : 1; }
    } else { g.amount = 0; g.next = 8 + this.rand() * 8; }
  }

  private head(dt: number, speed: number): void {
    // At a walk the head nods down as each forefoot lands (twice a stride); at a trot it is held still.
    const walking = clamp(speed / 0.5, 0, 1) * (1 - this.trot);
    const nod = Math.cos((this.cycle - PHASE.walk.LF) * Math.PI * 4) * 0.07 * walking;
    this.headDown = damp(this.headDown, this.graze.amount * 0.55 + (speed < 0.05 ? 0.12 : 0) - this.trot * 0.08, 1.6, dt);
    let wantYaw = 0;
    let wantPitch = 0;
    if (this.lookTarget) {
      this.joint('Head').bone.getWorldPosition(this.v);
      const p = this.object.position;
      wantYaw = clamp(angleTo(this.yaw, Math.atan2(this.lookTarget.x - p.x, this.lookTarget.z - p.z)), -0.9, 0.9);
      wantPitch = clamp(-Math.atan2(this.lookTarget.y - this.v.y, Math.hypot(this.lookTarget.x - this.v.x, this.lookTarget.z - this.v.z)), -0.4, 0.5);
    }
    // Into a turn the head leads.
    wantYaw += clamp(this.turn * 0.25, -0.4, 0.4);
    this.lookYaw = damp(this.lookYaw, wantYaw, 3, dt);
    this.lookPitch = damp(this.lookPitch, wantPitch, 3, dt);
    this.chew += dt * (this.graze.amount > 0.5 ? 9 : speed < 0.05 ? 4 : 0);
    const down = this.headDown + this.lookPitch * 0.6;
    this.turnXY(this.joint('Neck1'), down * 0.55 + nod * 0.6, this.lookYaw * 0.35);
    this.turnXY(this.joint('Neck2'), down * 0.35 + nod * 0.5, this.lookYaw * 0.35);
    // The head keeps nearly level against the neck's nod, as a walking animal's does.
    this.turnXY(this.joint('Head'), down * 0.25 - nod * 0.7 + this.lookPitch * 0.4, this.lookYaw * 0.3);
    this.turnX(this.joint('Xtra_mouth'), Math.max(0, Math.sin(this.chew)) * 0.045);
  }

  private earsAndTail(dt: number, speed: number): void {
    for (const [side, e] of Object.entries(this.ears) as ['L' | 'R', typeof this.ears.L][]) {
      e.next -= dt;
      if (e.next <= 0) {
        // Ears listen round: forward, out to the side, back, and a quick flick now and then.
        const roll = this.rand();
        e.want = roll < 0.45 ? 0 : roll < 0.75 ? 0.6 + this.rand() * 0.5 : roll < 0.9 ? -0.25 : e.want;
        if (roll >= 0.9) e.flick = 1;
        e.next = 1.2 + this.rand() * 4;
      }
      e.turn = damp(e.turn, e.want + (speed > 0.05 ? -0.1 : 0.15), 5, dt);
      e.flick = Math.max(0, e.flick - dt * 5);
      const flick = Math.sin(e.flick * Math.PI * 2) * 0.35;
      const mine = side === 'L' ? 1 : -1;
      // Turn about the up axis (opening the ear to the side and back) and droop a little out.
      this.q.setFromAxisAngle(Y, e.turn * mine * 0.9 + flick * mine);
      this.q2.setFromAxisAngle(Z, -mine * (0.12 + Math.max(0, e.turn) * 0.25));
      this.set(this.joint(`Ear_${side}`), this.q.multiply(this.q2));
    }
    // Tail: it hangs, sways with the stride, and swishes at flies now and then.
    this.swishIn -= dt;
    if (this.swishIn <= 0) { this.swish = 1; this.swishIn = 3 + this.rand() * 7; }
    this.swish = Math.max(0, this.swish - dt * 0.8);
    const sway = Math.sin(this.cycle * Math.PI * 2) * 0.06 * clamp(speed, 0, 1);
    const names = ['Tail', 'Tail1', 'Tail2', 'Tail3'];
    const hang = [-0.45, -0.65, -0.3, -0.12];
    names.forEach((n, i) => {
      const fly = Math.sin(this.time * 7 - i * 0.9) * 0.32 * this.swish * (0.5 + i * 0.25);
      this.turnXY(this.joint(n), hang[i] + (i === 0 ? 0.25 * this.trot : 0), sway * (i + 1) * 0.5 + fly);
    });
  }

  private joint(name: string): Joint {
    const j = this.joints.get(name);
    if (!j) throw new Error(`donkey has no bone ${name}`);
    return j;
  }

  /** Turns a bone by `Q`, a rotation in model space, relative to where its parent has gone. */
  private set(j: Joint, Q: Quaternion): void {
    j.bone.quaternion.copy(j.rest).multiply(this.q2.copy(j.inverse).multiply(Q).multiply(j.world));
  }

  private turnX(j: Joint, a: number): void { this.set(j, this.q.setFromAxisAngle(X, a)); }

  private turnXY(j: Joint, ax: number, ay: number): void {
    this.q.setFromAxisAngle(Y, ay).multiply(this.q2.setFromAxisAngle(X, ax));
    j.bone.quaternion.copy(j.rest).multiply(this.q2.copy(j.inverse).multiply(this.q).multiply(j.world));
  }

  private toWorld(x: number, y: number, z: number, out: Vector3): Vector3 {
    const p = this.object.position;
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    return out.set(p.x + x * c + z * s, p.y + y, p.z - x * s + z * c);
  }

  private toModel(w: Vector3, out: Vector3): Vector3 {
    const p = this.object.position;
    const dx = w.x - p.x;
    const dz = w.z - p.z;
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    return out.set(dx * c - dz * s, w.y - p.y, dx * s + dz * c);
  }

  /** Hoof positions in world space, for tests and tools: where each hoof is drawn right now. */
  hooves(): Record<Leg, Vector3> {
    this.object.updateMatrixWorld(true);
    const out = {} as Record<Leg, Vector3>;
    for (const l of this.legs) out[l.leg] = l.joints[l.joints.length - 1].bone.getWorldPosition(new Vector3());
    return out;
  }

  /** Which hooves carry weight now: on the ground, and not a hind hoof rested on its toe. */
  planted(): Record<Leg, boolean> {
    const out = {} as Record<Leg, boolean>;
    for (const l of this.legs) out[l.leg] = l.down && !(this.rest.leg === l.leg || (l.leg[1] === 'H' && this.rest.amount > 0.01 && !this.rest.leg));
    return out;
  }

  /** How far each hoof was short of its target in the last update, metres. */
  shortfall(): number { return Math.max(...this.legs.map((l) => l.short)); }

  /** Takes the donkey out of the scene and frees its own skeleton; the shared body stays with its model. */
  dispose(): void {
    this.body.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) (o as SkinnedMesh).skeleton.dispose(); });
    this.object.removeFromParent();
    this.onStep = null;
  }
}

/** Where the cart's shafts rest on the saddle, model space of the donkey (at rest). */
const HITCH = { y: 0.84, z: -0.2 };

/**
 * The harness: a saddle pad with the tugs the shafts lie in, a girth, a breast strap, a bridle
 * with the red wool pompoms and a string of blue beads of the Egyptian working donkey. Each
 * piece rides on the bone it lies on.
 */
export function harness(d: Donkey, mats: HarnessMaterials, owned: { dispose(): void }[]): Mesh[] {
  /** Geometry already in the donkey's model space, to hang on a bone; one draw per bone and material. */
  const parts = new Map<string, { bone: string; material: MeshStandardMaterial; list: BufferGeometry[] }>();
  const put = (boneName: string, geometry: BufferGeometry, material: MeshStandardMaterial): void => {
    const key = `${boneName}|${material.uuid}`;
    const p = parts.get(key) ?? { bone: boneName, material, list: [] };
    p.list.push(geometry.index ? geometry.toNonIndexed() : geometry);
    if (geometry.index) geometry.dispose();
    parts.set(key, p);
  };
  const strap = (points: Vector3[], closed: boolean, r: number): BufferGeometry =>
    new TubeGeometry(new CatmullRomCurve3(points, closed, 'centripetal'), points.length * 2, r, 5, closed);
  const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

  // Saddle pad: a blanket over the back, lofted through cuts of the barrel.
  const rows = [-0.4, -0.31, -0.22, -0.13, -0.04].map((z) => d.contour(v(0, 0.84, z), Z, { n: 13, from: Math.PI * 0.12, to: Math.PI * 0.88, lift: 0.014 }));
  if (rows.every((r) => r.length)) put('Spine1', loft(rows), mats.blanket);
  // Girth right round the barrel behind the elbows, and a strap from the pad's front to the breast band.
  const girth = d.contour(v(0, 0.84, -0.14), Z, { n: 28, lift: 0.017 });
  if (girth.length) put('Spine1', strap(girth, true, 0.018), mats.leather);
  // Breast band: round the front of the chest at the point of the shoulder, back along both sides.
  const breast = d.contour(v(0, 0.8, -0.1), Y, { n: 30, from: -Math.PI * 0.98, to: -Math.PI * 0.02, lift: 0.016 });
  if (breast.length) put('Spine2', strap(breast, false, 0.02), mats.leather);
  // Tugs: rings each side where the shafts lie.
  for (const s of [1, -1]) {
    const ring = new TorusGeometry(0.05, 0.014, 6, 12).rotateY(Math.PI / 2).translate(s * (Cart.SHAFTS - 0.005), HITCH.y, HITCH.z);
    put('Spine1', ring, mats.leather);
  }
  // Blue beads round the base of the neck, square to it, against the evil eye.
  const neckAxis = v(0, 0.2, 0.2).normalize();
  const beads = d.contour(v(0, 1.02, 0.47), neckAxis, { n: 26, lift: 0.014 });
  if (beads.length) put('Neck1', mergeAll(beads.map((p) => new SphereGeometry(0.017, 6, 5).translate(p.x, p.y, p.z))), mats.beads);
  // Bridle: noseband and the strap over the poll behind the ears, joined by cheek pieces, with red wool pompoms.
  const headAxis = v(0, -0.34, 0.36).normalize();
  const nose = d.contour(v(0, 1.08, 1.06), headAxis, { n: 22, lift: 0.01 });
  const poll = d.contour(v(0, 1.25, 0.85), headAxis, { n: 22, lift: 0.012, keep: (p) => p.y < 1.33 });
  if (nose.length) put('Head', strap(nose, true, 0.011), mats.leather);
  if (poll.length) put('Head', strap(poll, true, 0.012), mats.leather);
  if (nose.length && poll.length) {
    for (const s of [1, -1]) {
      const side = (ring: Vector3[]): Vector3 => ring.reduce((a, b) => (b.x * s > a.x * s ? b : a));
      put('Head', strap([side(poll), side(poll).clone().lerp(side(nose), 0.5).add(v(s * 0.008, 0, 0)), side(nose)], false, 0.01), mats.leather);
    }
    const top = poll.reduce((a, b) => (b.y > a.y ? b : a));
    put('Head', mergeAll([[0, 0.02, 0.02], [0.055, -0.01, 0.0], [-0.055, -0.01, 0.0]].map(([x, y, z]) => new SphereGeometry(0.032, 8, 6).translate(top.x + x, top.y + y, top.z + z))), mats.wool);
  }
  const out: Mesh[] = [];
  for (const p of parts.values()) {
    const mesh = new Mesh(mergeAll(p.list), p.material);
    mesh.castShadow = true;
    d.attach(p.bone, mesh, 0, 0, 0);
    owned.push(mesh.geometry);
    out.push(mesh);
  }
  return out;
}

/** Joins geometries of one material into one draw. */
function mergeAll(list: BufferGeometry[]): BufferGeometry {
  if (list.length === 1) return list[0];
  const flat = list.map((x) => (x.index ? x.toNonIndexed() : x));
  const g = mergeGeometries(flat, false);
  if (!g) throw new Error('harness parts could not be merged');
  for (const x of new Set([...list, ...flat])) x.dispose();
  return g;
}

/** A surface through rows of points (each row one cut, points in order), with texture coordinates in metres. */
function loft(rows: Vector3[][]): BufferGeometry {
  const w = rows[0].length;
  const pos = new Float32Array(rows.length * w * 3);
  const uv = new Float32Array(rows.length * w * 2);
  rows.forEach((row, j) => row.forEach((p, i) => { p.toArray(pos, (j * w + i) * 3); uv[(j * w + i) * 2] = (i / (w - 1)) * 1.6; uv[(j * w + i) * 2 + 1] = j / (rows.length - 1); }));
  const index: number[] = [];
  for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i + 1 < w; i++) {
    const a = j * w + i;
    index.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export interface HarnessMaterials { leather: MeshStandardMaterial; blanket: MeshStandardMaterial; wool: MeshStandardMaterial; beads: MeshStandardMaterial }

/** A woven blanket in red, ochre and indigo stripes, drawn once. */
function blanketTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const x = c.getContext('2d');
  if (!x) return null;
  const bands = ['#8e2a22', '#8e2a22', '#c79a3a', '#2b3260', '#8e2a22', '#e4d6b0', '#8e2a22', '#2b3260'];
  bands.forEach((b, i) => { x.fillStyle = b; x.fillRect(0, i * 8, 64, 8); });
  // Little diamonds on the red, as woven.
  x.fillStyle = '#e4d6b0';
  for (let i = 0; i < 8; i += 2) for (let k = 0; k < 64; k += 8) { x.beginPath(); x.moveTo(k + 4, i * 8 + 1); x.lineTo(k + 7, i * 8 + 4); x.lineTo(k + 4, i * 8 + 7); x.lineTo(k + 1, i * 8 + 4); x.fill(); }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** The cart's colours; a place may paint its own. */
export interface CartLook { paint: number; trim: number; wood: number }
export const KARETTA: CartLook = { paint: 0x2f6f8f, trim: 0xd9b23a, wood: 0x8a6a48 };

/**
 * The karetta: a flat two-wheeled cart on car tyres, a low rail, a driver's board across the
 * front with a blanket on it, and two shafts that lie in the donkey's tugs. It pivots on its
 * axle so the shafts always pass through the saddle, and trails behind as a trailer does.
 *
 * Local space: origin on the ground under the axle, +Z toward the donkey.
 */
export class Cart {
  readonly object = new Group();
  /** Axle to the point on the shafts that lies in the tugs, metres. */
  static readonly LENGTH = 1.62;
  /** Half the gap between the shafts at the tugs. */
  static readonly SHAFTS = 0.33;
  static readonly WHEEL = 0.31;
  private readonly wheels: Object3D[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly frame = new Group();
  private readonly traces: Mesh[] = [];
  private donkey: Donkey | null = null;
  private turned = 0;
  private readonly hitch = new Vector3();
  private readonly axle = new Vector3();
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();
  readonly materials: HarnessMaterials & { paint: MeshStandardMaterial; trim: MeshStandardMaterial; wood: MeshStandardMaterial; tyre: MeshStandardMaterial };
  ground: (x: number, z: number) => number = () => 0;

  constructor(look: CartLook = KARETTA) {
    this.object.name = 'karetta';
    const blanket = blanketTexture();
    const m = {
      paint: new MeshStandardMaterial({ color: look.paint, roughness: 0.72 }),
      trim: new MeshStandardMaterial({ color: look.trim, roughness: 0.6 }),
      wood: new MeshStandardMaterial({ color: look.wood, roughness: 0.88 }),
      // Tyre, rim and hub in one: their colours are on the vertices.
      tyre: new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.15 }),
      leather: new MeshStandardMaterial({ color: 0x3b2618, roughness: 0.7 }),
      blanket: new MeshStandardMaterial({ color: blanket ? 0xffffff : 0x8e2a22, map: blanket, roughness: 0.95, side: DoubleSide }),
      wool: new MeshStandardMaterial({ color: 0xc8241c, roughness: 1 }),
      beads: new MeshStandardMaterial({ color: 0x1f6fd1, roughness: 0.35 }),
    };
    this.materials = m;
    this.owned.push(...Object.values(m));
    if (blanket) this.owned.push(blanket);
    const R = Cart.WHEEL;
    const deck = R + 0.36;
    // Built from many small pieces, then merged into one draw per material below.
    const pieces = new Group();
    const add = (o: Mesh): Mesh => { pieces.add(o); return o; };
    // Deck: boards along the cart, with a gap between each.
    for (let i = 0; i < 7; i++) add(slab(0.15, 0.03, 1.7, m.wood)).position.set(-0.48 + i * 0.16, deck, -0.12);
    // Frame under the deck and the axle beam.
    for (const s of [1, -1]) add(slab(0.07, 0.08, 1.8, m.paint)).position.set(s * 0.52, deck - 0.055, -0.1);
    add(slab(1.18, 0.08, 0.07, m.paint)).position.set(0, deck - 0.055, 0.76);
    add(slab(1.18, 0.08, 0.07, m.paint)).position.set(0, deck - 0.055, -0.96);
    add(slab(1.5, 0.06, 0.06, m.paint)).position.set(0, R, 0);
    // Axle hangers from the frame.
    for (const s of [1, -1]) add(slab(0.05, deck - R, 0.06, m.paint)).position.set(s * 0.52, (deck + R) / 2 - 0.05, 0);
    // A low rail on three sides, with a painted band.
    for (const s of [1, -1]) {
      add(slab(0.04, 0.16, 1.7, m.paint)).position.set(s * 0.56, deck + 0.09, -0.12);
      add(slab(0.045, 0.03, 1.7, m.trim)).position.set(s * 0.565, deck + 0.13, -0.12);
      for (let k = 0; k < 4; k++) add(slab(0.05, 0.22, 0.05, m.paint)).position.set(s * 0.56, deck + 0.1, -0.9 + k * 0.52);
    }
    add(slab(1.16, 0.16, 0.04, m.paint)).position.set(0, deck + 0.09, -0.97);
    // The driver's board across the front, with the blanket over it.
    add(slab(1.1, 0.04, 0.32, m.wood)).position.set(0, deck + 0.2, 0.55);
    for (const s of [1, -1]) add(slab(0.05, 0.2, 0.28, m.paint)).position.set(s * 0.45, deck + 0.1, 0.55);
    const cover = add(slab(0.9, 0.02, 0.36, m.blanket, 0.008));
    cover.position.set(0, deck + 0.23, 0.55);
    // Shafts: from under the deck out past the tugs, rising to the saddle.
    const tip = Cart.LENGTH + 0.35;
    const rise = HITCH.y - (deck - 0.06);
    for (const s of [1, -1]) {
      const from = new Vector3(s * 0.4, deck - 0.06, -0.4);
      const to = new Vector3(s * Cart.SHAFTS, deck - 0.06 + (rise * (tip + 0.4)) / (Cart.LENGTH + 0.4), tip);
      const len = from.distanceTo(to);
      const shaft = add(new Mesh(new CylinderGeometry(0.026, 0.032, len, 8).rotateX(Math.PI / 2), m.wood));
      shaft.position.copy(from).add(to).multiplyScalar(0.5);
      shaft.lookAt(to.clone().add(this.frame.position));
      shaft.castShadow = true;
    }
    pieces.updateMatrixWorld(true);
    const byMaterial = new Map<MeshStandardMaterial, BufferGeometry[]>();
    for (const o of pieces.children as Mesh[]) {
      const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrix);
      o.geometry.dispose();
      byMaterial.set(o.material as MeshStandardMaterial, [...(byMaterial.get(o.material as MeshStandardMaterial) ?? []), g]);
    }
    for (const [material, list] of byMaterial) {
      const merged = new Mesh(mergeAll(list), material);
      this.owned.push(merged.geometry);
      this.frame.add(merged);
    }
    // Wheels: car tyres on steel rims with a painted hub, one draw each (colours per vertex).
    const paint = (g: BufferGeometry, color: number): BufferGeometry => {
      const c = new Color(color).convertSRGBToLinear();
      const n = g.attributes.position.count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(a, i * 3);
      g.setAttribute('color', new BufferAttribute(a, 3));
      return g;
    };
    const wheel = mergeAll([
      paint(new TorusGeometry(R - 0.075, 0.075, 10, 28).rotateY(Math.PI / 2), 0x1c1b1a),
      paint(new CylinderGeometry(R - 0.1, R - 0.1, 0.12, 20).rotateZ(Math.PI / 2), 0x8b8d8f),
      paint(new CylinderGeometry(0.05, 0.05, 0.16, 10).rotateZ(Math.PI / 2), look.trim),
    ]);
    this.owned.push(wheel);
    for (const s of [1, -1]) {
      const w = new Mesh(wheel, m.tyre);
      w.position.set(s * 0.68, R, 0);
      this.wheels.push(w);
      this.frame.add(w);
    }
    // Traces: ropes from the breast strap to the front of the shafts, drawn between two points each frame.
    for (let i = 0; i < 2; i++) {
      const t = new Mesh(new CylinderGeometry(0.009, 0.009, 1, 5).translate(0, 0.5, 0).rotateX(Math.PI / 2), m.leather);
      t.castShadow = true;
      this.traces.push(t);
      this.object.add(t);
      this.owned.push(t.geometry);
    }
    this.frame.traverse((o) => { if ((o as Mesh).isMesh) { (o as Mesh).castShadow = true; (o as Mesh).receiveShadow = true; } });
    this.object.add(this.frame);
  }

  /** Puts the cart behind its donkey, harnessed, shafts in the tugs. */
  hitchTo(d: Donkey): Mesh[] {
    this.donkey = d;
    const h = harness(d, this.materials, this.owned);
    d.hitch(this.hitch);
    const back = d.yaw + Math.PI;
    this.axle.set(this.hitch.x + Math.sin(back) * Cart.LENGTH, 0, this.hitch.z + Math.cos(back) * Cart.LENGTH);
    this.update(0);
    return h;
  }

  /** Direction the cart faces, radians. */
  get yaw(): number { return this.object.rotation.y; }

  update(_dt: number): void {
    const d = this.donkey;
    if (!d) return;
    d.hitch(this.hitch);
    // Trailer: the axle is dragged toward the hitch and keeps its distance.
    let dx = this.hitch.x - this.axle.x;
    let dz = this.hitch.z - this.axle.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    const nx = this.hitch.x - dx * Cart.LENGTH;
    const nz = this.hitch.z - dz * Cart.LENGTH;
    const yaw = Math.atan2(dx, dz);
    // Each wheel turns by the ground it covered.
    const moved = (nx - this.axle.x) * dx + (nz - this.axle.z) * dz;
    const spin = (this.object.rotation.y - yaw) * 0.68;
    this.turned += moved / Cart.WHEEL;
    this.wheels[0].rotation.x = this.turned - spin / Cart.WHEEL;
    this.wheels[1].rotation.x = this.turned + spin / Cart.WHEEL;
    this.axle.set(nx, this.ground(nx, nz), nz);
    this.object.position.copy(this.axle);
    this.object.rotation.y = yaw;
    // Pitch about the axle so the shafts lie in the tugs.
    const deck = Cart.WHEEL + 0.36;
    const rise = this.hitch.y - this.axle.y - (deck - 0.06);
    const want = HITCH.y - (deck - 0.06);
    this.frame.rotation.x = -Math.atan2(rise - want, Cart.LENGTH);
    this.frame.position.set(0, 0, 0);
    // Traces from the ends of the breast band (both sides) to the front cross-bar.
    this.object.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1;
      d.object.localToWorld(this.tmp.set(s * 0.285, 0.8, -0.1));
      this.frame.localToWorld(this.tmp2.set(s * 0.38, deck - 0.05, 0.78));
      const t = this.traces[i];
      this.object.worldToLocal(t.position.copy(this.tmp2));
      t.scale.set(1, 1, this.tmp.distanceTo(this.tmp2));
      t.lookAt(this.tmp);
    }
  }

  /**
   * A seat on the cart, world space, as `Person.seat` takes it. 'driver' sits on the front
   * board on the left with feet on the shaft; 'passenger' on the right.
   */
  seat(which: 'driver' | 'passenger', clip?: string): Seat {
    const x = which === 'driver' ? 0.24 : -0.24;
    const deck = Cart.WHEEL + 0.36;
    this.object.updateMatrixWorld(true);
    const hip = this.frame.localToWorld(new Vector3(x, deck + 0.34, 0.5));
    const foot = (s: number): Vector3 => this.frame.localToWorld(new Vector3(x + s * 0.11, deck + 0.02, 0.86));
    return { hip, yaw: this.yaw, clip, feet: { L: foot(1), R: foot(-1) } };
  }

  dispose(): void {
    for (const x of this.owned) x.dispose();
    this.owned.length = 0;
    this.object.removeFromParent();
  }
}
