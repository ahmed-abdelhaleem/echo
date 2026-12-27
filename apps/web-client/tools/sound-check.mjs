/**
 * Measure the synthesised sound offline: every ambience (the town at each hour, the bookshop and the
 * launderette too), the music beds, footsteps on every surface, every one-shot in SHOT_NAMES, the
 * car's engine, the bicycle, the busker's guitar, and the placed town sources (fountain, market).
 * Town music after dark must sit at least 9 dB under its ambience.
 * Prints peak, RMS and spectral centroid for each and fails (exit 1) on clipping, silence, NaN,
 * leaked voices, ambience louder than one-shots, or music louder than ambience.
 * Also drives the live Sound class through unlock / pause / ambience(null) and a missing AudioContext.
 *
 * The open places: the nine place-hours (each stretch's bed, heard at its spawn) and their scores, every
 * layer voice of src/audio/voices.ts on its own, the new footsteps, the open places' one-shots, the diesel,
 * and the world under water (muffle). A bed still the engine's placeholder is measured and marked
 * "placeholder", and is not failed for being quiet or for its music; a bed that throws fails.
 * Character checks, each a number: snow steps are damped (little above 6 kHz) and crunchy (many
 * fractures), skate pushes hiss high, the surf breathes (its level swells), the fire crackles (peaks
 * far over its body), tea rises in pitch as the glass fills, the diesel clatters at idle.
 * Usage: node tools/sound-check.mjs [seconds=8]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { open } from './browser.mjs';

const seconds = Number(process.argv[2] ?? 8);

// Every name the game asks for: s.sound('x'), sound: 'x', play('x'), plus take-/put- of every holdable item.
function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
}
const used = new Set();
for (const file of walk('src')) {
  if (file.includes('/audio/')) continue;
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/(?:\.sound\(|sound:\s*|sound\.play\()'([a-z][a-z0-9-]*)'/g)) used.add(m[1]);
}
const items = ['photograph', 'phone', 'mug', 'sketchbook', 'umbrella', 'suitcase'];
const named = ['cloth', 'glass', 'touch', 'tap', 'sent', 'door', 'choose', 'page', 'bus', 'brake', 'bell', 'coin', 'paper', 'signal', 'till'];
const shots = [...new Set([...items.flatMap((i) => [`take-${i}`, `put-${i}`]), ...named, ...used])];

// The open places' stretches and where each begins (design 1.1, 2.1, 3.1): the bed is heard from there.
const STRETCHES = [
  ['redsea', 'sea-morning', 'golden', -60, -115.8], ['redsea', 'sea-afternoon', 'golden', 60, 74], ['redsea', 'sea-night', 'night', 26, -108],
  ['siwa', 'siwa-morning', 'golden', 76, -4.6], ['siwa', 'siwa-afternoon', 'golden', 68.5, -9], ['siwa', 'siwa-night', 'late', 72, 146],
  ['stockholm', 'sth-day', 'golden', 48.3, 60], ['stockholm', 'sth-blue', 'night', -8, -12], ['stockholm', 'sth-night', 'late', -40, 162],
];
// A bed is still the engine's placeholder until its builder writes it.
const placeholder = {};
for (const id of ['redsea', 'siwa', 'stockholm']) {
  let text = '';
  try { text = readFileSync(`src/audio/beds/${id}.ts`, 'utf8'); } catch { text = ''; }
  placeholder[id] = /Placeholder until the place has its own sound/.test(text);
}
// One-shots that ring on for a long time are given room to finish.
const LONG = { bus: 6, applause: 6, 'tyre-hiss': 8, 'engine-tick': 18, 'tea-pour': 4.5, 'lamp-post-ring': 4, 'splash-in': 4, roll: 4, chew: 5, murmur: 5 };

const { browser, page, errors } = await open('/');
const result = await page.evaluate(async ({ seconds, shots, STRETCHES, LONG }) => {
  const { Mixer } = await import('/src/audio/mixer.ts');
  const { VOICES } = await import('/src/audio/voices.ts');
  const { starterBed } = await import('/src/audio/starters.ts');
  const { SHOT_NAMES } = await import('/src/audio/effects.ts');
  shots = [...new Set([...shots, ...SHOT_NAMES])];
  const { Sound } = await import('/src/audio/sound.ts');
  const rate = 44100;

  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const a = (-2 * Math.PI) / len;
      for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(a * k), wi = Math.sin(a * k);
        const xr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const xi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k + len / 2] = re[i + k] - xr; im[i + k + len / 2] = im[i + k] - xi;
        re[i + k] += xr; im[i + k] += xi;
      }
    }
  }

  function measure(buf, from = 0) {
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    let peak = 0, sum = 0, nan = 0, eL = 0, eR = 0;
    const start = Math.floor(from * rate);
    const mono = new Float32Array(L.length);
    for (let i = 0; i < L.length; i++) {
      if (!Number.isFinite(L[i]) || !Number.isFinite(R[i])) { nan++; continue; }
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      mono[i] = (L[i] + R[i]) / 2;
      if (i >= start) { sum += mono[i] * mono[i]; eL += L[i] * L[i]; eR += R[i] * R[i]; }
    }
    const rms = Math.sqrt(sum / Math.max(1, L.length - start));
    // Energy-weighted spectral centroid over 2048-sample frames.
    const N = 2048;
    let num = 0, den = 0;
    for (let off = start; off + N <= mono.length; off += N) {
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = mono[off + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      fft(re, im);
      for (let k = 1; k < N / 2; k++) { const m = Math.hypot(re[k], im[k]); num += m * (k * rate) / N; den += m; }
    }
    return { peak, rms, centroid: den > 0 ? num / den : 0, nan, balance: eR / Math.max(1e-12, eL + eR), ...shape(mono, start) };
  }

  /** Share of spectral magnitude above 6 kHz and in 1 to 3 kHz; spread of the 0.25 s level (p90 - p10, dB); crest (peak over rms, dB). */
  function shape(mono, start) {
    const N = 2048;
    let all = 0, high = 0, mid = 0;
    for (let off = start; off + N <= mono.length; off += N) {
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = mono[off + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      fft(re, im);
      for (let k = 1; k < N / 2; k++) {
        const m = Math.hypot(re[k], im[k]); const f = (k * rate) / N;
        all += m; if (f > 6000) high += m; if (f >= 1000 && f <= 3000) mid += m;
      }
    }
    const W = Math.floor(rate * 0.25), lv = [];
    let pk = 0, sum = 0, n = 0;
    for (let off = start; off + W <= mono.length; off += W) {
      let e = 0;
      for (let i = 0; i < W; i++) { e += mono[off + i] ** 2; pk = Math.max(pk, Math.abs(mono[off + i])); }
      sum += e; n += W;
      if (e > 0) lv.push(10 * Math.log10(e / W));
    }
    lv.sort((a, b) => a - b);
    const spread = lv.length > 4 ? lv[Math.floor(lv.length * 0.9)] - lv[Math.floor(lv.length * 0.1)] : 0;
    const crest = sum > 0 ? 20 * Math.log10(pk / Math.sqrt(sum / n)) : 0;
    return { high: all ? high / all : 0, mid: all ? mid / all : 0, spread, crest };
  }

  /** The strongest frequency between lo and hi Hz in a stretch of a buffer. */
  function peakHz(buf, from, to, lo, hi) {
    const N = 8192, d = buf.getChannelData(0);
    const sumMag = new Float64Array(N / 2);
    for (let off = Math.floor(from * rate); off + N <= Math.floor(to * rate); off += N / 2) {
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = d[off + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
      fft(re, im);
      for (let k = 1; k < N / 2; k++) sumMag[k] += Math.hypot(re[k], im[k]);
    }
    let best = 0, at = 0;
    for (let k = Math.ceil((lo * N) / rate); k < (hi * N) / rate; k++) if (sumMag[k] > best) { best = sumMag[k]; at = k; }
    return (at * rate) / N;
  }

  // The beds and the score draw their phrases at random. Each render starts the same sequence
  // again, so a run measures the same sound every time and a failure can be listened to.
  let seed = 1;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  async function render(secs, parts, setup) {
    seed = 20261224;
    const ctx = new OfflineAudioContext(2, Math.floor(secs * rate), rate);
    const mix = new Mixer(ctx, ctx.destination, parts);
    mix.listen({ x: 0, y: 1.6, z: 0 }, 0);
    setup(mix);
    const t0 = performance.now();
    const buf = await ctx.startRendering();
    await new Promise((r) => setTimeout(r, 30));
    return { buf, live: mix.census.live, ms: performance.now() - t0 };
  }

  const out = { ambience: {}, music: {}, steps: {}, shots: {}, spatial: {}, live: {}, engine: {}, busker: {}, bike: {}, placed: {}, open: {}, openMusic: {}, starter: {}, voices: {}, diesel: {}, under: {}, character: {} };
  const places = [['bedroom'], ['street'], ['cafe'], ['bookshop'], ['launderette'], ['town', 'golden'], ['town', 'night'], ['town', 'late']];
  for (const [place, hour] of places) {
    const key = hour ? `${place}@${hour}` : place;
    const a = await render(seconds, { ambience: true, music: false }, (m) => { m.setPlace(place, hour); m.fill(seconds); });
    out.ambience[key] = { ...measure(a.buf, 3.2), ms: Math.round(a.ms) };
    // Music is sparse: over 24 s one loud phrase decided the result (the same score measured
    // from 4.7 to 11.1 dB under its bed from run to run). A minute and a half is its real level.
    const long = Math.max(seconds, 90) + 4;
    const mu = await render(long, { ambience: false, music: true }, (m) => { m.setPlace(place, hour); m.fill(long); });
    out.music[key] = measure(mu.buf, 5);
  }
  // The open places: each stretch's bed heard from its spawn, and its score over a minute and a half.
  for (const [place, beat, hour, x, z] of STRETCHES) {
    const key = `${beat}@${hour}`;
    let error = '';
    let a = null;
    try {
      a = await render(seconds, { ambience: true, music: false }, (m) => { m.listen({ x, y: 1.6, z }, 0); m.setPlace(place, hour, beat); m.listen({ x, y: 1.6, z }, 0); m.fill(seconds); });
    } catch (e) { error = String(e); }
    out.open[key] = a ? { ...measure(a.buf, 3.2), ms: Math.round(a.ms), live: 0, place, error } : { peak: 0, rms: 0, centroid: 0, nan: 0, place, error };
    const long = Math.max(seconds, 90) + 4;
    const mu = await render(long, { ambience: false, music: true }, (m) => { m.setPlace(place, hour, beat); m.fill(long); });
    out.openMusic[key] = measure(mu.buf, 5);
    // The stock bed for the stretch (starters.ts), in the place's room: what the score is balanced against.
    const st = await render(Math.max(seconds, 20), { ambience: false, music: false }, (m) => { m.setPlace(place, hour, beat); m.addBed((l) => starterBed(l, beat), 3); m.fill(Math.max(seconds, 20)); });
    out.starter[key] = measure(st.buf, 3.2);
  }
  // Every layer voice on its own for 20 s, then stopped: no NaN, no clipping, nothing left behind.
  for (const name of Object.keys(VOICES)) {
    const secs = ['waltz', 'bells', 'outboard', 'dogs', 'desertQuiet'].includes(name) ? 40 : 20;
    seed = 20261224;
    const ctx = new OfflineAudioContext(2, Math.floor((secs + 4) * rate), rate);
    const m = new Mixer(ctx, ctx.destination, { ambience: false, music: false });
    m.listen({ x: 0, y: 1.6, z: 0 }, 0);
    m.muffle(name === 'reefCrackle' || name === 'snorkel' ? 1 : 0);
    let error = '';
    let stop = () => {};
    try { stop = m.addBed((l) => { const p = VOICES[name](l); return { listen: p.listen }; }, 0.05); } catch (e) { error = String(e); }
    m.fill(secs);
    ctx.suspend(secs).then(() => { stop(); ctx.resume(); });
    const buf = await ctx.startRendering();
    await new Promise((r) => setTimeout(r, 30));
    const c = new AudioBuffer({ length: Math.floor(secs * rate), numberOfChannels: 2, sampleRate: rate });
    for (let k = 0; k < 2; k++) c.copyToChannel(buf.getChannelData(k).slice(0, Math.floor(secs * rate)), k);
    let tail = 0;
    const L = buf.getChannelData(0);
    for (let i = Math.floor((secs + 2.5) * rate); i < L.length; i++) tail = Math.max(tail, Math.abs(L[i]));
    out.voices[name] = { ...measure(c, 1), live: m.census.live, tail, error };
  }
  // Under water: the town's bed goes dull (600 Hz), the reef and the snorkel come up.
  for (const k of [0, 1]) {
    const r = await render(seconds, { ambience: true, music: false }, (m) => { m.setPlace('town', 'golden'); m.muffle(k); m.fill(seconds); });
    out.under[k ? 'town under' : 'town above'] = measure(r.buf, 3.2);
    const v = await render(seconds, { ambience: false, music: false }, (m) => { m.muffle(k); m.addBed((l) => { VOICES.reefCrackle(l); VOICES.snorkel(l); }); m.fill(seconds); });
    out.under[k ? 'reef under' : 'reef above'] = measure(v.buf, 1);
  }
  // The diesel: idle, pull, cruise with wheelspin, then off; its metal ticks on, then nothing.
  {
    seed = 20261224;
    const ctx = new OfflineAudioContext(2, rate * 30, rate);
    const m = new Mixer(ctx, ctx.destination, { ambience: false, music: false });
    m.listen({ x: 0, y: 1.6, z: 0 }, 0);
    for (let t = 0; t < 6; t += 0.1) {
      const st = t < 1.5 ? { speed: 0, throttle: 0 } : t < 3.5 ? { speed: (t - 1.5) * 4, throttle: 1 } : { speed: 8, throttle: 0.3, slip: t > 4.5 ? 0.8 : 0 };
      ctx.suspend(t + 0.1).then(() => { m.engine({ ...st, diesel: true }, 0.1); ctx.resume(); });
    }
    ctx.suspend(6.2).then(() => { m.engine(null, 0); ctx.resume(); });
    m.engine({ speed: 0, throttle: 0, diesel: true }, 0.1);
    const buf = await ctx.startRendering();
    await new Promise((r) => setTimeout(r, 30));
    const part = (a, b) => { const c = new AudioBuffer({ length: Math.floor((b - a) * rate), numberOfChannels: 2, sampleRate: rate }); for (let k = 0; k < 2; k++) c.copyToChannel(buf.getChannelData(k).slice(Math.floor(a * rate), Math.floor(b * rate)), k); return measure(c); };
    out.diesel = { idle: part(0.5, 1.5), pull: part(2, 3.5), spin: part(4.8, 6), ticks: part(7.5, 14), after: part(27, 30), live: m.census.live };
  }
  // Tea fills the glass: the strongest ring between 300 Hz and 2.5 kHz early and late in the pour.
  {
    const r = await render(4.5, { ambience: false, music: false }, (m) => { m.play('tea-pour', { x: 0.1, y: 1, z: 1 }); });
    out.character.tea = { early: peakHz(r.buf, 0.3, 0.9, 300, 2500), late: peakHz(r.buf, 1.6, 2.2, 300, 2500) };
  }

  // The car: idling, pulling away, at speed, then switched off; nothing may sound or stay connected after.
  {
    const ctx = new OfflineAudioContext(2, rate * 10, rate);
    const m = new Mixer(ctx, ctx.destination, { ambience: false, music: false });
    m.listen({ x: 0, y: 1.6, z: 0 }, 0);
    const plan = [];
    for (let t = 0; t < 6; t += 0.1) plan.push([t, t < 1.5 ? { speed: 0, throttle: 0 } : t < 3.5 ? { speed: (t - 1.5) * 4, throttle: 1 } : { speed: 8, throttle: 0.3 }]);
    for (const [t, st] of plan) ctx.suspend(t + 0.1).then(() => { m.engine(st, 0.1); ctx.resume(); });
    ctx.suspend(6.2).then(() => { m.engine(null, 0); ctx.resume(); });
    m.engine({ speed: 0, throttle: 0 }, 0.1);
    const buf = await ctx.startRendering();
    await new Promise((r) => setTimeout(r, 30));
    const part = (a, b) => { const c = new AudioBuffer({ length: Math.floor((b - a) * rate), numberOfChannels: 2, sampleRate: rate }); for (let k = 0; k < 2; k++) c.copyToChannel(buf.getChannelData(k).slice(Math.floor(a * rate), Math.floor(b * rate)), k); return measure(c); };
    out.engine = { idle: part(0.5, 1.5), pull: part(2, 3.5), cruise: part(4, 6), after: part(8, 10), live: m.census.live };
  }
  // The bicycle: pedalling, then coasting so the freewheel ticks, then off; nothing may stay after.
  {
    const ctx = new OfflineAudioContext(2, rate * 6, rate);
    const m = new Mixer(ctx, ctx.destination, { ambience: false, music: false });
    m.listen({ x: 0, y: 1.6, z: 0 }, 0);
    for (let i = 1; i < 40; i++) { const t = i / 10; ctx.suspend(t).then(() => { m.bicycle({ speed: 5, pedalling: t < 2 }); ctx.resume(); }); }
    ctx.suspend(4.2).then(() => { m.bicycle(null); ctx.resume(); });
    m.bicycle({ speed: 5, pedalling: true });
    const buf = await ctx.startRendering();
    await new Promise((r) => setTimeout(r, 30));
    const part = (a, b) => { const c = new AudioBuffer({ length: Math.floor((b - a) * rate), numberOfChannels: 2, sampleRate: rate }); for (let k = 0; k < 2; k++) c.copyToChannel(buf.getChannelData(k).slice(Math.floor(a * rate), Math.floor(b * rate)), k); return measure(c); };
    out.bike = { pedal: part(0.6, 2), coast: part(2.4, 4), after: part(5, 6), live: m.census.live };
  }
  // Placed town sources: the fountain is heard beside it and not 30 m away; the market murmurs by the stalls.
  for (const [label, hour, x, z] of [['by the fountain', 'golden', 28, 25], ['30 m from it', 'golden', -2, 28], ['by the stalls', 'golden', 30, 38], ['stalls, late', 'late', 30, 38]]) {
    const r = await render(seconds, { ambience: true, music: false }, (m) => { m.listen({ x, y: 1.6, z }, 0); m.setPlace('town', hour); m.fill(seconds); });
    out.placed[label] = measure(r.buf, 3.2);
  }
  // The busker plays, then finishes the tune; afterwards nothing stays connected.
  {
    const ctx = new OfflineAudioContext(2, rate * 30, rate);
    const m = new Mixer(ctx, ctx.destination, { ambience: false, music: false });
    m.listen({ x: 0, y: 1.6, z: 0 }, 0);
    m.busker({ x: 2, y: 1, z: 4 });
    // Notes are scheduled ahead on the audio clock, as the live game does every frame.
    for (let t = 0; t < 29; t += 1) ctx.suspend(t + 0.5).then(() => { m.fill(t + 3); ctx.resume(); });
    m.fill(2);
    ctx.suspend(8.2).then(() => { m.busker(null); ctx.resume(); });
    const buf = await ctx.startRendering();
    await new Promise((r) => setTimeout(r, 30));
    const L = buf.getChannelData(0);
    let tail = 0;
    for (let i = rate * 27; i < L.length; i++) tail = Math.max(tail, Math.abs(L[i]));
    const c = new AudioBuffer({ length: rate * 7, numberOfChannels: 2, sampleRate: rate });
    for (let k = 0; k < 2; k++) c.copyToChannel(buf.getChannelData(k).slice(rate, rate * 8), k);
    out.busker = { playing: measure(c), tail, live: m.census.live };
  }
  for (const surface of ['wood', 'wet', 'tile', 'stone', 'grass', 'gravel', 'sand', 'snow', 'ice', 'shallows', 'salt']) for (const speed of [0.8, 1.4, 3]) {
    const r = await render(0.6, { ambience: false, music: false }, (m) => { m.step(surface, speed, { x: 0.05, y: 0, z: 2.2 }); });
    out.steps[`${surface}@${speed}`] = { ...measure(r.buf), live: r.live };
  }
  for (const name of [...shots, 'no-such-sound', '']) {
    let ok = true, error = '';
    // Long ones (a bus, a piano note left to ring, applause) are given time to die away.
    const r = await render(LONG[name] ?? (/^piano/.test(name) ? 6 : 3), { ambience: false, music: false }, (m) => {
      try { ok = m.play(name, { x: 0.1, y: 1, z: 1.8 }); } catch (e) { ok = false; error = String(e); }
    });
    out.shots[name] = { ...measure(r.buf), live: r.live, known: ok, error };
  }
  // Cross-fade bedroom -> street -> silence on the audio clock; afterwards nothing may still be connected or audible.
  {
    const ctx = new OfflineAudioContext(2, rate * 24, rate);
    const m = new Mixer(ctx, ctx.destination);
    m.setPlace('bedroom'); m.fill(3.5);
    ctx.suspend(3).then(() => { m.setPlace('street'); m.fill(6.5); ctx.resume(); });
    ctx.suspend(6).then(() => { m.setPlace(null); ctx.resume(); });
    const buf = await ctx.startRendering();
    await new Promise((r) => setTimeout(r, 30));
    const L = buf.getChannelData(0);
    let tailPeak = 0;
    for (let i = rate * 21; i < L.length; i++) tailPeak = Math.max(tailPeak, Math.abs(L[i]));
    out.crossfade = { live: m.census.live, tailPeak };
  }
  // The listener's right at yaw 0 is -X; at yaw pi/2 it is -Z.
  for (const [label, yaw, x, z] of [['right@0', 0, -2, 0.5], ['left@0', 0, 2, 0.5], ['right@90', Math.PI / 2, 0.5, 2]]) {
    const r = await render(1, { ambience: false, music: false }, (m) => { m.listen({ x: 0, y: 1.6, z: 0 }, yaw); m.play('tap', { x, y: 1.6, z }); });
    out.spatial[label] = measure(r.buf).balance;
  }

  // The live engine: no context before unlock, timers only while a place plays, pause suspends.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const s = new Sound();
  s.play('tap'); s.step('wood', 1, { x: 0, y: 0, z: 0 }); s.ambience('bedroom'); s.pause(true); s.pause(false);
  out.live.beforeUnlock = { ctx: s.ctx === null, timer: s.timer === null };
  s.unlock();
  await wait(100);
  out.live.afterUnlock = { state: s.ctx?.state, place: s.mix?.place, timer: s.timer !== null };
  s.listen({ x: 1, y: 1.6, z: 0 }, 1); s.play('door', { x: 0, y: 1, z: 1 }); s.play('nope'); s.step('tile', 2, { x: 0, y: 0, z: 1 });
  s.ambience('street'); await wait(200); s.ambience('cafe');
  s.pause(true); await wait(400);
  out.live.paused = { state: s.ctx?.state, timer: s.timer === null };
  s.pause(false); await wait(200);
  out.live.resumed = { state: s.ctx?.state, timer: s.timer !== null };
  s.ambience(null);
  out.live.silenced = { timer: s.timer === null, place: s.mix?.place ?? null };
  await s.ctx?.close();
  const saved = window.AudioContext;
  // @ts-ignore
  window.AudioContext = undefined; window.webkitAudioContext = undefined;
  let threw = '';
  try { const n = new Sound(); n.unlock(); n.ambience('cafe'); n.play('bell'); n.step('wet', 2, { x: 0, y: 0, z: 0 }); n.listen({ x: 0, y: 0, z: 0 }, 0); n.pause(true); n.pause(false); n.setVolume(0.3); }
  catch (e) { threw = String(e); }
  window.AudioContext = saved;
  out.live.missingContext = threw || 'ok';
  return out;
}, { seconds, shots, STRETCHES, LONG });
await browser.close();

