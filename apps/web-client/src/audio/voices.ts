/**
 * Layer voices: the parts an open place's bed is made of (src/audio/beds/<place>.ts).
 *
 * A bed is `bed(l, hour, beat)`; it calls any of these on its layer and hands back `beds(...)` of
 * what they return, so placed parts follow the listener:
 *
 *   export function bed(l: Layer, hour: Hour, beat: BeatId | null): Bed {
 *     return beds(
 *       wind(l, { strength: hour === 'golden' ? 0.6 : 1 }),
 *       surf(l, { line: SHORE, size: 0.8 }),
 *       fire(l, { at: { x: 72, z: 146, reach: 30 } }),
 *     );
 *   }
 *
 * Every voice takes `level` (1 is its own designed level, already balanced against the others),
 * and most take `at`: a point `{ x, z, y?, reach?, full? }` or a line `{ line: [{x, z}, …], reach? }`
 * (a shore, a channel, a road). Without `at` a part is everywhere, as wind is. Levels are set by
 * distance by hand: full inside `full` metres (default 3), silent beyond `reach` (each voice has its
 * own default). Everything is synthesised and scheduled ahead on the audio clock, so it renders
 * offline the same as live; nothing here keeps state outside the layer that plays it.
 */
import { bladePush, bubble, burst, thump } from './effects';
import type { Layer } from './layer';
import type { NoiseKind } from './noise';
import { chance, clamp, midi, pick, rand, type Voice } from './voice';

export interface Point { x: number; y: number; z: number }
export interface Spot { x: number; z: number; y?: number; reach?: number; full?: number }
export interface Line { line: readonly { x: number; z: number }[]; y?: number; reach?: number; full?: number }
export type Where = Spot | Line;

/** What a bed hands back to the mixer (the same shape as `Bed` in outdoor.ts). */
export interface BedControl { listen?(at: Point): void }

/** One running part of a bed. `level` scales it (setTargetAtTime on its gain to swell or fade it). */
export interface Part {
  level: GainNode;
  /** Placed parts follow the listener; the bed passes every listener move on (see `beds`). */
  listen?(at: Point): void;
}

export interface PartOptions {
  /** 1 is the voice's own level. */
  level?: number;
  /** Where it sounds from; left out, it is everywhere. */
  at?: Where;
}

/** Bring a bed's parts together into what the mixer listens through. Nulls are skipped. */
export function beds(...parts: (Part | null | undefined | false)[]): BedControl {
  const placed = parts.filter((p): p is Part => !!p && !!p.listen);
  return { listen(at) { for (const p of placed) p.listen!(at); } };
}

const poisson = (mean: number): number => -Math.log(1 - Math.random() * 0.999) * mean;

/** How loud a placed source is at a distance: full inside `full`, silent at `reach`, eased between. */
export function nearLevel(d: number, reach: number, full = 3): number {
  if (d <= full) return 1;
  const k = clamp(1 - (d - full) / Math.max(0.01, reach - full), 0, 1);
  return k * k;
}

/** Nearest point on a polyline, and the distance to it. */
export function nearestOn(line: readonly { x: number; z: number }[], x: number, z: number, out: { x: number; z: number; d: number }): { x: number; z: number; d: number } {
  let best = Infinity;
  if (line.length === 1) { out.x = line[0].x; out.z = line[0].z; out.d = Math.hypot(x - out.x, z - out.z); return out; }
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const b = line[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const k = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const px = a.x + dx * k;
    const pz = a.z + dz * k;
    const d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < best) { best = d; out.x = px; out.z = pz; }
  }
  out.d = Math.sqrt(best);
  return out;
}

/**
 * A place in the world for a part: a panner that follows the nearest point of the spot or line
 * and a gain set from the listener's distance. Returns the bus to feed and the listen hook.
 */
export function placed(l: Layer, at: Where, reach: number, dest: AudioNode = l.out): { bus: GainNode; listen(p: Point): void } {
  const ctx = l.ctx;
  const pan = l.track(ctx.createPanner());
  pan.panningModel = 'equalpower';
  pan.distanceModel = 'linear';
  pan.rolloffFactor = 0;
  pan.connect(dest);
  // A part heard from everywhere around (a long shore) is never pinned to one ear.
  const wide = l.gain('line' in at ? 0.45 : 0.2, dest);
  const bus = l.gain(0);
  bus.connect(pan);
  bus.connect(wide);
  const r = at.reach ?? reach;
  const full = at.full ?? 3;
  const y = at.y ?? 1;
  const near = { x: 0, z: 0, d: 0 };
  let last = -1;
  const setPos = (x: number, py: number, z: number, now: number): void => {
    if (pan.positionX) {
      pan.positionX.setTargetAtTime(x, now, 0.2);
      pan.positionY.setTargetAtTime(py, now, 0.2);
      pan.positionZ.setTargetAtTime(z, now, 0.2);
    } else pan.setPosition(x, py, z);
  };
  if (!('line' in at)) setPos(at.x, y, at.z, l.start);
  return {
    bus,
    listen(p) {
      const now = ctx.currentTime;
      if ('line' in at) {
        nearestOn(at.line, p.x, p.z, near);
        // Never closer than a few metres, so standing at the edge does not pin it to one ear.
        const k = near.d > 0.01 ? Math.max(near.d, 6) / near.d : 1;
        setPos(p.x + (near.x - p.x) * k, y, p.z + (near.z - p.z) * k, now);
      } else near.d = Math.hypot(p.x - at.x, p.z - at.z);
      const g = nearLevel(near.d, r, full);
      if (Math.abs(g - last) < 0.004) return;
      // The first move jumps there; afterwards it eases, so walking never zips.
      if (last < 0) bus.gain.setValueAtTime(g, now);
      else bus.gain.setTargetAtTime(g, now, 0.3);
      last = g;
    },
  };
}

/** The part's own output: placed if asked, otherwise straight into the layer. */
function output(l: Layer, o: PartOptions | undefined, reach: number, to?: AudioNode, cal = 1): Part {
  // `cal` brings each voice to a common loudness (measured offline, see tools/sound-check.mjs), so
  // `level: 1` means the same thing for every voice: about -40 dBFS RMS for a continuous bed at its full distance.
  const inner = (dest: AudioNode): GainNode => {
    const g = l.gain(cal, dest);
    return g;
  };
  if (o?.at) {
    const p = placed(l, o.at, reach, to);
    const level = l.gain(o.level ?? 1, inner(p.bus));
    return { level, listen: p.listen };
  }
  return { level: l.gain(o?.level ?? 1, inner(to ?? l.out)) };
}

/** A noise loop into a part (the layer's `loop`, aimed). */
function bedLoop(l: Layer, part: Part, kind: NoiseKind, level: number, chain: [BiquadFilterType, number, number][], rate = 1, wet = 0): GainNode {
  return l.loop(kind, level, chain, rate, wet, part.level);
}

/** Struck solid: sine partials, each with its own decay, into a node. */
function partials(v: Voice, t: number, f0: number, ratios: readonly number[], decays: readonly number[], level: number, to: AudioNode): void {
  ratios.forEach((r, i) => {
    const f = f0 * r;
    if (f > v.ctx.sampleRate * 0.45) return;
    v.osc('sine', f, t, decays[i] + 0.03, v.hit(t, 0.002, level / (1 + i * 0.6), decays[i], to));
  });
}

