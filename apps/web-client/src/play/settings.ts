import type { Quality } from '../render/stage';
import { JOURNEYS, type JourneyId } from './beats';
import { newEvening, readEvening, type Evening } from './journal';

export interface Settings {
  volume: number;
  sensitivity: number;
  invertY: boolean;
  reduceMotion: boolean;
  largeText: boolean;
  quality: Quality;
  /** The player picked the picture quality, so it is never lowered for them. */
  qualityChosen: boolean;
}

/**
 * One journey's progress. `chapter` is the beat to go on from; `choices` are the answers given
 * in Harbor's three chapters (empty for the other journeys, which have no chapter question).
 */
export interface Save {
  chapter: number;
  choices: (0 | 1 | null)[];
  evening: Evening;
  /** The last picture taken in this journey, a small JPEG data URL, shown on its title card. */
  card?: string;
}

const KEY = 'echo.settings.v1';
/** Which journey was played last on this machine. */
const LAST = 'echo.journey';

function read<T extends object>(key: string, fallback: T): T {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<T> | null;
    return raw && typeof raw === 'object' ? { ...fallback, ...raw } : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: object): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: play without saving */ }
}

export function loadSettings(): Settings {
  const touch = matchMedia('(pointer: coarse)').matches;
  const base: Settings = {
    volume: 0.8, sensitivity: 1, invertY: false, reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, largeText: false,
    quality: touch ? 'low' : 'high', qualityChosen: false,
  };
  // Stored values can be stale or edited by hand, so each one has to earn its place.
  const s = read<Settings>(KEY, base);
  const number = (x: unknown, lo: number, hi: number, or: number): number => (typeof x === 'number' && Number.isFinite(x) ? Math.min(Math.max(x, lo), hi) : or);
  const flag = (x: unknown, or: boolean): boolean => (typeof x === 'boolean' ? x : or);
  return {
    volume: number(s.volume, 0, 1, base.volume),
    sensitivity: number(s.sensitivity, 0.2, 3, base.sensitivity),
    invertY: flag(s.invertY, base.invertY),
    reduceMotion: flag(s.reduceMotion, base.reduceMotion),
    largeText: flag(s.largeText, base.largeText),
    quality: s.quality === 'low' || s.quality === 'medium' || s.quality === 'high' ? s.quality : base.quality,
    qualityChosen: flag(s.qualityChosen, false),
  };
}
export const saveSettings = (s: Settings): void => write(KEY, s);

/** The play recorder's own switch (src/review/recorder.ts reads it when the game starts). */
const PLAY_LOG = 'echo.review';

/** Whether a play log is kept. Unset, it follows the recorder's default: on while developing. */
let thisTime: boolean | null = null;
export function playLog(dev = import.meta.env.DEV): boolean {
  // The address says so for this visit (?review=1 or 0), unless the switch was used since.
  if (thisTime !== null) return thisTime;
  const q = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('review');
  if (q === '0' || q === 'off') return false;
  if (q === '1' || q === 'on') return true;
  try {
    const v = localStorage.getItem(PLAY_LOG);
    if (v === 'on') return true;
    if (v === 'off') return false;
  } catch { /* private mode */ }
  // Automated browsers stay quiet unless asked, so test runs do not fill playlogs/.
  return dev && !(typeof navigator !== 'undefined' && navigator.webdriver);
}
export function setPlayLog(on: boolean): void {
  if (typeof location !== 'undefined') thisTime = on;
  try { localStorage.setItem(PLAY_LOG, on ? 'on' : 'off'); } catch { /* private mode: nothing is kept anyway */ }
}

/** How many answers a journey keeps: Harbor's three chapters, none elsewhere. */
const answers = (journey: JourneyId): number => (journey === 'harbor' ? 3 : 0);

/** A journey's progress as it starts. */
export const newSave = (journey: JourneyId = 'harbor'): Save => ({ chapter: 0, choices: Array<null>(answers(journey)).fill(null), evening: newEvening() });

/** Pictures are kept only when they are what the game itself writes: a small JPEG data URL. */
const CARD = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
const CARD_LIMIT = 60_000;

