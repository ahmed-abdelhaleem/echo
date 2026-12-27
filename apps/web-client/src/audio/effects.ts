import type { StepSurface } from '../places/place';
import type { NoiseKind } from './noise';
import { chance, clamp, midi, rand, Voice, type Census } from './voice';

/** Where a one-shot goes: a (usually spatial) input, the room's reverb, and the time. */
export interface Target {
  ctx: BaseAudioContext;
  out: AudioNode;
  room: AudioNode | null;
  t: number;
  census?: Census;
  /** A node made for this sound alone, to be disconnected with it. */
  own?: AudioNode;
  /** Overall level of this sound. */
  gain?: number;
}

function voice(s: Target, level: number, wet: number): Voice {
  const v = new Voice(s.ctx, s.out, s.t, level * (s.gain ?? 1), s.census, s.room ? { to: s.room, level: wet } : undefined);
  if (s.own) v.track(s.own);
  return v;
}

// ---- Building blocks ----

/** A body resonance: a sine that drops in pitch as it dies away. */
export function thump(v: Voice, t: number, f: number, decay: number, level: number, drop = 0.6, to: AudioNode = v.out): void {
  const o = v.osc('sine', f, t, decay + 0.02, v.hit(t, 0.002, level, decay, to));
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(f * drop, t + decay);
}

/** Filtered noise with a percussive envelope. */
export function burst(v: Voice, t: number, type: BiquadFilterType, freq: number, q: number, attack: number, decay: number, level: number, kind: NoiseKind = 'white', to: AudioNode = v.out): BiquadFilterNode {
  const f = v.filter(type, freq, q, v.hit(t, attack, level, decay, to));
  v.noise(kind, t, attack + decay + 0.01, f);
  return f;
}

/** Struck solid: sine partials at inharmonic ratios, each with its own decay. */
export function ring(v: Voice, t: number, f0: number, ratios: readonly number[], decays: readonly number[], level: number): void {
  ratios.forEach((r, i) => {
    const f = f0 * r * rand(0.995, 1.005);
    if (f > v.ctx.sampleRate * 0.45) return;
    v.osc('sine', f, t, decays[i] + 0.02, v.hit(t, 0.001, level / (1 + i * 0.7), decays[i]));
  });
}

/** Many tiny frictions: paper, fabric, a slide across wood. */
export function rustle(v: Voice, t: number, seconds: number, centre: number, level: number, grains: number, shape = (_k: number) => 1): void {
  for (let i = 0; i < grains; i++) {
    const k = Math.random();
    burst(v, t + k * seconds, 'bandpass', centre * rand(0.6, 1.6), rand(0.6, 1.6), 0.003, rand(0.015, 0.07), level * rand(0.4, 1) * shape(k));
  }
}

/** Stick-slip friction in a hinge or a floorboard: a slow irregular buzz through a resonance. */
function creak(v: Voice, t: number, seconds: number, centre: number, level: number): void {
  const bp = v.filter('bandpass', centre, 6);
  const shape = v.gain(0, bp);
  shape.gain.setValueAtTime(0, t);
  shape.gain.linearRampToValueAtTime(level, t + seconds * 0.25);
  shape.gain.linearRampToValueAtTime(level * 0.6, t + seconds * 0.7);
  shape.gain.linearRampToValueAtTime(0, t + seconds);
  const o = v.osc('sawtooth', rand(18, 30), t, seconds, shape);
  for (let k = 0; k <= 8; k++) o.frequency.linearRampToValueAtTime(rand(14, 55), t + (seconds * k) / 8);
}

/** A soft, felt-damped piano-like tone. */
export function felt(v: Voice, t: number, note: number, level: number, length = 3): void {
  const f = midi(note);
  const lp = v.filter('lowpass', Math.min(f * 5, 3200), 0.5);
  lp.frequency.setValueAtTime(Math.min(f * 5, 3200), t);
  lp.frequency.setTargetAtTime(Math.min(f * 2.2, 1600), t + 0.02, 0.4);
  [1, 2, 3, 4.02].forEach((r, i) => {
    const decay = length / (1 + i * 0.9);
    v.osc(i === 0 ? 'triangle' : 'sine', f * r * (1 + i * 0.0006), t, decay + 0.05, v.hit(t, 0.006 + i * 0.002, level * [1, 0.4, 0.14, 0.06][i], decay, lp));
  });
  burst(v, t, 'lowpass', 400, 0.7, 0.001, 0.02, level * 0.25, 'pink');
}

// ---- Things handled ----

type Material = 'card' | 'device' | 'ceramic' | 'glass' | 'book' | 'coin' | 'metal' | 'luggage' | 'soft';

function material(item: string): Material {
  if (/phone|tablet|remote|camera/.test(item)) return 'device';
  if (/mug|cup|saucer|plate|bowl|teapot/.test(item)) return 'ceramic';
  if (/glass|bottle|jar/.test(item)) return 'glass';
  if (/sketch|book|menu|notebook|diary|album/.test(item)) return 'book';
  if (/photo|paper|card|ticket|receipt|letter|note|map|envelope|napkin/.test(item)) return 'card';
  if (/coin/.test(item)) return 'coin';
  if (/key|spoon|fork|knife|ring|lighter|tin/.test(item)) return 'metal';
  if (/suitcase|case|bag|luggage|box/.test(item)) return 'luggage';
  return 'soft';
}

function handle(s: Target, item: string, take: boolean): void {
  const m = material(item);
  const v = voice(s, 1, 0.15);
  const t = s.t;
  switch (m) {
    case 'card':
      if (!take) burst(v, t, 'bandpass', 1500, 1, 0.002, 0.025, 0.1, 'pink');
      rustle(v, t + (take ? 0 : 0.02), 0.14, 3800, 0.06, 7, (k) => 1 - k * 0.6);
      if (take) burst(v, t + 0.12, 'bandpass', 5200, 2, 0.001, 0.012, 0.06);
      break;
    case 'device':
      if (take) {
        burst(v, t, 'bandpass', 3200, 3, 0.001, 0.014, 0.12);
        rustle(v, t + 0.01, 0.1, 2600, 0.03, 4);
        thump(v, t, 260, 0.03, 0.06);
      } else {
        thump(v, t, 170, 0.05, 0.22);
        burst(v, t, 'bandpass', 2400, 2, 0.001, 0.02, 0.2);
        ring(v, t, rand(3000, 3400), [1, 1.61], [0.04, 0.02], 0.025);
      }
      break;
    case 'ceramic':
      if (take) {
        burst(v, t, 'bandpass', 1400, 1.5, 0.02, 0.12, 0.06);
        ring(v, t + 0.01, rand(2400, 2800), [1, 2.71, 5.13], [0.3, 0.14, 0.06], 0.04);
      } else {
        thump(v, t, 125, 0.06, 0.3);
        burst(v, t, 'bandpass', 650, 1, 0.001, 0.04, 0.18, 'pink');
        ring(v, t, rand(2100, 2400), [1, 2.71, 5.13], [0.16, 0.07, 0.035], 0.07);
      }
      break;
    case 'glass':
      if (!take) thump(v, t, 200, 0.03, 0.12);
      ring(v, t, rand(2800, 3400), [1, 2.32, 4.25], take ? [0.4, 0.2, 0.1] : [0.25, 0.12, 0.05], take ? 0.03 : 0.06);
      burst(v, t, 'bandpass', 5000, 2, 0.001, 0.01, 0.05);
      break;
    case 'book':
      if (take) {
        rustle(v, t, 0.25, 2400, 0.06, 9);
        thump(v, t, 150, 0.05, 0.06);
      } else {
        thump(v, t, 95, 0.09, 0.35);
        burst(v, t, 'lowpass', 520, 0.7, 0.001, 0.07, 0.28, 'pink');
        burst(v, t + 0.012, 'bandpass', 2000, 1, 0.004, 0.06, 0.06);
      }
      break;
    case 'coin': {
      // Small, bright and short, but it has to cut through a street: a coin is often the whole gesture.
      const f0 = rand(3400, 4100);
      if (take) {
        burst(v, t, 'bandpass', 5200, 1.4, 0.003, 0.035, 0.12);
        ring(v, t + 0.03, f0, [1, 1.62, 2.38, 3.1], [0.16, 0.09, 0.05, 0.03], 0.06);
        ring(v, t + 0.1, f0 * 0.93, [1, 1.62, 2.38], [0.1, 0.06, 0.04], 0.03);
      } else {
        [0, 0.09, 0.145, 0.18].forEach((d, i) => {
          const k = Math.pow(0.55, i);
          ring(v, t + d, f0 * rand(0.99, 1.01), [1, 1.62, 2.38, 3.1], [0.28 * k + 0.05, 0.16, 0.09, 0.06], 0.07 * k);
          burst(v, t + d, 'bandpass', 2600, 1, 0.001, 0.01, 0.07 * k);
        });
      }
      break;
    }
    case 'metal':
      ring(v, t, rand(3200, 4200), [1, 1.62, 2.38, 3.1], take ? [0.12, 0.08, 0.05, 0.03] : [0.3, 0.18, 0.1, 0.07], take ? 0.03 : 0.07);
      if (!take) burst(v, t, 'bandpass', 3000, 1, 0.001, 0.015, 0.1);
      break;
    case 'luggage':
      // Leather handle and brass fittings; set down, the whole case lands with its load.
      if (take) {
        burst(v, t, 'bandpass', 2900, 3, 0.001, 0.02, 0.12);
        ring(v, t + 0.01, rand(2500, 2900), [1, 1.53, 2.4], [0.05, 0.035, 0.02], 0.03);
        creak(v, t + 0.04, 0.22, rand(500, 650), 0.06);
        thump(v, t + 0.08, 110, 0.07, 0.08);
      } else {
        thump(v, t, 72, 0.14, 0.4);
        burst(v, t, 'lowpass', 420, 0.7, 0.002, 0.09, 0.3, 'pink');
        ring(v, t + 0.015, rand(2200, 2600), [1, 1.53, 2.4], [0.07, 0.05, 0.03], 0.035);
      }
      break;
    case 'soft':
      if (take) rustle(v, t, 0.15, 1800, 0.05, 6);
      thump(v, t, take ? 180 : 130, 0.05, take ? 0.06 : 0.22);
      burst(v, t, 'bandpass', take ? 1200 : 700, 0.8, 0.002, 0.045, take ? 0.06 : 0.14, 'pink');
      break;
  }
  v.done();
}

