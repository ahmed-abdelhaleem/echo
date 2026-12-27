import type { Hour } from '../play/beats';
import { SHORE, SPOTS } from '../places/town-plan';
import { bubble, burst, gullCall, pigeons } from './effects';
import type { Layer } from './layer';
import { chance, clamp, pick, rand, type Voice } from './voice';

export interface Point { x: number; y: number; z: number }

/** What an ambience needs to know while it plays. */
export interface Bed {
  /** The listener moved. */
  listen?(at: Point): void;
}

const poisson = (mean: number): number => -Math.log(1 - Math.random() * 0.999) * mean;

/** Nearest point on the shore line and the distance to it (positive on land). */
export function nearestShore(x: number, z: number, out: { x: number; z: number; d: number }): { x: number; z: number; d: number } {
  let best = Infinity;
  for (let i = 1; i < SHORE.length; i++) {
    const a = SHORE[i - 1];
    const b = SHORE[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const k = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
    const px = a.x + dx * k;
    const pz = a.z + dz * k;
    const d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < best) { best = d; out.x = px; out.z = pz; }
  }
  out.d = Math.sqrt(best);
  return out;
}

/** How loud and how bright the sea is at a distance from the water's edge, in metres. */
export function seaLevel(d: number): { gain: number; bright: number } {
  const near = Math.exp(-Math.max(0, d) / 28);
  return { gain: 0.16 + 0.84 * near, bright: 500 + 5500 * near };
}

/** Level of each part of the town by the hour. */
const MOOD: Record<Hour, { gulls: number; voices: number; traffic: number; wind: number; crickets: number; bells: number; crowd: number; pigeons: number }> = {
  golden: { gulls: 1, voices: 1, traffic: 1, wind: 1, crickets: 0, bells: 1, crowd: 1, pigeons: 1 },
  night: { gulls: 0.15, voices: 0.55, traffic: 0.6, wind: 0.8, crickets: 0.45, bells: 0.8, crowd: 0.7, pigeons: 0 },
  late: { gulls: 0, voices: 0.12, traffic: 0.2, wind: 0.7, crickets: 1, bells: 0.6, crowd: 0, pigeons: 0 },
};

/** The fountain in the market square (its basin, a little above the paving). */
export const FOUNTAIN_SOUND = { x: SPOTS.fountain.x, y: 0.8, z: SPOTS.fountain.z + 4, reach: 25 };
/** People round the market stalls. */
export const STALLS_SOUND = { x: SPOTS.stalls.x, y: 1.5, z: SPOTS.stalls.z, reach: 42 };

/** How loud a placed source is at a distance: full when close, gone at `reach`, eased between. */
export function nearLevel(d: number, reach: number, full = 3): number {
  if (d <= full) return 1;
  const k = clamp(1 - (d - full) / (reach - full), 0, 1);
  return k * k;
}

/** A sound source fixed in the town: panned from where it is, its level set from the listener's distance. */
interface Spot { bus: GainNode; reach: number; x: number; z: number; last: number }

function spot(l: Layer, at: { x: number; y: number; z: number; reach: number }): Spot {
  const p = l.track(l.ctx.createPanner());
  p.panningModel = 'equalpower';
  // Direction only; the level is set by hand so it really is silent beyond the reach.
  p.distanceModel = 'linear';
  p.rolloffFactor = 0;
  if (p.positionX) { p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z; } else p.setPosition(at.x, at.y, at.z);
  p.connect(l.out);
  return { bus: l.gain(0, p), reach: at.reach, x: at.x, z: at.z, last: -1 };
}

function near(s: Spot, at: Point, now: number): void {
  const g = nearLevel(Math.hypot(at.x - s.x, at.z - s.z), s.reach);
  if (Math.abs(g - s.last) < 0.004) return;
  s.last = g;
  s.bus.gain.setTargetAtTime(g, now, 0.25);
}