const db = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf').padStart(6);
const row = (name, m, extra = '') => console.log(`${name.padEnd(20)} peak ${db(m.peak)} dB  rms ${db(m.rms)} dB  centroid ${String(Math.round(m.centroid)).padStart(5)} Hz${extra}`);
const fail = [];
console.log(`sound names used in src: ${[...used].sort().join(', ') || '(none)'}`);
console.log('\nAMBIENCE (rms after the fade-in)');
for (const [k, m] of Object.entries(result.ambience)) {
  row(k, m, `  render ${m.ms} ms`);
  if (m.nan) fail.push(`${k}: NaN`);
  if (m.peak >= 0.99) fail.push(`${k}: clipping`);
  if (m.rms < 0.003) fail.push(`${k}: nearly silent`);
}
console.log('\nMUSIC');
for (const [k, m] of Object.entries(result.music)) {
  row(k, m);
  const amb = result.ambience[k].rms;
  if (m.rms < 1e-4) { console.log(`${''.padEnd(20)} (no music here)`); continue; }
  console.log(`${''.padEnd(20)} ${(20 * Math.log10(amb / m.rms)).toFixed(1)} dB under the ambience`);
  if (m.nan) fail.push(`music ${k}: NaN`);
  if (m.rms > amb / 2) fail.push(`music ${k}: not 6 dB under ambience`);
  if ((k === 'town@night' || k === 'town@late') && m.rms > amb / 2.82) fail.push(`music ${k}: not 9 dB under ambience after dark`);
}
console.log('\nOPEN PLACES (each stretch heard from its spawn; rms after the fade-in)');
for (const [k, m] of Object.entries(result.open)) {
  const waiting = placeholder[m.place];
  row(k, m, `  ${waiting ? 'placeholder bed' : `render ${m.ms} ms`}${m.error ? `  ERROR ${m.error}` : ''}`);
  if (m.error) { fail.push(`${k}: the bed threw (${m.error})`); continue; }
  if (m.nan) fail.push(`${k}: NaN`);
  if (m.peak >= 0.99) fail.push(`${k}: clipping`);
  if (!waiting && m.rms < 0.002) fail.push(`${k}: nearly silent`);
  const mu = result.openMusic[k];
  row(`  score`, mu, mu.rms > 1e-4 ? `  ${(20 * Math.log10(m.rms / mu.rms)).toFixed(1)} dB under the bed` : '');
  if (mu.nan || mu.peak >= 0.99) fail.push(`music ${k}: NaN or clipping`);
  if (mu.rms < 1e-4) fail.push(`music ${k}: silent (even the pad)`);
  if (!waiting && mu.rms > m.rms / 2) fail.push(`music ${k}: not 6 dB under its bed`);
}
console.log('\nSTOCK BEDS (starters.ts) against each score');
for (const [k, m] of Object.entries(result.starter)) {
  const mu = result.openMusic[k];
  row(k, m, `  score ${(20 * Math.log10(m.rms / mu.rms)).toFixed(1)} dB under`);
  if (m.nan || m.peak >= 0.99) fail.push(`stock bed ${k}: NaN or clipping`);
  if (m.rms < 0.003) fail.push(`stock bed ${k}: nearly silent`);
  if (mu.rms > m.rms / 2) fail.push(`music ${k}: not 6 dB under the stock bed`);
}
const waitingFor = Object.entries(placeholder).filter(([, w]) => w).map(([id]) => id);
if (waitingFor.length) console.log(`(beds not written yet: ${waitingFor.join(', ')}; their quiet and their music are not failed)`);