// ---- Named sounds ----

type Maker = (s: Target) => void;

const SHOTS: Record<string, Maker> = {
  cloth(s) {
    const v = voice(s, 1, 0.12);
    const t = s.t;
    const swish = v.filter('bandpass', 900, 0.5, v.hit(t, 0.35, 0.09, 1.4));
    swish.frequency.setValueAtTime(700, t);
    swish.frequency.linearRampToValueAtTime(1300, t + 0.6);
    swish.frequency.linearRampToValueAtTime(800, t + 1.6);
    v.noise('pink', t, 1.8, swish);
    rustle(v, t, 1.5, 2600, 0.07, 34, (k) => Math.sin(Math.PI * Math.min(1, k * 1.3)) + 0.15);
    v.done();
  },
  glass(s) {
    const v = voice(s, 1, 0.2);
    thump(v, s.t, 320, 0.025, 0.06);
    burst(v, s.t, 'bandpass', 4200, 2, 0.001, 0.01, 0.05);
    ring(v, s.t, rand(950, 1250), [1, 2.32, 3.93, 5.6], [0.14, 0.07, 0.04, 0.02], 0.035);
    // A slight squeak as the fingertip settles on wet glass.
    const sq = v.osc('sine', 1700, s.t + 0.05, 0.12, v.hit(s.t + 0.05, 0.03, 0.006, 0.09));
    sq.frequency.linearRampToValueAtTime(1500, s.t + 0.17);
    v.done();
  },
  touch(s) {
    const v = voice(s, 1, 0.12);
    burst(v, s.t, 'bandpass', 900, 0.7, 0.006, 0.07, 0.14, 'pink');
    thump(v, s.t, 160, 0.035, 0.07);
    v.done();
  },
  tap(s) {
    const v = voice(s, 1, 0.05);
    burst(v, s.t, 'bandpass', 3600, 2, 0.0008, 0.012, 0.16);
    thump(v, s.t, 620, 0.012, 0.05);
    v.done();
  },
  sent(s) {
    const v = voice(s, 1, 0.1);
    const t = s.t;
    const sw = burst(v, t, 'bandpass', 900, 1.4, 0.07, 0.22, 0.09);
    sw.frequency.setValueAtTime(900, t);
    sw.frequency.exponentialRampToValueAtTime(5200, t + 0.25);
    v.osc('triangle', 1318.5, t + 0.17, 0.25, v.hit(t + 0.17, 0.004, 0.035, 0.2));
    v.osc('triangle', 1975.5, t + 0.25, 0.32, v.hit(t + 0.25, 0.004, 0.025, 0.28));
    v.done();
  },
  'door-shut'(s) {
    const v = voice(s, 1, 0.3);
    const t = s.t;
    // The closer pushes air ahead of the leaf, then the latch clicks and the glass shivers in its frame.
    const air = v.filter('lowpass', 300, 0.7, v.hit(t, 0.25, 0.1, 0.3));
    v.noise('pink', t, 0.6, air);
    thump(v, t + 0.32, 95, 0.12, 0.42);
    burst(v, t + 0.32, 'lowpass', 500, 0.8, 0.002, 0.08, 0.25, 'pink');
    burst(v, t + 0.33, 'bandpass', 2600, 4, 0.001, 0.014, 0.3);
    ring(v, t + 0.33, rand(1500, 1700), [1, 2.32, 3.93], [0.18, 0.09, 0.05], 0.03);
    burst(v, t + 0.36, 'bandpass', 4200, 1.5, 0.002, 0.12, 0.05, 'crackle');
    v.done();
  },
  'rain-open'(s) {
    const v = voice(s, 1, 0.2);
    const t = s.t;
    // The door opens on the storm: a rush of rain that settles to a steady hiss.
    const hiss = v.filter('highpass', 1800, 0.6, v.hit(t, 0.35, 0.22, 2.2));
    v.noise('white', t, 2.8, hiss);
    const body = v.filter('bandpass', 700, 0.6, v.hit(t + 0.05, 0.4, 0.16, 2));
    v.noise('pink', t + 0.05, 2.6, body);
    const drops = v.filter('bandpass', 3500, 1.2, v.hit(t + 0.1, 0.3, 0.12, 1.8));
    v.noise('crackle', t + 0.1, 2.4, drops);
    v.done();
  },
  call(s) {
    const v = voice(s, 1, 0.35);
    const t = s.t;
    // A voice calling after someone, two syllables rising then falling: a glottal buzz through two vowel resonances.
    const syllables: [start: number, seconds: number, f0: number, f1: number, f2: number][] = [[0, 0.16, 250, 600, 1900], [0.2, 0.5, 310, 780, 1250]];
    for (const [d, len, f0, f1, f2] of syllables) {
      const env = v.hit(t + d, 0.03, 0.22, len);
      const a = v.filter('bandpass', f1, 6, env);
      const b = v.filter('bandpass', f2, 8, env);
      const glottis = v.gain(0.6, a);
      glottis.connect(b);
      const o = v.osc('sawtooth', f0, t + d, len + 0.05, glottis);
      o.frequency.setValueAtTime(f0 * 0.92, t + d);
      o.frequency.linearRampToValueAtTime(f0 * 1.08, t + d + len * 0.35);
      o.frequency.linearRampToValueAtTime(f0 * 0.82, t + d + len);
    }
    burst(v, t + 0.2, 'bandpass', 2600, 1, 0.01, 0.06, 0.04);
    v.done();
  },
  door(s) {
    const v = voice(s, 1, 0.25);
    const t = s.t;
    // Handle turns, latch slips, then the hinge complains as the leaf swings.
    burst(v, t, 'bandpass', 1800, 3, 0.03, 0.08, 0.05);
    burst(v, t + 0.12, 'bandpass', 2700, 4, 0.001, 0.016, 0.32);
    ring(v, t + 0.12, 1900, [1, 1.47, 2.09, 2.56], [0.06, 0.05, 0.04, 0.03], 0.04);
    thump(v, t + 0.13, 140, 0.05, 0.12);
    creak(v, t + 0.25, 0.75, rand(650, 850), 0.16);
    const air = v.filter('lowpass', 380, 0.7, v.hit(t + 0.2, 0.35, 0.12, 0.7));
    v.noise('pink', t + 0.2, 1.1, air);
    v.done();
  },
  choose(s) {
    const v = voice(s, 1, 0.3);
    felt(v, s.t, 81, 0.07, 2.2);
    felt(v, s.t + 0.11, 88, 0.05, 2.6);
    v.done();
  },
  page(s) {
    const v = voice(s, 1, 0.12);
    const t = s.t;
    const sw = burst(v, t, 'bandpass', 1500, 0.9, 0.07, 0.17, 0.1);
    sw.frequency.setValueAtTime(1500, t);
    sw.frequency.exponentialRampToValueAtTime(4200, t + 0.2);
    rustle(v, t, 0.22, 3200, 0.05, 6);
    burst(v, t + 0.22, 'bandpass', 600, 0.9, 0.002, 0.045, 0.09, 'pink');
    v.done();
  },
  bus(s) {
    const v = voice(s, 1, 0.3);
    const t = s.t;
    // Diesel idle and roll-in: a low saw and its octave through a dark filter.
    const lp = v.filter('lowpass', 240, 0.9, v.hit(t, 1.6, 0.32, 3.4));
    for (const [type, f] of [['sawtooth', 46], ['square', 92.5], ['sawtooth', 138]] as const) {
      const o = v.osc(type, f, t, 5.2, lp);
      o.frequency.setValueAtTime(f * 1.25, t);
      o.frequency.linearRampToValueAtTime(f * 0.86, t + 4.4);
    }
    const hiss = v.filter('bandpass', 1200, 0.5, v.hit(t, 1.2, 0.07, 2.6));
    v.noise('white', t, 4, hiss);
    const rattle = v.filter('bandpass', 520, 1.2, v.hit(t + 0.4, 1, 0.12, 2.8));
    v.noise('crackle', t + 0.4, 3.9, rattle);
    v.done();
  },
  brake(s) {
    const v = voice(s, 1, 0.3);
    const t = s.t;
    const sq = v.osc('triangle', 2350, t, 0.6, v.hit(t, 0.08, 0.025, 0.5));
    sq.frequency.linearRampToValueAtTime(2180, t + 0.55);
    burst(v, t + 0.5, 'highpass', 2600, 0.7, 0.008, 1.0, 0.24);
    burst(v, t + 0.5, 'bandpass', 900, 0.8, 0.01, 0.5, 0.08);
    v.done();
  },
  bell(s) {
    const v = voice(s, 1, 0.3);
    // A cluster of small brass bells on a spring: a few strikes, each weaker.
    [0, 0.085, 0.2, 0.36, 0.55].forEach((d, i) => {
      const f0 = i % 2 ? rand(2180, 2230) : rand(1740, 1780);
      ring(v, s.t + d + rand(0, 0.015), f0, [1, 2.32, 4.25, 6.63], [1.3, 0.7, 0.35, 0.18], 0.07 * Math.pow(0.68, i));
    });
    v.done();
  },
  coin(s) {
    const v = voice(s, 1, 0.15);
    const f0 = rand(3300, 4000);
    [0, 0.11, 0.18, 0.225, 0.255, 0.275].forEach((d, i) => {
      const k = Math.pow(0.6, i);
      ring(v, s.t + d, f0 * rand(0.99, 1.01), [1, 1.62, 2.38, 3.1], [0.3 * k + 0.05, 0.18, 0.1, 0.07], 0.07 * k);
      burst(v, s.t + d, 'bandpass', 2500, 1, 0.001, 0.01, 0.08 * k);
    });
    v.done();
  },
  paper(s) {
    const v = voice(s, 1, 0.12);
    rustle(v, s.t, 0.5, 3000, 0.07, 16, (k) => 1 - k * 0.5);
    burst(v, s.t + 0.05, 'bandpass', 1200, 0.7, 0.05, 0.3, 0.04, 'pink');
    v.done();
  },
  signal(s) {
    const v = voice(s, 1, 0.3);
    const lp = v.filter('lowpass', 2400, 0.7);
    for (let i = 0; i < 3; i++) {
      const t = s.t + i * 0.32;
      v.osc('square', 880, t, 0.1, v.hit(t, 0.004, 0.035, 0.09, lp));
    }
    v.done();
  },
  till(s) {
    const v = voice(s, 1, 0.15);
    const t = s.t;
    v.osc('sine', 2093, t, 0.12, v.hit(t, 0.004, 0.05, 0.1));
    const slide = v.filter('bandpass', 700, 1, v.hit(t + 0.25, 0.06, 0.16, 0.22));
    v.noise('pink', t + 0.25, 0.3, slide);
    thump(v, t + 0.52, 110, 0.08, 0.3);
    burst(v, t + 0.52, 'bandpass', 1800, 1.5, 0.001, 0.03, 0.12);
    const coins = v.filter('bandpass', 4200, 1.2, v.hit(t + 0.52, 0.003, 0.12, 0.22));
    v.noise('crackle', t + 0.52, 0.24, coins);
    v.done();
  },

  // ---- The town ----
  'engine-start'(s) {
    const v = voice(s, 1, 0.1);
    const t = s.t;
    // The starter motor grinds, each compression slowing it, then the engine catches and settles.
    const crank = v.filter('lowpass', 1400, 0.8, v.hit(t, 0.03, 0.16, 0.9));
    const chop = v.gain(0.5, crank);
    lfo(v, t, 0.95, 10.5, 0.5, chop.gain).frequency.linearRampToValueAtTime(13, t + 0.8);
    const motor = v.osc('square', 170, t, 0.95, chop);
    motor.frequency.linearRampToValueAtTime(205, t + 0.8);
    const fire = v.filter('lowpass', 520, 0.9, v.hit(t + 0.72, 0.05, 0.34, 1.5));
    for (const [type, k] of [['sawtooth', 1], ['square', 0.5]] as const) {
      const o = v.osc(type, 26 * k, t + 0.72, 1.6, fire);
      o.frequency.setValueAtTime(22 * k, t + 0.72);
      o.frequency.linearRampToValueAtTime(62 * k, t + 1.0);
      o.frequency.setTargetAtTime(29 * k, t + 1.05, 0.25);
    }
    burst(v, t + 0.72, 'lowpass', 300, 0.8, 0.005, 0.12, 0.3, 'pink');
    v.done();
  },
  horn(s) {
    const v = voice(s, 1, 0.2);
    const t = s.t;
    const len = rand(0.38, 0.5);
    // Two small horns a third apart, each a buzzing diaphragm through its own trumpet.
    const shape = v.gain(0);
    shape.gain.setValueAtTime(0, t);
    shape.gain.linearRampToValueAtTime(0.11, t + 0.02);
    shape.gain.setValueAtTime(0.1, t + len);
    shape.gain.linearRampToValueAtTime(0, t + len + 0.06);
    const bell = v.filter('bandpass', 1100, 0.9, v.filter('lowpass', 3200, 0.7, shape));
    for (const f of [412, 518]) v.osc('square', f * rand(0.995, 1.005), t, len + 0.08, bell);
    v.until(t + len + 0.08);
    v.done();
  },
  'car-door'(s) {
    const v = voice(s, 1, 0.15);
    const t = s.t;
    burst(v, t, 'bandpass', 2800, 3, 0.001, 0.012, 0.18);
    const air = v.filter('lowpass', 260, 0.7, v.hit(t, 0.05, 0.12, 0.12));
    v.noise('pink', t, 0.2, air);
    thump(v, t + 0.07, 68, 0.2, 0.55, 0.55);
    burst(v, t + 0.07, 'lowpass', 420, 0.8, 0.002, 0.08, 0.3, 'pink');
    burst(v, t + 0.075, 'bandpass', 2300, 2, 0.001, 0.05, 0.08, 'crackle');
    ring(v, t + 0.075, rand(900, 1100), [1, 1.71, 2.6], [0.08, 0.05, 0.03], 0.02);
    v.done();
  },
  bump(s) {
    const v = voice(s, 1, 0.1);
    const t = s.t;
    thump(v, t, 52, 0.22, 0.55, 0.5);
    thump(v, t + 0.012, 140, 0.06, 0.2);
    burst(v, t, 'lowpass', 380, 0.8, 0.002, 0.1, 0.25, 'pink');
    burst(v, t + 0.02, 'bandpass', 1900, 1.5, 0.002, 0.16, 0.07, 'crackle');
    v.done();
  },
  splash(s) {
    const v = voice(s, 1, 0.15);
    const t = s.t;
    burst(v, t, 'highpass', 1300, 0.6, 0.004, 0.5, 0.2);
    burst(v, t, 'lowpass', 650, 0.7, 0.002, 0.22, 0.32, 'pink');
    bubble(v, t + 0.01, rand(280, 360), 0.14, 2.6);
    for (let i = 0; i < 7; i++) bubble(v, t + rand(0.15, 1.0), rand(1300, 3200), rand(0.01, 0.03), 1.5);
    v.done();
  },
  'stone-skip'(s) {
    const v = voice(s, 1, 0.12);
    // Each touch is quicker and lighter than the last, then it sinks.
    let at = s.t;
    let gap = rand(0.34, 0.4);
    const n = 4 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const k = Math.pow(0.78, i);
      burst(v, at, 'bandpass', rand(1500, 2100), 1, 0.001, 0.05, 0.22 * k);
      bubble(v, at + 0.004, rand(900, 1400), 0.04 * k, 1.5);
      at += gap;
      gap *= rand(0.72, 0.8);
    }
    bubble(v, at, rand(500, 700), 0.06, 2);
    burst(v, at, 'lowpass', 900, 0.7, 0.002, 0.08, 0.08, 'pink');
    v.done();
  },
  kick(s) {
    const v = voice(s, 1, 0.12);
    const t = s.t;
    thump(v, t, 115, 0.07, 0.5, 0.6);
    burst(v, t, 'lowpass', 1000, 0.7, 0.001, 0.035, 0.35, 'pink');
    v.osc('sine', 330, t, 0.1, v.hit(t, 0.001, 0.12, 0.07));
    v.done();
  },
  'ball-bounce'(s) {
    const v = voice(s, 1, 0.12);
    let at = s.t;
    let gap = 0.42;
    for (let i = 0; i < 6; i++) {
      const k = Math.pow(0.66, i);
      thump(v, at, 160, 0.05, 0.35 * k, 0.7);
      burst(v, at, 'bandpass', 1300, 1.2, 0.001, 0.012, 0.2 * k);
      v.osc('sine', 410, at, 0.07, v.hit(at, 0.001, 0.07 * k, 0.05));
      at += gap;
      gap *= 0.74;
    }
    v.done();
  },
  'bike-bell'(s) {
    const v = voice(s, 1, 0.2);
    // Thumb lever flicked twice: a small dome struck in quick pairs.
    for (const d of [0, 0.07, 0.3, 0.37]) ring(v, s.t + d, rand(2880, 2920), [1, 1.48, 2.31, 3.3], [0.9, 0.5, 0.25, 0.12], d % 0.3 ? 0.05 : 0.08);
    v.done();
  },
  'dog-bark'(s) {
    const v = voice(s, 1, 0.3);
    const n = chance(0.5) ? 2 : 3;
    for (let i = 0; i < n; i++) bark(v, s.t + i * rand(0.26, 0.36), rand(0.9, 1.1));
    v.done();
  },
  'dog-whine'(s) {
    const v = voice(s, 1, 0.2);
    const t = s.t;
    const len = rand(0.9, 1.3);
    const nose = v.filter('bandpass', 1250, 2.5, v.hit(t, 0.12, 0.2, len));
    const o = v.osc('triangle', 820, t, len + 0.1, nose);
    o.frequency.setValueAtTime(760, t);
    o.frequency.linearRampToValueAtTime(1080, t + len * 0.35);
    o.frequency.linearRampToValueAtTime(980, t + len * 0.6);
    o.frequency.linearRampToValueAtTime(720, t + len);
    lfo(v, t, len + 0.1, rand(6, 8), 22, o.frequency);
    v.noise('pink', t, len, v.filter('bandpass', 2400, 1, v.hit(t, 0.1, 0.03, len)));
    v.done();
  },
  applause(s) {
    const v = voice(s, 1, 0.4);
    const t = s.t;
    const seconds = rand(3, 4);
    // A few people, each clapping at their own pace; it swells and thins out.
    const swell = (k: number): number => Math.sin(Math.PI * Math.min(1, k * 1.15)) ** 0.7;
    const bed = v.filter('bandpass', 1500, 0.7, v.hit(t, seconds * 0.3, 0.04, seconds * 0.8));
    v.noise('crackle', t, seconds, bed);
    for (let p = 0; p < 7; p++) {
      const rate = rand(0.2, 0.28);
      const centre = rand(900, 2400);
      for (let at = rand(0, 0.5); at < seconds * rand(0.7, 1); at += rate * rand(0.92, 1.08)) {
        burst(v, t + at, 'bandpass', centre * rand(0.9, 1.1), 1.4, 0.001, 0.025, 0.07 * swell(at / seconds) * rand(0.7, 1));
      }
    }
    v.done();
  },
  camera(s) {
    const v = voice(s, 1, 0.08);
    const t = s.t;
    burst(v, t, 'bandpass', 4800, 2, 0.0005, 0.006, 0.25);
    thump(v, t + 0.045, 260, 0.03, 0.12);
    burst(v, t + 0.045, 'bandpass', 2200, 2, 0.001, 0.02, 0.18);
    burst(v, t + 0.11, 'bandpass', 3300, 2, 0.0008, 0.012, 0.14);
    v.done();
  },
  'bell-shop'(s) {
    const v = voice(s, 1, 0.3);
    // One brass bell on a coiled spring over the door: struck, then it swings and taps again.
    const f0 = rand(1980, 2060);
    [0, 0.21, 0.46, 0.78].forEach((d, i) => ring(v, s.t + d + rand(0, 0.02), f0 * rand(0.998, 1.002), [1, 2.76, 5.4, 8.93], [1.9, 0.9, 0.4, 0.18], 0.08 * Math.pow(0.55, i)));
    v.done();
  },
  'desk-bell'(s) {
    const v = voice(s, 1, 0.3);
    // A push bell on a counter: the striker's tap, then one clear ring with a slow beat in it.
    burst(v, s.t, 'bandpass', 4200, 3, 0.0005, 0.01, 0.1);
    const f0 = rand(2380, 2420);
    ring(v, s.t, f0, [1, 2.71, 5.2, 8.4], [2.2, 1.1, 0.5, 0.2], 0.09);
    ring(v, s.t, f0 * 1.004, [1], [2], 0.04);
    v.done();
  },
  'washer-start'(s) {
    const v = voice(s, 1, 0.2);
    const t = s.t;
    v.osc('square', 1760, t, 0.09, v.hit(t, 0.002, 0.03, 0.07, v.filter('lowpass', 3000, 0.7)));
    thump(v, t + 0.45, 95, 0.06, 0.3);
    burst(v, t + 0.45, 'bandpass', 1500, 2, 0.001, 0.02, 0.2);
    // Water rushes in through the valve; the drum's first turn. All of it inside 2.6 s.
    const fill = v.filter('bandpass', 2300, 0.8, v.hit(t + 0.7, 0.35, 0.07, 1.3));
    v.noise('white', t + 0.7, 1.7, fill);
    const gush = v.filter('lowpass', 600, 0.7, v.hit(t + 0.8, 0.4, 0.12, 1.2));
    v.noise('pink', t + 0.8, 1.6, gush);
    const motor = v.filter('lowpass', 900, 0.8, v.hit(t + 1.1, 0.5, 0.05, 1.0));
    const m = v.osc('sawtooth', 70, t + 1.1, 1.45, motor);
    m.frequency.linearRampToValueAtTime(140, t + 1.9);
    thump(v, t + 1.95, 70, 0.14, 0.3);
    burst(v, t + 1.95, 'bandpass', 450, 1, 0.02, 0.25, 0.1, 'pink');
    v.done();
  },
  drawer(s) {
    const v = voice(s, 1, 0.12);
    const t = s.t;
    const len = rand(0.32, 0.42);
    const slide = v.filter('bandpass', 620, 1.4, v.hit(t, 0.08, 0.12, len));
    v.noise('pink', t, len + 0.05, slide);
    creak(v, t + 0.02, len, rand(380, 520), 0.05);
    thump(v, t + len, 130, 0.06, 0.25);
    burst(v, t + len, 'bandpass', 3000, 1.5, 0.001, 0.05, 0.06, 'crackle');
    v.done();
  },
  knock(s) {
    const v = voice(s, 1, 0.25);
    [0, 0.19, 0.36].forEach((d, i) => {
      const k = i === 2 ? 0.8 : 1;
      thump(v, s.t + d, 150 * rand(0.95, 1.05), 0.07, 0.4 * k);
      burst(v, s.t + d, 'bandpass', 950, 1.2, 0.001, 0.03, 0.3 * k, 'pink');
    });
    v.done();
  },
  gull(s) {
    const v = voice(s, 1, 0.4);
    gullCall(v, s.t, 0.07);
    v.done();
  },
  pigeons(s) {
    const v = voice(s, 1, 0.3);
    pigeons(v, s.t, 6 + Math.floor(Math.random() * 7), 1, v.out);
    v.done();
  },

  // ---- The open places: water ----
  stroke(s) {
    // A breaststroke pull: hands sweep out and in under the surface, a soft wet push, a trickle off the arms.
    const v = voice(s, 1, 0.12);
    const t = s.t;
    const pull = v.filter('bandpass', 500, 0.8, v.hit(t, 0.12, 0.12, 0.45));
    pull.frequency.setValueAtTime(380, t);
    pull.frequency.linearRampToValueAtTime(900, t + 0.35);
    v.noise('pink', t, 0.6, pull);
    const surge = v.filter('lowpass', 300, 0.7, v.hit(t + 0.05, 0.15, 0.1, 0.4));
    v.noise('brown', t + 0.05, 0.6, surge);
    burst(v, t + 0.3, 'highpass', 2200, 0.6, 0.03, 0.4, 0.025, 'patter');
    for (let i = 0; i < 4; i++) bubble(v, t + rand(0.1, 0.6), rand(500, 1200), rand(0.006, 0.014), rand(1.3, 1.8));
    v.done();
  },
  'swim-kick'(s) {
    const v = voice(s, 1, 0.1);
    const t = s.t;
    // A whip kick: the water churned behind her, low and round.
    const churn = v.filter('bandpass', 320, 0.9, v.hit(t, 0.06, 0.12, 0.35));
    v.noise('pink', t, 0.45, churn);
    burst(v, t + 0.06, 'bandpass', 1300, 0.7, 0.02, 0.2, 0.025, 'pink');
    for (let i = 0; i < 3; i++) bubble(v, t + rand(0.05, 0.35), rand(300, 700), rand(0.006, 0.012), rand(1.4, 2));
    v.done();
  },
  breath(s) {
    // Her mouth just over the water: a quick breath in, a little water blown off the lips.
    const v = voice(s, 1, 0.05);
    const t = s.t;
    const g = v.gain(0, v.filter('bandpass', 1250, 1.8, v.filter('highpass', 350, 0.7)));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.08);
    g.gain.linearRampToValueAtTime(0.06, t + 0.32);
    g.gain.linearRampToValueAtTime(0, t + 0.42);
    v.noise('pink', t, 0.45, g);
    burst(v, t, 'highpass', 3000, 0.6, 0.002, 0.05, 0.02, 'patter-fine');
    v.done();
  },
  roll(s) {
    // Turning over onto her back: one slow slosh along the body.
    const v = voice(s, 1, 0.12);
    const t = s.t;
    const sl = v.filter('bandpass', 450, 0.7, v.hit(t, 0.3, 0.12, 0.9));
    sl.frequency.linearRampToValueAtTime(1100, t + 0.6);
    v.noise('pink', t, 1.3, sl);
    burst(v, t + 0.4, 'highpass', 2000, 0.6, 0.1, 0.6, 0.02, 'patter');
    for (let i = 0; i < 5; i++) bubble(v, t + rand(0.2, 1), rand(400, 1100), rand(0.005, 0.012), rand(1.3, 1.9));
    v.done();
  },
  'splash-in'(s) {
    // Going in deep enough to swim: the body meets the water, a heavy slosh and a cloud of drops.
    const v = voice(s, 1, 0.18);
    const t = s.t;
    thump(v, t, 80, 0.14, 0.18, 0.6);
    burst(v, t, 'lowpass', 700, 0.7, 0.01, 0.35, 0.25, 'pink');
    const sh = burst(v, t + 0.02, 'bandpass', 1400, 0.6, 0.03, 0.6, 0.16, 'pink');
    sh.frequency.linearRampToValueAtTime(2400, t + 0.4);
    burst(v, t + 0.08, 'highpass', 2600, 0.6, 0.05, 0.9, 0.05, 'patter');
    for (let i = 0; i < 10; i++) bubble(v, t + rand(0.05, 1.1), rand(350, 1600), rand(0.006, 0.02), rand(1.3, 2.2));
    v.done();
  },

  // ---- Ice ----
  'blade-push'(s) {
    const v = voice(s, 1, 0.08);
    bladePush(v, s.t, 1, 1, v.out);
    v.done();
  },
  'blade-stop'(s) {
    // A snowplough stop: both blades turned in, scraping a fan of shavings off the ice.
    const v = voice(s, 1, 0.1);
    const t = s.t;
    const len = rand(0.55, 0.8);
    const g = v.gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.1, t + 0.06);
    g.gain.linearRampToValueAtTime(0.07, t + len * 0.6);
    g.gain.linearRampToValueAtTime(0, t + len);
    const rasp = v.filter('bandpass', 3800, 0.9, g);
    rasp.frequency.setValueAtTime(3200, t);
    rasp.frequency.linearRampToValueAtTime(4800, t + len);
    v.noise('white', t, len + 0.02, rasp);
    v.noise('crackle', t, len + 0.02, v.filter('bandpass', 2200, 1.2, v.gain(0.8, g)));
    // The judder of the edges chattering on the ice.
    const chat = v.gain(0.5, v.filter('bandpass', 1400, 2, g));
    lfo(v, t, len, rand(28, 40), 0.5, chat.gain);
    v.noise('pink', t, len + 0.02, chat);
    burst(v, t + len * 0.9, 'highpass', 4000, 0.6, 0.02, 0.3, 0.02, 'patter-fine');
    v.done();
  },
  'ice-knock'(s) {
    // Sitting down hard on the ice: a dull body thud, the hollow knock of the sheet, a short slide.
    const v = voice(s, 1, 0.2);
    const t = s.t;
    thump(v, t, 80, 0.18, 0.4, 0.6);
    thump(v, t + 0.005, 210, 0.09, 0.12, 0.8);
    ring(v, t + 0.005, rand(420, 520), [1, 1.53, 2.2, 3.1], [0.25, 0.15, 0.1, 0.06], 0.03);
    burst(v, t, 'lowpass', 500, 0.7, 0.003, 0.1, 0.25, 'pink');
    const slide = burst(v, t + 0.06, 'bandpass', 3000, 0.8, 0.03, 0.35, 0.04, 'white');
    slide.frequency.linearRampToValueAtTime(1800, t + 0.4);
    rustle(v, t + 0.04, 0.3, 1600, 0.04, 6);
    v.done();
  },
  'blade-up'(s) {
    // Getting up again: the blades scrabble for an edge, then bite.
    const v = voice(s, 1, 0.08);
    const t = s.t;
    for (let i = 0; i < 3; i++) burst(v, t + i * rand(0.12, 0.2), 'bandpass', rand(2800, 4200), 1.3, 0.01, rand(0.06, 0.12), 0.05 * (1 - i * 0.2), 'crackle');
    rustle(v, t, 0.45, 1500, 0.035, 6);
    v.done();
  },

  // ---- Desert and oasis ----
  'tyre-hiss'(s) {
    // Air let out at a valve: a thin, hard hiss that wavers as the thumb moves, about six seconds.
    const v = voice(s, 1, 0.05);
    const t = s.t;
    const len = 6;
    const g = v.gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.05);
    g.gain.setValueAtTime(0.12, t + len - 1.5);
    g.gain.linearRampToValueAtTime(0.07, t + len - 0.2);
    g.gain.linearRampToValueAtTime(0, t + len);
    const jet = v.filter('bandpass', 5600, 2.5, g);
    lfo(v, t, len, 0.7, 500, jet.frequency);
    v.noise('white', t, len, jet);
    v.noise('pink', t, len, v.filter('bandpass', 2300, 1.5, v.gain(0.25, g)));
    burst(v, t, 'bandpass', 3000, 2, 0.001, 0.02, 0.05);
    v.done();
  },
  'sand-plume'(s) {
    // A wheel spinning in soft sand: a gritty roar thrown up, then sand pattering back down.
    const v = voice(s, 1, 0.08);
    const t = s.t;
    const roar = v.filter('bandpass', 900, 0.6, v.hit(t, 0.12, 0.14, 0.9));
    roar.frequency.linearRampToValueAtTime(1600, t + 0.5);
    v.noise('pink', t, 1.1, roar);
    burst(v, t, 'bandpass', 2600, 0.7, 0.08, 0.9, 0.06, 'crackle');
    burst(v, t + 0.4, 'highpass', 2400, 0.6, 0.2, 1.4, 0.04, 'patter-fine');
    thump(v, t, 55, 0.2, 0.12, 0.6);
    v.done();
  },
  'tea-pour'(s) {
    // Tea poured from height into a small glass: the stream hisses, and the air in the glass rings
    // higher and higher as it fills; a tick of the spout on the rim at the start.
    const v = voice(s, 1, 0.1);
    const t = s.t;
    const len = rand(2.2, 2.8);
    ring(v, t, rand(2900, 3300), [1, 2.32, 4.25], [0.18, 0.09, 0.05], 0.03);
    const g = v.gain(0);
    g.gain.setValueAtTime(0, t + 0.05);
    g.gain.linearRampToValueAtTime(0.13, t + 0.2);
    g.gain.setValueAtTime(0.13, t + len - 0.25);
    g.gain.linearRampToValueAtTime(0, t + len);
    // The cavity: a narrow resonance whose pitch climbs as the glass fills (a quarter-wave tube getting shorter).
    for (const [mult, q, lv] of [[1, 9, 1], [2.9, 7, 0.35]] as const) {
      const cav = v.filter('bandpass', 420 * mult, q, v.gain(lv, g));
      cav.frequency.setValueAtTime(420 * mult, t + 0.1);
      cav.frequency.exponentialRampToValueAtTime(1500 * mult, t + len);
      v.noise('pink', t, len, cav);
    }
    // The stream itself: bright, splashy, steady.
    v.noise('white', t, len, v.filter('highpass', 3500, 0.6, v.gain(0.12, g)));
    v.noise('patter', t, len, v.filter('bandpass', 2500, 0.8, v.gain(0.25, g)));
    for (let i = 0; i < 8; i++) {
      const d = t + 0.2 + (i / 8) * (len - 0.4);
      bubble(v, d, 600 + 1600 * (i / 8) + rand(-100, 100), rand(0.004, 0.009), 1.4);
    }
    v.done();
  },
  'engine-tick'(s) {
    // A hot engine cooling after it stops: sparse metallic ticks, slowing, over a dozen seconds.
    const v = voice(s, 1, 0.1);
    let at = s.t + rand(0.5, 1.2);
    for (let i = 0; i < 10; i++) {
      ring(v, at, rand(2800, 5200), [1, 1.7], [0.02, 0.012], rand(0.015, 0.04));
      at += rand(0.4, 1.3) * (1 + i * 0.08);
    }
    v.done();
  },
  'body-creak'(s) {
    // The truck's body flexing over a crest: a groan of metal and a knock of something loose.
    const v = voice(s, 1, 0.1);
    const t = s.t;
    creak(v, t, rand(0.4, 0.7), rand(280, 420), 0.12);
    thump(v, t + rand(0.2, 0.4), 140, 0.06, 0.1);
    burst(v, t + 0.3, 'bandpass', 1900, 1.4, 0.002, 0.03, 0.05, 'crackle');
    v.done();
  },
  hoof(s) {
    // A donkey's hoof on packed earth: small, dull and quick, a scuff of dust after.
    const v = voice(s, 1, 0.08);
    const t = s.t;
    thump(v, t, rand(170, 210), 0.035, 0.18, 0.75);
    burst(v, t, 'bandpass', rand(900, 1300), 1.3, 0.0006, 0.02, 0.12);
    burst(v, t + 0.01, 'bandpass', 2600, 0.7, 0.01, 0.06, 0.03, 'crackle');
    v.done();
  },
  'cart-creak'(s) {
    const v = voice(s, 1, 0.12);
    creak(v, s.t, rand(0.3, 0.6), rand(500, 750), 0.08);
    ring(v, s.t + 0.1, rand(700, 900), [1, 2.1], [0.08, 0.04], 0.01);
    v.done();
  },
  chew(s) {
    // A donkey at its fodder: four to six slow side-to-side grinds of dry stalks, each a dull
    // knock of the jaw and a short crunch, a breath through the nose now and then.
    const v = voice(s, 1, 0.06);
    const t = s.t;
    const n = 4 + Math.floor(rand(0, 3));
    let at = t;
    for (let i = 0; i < n; i++) {
      const len = rand(0.16, 0.24);
      thump(v, at, rand(85, 110), 0.05, 0.08, 0.8);
      // The grind: crackle through a band that slides down as the teeth cross.
      const grind = v.filter('bandpass', rand(1600, 2100), 1.1, v.hit(at + 0.01, 0.02, 0.07, len));
      grind.frequency.linearRampToValueAtTime(rand(900, 1200), at + len);
      v.noise('crackle', at + 0.01, len + 0.04, grind);
      burst(v, at + len * 0.6, 'bandpass', rand(3200, 4200), 1.4, 0.002, 0.03, 0.025, 'crackle');
      at += len + rand(0.45, 0.6);
    }
    if (chance(0.5)) burst(v, at - 0.2, 'bandpass', rand(500, 700), 0.8, 0.08, 0.35, 0.05, 'pink');
    v.done();
  },
  murmur(s) {
    // Someone telling a story without words, close by and low: a hummed, half-closed run of
    // syllables (a nasal hum through soft vowels), rising into each phrase and settling at its end.
    const v = voice(s, 1, 0.2);
    const t = s.t;
    const f0 = rand(105, 125);
    let at = t;
    for (const phrase of [5 + Math.floor(rand(0, 4)), 3 + Math.floor(rand(0, 3))]) {
      for (let i = 0; i < phrase; i++) {
        const k = i / Math.max(1, phrase - 1);
        const len = rand(0.12, 0.26) * (i === phrase - 1 ? 1.8 : 1);
        const env = v.hit(at, 0.04, 0.16 * rand(0.65, 1), len);
        const [a, b] = [[480, 1100], [350, 1900], [420, 1500], [300, 2100]][Math.floor(rand(0, 4))];
        // The hum (nasal, mouth near closed) and a vowel let through more on the stressed syllables.
        const nasal = v.filter('bandpass', 260, 4, env);
        const vowel = v.filter('lowpass', 2400, 0.7, v.gain(i % 3 === 0 ? 0.6 : 0.3, env));
        const v1 = v.filter('bandpass', a, 5, vowel);
        const v2 = v.filter('bandpass', b, 7, vowel);
        const g = v.gain(0.7, nasal);
        g.connect(v1);
        g.connect(v2);
        const osc = v.osc('sawtooth', f0, at, len + 0.04, g);
        // A phrase lifts a little to the middle and falls at the close.
        const pitch = f0 * (1 + 0.12 * Math.sin(Math.PI * Math.min(1, k * 1.3)) - 0.12 * k * k);
        osc.frequency.setValueAtTime(pitch * rand(0.97, 1.04), at);
        osc.frequency.linearRampToValueAtTime(pitch * (i === phrase - 1 ? 0.86 : rand(0.94, 1.02)), at + len);
        at += len + rand(0.03, 0.1);
      }
      at += rand(0.35, 0.55);
    }
    v.done();
  },

  // ---- Town and boatyard ----
  'plane-stroke'(s) {
    // A hand plane along a plank: the iron bites, a long tearing rasp, the shaving curls off.
    const v = voice(s, 1, 0.15);
    const t = s.t;
    const len = rand(0.5, 0.7);
    const g = v.gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.04);
    g.gain.linearRampToValueAtTime(0.09, t + len * 0.8);
    g.gain.linearRampToValueAtTime(0, t + len);
    const body = v.filter('bandpass', 1700, 1.1, g);
    body.frequency.linearRampToValueAtTime(2300, t + len);
    v.noise('crackle', t, len, body);
    v.noise('pink', t, len, v.filter('bandpass', 3800, 1, v.gain(0.35, g)));
    // Chatter of the sole on the grain.
    const chat = v.gain(0.4, v.filter('bandpass', 700, 2, g));
    lfo(v, t, len, rand(45, 60), 0.4, chat.gain);
    v.noise('pink', t, len, chat);
    thump(v, t, 160, 0.04, 0.05);
    burst(v, t + len, 'bandpass', 2400, 1, 0.005, 0.05, 0.03);
    v.done();
  },
  thud(s) {
    // Something heavy set down in a boot or on boards: a dull, padded landing.
    const v = voice(s, 1, 0.15);
    const t = s.t;
    thump(v, t, 75, 0.16, 0.45, 0.55);
    burst(v, t, 'lowpass', 450, 0.7, 0.002, 0.09, 0.3, 'pink');
    burst(v, t + 0.01, 'bandpass', 1800, 1.2, 0.002, 0.05, 0.06, 'crackle');
    v.done();
  },
  scrape(s) {
    // A wooden hull pushed a step over wet sand and shells: a gritty drag that grinds to a stop.
    const v = voice(s, 1, 0.15);
    const t = s.t;
    const len = rand(0.7, 1);
    const g = v.gain(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.08);
    g.gain.linearRampToValueAtTime(0.06, t + len * 0.8);
    g.gain.linearRampToValueAtTime(0, t + len);
    const grit = v.filter('bandpass', 1500, 0.9, g);
    grit.frequency.linearRampToValueAtTime(900, t + len);
    v.noise('crackle', t, len, grit, 0.6);
    v.noise('pink', t, len, v.filter('lowpass', 500, 0.7, v.gain(0.8, g)));
    creak(v, t + 0.05, len * 0.8, rand(220, 320), 0.05);
    v.done();
  },
  plane(s) {
    SHOTS['plane-stroke'](s);
  },
  'lamp-post-ring'(s) {
    // A hollow steel lamp post struck by a hand or a ball: a clang that hums on.
    const v = voice(s, 1, 0.3);
    const t = s.t;
    burst(v, t, 'bandpass', 2500, 1.2, 0.0005, 0.015, 0.12);
    ring(v, t, rand(330, 380), [1, 2.76, 3.1, 5.4, 6.9], [1.8, 0.9, 0.8, 0.4, 0.25], 0.05);
    thump(v, t, 120, 0.06, 0.06);
    v.done();
  },
};