// ---------------------------------------------------------------------------------------------
// Water

/**
 * Low swell breaking on coral sand, and it breathes: each wave is heard rising for two seconds, folds
 * softly, the foam fizzes up the beach and drains back, then a lull. No shingle (that is Harbor's).
 * `size` 0.3 to 1.5; `period` the seconds between waves.
 */
export function surf(l: Layer, o?: PartOptions & { size?: number; period?: [number, number] }): Part {
  const part = output(l, o, 120, undefined, 2);
  const size = o?.size ?? 1;
  const [p0, p1] = o?.period ?? [6.5, 10];
  // The sea between waves: a low, soft wash, never a roar.
  const wash = bedLoop(l, part, 'brown', 0.03 * size, [['highpass', 45, 0.7], ['lowpass', 380, 0.6]]);
  bedLoop(l, part, 'pink', 0.006 * size, [['bandpass', 700, 0.5]]);
  l.every(rand(0.2, 2), (t) => {
    const s = size * rand(0.65, 1.1);
    const v = l.voice(t, 1, 0.12, part.level);
    const p = v.pan(rand(-0.3, 0.3));
    // In: the swell lifts; the wash under everything swells with it and the sound brightens.
    const rise = rand(1.6, 2.4);
    wash.gain.setTargetAtTime(0.05 * size * s, t, rise / 2);
    wash.gain.setTargetAtTime(0.022 * size, t + rise + 1.5, 1.6);
    const swell = v.gain(0, p);
    swell.gain.setValueAtTime(0, t);
    swell.gain.linearRampToValueAtTime(0.055 * s, t + rise);
    swell.gain.setTargetAtTime(0, t + rise + 0.1, 0.6);
    const sf = v.filter('lowpass', 300, 0.6, swell);
    sf.frequency.setValueAtTime(250, t);
    sf.frequency.exponentialRampToValueAtTime(1300, t + rise);
    sf.frequency.setTargetAtTime(500, t + rise, 0.6);
    v.noise('pink', t, rise + 3, v.filter('highpass', 70, 0.7, sf));
    // The fold: soft, a breathy spill rather than a crash.
    const fold = t + rise;
    const spill = v.gain(0, p);
    spill.gain.setValueAtTime(0, fold - 0.15);
    spill.gain.linearRampToValueAtTime(0.07 * s, fold + 0.15);
    spill.gain.setTargetAtTime(0, fold + 0.2, 0.45);
    v.noise('pink', fold - 0.15, 2, v.filter('bandpass', 1300, 0.5, spill));
    // Foam running up the sand: countless tiny bubbles, swelling in as it spreads, draining away.
    const run = rand(2.2, 3.2);
    const foam = v.gain(0, p);
    foam.gain.setValueAtTime(0, fold);
    foam.gain.linearRampToValueAtTime(0.09 * s, fold + 0.6);
    foam.gain.setTargetAtTime(0, fold + 0.8, run / 3);
    const ff = v.filter('bandpass', 4200, 0.5, foam);
    ff.frequency.setValueAtTime(5000, fold);
    ff.frequency.linearRampToValueAtTime(2800, fold + run);
    v.noise('patter-fine', fold, run + 1.5, v.filter('highpass', 1400, 0.6, ff));
    const fizz = v.gain(0, v.filter('highpass', 3000, 0.5, p));
    fizz.gain.setValueAtTime(0, fold);
    fizz.gain.linearRampToValueAtTime(0.012 * s, fold + 0.7);
    fizz.gain.setTargetAtTime(0, fold + 0.9, run / 3);
    v.noise('white', fold, run + 1.5, v.filter('lowpass', 9000, 0.5, fizz));
    // The backwash: a softer, darker trickle sliding down, a few bubbles popping.
    const back = fold + run * 0.7;
    const drain = burst(v, back, 'bandpass', 2200, 0.7, 0.5, rand(1.4, 2), 0.03 * s, 'patter', p);
    drain.frequency.linearRampToValueAtTime(1300, back + 2);
    for (let i = 0; i < 4; i++) bubble(v, back + rand(0, 1.4), rand(600, 1400), rand(0.003, 0.007) * s, 1.4, p);
    l.hold(v);
    return rand(p0, p1);
  });
  return part;
}

/** Small water against a quay, hulls and a slipway: slaps, clucks and gurgles. Placed along the edge. */
export function lapping(l: Layer, o?: PartOptions & { busy?: number }): Part {
  const part = output(l, o, 40);
  const busy = o?.busy ?? 1;
  bedLoop(l, part, 'brown', 0.03, [['lowpass', 260, 0.6]]);
  l.every(rand(0.2, 1.5), (t) => {
    const v = l.voice(t, 1, 0.2, part.level);
    const p = v.pan(rand(-0.6, 0.6));
    const big = chance(0.3);
    burst(v, t, 'bandpass', rand(500, 900), 1.2, 0.01, rand(0.08, 0.18), (big ? 0.05 : 0.025) * rand(0.6, 1), 'pink', p);
    const n = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const g = t + rand(0.02, 0.35);
      const f = rand(240, 620);
      const osc = v.osc('sine', f, g, 0.09, v.hit(g, 0.003, rand(0.006, 0.016), rand(0.04, 0.07), p));
      osc.frequency.exponentialRampToValueAtTime(f * rand(1.3, 1.8), g + 0.06);
    }
    l.hold(v);
    return poisson(1.1 / busy);
  });
  return part;
}

/**
 * An irrigation channel or a spring outflow: shallow water babbling over a lip. Mostly bubbles,
 * dozens a second, each a little rising ring, over a soft wash. Placed: a point (`at: { x, z }`)
 * or along it (`at: { line }`). `flow` 0..1.5.
 */
export function channel(l: Layer, o?: PartOptions & { flow?: number }): Part {
  const part = output(l, o, 22, undefined, 1);
  const flow = o?.flow ?? 1;
  const run = bedLoop(l, part, 'pink', 0.018 * flow, [['highpass', 300, 0.6], ['bandpass', 1200, 0.5], ['lowpass', 4000, 0.5]]);
  l.drift(run.gain, 0.012 * flow, 0.024 * flow, 1.5);
  bedLoop(l, part, 'brown', 0.012 * flow, [['highpass', 50, 0.7], ['lowpass', 300, 0.7]]);
  // The babble: bubbles caught and released by the current, in little clusters.
  l.every(rand(0, 0.1), (t) => {
    const v = l.voice(t, 1, 0.08, part.level);
    const p = v.pan(rand(-0.5, 0.5));
    const n = 2 + Math.floor(Math.random() * 5);
    const base = rand(380, 1500);
    for (let i = 0; i < n; i++) bubble(v, t + i * rand(0.015, 0.06), base * rand(0.8, 1.4), rand(0.006, 0.02) * flow, rand(1.3, 2.2), p);
    l.hold(v);
    return poisson(0.09 / flow);
  });
  return part;
}

/**
 * Ice floes on black water: the hollow knock of two floes, a grinding creak as they rub, water
 * sucking between them, and now and then a crack that sings away (the high-to-low "pew" of ice).
 */
