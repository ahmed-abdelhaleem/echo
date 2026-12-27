/**
 * Motion-captured clip library and pose maths.
 *
 * A pose is a flat array of local bone rotations plus the hip position. Travel and
 * turning are stripped from clips when they load, so gameplay owns where a person
 * stands and the clip only says how their body moves.
 */
export interface Pose {
  /** xyzw per bone, in library bone order. */
  q: Float32Array;
  /** Hip position in metres, relative to the character's feet. */
  hip: Float32Array;
}

interface ClipMeta {
  name: string;
  frames: number;
  duration: number;
  quats: number;
  root: number;
  travel: number;
  distance: number;
  turn: number;
}

export interface Clip {
  name: string;
  duration: number;
  frames: number;
  q: Float32Array;
  hip: Float32Array;
  /** Ground speed of the original performance, m/s. */
  speed: number;
}

export class ClipLibrary {
  readonly bones: string[];
  private readonly clips = new Map<string, Clip>();

  constructor(meta: { fps: number; bones: string[]; clips: ClipMeta[] }, data: ArrayBuffer) {
    this.bones = meta.bones;
    for (const c of meta.clips) this.clips.set(c.name, decode(c, meta.bones.length, data));
  }

  static async load(base: string): Promise<ClipLibrary> {
    const [meta, data] = await Promise.all([
      fetch(`${base}clips.json`).then((r) => r.json()),
      fetch(`${base}clips.bin`).then((r) => r.arrayBuffer()),
    ]);
    return new ClipLibrary(meta, data);
  }

  has(name: string): boolean { return this.clips.has(name); }

  get(name: string): Clip {
    const clip = this.clips.get(name);
    if (!clip) throw new Error(`Unknown clip "${name}"`);
    return clip;
  }

  createPose(): Pose {
    const q = new Float32Array(this.bones.length * 4);
    for (let i = 3; i < q.length; i += 4) q[i] = 1;
    return { q, hip: new Float32Array(3) };
  }
}

function decode(meta: ClipMeta, boneCount: number, data: ArrayBuffer): Clip {
  const packed = new Int16Array(data, meta.quats, meta.frames * boneCount * 4);
  const root = new Float32Array(data, meta.root, meta.frames * 3);
  const travel = new Float32Array(data, meta.travel, meta.frames * 3);
  const q = new Float32Array(packed.length);
  for (let i = 0; i < packed.length; i++) q[i] = packed[i] / 32767;
  const hip = new Float32Array(root.length);
  const last = meta.frames - 1;
  const turning = Math.abs(meta.turn) > 0.5;
  const moving = meta.distance > 0.3 && !turning && /walk|run/.test(meta.name);
  let meanX = 0;
  let meanZ = 0;
  let meanYaw = 0;
  for (let f = 0; f < meta.frames; f++) {
    meanX += root[f * 3] / meta.frames;
    meanZ += root[f * 3 + 2] / meta.frames;
    meanYaw += travel[f * 3 + 2] / meta.frames;
  }
  for (let f = 0; f < meta.frames; f++) {
    const t = f / last;
    // Straighten each performance so "forward" is always +Z.
    const yaw = turning ? travel[f * 3 + 2] : moving ? meanYaw : 0;
    let x = root[f * 3];
    let z = root[f * 3 + 2];
    if (moving) {
      x -= root[last * 3] * t;
      z -= root[last * 3 + 2] * t;
    } else if (turning) {
      x = 0;
      z = 0;
    } else {
      x -= meanX;
      z -= meanZ;
    }
    const c = Math.cos(-yaw);
    const s = Math.sin(-yaw);
    hip[f * 3] = c * x + s * z;
    hip[f * 3 + 1] = root[f * 3 + 1];
    hip[f * 3 + 2] = -s * x + c * z;
    // q' = yaw(-angle) * q for the root bone (index 0).
    const o = f * boneCount * 4;
    const hs = Math.sin(-yaw / 2);
    const hc = Math.cos(-yaw / 2);
    const [qx, qy, qz, qw] = [q[o], q[o + 1], q[o + 2], q[o + 3]];
    q[o] = hc * qx + hs * qz;
    q[o + 1] = hc * qy + hs * qw;
    q[o + 2] = hc * qz - hs * qx;
    q[o + 3] = hc * qw - hs * qy;
  }
  return {
    name: meta.name, duration: meta.duration, frames: meta.frames, q, hip,
    speed: moving ? meta.distance / meta.duration : 0,
  };
}

