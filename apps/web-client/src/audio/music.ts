import type { PlaceId } from '../places/place';
import type { BeatId, Hour } from '../play/beats';
import { burst, felt } from './effects';
import type { Layer } from './layer';
import { chance, midi, pick, rand, type Voice } from './voice';

/** The instrument that carries a score's melody. */
export type Lead = 'felt' | 'celesta' | 'pluck';

interface Score {
  /** Pad voicings, low to high, as MIDI notes; played in order with the odd skip. */
  chords: number[][];
  /** Notes the melody may use (they all sit well over every chord). */
  scale: number[];
  /** Seconds per chord. */
  span: [number, number];
  /** Kept well under each place's ambience. */
  level: number;
  /** Where the score steps back at some hours; left out, it plays the same at every hour. */
  byHour?: Record<Hour, number>;
  /**
   * The newer scores: the melody comes in short phrases that move by step and settle on a chord
   * note, with long rests between, rather than single notes drawn at random. Left out: Harbor's way.
   */
  phrases?: {
    lead: Lead;
    /** Chance that a chord carries a phrase at all. */
    often: number;
    /** Seconds per note, before rubato. */
    pace: number;
    /** How loud the melody is against the pad, by the hour; 0 leaves only the pad. */
    byHour?: Partial<Record<Hour, number>>;
  };
}

const SCORES: Record<PlaceId, Score> = {
  // D major: Dmaj9, Bm7, Gmaj7, Asus2. Quiet, a little hopeful.
  bedroom: { chords: [[50, 57, 61, 64], [47, 54, 57, 62], [43, 50, 54, 59], [45, 52, 57, 59]], scale: [66, 69, 71, 73, 74, 76, 78, 81], span: [15, 20], level: 0.55 },
  // A minor: Am9, Fmaj7, Cadd9, Em7. Outside, open, unresolved.
  street: { chords: [[45, 52, 55, 59], [41, 48, 52, 57], [48, 55, 60, 62], [40, 47, 55, 59]], scale: [64, 67, 69, 72, 74, 76, 79, 81], span: [13, 18], level: 0.8 },
  // E flat major: Ebmaj7, Cm7, Abmaj9, Bb7sus. Warm, indoors.
  cafe: { chords: [[51, 58, 62, 67], [48, 55, 58, 63], [44, 51, 55, 58], [46, 51, 53, 56]], scale: [63, 65, 67, 70, 72, 75, 77, 79], span: [14, 19], level: 0.7 },
  // F major: Fmaj9, Dm7, Bbmaj7, Csus2. The town in late light: wide and unhurried.
  town: { chords: [[41, 53, 57, 64], [50, 57, 60, 65], [46, 53, 57, 62], [48, 55, 60, 62]], scale: [65, 67, 69, 72, 74, 77, 79, 81], span: [16, 22], level: 0.6 },
  // G major: Gmaj7, Em9, Cmaj7, Dsus. Lamps and paper.
  // 6 dB under the habit of the other rooms: the shop is so quiet that more would sit on top of it.
  bookshop: { chords: [[43, 50, 54, 59], [40, 47, 55, 62], [48, 55, 59, 64], [50, 57, 62, 67]], scale: [67, 69, 71, 74, 76, 79, 81], span: [16, 21], level: 0.27 },
  // B flat major: Bbmaj7, Gm7, Ebmaj7, Fsus. Machines turning, nobody in a hurry.
  launderette: { chords: [[46, 53, 57, 62], [43, 50, 58, 65], [51, 58, 62, 67], [41, 48, 53, 60]], scale: [65, 67, 70, 72, 74, 77, 79], span: [15, 20], level: 0.55 },
  // D Dorian, all maj9 and add9 colour, the raised sixth (B) the only bright note: Dm9, G6/9,
  // Cmaj9, Fmaj9. Warm and plain; no augmented seconds, nothing that says "the Orient".
  redsea: {
    chords: [[38, 53, 57, 60, 64], [43, 50, 57, 59, 64], [36, 52, 55, 59, 62], [41, 52, 57, 60, 67]],
    scale: [62, 64, 65, 67, 69, 71, 72, 74, 76],
    span: [16, 22], level: 0.5, byHour: { golden: 0.72, night: 0.6, late: 0.45 },
    phrases: { lead: 'felt', often: 0.85, pace: 0.85 },
  },
  // A minor pentatonic and nothing else, voiced in open fourths: Am11, Cadd9, G sus (6/9), E7sus4.
  // Very sparse; at night only the pad is left, under the fire.
  siwa: {
    chords: [[45, 52, 55, 60, 62], [48, 55, 62, 64], [43, 50, 57, 60, 64], [40, 52, 57, 62, 67]],
    scale: [57, 60, 62, 64, 67, 69, 72, 74, 76],
    span: [22, 30], level: 0.42, byHour: { golden: 0.75, night: 0.7, late: 0.55 },
    phrases: { lead: 'pluck', often: 0.55, pace: 1.1, byHour: { late: 0 } },
  },
  // E flat major with a celesta-like bell voice up high: Ebmaj9, Abmaj9, Cm9, Bb11.
  stockholm: {
    chords: [[39, 55, 58, 62, 65], [44, 55, 60, 63, 70], [48, 51, 55, 58, 62], [46, 53, 56, 60, 63]],
    scale: [75, 77, 79, 82, 84, 86, 87, 89, 91],
    span: [16, 21], level: 0.5, byHour: { golden: 0.78, night: 0.75, late: 0.6 },
    phrases: { lead: 'celesta', often: 0.8, pace: 0.7 },
  },
};

