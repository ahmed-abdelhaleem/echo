import {
  BufferAttribute, BufferGeometry, DataTexture, DataUtils, HalfFloatType, Matrix3, Matrix4, NearestFilter, Quaternion, RGBAFormat,
  Vector3, type Bone, type Material, type MeshStandardMaterial, type SkinnedMesh, type Texture,
} from 'three';
import type { Person } from '../character/person';
import { GroundSit, type GroundPose } from '../motion/ground-sit';
import { seatPose, type SeatKind as PoseKind } from './seat-pose';

/*
 * Baking for `extras.ts`: a dressed body welded into one geometry (and two simpler ones), and
 * short loops of its motion written into a bone texture.
 *
 * A loop is made by the real `Person`: the body is stood, seated or walked at the origin by
 * the same code that moves the crowd (clips, planted feet, the seat's fitted legs), and after
 * every step each bone's skin matrix is written down as a rotation, a place and a scale. The
 * extras' shader reads two rows of that picture per vertex and never asks the body again.
 *
 * Nothing here is kept between calls: what is baked belongs to the `Extras` that asked.
 */

/** Which picture a vertex is coloured from. */
export const PART = { body: 0, head: 1, hair: 2, cloth: 3 } as const;

/** One body as a rig: its bones in a fixed order, and each bone's inverse bind matrix. */
export interface Rig {
  bones: Bone[];
  inverses: Matrix4[];
  index: Map<Bone, number>;
  /** The head's joint: bone number and its place in bind space, for the turn of the head. */
  head: number;
  headAt: Vector3;
  /** Bones that turn with the head. */
  headed: Uint8Array;
}

const skinned = (person: Person): SkinnedMesh[] => {
  const out: SkinnedMesh[] = [];
  person.object.traverse((o) => { const m = o as SkinnedMesh; if (m.isSkinnedMesh && m.geometry.attributes.skinIndex) out.push(m); });
  return out;
};

/** The bones of a body, the same list whatever it wears: every skeleton of its meshes, the largest first. */
export function rigOf(person: Person): Rig {
  const meshes = skinned(person).sort((a, b) => b.skeleton.bones.length - a.skeleton.bones.length);
  const bones: Bone[] = [];
  const inverses: Matrix4[] = [];
  const index = new Map<Bone, number>();
  for (const m of meshes) m.skeleton.bones.forEach((b, j) => {
    if (index.has(b)) return;
    index.set(b, bones.length);
    bones.push(b);
    inverses.push(m.skeleton.boneInverses[j].clone());
  });
  const head = Math.max(0, bones.findIndex((b) => b.name === 'Bip01_Head'));
  const headed = new Uint8Array(bones.length);
  bones.forEach((b, i) => { for (let o: Bone | null = b; o; o = o.parent as Bone | null) if (o === bones[head]) { headed[i] = 1; break; } });
  // Where the head's joint is in bind space: the inverse of its inverse bind matrix, moved to the origin.
  const headAt = new Vector3().setFromMatrixPosition(inverses[head].clone().invert());
  return { bones, inverses, index, head, headAt, headed };
}

/** The pictures a welded body is coloured from: the cast's own, never copies. */
export interface Maps { body: Texture | null; head: Texture | null; hair: Texture | null }

/** A dressed body as one geometry in bind space, with what the extras' shader needs per vertex. */
export interface Welded {
  geometry: BufferGeometry;
  maps: Maps;
  triangles: number;
  /** Per vertex: how far under the clothes it is, 0..1 (the wardrobe's own measure); 0 for cloth and bare skin. */
  covered: Float32Array;
}

const partOf = (m: Material): number | null => {
  const name = m.name ?? '';
  if (name === 'cloth') return PART.cloth;
  if (/(^|_)opacity$/.test(name)) return PART.hair;
  if (/(^|_)head$/.test(name)) return PART.head;
  if (/(^|_)body$/.test(name)) return PART.body;
  return null;
};