console.log('\nLAYER VOICES (20 s each at level 1, then stopped)');
for (const [k, m] of Object.entries(result.voices)) {
  row(k, m, `  spread ${m.spread.toFixed(1)} dB  crest ${m.crest.toFixed(1)} dB  >6k ${(m.high * 100).toFixed(0)}%${m.live ? `  LEAK ${m.live}` : ''}${m.error ? `  ERROR ${m.error}` : ''}`);
  if (m.error) fail.push(`voice ${k}: threw`);
  if (m.nan || m.peak >= 0.99) fail.push(`voice ${k}: NaN or clipping`);
  // Sparse voices (a dog far off, a dove) are judged by their loudest moment, beds by their body.
  if (m.rms < 10 ** (-70 / 20) && m.peak < 10 ** (-40 / 20)) fail.push(`voice ${k}: nearly silent at level 1`);
  if (m.rms > 10 ** (-22 / 20)) fail.push(`voice ${k}: far too loud at level 1`);
  if (m.live || m.tail > 1e-4) fail.push(`voice ${k}: still sounding or connected after it stopped`);
}
const VC = result.voices;
console.log(`surf breathes ${VC.surf.spread.toFixed(1)} dB; fire crest ${VC.fire.crest.toFixed(1)} dB; rink pushes ${(VC.bladeHiss.high * 100).toFixed(0)}% above 6 kHz; snow city ${(VC.snowCity.high * 100).toFixed(1)}% above 6 kHz`);
if (VC.surf.spread < 6) fail.push('surf: does not breathe (level spread under 6 dB)');
if (VC.fire.crest < 18) fail.push('fire: no crackle standing out of the flames (crest under 18 dB)');
if (VC.bladeHiss.high < 0.2) fail.push('rink: blades do not hiss (under 20% above 6 kHz)');
if (VC.snowCity.high > 0.02) fail.push('snow city: not damped (over 2% above 6 kHz)');
if (VC.desertQuiet.rms > VC.wind.rms / 3) fail.push('desert quiet: not quiet against the wind');