export function floes(l: Layer, o?: PartOptions & { busy?: number }): Part {
  const part = output(l, o, 60, undefined, 2);
  const busy = o?.busy ?? 1;
  bedLoop(l, part, 'brown', 0.008, [['highpass', 45, 0.7], ['lowpass', 220, 0.6]]);
  bedLoop(l, part, 'pink', 0.003, [['bandpass', 600, 0.6]]);
  l.every(rand(0.5, 3), (t) => {
    const v = l.voice(t, 1, 0.35, part.level);
    const p = v.pan(rand(-0.8, 0.8));
    const k = Math.random();
    if (k < 0.5) {
      // Knock: a dull, hollow block; one or two bounces.
      const f = rand(150, 260);
      const n = chance(0.4) ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const at = t + i * rand(0.12, 0.25);
        const lv = (i ? 0.45 : 1) * rand(0.02, 0.045);
        thump(v, at, f * rand(0.95, 1.05), 0.12, lv, 0.85, p);
        partials(v, at, f * 2.3, [1, 1.57, 2.31], [0.08, 0.05, 0.03], lv * 0.35, p);
        burst(v, at, 'bandpass', rand(700, 1100), 1.2, 0.002, 0.05, lv * 0.6, 'pink', p);
      }
    } else if (k < 0.85) {
      // Grinding: ice rubbing ice, an irregular crunching groan through a resonance that wanders.
      const len = rand(0.7, 1.6);
      const g = v.gain(0, p);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.05, t + len * 0.3);
      g.gain.linearRampToValueAtTime(0.02, t + len * 0.7);
      g.gain.linearRampToValueAtTime(0, t + len);
      const res = v.filter('bandpass', rand(350, 550), 4, g);
      for (let i = 1; i <= 6; i++) res.frequency.linearRampToValueAtTime(rand(300, 700), t + (len * i) / 6);
      v.noise('crackle', t, len, res, rand(0.25, 0.45));
      const stick = v.gain(0.4, v.filter('bandpass', rand(900, 1300), 3, g));
      v.noise('crackle', t, len, stick, 0.6);
    } else {
      // A crack: a sharp tick, then the dispersive chirp that runs away along the ice.
      burst(v, t, 'highpass', 2500, 0.7, 0.0005, 0.02, 0.04, 'white', p);
      const chirp = v.osc('sine', rand(2600, 3400), t + 0.003, 0.4, v.hit(t + 0.003, 0.002, 0.02, 0.35, v.filter('bandpass', 1200, 0.5, p)));
      chirp.frequency.exponentialRampToValueAtTime(rand(180, 300), t + 0.35);
      thump(v, t, 90, 0.25, 0.02, 0.7, p);
    }
    // Water sucking and gulping in the gaps.
    if (chance(0.6)) {
      const g = t + rand(0.2, 0.8);
      const f = rand(200, 420);
      const osc = v.osc('sine', f, g, 0.1, v.hit(g, 0.004, 0.012, 0.07, p));
      osc.frequency.exponentialRampToValueAtTime(f * 1.7, g + 0.08);
      burst(v, g, 'bandpass', 900, 1, 0.01, 0.12, 0.012, 'pink', p);
    }
    l.hold(v);
    return poisson(2 / busy);
  });
  return part;
}

// ---------------------------------------------------------------------------------------------
// Air

/**
 * Wind: a body of air that never holds still, wandering in level and in pitch, with gusts that grow
 * out of it over a second or two and die away more slowly. Mostly low and middle: the hiss of
 * leaves and sand belongs to `palms` and the ground's own voices. `strength` 0..1.5 (a north wind
 * off the sea is about 1). `whistle` adds a thin, wandering tone in the strongest gusts (wires, a
 * rail). `gust` how much it varies (0..1).
 */
export function wind(l: Layer, o?: PartOptions & { strength?: number; gust?: number; whistle?: boolean; bright?: number }): Part {
  const part = output(l, o, 200, undefined, 1.6);
  const s = o?.strength ?? 1;
  const gust = o?.gust ?? 0.7;
  const bright = o?.bright ?? 1;
  const body = bedLoop(l, part, 'pink', 0.03 * s, [['highpass', 90, 0.7], ['bandpass', 450 * bright, 0.6], ['lowpass', 1400 * bright, 0.5]]);
  const rush = bedLoop(l, part, 'pink', 0.006 * s, [['highpass', 1100 * bright, 0.5], ['lowpass', 3400 * bright, 0.6]]);
  const low = bedLoop(l, part, 'brown', 0.01 * s, [['highpass', 40, 0.7], ['lowpass', 160, 0.6]]);
  // A broad moving resonance: the gust's "voice" as it rises and falls.
  const tone = l.filter('bandpass', 520 * bright, 1.6, part.level);
  const toneIn = l.gain(0.03 * s, tone);
  l.loop('pink', 1, [], 1, 0, toneIn);
  let whistle: GainNode | null = null;
  let whistleF: BiquadFilterNode | null = null;
  if (o?.whistle) {
    whistleF = l.filter('bandpass', 900, 28, part.level);
    whistle = l.gain(0, whistleF);
    l.loop('white', 1, [], 1, 0, whistle);
  }
  // The strength of the air: a slow random walk pulled back to its mean (0.25 a lull, 1.8 a strong gust).
  let g = 1;
  l.every(0, (t) => {
    g += (1 - g) * 0.12 + gust * 0.32 * (Math.random() * 2 - 1);
    if (chance(0.04 * gust)) g += gust * rand(0.4, 0.8);
    g = clamp(g, 0.25, 1.8);
    const k = rand(0.5, 0.9);
    body.gain.setTargetAtTime(0.03 * s * g, t, k);
    rush.gain.setTargetAtTime(0.006 * s * g * g, t, k);
    toneIn.gain.setTargetAtTime(0.03 * s * Math.pow(g, 1.3), t, k);
    low.gain.setTargetAtTime(0.01 * s * (0.5 + 0.5 * g), t, k * 2);
    tone.frequency.setTargetAtTime((280 + 360 * g) * bright, t, k);
    if (whistle && whistleF) {
      whistle.gain.setTargetAtTime(g > 1.3 ? 0.05 * s * (g - 1.3) : 0, t, k);
      whistleF.frequency.setTargetAtTime(700 + 500 * g, t, k * 2);
    }
    return rand(0.3, 0.5);
  });
  return part;
}

/**
 * Palm fronds in the wind: countless dry little frictions of leaflet on leaflet, thick in a gust and
 * thin in a lull, and now and then a frond lifting and clattering down. Never a steady hiss (that
 * would be rain). Placed at a grove (`at` with a reach of 40 m or so) or everywhere in a garden.
 */