/**
 * One push of a blade and its glide: the rasp as the edge bites and drives, then the glide's
 * hiss falling away. The player's `blade-push` and the rink's other skaters (voices.ts) share it.
 */
export function bladePush(v: Voice, t: number, strength: number, level: number, to: AudioNode): void {
  // The bite: grainy, mid-high, with a scratchy edge.
  const bite = rand(0.09, 0.16);
  const rasp = burst(v, t, 'bandpass', rand(2400, 3200), 1.6, 0.012, bite, 0.14 * level * strength, 'crackle', to);
  rasp.frequency.linearRampToValueAtTime(rand(3800, 4600), t + bite);
  // The edge chattering as it drives: a fast flutter in the scrape.
  const chatter = v.gain(0.5, v.filter('bandpass', rand(1600, 2200), 2, v.hit(t, 0.01, 0.06 * level * strength, bite, to)));
  lfo(v, t, bite + 0.02, rand(55, 80), 0.5, chatter.gain);
  v.noise('white', t, bite + 0.02, chatter);
  // The glide: a steady thin hiss that fades as the skater slows.
  const glide = rand(0.8, 1.6) * (0.6 + 0.6 * strength);
  const g = v.gain(0, to);
  g.gain.setValueAtTime(0, t + bite * 0.5);
  g.gain.linearRampToValueAtTime(0.022 * level * (0.5 + 0.5 * strength), t + bite + 0.05);
  g.gain.setTargetAtTime(0, t + bite + 0.1, glide / 3);
  const hp = v.filter('bandpass', rand(5200, 6800), 0.9, g);
  v.noise('white', t, bite + glide + 0.2, hp);
}