console.log('\nUNDER WATER');
for (const [k, m] of Object.entries(result.under)) row(k, m);
const U = result.under;
// Under water nothing over the 600 Hz cut gets through: the brightness goes, the low body of the town stays.
if (!(U['town under'].centroid < 700 && U['town under'].high < U['town above'].high / 10)) fail.push('muffle: the world does not go dull under water');
if (!(U['reef under'].rms > U['reef above'].rms * 30)) fail.push('under water: the reef and the snorkel are not heard only under water');
if (U['reef under'].centroid < 1500) fail.push('under water: the reef is not bright (its clicks are muffled)');

console.log('\nDIESEL');
for (const k of ['idle', 'pull', 'spin', 'ticks', 'after']) row(k, result.diesel[k], `  1-3 kHz ${(result.diesel[k].mid * 100).toFixed(0)}%  >6k ${(result.diesel[k].high * 100).toFixed(0)}%`);
const D = result.diesel;
if ([D.idle, D.pull, D.spin].some((m) => m.nan || m.peak >= 0.99)) fail.push('diesel: NaN or clipping');
if (D.idle.rms < 1e-3) fail.push('diesel: silent when idling');
if (!(D.pull.rms > D.idle.rms * 1.2)) fail.push('diesel: pulling away is not louder than idling');
if (!(D.idle.mid > result.engine.idle.mid * 1.5)) fail.push(`diesel: no clatter at idle (1-3 kHz ${(D.idle.mid * 100).toFixed(0)}% against the petrol's ${(result.engine.idle.mid * 100).toFixed(0)}%)`);
if (!(D.spin.high > D.pull.high * 1.5)) fail.push('diesel: no sand hiss with wheel spin');
if (!(D.ticks.peak > 1e-3)) fail.push('diesel: no ticking metal after it stops');
if (D.after.peak > 1e-4 || D.live) fail.push(`diesel: still sounding long after (${D.live} voices)`);