export function palms(l: Layer, o?: PartOptions & { wind?: number }): Part {
  const part = output(l, o, 45, undefined, 5);
  const w = o?.wind ?? 1;
  const air = bedLoop(l, part, 'pink', 0.004 * w, [['bandpass', 2400, 0.7]]);
  let g = 0.6;
  l.every(0, (t) => {
    g += (0.6 - g) * 0.15 + 0.25 * (Math.random() * 2 - 1);
    g = clamp(g, 0.05, 1.3);
    air.gain.setTargetAtTime(0.004 * w * g, t, 0.6);
    return 0.4;
  });
  // The rustle: short scratchy grains, as many as the gust is strong.
  l.every(rand(0, 0.2), (t) => {
    const v = l.voice(t, 1, 0.1, part.level);
    const p = v.pan(rand(-0.7, 0.7));
    const n = 3 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const at = t + rand(0, 0.12);
      burst(v, at, 'bandpass', rand(1600, 5200), rand(0.9, 1.8), 0.002, rand(0.015, 0.06), 0.03 * w * g * rand(0.3, 1), 'pink', p);
    }
    l.hold(v);
    return rand(0.08, 0.14) / Math.max(0.15, g * w);
  });
  // A frond lifts and clatters down against the others: a dense run of dry ticks.
  l.every(rand(1, 4), (t) => {
    const v = l.voice(t, 1, 0.15, part.level);
    const p = v.pan(rand(-0.7, 0.7));
    const len = rand(0.3, 0.8);
    const n = 14 + Math.floor(Math.random() * 18);
    for (let i = 0; i < n; i++) {
      const k = i / n;
      burst(v, t + k * len + rand(0, 0.02), 'bandpass', rand(1500, 4500), rand(1, 2.5), 0.001, rand(0.008, 0.03), 0.04 * w * rand(0.4, 1) * Math.sin(Math.PI * (0.15 + k * 0.85)), 'white', p);
    }
    l.hold(v);
    return poisson(5 / w);
  });
  return part;
}

// ---------------------------------------------------------------------------------------------
// Under water (heard only with the head under: routed to the layer's `under` bus)

/**
 * A living reef under water: the dense frying crackle of snapping shrimp, a few nearer pops, and
 * a parrotfish crunching coral now and then. Silent unless the head is under water.
 */
export function reefCrackle(l: Layer, o?: PartOptions & { life?: number }): Part {
  const part = output(l, o, 60, l.under ?? undefined, 2);
  if (!l.under) part.level.gain.value = 0;
  const life = o?.life ?? 1;
  const fry = bedLoop(l, part, 'crackle', 0.05 * life, [['highpass', 2200, 0.6], ['lowpass', 12000, 0.5]], 1.3);
  l.drift(fry.gain, 0.035 * life, 0.06 * life, 3);
  bedLoop(l, part, 'crackle', 0.025 * life, [['highpass', 3500, 0.7]], 0.77);
  // Water itself, low and close: the pressure of being in it, kept well under the reef.
  bedLoop(l, part, 'brown', 0.015, [['highpass', 40, 0.7], ['lowpass', 180, 0.6]]);
  bedLoop(l, part, 'pink', 0.004, [['bandpass', 400, 0.6]]);
  // Nearer snaps, single and sharp.
  l.every(rand(0, 0.2), (t) => {
    const v = l.voice(t, 1, 0, part.level);
    burst(v, t, 'highpass', rand(2500, 6000), 0.8, 0.0003, rand(0.003, 0.008), rand(0.04, 0.12) * life, 'white', v.pan(rand(-0.9, 0.9)));
    l.hold(v);
    return poisson(0.08 / life);
  });
  // A parrotfish biting coral: a few gritty crunches in a row.
  l.every(rand(3, 9), (t) => {
    const v = l.voice(t, 1, 0, part.level);
    const p = v.pan(rand(-0.6, 0.6));
    const n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const at = t + i * rand(0.35, 0.6);
      burst(v, at, 'bandpass', rand(1400, 2600), 0.9, 0.002, rand(0.04, 0.08), 0.06, 'crackle', p);
      thump(v, at, rand(200, 320), 0.04, 0.025, 0.7, p);
    }
    l.hold(v);
    return rand(8, 20);
  });
  return part;
}

/**
 * Her own slow breathing through a snorkel, heard from inside: a hollow, tube-resonant draw, a
 * pause, a longer breath out with now and then a little water rattling in the tube. Silent unless
 * the head is under water. `pace` 1 is about 5 s a breath.
 */
export function snorkel(l: Layer, o?: PartOptions & { pace?: number }): Part {
  const part = output(l, o, 10, l.under ?? undefined, 2);
  if (!l.under) part.level.gain.value = 0;
  const pace = o?.pace ?? 1;
  // Heard through the skull and the tube: nothing bright.
  const head = l.filter('highpass', 140, 0.7, l.filter('lowpass', 2600, 0.6, part.level));
  l.every(rand(0.2, 1), (t) => {
    const v = l.voice(t, 1, 0, head);
    const tube = rand(330, 400);
    const depth = rand(0.75, 1.1);
    const breathe = (at: number, len: number, peak: number, f: number, up: number, attack: number): void => {
      for (const [mult, q, lv] of [[1, 5, 1], [2.05, 4, 0.45], [3.1, 3, 0.18]] as const) {
        const g = v.gain(0, v.filter('bandpass', f * mult, q));
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(peak * lv, at + len * attack);
        // Drawn in, the breath holds strong; let out, it tails away.
        g.gain.linearRampToValueAtTime(peak * lv * (attack < 0.2 ? 0.75 : 0.35), at + len * 0.8);
        g.gain.linearRampToValueAtTime(0, at + len);
        const src = v.noise('pink', at, len + 0.05, g);
        src.playbackRate.setValueAtTime(1, at);
        src.playbackRate.linearRampToValueAtTime(up, at + len);
      }
    };
    // In: quick, drawn hard, its pitch rising a little as the lungs fill.
    const inLen = rand(1, 1.4) / pace;
    breathe(t, inLen, 0.16 * depth, tube, 1.12, 0.1);
    // Out: slower, lower, softer.
    const o2 = t + inLen + rand(0.4, 0.9) / pace;
    const outLen = rand(1.7, 2.4) / pace;
    breathe(o2, outLen, 0.1 * depth, tube * 0.9, 0.95, 0.35);
    if (chance(0.25)) {
      // A drop of water in the tube, rattled by the breath out.
      const n = 4 + Math.floor(Math.random() * 6);
      for (let i = 0; i < n; i++) bubble(v, o2 + 0.1 + i * rand(0.04, 0.08), rand(450, 900), rand(0.01, 0.025), rand(1.2, 1.6));
    }
    l.hold(v);
    return inLen + outLen + rand(1, 2.2) / pace;
  });
  return part;
}

// ---------------------------------------------------------------------------------------------
// Fire and quiet

/**
 * A wood fire: the soft flutter of flames, a faint hiss of sap, quick crackles in clusters and the
 * odd bigger snap. Placed (`at`, default reach 25 m). `size` 0.5 (embers) to 1.5 (a big blaze).
 */
