import { Vector3, type PerspectiveCamera } from 'three';
import type { PlaceId } from '../places/place';
import { dayWord, type JourneyId } from '../play/beats';
import type { Road } from '../open/types';
import { ROADS } from '../places/town-plan';
import type { Echo, MomentState } from '../play/journal';
import { playLog, setPlayLog, type Settings } from '../play/settings';
import { carInView, hintCar, hintText, type HintId, Hints, keyHelp, keyLabel, LOOK_CUE, LookCue, relabel, type Device, type KeyHelp } from './hints';
import { HARBOR_SHEET, PlaceMap, heading } from './map';
import type { MapSheet } from './map-sheet';
import { StreetWatch, listed, roadNotes, tellBack } from './tell';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** `far` marks stay on the edge of the picture when their target is out of view. */
export interface Mark { id: string; at: Vector3; strength: number; goal: boolean; far?: boolean; label?: string }

/** Something to answer. Without a title it is just talk. */
/** `who`: whose question it is, shown small above the replies when it is not plain from the picture. */
export interface Question { title?: string; text?: string; options: string[]; who?: string }

export interface JournalView {
  place: PlaceId;
  /** Whose day it is: the words follow (an evening in Harbor, a day elsewhere). Harbor when left out. */
  journey?: JourneyId;
  /** The chart of an open place; left out, Harbor's town still gets its own until it carries one. */
  sheet?: MapSheet | null;
  /** Extra lists for the place, such as what was seen on the reef. */
  lists?: { title: string; rows: string[] }[];
  title: string;
  objective: string;
  player: { x: number; z: number; yaw: number };
  goal: { x: number; z: number } | null;
  car: { x: number; z: number } | null;
  /** Leaving this part ends the evening. */
  last: boolean;
  /** Title of the part that comes next, for the skip button's plain words. Found from the title when left out. */
  next?: string;
  around: { id: string; title: string; notice: string; at: { x: number; z: number }; state: MomentState | null }[];
  echoes: Echo[];
  guided: string | null;
  skip: () => void;
  dismiss: (id: string) => void;
  guide: (id: string) => void;
  close: () => void;
}
export interface Action { key: string; label: string; run: () => void; /** Always at hand wherever the player goes (the phone's camera): no hint to press its key. */ ambient?: boolean }

/** What the screen watches of the game each frame, to teach, to name streets and to measure distances. */
export interface Watched {
  mode: string;
  paused: boolean;
  car: { speed: number; position: Vector3 } | null;
  place?: { id: string; playerName: string; actors: { name: string; person: { position: Vector3 } }[]; vehicles?: { position: Vector3 }[]; open?: { roads: readonly Road[]; map?: { name: string } } };
  /** False while getting into a car is not on offer (hands full, on the ice, in the water, somebody waiting for an answer): no hint about its door then. Left out: offered. */
  carOffered?: boolean;
  rig: { yaw: number };
}

const SCREENS = ['title', 'loading', 'pause', 'journal', 'ending', 'error'] as const;
type Screen = (typeof SCREENS)[number];

/** The chart a journal shows for a place: its own, or Harbor's for the town until the town carries one. */
export const sheetFor = (place: PlaceId, sheet: MapSheet | null | undefined): MapSheet | null => sheet ?? (place === 'town' ? HARBOR_SHEET : null);

/** The roads a place names while driving, by the same rule. */
export const roadsFor = (place: { id: string; open?: { roads: readonly Road[] } }): readonly Road[] => place.open?.roads ?? (place.id === 'town' ? ROADS : []);

/** Words that follow the journey: Harbor is one evening, the others a day. */
export function dayWords(journey: JourneyId = 'harbor'): { back: string; now: string; young: string; end: string; endSure: string; endNote: string; endConfirm: string; next: string; eyebrow: string; lede: string; quiet: string; heading: string } {
  const day = dayWord(journey);
  return {
    now: day === 'evening' ? 'Tonight' : 'Today',
    young: `Nothing yet. The ${day} is still young.`,
    end: `End the ${day}`,
    endSure: `Yes, end the ${day}`,
    endNote: `This is the last part. The ${day} ends here and is told back to you.`,
    endConfirm: `Sure? Press it again to end the ${day}, or stay here.`,
    next: `the next part of the ${day}`,
    eyebrow: `The end of the ${day}`,
    // The other journeys' heading already says "told back".
    lede: day === 'evening' ? 'The evening, told back in the order it happened.' : 'In the order it happened.',
    back: `Back to the ${day}`,
    quiet: `Nothing was told back this time. The ${day} went by quietly, and that is ${day === 'evening' ? 'an evening' : 'a day'} too.`,
    heading: 'What you left behind',
  };
}

const STATE_WORDS: Record<MomentState, string> = { noticed: 'noticed', joined: 'going on', done: 'done', left: 'passed by', dismissed: 'left be' };

/**
 * How a moment is named in the journal. Until it is met only what can be seen from there is
 * given (its notice line), never its title, which can tell what it turns into.
 */
export const teaser = (m: { title: string; notice: string; state: MomentState | null }): string => (m.state ? m.title : m.notice);

/** Things not met yet that the journal lists by name; the rest wait until the player comes near. */
export const UNMET_SHOWN = 4;

