import type { PlaceId } from '../places/place';
import type { BeatId, Hour } from '../play/beats';
import { burst, ring, rustle, thump } from './effects';
import type { Layer } from './layer';
import { bed as redsea } from './beds/redsea';
import { bed as siwa } from './beds/siwa';
import { bed as stockholm } from './beds/stockholm';
import { murmur, passing, town, type Bed } from './outdoor';
import { chance, rand, type Voice } from './voice';

/** Time to the next event of a Poisson process with the given mean gap. */
const poisson = (mean: number): number => -Math.log(1 - Math.random() * 0.999) * mean;

/** A car or bus passing at a distance: level and brightness swell and fall while it pans across. */
function pass(l: Layer, t: number, o: { seconds: number; level: number; bright: number; hiss: number; muffle: number; engine?: number; wet: number }): void {
  const v = l.voice(t, 1, o.wet);
  const d = o.seconds;
  const dir = chance(0.5) ? 1 : -1;
  const pan = v.pan(-0.8 * dir);
  pan.pan.linearRampToValueAtTime(0.8 * dir, t + d);
  const muffle = v.filter('lowpass', o.muffle, 0.5, pan);
  const shape = v.gain(0, muffle);
  const g = shape.gain;
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(o.level * 0.3, t + d * 0.3);
  g.linearRampToValueAtTime(o.level, t + d * 0.5);
  g.linearRampToValueAtTime(o.level * 0.3, t + d * 0.72);
  g.linearRampToValueAtTime(0, t + d);
  const body = v.filter('lowpass', o.bright * 0.3, 0.7, shape);
  body.frequency.setValueAtTime(o.bright * 0.3, t);
  body.frequency.linearRampToValueAtTime(o.bright, t + d * 0.5);
  body.frequency.linearRampToValueAtTime(o.bright * 0.25, t + d);
  v.noise('brown', t, d, body);
  // Tyres on a wet road: a broad hiss that peaks as the car is nearest.
  const tyres = v.filter('bandpass', 1700, 0.5, v.gain(o.hiss, shape));
  v.noise('white', t, d, tyres);
  if (o.engine) {
    const lp = v.filter('lowpass', 260, 0.8, v.gain(0.9, shape));
    for (const [type, f] of [['sawtooth', o.engine], ['square', o.engine * 2.01]] as const) {
      const osc = v.osc(type, f * 1.04, t, d, lp);
      osc.frequency.linearRampToValueAtTime(f * 0.96, t + d);
    }
  }
  l.hold(v);
}

/** One raindrop striking glass: a tiny falling ping with a tick of noise. */
function paneDrop(l: Layer, t: number, size: number, pan: number): void {
  const v = l.voice(t, 1, 0.1);
  const p = v.pan(pan);
  const f0 = rand(1800, 4400) * (1.2 - size * 0.5);
  const o = v.osc('sine', f0, t, 0.06, v.hit(t, 0.0008, 0.012 + 0.05 * size, rand(0.012, 0.035) + 0.03 * size, p));
  o.frequency.exponentialRampToValueAtTime(f0 * rand(0.55, 0.8), t + 0.04);
  burst(v, t, 'bandpass', f0 * 1.4, 2, 0.0005, 0.005, 0.01 + 0.035 * size, 'white', p);
  l.hold(v);
}

/** A drop landing in a puddle: the trapped bubble rings and rises in pitch. */
function puddleDrop(l: Layer, t: number, level: number, pan: number): void {
  const v = l.voice(t, 1, 0.2);
  const p = v.pan(pan);
  burst(v, t, 'bandpass', 2200, 0.8, 0.001, 0.03, level * 0.7, 'white', p);
  const f0 = rand(700, 1500);
  const o = v.osc('sine', f0, t + 0.004, 0.08, v.hit(t + 0.004, 0.001, level, rand(0.03, 0.06), p));
  o.frequency.exponentialRampToValueAtTime(f0 * rand(1.4, 2), t + 0.06);
  l.hold(v);
}