/**
 * A flock of pigeons lifting off: every bird claps its wings hard for the first beats, then
 * settles into a faster, softer flutter as it climbs away. Returns how long it lasts.
 */
export function pigeons(v: Voice, t: number, birds: number, level: number, to: AudioNode): number {
  let end = 0;
  for (let b = 0; b < birds; b++) {
    const start = t + rand(0, 0.45) * (b ? 1 : 0.2);
    const p = v.pan(rand(-0.6, 0.6), to);
    const rate = rand(7.5, 10);
    const beats = 7 + Math.floor(Math.random() * 7);
    const centre = rand(1100, 1900);
    let at = start;
    for (let i = 0; i < beats; i++) {
      const k = i / beats;
      // Hard clap at take-off, then each beat softer and duller as the bird gets away.
      const lift = (i < 2 ? 1.3 : 1) * (1 - k * 0.8);
      burst(v, at, 'bandpass', centre * (1 - k * 0.25), 0.9, 0.004, 0.05, 0.11 * level * lift, 'pink', p);
      if (i < 3) burst(v, at + 0.008, 'highpass', 3000, 0.7, 0.001, 0.02, 0.05 * level * lift, 'white', p);
      at += (1 / rate) * (1 - k * 0.25) * rand(0.92, 1.08);
    }
    end = Math.max(end, at - t);
  }
  return end;
}