/**
 * What "Around you" lists: everything met and not left be, plus the few nearest things not met
 * yet (and the one being guided to). Nearest first. `more` counts what is left out.
 */
export function aroundList<M extends { id: string; at: { x: number; z: number }; state: MomentState | null }>(around: readonly M[], player: { x: number; z: number }, guided: string | null, unmet = UNMET_SHOWN): { shown: { m: M; d: number }[]; more: number } {
  const all = around.filter((m) => m.state !== 'dismissed')
    .map((m) => ({ m, d: Math.hypot(m.at.x - player.x, m.at.z - player.z) }))
    .sort((a, b) => a.d - b.d);
  let left = unmet;
  let more = 0;
  const shown = all.filter(({ m }) => {
    if (m.state || m.id === guided) return true;
    if (left > 0) { left--; return true; }
    more++;
    return false;
  });
  return { shown, more };
}

interface Line { el: HTMLElement; dir: HTMLElement; at: () => Vector3; w: number; h: number; x: number; y: number; shown: boolean; room: boolean }
interface Box { l: number; t: number; r: number; b: number }

const v = new Vector3();
const cam = new Vector3();
const lastSeen = new Vector3();
const lastCar = new Vector3();
const overlap = (a: Box, b: Box, gap: number): boolean => a.l < b.r + gap && a.r > b.l - gap && a.t < b.b + gap && a.b > b.t - gap;
const metres = (d: number): string => `${d < 100 ? Math.round(d) : Math.round(d / 5) * 5} m`;
const smooth = (a: number, b: number, x: number): number => { const k = Math.min(Math.max((x - a) / (b - a), 0), 1); return k * k * (3 - 2 * k); };

/** Everything drawn over the picture. Plain DOM so it scales, wraps and reads aloud. */
export class Hud {
  private readonly marks = new Map<string, HTMLElement>();
  private actions: Action[] = [];
  private promptKey = '';
  readonly hints = new Hints(((): Storage | null => { try { return localStorage; } catch { return null; } })());
  private source: Watched | null = null;
  private device: Device = 'keys';

