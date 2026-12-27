import type { PlaceId } from '../places/place';

interface RoomShape {
  /** Seconds to fall 60 dB. */
  rt60: number;
  /** Brightness at the start and end of the tail, in Hz. */
  bright: number;
  dark: number;
  /** Discrete early reflections: [delay s, level]. */
  early: [number, number][];
  predelay: number;
}

const ROOMS: Record<PlaceId, RoomShape> = {
  // A small furnished bedroom: short, soft, close reflections.
  bedroom: { rt60: 0.55, bright: 6000, dark: 1800, early: [[0.004, 0.5], [0.009, 0.35], [0.013, 0.3], [0.021, 0.2]], predelay: 0.003 },
  // Wet street between buildings: little diffuse tail, distinct slaps off facades.
  street: { rt60: 1.5, bright: 5000, dark: 900, early: [[0.028, 0.35], [0.061, 0.22], [0.093, 0.16], [0.14, 0.1]], predelay: 0.012 },
  // Cafe: hard surfaces, glass and tile, a lively but short room.
  cafe: { rt60: 0.95, bright: 8000, dark: 2400, early: [[0.007, 0.45], [0.015, 0.4], [0.024, 0.3], [0.034, 0.2]], predelay: 0.005 },
  // Open air between low houses, with the sea on one side.
  town: { rt60: 1.1, bright: 4200, dark: 900, early: [[0.045, 0.16], [0.09, 0.1]], predelay: 0.02 },
  // Shelves of paper swallow almost everything.
  bookshop: { rt60: 0.4, bright: 5000, dark: 1400, early: [[0.006, 0.3], [0.014, 0.2]], predelay: 0.004 },
  // Tile, steel drums and glass.
  launderette: { rt60: 1.2, bright: 8500, dark: 2600, early: [[0.006, 0.5], [0.013, 0.45], [0.022, 0.35], [0.035, 0.22]], predelay: 0.004 },
  // Marsa Sadaf: open air by the sea, low whitewashed walls close by in the lanes giving one short slap.
  redsea: { rt60: 0.9, bright: 5000, dark: 1100, early: [[0.016, 0.28], [0.034, 0.14], [0.07, 0.07]], predelay: 0.008 },
  // Siwa: dry mud-brick walls and then the desert; almost nothing comes back, and what does is far and dark.
  siwa: { rt60: 0.6, bright: 3600, dark: 800, early: [[0.024, 0.12], [0.11, 0.05]], predelay: 0.012 },
  // Gamla stan: tall stone in narrow lanes slaps back quickly, but snow on every ledge eats the highs.
  stockholm: { rt60: 1.25, bright: 3200, dark: 700, early: [[0.011, 0.34], [0.023, 0.24], [0.04, 0.16], [0.062, 0.09]], predelay: 0.004 },
};

/** A stereo impulse response: decaying noise that darkens over time, plus early reflections. */
export function impulse(ctx: BaseAudioContext, place: PlaceId): AudioBuffer {
  const r = ROOMS[place];
  const rate = ctx.sampleRate;
  const n = Math.floor((r.rt60 * 1.1 + r.predelay) * rate);
  const buffer = ctx.createBuffer(2, n, rate);
  for (let c = 0; c < 2; c++) {
    const d = buffer.getChannelData(c);
    const start = Math.floor(r.predelay * rate);
    let low = 0;
    for (let i = start; i < n; i++) {
      const t = (i - start) / rate;
      const decay = Math.exp((-6.9 * t) / r.rt60);
      const cutoff = r.dark + (r.bright - r.dark) * Math.exp((-3 * t) / r.rt60);
      const a = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
      low += a * (Math.random() * 2 - 1 - low);
      // Fade in over a few milliseconds so the diffuse tail grows out of the reflections.
      d[i] = low * decay * Math.min(1, t / 0.012);
    }
    for (const [delay, level] of r.early) {
      const i = Math.floor((r.predelay + delay * (c === 0 ? 1 : 1.13)) * rate);
      if (i < n) d[i] += level * (Math.random() < 0.5 ? -1 : 1);
    }
    let sum = 0;
    for (let i = 0; i < n; i++) sum += d[i] * d[i];
    const g = 1 / Math.sqrt(sum || 1);
    for (let i = 0; i < n; i++) d[i] *= g;
  }
  return buffer;
}

export const tail = (place: PlaceId): number => ROOMS[place].rt60 * 1.1 + ROOMS[place].predelay;
