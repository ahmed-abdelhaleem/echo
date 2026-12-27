/**
 * The first minutes teach by doing. A hint appears only when it matters (a prompt is on
 * screen, the car is near), stays at most a little while, and is never shown again once
 * the player has done the thing. Never more than one at a time.
 */
export type HintId = 'move' | 'look' | 'interact' | 'answer' | 'journal' | 'car' | 'drive';
export type Device = 'keys' | 'touch' | 'pad';

/** How a key is written for the device in hand. */
const PAD_KEYS: Record<string, string> = { E: 'A', F: 'Y', 1: '◀', 2: '▲', 3: '▶' };
export const keyLabel = (device: Device, key: string): string => (device === 'pad' ? PAD_KEYS[key] ?? key : key);

/** Anything holding a key cap: a prompt or reply button that knows its key. */
export interface KeyCap { dataset: { key?: string }; querySelector(s: 'kbd'): { textContent: string | null } | null }

/**
 * Write the keys for a new device into buttons already on screen. The buttons themselves
 * stay, so a tap that switched the device still lands on the button it pressed.
 */
export function relabel(buttons: Iterable<KeyCap>, device: Device): void {
  for (const b of buttons) {
    const k = b.querySelector('kbd');
    const key = b.dataset.key;
    if (!k || key === undefined) continue;
    const label = keyLabel(device, key);
    if (k.textContent !== label) k.textContent = label;
  }
}

/** What the game looks like to the hints this frame. Distances are summed, in metres and radians. */
export interface HintWorld {
  playing: boolean;
  driving: boolean;
  walked: number;
  looked: number;
  drove: number;
  /** Something can be done with E right now (not counting what is always at hand, like the phone's camera). */
  prompt: boolean;
  replies: boolean;
  carNear: boolean;
  /** Seconds in play this session. */
  time: number;
}

export const HINT_TEXT: Record<HintId, Record<Device, [keys: string, text: string]>> = {
  move: { keys: ['W A S D', 'to walk. Shift to hurry.'], touch: ['', 'Left thumb to walk.'], pad: ['L', 'Left stick to walk.'] },
  look: { keys: ['Mouse', 'to look around. Click the picture first.'], touch: ['', 'Drag with the right thumb to look around.'], pad: ['R', 'Right stick to look around.'] },
  interact: { keys: ['E', 'to do what is shown at the bottom.'], touch: ['', 'Tap the button at the bottom to do it.'], pad: ['A', 'to do what is shown at the bottom.'] },
  answer: { keys: ['1 2 3', 'to answer, while you keep moving.'], touch: ['', 'Tap an answer to say it.'], pad: ['◀ ▲ ▶', 'to answer, while you keep moving.'] },
  journal: { keys: ['J', 'opens the journal and the map of Harbor.'], touch: ['', 'The book at the top opens the journal and the map.'], pad: ['View', 'opens the journal and the map of Harbor.'] },
  car: { keys: ['E', 'by the car door to get in and drive.'], touch: ['', 'Walk up to the car and tap Get in to drive.'], pad: ['A', 'by the car door to get in and drive.'] },
  drive: { keys: ['W S', 'to drive and brake, A D to steer. Stop to get out or off.'], touch: ['', 'Left thumb drives and steers. Stop to get out or off.'], pad: ['L', 'Left stick drives and steers. Stop to get out or off.'] },
};

/**
 * The line for a hint in the place being played. The journal's names the place's own chart
 * ("the map of Siwa", from the sheet's name "Map of Siwa"); left out, Harbor's. For Harbor and
 * every other hint the table's own object comes back; for another chart a new one each call,
 * so whoever shows it keeps it (the screen tells a new line by identity).
 */
export function hintText(id: HintId, map?: string | null): KeyHelp {
  if (id !== 'journal' || !map || map === 'Map of Harbor') return HINT_TEXT[id];
  const name = map.charAt(0).toLowerCase() + map.slice(1);
  const swap = ([keys, text]: [string, string]): [string, string] => [keys, text.replace('the map of Harbor', `the ${name}`)];
  const t = HINT_TEXT.journal;
  return { keys: swap(t.keys), touch: swap(t.touch), pad: swap(t.pad) };
}

/** Done when the summed amount passes this. */
const ENOUGH = { walked: 4, looked: 1.4, drove: 40 };
/** Shown at least this long so it can be read, at most this long, then resting a while. */
const MIN = 2.5;
const MAX = 14;
const REST = 45;
const KEY = 'echo.hints';

export class Hints {
  readonly learned = new Set<HintId>();
  private current: HintId | null = null;
  private shown = 0;
  private resting = new Map<HintId, number>();
  private clock = 0;

  constructor(private readonly store: Pick<Storage, 'getItem' | 'setItem'> | null = null) {
    try {
      const raw = JSON.parse(store?.getItem(KEY) ?? '[]') as unknown;
      if (Array.isArray(raw)) for (const id of raw) if (typeof id === 'string' && id in HINT_TEXT) this.learned.add(id as HintId);
    } catch { /* a broken entry teaches everything again */ }
  }

  learn(id: HintId): void {
    if (this.learned.has(id)) return;
    this.learned.add(id);
    if (this.current === id) this.current = null;
    try { this.store?.setItem(KEY, JSON.stringify([...this.learned])); } catch { /* private mode: they come back next time */ }
  }