export function fire(l: Layer, o?: PartOptions & { size?: number }): Part {
  const part = output(l, o, 25, undefined, 2.2);
  const s = o?.size ?? 1;
  bedLoop(l, part, 'brown', 0.018 * s, [['highpass', 50, 0.7], ['lowpass', 220, 0.7]]);
  // The flames: a breathy flutter in the low middle that never holds still.
  const flutter = bedLoop(l, part, 'pink', 0.02 * s, [['bandpass', 380, 0.7]]);
  l.every(0, (t) => {
    flutter.gain.setTargetAtTime(0.02 * s * rand(0.35, 1.3), t, 0.04);
    return rand(0.06, 0.2);
  });
  const sap = bedLoop(l, part, 'pink', 0.002 * s, [['bandpass', 4200, 4]]);
  l.drift(sap.gain, 0, 0.003 * s, 2);
  l.every(rand(0, 0.2), (t) => {
    const v = l.voice(t, 1, 0.08, part.level);
    const p = v.pan(rand(-0.35, 0.35));
    // A cluster of crackles: very short broadband ticks with a tiny woody body.
    const n = 1 + Math.floor(Math.pow(Math.random(), 1.5) * 9);
    let at = t;
    for (let i = 0; i < n; i++) {
      const lv = rand(0.015, 0.08) * s * Math.pow(Math.random(), 0.7);
      burst(v, at, 'highpass', rand(1500, 3500), 0.6, 0.0002, rand(0.0015, 0.005), lv, 'white', p);
      burst(v, at, 'bandpass', rand(600, 1600), 2, 0.0004, rand(0.005, 0.012), lv * 0.45, 'pink', p);
      at += rand(0.006, 0.05);
    }
    if (chance(0.05)) {
      // A pocket of sap bursts: a louder snap with a short ring, embers ticking after.
      burst(v, at, 'highpass', 900, 0.6, 0.0002, 0.012, 0.12 * s, 'white', p);
      partials(v, at, rand(1800, 2600), [1, 1.7], [0.03, 0.02], 0.02 * s, p);
      for (let i = 0; i < 5; i++) burst(v, at + rand(0.05, 0.4), 'highpass', 3000, 0.7, 0.0002, 0.003, rand(0.01, 0.03) * s, 'white', p);
    }
    l.hold(v);
    return poisson(0.3 / s);
  });
  return part;
}

/**
 * The desert's quiet: almost nothing. A very low stir of air, a few grains of sand ticking, and
 * far off, now and then, one sound (a dog, a door) that shows how far the silence goes.
 * `far` turns the far sounds on (default true).
 */
export function desertQuiet(l: Layer, o?: PartOptions & { far?: boolean }): Part {
  const part = output(l, o, 400, undefined, 0.5);
  const air = bedLoop(l, part, 'pink', 0.006, [['bandpass', 300, 0.5], ['lowpass', 700, 0.6]]);
  l.drift(air.gain, 0.002, 0.009, 8);
  bedLoop(l, part, 'brown', 0.012, [['lowpass', 90, 0.6]]);
  // Sand grains: sparse, very high, very quiet.
  const grains = bedLoop(l, part, 'patter-fine', 0.004, [['highpass', 4500, 0.7]], 0.5);
  l.drift(grains.gain, 0, 0.006, 6);
  if (o?.far !== false) l.every(rand(10, 25), (t) => {
    const v = l.voice(t, 1, 0.8, part.level);
    const p = v.pan(rand(-0.9, 0.9));
    const far = v.filter('lowpass', rand(900, 1500), 0.5, p);
    if (chance(0.6)) farBark(v, t, 0.006, far);
    else thump(v, t, rand(90, 140), 0.12, 0.012, 0.7, far);
    l.hold(v);
    return rand(25, 60);
  });
  return part;
}

// ---------------------------------------------------------------------------------------------
// Town

/**
 * A city heard through snow: everything high is gone and much is quiet. A faint far hum, and
 * single soft things in it: a bus sighing past a street away, a tram's bell, a door, someone
 * calling, steps squeaking past. `busy` 0..1.5, `snowing` (default true) damps it further.
 */
export function snowCity(l: Layer, o?: PartOptions & { busy?: number; snowing?: boolean }): Part {
  const part = output(l, o, 400);
  const busy = o?.busy ?? 1;
  const damp = o?.snowing === false ? 1.6 : 1;
  const hum = bedLoop(l, part, 'brown', 0.02 * busy, [['highpass', 45, 0.7], ['lowpass', 200 * damp, 0.6]]);
  l.drift(hum.gain, 0.014 * busy, 0.026 * busy, 7);
  bedLoop(l, part, 'pink', 0.004 * busy, [['bandpass', 350 * damp, 0.6], ['lowpass', 700 * damp, 0.6]]);
  l.every(rand(1, 5), (t) => {
    const v = l.voice(t, 1, 0.45, part.level);
    const p = v.pan(rand(-0.8, 0.8));
    const far = v.filter('lowpass', 1100 * damp, 0.5, p);
    const k = Math.random();
    if (k < 0.4) {
      // A bus or a car a street away: a slow swell of engine and slush, brakes sighing.
      const len = rand(5, 9);
      const g = v.gain(0, far);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(rand(0.03, 0.06) * busy, t + len * 0.5);
      g.gain.linearRampToValueAtTime(0, t + len);
      v.noise('brown', t, len, v.filter('lowpass', 260, 0.7, g));
      v.noise('pink', t, len, v.filter('bandpass', 650, 0.7, v.gain(0.5, g)));
      const eng = v.osc('sawtooth', rand(36, 48), t, len, v.filter('lowpass', 180, 0.8, v.gain(0.6, g)));
      eng.frequency.linearRampToValueAtTime(rand(30, 40), t + len);
      if (chance(0.4)) burst(v, t + len * 0.55, 'bandpass', 900, 0.8, 0.05, 0.6, 0.015 * busy, 'pink', far);
    } else if (k < 0.55) {
      // A tram bell two streets off: two dings.
      for (let i = 0; i < 2; i++) partials(v, t + i * 0.28, rand(1250, 1350), [1, 2.76, 5.4], [0.6, 0.3, 0.1], 0.012, far);
    } else if (k < 0.75) {
      // Somebody calling out, or a laugh, blurred by the snow.
      voiceSyllables(v, t, rand(0.012, 0.022), far, chance(0.5));
    } else if (k < 0.88) {
      // A heavy door shutting somewhere.
      thump(v, t, rand(70, 90), 0.18, 0.04, 0.6, far);
      burst(v, t, 'lowpass', 500, 0.7, 0.002, 0.1, 0.03, 'pink', far);
    } else {
      // Boots squeaking past on packed snow, someone else's.
      const n = 6 + Math.floor(Math.random() * 6);
      const gap = rand(0.48, 0.6);
      for (let i = 0; i < n; i++) {
        const at = t + i * gap;
        const lv = 0.012 * Math.sin((Math.PI * (i + 0.5)) / n);
        burst(v, at, 'bandpass', rand(1200, 1700), 2.5, 0.01, 0.1, lv, 'crackle', v.filter('lowpass', 2500, 0.6, p));
        thump(v, at, 80, 0.05, lv * 0.8, 0.7, far);
      }
    }
    l.hold(v);
    return poisson(4.5 / busy);
  });
  return part;
}

/**
 * People about: talk, words and the odd laugh, never clear, several voices at once in a busy
 * place. `busy` 0..2 (2 is a crowded lane), `muffle` the brightness in Hz (lower is further or
 * behind walls), `children` the share of children's voices (0..1).
 */