// A pentatonic run on felt piano: piano-1 .. piano-8.
[60, 62, 64, 67, 69, 72, 74, 76].forEach((note, i) => {
  SHOTS[`piano-${i + 1}`] = (s) => {
    const v = voice(s, 1, 0.35);
    felt(v, s.t, note, 0.2, 3.6);
    v.done();
  };
});

/** Wobble a parameter with a sine for the length of a sound. */
export function lfo(v: Voice, t: number, seconds: number, freq: number, depth: number, param: AudioParam): OscillatorNode {
  const g = v.track(v.ctx.createGain());
  g.gain.value = depth;
  g.connect(param);
  return v.osc('sine', freq, t, seconds, g);
}

/** A trapped bubble ringing as it closes: a sine that rises in pitch. */
export function bubble(v: Voice, t: number, f: number, level: number, rise: number, to: AudioNode = v.out): void {
  const o = v.osc('sine', f, t, 0.1, v.hit(t, 0.001, level, 0.07, to));
  o.frequency.exponentialRampToValueAtTime(f * rise, t + 0.07);
}

/** One woof: a gruff glottal burst through two broad formants, falling in pitch. */
function bark(v: Voice, t: number, size: number): void {
  const len = rand(0.11, 0.16) * size;
  const f0 = rand(330, 420) / size;
  const env = v.hit(t, 0.008, 0.3, len);
  const a = v.filter('bandpass', 650 / size, 3, env);
  const b = v.filter('bandpass', 1550 / size, 4, env);
  const throat = v.gain(0.7, a);
  throat.connect(b);
  const o = v.osc('sawtooth', f0, t, len + 0.05, throat);
  o.frequency.setValueAtTime(f0 * 1.35, t);
  o.frequency.exponentialRampToValueAtTime(f0 * 0.8, t + len);
  burst(v, t, 'bandpass', 1100, 0.8, 0.004, len, 0.1, 'white', env);
}