/** Ceramic in another part of the room: a cup on a saucer, a spoon, a stack settling. */
function crockery(l: Layer, t: number): void {
  const v = l.voice(t, 1, 0.55);
  const far = v.filter('lowpass', rand(3500, 6000), 0.5, v.pan(rand(-0.85, 0.85)));
  const level = rand(0.012, 0.03);
  const clink = (at: number, f: number, k: number, short = 1): void => ringInto(v, at, f, [0.28 * short, 0.12 * short, 0.05 * short], level * k, far);
  const kind = Math.random();
  if (kind < 0.4) clink(t, rand(2300, 3200), 1);
  else if (kind < 0.65) {
    clink(t, rand(2300, 3000), 1);
    clink(t + rand(0.07, 0.16), rand(2000, 2600), 0.6);
  } else if (kind < 0.85) {
    // A spoon stirring.
    const f = rand(3800, 4600);
    const n = 3 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) clink(t + i * rand(0.2, 0.3), f * rand(0.97, 1.03), 0.4, 0.4);
  } else {
    // A cup set down on its saucer.
    thump(v, t, 180, 0.04, level * 2.5, 0.6, far);
    clink(t + 0.01, rand(1900, 2300), 1.2, 0.6);
  }
  l.hold(v);
}

/** Modal ring routed into a given node. */
function ringInto(v: Voice, t: number, f0: number, decays: number[], level: number, to: AudioNode): void {
  const sub = v.gain(1, to);
  [1, 2.71, 5.13].forEach((r, i) => v.osc('sine', f0 * r, t, decays[i] + 0.02, v.hit(t, 0.001, level / (1 + i * 0.7), decays[i], sub)));
}

function bedroom(l: Layer): void {
  // Rain on the pane itself, then the wider rain outside heard through the glass.
  const pane = l.loop('patter-fine', 0.07, [['highpass', 1100, 0.6], ['lowpass', 7000, 0.5]], 1, 0.15);
  const pane2 = l.loop('patter', 0.03, [['bandpass', 2300, 0.6]], 0.91);
  const outside = l.loop('pink', 0.05, [['highpass', 140, 0.6], ['lowpass', 850, 0.6]]);
  l.loop('brown', 0.045, [['lowpass', 150, 0.6]]);
  l.loop('pink', 0.004, [['bandpass', 420, 0.5]]);
  l.drift(pane.gain, 0.04, 0.09, 4);
  l.drift(pane2.gain, 0.015, 0.04, 5);
  l.drift(outside.gain, 0.035, 0.065, 6);
  // Individual drops arrive in irregular clusters as gusts move across the window.
  let gust = 0.4;
  l.every(0, () => {
    gust = rand(0.15, 1);
    return rand(3, 9);
  });
  l.every(0.3, (t) => {
    const size = Math.pow(Math.random(), 2.5);
    paneDrop(l, t, size, rand(-0.9, 0.1));
    if (chance(0.04)) {
      // A rivulet lets go and runs down the glass.
      const pan = rand(-0.8, 0);
      for (let i = 1; i < 6; i++) paneDrop(l, t + i * rand(0.04, 0.09), rand(0.05, 0.3), pan);
    }
    return poisson(0.18 + 0.6 * (1 - gust));
  });
  l.every(rand(6, 16), (t) => {
    pass(l, t, { seconds: rand(5, 8), level: rand(0.05, 0.09), bright: rand(500, 800), hiss: 0.45, muffle: 1200, wet: 0.05 });
    return rand(16, 40);
  });
}