/**
 * The town's score by the hour. After dark the ambience itself is quiet (crickets, the sea), so the
 * music, its reverb included, steps back to stay at least 9 dB under it.
 */
export const BY_HOUR: Record<Hour, number> = { golden: 1, night: 0.5, late: 0.3 };
SCORES.town.byHour = BY_HOUR;

/** How loud a place's score is at an hour; of the first six places only the town changes with the hour. */
export const musicLevel = (place: PlaceId, hour: Hour = 'golden'): number => SCORES[place].level * (SCORES[place].byHour?.[hour] ?? 1);

/** How loud a score's melody is against its pad at an hour (0 for pad only). */
export const leadLevel = (place: PlaceId, hour: Hour = 'golden'): number => SCORES[place].phrases?.byHour?.[hour] ?? 1;

/** The scales and chords, for checks: every melody note of every score sits in its scale. */
export const scoreOf = (place: PlaceId): Readonly<Score> => SCORES[place];

/**
 * A sparse generative bed: slow pad chords and, over them, a melody (Harbor's single felt notes, or
 * the newer scores' short phrases). Returns the melody's own level control, so the mixer can thin
 * the score to its pad under water. `beat` is accepted for scores that tell stretches apart.
 */
export function music(place: PlaceId, l: Layer, hour: Hour = 'golden', _beat: BeatId | null = null): { lead: GainNode } {
  const score = { ...SCORES[place], level: musicLevel(place, hour) };
  const lead = l.gain(1);
  let index = 0;
  let chord = score.chords[0];
  let last = 0;
  l.every(0, (t) => {
    chord = score.chords[index % score.chords.length];
    index += chance(0.15) ? 2 : 1;
    const span = rand(score.span[0], score.span[1]);
    const v = l.voice(t, 1, 0.6);
    const lp = v.filter('lowpass', 700, 0.4);
    lp.frequency.setValueAtTime(500, t);
    lp.frequency.linearRampToValueAtTime(rand(700, 1000), t + span * 0.5);
    lp.frequency.linearRampToValueAtTime(500, t + span + 5);
    // Five-note voicings are thinned per note so the pad is no louder than Harbor's four.
    const each = 4 / Math.max(4, chord.length);
    for (const n of chord) {
      const g = v.gain(0, lp);
      // Harbor's scores lift their low notes; the newer ones keep a low root soft, so it never booms.
      const low = score.phrases ? (n < 43 ? 0.7 : 1) : n < 48 ? 1.2 : 1;
      const level = 0.0055 * score.level * low * each;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(level, t + 4);
      g.gain.setValueAtTime(level, t + span);
      g.gain.linearRampToValueAtTime(0, t + span + 5);
      for (const cents of [-5, 5]) v.osc('triangle', midi(n) * Math.pow(2, cents / 1200), t, span + 5.1, g);
    }
    if (score.phrases) {
      const k = score.phrases.byHour?.[hour] ?? 1;
      if (k > 0 && chance(score.phrases.often)) phrase(l, t + rand(2.5, span * 0.3), chord, score, k, lead);
      // A long chord may carry an answer later on, lower and softer.
      if (k > 0 && span > 18 && chance(score.phrases.often * 0.5)) phrase(l, t + span * rand(0.6, 0.72), chord, score, k * 0.75, lead);
    }
    l.hold(v);
    return span;
  });
  if (score.phrases) return { lead };
  l.every(1.5, (t) => {
    if (chance(0.28)) return rand(2, 4);
    const tones = new Set(chord.map((n) => n % 12));
    const pool = chance(0.7) ? score.scale.filter((n) => tones.has(n % 12)) : score.scale;
    let note = pick(pool.length ? pool : score.scale);
    if (note === last) note = pick(score.scale);
    last = note;
    const v = l.voice(t, 1, 0.7, lead);
    const velocity = rand(0.5, 1) * score.level;
    felt(v, t, note, 0.016 * velocity, rand(2.8, 4));
    if (chance(0.18)) {
      const below = score.scale.filter((n) => n < note - 2 && n > note - 10 && tones.has(n % 12));
      if (below.length) felt(v, t + rand(0.01, 0.04), pick(below), 0.011 * velocity, 3);
    }
    if (chance(0.12)) {
      // A short answering figure.
      const next = score.scale[Math.max(0, score.scale.indexOf(note) - 1)];
      felt(v, t + rand(0.4, 0.7), next, 0.011 * velocity, 3);
    }
    l.hold(v);
    return rand(1.8, 5);
  });
  return { lead };
}