/** Harbor in the open: the sea placed where the shore is, and the life of the town around. */
export function town(l: Layer, hour: Hour): Bed {
  const mood = MOOD[hour];
  const ctx = l.ctx;
  // ---- The sea: one bus, panned to the nearest shore and opened up as you come close.
  const panner = l.track(ctx.createPanner());
  panner.panningModel = 'equalpower';
  panner.distanceModel = 'linear';
  panner.rolloffFactor = 0;
  panner.connect(l.out);
  const sea = l.gain(0.5, panner);
  // Some of it is everywhere, so it never jumps from ear to ear.
  sea.connect(l.gain(0.45));
  const tone = l.filter('lowpass', 2000, 0.5, sea);
  const into = l.gain(1, tone);
  const wash = l.loop('brown', 0.16, [['lowpass', 420, 0.6]]);
  wash.disconnect();
  wash.connect(into);
  const hiss = l.loop('pink', 0.05, [['bandpass', 1400, 0.5]]);
  hiss.disconnect();
  hiss.connect(into);
  l.drift(hiss.gain, 0.03, 0.07, 5);
  l.every(rand(0.5, 3), (t) => {
    // A wave: the swell builds, folds over, and the backwash drags through the shingle.
    const v = l.voice(t, 1, 0.2);
    const p = v.pan(rand(-0.4, 0.4), into);
    const size = rand(0.6, 1);
    const swell = v.filter('bandpass', rand(250, 380), 0.8, v.hit(t, rand(1, 1.6), 0.12 * size, rand(1.4, 2), p));
    v.noise('pink', t, 3.6, swell);
    const crash = t + rand(1.1, 1.5);
    const fall = burst(v, crash, 'highpass', rand(900, 1400), 0.6, 0.05, rand(1.2, 1.8), 0.07 * size, 'white', p);
    fall.frequency.setTargetAtTime(500, crash + 0.2, 0.6);
    burst(v, crash, 'lowpass', 500, 0.7, 0.03, 0.8, 0.09 * size, 'pink', p);
    const drag = burst(v, crash + rand(1, 1.4), 'bandpass', 3200, 0.8, 0.5, 1.4, 0.035 * size, 'crackle', p);
    drag.frequency.linearRampToValueAtTime(1800, crash + 3);
    for (let i = 0; i < 3; i++) bubble(v, crash + rand(0.3, 1.6), rand(400, 900), rand(0.004, 0.01), 1.5, p);
    l.hold(v);
    return rand(5, 9);
  });

  // ---- The town behind: a low rumble, cars now and then.
  const rumble = l.loop('brown', 0.05 * mood.traffic, [['lowpass', 200, 0.6]]);
  l.drift(rumble.gain, 0.03 * mood.traffic, 0.06 * mood.traffic, 8);
  if (mood.traffic > 0.3) l.every(rand(4, 12), (t) => {
    passing(l, t, rand(4, 7), rand(0.03, 0.06) * mood.traffic);
    return rand(10, 26) / mood.traffic;
  });

  // ---- Wind moving through the trees and round the houses, in gusts.
  const wind = l.loop('pink', 0.02 * mood.wind, [['bandpass', 600, 0.5], ['lowpass', 1800, 0.6]]);
  const leaves = l.loop('patter-fine', 0.012 * mood.wind, [['highpass', 2500, 0.6], ['lowpass', 8000, 0.5]], 0.7);
  l.every(0, (t) => {
    const g = rand(0.3, 1);
    wind.gain.setTargetAtTime(0.028 * mood.wind * g, t, 1.4);
    leaves.gain.setTargetAtTime(0.02 * mood.wind * g * g, t, 1.1);
    return rand(3, 8);
  });

  // ---- Gulls over the harbour.
  if (mood.gulls > 0) l.every(rand(2, 8), (t) => {
    const v = l.voice(t, 1, 0.6);
    const far = v.filter('lowpass', rand(2500, 6000), 0.5, v.pan(rand(-0.9, 0.9)));
    const len = gullCall(v, t, rand(0.012, 0.035), far);
    if (chance(0.3)) gullCall(v, t + len + rand(0.2, 1), rand(0.008, 0.02), far);
    l.hold(v);
    return rand(6, 18) / mood.gulls;
  });

  // ---- People somewhere along the street: a word, a laugh, never quite clear.
  if (mood.voices > 0) l.every(rand(1, 4), (t) => {
    murmur(l, t, rand(0.006, 0.014) * Math.sqrt(mood.voices));
    return poisson(4 / mood.voices);
  });

  // ---- Rigging and a bell buoy in the harbour.
  l.every(rand(3, 10), (t) => {
    const v = l.voice(t, 1, 0.5);
    const far = v.filter('lowpass', 5000, 0.5, v.pan(rand(-0.7, 0.7)));
    const sub = v.gain(1, far);
    if (chance(0.3)) {
      const f0 = rand(620, 700);
      [0, rand(0.9, 1.4)].forEach((d, i) => ringTo(v, t + d, f0, [1, 2.4, 3.9, 5.5], [3.5, 1.8, 0.9, 0.5], 0.012 * mood.bells * (1 - i * 0.4), sub));
    } else {
      // Halyards ticking against an aluminium mast.
      const f0 = rand(1800, 2600);
      const n = 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) ringTo(v, t + i * rand(0.25, 0.6), f0 * rand(0.98, 1.02), [1, 2.9, 5.1], [0.35, 0.15, 0.07], 0.006 * mood.bells, sub);
    }
    l.hold(v);
    return rand(7, 20);
  });

  // ---- Crickets in the gardens after dark: each a carrier pulsed in short chirps.
  if (mood.crickets > 0) for (let i = 0; i < 3; i++) {
    const pan = l.track(ctx.createStereoPanner());
    pan.pan.value = [-0.7, 0.3, 0.8][i];
    pan.connect(l.out);
    const level = l.gain(0, pan);
    // Pulses at about 30 a second, gated by a slower beat into chirps.
    const chirps = l.gain(0.5, level);
    l.mod(chirps.gain, 0.5, 'square', [1.7, 2.3, 1.4][i]);
    const pulses = l.gain(0.5, chirps);
    l.mod(pulses.gain, 0.5, 'square', [28, 31, 26][i]);
    l.tone('sine', [4400, 4750, 5100][i], pulses);
    l.every(rand(0, 6), (t) => {
      level.gain.setTargetAtTime(chance(0.75) ? rand(0.004, 0.009) * mood.crickets : 0, t, 0.6);
      return rand(4, 12);
    });
  }

  // ---- The fountain: water falling into the basin, splashy up close, gone by 25 m.
  const fountain = spot(l, FOUNTAIN_SOUND);
  const fall = l.loop('pink', 0.11, [['highpass', 500, 0.5], ['lowpass', 5200, 0.5]]);
  fall.disconnect();
  fall.connect(fountain.bus);
  l.drift(fall.gain, 0.09, 0.13, 2);
  const drops = l.loop('patter', 0.11, [['highpass', 1500, 0.6]]);
  drops.disconnect();
  drops.connect(fountain.bus);
  const pool = l.loop('brown', 0.1, [['lowpass', 380, 0.7]]);
  pool.disconnect();
  pool.connect(fountain.bus);
  // Now and then a gust throws a sheet of water over the rim.
  l.every(rand(1, 4), (t) => {
    const v = l.voice(t, 1, 0.1, fountain.bus);
    burst(v, t, 'bandpass', rand(1800, 3200), 0.7, rand(0.03, 0.08), rand(0.25, 0.5), rand(0.035, 0.07), 'pink');
    for (let i = 0; i < 3; i++) bubble(v, t + rand(0, 0.4), rand(600, 1400), rand(0.004, 0.009), 1.6);
    l.hold(v);
    return rand(1.5, 5);
  });

  // ---- The market: people at the stalls in the light and the early evening, and pigeons off the paving.
  const square = spot(l, STALLS_SOUND);
  if (mood.crowd > 0) l.every(rand(0, 1), (t) => {
    murmur(l, t, rand(0.02, 0.04) * mood.crowd, rand(1300, 2000), square.bus);
    return poisson(0.6 / mood.crowd);
  });
  if (mood.pigeons > 0) l.every(rand(20, 50), (t) => {
    const v = l.voice(t, 1, 0.3, square.bus);
    pigeons(v, t, 5 + Math.floor(Math.random() * 8), rand(0.6, 1), v.out);
    l.hold(v);
    return rand(45, 110);
  });

  const shore = { x: 0, z: 0, d: 0 };
  let last = -1;
  return {
    listen(at) {
      near(fountain, at, ctx.currentTime);
      near(square, at, ctx.currentTime);
      nearestShore(at.x, at.z, shore);
      const s = seaLevel(shore.d);
      const now = ctx.currentTime;
      // Never closer than a few metres, so standing at the edge does not pin it to one ear.
      const k = shore.d > 0.01 ? Math.max(shore.d, 6) / shore.d : 1;
      const px = at.x + (shore.x - at.x) * k;
      const pz = at.z + (shore.z - at.z) * k;
      if (panner.positionX) {
        panner.positionX.setTargetAtTime(px, now, 0.3);
        panner.positionY.setTargetAtTime(at.y, now, 0.3);
        panner.positionZ.setTargetAtTime(pz, now, 0.3);
      } else panner.setPosition(px, at.y, pz);
      if (Math.abs(s.gain - last) > 0.005) {
        last = s.gain;
        sea.gain.setTargetAtTime(0.5 * s.gain, now, 0.4);
        tone.frequency.setTargetAtTime(s.bright, now, 0.4);
      }
    },
  };
}