/**
 * Weld everything a person is drawn with now (body, head, hair, clothes; not what is hidden,
 * not a mask's glass) into one geometry. Positions and normals are in bind space; `xIndex`
 * holds bone numbers of `rig`, heaviest first; `aPart` is the part and how much the vertex
 * turns with the head; `color` is the cloth's own colour and white elsewhere.
 */
export function weld(person: Person, rig: Rig, under?: ReadonlyMap<SkinnedMesh, Float32Array>): Welded {
  const covered: number[] = [];
  const maps: Maps = { body: null, head: null, hair: null };
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const ind: number[] = [];
  const wgt: number[] = [];
  const part: number[] = [];
  const index: number[] = [];
  const v = new Vector3();
  const n3 = new Matrix3();
  for (const mesh of skinned(person)) {
    if (!mesh.visible) continue;
    const material = mesh.material as MeshStandardMaterial;
    const p = partOf(material);
    if (p === null) continue;
    if (p === PART.body) maps.body ??= material.map;
    else if (p === PART.head) maps.head ??= material.map;
    else if (p === PART.hair) maps.hair ??= material.map;
    const g = mesh.geometry;
    const a = g.attributes;
    const base = pos.length / 3;
    n3.getNormalMatrix(mesh.bindMatrix);
    const local = mesh.skeleton.bones.map((b) => rig.index.get(b) ?? 0);
    const hid = under?.get(mesh);
    const hides = hid && hid.length === a.position.count ? hid : null;
    // A part bound with other inverse matrices than the rig's would need its vertices moved; these bodies have one bind for all.
    if (import.meta.env?.DEV) mesh.skeleton.bones.forEach((b, j) => {
      const e = rig.inverses[rig.index.get(b) ?? 0].elements;
      const f = mesh.skeleton.boneInverses[j].elements;
      for (let k = 0; k < 16; k++) if (Math.abs(e[k] - f[k]) > 1e-4) { console.warn(`Extras: ${person.model.name} binds ${b.name} two ways`); break; }
    });
    for (let i = 0; i < a.position.count; i++) {
      v.fromBufferAttribute(a.position, i).applyMatrix4(mesh.bindMatrix);
      pos.push(v.x, v.y, v.z);
      if (a.normal) v.fromBufferAttribute(a.normal, i).applyMatrix3(n3).normalize(); else v.set(0, 1, 0);
      nor.push(v.x, v.y, v.z);
      uv.push(a.uv ? a.uv.getX(i) : 0, a.uv ? a.uv.getY(i) : 0);
      if (p === PART.cloth && a.color) col.push(a.color.getX(i), a.color.getY(i), a.color.getZ(i)); else col.push(1, 1, 1);
      // Heaviest first, so a far level can keep the first one or two.
      const four = [0, 1, 2, 3].map((k) => ({ b: local[a.skinIndex.getComponent(i, k)] ?? 0, w: a.skinWeight.getComponent(i, k) })).sort((x, y) => y.w - x.w);
      const sum = four.reduce((s, x) => s + x.w, 0) || 1;
      let turn = 0;
      for (const x of four) { ind.push(x.b); wgt.push(x.w / sum); turn += rig.headed[x.b] * (x.w / sum); }
      part.push(p, turn);
      covered.push(hides ? hides[i] : 0);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index.push(base + g.index.getX(i));
    else for (let i = 0; i < a.position.count; i++) index.push(base + i);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  geometry.setAttribute('xIndex', new BufferAttribute(new Uint8Array(ind), 4));
  geometry.setAttribute('xWeight', new BufferAttribute(new Float32Array(wgt), 4));
  geometry.setAttribute('aPart', new BufferAttribute(new Float32Array(part), 2));
  geometry.setIndex(pos.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(index), 1) : new BufferAttribute(new Uint16Array(index), 1));
  return { geometry, maps, triangles: index.length / 3, covered: new Float32Array(covered) };
}

/**
 * A simpler copy of a welded body: vertices that fall in one cube of `cell` metres become one.
 *
 * Where they go, their normal and their bones are decided by the cube alone, so two sides of a
 * seam in the picture stay on one point and no crack opens when the body moves; only the
 * picture's coordinate, the part and the colour are kept apart (per part, and per patch of the
 * picture `uvCell` wide). Triangles that fall to a line or a point, or twice on the same three
 * points, are dropped. Cloth is welded apart from what is under it, so a coat never lands on the
 * skin it covers; and triangles wholly under the clothes (`covered` at or over `hide`) are left out.
 */
export function simplify(src: BufferGeometry, cell: number, uvCell = 1 / 12, covered?: Float32Array, hide = 0.6): BufferGeometry {
  const a = src.attributes;
  const count = a.position.count;
  const P = a.position.array as Float32Array;
  const PT = a.aPart.array as Float32Array;
  const cubeOf = new Int32Array(count);
  const cubes = new Map<number, number>();
  const sum: number[] = [];
  const members: number[][] = [];
  for (let i = 0; i < count; i++) {
    // The cubes are set a little off the origin: a body's middle plane, where its seams run, must not be a cube's wall.
    const k = (Math.floor(P[i * 3] / cell + 0.37) + 512) + (Math.floor(P[i * 3 + 1] / cell + 0.37) + 512) * 1024 + (Math.floor(P[i * 3 + 2] / cell + 0.37) + 512) * 1048576 + (PT[i * 2] === PART.cloth ? 1073741824 : 0);
    let c = cubes.get(k);
    if (c === undefined) { cubes.set(k, c = members.length); members.push([]); sum.push(0, 0, 0); }
    members[c].push(i);
    sum[c * 3] += P[i * 3]; sum[c * 3 + 1] += P[i * 3 + 1]; sum[c * 3 + 2] += P[i * 3 + 2];
    cubeOf[i] = c;
  }
  // Each cube is stood for by its vertex nearest the middle of those in it: a real point of the body, with real weights.
  const rep = new Int32Array(members.length);
  const N = a.normal.array as Float32Array;
  const cubeNormal = new Float32Array(members.length * 3);
  members.forEach((list, c) => {
    const mx = sum[c * 3] / list.length, my = sum[c * 3 + 1] / list.length, mz = sum[c * 3 + 2] / list.length;
    let best = list[0];
    let near = Infinity;
    for (const i of list) {
      const d = (P[i * 3] - mx) ** 2 + (P[i * 3 + 1] - my) ** 2 + (P[i * 3 + 2] - mz) ** 2;
      if (d < near) { near = d; best = i; }
      cubeNormal[c * 3] += N[i * 3]; cubeNormal[c * 3 + 1] += N[i * 3 + 1]; cubeNormal[c * 3 + 2] += N[i * 3 + 2];
    }
    const l = Math.hypot(cubeNormal[c * 3], cubeNormal[c * 3 + 1], cubeNormal[c * 3 + 2]);
    // Normals that cancel (both sides of a sleeve in one cube): the nearest vertex's own.
    if (l > 0.3 * list.length) { cubeNormal[c * 3] /= l; cubeNormal[c * 3 + 1] /= l; cubeNormal[c * 3 + 2] /= l; }
    else { cubeNormal[c * 3] = N[best * 3]; cubeNormal[c * 3 + 1] = N[best * 3 + 1]; cubeNormal[c * 3 + 2] = N[best * 3 + 2]; }
    rep[c] = best;
  });
  const U = a.uv.array as Float32Array;
  const made = new Map<string, number>();
  const from: number[] = [];
  const cube: number[] = [];
  const mapTo = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    const k = `${cubeOf[i]}|${PT[i * 2]}|${Math.floor(U[i * 2] / uvCell)}|${Math.floor(U[i * 2 + 1] / uvCell)}`;
    let m = made.get(k);
    if (m === undefined) { made.set(k, m = from.length); from.push(i); cube.push(cubeOf[i]); }
    mapTo[i] = m;
  }
  const out = new BufferGeometry();
  const take = (name: string, size: number, by: (m: number) => number, Type: Float32ArrayConstructor | Uint8ArrayConstructor = Float32Array): void => {
    const s = a[name].array as Float32Array;
    const d = new Type(from.length * size);
    for (let m = 0; m < from.length; m++) { const i = by(m); for (let k = 0; k < size; k++) d[m * size + k] = s[i * size + k]; }
    out.setAttribute(name, new BufferAttribute(d, size));
  };
  const own = (m: number): number => from[m];
  const shared = (m: number): number => rep[cube[m]];
  take('position', 3, shared);
  take('uv', 2, own);
  take('color', 3, own);
  take('xIndex', 4, shared, Uint8Array);
  take('xWeight', 4, shared);
  const normal = new Float32Array(from.length * 3);
  const part = new Float32Array(from.length * 2);
  for (let m = 0; m < from.length; m++) {
    normal.set(cubeNormal.subarray(cube[m] * 3, cube[m] * 3 + 3), m * 3);
    part[m * 2] = PT[from[m] * 2];
    part[m * 2 + 1] = PT[rep[cube[m]] * 2 + 1];
  }
  out.setAttribute('normal', new BufferAttribute(normal, 3));
  out.setAttribute('aPart', new BufferAttribute(part, 2));
  const I = src.index!.array;
  const index: number[] = [];
  const seen = new Set<string>();
  for (let t = 0; t < I.length; t += 3) {
    if (covered && covered[I[t]] >= hide && covered[I[t + 1]] >= hide && covered[I[t + 2]] >= hide) continue;
    const x = mapTo[I[t]], y = mapTo[I[t + 1]], z = mapTo[I[t + 2]];
    const cx = cube[x], cy = cube[y], cz = cube[z];
    if (cx === cy || cy === cz || cx === cz) continue;
    const key = [cx, cy, cz].sort((p, q) => p - q).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    index.push(x, y, z);
  }
  out.setIndex(from.length > 65535 ? new BufferAttribute(new Uint32Array(index), 1) : new BufferAttribute(new Uint16Array(index), 1));
  return out;
}