export function people(l: Layer, o?: PartOptions & { busy?: number; muffle?: number; children?: number }): Part {
  const part = output(l, o, 35, undefined, 7);
  const busy = o?.busy ?? 1;
  const muffle = o?.muffle ?? 1600;
  const kids = o?.children ?? 0;
  if (busy > 1.2) {
    // Far more people than can be told apart: a faint vowel-coloured hum, under the voices.
    const bed = bedLoop(l, part, 'pink', 0.0015 * busy, [['bandpass', 550, 1.2], ['lowpass', muffle, 0.6]]);
    l.drift(bed.gain, 0.001 * busy, 0.002 * busy, 3);
  }
  l.every(rand(0, 1), (t) => {
    const v = l.voice(t, 1, 0.4, part.level);
    const out = v.filter('lowpass', muffle * rand(0.8, 1.1), 0.6, v.pan(rand(-0.85, 0.85)));
    const child = chance(kids);
    voiceSyllables(v, t, rand(0.008, 0.024), out, child ? 'child' : chance(0.5));
    l.hold(v);
    return poisson(0.8 / Math.max(0.05, busy));
  });
  return part;
}

/** Children on the ice or in a yard: shrieks of fun, calls, laughter, at a little distance. */
export function children(l: Layer, o?: PartOptions & { busy?: number }): Part {
  const part = output(l, o, 60, undefined, 4);
  const busy = o?.busy ?? 1;
  l.every(rand(0.5, 3), (t) => {
    const v = l.voice(t, 1, 0.5, part.level);
    const out = v.filter('lowpass', rand(2500, 4000), 0.6, v.pan(rand(-0.8, 0.8)));
    if (chance(0.3)) {
      // A delighted squeal: one long rising-falling vowel.
      const f0 = rand(420, 560);
      const len = rand(0.35, 0.6);
      const env = v.hit(t, 0.05, rand(0.012, 0.022), len, out);
      const f1 = v.filter('bandpass', 950, 5, env);
      const f2 = v.filter('bandpass', 2400, 7, env);
      const g = v.gain(0.8, f1);
      g.connect(f2);
      const osc = v.osc('sawtooth', f0, t, len + 0.05, g);
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.linearRampToValueAtTime(f0 * 1.35, t + len * 0.4);
      osc.frequency.linearRampToValueAtTime(f0 * 0.95, t + len);
    } else voiceSyllables(v, t, rand(0.01, 0.02), out, 'child');
    l.hold(v);
    return poisson(3 / busy);
  });
  return part;
}

/** Cars on a road nearby or a street away. `busy` 0..2, `wet` for tyres on a wet road. */
export function traffic(l: Layer, o?: PartOptions & { busy?: number; wet?: boolean; muffle?: number }): Part {
  const part = output(l, o, 120);
  const busy = o?.busy ?? 1;
  const muffle = o?.muffle ?? 1500;
  const rumble = bedLoop(l, part, 'brown', 0.035 * busy, [['lowpass', 200, 0.6]]);
  l.drift(rumble.gain, 0.02 * busy, 0.045 * busy, 8);
  if (busy > 0) l.every(rand(2, 8), (t) => {
    const len = rand(4, 7);
    const v = l.voice(t, 1, 0.2, part.level);
    const dir = chance(0.5) ? 1 : -1;
    const pan = v.pan(-0.7 * dir);
    pan.pan.linearRampToValueAtTime(0.7 * dir, t + len);
    const g = v.gain(0, v.filter('lowpass', muffle * rand(0.7, 1.1), 0.5, pan));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(rand(0.03, 0.06), t + len * 0.5);
    g.gain.linearRampToValueAtTime(0, t + len);
    v.noise('brown', t, len, v.filter('lowpass', 500, 0.7, g));
    v.noise(o?.wet ? 'white' : 'pink', t, len, v.filter('bandpass', o?.wet ? 1700 : 900, 0.6, v.gain(o?.wet ? 0.45 : 0.25, g)));
    const f = rand(36, 55);
    const eng = v.osc('sawtooth', f * 1.03, t, len, v.filter('lowpass', 240, 0.8, v.gain(0.6, g)));
    eng.frequency.linearRampToValueAtTime(f * 0.97, t + len);
    l.hold(v);
    return rand(9, 24) / busy;
  });
  return part;
}

/** A small boat's outboard far out on the water: a putter that comes and goes over half a minute. */
export function outboard(l: Layer, o?: PartOptions & { every?: [number, number] }): Part {
  const part = output(l, o, 300, undefined, 2);
  const [e0, e1] = o?.every ?? [25, 70];
  l.every(rand(2, 12), (t) => {
    const len = rand(14, 26);
    const v = l.voice(t, 1, 0.4, part.level);
    const pan = v.pan(rand(-0.8, -0.2) * (chance(0.5) ? 1 : -1));
    pan.pan.linearRampToValueAtTime(-pan.pan.value * 0.6, t + len);
    const g = v.gain(0, v.filter('lowpass', 700, 0.6, pan));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(rand(0.012, 0.022), t + len * 0.45);
    g.gain.linearRampToValueAtTime(0, t + len);
    // Two-stroke putter: a pulse train around 18 to 24 firings a second through a hull resonance.
    const f = rand(17, 24);
    const pulses = v.gain(0, v.filter('bandpass', rand(260, 360), 2.5, g));
    const pulse = v.osc('square', f, t, len, pulses);
    pulse.frequency.linearRampToValueAtTime(f * rand(0.92, 1.08), t + len);
    const motor = v.osc('sawtooth', f * 4, t, len, v.filter('lowpass', 500, 1, v.gain(0.3, g)));
    motor.frequency.linearRampToValueAtTime(f * 4 * rand(0.92, 1.08), t + len);
    pulses.gain.value = 0.9;
    v.noise('pink', t, len, v.filter('bandpass', 900, 0.6, v.gain(0.12, g)));
    l.hold(v);
    return rand(e0, e1);
  });
  return part;
}

/**
 * Church bells far over the roofs: a few slow strokes, inharmonic, with the long hum after.
 * `every` in seconds between peals.
 */
export function bells(l: Layer, o?: PartOptions & { every?: [number, number]; note?: number }): Part {
  const part = output(l, o, 600, undefined, 2);
  const [e0, e1] = o?.every ?? [40, 90];
  l.every(rand(5, 20), (t) => {
    const v = l.voice(t, 1, 0.9, part.level);
    const far = v.filter('lowpass', 2200, 0.5, v.pan(rand(-0.6, 0.6)));
    const f0 = midi(o?.note ?? 51);
    const n = 3 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      // Hum, prime, minor third, fifth, octave, upper partials: a church bell's spectrum.
      partials(v, t + i * rand(2.2, 2.6), f0, [0.5, 1, 1.19, 1.5, 2, 2.51, 2.66], [6, 4, 3, 2.5, 2, 1.2, 1], 0.012 * (1 - i * 0.04), far);
    }
    l.hold(v);
    return rand(e0, e1);
  });
  return part;
}

/** Dogs barking far off, across the roofs or the gardens. */
export function dogs(l: Layer, o?: PartOptions & { every?: [number, number] }): Part {
  const part = output(l, o, 300, undefined, 4);
  const [e0, e1] = o?.every ?? [15, 45];
  l.every(rand(1, 8), (t) => {
    const v = l.voice(t, 1, 0.7, part.level);
    const far = v.filter('lowpass', rand(1200, 2200), 0.5, v.pan(rand(-0.9, 0.9)));
    const n = 1 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) farBark(v, t + i * rand(0.35, 0.6), 0.012, far);
    l.hold(v);
    return rand(e0, e1);
  });
  return part;
}