  /** Teach everything again, from the pause menu or a fresh install. */
  forget(): void {
    this.learned.clear();
    this.resting.clear();
    this.current = null;
    try { this.store?.setItem(KEY, '[]'); } catch { /* nothing kept */ }
  }

  /** Whether a hint would help now, in order of what matters most. */
  private wanted(w: HintWorld): HintId | null {
    if (!w.playing) return null;
    const due = (id: HintId): boolean => !this.learned.has(id) && (this.resting.get(id) ?? -1) <= this.clock;
    if (w.driving) return due('drive') ? 'drive' : null;
    if (w.replies && due('answer')) return 'answer';
    if (w.prompt && due('interact')) return 'interact';
    if (w.time > 1.5 && due('move')) return 'move';
    if (this.learned.has('move') && w.time > 6 && due('look')) return 'look';
    if (w.carNear && due('car')) return 'car';
    if (w.time > 100 && due('journal')) return 'journal';
    return null;
  }

  /** The hint to show this frame, or null. */
  update(w: HintWorld, dt: number): HintId | null {
    this.clock += dt;
    if (w.walked > ENOUGH.walked) this.learn('move');
    if (w.looked > ENOUGH.looked) this.learn('look');
    if (w.drove > ENOUGH.drove) this.learn('drive');
    if (w.driving) this.learn('car');
    const want = this.wanted(w);
    if (this.current) {
      this.shown += dt;
      // A hint about something on screen goes with it at once (the replies answered or walked past);
      // the others stay long enough to be read.
      const gone = (this.current === 'answer' && !w.replies) || (this.current === 'interact' && !w.prompt) || (this.current === 'car' && !w.carNear);
      const stale = want !== this.current && (this.shown > MIN || gone);
      if (this.shown > MAX) this.resting.set(this.current, this.clock + REST);
      if (this.shown > MAX) { this.current = null; return null; }
      if (stale || !w.playing) this.current = null; else return this.current;
    }
    if (want) { this.current = want; this.shown = 0; }
    return this.current;
  }
}

/** Help for the keys of something being done right now, written for each device. */
export type KeyHelp = Record<Device, [keys: string, text: string]>;

let help: KeyHelp | null = null;
/**
 * Framing a picture or playing the piano: the keys that do it go in the hint line while it
 * lasts, so the prompt bar can say how to stop. Null when it is over.
 */
export function showKeyHelp(h: KeyHelp | null): void { help = h; }
export const keyHelp = (): KeyHelp | null => help;

/** How many times the quiet word about moving on is said, ever. */
export const LOOK_CUE_TIMES = 2;
const LOOK_KEY = 'echo.lookcue';
export const LOOK_CUE: KeyHelp = {
  keys: ['W A S D', 'Moving carries on.'], touch: ['', 'Moving carries on.'], pad: ['L', 'Moving carries on.'],
};

/**
 * The first times a close look begins (a hand on something, a thing picked up, a seat taken),
 * a quiet word that moving carries on. It goes after a few seconds or when the look ends.
 */
export class LookCue {
  private told: number;
  private looking = 0;
  private on = false;

  constructor(private readonly store: Pick<Storage, 'getItem' | 'setItem'> | null = null) {
    let n = 0;
    try { n = Number(store?.getItem(LOOK_KEY) ?? 0) || 0; } catch { /* told again */ }
    this.told = n;
  }

  /** `looking`: a close look is going on this frame. True while the cue should show. */
  update(looking: boolean, dt: number): boolean {
    if (!looking) { this.looking = 0; this.on = false; return false; }
    const was = this.looking;
    this.looking += dt;
    // Only a look that lasts: walking up to something and breaking off is not one.
    if (was < 0.6 && this.looking >= 0.6 && this.told < LOOK_CUE_TIMES) {
      this.told++;
      this.on = true;
      try { this.store?.setItem(LOOK_KEY, String(this.told)); } catch { /* private mode */ }
    }
    if (this.on && this.looking > 5.5) this.on = false;
    return this.on;
  }

  forget(): void {
    this.told = 0;
    try { this.store?.setItem(LOOK_KEY, '0'); } catch { /* nothing kept */ }
  }
}

/**
 * The car the car hint is about: the first thing in the place with doors to get in by. A place
 * with only a bicycle, a sled or a boat (Marsa Sadaf has a bicycle and nothing else) has none,
 * and the hint about a car door is never shown beside one of those.
 */
export function hintCar<V extends object>(vehicles: readonly V[] | undefined): V | null {
  return vehicles?.find((v) => ((v as { kind?: string }).kind ?? 'car') === 'car') ?? null;
}

/**
 * Whether the parked car is worth a hint: close, and ahead of the camera rather than behind
 * it or round a corner. `yaw` is the camera's heading; the camera sits a little behind `me`.
 */
export function carInView(me: { x: number; z: number }, car: { x: number; z: number }, yaw: number, reach = 8): boolean {
  if (Math.hypot(car.x - me.x, car.z - me.z) > reach) return false;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = car.x - (me.x - fx * 2.5);
  const rz = car.z - (me.z - fz * 2.5);
  const along = rx * fx + rz * fz;
  const across = Math.abs(rx * fz - rz * fx);
  return along > 1 && across < along * 0.85;
}
