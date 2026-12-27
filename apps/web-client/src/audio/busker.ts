import { midi } from './voice';

/**
 * A busker's nylon-string guitar: plucked strings rendered once per note (Karplus-Strong),
 * a fingerpicked piece written bar by bar so it never plays the same minute twice, and a
 * proper ending when asked to stop.
 */

const strings = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();

/** One plucked string, rendered with a tuned delay line, a soft pluck and a gentle loss. */
export function pluck(ctx: BaseAudioContext, note: number): AudioBuffer {
  let byNote = strings.get(ctx);
  if (!byNote) strings.set(ctx, (byNote = new Map()));
  const have = byNote.get(note);
  if (have) return have;
  const rate = ctx.sampleRate;
  const f = midi(note);
  // Low strings ring for longer than high ones.
  const seconds = Math.min(3, Math.max(1.4, 2.2 + (60 - note) * 0.05));
  const n = Math.floor(seconds * rate);
  const out = new Float32Array(n);
  // The averaging filter delays half a sample; the rest of the fraction goes in an all-pass.
  const period = rate / f - 0.5;
  const N = Math.floor(period);
  const frac = period - N;
  const c = (1 - frac) / (1 + frac);
  const line = new Float32Array(N);
  // A finger, not a pick: noise softened twice, then a pluck a fifth of the way along the string.
  let s = 0;
  for (let i = 0; i < N; i++) { s = s * 0.55 + (Math.random() * 2 - 1) * 0.45; line[i] = s; }
  for (let p = 0; p < 2; p++) for (let i = 1; i < N; i++) line[i] = (line[i] + line[i - 1]) * 0.5;
  const pick = Math.max(1, Math.floor(N / 5));
  for (let i = N - 1; i >= pick; i--) line[i] -= line[i - pick] * 0.7;
  const loss = Math.pow(0.001, 1 / (f * seconds * 0.9));
  let prev = 0;
  let ap = 0;
  let apIn = 0;
  let i = 0;
  for (let k = 0; k < n; k++) {
    const x = line[i];
    const avg = (x + prev) * 0.5 * loss;
    prev = x;
    // First-order all-pass for the fractional part of the period.
    const y = c * avg + apIn - c * ap;
    apIn = avg;
    ap = y;
    line[i] = y;
    out[k] = x;
    i = i + 1 === N ? 0 : i + 1;
  }
  // Fade the very end so nothing clicks.
  const tail = Math.floor(rate * 0.05);
  for (let k = 0; k < tail; k++) out[n - 1 - k] *= k / tail;
  let peak = 0;
  for (let k = 0; k < n; k++) peak = Math.max(peak, Math.abs(out[k]));
  for (let k = 0; k < n; k++) out[k] /= peak || 1;
  const b = ctx.createBuffer(1, n, rate);
  b.copyToChannel(out, 0);
  byNote.set(note, b);
  return b;
}

/** A chord shape: two bass notes for the thumb to alternate and the treble strings. */
interface Shape { bass: [number, number]; treble: number[] }

const CHORDS: Record<string, Shape> = {
  G: { bass: [43, 50], treble: [55, 59, 62, 67] },
  D: { bass: [50, 45], treble: [57, 62, 66] },
  'D/F#': { bass: [42, 50], treble: [57, 62, 66] },
  Em: { bass: [40, 47], treble: [55, 59, 64] },
  Em7: { bass: [40, 47], treble: [55, 62, 64] },
  C: { bass: [48, 43], treble: [55, 60, 64] },
  Cmaj7: { bass: [48, 43], treble: [55, 59, 64] },
  Am7: { bass: [45, 52], treble: [55, 60, 64] },
  Bm7: { bass: [47, 54], treble: [57, 62, 66] },
  Dsus: { bass: [50, 45], treble: [57, 62, 67] },
};
/** Notes of G major the melody may use, from the third string up. */
const SCALE = [55, 57, 59, 62, 64, 66, 67, 69, 71, 74];

/** Eight bars each; the piece wanders between them, mostly coming home to A. */
export const SECTIONS: Record<string, string[]> = {
  A: ['G', 'D/F#', 'Em', 'C', 'G', 'C', 'Dsus', 'D'],
  B: ['Em', 'C', 'G', 'D', 'Em', 'C', 'Am7', 'D'],
  C: ['C', 'Cmaj7', 'G', 'Em7', 'Am7', 'Bm7', 'C', 'D'],
};
/** What may follow each section, with weights. */
const NEXT: Record<string, [string, number][]> = { A: [['A', 1], ['B', 2], ['C', 1]], B: [['A', 3], ['C', 1]], C: [['A', 2], ['B', 1]] };

