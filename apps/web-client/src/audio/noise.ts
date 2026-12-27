/** Generated noise buffers, made once per audio context. */

export type NoiseKind = 'white' | 'pink' | 'brown' | 'patter' | 'patter-fine' | 'crackle';

const cache = new WeakMap<BaseAudioContext, Map<NoiseKind, AudioBuffer>>();

export function noise(ctx: BaseAudioContext, kind: NoiseKind): AudioBuffer {
  let byKind = cache.get(ctx);
  if (!byKind) cache.set(ctx, (byKind = new Map()));
  let buffer = byKind.get(kind);
  if (!buffer) byKind.set(kind, (buffer = make(ctx, kind)));
  return buffer;
}

// Lengths differ so that two loops of different kinds never line up into an audible pattern.
const SECONDS: Record<NoiseKind, number> = { white: 3.1, pink: 4.3, brown: 5.7, patter: 6.1, 'patter-fine': 5.3, crackle: 4.7 };

function make(ctx: BaseAudioContext, kind: NoiseKind): AudioBuffer {
  const rate = ctx.sampleRate;
  const n = Math.floor(SECONDS[kind] * rate);
  const buffer = ctx.createBuffer(2, n, rate);
  const m = Math.floor(rate * 0.02);
  for (let c = 0; c < 2; c++) {
    const d = new Float32Array(n + m);
    if (kind === 'white') for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    else if (kind === 'pink') pink(d);
    else if (kind === 'brown') brown(d);
    // Rain is countless tiny impacts: sparse clicks with random size, each a few samples of decay.
    else if (kind === 'patter') impacts(d, rate, 700, 0.0016, 2.2);
    else if (kind === 'patter-fine') impacts(d, rate, 260, 0.0009, 3);
    else impacts(d, rate, 40, 0.0004, 4);
    // Blend the start with what would have followed the end, so the loop has no seam.
    for (let i = 0; i < m; i++) d[i] = d[i] * (i / m) + d[n + i] * (1 - i / m);
    const out = d.subarray(0, n);
    normalise(out, kind.startsWith('patter') || kind === 'crackle' ? 0 : 0.3);
    buffer.copyToChannel(out, c);
  }
  return buffer;
}

function pink(d: Float32Array): void {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    d[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
  }
}

function brown(d: Float32Array): void {
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) * 0.997;
    d[i] = last;
  }
}

/** Poisson impacts per second; each is a decaying, slightly ringing click whose size follows a power law. */
function impacts(d: Float32Array, rate: number, perSecond: number, decay: number, skew: number): void {
  const k = Math.exp(-1 / (decay * rate));
  let t = 0;
  while (true) {
    t += -Math.log(1 - Math.random()) / perSecond;
    const start = Math.floor(t * rate);
    if (start >= d.length) break;
    const size = Math.pow(Math.random(), skew) * (Math.random() < 0.5 ? -1 : 1);
    const ring = 0.3 + Math.random() * 0.6;
    let a = size;
    let prev = 0;
    for (let i = start; i < d.length && Math.abs(a) > 1e-4; i++) {
      const v = a * (Math.random() * 2 - 1) * 0.5 + a * 0.5 - prev * ring;
      d[i] += v;
      prev = v;
      a *= k;
    }
  }
}

/** Scale to an RMS (or, if rms is 0, to a peak of 0.9). */
function normalise(d: Float32Array, rms: number): void {
  let peak = 0;
  let sum = 0;
  let mean = 0;
  for (let i = 0; i < d.length; i++) mean += d[i];
  mean /= d.length;
  for (let i = 0; i < d.length; i++) {
    d[i] -= mean;
    peak = Math.max(peak, Math.abs(d[i]));
    sum += d[i] * d[i];
  }
  const g = rms > 0 ? rms / Math.sqrt(sum / d.length || 1) : 0.9 / (peak || 1);
  for (let i = 0; i < d.length; i++) d[i] = Math.max(-1, Math.min(1, d[i] * g));
}