/** A herring gull's long call: a few rising-falling, rasping notes. Returns its length. */
export function gullCall(v: Voice, t: number, level: number, to: AudioNode = v.out): number {
  const n = 2 + Math.floor(Math.random() * 4);
  const base = rand(1150, 1500);
  let at = t;
  for (let i = 0; i < n; i++) {
    const len = rand(0.16, 0.28) * (i === 0 ? 1.6 : 1);
    const env = v.hit(at, 0.025, level * (1 - i * 0.12), len, to);
    const voiced = v.filter('bandpass', base * 2, 2.2, v.filter('lowpass', 4200, 0.7, env));
    const f = base * (i === 0 ? 0.55 : 0.6);
    for (const detune of [1, 1.013]) {
      const o = v.osc('sawtooth', f * detune, at, len + 0.04, voiced);
      o.frequency.setValueAtTime(f * 0.75 * detune, at);
      o.frequency.linearRampToValueAtTime(f * 1.2 * detune, at + len * 0.3);
      o.frequency.linearRampToValueAtTime(f * 0.85 * detune, at + len);
    }
    v.noise('crackle', at, len, v.filter('bandpass', base * 2.2, 1.5, v.gain(0.4, env)));
    at += len + rand(0.06, 0.16);
  }
  return at - t;
}