/** Crickets after dark: a few, each pulsing its own chirp from its own side. */
export function crickets(l: Layer, o?: PartOptions & { count?: number }): Part {
  const part = output(l, o, 30, undefined, 2);
  const n = o?.count ?? 3;
  for (let i = 0; i < n; i++) {
    const pan = l.track(l.ctx.createStereoPanner());
    pan.pan.value = -0.8 + (1.6 * (i + 0.5)) / n + rand(-0.15, 0.15);
    pan.connect(part.level);
    const level = l.gain(0, pan);
    const chirps = l.gain(0.5, level);
    l.mod(chirps.gain, 0.5, 'square', rand(1.3, 2.4));
    const pulses = l.gain(0.5, chirps);
    l.mod(pulses.gain, 0.5, 'square', rand(25, 32));
    l.tone('sine', rand(4300, 5200), pulses);
    l.every(rand(0, 6), (t) => {
      level.gain.setTargetAtTime(chance(0.6) ? rand(0.004, 0.009) : 0, t, 0.6);
      return rand(4, 12);
    });
  }
  return part;
}

/**
 * Collared and laughing doves, the sound of an Egyptian morning: a soft, hollow "coo" phrase now
 * and then from the palms or a roof.
 */
export function doves(l: Layer, o?: PartOptions & { every?: [number, number] }): Part {
  const part = output(l, o, 60, undefined, 2.5);
  const [e0, e1] = o?.every ?? [6, 16];
  l.every(rand(1, 6), (t) => {
    const v = l.voice(t, 1, 0.4, part.level);
    const out = v.filter('lowpass', 1400, 0.6, v.pan(rand(-0.8, 0.8)));
    const f = rand(420, 560);
    // Laughing dove: five to seven quick bubbling notes, the middle ones higher.
    const laughing = chance(0.5);
    const notes = laughing ? 5 + Math.floor(Math.random() * 3) : 3;
    let at = t;
    for (let i = 0; i < notes; i++) {
      const len = laughing ? rand(0.12, 0.16) : i === 1 ? 0.5 : 0.28;
      const lift = laughing ? 1 + 0.12 * Math.sin((Math.PI * i) / (notes - 1)) : i === 1 ? 1.08 : 0.95;
      const env = v.hit(at, 0.04, 0.02, len, out);
      const osc = v.osc('sine', f * lift, at, len + 0.05, env);
      osc.frequency.setValueAtTime(f * lift * 0.93, at);
      osc.frequency.linearRampToValueAtTime(f * lift, at + len * 0.3);
      osc.frequency.linearRampToValueAtTime(f * lift * 0.9, at + len);
      v.osc('sine', f * lift * 2, at, len + 0.05, v.gain(0.12, env));
      at += len + (laughing ? 0.04 : 0.12);
    }
    l.hold(v);
    return rand(e0, e1);
  });
  return part;
}

/** Small birds in gardens and on wires: quick chirps and twitters, sparse. */
export function birds(l: Layer, o?: PartOptions & { busy?: number }): Part {
  const part = output(l, o, 50, undefined, 6);
  const busy = o?.busy ?? 1;
  l.every(rand(0, 2), (t) => {
    const v = l.voice(t, 1, 0.3, part.level);
    const p = v.pan(rand(-0.9, 0.9));
    const n = 1 + Math.floor(Math.random() * 5);
    const f0 = rand(3000, 5200);
    let at = t;
    for (let i = 0; i < n; i++) {
      const len = rand(0.03, 0.08);
      const osc = v.osc('sine', f0, at, len + 0.02, v.hit(at, 0.005, rand(0.004, 0.01), len, p));
      osc.frequency.setValueAtTime(f0 * rand(0.85, 1.1), at);
      osc.frequency.exponentialRampToValueAtTime(f0 * rand(0.7, 1.35), at + len);
      at += len + rand(0.03, 0.12);
    }
    l.hold(v);
    return poisson(2.5 / busy);
  });
  return part;
}

// ---------------------------------------------------------------------------------------------
// The rink

/**
 * Other skaters going round: the rasp of each push and the long hiss of the glide, coming and
 * going as they pass. Placed at the rink (`at` the rink's middle, reach about 70 m).
 */
export function bladeHiss(l: Layer, o?: PartOptions & { skaters?: number }): Part {
  const part = output(l, o, 70, undefined, 2.7);
  const n = o?.skaters ?? 10;
  // The sum of many glides farther round the rink: a fine hiss that never quite stops.
  const sheet = bedLoop(l, part, 'white', 0.003 * Math.sqrt(n), [['highpass', 3000, 0.6], ['lowpass', 7000, 0.6]]);
  l.drift(sheet.gain, 0.0015 * Math.sqrt(n), 0.0035 * Math.sqrt(n), 3);
  l.every(rand(0, 0.5), (t) => {
    const v = l.voice(t, 1, 0.15, part.level);
    const p = v.pan(rand(-0.85, 0.85));
    const near = Math.pow(Math.random(), 1.6);
    bladePush(v, t, 0.5 + 0.5 * near, 0.5 + 1 * near, v.filter('lowpass', 4000 + 5000 * near, 0.6, p));
    l.hold(v);
    return poisson(3.2 / n);
  });
  return part;
}

/**
 * A waltz from the rink's loudspeakers: an old-fashioned tune in 3/4 on accordion and bass, played
 * through small horns on poles, so it is thin, a little boxy and slightly overdriven. Placed at the
 * speakers. A, B (in A flat), A again with a second voice in thirds, then two bars' rest; about a
 * minute before it comes round. It is in the score's key (E flat), so the two never clash.
 */
export function waltz(l: Layer, o?: PartOptions & { tempo?: number }): Part {
  const part = output(l, o, 90, undefined, 0.7);
  // The speaker: no lows, no highs, a honky middle, a little overdriven.
  const ctx = l.ctx;
  const shaper = l.track(ctx.createWaveShaper());
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) { const x = (i / (curve.length - 1)) * 2 - 1; curve[i] = Math.tanh(2.2 * x) / Math.tanh(2.2); }
  shaper.curve = curve;
  const lp = l.filter('lowpass', 3800, 0.7, part.level);
  const horn = l.filter('peaking', 1700, 1.1, lp);
  horn.gain.value = 6;
  const hp = l.filter('highpass', 260, 0.8, horn);
  const drive = l.gain(4, shaper);
  shaper.connect(l.gain(0.14, hp));
  const speaker = drive;
  const beat = 60 / (o?.tempo ?? 152);
  const bars = WALTZ_A.length + WALTZ_B.length + WALTZ_A.length + 2;
  let bar = 0;
  l.every(0.5, (t) => {
    const i = bar % bars;
    bar++;
    const v = l.voice(t, 1, 0.5, speaker);
    const inB = i >= 16 && i < 32;
    const second = i >= 32;
    const k = i % 16;
    if (i >= 48) { l.hold(v); return beat * 3; }
    const [c, tune] = inB ? WALTZ_B[k] : WALTZ_A[k];
    // Oom: the bass on one, root and fifth alternating bar by bar.
    const bass = (k % 2 === 0 ? c[0] : c[2] - 12) - 12;
    squeeze(v, t, bass, beat * 0.9, 0.06, speaker, 'bass');
    // Pah, pah: the chord on two and three, short and a little lighter on three.
    for (const b of [1, 2]) for (const n of c.slice(1)) squeeze(v, t + b * beat + rand(0, 0.01), n, beat * 0.42, b === 1 ? 0.011 : 0.009, speaker, 'reed');
    for (const [at, n, len] of tune) {
      if (!n) continue;
      const when = t + at * beat + rand(-0.01, 0.015);
      squeeze(v, when, n + 12, len * beat * 0.95, 0.016, speaker, 'reed');
      if (second) squeeze(v, when, thirdBelow(n) + 12, len * beat * 0.95, 0.009, speaker, 'reed');
    }
    l.hold(v);
    return beat * 3;
  });
  return part;
}