function street(l: Layer): void {
  const hit = l.loop('patter', 0.07, [['highpass', 700, 0.6], ['lowpass', 5000, 0.5]], 1, 0.1);
  const hit2 = l.loop('patter', 0.05, [['bandpass', 1800, 0.5]], 1.13);
  l.loop('patter-fine', 0.06, [['lowpass', 900, 0.6]], 0.6);
  const hiss = l.loop('pink', 0.05, [['highpass', 300, 0.6], ['lowpass', 4200, 0.5]]);
  const town = l.loop('brown', 0.05, [['lowpass', 220, 0.6]]);
  l.drift(hit.gain, 0.055, 0.09, 4);
  l.drift(hit2.gain, 0.035, 0.065, 5);
  l.drift(hiss.gain, 0.04, 0.06, 7);
  l.drift(town.gain, 0.04, 0.08, 6);
  // Water off an awning into a puddle, roughly regular, as such drips are.
  let drip = rand(0.5, 0.9);
  l.every(0.2, (t) => {
    puddleDrop(l, t, rand(0.015, 0.035), 0.45);
    if (chance(0.1)) drip = rand(0.45, 1);
    return drip * rand(0.85, 1.15);
  });
  l.every(0.5, (t) => {
    puddleDrop(l, t, rand(0.006, 0.02), rand(-0.9, 0.9));
    return poisson(0.35);
  });
  l.every(rand(1, 5), (t) => {
    pass(l, t, { seconds: rand(3, 5.5), level: rand(0.06, 0.12), bright: rand(1200, 2600), hiss: 0.8, muffle: 9000, wet: 0.15 });
    return rand(4, 13);
  });
  // The harbour: water folds against the quay wall, slaps and gurgles back.
  l.every(rand(0.5, 3), (t) => {
    const v = l.voice(t, 1, 0.25);
    const p = v.pan(rand(-0.75, -0.4));
    const swell = v.filter('bandpass', rand(260, 380), 1, v.hit(t, rand(0.8, 1.3), rand(0.07, 0.11), rand(1.6, 2.4), p));
    v.noise('pink', t, 4, swell);
    const at = t + rand(0.8, 1.2);
    burst(v, at, 'bandpass', rand(900, 1300), 0.8, 0.02, rand(0.25, 0.45), rand(0.03, 0.05), 'white', p);
    burst(v, at, 'lowpass', 500, 0.7, 0.01, 0.2, 0.05, 'pink', p);
    const gurgles = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < gurgles; i++) {
      const g = at + rand(0.1, 0.9);
      const f = rand(220, 520);
      const o = v.osc('sine', f, g, 0.08, v.hit(g, 0.002, rand(0.006, 0.014), 0.05, p));
      o.frequency.exponentialRampToValueAtTime(f * 1.6, g + 0.05);
    }
    l.hold(v);
    return rand(2.8, 6.5);
  });
  l.every(rand(8, 20), (t) => {
    if (chance(0.6)) pass(l, t, { seconds: rand(6, 9), level: rand(0.06, 0.09), bright: 450, hiss: 0.3, muffle: 1500, engine: rand(42, 52), wet: 0.3 });
    else {
      // A horn a few streets away: two detuned reeds, once or twice.
      const v = l.voice(t, 1, 0.9);
      const p = v.pan(rand(-0.7, 0.7));
      const lp = v.filter('lowpass', 1300, 0.7, p);
      const toots = chance(0.4) ? 2 : 1;
      for (let i = 0; i < toots; i++) {
        const s = t + i * 0.32;
        const len = toots === 2 ? 0.18 : rand(0.35, 0.6);
        const g = v.gain(0, lp);
        g.gain.setValueAtTime(0, s);
        g.gain.linearRampToValueAtTime(0.012, s + 0.02);
        g.gain.setValueAtTime(0.012, s + len);
        g.gain.linearRampToValueAtTime(0, s + len + 0.05);
        for (const f of [392, 493]) v.osc('sawtooth', f * rand(0.99, 1.01), s, len + 0.06, g);
      }
      l.hold(v);
    }
    return rand(22, 45);
  });
}