/** A journey's save, every field checked, the chapter clamped to that journey's stretches. */
export function loadSave(journey: JourneyId = 'harbor'): Save {
  const s = read<Save>(JOURNEYS[journey].save, newSave(journey));
  const chapter = Number.isInteger(s.chapter) && s.chapter >= 0 && s.chapter < JOURNEYS[journey].beats.length ? s.chapter : 0;
  const choices = Array.from({ length: answers(journey) }, (_, i) => (s.choices?.[i] === 0 || s.choices?.[i] === 1 ? s.choices[i] : null));
  const out: Save = { chapter, choices, evening: readEvening(s.evening) };
  if (typeof s.card === 'string' && s.card.length < CARD_LIMIT && CARD.test(s.card)) out.card = s.card;
  return out;
}
export const writeSave = (s: Save, journey: JourneyId = 'harbor'): void => write(JOURNEYS[journey].save, s);

/** One object per journey for the life of the page: main, Game and the Director all read the same one. */
export interface SaveStore {
  /** Loads once, then always returns the same object. */
  get(journey: JourneyId): Save;
  write(journey: JourneyId): void;
  /** Starts the journey afresh in the same object (nobody holds a stale copy), then writes it. The card picture stays. */
  reset(journey: JourneyId): void;
  /** The journey played last on this machine, Harbor if none. */
  last(): JourneyId;
  played(journey: JourneyId): void;
}

export function saveStore(): SaveStore {
  const saves = new Map<JourneyId, Save>();
  const get = (journey: JourneyId): Save => {
    let s = saves.get(journey);
    if (!s) { s = loadSave(journey); saves.set(journey, s); }
    return s;
  };
  return {
    get,
    write: (journey) => writeSave(get(journey), journey),
    reset: (journey) => {
      const s = get(journey);
      const fresh = newSave(journey);
      s.chapter = fresh.chapter;
      s.choices = fresh.choices;
      s.evening = fresh.evening;
      writeSave(s, journey);
    },
    last: () => {
      try {
        const id = localStorage.getItem(LAST);
        if (id && Object.hasOwn(JOURNEYS, id)) return id as JourneyId;
      } catch { /* private mode */ }
      return 'harbor';
    },
    played: (journey) => { try { localStorage.setItem(LAST, journey); } catch { /* private mode */ } },
  };
}

/** A place in a journey, as a reload or a failed load comes back to it. */
export interface At { journey: JourneyId; index: number }

/** Written to echo.resume (sessionStorage) as "<journey>:<index>". */
export const resumeKey = (at: At): string => `${at.journey}:${at.index}`;

/** Where a reload should go back to, or null. A bare number is Harbor's, from tabs opened before journeys existed. */
export function readResume(raw: string | null): At | null {
  if (!raw) return null;
  const parts = raw.includes(':') ? raw.split(':') : ['harbor', raw];
  if (parts.length !== 2) return null;
  const [a, b] = parts;
  const index = Number(b);
  if (!Object.hasOwn(JOURNEYS, a) || b.trim() === '' || !Number.isInteger(index)) return null;
  const journey = a as JourneyId;
  return index >= 0 && index < JOURNEYS[journey].beats.length ? { journey, index } : null;
}

/** One step cheaper, or null at the bottom. */
export const cheaper = (q: Quality): Quality | null => (q === 'high' ? 'medium' : q === 'medium' ? 'low' : null);

/**
 * Watches real frame times. Reports once when the frame rate has stayed under the
 * limit for a whole window, then waits a fresh window before it can report again.
 */
export class FrameGuard {
  private time = 0;
  private frames = 0;
  private warm = 0;

  constructor(private readonly fps = 45, private readonly seconds = 3, private readonly warmUp = 2) {}

  /** Forget what was measured, for example after a load, a pause or a resize. */
  reset(): void {
    this.time = 0;
    this.frames = 0;
    this.warm = 0;
  }

  /** Feed the real time of one frame; true when the picture should get cheaper. */
  tick(dt: number): boolean {
    // A long stall is a hidden tab or a breakpoint, not a slow GPU.
    if (!(dt > 0) || dt > 0.5) { this.reset(); return false; }
    // New shaders and textures make the first moments slow on every machine.
    if (this.warm < this.warmUp) { this.warm += dt; return false; }
    this.time += dt;
    this.frames++;
    if (this.time < this.seconds) return false;
    const slow = this.frames / this.time < this.fps;
    this.time = 0;
    this.frames = 0;
    if (slow) this.warm = 0;
    return slow;
  }
}