/**
 * The notes of one phrase over a chord: two to five, starting and ending on a chord note, moving by
 * step (now and then a third), a gently uneven pulse and a long last note. Pure given `rnd`.
 */
export function phraseNotes(chord: readonly number[], scale: readonly number[], pace: number, rnd: () => number = Math.random): { at: number; note: number; len: number }[] {
  const tones = new Set(chord.map((n) => n % 12));
  const home = scale.map((n, i) => (tones.has(n % 12) ? i : -1)).filter((i) => i >= 0);
  if (!home.length) return [];
  const count = 2 + Math.floor(rnd() * 4);
  let i = home[Math.floor(rnd() * home.length)];
  const out: { at: number; note: number; len: number }[] = [];
  let at = 0;
  for (let k = 0; k < count; k++) {
    const lastNote = k === count - 1;
    if (lastNote) {
      // Settle on the nearest chord note.
      let best = home[0];
      for (const h of home) if (Math.abs(h - i) < Math.abs(best - i)) best = h;
      i = best;
    }
    const len = pace * (lastNote ? 2.4 : 0.7 + rnd() * 0.7);
    out.push({ at, note: scale[i], len });
    at += len * (lastNote ? 1 : 1);
    const step = rnd() < 0.2 ? 2 : 1;
    const dir = i <= 1 ? 1 : i >= scale.length - 2 ? -1 : rnd() < 0.55 ? -1 : 1;
    i = Math.max(0, Math.min(scale.length - 1, i + dir * step));
  }
  return out;
}

function phrase(l: Layer, t: number, chord: readonly number[], score: Score & { phrases?: Score['phrases'] }, k: number, to: AudioNode): void {
  const p = score.phrases!;
  const v = l.voice(t, 1, 0.75, to);
  const velocity = score.level * k;
  for (const n of phraseNotes(chord, score.scale, p.pace)) {
    const at = t + n.at + rand(-0.03, 0.05);
    const lv = velocity * rand(0.7, 1);
    if (p.lead === 'celesta') celesta(v, at, n.note, 0.012 * lv, n.len);
    else if (p.lead === 'pluck') pluck(v, at, n.note, 0.02 * lv, n.len);
    else felt(v, at, n.note, 0.016 * lv, Math.max(2.4, n.len * 1.6));
  }
  l.hold(v);
}

/** A celesta: a struck steel bar over a wooden resonator. Pure, round fundamental, a glassy tick at the start, a short bloom. */
export function celesta(v: Voice, t: number, note: number, level: number, length = 2): void {
  const f = midi(note);
  const decay = Math.min(3.2, 1.4 + length * 0.6);
  v.osc('sine', f, t, decay + 0.05, v.hit(t, 0.002, level, decay));
  v.osc('sine', f * 2.005, t, decay * 0.4 + 0.05, v.hit(t, 0.002, level * 0.18, decay * 0.4));
  // The bar's own first overtone, high and very short: the "tink".
  if (f * 2.76 < v.ctx.sampleRate * 0.45) v.osc('sine', f * 2.76, t, 0.2, v.hit(t, 0.001, level * 0.22, 0.15));
  if (f * 5.4 < v.ctx.sampleRate * 0.45) v.osc('sine', f * 5.4, t, 0.08, v.hit(t, 0.0008, level * 0.08, 0.05));
}

/** A soft plucked string, felt-muted: a quick bright edge that rounds off at once. */
export function pluck(v: Voice, t: number, note: number, level: number, length = 2): void {
  const f = midi(note);
  const lp = v.filter('lowpass', f * 6, 0.6);
  lp.frequency.setValueAtTime(Math.min(f * 8, 6000), t);
  lp.frequency.setTargetAtTime(f * 1.8, t + 0.005, 0.12);
  const decay = Math.min(3.5, 1.6 + length * 0.5);
  [1, 2, 3, 4].forEach((r, i) => v.osc(i ? 'sine' : 'triangle', f * r * (1 + i * 0.0008), t, decay + 0.05, v.hit(t, 0.006, level * [1, 0.5, 0.25, 0.12][i], decay / (1 + i * 0.7), lp)));
  burst(v, t, 'bandpass', Math.min(f * 4, 5000), 1.5, 0.003, 0.012, level * 0.2, 'white', lp);
}