// ---------------------------------------------------------------- loops

/** A loop in a bank: its first row, its length in rows, and how fast it runs. */
export interface Loop { key: string; row: number; frames: number; fps: number; /** Metres a second the body covers while it plays; 0 standing. */ speed: number }

/** Every loop baked for one body, in one picture: a row per frame, two texels per bone (a rotation; where its joint is, and its scale). Row 0 holds the joints at rest. */
export interface Bank { texture: DataTexture; loops: Map<string, Loop>; bones: number; rows: number }

type Style = 'f' | 'm';
/** Standing loops by name: the clip for each style (null: the body's own idle), and what else the body does. */
const STAND: Readonly<Record<string, { f: string | null; m: string | null; lean?: number; down?: boolean; bounce?: number }>> = {
  idle: { f: null, m: null },
  look: { f: 'f_idle_look_around_01', m: 'm_idle_look_around_01' },
  look2: { f: 'f_idle_look_around_02', m: 'm_idle_neutral_02' },
  wait: { f: 'f_idle_waiting_01', m: 'm_idle_waiting_01' },
  talk: { f: 'f_gestic_talk_neutral_01', m: 'm_gestic_talk_neutral_01' },
  talk2: { f: 'f_gestic_talk_relaxed_01', m: 'm_gestic_talk_relaxed_01' },
  listen: { f: 'f_gestic_listen_neutral_01', m: 'm_gestic_listen_neutral_01' },
  nod: { f: 'f_gestic_listen_accept_01', m: 'm_gestic_listen_accept_01' },
  laugh: { f: 'f_gestic_laugh_low', m: 'm_gestic_laugh_low' },
  bag: { f: 'f_hold_bag_idle_01', m: 'm_hold_bag_idle' },
  // Bent a little over the stall, eyes on what lies there.
  peer: { f: 'f_idle_look_around_02', m: 'm_idle_look_around_01', lean: 0.2, down: true },
  shake: { f: 'f_idle_shake_arms_01', m: 'm_idle_shake_arms_01' },
  // Keeping warm: up and down on the knees, feet where they are, a little hunched; and the same shaking the arms out.
  stamp: { f: 'f_idle_waiting_01', m: 'm_idle_waiting_01', bounce: 0.034, lean: 0.06 },
  stamp2: { f: 'f_idle_shake_arms_01', m: 'm_idle_shake_arms_01', bounce: 0.026 },
  clap: { f: 'f_claphands_01', m: 'm_claphands_01' },
  wave: { f: 'f_wave_01', m: 'm_wave_01' },
  crouch: { f: 'f_crouch_idle', m: 'm_crouch_idle' },
};
/** Seated loops by name: the seated clip, and a clip for the arms and head over it. */
const SIT: Readonly<Record<string, { clip: string; over?: { f: string; m: string } }>> = {
  idle: { clip: 'sit_chair_idle_neutral_01' },
  relaxed: { clip: 'sit_chair_idle_relaxed_01' },
  look: { clip: 'sit_chair_idle_look_around' },
  sip: { clip: 'sit_chair_idle_neutral_01', over: { f: 'f_drink_drinking', m: 'f_drink_drinking' } },
  talk: { clip: 'sit_chair_idle_relaxed_01', over: { f: 'f_gestic_talk_relaxed_01', m: 'm_gestic_talk_relaxed_01' } },
  listen: { clip: 'sit_chair_idle_neutral_01', over: { f: 'f_gestic_listen_neutral_01', m: 'm_gestic_listen_neutral_01' } },
};
export const STAND_LOOPS: readonly string[] = Object.keys(STAND);
export const SIT_LOOPS: readonly string[] = Object.keys(SIT);
/** Every clip a loop may play, so a test can check they were all converted. */
export const EXTRA_CLIPS: readonly string[] = [...new Set([
  ...Object.values(STAND).flatMap((s) => [s.f, s.m]).filter((x): x is string => !!x),
  ...Object.values(SIT).flatMap((s) => [`f_${s.clip}`, `m_${s.clip}`, ...(s.over ? [s.over.f, s.over.m] : [])]),
])];