function ringTo(v: Voice, t: number, f0: number, ratios: number[], decays: number[], level: number, to: AudioNode): void {
  ratios.forEach((r, i) => v.osc('sine', f0 * r, t, decays[i] + 0.02, v.hit(t, 0.002, level / (1 + i * 0.6), decays[i], to)));
}

/** A car going by a street or two away, dry road. */
export function passing(l: Layer, t: number, seconds: number, level: number): void {
  const v = l.voice(t, 1, 0.2);
  const dir = chance(0.5) ? 1 : -1;
  const pan = v.pan(-0.7 * dir);
  pan.pan.linearRampToValueAtTime(0.7 * dir, t + seconds);
  const g = v.gain(0, v.filter('lowpass', rand(900, 1600), 0.5, pan));
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + seconds * 0.5);
  g.gain.linearRampToValueAtTime(0, t + seconds);
  v.noise('brown', t, seconds, v.filter('lowpass', 500, 0.7, g));
  v.noise('pink', t, seconds, v.filter('bandpass', 900, 0.6, v.gain(0.25, g)));
  const engine = v.filter('lowpass', 240, 0.8, v.gain(0.6, g));
  const f = rand(38, 55);
  const o = v.osc('sawtooth', f * 1.03, t, seconds, engine);
  o.frequency.linearRampToValueAtTime(f * 0.97, t + seconds);
  l.hold(v);
}