console.log(`\nTEA rings at ${Math.round(result.character.tea.early)} Hz early in the pour and ${Math.round(result.character.tea.late)} Hz late`);
if (!(result.character.tea.late > result.character.tea.early * 1.6)) fail.push('tea: the pour does not rise in pitch as the glass fills');

console.log('\nENGINE');
for (const k of ['idle', 'pull', 'cruise', 'after']) row(k, result.engine[k]);
const E = result.engine;
if ([E.idle, E.pull, E.cruise].some((m) => m.nan || m.peak >= 0.99)) fail.push('engine: NaN or clipping');
if (E.idle.rms < 1e-3) fail.push('engine: silent when idling');
if (!(E.pull.rms > E.idle.rms * 1.2)) fail.push('engine: pulling away is not louder than idling');
if (!(E.pull.centroid > E.idle.centroid)) fail.push('engine: pulling away is not brighter than idling');
if (E.after.peak > 1e-3 || E.live) fail.push(`engine: still sounding after switching off (peak ${E.after.peak.toExponential(1)}, ${E.live} voices)`);
console.log('\nBICYCLE');
for (const k of ['pedal', 'coast', 'after']) row(k, result.bike[k]);
const B = result.bike;
if ([B.pedal, B.coast].some((m) => m.nan || m.peak >= 0.99)) fail.push('bicycle: NaN or clipping');
if (B.pedal.rms < 3e-4) fail.push('bicycle: tyres silent');
if (!(B.coast.centroid > B.pedal.centroid * 1.15)) fail.push('bicycle: no freewheel ticking when coasting');
if (B.after.peak > 1e-3 || B.live) fail.push(`bicycle: still sounding after getting off (${B.live} voices)`);
console.log('\nPLACED IN TOWN');
for (const [k, m] of Object.entries(result.placed)) row(k, m);
const P = result.placed;
const gap = (a, b) => 20 * Math.log10(a.rms / b.rms);
console.log(`fountain: ${gap(P['by the fountain'], P['30 m from it']).toFixed(1)} dB louder beside it; stalls golden vs late ${gap(P['by the stalls'], P['stalls, late']).toFixed(1)} dB`);
if (gap(P['by the fountain'], P['30 m from it']) < 4) fail.push('fountain: not clearly louder beside it');
console.log(`\nBUSKER`);
row('playing', result.busker.playing, `  tail ${result.busker.tail.toExponential(1)}  live ${result.busker.live}`);
if (result.busker.playing.rms < 1e-3 || result.busker.playing.nan || result.busker.playing.peak >= 0.99) fail.push('busker: silent, NaN or clipping');
if (result.busker.tail > 1e-3 || result.busker.live) fail.push('busker: still playing long after being asked to stop');
console.log('\nSTEPS');
for (const [k, m] of Object.entries(result.steps)) {
  row(k, m, `  live ${m.live}`);
  if (m.nan || m.peak >= 0.99 || m.peak < 0.01 || m.live) fail.push(`step ${k}: bad`);
}
const ST = result.steps;
const snowHigh = Math.max(...[0.8, 1.4, 3].map((v) => ST[`snow@${v}`].high));
const gravelHigh = Math.min(...[0.8, 1.4, 3].map((v) => ST[`gravel@${v}`].high));
console.log(`snow: at most ${(snowHigh * 100).toFixed(1)}% above 6 kHz (gravel at least ${(gravelHigh * 100).toFixed(1)}%), 1-3 kHz ${(ST['snow@1.4'].mid * 100).toFixed(0)}%`);
if (!(snowHigh < 0.05 && snowHigh < gravelHigh / 2)) fail.push('snow steps: not damped (too much above 6 kHz)');
if (!(ST['snow@1.4'].mid > 0.25)) fail.push('snow steps: no crunch (under 25% in 1 to 3 kHz)');
if (!(ST['sand@1.4'].peak < ST['gravel@1.4'].peak && ST['sand@1.4'].centroid < ST['gravel@1.4'].centroid)) fail.push('sand steps: not softer and duller than gravel');
const push = result.shots['blade-push'];
if (push && !(push.high > 0.2)) fail.push(`blade push: does not hiss (${(push.high * 100).toFixed(0)}% above 6 kHz)`);