/** Sample without looping; time is clamped to the clip. */
export function sample(clip: Clip, time: number, out: Pose): Pose {
  const t = Math.min(Math.max(time / clip.duration, 0), 1) * (clip.frames - 1);
  const a = Math.min(Math.floor(t), clip.frames - 2);
  const k = t - a;
  const n = out.q.length;
  lerpQuats(clip.q, a * n, clip.q, (a + 1) * n, k, out.q);
  // The hips carry the body's weight, so their path is curved through the frames rather
  // than joined by straight lines, which would jolt at every frame of a 30 fps capture.
  // Past either end the path carries straight on.
  const first = a === 0;
  const last = a + 2 > clip.frames - 1;
  for (let i = 0; i < 3; i++) {
    const h1 = clip.hip[a * 3 + i];
    const h2 = clip.hip[(a + 1) * 3 + i];
    const h0 = first ? 2 * h1 - h2 : clip.hip[(a - 1) * 3 + i];
    const h3 = last ? 2 * h2 - h1 : clip.hip[(a + 2) * 3 + i];
    out.hip[i] = h1 + 0.5 * k * (h2 - h0 + k * (2 * h0 - 5 * h1 + 4 * h2 - h3 + k * (3 * (h1 - h2) + h3 - h0)));
  }
  return out;
}

const LOOP_BLEND = 0.35;
let scratch: Pose | null = null;

/** Sample a loop. Performances that do not end where they began are cross-faded. */
export function sampleLoop(clip: Clip, time: number, out: Pose): Pose {
  if (clip.speed > 0) return sample(clip, mod(time, clip.duration), out);
  const period = clip.duration - LOOP_BLEND;
  const t = mod(time, period);
  sample(clip, t, out);
  if (t < LOOP_BLEND && time >= period) {
    if (!scratch || scratch.q.length !== out.q.length) scratch = { q: new Float32Array(out.q.length), hip: new Float32Array(3) };
    sample(clip, t + period, scratch);
    blend(out, scratch, 1 - smooth(t / LOOP_BLEND), out);
  }
  return out;
}

/** out = a blended toward b by weight, optionally per bone. */
export function blend(a: Pose, b: Pose, weight: number, out: Pose, mask?: Float32Array): Pose {
  if (!mask) lerpQuats(a.q, 0, b.q, 0, weight, out.q);
  else for (let i = 0; i < mask.length; i++) lerpQuat(a.q, i * 4, b.q, i * 4, weight * mask[i], out.q, i * 4);
  const h = mask ? weight * mask[0] : weight;
  for (let i = 0; i < 3; i++) out.hip[i] = a.hip[i] * (1 - h) + b.hip[i] * h;
  return out;
}

function lerpQuats(a: Float32Array, ao: number, b: Float32Array, bo: number, k: number, out: Float32Array): void {
  for (let i = 0; i < out.length; i += 4) lerpQuat(a, ao + i, b, bo + i, k, out, i);
}

function lerpQuat(a: Float32Array, ao: number, b: Float32Array, bo: number, k: number, out: Float32Array, o: number): void {
  const dot = a[ao] * b[bo] + a[ao + 1] * b[bo + 1] + a[ao + 2] * b[bo + 2] + a[ao + 3] * b[bo + 3];
  const kb = dot < 0 ? -k : k;
  const ka = 1 - k;
  const x = a[ao] * ka + b[bo] * kb;
  const y = a[ao + 1] * ka + b[bo + 1] * kb;
  const z = a[ao + 2] * ka + b[bo + 2] * kb;
  const w = a[ao + 3] * ka + b[bo + 3] * kb;
  const inv = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1);
  out[o] = x * inv;
  out[o + 1] = y * inv;
  out[o + 2] = z * inv;
  out[o + 3] = w * inv;
}

export const mod = (a: number, n: number): number => ((a % n) + n) % n;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const smooth = (t: number): number => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };
/** Minimum-jerk easing: how a human hand actually speeds up and slows down. */
export const minJerk = (t: number): number => { const x = clamp(t, 0, 1); return x * x * x * (10 - 15 * x + 6 * x * x); };
/** Shortest signed angle from a to b. */
export const angleTo = (a: number, b: number): number => mod(b - a + Math.PI, Math.PI * 2) - Math.PI;
/** Frame-rate independent approach. */
export const damp = (from: number, to: number, rate: number, dt: number): number => from + (to - from) * (1 - Math.exp(-rate * dt));