function cafe(l: Layer): void {
  const rain = l.loop('pink', 0.045, [['highpass', 100, 0.6], ['lowpass', 700, 0.6]]);
  l.loop('patter', 0.03, [['bandpass', 1800, 0.5], ['lowpass', 2600, 0.6]], 0.95);
  l.loop('brown', 0.035, [['lowpass', 260, 0.6]]);
  l.drift(rain.gain, 0.03, 0.055, 7);
  // The drinks fridge: mains hum and its harmonics with a slow wobble, plus compressor rumble.
  const fridge = l.gain(1);
  for (const [f, a] of [[50, 0.008], [100, 0.011], [150, 0.004], [200, 0.002]] as const) l.tone('sine', f * rand(0.998, 1.002), l.gain(a, fridge));
  l.loop('brown', 0.025, [['bandpass', 110, 3]]);
  l.drift(fridge.gain, 0.8, 1.1, 5);
  // A lamp ballast buzzing: odd harmonics of mains, high and faint, flickering a little.
  const buzz = l.gain(0.002);
  l.tone('sawtooth', 100, l.filter('bandpass', 3000, 0.8, l.filter('highpass', 1800, 0.7, buzz)));
  l.drift(buzz.gain, 0.001, 0.0028, 1.5);
  l.every(rand(0.5, 3), (t) => {
    crockery(l, t);
    return rand(2.2, 8);
  });
  l.every(rand(1, 3), (t) => {
    // Rain dripping off the awning outside, muffled by the glass.
    puddleDrop(l, t, rand(0.004, 0.01), rand(0.4, 0.8));
    return rand(0.6, 1.6);
  });
}

/** The street outside, heard through glass and a closed door. */
function muffledStreet(l: Layer, hour: Hour, glass: number): void {
  const busy = hour === 'golden' ? 1 : hour === 'night' ? 0.6 : 0.25;
  const out = l.loop('brown', 0.03 * busy * glass, [['lowpass', 260, 0.6]]);
  l.drift(out.gain, 0.02 * busy * glass, 0.04 * busy * glass, 7);
  l.every(rand(3, 10), (t) => {
    passing(l, t, rand(4, 6), 0.025 * busy * glass);
    return rand(12, 30) / busy;
  });
  l.every(rand(2, 8), (t) => {
    murmur(l, t, 0.006 * glass * busy, 500);
    return rand(6, 16) / busy;
  });
}

function bookshop(l: Layer, hour: Hour): void {
  muffledStreet(l, hour, 0.6);
  // Paper swallows the room's own tone; only a faint low air is left.
  l.loop('pink', 0.006, [['bandpass', 260, 0.6]]);
  // The wall clock: tick and tock a little apart in pitch, never quite metronomic in level.
  let tock = false;
  l.every(rand(0, 1), (t) => {
    const v = l.voice(t, 1, 0.2);
    const p = v.pan(-0.45);
    tock = !tock;
    burst(v, t, 'bandpass', tock ? 2300 : 3100, 4, 0.0005, 0.018, rand(0.01, 0.014), 'white', p);
    thump(v, t, tock ? 700 : 880, 0.012, 0.006, 0.9, p);
    l.hold(v);
    return 1;
  });
  // Someone turning a page, a book slid back onto a shelf, a floorboard.
  l.every(rand(4, 10), (t) => {
    const v = l.voice(t, 1, 0.25);
    const k = Math.random();
    if (k < 0.6) {
      const sw = burst(v, t, 'bandpass', 1400, 0.9, 0.08, 0.2, 0.014);
      sw.frequency.exponentialRampToValueAtTime(3800, t + 0.22);
      rustle(v, t, 0.25, 3000, 0.008, 5);
    } else if (k < 0.85) {
      rustle(v, t, 0.3, 1800, 0.008, 6);
      thump(v, t + 0.3, 110, 0.06, 0.03);
    } else {
      const bp = v.filter('bandpass', rand(500, 800), 6, v.hit(t, 0.12, 0.012, 0.3));
      const o = v.osc('sawtooth', 22, t, 0.45, bp);
      o.frequency.linearRampToValueAtTime(rand(30, 50), t + 0.4);
    }
    l.hold(v);
    return rand(9, 22);
  });
}