// Balances the shots against each other: small handling sounds up, big street sounds down.
const LEVEL: Record<string, number> = {
  tap: 5.5, touch: 3.6, glass: 3.8, page: 1.6, paper: 1.6, signal: 1.5, sent: 1.2,
  bus: 0.35, till: 0.45, brake: 0.6, choose: 0.5, door: 0.75, bell: 0.85, 'door-shut': 0.2, 'rain-open': 0.4, call: 1.2,
  'engine-start': 0.22, horn: 0.6, 'car-door': 0.35, bump: 0.8, splash: 0.9, 'stone-skip': 1.1, kick: 1, 'ball-bounce': 0.5, 'bike-bell': 0.8,
  'dog-bark': 0.5, 'dog-whine': 0.8, applause: 2, camera: 1.4, 'bell-shop': 0.8, 'desk-bell': 0.7, 'washer-start': 0.45, drawer: 0.5, knock: 0.45, gull: 1, pigeons: 1,
  stroke: 1, 'swim-kick': 1, breath: 1, roll: 1, 'splash-in': 1, 'blade-push': 3.2, 'blade-stop': 1, 'ice-knock': 1, 'blade-up': 4,
  thud: 0.8, scrape: 0.9, plane: 1, 'tyre-hiss': 1, 'sand-plume': 1, 'tea-pour': 1, 'engine-tick': 1, 'body-creak': 1, hoof: 2.5, 'cart-creak': 2.5, chew: 2, murmur: 1.6, 'plane-stroke': 1, 'lamp-post-ring': 1,
  'piano-1': 0.4, 'piano-2': 0.4, 'piano-3': 0.4, 'piano-4': 0.4, 'piano-5': 0.4, 'piano-6': 0.4, 'piano-7': 0.4, 'piano-8': 0.4,
};
const HANDLE: Record<Material, [take: number, put: number]> = {
  card: [2.6, 3.4], device: [5.2, 1.5], ceramic: [2, 1.2], glass: [2.6, 1.2], book: [2.4, 1.1], coin: [1.2, 1], metal: [1.2, 1], luggage: [1.1, 1], soft: [4.4, 1.7],
};

/** Play a named sound into the target; false (and silent) for names it does not know. */
export function oneShot(name: string, s: Target): boolean {
  const m = /^(take|put)-(.+)$/.exec(name);
  if (m) {
    const take = m[1] === 'take';
    handle({ ...s, gain: (s.gain ?? 1) * HANDLE[material(m[2])][take ? 0 : 1] }, m[2], take);
    return true;
  }
  const make = Object.prototype.hasOwnProperty.call(SHOTS, name) ? SHOTS[name] : undefined;
  if (!make) return false;
  make({ ...s, gain: (s.gain ?? 1) * (LEVEL[name] ?? 1) });
  return true;
}

export const SHOT_NAMES = Object.keys(SHOTS);

// ---- Footsteps ----

/** Grounds that have no voice of their own borrow the nearest one (none at present). */
const BORROWED: Partial<Record<StepSurface, StepSurface>> = {};