/** One note to be played: seconds from the start of its bar, MIDI note and how hard. */
export interface Pluck { at: number; note: number; level: number }

/**
 * Write one bar of Travis picking: the thumb alternates bass notes on the beats, the
 * fingers pick the treble between them, and a melody note sits on top where the tune goes.
 * `random` makes it reproducible in tests.
 */
export function bar(chord: string, melody: number[], beat: number, random: () => number, end = false): Pluck[] {
  const c = CHORDS[chord];
  const out: Pluck[] = [];
  const e = beat / 2;
  const swing = e * 0.08;
  const human = (): number => (random() - 0.5) * 0.02;
  if (end) {
    // The last chord, rolled slowly from the bass up and left to ring.
    [c.bass[0], ...c.treble].forEach((n, i) => out.push({ at: i * 0.07, note: n, level: 0.75 - i * 0.05 }));
    return out;
  }
  const roll = random() < 0.15;
  for (let i = 0; i < 8; i++) {
    const at = i * e + (i % 2 ? swing : 0) + human();
    if (i % 2 === 0) out.push({ at, note: c.bass[(i / 2) % 2], level: i === 0 ? 0.85 : 0.65 });
    const tune = melody[i];
    if (tune) out.push({ at: at + (i % 2 === 0 ? 0.008 : 0), note: tune, level: 0.7 + random() * 0.15 });
    else if (i % 2 === 1 && !(i === 7 && random() < 0.3)) {
      const t = c.treble;
      out.push({ at, note: t[(i === 3 ? t.length - 1 : i === 5 ? 1 : t.length - 2 + (random() < 0.5 ? 0 : 1)) % t.length], level: 0.4 + random() * 0.15 });
    }
    if (i === 0 && roll) c.treble.forEach((n, k) => out.push({ at: at + 0.03 + k * 0.035, note: n, level: 0.35 }));
  }
  return out;
}

/** A tune for a section: a few melody notes per bar drawn from the chord, with stepwise links. */
export function tune(section: string[], random: () => number): number[][] {
  let last = 67;
  return section.map((chord) => {
    const tones = new Set(CHORDS[chord].treble.map((n) => n % 12));
    const line: number[] = Array(8).fill(0);
    for (const i of [0, 3, 4, 6]) {
      if (i !== 0 && random() < 0.4) continue;
      const near = SCALE.filter((n) => Math.abs(n - last) <= 5 && n >= 59 && (i === 0 ? tones.has(n % 12) : true));
      const pool = near.length ? near : SCALE.filter((n) => tones.has(n % 12) && n >= 59);
      last = pool[Math.floor(random() * pool.length)];
      line[i] = last;
    }
    return line;
  });
}

/** Change a few notes of a tune, as a player does on the next time round. */
export function vary(t: number[][], random: () => number): number[][] {
  return t.map((line) => line.map((n, i) => {
    if (!n) return i === 6 && random() < 0.12 ? SCALE[5 + Math.floor(random() * 4)] : 0;
    if (random() < 0.18) { const k = SCALE.indexOf(n); return SCALE[Math.max(0, Math.min(SCALE.length - 1, k + (random() < 0.5 ? -1 : 1)))]; }
    return random() < 0.08 ? 0 : n;
  }));
}

/** The piece as a stream: ask for the next bar, get its chord, notes and length. */
export class Piece {
  private section = 'A';
  private index = 0;
  private tunes = new Map<string, number[][]>();
  private plays = new Map<string, number>();
  bpm: number;

  constructor(private readonly random: () => number = Math.random) {
    this.bpm = 84 + random() * 8;
    for (const k of Object.keys(SECTIONS)) this.tunes.set(k, tune(SECTIONS[k], random));
  }

  next(ending = false): { chord: string; notes: Pluck[]; seconds: number } {
    if (this.index >= 8) {
      const n = (this.plays.get(this.section) ?? 0) + 1;
      this.plays.set(this.section, n);
      // Each time a section comes round again its tune drifts a little.
      this.tunes.set(this.section, vary(this.tunes.get(this.section)!, this.random));
      this.section = weighted(NEXT[this.section], this.random);
      this.index = 0;
    }
    const chords = SECTIONS[this.section];
    // Phrases breathe: the last bar of each half is a touch slower.
    const beat = (60 / this.bpm) * (this.index % 4 === 3 ? 1.06 : 1);
    if (ending) return { chord: 'G', notes: bar('G', [], beat, this.random, true), seconds: 5 };
    const chord = chords[this.index];
    const notes = bar(chord, this.tunes.get(this.section)![this.index], beat, this.random);
    this.index++;
    return { chord, notes, seconds: beat * 4 };
  }
}