function launderette(l: Layer, hour: Hour): void {
  muffledStreet(l, hour, 0.45);
  // Tubes overhead: mains hum and a thin ballast buzz.
  const hum = l.gain(1);
  for (const [f, a] of [[100, 0.006], [200, 0.003], [300, 0.0015]] as const) l.tone('sine', f, l.gain(a, hum));
  const buzz = l.gain(0.0018);
  l.tone('sawtooth', 100, l.filter('bandpass', 3400, 0.9, l.filter('highpass', 2000, 0.7, buzz)));
  l.drift(buzz.gain, 0.001, 0.0026, 2);
  // The vending machine's compressor.
  l.loop('brown', 0.02, [['bandpass', 115, 3]]);
  l.tone('sine', 50, l.gain(0.004));
  // Two washers mid-wash: a motor under it all, and the load lifting and falling each turn.
  const motor = l.gain(0.006);
  l.tone('sawtooth', 96, l.filter('lowpass', 320, 0.8, motor));
  l.drift(motor.gain, 0.004, 0.008, 5);
  for (const [period, pan] of [[1.35, -0.5], [1.55, 0.35]] as const) {
    let turn = 0;
    l.every(rand(0, 1), (t) => {
      // Ten turns one way, a rest, then the other way.
      turn = (turn + 1) % 12;
      if (turn >= 10) return period;
      const v = l.voice(t, 1, 0.3);
      const p = v.pan(pan);
      thump(v, t, rand(62, 80), 0.12, rand(0.03, 0.05), 0.7, p);
      const slosh = burst(v, t + 0.04, 'bandpass', 380, 1, 0.08, 0.35, rand(0.012, 0.02), 'pink', p);
      slosh.frequency.linearRampToValueAtTime(rand(700, 900), t + 0.4);
      if (chance(0.15)) ring(v, t + rand(0.05, 0.3), rand(3200, 4200), [1, 2.7], [0.05, 0.02], 0.008);
      l.hold(v);
      return period * rand(0.97, 1.03);
    });
  }
  // A dryer: a steady warm roar with a soft fall each turn.
  l.loop('pink', 0.012, [['bandpass', 700, 0.6], ['lowpass', 1500, 0.6]]);
  l.every(rand(0, 1), (t) => {
    const v = l.voice(t, 1, 0.2);
    thump(v, t, 95, 0.08, rand(0.012, 0.02), 0.7, v.pan(0.7));
    l.hold(v);
    return rand(0.85, 0.95);
  });
  // Now and then a machine goes into its spin: a whine that climbs, holds and runs down.
  l.every(rand(20, 50), (t) => {
    const len = rand(20, 30);
    const v = l.voice(t, 1, 0.2);
    const p = v.pan(rand(-0.6, 0.6));
    const g = v.gain(0, v.filter('lowpass', 1400, 0.7, p));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.005, t + 8);
    g.gain.setValueAtTime(0.005, t + len - 6);
    g.gain.linearRampToValueAtTime(0, t + len);
    const o = v.osc('triangle', 180, t, len, g);
    o.frequency.setValueAtTime(180, t);
    o.frequency.linearRampToValueAtTime(760, t + 9);
    o.frequency.setValueAtTime(760, t + len - 6);
    o.frequency.linearRampToValueAtTime(150, t + len);
    const air = v.gain(0, v.filter('bandpass', 900, 0.6, p));
    air.gain.setValueAtTime(0, t);
    air.gain.linearRampToValueAtTime(0.012, t + 9);
    air.gain.setValueAtTime(0.012, t + len - 6);
    air.gain.linearRampToValueAtTime(0, t + len);
    v.noise('pink', t, len, air);
    l.hold(v);
    return rand(60, 110);
  });
}

/** `beat` tells two stretches of one hour apart (a morning and an afternoon are both 'golden'); Harbor's beds ignore it. */
type Ambience = (l: Layer, hour: Hour, beat: BeatId | null) => Bed | void;

export const AMBIENCE: Record<PlaceId, Ambience> = { bedroom, street, cafe, town, bookshop, launderette, redsea, siwa, stockholm };