/** A few syllables of someone talking at a distance: a voiced buzz through moving vowel formants. */
export function murmur(l: Layer, t: number, level: number, muffle = 1400, to: AudioNode = l.out): void {
  const v = l.voice(t, 1, 0.5, to);
  const out = v.filter('lowpass', muffle, 0.6, v.pan(rand(-0.85, 0.85)));
  const female = chance(0.5);
  const f0 = female ? rand(190, 240) : rand(100, 135);
  const laugh = chance(0.12);
  const n = laugh ? 5 + Math.floor(Math.random() * 4) : 3 + Math.floor(Math.random() * 7);
  let at = t;
  for (let i = 0; i < n; i++) {
    const len = laugh ? rand(0.08, 0.12) : rand(0.09, 0.22);
    const env = v.hit(at, 0.02, level * rand(0.6, 1), len, out);
    const [a, b] = pick([[700, 1200], [400, 2000], [550, 1700], [300, 2300], [650, 1000]]);
    const f1 = v.filter('bandpass', a, 5, env);
    const f2 = v.filter('bandpass', b, 7, env);
    const g = v.gain(0.8, f1);
    g.connect(f2);
    const o = v.osc('sawtooth', f0, at, len + 0.03, g);
    const lift = laugh ? 1.3 - i * 0.05 : rand(0.9, 1.15);
    o.frequency.setValueAtTime(f0 * lift, at);
    o.frequency.linearRampToValueAtTime(f0 * lift * rand(0.85, 1.05), at + len);
    at += len + (laugh ? rand(0.03, 0.06) : rand(0.02, 0.12));
  }
  l.hold(v);
}