function weighted(options: [string, number][], random: () => number): string {
  let r = random() * options.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of options) if ((r -= w) <= 0) return k;
  return options[0][0];
}

/**
 * The guitar in the world: notes scheduled ahead on the audio clock through a panner at
 * the busker's spot, and a body resonance so it sounds like wood rather than wire.
 */
export class Guitar {
  private readonly panner: PannerNode;
  private readonly out: GainNode;
  private readonly nodes: AudioNode[] = [];
  private readonly piece: Piece;
  private next: number;
  private ending = false;
  private finished = false;
  private live: AudioBufferSourceNode[] = [];

  constructor(private readonly ctx: BaseAudioContext, dest: AudioNode, at: { x: number; y: number; z: number }, level = 0.12) {
    this.piece = new Piece();
    const p = ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = 2.5;
    p.rolloffFactor = 1.3;
    p.maxDistance = 80;
    p.connect(dest);
    this.panner = p;
    this.moveTo(at);
    this.out = ctx.createGain();
    this.out.gain.setValueAtTime(0, ctx.currentTime);
    this.out.gain.linearRampToValueAtTime(level, ctx.currentTime + 2);
    // Body: a warm low resonance and a little air, with the top end rolled off.
    const top = ctx.createBiquadFilter();
    top.type = 'lowpass';
    top.frequency.value = 3800;
    const wood = ctx.createBiquadFilter();
    wood.type = 'peaking';
    wood.frequency.value = 110;
    wood.Q.value = 1.4;
    wood.gain.value = 5;
    const air = ctx.createBiquadFilter();
    air.type = 'peaking';
    air.frequency.value = 230;
    air.Q.value = 1.2;
    air.gain.value = 3;
    this.out.connect(wood).connect(air).connect(top).connect(p);
    this.nodes.push(p, this.out, wood, air, top);
    this.next = ctx.currentTime + 0.3;
  }

  moveTo(at: { x: number; y: number; z: number }): void {
    const p = this.panner;
    if (p.positionX) { p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z; } else p.setPosition(at.x, at.y, at.z);
  }

  /** Schedule bars up to `until` on the audio clock. */
  fill(until: number): void {
    if (this.finished) return;
    const now = this.ctx.currentTime;
    this.live = this.live.filter((s) => (s as unknown as { ends: number }).ends > now);
    if (this.next < now) this.next = now + 0.05;
    while (this.next < until) {
      const b = this.piece.next(this.ending);
      for (const n of b.notes) this.play(this.next + n.at, n.note, n.level);
      this.next += b.seconds;
      if (this.ending) {
        this.finished = true;
        this.release(this.next);
        return;
      }
    }
  }

  /** Finish the bar being played, then end on the home chord. */
  stop(): void { this.ending = true; }

  /** Stop at once (leaving the town). */
  cut(): void {
    if (this.finished && !this.ending) return;
    this.finished = true;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(this.out.gain.value, t);
    this.out.gain.linearRampToValueAtTime(0, t + 0.8);
    for (const s of this.live) s.stop(t + 0.85);
    this.release(t + 0.9);
  }

  get done(): boolean { return this.finished; }

  private play(t: number, note: number, level: number): void {
    const s = this.ctx.createBufferSource();
    s.buffer = pluck(this.ctx, note);
    const g = this.ctx.createGain();
    g.gain.value = level * (note < 52 ? 0.9 : 0.55);
    s.connect(g).connect(this.out);
    s.start(t);
    (s as unknown as { ends: number }).ends = t + s.buffer.duration;
    s.onended = () => { s.disconnect(); g.disconnect(); };
    this.live.push(s);
  }

  private release(at: number): void {
    const s = this.ctx.createConstantSource();
    s.offset.value = 0;
    s.connect(this.out);
    s.onended = () => { s.disconnect(); for (const n of this.nodes) n.disconnect(); };
    s.start(Math.max(this.ctx.currentTime, at));
    s.stop(Math.max(this.ctx.currentTime, at) + 0.1);
  }
}