/** Seat heights are baked in steps of this, metres: the hips sit on the real seat, the feet are at most half a step off the ground. */
export const SEAT_STEP = 0.03;
export const seatKey = (kind: PoseKind, height: number, loop: string): string => `sit.${kind}.${Math.round(height / SEAT_STEP)}.${loop}`;
/** The height a seated loop was baked for. */
export const seatBaked = (height: number): number => Math.round(height / SEAT_STEP) * SEAT_STEP;

const WINDOW = 5;
const FPS = 8;
const SEAM = 5;
const WALK_FRAMES = 16;
const BOUNCE_HZ = 1.7;

/** Walking speed baked for a body, metres a second. */
export const walkSpeed = (old: boolean, child: boolean): number => (old ? 0.85 : child ? 1.05 : 1.2);

/**
 * Bake loops for one body. Keys: `stand.<name>` (`STAND_LOOPS`), `sit.<kind>.<n>.<name>`
 * (`seatKey`), `ground.cross|legs-out|lie-back`, `walk.<centimetres a second>`.
 * The person is left standing at the origin.
 */
export function bake(person: Person, rig: Rig, keys: readonly string[]): Bank {
  const style: Style = person.style;
  const bones = rig.bones.length;
  const rows: Float32Array[] = [];
  const loops = new Map<string, Loop>();
  const m = new Matrix4();
  const q = new Quaternion();
  const t = new Vector3();
  const s = new Vector3();
  const priv = person as unknown as { phase: number };
  // Row 0: each bone's joint in bind space.
  const joints = rig.inverses.map((inverse) => new Vector3().setFromMatrixPosition(m.copy(inverse).invert()));
  const first = new Float32Array(bones * 8);
  joints.forEach((j, b) => first.set([j.x, j.y, j.z, 0], b * 8));
  rows.push(first);
  const held = person.ground;
  person.ground = () => 0;

  /** The pose now, as one row; `dz` is how far the body has walked. */
  const row = (dz: number): Float32Array => {
    const r = new Float32Array(bones * 8);
    for (let b = 0; b < bones; b++) {
      // The rotation of the bone's skin matrix, and where it carries the bone's own joint: the shader turns each vertex
      // about that joint. (Rotation and offset blended apart would stretch an arm that swings fast between two frames.)
      m.multiplyMatrices(rig.bones[b].matrixWorld, rig.inverses[b]).decompose(t, q, s);
      t.copy(joints[b]).applyMatrix4(m);
      r.set([q.x, q.y, q.z, q.w, t.x, t.y, t.z - dz, (s.x + s.y + s.z) / 3], b * 8);
    }
    return r;
  };
  const clear = (): void => {
    person.seat = null;
    person.lean = 0;
    person.lookTarget = null;
    person.stopActs(1e-4);
    // Far, then home: a body moved further than it can rise is stood up at once.
    person.place(40, 40, 0);
    person.place(0, 0, 0);
    for (let i = 0; i < 3; i++) person.update(1 / 30);
  };
  const run = (seconds: number, dz = 0): void => { for (let i = Math.round(seconds * 30); i > 0; i--) { person.position.z += dz / 30; person.update(1 / 30); } };
  /** Record `frames` rows at `fps`, with the loop closed by fading its beginning in from what follows its end. */
  const record = (key: string, frames: number, fps: number, seam: number, steps = 1, also?: (dt: number) => void): void => {
    const got: Float32Array[] = [];
    for (let f = 0; f < frames + seam; f++) {
      got.push(row(0));
      // One step a frame is enough for a body that stands or sits: its springs are exponentials of the step.
      for (let k = 0; k < steps; k++) { also?.(1 / (fps * steps)); person.update(1 / (fps * steps)); }
    }
    for (let i = 0; i < seam; i++) mixRow(got[frames + i], got[i], (i + 0.5) / seam, got[i]);
    loops.set(key, { key, row: rows.length, frames, fps, speed: 0 });
    for (let f = 0; f < frames; f++) rows.push(got[f]);
  };

  for (const key of keys) {
    if (loops.has(key)) continue;
    const [kind, ...rest] = key.split('.');
    clear();
    if (kind === 'stand') {
      const spec = STAND[rest[0]];
      if (!spec) throw new Error(`Extras: no standing loop "${rest[0]}". There are: ${STAND_LOOPS.join(', ')}`);
      const clip = spec[style] && person.clips.has(spec[style]!) ? spec[style] : null;
      let seconds = WINDOW;
      if (clip) {
        const d = person.clips.get(clip).duration;
        // A long performance gives a window from a second in; a short one is played whole.
        seconds = Math.min(d - 0.35, WINDOW);
        person.play(clip, { loop: true, fade: 0.1, from: d > WINDOW + 2 ? 1 : 0 });
      }
      if (spec.lean) person.lean = spec.lean;
      if (spec.down) person.lookTarget = new Vector3(0.1, 0.85, 0.75);
      run(0.4);
      if (spec.bounce) {
        // Whole bounces in the loop, so it closes on itself.
        const beats = Math.max(1, Math.round(seconds * BOUNCE_HZ));
        const frames = Math.round((beats / BOUNCE_HZ) * 12);
        let at = 0;
        record(key, frames, 12, SEAM, 2, (dt) => { at += dt; person.drop = spec.bounce! * (0.5 - 0.5 * Math.cos(at * BOUNCE_HZ * Math.PI * 2)); });
        person.drop = 0;
      } else record(key, Math.max(8, Math.round(seconds * FPS)), FPS, SEAM);
    } else if (kind === 'sit') {
      const spec = SIT[rest[2]];
      if (!spec) throw new Error(`Extras: no seated loop "${rest[2]}". There are: ${SIT_LOOPS.join(', ')}`);
      const height = Number(rest[1]) * SEAT_STEP;
      person.seat = seatPose({ x: 0, y: height, z: 0, yaw: 0, kind: rest[0] as PoseKind }, `${style}_${spec.clip}`, 0.25, () => 0);
      run(1.2);
      if (spec.over) person.play(spec.over[style], { loop: true, fade: 0.2, upperBody: true, from: 0.5 });
      run(0.5);
      record(key, Math.round(WINDOW * FPS), FPS, SEAM);
    } else if (kind === 'ground') {
      const sit = new GroundSit(person, () => 0);
      sit.sit(rest[0] as GroundPose, 0);
      for (let i = 0; i < 240 && sit.state !== 'sat'; i++) { sit.update(1 / 30); person.update(1 / 30); }
      for (let i = 0; i < 30; i++) { sit.update(1 / 30); person.update(1 / 30); }
      record(key, Math.round(4 * FPS), FPS, SEAM, 1, (dt) => sit.update(dt));
      sit.release();
    } else if (kind === 'walk') {
      const speed = Number(rest[0]) / 100;
      person.speed = speed;
      run(2, speed);
      // One whole stride, from one landing of the left foot to the next: timed, then walked again in even frames.
      const dt = 1 / 120;
      const wrap = (): number => { let n = 0; for (let last = priv.phase; n < 1200; n++) { person.position.z += speed * dt; person.update(dt); const p = priv.phase; if (p < last) break; last = p; } return n + 1; };
      wrap();
      const period = wrap() * dt;
      const step = period / WALK_FRAMES / 4;
      loops.set(key, { key, row: rows.length, frames: WALK_FRAMES, fps: WALK_FRAMES / period, speed });
      for (let f = 0; f < WALK_FRAMES; f++) {
        rows.push(row(person.position.z));
        for (let k = 0; k < 4; k++) { person.position.z += speed * step; person.update(step); }
      }
      person.speed = 0;
    } else throw new Error(`Extras: no loop "${key}"`);
  }
  clear();
  person.ground = held;

  const width = bones * 2;
  const data = new Uint16Array(width * Math.max(rows.length, 1) * 4);
  rows.forEach((r, y) => { for (let i = 0; i < r.length; i++) data[y * width * 4 + i] = DataUtils.toHalfFloat(r[i]); });
  const texture = new DataTexture(data, width, Math.max(rows.length, 1), RGBAFormat, HalfFloatType);
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  texture.name = `extras ${person.model.name}`;
  return { texture, loops, bones, rows: rows.length };
}

/** out = a turned toward b by w, bone by bone: rotations the short way round. */
function mixRow(a: Float32Array, b: Float32Array, w: number, out: Float32Array): void {
  for (let i = 0; i < a.length; i += 8) {
    const sign = a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2] + a[i + 3] * b[i + 3] < 0 ? -1 : 1;
    let l = 0;
    for (let k = 0; k < 4; k++) { out[i + k] = a[i + k] * (1 - w) + b[i + k] * sign * w; l += out[i + k] ** 2; }
    l = Math.sqrt(l) || 1;
    for (let k = 0; k < 4; k++) out[i + k] /= l;
    for (let k = 4; k < 8; k++) out[i + k] = a[i + k] * (1 - w) + b[i + k] * w;
  }
}