/** Heel then toe, never twice the same; faster steps are louder, brighter and tighter. */
export function footstep(ground: StepSurface, speed: number, s: Target): void {
  // Until each has a voice of its own, the new grounds borrow the nearest existing one.
  const surface = BORROWED[ground] ?? ground;
  const k = clamp((speed - 0.3) / 2.7, 0, 1);
  // Turning on the spot gives soft shuffles rather than full steps.
  const level = (0.7 + 0.7 * k) * (speed < 0.15 ? 0.55 : 1);
  const v = voice(s, level * rand(0.85, 1.1), 0.08);
  const bright = v.filter('lowpass', 1300 + 3000 * k * rand(0.8, 1.2), 0.6);
  const t = s.t;
  const gap = (0.1 - 0.045 * k) * rand(0.8, 1.2);
  const r = rand(0.88, 1.12);
  if (surface === 'wood') {
    thump(v, t, 88 * r, 0.07, 0.3, 0.55);
    burst(v, t, 'bandpass', 340 * r, 1.2, 0.002, 0.055, 0.24, 'pink', bright);
    burst(v, t + gap, 'bandpass', 950 * r, 1.4, 0.002, 0.035, 0.12 * rand(0.6, 1.2), 'pink', bright);
    if (k > 0.3) burst(v, t + gap, 'highpass', 2200, 0.7, 0.01, 0.05, 0.03 * k, 'white', bright);
    if (chance(0.11)) creak(v, t + gap * 0.5, rand(0.18, 0.32), rand(450, 900), 0.05);
  } else if (surface === 'tile') {
    thump(v, t, 115 * r, 0.04, 0.24, 0.7);
    burst(v, t, 'bandpass', 3000 * r, 2, 0.0006, 0.012, 0.22, 'white', bright);
    v.osc('sine', rand(1400, 2000), t, 0.05, v.hit(t, 0.001, 0.025, 0.04, bright));
    burst(v, t + gap * 0.8, 'bandpass', 4200 * r, 2, 0.0006, 0.01, 0.13 * rand(0.6, 1.2), 'white', bright);
    if (k > 0.4) burst(v, t + gap * 0.8, 'highpass', 3000, 0.7, 0.01, 0.06, 0.03 * k, 'white', bright);
  } else if (surface === 'stone') {
    // Dry paving: a dull heel, a little grit under the sole, the toe rolling off.
    thump(v, t, 105 * r, 0.045, 0.26, 0.65);
    burst(v, t, 'bandpass', 1900 * r, 1.4, 0.0008, 0.016, 0.16, 'white', bright);
    burst(v, t + 0.004, 'bandpass', 3400, 1, 0.003, 0.05, 0.05 + 0.04 * k, 'crackle', bright);
    burst(v, t + gap, 'bandpass', 2600 * r, 1.2, 0.002, 0.03, 0.1 * rand(0.6, 1.2), 'white', bright);
    if (k > 0.3) burst(v, t + gap, 'highpass', 2400, 0.7, 0.01, 0.07, 0.04 * k, 'white', bright);
  } else if (surface === 'grass') {
    // Soft and muffled; the blades brush the shoe a moment after it lands.
    thump(v, t, 78 * r, 0.06, 0.2, 0.7);
    burst(v, t, 'lowpass', 700, 0.7, 0.006, 0.07, 0.16, 'pink');
    burst(v, t + 0.01, 'bandpass', 2200 * r, 0.7, 0.02, 0.1 + 0.05 * k, 0.07 + 0.06 * k, 'pink', bright);
    burst(v, t + 0.015, 'highpass', 3500, 0.7, 0.01, 0.08, 0.025 + 0.03 * k, 'crackle', bright);
  } else if (surface === 'sand') {
    // Dry sand gives under the foot: no click at all, a soft sinking thud and the hush of grains
    // pushed aside, then a dry trickle as the foot lifts out.
    thump(v, t, 62 * r, 0.09, 0.045, 0.75);
    burst(v, t, 'lowpass', 420, 0.6, 0.03, 0.12, 0.04, 'pink');
    const hush = burst(v, t + 0.005, 'bandpass', 1100 * r, 0.6, 0.025, 0.12 + 0.05 * k, 0.035 + 0.025 * k, 'pink', bright);
    hush.frequency.linearRampToValueAtTime(1700 * r, t + 0.15);
    burst(v, t + 0.02, 'bandpass', 3000, 0.8, 0.03, 0.12, 0.012 + 0.01 * k, 'pink', bright);
    burst(v, t + gap * 1.4, 'bandpass', 2400, 0.8, 0.04, 0.16, 0.004 + 0.004 * k, 'patter-fine', bright);
  } else if (surface === 'snow') {
    // Cold snow squeaks and crunches: a quick run of small fractures as the sole packs it down,
    // densest in the middle of the step, and nothing bright or ringing: snow swallows the rest.
    const damp = v.filter('lowpass', 3000 + 600 * k, 0.6, v.filter('lowpass', 3600 + 600 * k, 0.6));
    thump(v, t, 70 * r, 0.08, 0.08, 0.7);
    burst(v, t, 'lowpass', 380, 0.6, 0.01, 0.08, 0.08, 'pink');
    const len = (0.13 + 0.05 * (1 - k)) * rand(0.85, 1.15);
    const grains = 14 + Math.floor(Math.random() * (8 + 10 * k));
    for (let i = 0; i < grains; i++) {
      const x = Math.pow(Math.random(), 0.8);
      const lv = (0.09 + 0.08 * k) * Math.sin(Math.PI * (0.1 + 0.85 * x)) * rand(0.4, 1);
      burst(v, t + 0.006 + x * len, 'bandpass', rand(900, 2600) * r, rand(1.5, 3), 0.0008, rand(0.006, 0.016), lv, 'white', damp);
    }
    // The packed squeak underneath it, a fraction of a second of rough tone.
    const squeak = v.filter('bandpass', rand(1100, 1500), 4, v.hit(t + 0.02, 0.03, 0.03 + 0.02 * k, len * 0.8, damp));
    v.noise('crackle', t + 0.02, len, squeak);
    burst(v, t + len, 'bandpass', 1500, 0.7, 0.01, 0.06, 0.03, 'pink', damp);
  } else if (surface === 'ice') {
    // Shoes on ice: hard and short, a hollow knock in the sheet and the sole skidding a hair.
    thump(v, t, 150 * r, 0.035, 0.16, 0.8);
    burst(v, t, 'bandpass', 2400 * r, 2.5, 0.0005, 0.01, 0.15, 'white', bright);
    // The sheet answering hollow under the heel: a short, knocking resonance (not a tone).
    burst(v, t, 'bandpass', rand(380, 470), 7, 0.001, 0.06, 0.12, 'white', bright);
    const skid = burst(v, t + 0.01, 'bandpass', 5200, 1.2, 0.01, 0.06 + 0.04 * k, 0.03 + 0.03 * k, 'white', bright);
    skid.frequency.linearRampToValueAtTime(4200, t + 0.1);
    burst(v, t + gap * 0.8, 'bandpass', 3000 * r, 2, 0.0006, 0.01, 0.08 * rand(0.6, 1.2), 'white', bright);
  } else if (surface === 'shallows') {
    // Wading: the foot breaks the surface, water rushes round the shin and falls back.
    const big = 0.6 + 0.6 * k;
    burst(v, t, 'lowpass', 600, 0.7, 0.01, 0.14, 0.16 * big, 'pink');
    const sl = burst(v, t + 0.01, 'bandpass', 900, 0.7, 0.04, 0.3 + 0.1 * k, 0.2 * big, 'pink', bright);
    sl.frequency.linearRampToValueAtTime(1800, t + 0.25);
    burst(v, t + 0.03, 'highpass', 2500, 0.6, 0.02, 0.35, 0.06 * big, 'patter', bright);
    const drops = 3 + Math.floor(Math.random() * (3 + 4 * k));
    for (let i = 0; i < drops; i++) bubble(v, t + rand(0.05, 0.45), rand(500, 1600), rand(0.008, 0.02) * big, rand(1.3, 1.9));
    thump(v, t, 70, 0.08, 0.08, 0.7);
  } else if (surface === 'salt') {
    // A crust of dry salt: it breaks with a crisp, glassy crack and crumbles under the weight.
    thump(v, t, 95 * r, 0.05, 0.1, 0.7);
    burst(v, t, 'bandpass', 3200 * r, 1.6, 0.0005, 0.018, 0.3, 'white', bright);
    const shards = 8 + Math.floor(Math.random() * (5 + 7 * k));
    for (let i = 0; i < shards; i++) {
      const d = t + Math.pow(Math.random(), 1.6) * 0.1;
      burst(v, d, 'bandpass', rand(2600, 6500), 2.5, 0.0004, rand(0.004, 0.012), rand(0.06, 0.16), 'white', bright);
    }
    burst(v, t + 0.01, 'bandpass', 2000, 0.8, 0.01, 0.12, 0.05 + 0.04 * k, 'crackle', bright);
  } else if (surface === 'gravel') {
    // Stones grinding together: a quick cluster of tiny clicks over a crunchy hiss.
    thump(v, t, 90 * r, 0.05, 0.18, 0.6);
    burst(v, t, 'bandpass', 1500 * r, 0.8, 0.004, 0.09 + 0.04 * k, 0.12 + 0.06 * k, 'crackle', bright);
    burst(v, t + 0.01, 'bandpass', 2800, 0.9, 0.01, 0.1, 0.05 + 0.04 * k, 'white', bright);
    const grains = 5 + Math.floor(Math.random() * (4 + 6 * k));
    for (let i = 0; i < grains; i++) burst(v, t + rand(0, 0.11 + gap), 'bandpass', rand(2000, 5200), 2, 0.0005, 0.008, rand(0.03, 0.09), 'white', bright);
    burst(v, t + gap * 0.9, 'bandpass', 2200, 0.8, 0.008, 0.07, 0.06 * rand(0.6, 1.2), 'crackle', bright);
  } else {
    thump(v, t, 100 * r, 0.05, 0.2, 0.6);
    burst(v, t, 'bandpass', 1500 * r, 1.1, 0.001, 0.02, 0.14);
    burst(v, t, 'lowpass', 520, 0.7, 0.002, 0.05, 0.14, 'pink');
    burst(v, t + 0.006, 'bandpass', 1900 * r, 0.7, 0.006, 0.12 + 0.06 * k, 0.16 + 0.12 * k, 'white', bright);
    burst(v, t + gap * 0.7, 'bandpass', 2800, 0.8, 0.004, 0.09, 0.06 + 0.07 * k, 'white', bright);
    const drops = 2 + Math.floor(Math.random() * (2 + 3 * k));
    for (let i = 0; i < drops; i++) {
      const d = t + rand(0.02, 0.2);
      const o = v.osc('sine', rand(1600, 3600), d, 0.025, v.hit(d, 0.001, rand(0.008, 0.025), 0.02));
      o.frequency.exponentialRampToValueAtTime(o.frequency.value * 1.4, d + 0.02);
    }
  }
  v.done();
}