console.log('\nONE-SHOTS');
const loudest = Math.max(...Object.values(result.ambience).map((m) => m.rms));
for (const [k, m] of Object.entries(result.shots)) {
  row(k || "''", m, `  ${m.known ? '' : 'unknown'}${m.live ? ` LEAK ${m.live}` : ''}${m.error ? ` ERROR ${m.error}` : ''}`);
  if (m.error) fail.push(`${k}: threw`);
  if (m.nan) fail.push(`${k}: NaN`);
  if (m.live) fail.push(`${k}: ${m.live} voices still connected`);
  if (m.peak >= 0.99) fail.push(`${k}: clipping`);
  if (!m.known && m.peak > 0) fail.push(`${k}: unknown name made sound`);
  if (m.known && m.peak < loudest * 3) fail.push(`${k}: peak not 10 dB over the ambience rms`);
}
console.log('\nSPATIAL (share of energy in the right channel)');
for (const [k, b] of Object.entries(result.spatial)) console.log(`${k.padEnd(20)} ${b.toFixed(2)}`);
if (!(result.spatial['right@0'] > 0.7 && result.spatial['left@0'] < 0.3 && result.spatial['right@90'] > 0.7)) fail.push('panning does not follow the listener');
console.log(`\nCROSS-FADE bedroom -> street -> none: voices still connected ${result.crossfade.live}, peak after the fade ${result.crossfade.tailPeak.toExponential(1)}`);
if (result.crossfade.live || result.crossfade.tailPeak > 1e-4) fail.push('ambience did not end cleanly after ambience(null)');
console.log('\nLIVE ENGINE', JSON.stringify(result.live));
const L = result.live;
if (!L.beforeUnlock.ctx || !L.beforeUnlock.timer) fail.push('work before unlock');
if (!L.afterUnlock.timer || L.afterUnlock.place !== 'bedroom') fail.push('ambience wanted before unlock did not start');
if (L.paused.state !== 'suspended' || !L.paused.timer) fail.push('pause did not suspend');
if (L.resumed.state !== 'running' || !L.resumed.timer) fail.push('resume failed');
if (!L.silenced.timer) fail.push('timer still running after ambience(null)');
if (L.missingContext !== 'ok') fail.push(`missing AudioContext: ${L.missingContext}`);
const own = errors.filter((e) => /audio|sound/i.test(e));
if (own.length) { console.log(own); fail.push('console errors from audio'); }
console.log(fail.length ? `\nFAIL\n- ${fail.join('\n- ')}` : '\nALL CHECKS PASSED');
process.exit(fail.length ? 1 : 0);