type WaltzBar = [chord: number[], tune: [beat: number, note: number, beats: number][]];
const EB = [51, 55, 58], BB7 = [46, 50, 53, 56], EB7 = [51, 55, 58, 61], AB = [44, 48, 51], AB_M = [44, 47, 51], CM = [48, 51, 55], FM = [53, 56, 60], DB = [49, 53, 56], EB7_LOW = [51, 55, 58, 61];
/** Sixteen bars in E flat: it climbs and turns back, nothing showy. [chord, [beat, note, beats]] (note 0 = rest). */
const WALTZ_A: readonly WaltzBar[] = [
  [EB, [[0, 70, 2], [2, 67, 1]]], [EB, [[0, 63, 3]]], [BB7, [[0, 65, 1], [1, 67, 1], [2, 68, 1]]], [BB7, [[0, 70, 3]]],
  [BB7, [[0, 72, 2], [2, 70, 1]]], [BB7, [[0, 68, 1], [1, 67, 1], [2, 65, 1]]], [EB, [[0, 67, 3]]], [EB, [[0, 0, 2], [2, 70, 1]]],
  [EB7, [[0, 73, 2], [2, 72, 1]]], [AB, [[0, 72, 3]]], [AB_M, [[0, 71, 1], [1, 72, 1], [2, 75, 1]]], [EB, [[0, 70, 3]]],
  [CM, [[0, 70, 2], [2, 68, 1]]], [FM, [[0, 68, 1], [1, 67, 1], [2, 65, 1]]], [BB7, [[0, 65, 2], [2, 62, 1]]], [EB, [[0, 63, 3]]],
];
/** Sixteen bars in A flat, the waltz's middle, turning back to E flat on its last bar. */
const WALTZ_B: readonly WaltzBar[] = [
  [AB, [[0, 72, 2], [2, 68, 1]]], [AB, [[0, 75, 3]]], [EB7_LOW, [[0, 73, 1], [1, 72, 1], [2, 70, 1]]], [EB7_LOW, [[0, 70, 3]]],
  [EB7_LOW, [[0, 67, 2], [2, 70, 1]]], [EB7_LOW, [[0, 73, 1], [1, 72, 1], [2, 70, 1]]], [AB, [[0, 72, 3]]], [AB, [[0, 0, 2], [2, 68, 1]]],
  [AB, [[0, 72, 2], [2, 75, 1]]], [DB, [[0, 77, 3]]], [DB, [[0, 77, 1], [1, 75, 1], [2, 73, 1]]], [AB, [[0, 72, 3]]],
  [AB, [[0, 72, 1], [1, 70, 1], [2, 68, 1]]], [EB7_LOW, [[0, 67, 2], [2, 70, 1]]], [AB, [[0, 68, 3]]], [BB7, [[0, 70, 2], [2, 0, 1]]],
];

/** An accordion-like reed (two detuned saws, the musette beat) or a plucked bass. */
function squeeze(v: Voice, t: number, note: number, len: number, level: number, to: AudioNode, kind: 'reed' | 'bass'): void {
  const f = midi(note);
  if (kind === 'bass') {
    const env = v.hit(t, 0.01, level, len, to);
    v.osc('triangle', f, t, len + 0.05, env);
    v.osc('sine', f * 2, t, len + 0.05, v.gain(0.3, env));
    return;
  }
  const g = v.gain(0, v.filter('lowpass', Math.min(4000, f * 6), 0.7, to));
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + 0.025);
  g.gain.setValueAtTime(level * 0.85, t + Math.max(0.03, len - 0.04));
  g.gain.linearRampToValueAtTime(0, t + len + 0.03);
  for (const d of [-6, 7]) v.osc('sawtooth', f * Math.pow(2, d / 1200), t, len + 0.05, g);
}

// ---------------------------------------------------------------------------------------------
// Shared small makers

/** A few syllables of talk: a voiced buzz through moving vowel formants. `who`: true female, false male, 'child'. */
export function voiceSyllables(v: Voice, t: number, level: number, to: AudioNode, who: boolean | 'child'): void {
  const f0 = who === 'child' ? rand(260, 340) : who ? rand(190, 240) : rand(100, 135);
  const laugh = chance(0.12);
  const n = laugh ? 5 + Math.floor(Math.random() * 4) : 3 + Math.floor(Math.random() * 7);
  const lift = who === 'child' ? 1.15 : 1;
  let at = t;
  for (let i = 0; i < n; i++) {
    const len = laugh ? rand(0.08, 0.12) : rand(0.09, 0.22);
    const env = v.hit(at, 0.02, level * rand(0.6, 1), len, to);
    const [a, b] = pick([[700, 1200], [400, 2000], [550, 1700], [300, 2300], [650, 1000]]);
    const f1 = v.filter('bandpass', a * lift, 5, env);
    const f2 = v.filter('bandpass', b * lift, 7, env);
    const g = v.gain(0.8, f1);
    g.connect(f2);
    const osc = v.osc('sawtooth', f0, at, len + 0.03, g);
    const up = laugh ? 1.3 - i * 0.05 : rand(0.9, 1.15);
    osc.frequency.setValueAtTime(f0 * up, at);
    osc.frequency.linearRampToValueAtTime(f0 * up * rand(0.85, 1.05), at + len);
    at += len + (laugh ? rand(0.03, 0.06) : rand(0.02, 0.12));
  }
}

/** One far woof. */
function farBark(v: Voice, t: number, level: number, to: AudioNode): void {
  const len = rand(0.1, 0.15);
  const f0 = rand(300, 420);
  const env = v.hit(t, 0.008, level, len, to);
  const a = v.filter('bandpass', 650, 3, env);
  const b = v.filter('bandpass', 1500, 4, env);
  const throat = v.gain(0.7, a);
  throat.connect(b);
  const osc = v.osc('sawtooth', f0, t, len + 0.05, throat);
  osc.frequency.setValueAtTime(f0 * 1.3, t);
  osc.frequency.exponentialRampToValueAtTime(f0 * 0.8, t + len);
}

/** Every voice by name, for labs and checks. */
export const VOICES = { surf, lapping, channel, floes, wind, palms, reefCrackle, snorkel, fire, desertQuiet, snowCity, people, children, traffic, outboard, bells, dogs, crickets, doves, birds, bladeHiss, waltz } as const;
export type VoiceName = keyof typeof VOICES;

/** The diatonic third under a note in E flat major. */
function thirdBelow(n: number): number {
  const pcs = [3, 5, 7, 8, 10, 0, 2];
  for (const d of [3, 4]) if (pcs.includes(((n - d) % 12 + 12) % 12)) return n - d;
  return n - 3;
}