  constructor() {
    $('actions').addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      const a = b ? this.actions[Number(b.dataset.i)] : undefined;
      if (a) this.once(a);
    });
    // The keys shown follow whatever was touched last.
    addEventListener('pointerdown', (e) => this.use(e.pointerType === 'touch' ? 'touch' : 'keys'), true);
    addEventListener('keydown', () => this.use('keys'), true);
    addEventListener('gamepadconnected', () => this.use('pad'));
    if (matchMedia('(pointer: coarse)').matches) this.use('touch');
    addEventListener('resize', () => { this.measured = false; this.boxesAge = 99; for (const l of this.lines) l.shown = false; });
  }

  private use(d: Device): void {
    if (d === this.device) return;
    this.device = d;
    document.body.classList.toggle('touch', d === 'touch');
    document.body.classList.toggle('pad', d === 'pad');
    this.hintShown = null;
    // Only the key caps change. Rebuilding the buttons here, on pointerdown, would take the
    // button away from under the finger: the tap would be lost, or land twice.
    relabel($('actions').querySelectorAll('button'), d);
    relabel($('replies-list').querySelectorAll('button'), d);
    this.boxesAge = 99;
  }

  private keyLabel(k: string): string { return keyLabel(this.device, k); }

  /** Let the screen follow the game: who the player is, whether they drive, which way they look. */
  watch(source: Watched): void { this.source = source; }

  show(screen: Screen | null): void {
    for (const id of SCREENS) {
      const el = $(id);
      el.classList.toggle('on', id === screen);
      el.inert = id !== screen;
    }
    document.body.classList.toggle('playing', screen === null);
    $('hud').inert = screen !== null;
    if (screen && screen !== 'loading') this.focusFirst($(screen));
  }

  /** The menu that keys and pad directions move through right now, if any. */
  menu(): HTMLElement | null {
    for (const id of SCREENS) if (id !== 'loading' && $(id).classList.contains('on')) return $(id);
    return null;
  }

  private controls(menu: HTMLElement): HTMLElement[] {
    return [...menu.querySelectorAll<HTMLElement>('button, input, select')].filter((e) => !(e as HTMLButtonElement).disabled && e.offsetParent !== null && !e.closest('[hidden]'));
  }

  focusFirst(menu: HTMLElement): void {
    const first = menu.querySelector<HTMLElement>('[data-first]:not([hidden])') ?? this.controls(menu)[0];
    first?.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  }

  /** Arrow keys and the pad: up and down walk the list, left and right change a setting. */
  move(dir: 'up' | 'down' | 'left' | 'right'): void {
    const menu = this.menu();
    if (!menu) return;
    const list = this.controls(menu);
    const at = list.indexOf(document.activeElement as HTMLElement);
    const here = list[at];
    if ((dir === 'left' || dir === 'right') && here && here.matches('input[type=range], select')) {
      this.nudge(here as HTMLInputElement | HTMLSelectElement, dir === 'right' ? 1 : -1);
      return;
    }
    const step = dir === 'up' || dir === 'left' ? -1 : 1;
    const next = list[at < 0 ? 0 : (at + step + list.length) % list.length];
    next?.focus({ preventScroll: false, focusVisible: true } as FocusOptions);
  }

  private nudge(el: HTMLInputElement | HTMLSelectElement, by: number): void {
    if (el instanceof HTMLSelectElement) el.selectedIndex = Math.min(Math.max(el.selectedIndex + by, 0), el.options.length - 1);
    else if (by > 0) el.stepUp(); else el.stepDown();
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** Press whatever is focused in the open menu. */
  activate(): boolean {
    const menu = this.menu();
    const el = document.activeElement as HTMLElement | null;
    if (!menu || !el || !menu.contains(el)) return false;
    if (el instanceof HTMLButtonElement || (el instanceof HTMLInputElement && el.type === 'checkbox')) { el.click(); return true; }
    if (el instanceof HTMLSelectElement) { this.nudge(el, el.selectedIndex === el.options.length - 1 ? -el.selectedIndex : 1); return true; }
    return false;
  }

  /** A short line that comes and goes, for things the game decided by itself. */
  notice(text: string): void {
    const el = $('notice');
    el.textContent = text;
    el.classList.add('on');
    this.boxesAge = 99;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => { el.classList.remove('on'); this.boxesAge = 99; }, 5200);
  }

  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  loading(title: string, setting: string, progress: number): void {
    $('loading-title').textContent = title;
    $('loading-setting').textContent = setting;
    $('loading-bar').style.transform = `scaleX(${progress.toFixed(3)})`;
  }

  fade(on: boolean): void { $('fade').classList.toggle('on', on); }

  objective(text: string): void {
    const el = $('objective');
    if (el.dataset.text === text) return;
    el.dataset.text = text;
    el.classList.remove('on');
    this.boxesAge = 99;
    if (!text) return;
    setTimeout(() => { if (el.dataset.text !== text) return; el.textContent = text; el.classList.add('on'); this.boxesAge = 99; }, 220);
  }

  caption(text: string, title = ''): void {
    const el = $('caption');
    el.classList.toggle('on', text !== '');
    this.boxesAge = 99;
    if (!text) return;
    $('caption-title').textContent = title;
    $('caption-text').textContent = text;
  }

  /** Buttons under the caption or the contextual prompt. */
  setActions(actions: Action[]): void {
    this.actions = actions;
    this.paintActions();
  }

  private paintActions(): void {
    const actions = this.actions;
    const key = actions.map((a) => a.key + a.label).join('|');
    if (key === this.promptKey) return;
    this.promptKey = key;
    this.boxesAge = 99;
    $('actions').replaceChildren(...actions.map((a, i) => {
      const b = make('button');
      b.dataset.i = String(i);
      b.dataset.key = a.key;
      b.append(make('kbd', '', this.keyLabel(a.key)), a.label);
      return b;
    }));
    // While driving the horn gives way to whatever F would do.
    $('horn').hidden = actions.some((a) => a.key === 'F');
  }

  run(key: string): boolean {
    const a = this.actions.find((x) => x.key === key);
    if (a) this.once(a);
    return a !== undefined;
  }

  /** Two presses inside one frame must not run the same prompt twice; the next frame offers it again. */
  private once(a: Action): void {
    this.actions = [];
    if (a.key === 'E') this.hints.learn('interact');
    a.run();
  }

  showing(screen: Screen): boolean { return $(screen).classList.contains('on'); }

  /** A passing thought. It never waits for a key. */
  think(text: string, title = ''): void {
    const el = $('thought');
    el.classList.toggle('on', text !== '');
    this.boxesAge = 99;
    if (!text) return;
    $('thought-title').textContent = title;
    $('thought-text').textContent = text;
  }

  private question: Question | null = null;
  private questionKey = '';
  private onReply: (i: number) => void = () => {};
  get answering(): boolean { return (this.question?.options.length ?? 0) > 0; }

  /** What can be said right now, or null. It sits beside the picture while the player walks on. */
  setReplies(q: Question | null, pick: (i: number) => void = () => {}): void {
    this.question = q;
    this.onReply = pick;
    this.paintReplies();
  }

  private paintReplies(): void {
    const q = this.question;
    const key = q ? [q.title, q.text, q.who, ...q.options].join('|') : '';
    if (key === this.questionKey) return;
    const fresh = this.questionKey === '' && q !== null;
    this.questionKey = key;
    this.boxesAge = 99;
    const el = $('replies');
    el.classList.toggle('on', q !== null);
    if (!q) return;
    const who = $('replies-who');
    who.textContent = q.who ?? '';
    who.hidden = !q.who;
    $('replies-title').textContent = q.title ?? '';
    $('replies-text').textContent = q.text ?? '';
    $('replies-list').replaceChildren(...q.options.map((label, i) => {
      const b = make('button');
      b.dataset.key = String(i + 1);
      b.append(make('kbd', '', this.keyLabel(String(i + 1))), label);
      b.onclick = () => this.reply(i);
      return b;
    }));
    // Once, quietly: not answering is an answer too.
    const quiet = $('replies-quiet');
    if (fresh && q.options.length && !q.title && !this.quietShown) {
      this.quietShown = true;
      try { localStorage.setItem('echo.quiet', '1'); } catch { /* shown again next time */ }
      quiet.classList.add('on');
      setTimeout(() => { quiet.classList.remove('on'); this.boxesAge = 99; }, 7000);
    }
  }

  private quietShown = ((): boolean => { try { return localStorage.getItem('echo.quiet') === '1'; } catch { return false; } })();

  reply(i: number): void {
    if (!this.question || i >= this.question.options.length) return;
    this.hints.learn('answer');
    this.onReply(i);
  }

  // ---------------------------------------------------------------- speech

  private readonly lines = new Set<Line>();
  private measured = false;

  /** Somebody speaks: the line floats by their head until it is taken away. */
  speak(at: () => Vector3, name: string, text: string): () => void {
    const el = make('p', 'line');
    const who = make('b');
    const dir = make('i', 'dir');
    dir.setAttribute('aria-hidden', 'true');
    who.append(dir, name);
    el.append(who, make('span', '', text));
    el.style.opacity = '0';
    $('speech').append(el);
    const line: Line = { el, dir, at, w: el.offsetWidth, h: el.offsetHeight, x: 0, y: 0, shown: false, room: true };
    this.lines.add(line);
    return () => { if (!this.lines.delete(line)) return; el.classList.add('gone'); setTimeout(() => el.remove(), 400); };
  }

  /** Rectangles of what is already on screen, which spoken lines keep clear of. Read a few times a second. */
  private boxes: Box[] = [];
  private boxesAge = 99;
  private playerBox = false;
  private readBoxes(): void {
    this.boxes.length = 0;
    this.playerBox = false;
    for (const el of document.querySelectorAll<HTMLElement>('#top > .on, #corner > button:not([hidden]), #thought.on, #replies.on, #caption.on, #street.on, #actions button')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0) this.boxes.push({ l: r.left, t: r.top, r: r.right, b: r.bottom });
    }
    this.boxesAge = 0;
  }

  private last = performance.now();

  /** Keep spoken lines by whoever says them, and keep everything else on screen up to date. Called every frame. */
  follow(camera: PerspectiveCamera): void {
    const now = performance.now();
    const dt = Math.min((now - this.last) / 1000, 1 / 15);
    this.last = now;
    this.tick(dt);
    if (this.boxesAge++ > 12) this.readBoxes();
    if (this.lines.size === 0) return;
    // The player is never covered: a box from feet to head, as wide as a person.
    const boxes = this.boxes;
    if (this.playerBox) boxes.pop();
    this.playerBox = false;
    const me = this.me();
    if (me) {
      v.copy(me).project(camera);
      const fy = ((1 - v.y) / 2) * innerHeight;
      const fx = ((v.x + 1) / 2) * innerWidth;
      v.set(me.x, me.y + 1.8, me.z).project(camera);
      const hy = ((1 - v.y) / 2) * innerHeight;
      const half = Math.max((fy - hy) * 0.28, 12);
      if (v.z < 1 && fy > hy) { boxes.push({ l: fx - half, t: hy - 8, r: fx + half, b: fy }); this.playerBox = true; }
    }
    if (!this.measured) { for (const l of this.lines) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; } this.measured = true; }
    const W = innerWidth;
    const H = innerHeight;
    const m = 10;
    const taken = this.taken;
    taken.length = 0;
    let used = 0;
    const k = 1 - Math.exp(-dt * 14);
    camera.updateMatrixWorld();
    for (const line of this.lines) {
      const at = line.at();
      const dist = at.distanceTo(camera.position);
      cam.copy(at).applyMatrix4(camera.matrixWorldInverse);
      v.copy(at).project(camera);
      let hx = ((v.x + 1) / 2) * W;
      const hy = ((1 - v.y) / 2) * H;
      const aside = cam.z > -0.2 || hx < 0 || hx > W || hy < 0 || hy > H;
      let x: number;
      let y: number;
      if (aside) {
        const left = cam.x < 0;
        hx = left ? 0 : W;
        x = left ? m : W - m - line.w;
        y = Math.min(Math.max(cam.z > -0.2 ? H * 0.4 : hy - line.h / 2, H * 0.2), H * 0.62);
        if (line.dir.textContent !== (left ? '‹' : '›')) line.dir.textContent = left ? '‹' : '›';
      } else {
        x = hx - line.w / 2;
        y = hy - line.h - 16;
        if (line.dir.textContent) line.dir.textContent = '';
      }
      x = Math.min(Math.max(x, m), W - m - line.w);
      y = Math.min(Math.max(y, m), H - m - line.h);
      // Step aside from the words already on screen, from the player and from lines placed before this one.
      const free = (bx: number, by: number): boolean => {
        const me: Box = { l: bx, t: by, r: bx + line.w, b: by + line.h };
        if (this.boxes.some((b) => overlap(me, b, 6))) return false;
        for (let i = 0; i < used; i++) if (overlap(me, taken[i], 6)) return false;
        return true;
      };
      if (!free(x, y)) {
        // The nearest free spot on a coarse grid; with none, the line is only read aloud until there is room.
        let best = Infinity;
        let bx = x;
        let by = y;
        for (let gy = m; gy + line.h <= H - m; gy += 12) for (let gx = m; gx + line.w <= W - m; gx += 16) {
          const cost = (gx - x) ** 2 + (gy - y) ** 2 * 1.5;
          if (cost < best && free(gx, gy)) { best = cost; bx = gx; by = gy; }
        }
        line.room = best < Infinity;
        x = bx;
        y = by;
      } else line.room = true;
      if (line.room) taken[used++] = { l: x, t: y, r: x + line.w, b: y + line.h };
      if (!line.shown) { line.x = x; line.y = y; line.shown = true; } else { line.x += (x - line.x) * k; line.y += (y - line.y) * k; }
      const el = line.el;
      el.style.transform = `translate(${line.x.toFixed(1)}px, ${line.y.toFixed(1)}px)`;
      // Far voices are quieter on screen too, but never unreadable.
      el.style.opacity = (!line.room ? 0 : aside ? 0.92 : 1 - 0.45 * smooth(16, 42, dist)).toFixed(2);
      const below = !aside && hy > line.y + line.h - 2 && hy - (line.y + line.h) < 220;
      el.classList.toggle('tail', below);
      el.classList.toggle('aside', aside);
      if (below) el.style.setProperty('--tail', `${Math.min(Math.max(hx - line.x, 16), line.w - 16).toFixed(0)}px`);
    }
  }

  private readonly taken: Box[] = [];

  // ---------------------------------------------------------------- watching the game

  private walked = 0;
  private looked = 0;
  private drove = 0;
  private played = 0;
  private lastYaw = NaN;
  private placeId = '';
  private readonly street = new StreetWatch();
  private streetTimer = 0;
  private hintShown: KeyHelp | null | undefined;
  private hintDevice: Device = 'keys';
  private readonly lookCue = new LookCue(((): Storage | null => { try { return localStorage; } catch { return null; } })());
  private padCheck = 0;

  /** The words of a hint here; a place's own journal line is made once and kept while it is that place's. */
  private journalLine: { map: string; line: KeyHelp } | null = null;
  private hintLine(id: HintId, map: string | undefined): KeyHelp {
    if (id !== 'journal' || !map) return hintText(id, map);
    if (this.journalLine?.map !== map) this.journalLine = { map, line: hintText(id, map) };
    return this.journalLine.line;
  }

  private me(): Vector3 | null {
    const p = this.source?.place;
    return p?.actors.find((a) => a.name === p.playerName)?.person.position ?? null;
  }

  private tick(dt: number): void {
    const s = this.source;
    const body = document.body;
    if ((this.padCheck += dt) > 0.4) {
      this.padCheck = 0;
      try { for (const p of navigator.getGamepads?.() ?? []) if (p?.connected && (p.buttons.some((b) => b.pressed) || p.axes.some((a) => Math.abs(a) > 0.5))) this.use('pad'); } catch { /* pads hidden from this page */ }
    }
    if (!s?.place) return;
    const playing = (s.mode === 'free' || s.mode === 'drive') && !s.paused && body.classList.contains('playing');
    const driving = s.mode === 'drive' && s.car !== null;
    const me = this.me();
    if (s.place.id !== this.placeId) { this.placeId = s.place.id; this.lastYaw = NaN; if (me) lastSeen.copy(me); this.street.reset(); }
    if (me && playing) {
      const step = Math.hypot(me.x - lastSeen.x, me.z - lastSeen.z);
      if (s.mode === 'free' && step < 2) this.walked += step;
      if (driving) {
        const d = Math.hypot(s.car!.position.x - lastCar.x, s.car!.position.z - lastCar.z);
        if (d < 5) this.drove += d;
      }
      if (!driving && Number.isFinite(this.lastYaw)) this.looked += Math.min(Math.abs(Math.atan2(Math.sin(s.rig.yaw - this.lastYaw), Math.cos(s.rig.yaw - this.lastYaw))), 0.3);
      this.played += dt;
    }
    if (me) lastSeen.copy(me);
    if (s.car) lastCar.copy(s.car.position);
    this.lastYaw = s.rig.yaw;
    const slow = !driving || Math.abs(s.car!.speed) < 0.7;
    body.classList.toggle('driving', driving);
    body.classList.toggle('slow', slow);

    const car = hintCar(s.place.vehicles);
    const id = this.hints.update({
      playing, driving, walked: this.walked, looked: this.looked, drove: this.drove,
      prompt: this.actions.some((a) => a.key === 'E' && !a.ambient) && !driving, replies: this.answering,
      // Only a car the player can see, near enough to walk to: not one behind the camera or gone.
      carNear: !driving && !!car && !!me && s.carOffered !== false && carInView(me, car.position, s.rig.yaw), time: this.played,
    }, dt);
    // Something being done right now says its own keys; the first close looks say that moving carries on.
    const help = keyHelp();
    const looking = !help && s.mode === 'busy' && !s.paused && !driving && !this.actions.some((a) => a.label === 'Skip ahead');
    const cue = this.lookCue.update(looking, dt);
    const line: KeyHelp | null = help ?? (cue ? LOOK_CUE : id ? this.hintLine(id, s.place.open?.map?.name) : null);
    if (line !== this.hintShown || this.device !== this.hintDevice) {
      this.hintShown = line;
      this.hintDevice = this.device;
      const el = $('hint');
      el.classList.toggle('on', line !== null);
      this.boxesAge = 99;
      if (line) {
        const [keys, text] = line[this.device];
        el.replaceChildren(...(keys ? [make('kbd', '', keys)] : []), text);
      }
    }

    // Street names while driving, said once when turning into a road.
    this.street.roads = roadsFor(s.place);
    const name = driving && this.street.roads.length ? this.street.update(s.car!.position.x, s.car!.position.z, dt) : null;
    if (!driving) this.street.reset();
    const st = $('street');
    if (name) { st.textContent = name; st.classList.add('on'); this.streetTimer = 3.4; this.boxesAge = 99; } else if (this.streetTimer > 0 && (this.streetTimer -= dt) <= 0 || !driving && st.classList.contains('on')) { st.classList.remove('on'); this.streetTimer = 0; this.boxesAge = 99; }
  }

  // ---------------------------------------------------------------- journal

  private view: JournalView | null = null;
  private skipArmed = false;
  private map: PlaceMap | null = null;

  journal(j: JournalView): void {
    const opening = !this.showing('journal');
    if (opening) { this.skipArmed = false; this.hints.learn('journal'); }
    const focused = document.activeElement as HTMLElement | null;
    const focusIndex = focused?.closest('#journal-around li') ? [...$('journal-around').children].indexOf(focused.closest('li')!) : -1;
    this.view = j;
    const words = dayWords(j.journey);
    const sheet = sheetFor(j.place, j.sheet);
    $('j-tonight').textContent = words.now;
    $('journal-close').textContent = words.back;
    $('journal-echoes-empty').textContent = words.young;
    $('journal-title').textContent = j.title;
    $('journal-objective').textContent = j.objective || 'Nothing is asked of you here. Go on when you like.';
    this.paintSkip(j);

    // Around you: nearest first, what can be seen from here, and how it stands.
    // Not met yet: only what can be seen from there, and only the nearest few, so nothing is spoiled.
    const { shown: near, more } = aroundList(j.around, j.player, j.guided);
    const list = $('journal-around');
    list.replaceChildren(...near.map(({ m, d }) => {
      const li = make('li');
      li.classList.toggle('unmet', !m.state);
      const head = make('div', 'row');
      const name = teaser(m);
      head.append(make('strong', '', name), make('span', `state ${m.state ?? 'new'}`, m.state ? STATE_WORDS[m.state] : 'not met yet'));
      const spot = sheet ? sheet.whereIs(m.at.x, m.at.z) : '';
      const where = spot ? `${d < 6 ? 'close by' : `${metres(d)} ${heading(m.at.x - j.player.x, m.at.z - j.player.z)}`}, ${spot}` : '';
      li.append(head);
      if (m.state) li.append(make('p', '', m.notice));
      if (where) li.append(make('small', '', where));
      if (m.state !== 'done' && m.state !== 'left') {
        const row = make('div', 'row buttons');
        const guide = make('button', 'guide', j.guided === m.id ? 'Hide the way' : 'Show the way');
        guide.setAttribute('aria-pressed', String(j.guided === m.id));
        guide.setAttribute('aria-label', `${j.guided === m.id ? 'Hide the way to' : 'Show the way to'} ${name}`);
        guide.onclick = () => { j.guide(m.id); this.journal({ ...j, guided: j.guided === m.id ? null : m.id }); };
        const not = make('button', 'dismiss', 'Leave it');
        not.setAttribute('aria-label', `Leave it: ${name}`);
        not.onclick = () => j.dismiss(m.id);
        row.append(guide, not);
        li.append(row);
      }
      return li;
    }));
    $('journal-around-empty').hidden = near.length > 0;
    const further = $('journal-around-more');
    further.hidden = more === 0;
    further.textContent = more === 1 ? 'One more thing further off. It shows here when you come near.' : `${more} more things further off. They show here when you come near.`;
    $('journal-around-note').hidden = near.length === 0;

    const echoes = $('journal-echoes');
    echoes.replaceChildren(...j.echoes.map((e) => {
      const li = make('li');
      li.append(make('strong', '', e.title), make('p', '', e.text));
      return li;
    }));
    $('journal-echoes-empty').hidden = j.echoes.length > 0;

    // Lists of the place's own, such as what was seen on the reef.
    $('journal-lists').replaceChildren(...(j.lists ?? []).filter((l) => l.rows.length).map((l, i) => {
      const sec = make('section');
      const id = `j-list-${i}`;
      sec.setAttribute('aria-labelledby', id);
      const h = make('h3', '', l.title);
      h.id = id;
      const ul = make('ul', 'list');
      ul.append(...l.rows.map((r) => make('li', '', r)));
      sec.append(h, ul);
      return sec;
    }));

    $('journal-map').hidden = !sheet;
    $('journal').classList.toggle('with-map', !!sheet);
    if (sheet) this.drawMap(j, sheet);

    if (!opening && focusIndex >= 0) {
      const li = list.children[Math.min(focusIndex, list.children.length - 1)] as HTMLElement | undefined;
      (li?.querySelector('button') ?? $('journal-close')).focus({ preventScroll: true });
    }
  }

  private nextTitle(j: JournalView): string { return j.next ?? dayWords(j.journey).next; }

  private paintSkip(j: JournalView): void {
    const button = $('journal-skip');
    const note = $('journal-skip-note');
    const stay = $('journal-stay');
    const next = this.nextTitle(j);
    const words = dayWords(j.journey);
    const day = dayWord(j.journey ?? 'harbor');
    if (!this.skipArmed) {
      button.textContent = j.last ? words.end : 'Skip this part';
      note.textContent = j.last
        ? words.endNote
        : `Any part can be skipped. The rest of “${j.title}” stays as it is, and the ${day} goes on to “${next}”.`;
      stay.hidden = true;
    } else {
      button.textContent = j.last ? words.endSure : `Yes, go on to ${next}`;
      note.textContent = j.last ? words.endConfirm : 'Sure? Press it again to go on, or stay here.';
      stay.hidden = false;
    }
    button.onclick = () => {
      if (!this.skipArmed) { this.skipArmed = true; this.paintSkip(j); button.focus(); return; }
      this.skipArmed = false;
      j.skip();
    };
    stay.onclick = () => { this.skipArmed = false; this.paintSkip(j); button.focus(); };
    $('journal-close').onclick = j.close;
  }

  private drawMap(j: JournalView, sheet: MapSheet): void {
    const canvas = $<HTMLCanvasElement>('map');
    if (!this.map) {
      this.map = new PlaceMap(canvas, sheet);
      // The map's box settles after the journal is laid out; draw again whenever it changes.
      new ResizeObserver(() => {
        const v = this.view;
        const now = v && sheetFor(v.place, v.sheet);
        if (v && now) this.drawMap(v, now);
      }).observe(canvas);
    }
    this.map.sheet = sheet;
    this.map.draw({
      player: j.player, car: j.car, goal: j.goal,
      moments: j.around.map((m) => ({ id: m.id, title: m.title, x: m.at.x, z: m.at.z, state: m.state, guided: m.id === j.guided })),
    });
    const where = sheet.whereIs(j.player.x, j.player.z);
    const noticed = j.around.filter((m) => m.state && m.state !== 'dismissed').length;
    const text = `${sheet.name}. You are ${where}, facing ${heading(Math.sin(j.player.yaw), Math.cos(j.player.yaw))}.${j.goal ? ` The way on is ${heading(j.goal.x - j.player.x, j.goal.z - j.player.z)}, ${metres(Math.hypot(j.goal.x - j.player.x, j.goal.z - j.player.z))} away.` : ''}${noticed ? ` ${noticed} noticed ${noticed === 1 ? 'thing is' : 'things are'} marked.` : ''}`;
    canvas.setAttribute('aria-label', text);
    $('map-where').textContent = `You are ${where}.`;
  }

  // ---------------------------------------------------------------- ending

  /** The evening (or day) told back in order, then what was walked past, then kind facts about the road. */
  ending(rows: { chapter: string; title: string; text: string }[], passed: string[] = [], habits: Record<string, number> = {}, pictures: string[] = [], journey: JourneyId = 'harbor', who?: string): void {
    let n = 0;
    const words = dayWords(journey);
    const day = dayWord(journey);
    $('ending-eyebrow').textContent = words.eyebrow;
    // Harbor keeps its heading; the others name whose day it was, as the design has it.
    $('ending-title').textContent = journey === 'harbor' || !who ? words.heading : `${who}’s ${day}, told back`;
    $('ending-lede').textContent = words.lede;
    const parts = tellBack(rows).map((part) => {
      const sec = make('section');
      sec.append(make('h3', '', part.chapter));
      const ol = make('ol');
      for (const r of part.rows) {
        const li = make('li');
        li.style.setProperty('--i', String(n++));
        li.append(make('strong', '', r.title), make('p', '', r.text));
        ol.append(li);
      }
      sec.append(ol);
      return sec;
    });
    if (!parts.length) parts.push(make('p', 'quiet', words.quiet));
    $('ending-rows').replaceChildren(...parts);
    const names = [...new Set(passed)].map((p) => p.charAt(0).toLowerCase() + p.slice(1));
    $('ending-passed').hidden = names.length === 0;
    const passedLine = listed(names);
    $('ending-passed-text').textContent = names.length ? `${passedLine.charAt(0).toUpperCase()}${passedLine.slice(1)}. They were part of the ${day} too.` : '';
    // The album sits above what was walked past, so it arrives first.
    $('ending-album').hidden = pictures.length === 0;
    $('ending-pictures').replaceChildren(...pictures.map((src, i) => {
      const img = make('img');
      img.src = src;
      img.alt = pictures.length === 1 ? `The picture you took this ${day}` : `Picture ${i + 1} of ${pictures.length} taken this ${day}`;
      img.decoding = 'async';
      img.style.setProperty('--n', String(i));
      return img;
    }));
    $('ending-album').querySelector('h3')!.textContent = pictures.length === 1 ? 'The picture you took' : 'Pictures you took';
    $('ending-album').style.setProperty('--i', String(n++));
    $('ending-passed').style.setProperty('--i', String(n++));
    const road = roadNotes(habits);
    $('ending-road').hidden = road.length === 0;
    $('ending-road-text').textContent = road.join(' ');
    $('ending-road').style.setProperty('--i', String(n++));
  }

  // ---------------------------------------------------------------- marks

  /** Dots on things worth walking to. Far ones wait on the edge of the picture with a distance. */
  setMarks(marks: Mark[], camera: PerspectiveCamera): void {
    const used = this.used;
    used.clear();
    const W = innerWidth;
    const H = innerHeight;
    const me = this.me();
    const from = me ?? camera.position;
    // The player's own figure on screen, feet to head, and how far it is from the camera: a mark
    // straight behind them would sit on their back like a badge, so it waits above their head instead.
    let bodyL = 0, bodyR = -1, bodyT = 0, bodyB = 0, bodyD = 0;
    if (me) {
      camera.updateMatrixWorld();
      v.copy(me).project(camera);
      const fy = ((1 - v.y) / 2) * H;
      const fx = ((v.x + 1) / 2) * W;
      bodyD = me.distanceTo(camera.position);
      v.set(me.x, me.y + 1.75, me.z).project(camera);
      const hy = ((1 - v.y) / 2) * H;
      if (v.z < 1 && fy > hy) { const half = Math.max((fy - hy) * 0.26, 10); bodyL = fx - half; bodyR = fx + half; bodyT = hy; bodyB = fy; }
    }
    for (const m of marks) {
      if (m.strength < 0.02) continue;
      cam.copy(m.at).applyMatrix4(camera.matrixWorldInverse);
      v.copy(m.at).project(camera);
      const behind = cam.z > -0.1;
      let x = ((v.x + 1) / 2) * W;
      let y = ((1 - v.y) / 2) * H;
      const out = behind || x < 0 || x > W || y < 0 || y > H;
      if (out && !m.far) continue;
      if (!out && x > bodyL && x < bodyR && y > bodyT - 6 && y < bodyB && -cam.z > bodyD) y = bodyT - 10;
      used.add(m.id);
      let el = this.marks.get(m.id);
      if (!el) {
        el = make('i');
        el.append(make('b'));
        $('marks').append(el);
        this.marks.set(m.id, el);
      }
      const d = Math.hypot(m.at.x - from.x, m.at.z - from.z);
      let angle = 0;
      if (out) {
        // From the middle toward the target, stopped at an inset frame. Behind the camera, the side it is on.
        const dx0 = behind ? (cam.x < 0 ? -1 : 1) : x - W / 2;
        const dy = behind ? 0.25 : y - H / 2;
        const dx = Math.abs(dx0) < 1 && Math.abs(dy) < 1 ? 1 : dx0;
        const inset = 30;
        const t = Math.min((W / 2 - inset) / Math.max(Math.abs(dx), 1e-3), (H / 2 - inset - 14) / Math.max(Math.abs(dy), 1e-3));
        x = W / 2 + dx * t;
        y = H / 2 + dy * t;
        angle = Math.atan2(dy, dx);
        // Keep clear of the words on screen by sliding along the edge.
        for (const b of this.boxes) {
          if (x > b.l - 16 && x < b.r + 16 && y > b.t - 16 && y < b.b + 16) {
            if (Math.abs(dx) * (H / 2) > Math.abs(dy) * (W / 2)) y = y < H / 2 ? b.b + 18 : b.t - 18; else x = x < W / 2 ? b.r + 18 : b.l - 18;
          }
        }
      }
      el.className = `${m.goal ? 'goal' : ''}${out ? ' edge' : ''}${m.far ? ' far' : ''}`;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.style.setProperty('--a', `${angle.toFixed(3)}rad`);
      el.style.opacity = (out ? 0.9 : m.strength).toFixed(2);
      const label = m.far && (out || d > 12) ? metres(d) : '';
      const b = el.firstChild as HTMLElement;
      if (b.textContent !== label) b.textContent = label;
    }
    for (const [id, el] of this.marks) if (!used.has(id)) { el.remove(); this.marks.delete(id); }
  }

  private readonly used = new Set<string>();

  bindSettings(s: Settings, changed: () => void): void {
    this.syncSettings(s);
    const log = $<HTMLInputElement>('play-log');
    const keep = (): void => { setPlayLog(log.checked); changed(); };
    log.addEventListener('input', keep);
    log.addEventListener('change', keep);
    for (const el of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-setting]')) {
      const key = el.dataset.setting as keyof Settings;
      const box = el instanceof HTMLInputElement && el.type === 'checkbox';
      const update = (): void => {
        const value = box ? (el as HTMLInputElement).checked : el instanceof HTMLSelectElement ? el.value : Number(el.value);
        if (s[key] === value) return;
        (s as unknown as Record<string, unknown>)[key] = value;
        if (key === 'quality') s.qualityChosen = true;
        if (key === 'largeText') { this.measured = false; this.boxesAge = 99; }
        changed();
      };
      // Tick boxes report through change in some browsers, lists on some phones too.
      el.addEventListener('input', update);
      el.addEventListener('change', update);
    }
  }

  /** Show the stored values, for example after the game lowered the picture quality by itself. */
  syncSettings(s: Settings): void {
    $<HTMLInputElement>('play-log').checked = playLog();
    for (const el of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-setting]')) {
      const key = el.dataset.setting as keyof Settings;
      if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = s[key] as boolean; else el.value = String(s[key]);
    }
  }
}
