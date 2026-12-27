/**
 * Play recorder: writes down how a play went so a developer (or an AI model reading the
 * report made by tools/review-play.mjs) can see what to improve.
 *
 * Local only. In a dev build it sends to the dev server on this machine (see
 * tools/play-log-plugin.ts), which writes playlogs/<date-time>/. In a production build it
 * records nothing unless the player turns it on (?review=1 or localStorage echo.review = on),
 * and then keeps everything in this tab until F9 downloads it as one file.
 * No names, no account, no device identifiers beyond screen size, quality and GPU name.
 *
 * It must never break the game: every hook is wrapped, and any failure turns it off.
 */
import type { Game } from '../play/game';
import { playLog } from '../play/settings';
import { listen, type PlayEvent } from './events';
import { FrameWindow, leanDegrees, shotLabel } from './measure';

const VERSION = 1;
/** Track samples per second. */
const TRACK_HZ = 5;
const SHOT_WIDTH = 960;
const SHOT_GAP_MS = 1000;
const SHOT_EVERY_MS = 20000;
const FLUSH_MS = 10000;
const FRAMES_MS = 5000;
const IDLE_S = 8;
/** A frame this slow while playing gets its own event and a picture. */
const SLOW_MS = 100;

type Json = Record<string, unknown>;

/** The parts of the game the recorder reads; some are private there, so they are reached loosely. */
interface Peek {
  player?: { person: { position: { x: number; y: number; z: number }; yaw: number; speed: number; object: { visible: boolean }; bone(n: string): { matrixWorld: { elements: ArrayLike<number> } } }; hands: { holding: boolean; history: Json[] } };
  push?: number;
  hud: { actions?: { key: string; label: string }[]; answering: boolean; menu(): HTMLElement | null };
}

interface Sink {
  start(meta: Json): Promise<string>;
  lines(kind: 'events' | 'track', text: string, beacon: boolean): void;
  shot(blob: Blob, label: string): Promise<string>;
  film(blob: Blob): void;
  session(meta: Json, beacon: boolean): void;
}

/** Posts to the dev server's /__playlog endpoints, which pick every file name themselves. */
class DevSink implements Sink {
  private id = '';
  private film$ = Promise.resolve();
  private dead = false;

  async start(meta: Json): Promise<string> {
    const r = await fetch('/__playlog/start', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(meta) });
    if (!r.ok) throw new Error(`playlog start ${r.status}`);
    this.id = String(((await r.json()) as { id: string }).id);
    return this.id;
  }

  private url(kind: string, label = ''): string { return `/__playlog/${this.id}/${kind}${label ? `?label=${label}` : ''}`; }

  private send(kind: string, body: BodyInit, beacon: boolean, label = ''): Promise<Response | null> {
    if (this.dead) return Promise.resolve(null);
    if (beacon && navigator.sendBeacon(this.url(kind), body)) return Promise.resolve(null);
    return fetch(this.url(kind, label), { method: 'POST', body, keepalive: beacon }).then((r) => {
      // A full session or a server that went away: stop sending rather than keep failing.
      if (r.status === 413 || r.status === 404) this.dead = true;
      return r;
    }, () => null);
  }

  lines(kind: 'events' | 'track', text: string, beacon: boolean): void { void this.send(kind, text, beacon); }
  session(meta: Json, beacon: boolean): void { void this.send('session', JSON.stringify(meta), beacon); }

  async shot(blob: Blob, label: string): Promise<string> {
    const r = await this.send('shot', blob, false, shotLabel(label)).then((x) => (x ? (x.ok ? x.json() as Promise<{ name: string }> : null) : null), () => null);
    return r?.name ?? '';
  }

  film(blob: Blob): void { this.film$ = this.film$.then(() => this.send('film', blob, false)).then(() => {}, () => {}); }
}

/** Keeps everything in this tab. Nothing leaves it unless the player presses F9 to download. */
class MemorySink implements Sink {
  private readonly events: string[] = [];
  private readonly track: string[] = [];
  private readonly shots = new Map<string, Blob>();
  private meta: Json = {};
  private seq = 0;
  private size = 0;
  private id = '';
  private static readonly MAX = 60 * 1024 * 1024;

  async start(meta: Json): Promise<string> { this.meta = meta; this.id = stamp(new Date()); return this.id; }
  lines(kind: 'events' | 'track', text: string): void { if (this.room(text.length)) (kind === 'events' ? this.events : this.track).push(text); }
  session(meta: Json): void { this.meta = meta; }
  async shot(blob: Blob, label: string): Promise<string> {
    if (!this.room(blob.size)) return '';
    const name = `${String(++this.seq).padStart(4, '0')}-${shotLabel(label)}.jpg`;
    this.shots.set(name, blob);
    return name;
  }
  film(): void { /* video stays a dev-only tool */ }
  private room(n: number): boolean { if (this.size + n > MemorySink.MAX) return false; this.size += n; return true; }

  /** One JSON file; tools/review-play.mjs unpacks it into playlogs/. */
  async download(): Promise<void> {
    const shots: Record<string, string> = {};
    for (const [name, blob] of this.shots) shots[name] = await new Promise<string>((ok) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.readAsDataURL(blob); });
    const file = new Blob([JSON.stringify({ echoPlaylog: VERSION, id: this.id, session: this.meta, events: this.events.join(''), track: this.track.join(''), shots })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = `echo-playlog-${this.id}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
}

const pad = (n: number): string => String(n).padStart(2, '0');
const stamp = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
const r2 = (x: number): number => Math.round(x * 100) / 100;

export interface Recorder { readonly id: string; mark(note?: string): void; flush(final?: boolean): void; stop(): void }

/** Start recording this play if it is wanted. Returns null when off. Never throws. */
export function startRecorder(game: Game): Recorder | null {
  try {
    if (!playLog()) return null;
    return record(game);
  } catch (e) {
    console.warn('review recorder off:', e);
    return null;
  }
}

function record(game: Game): Recorder {
  const peek = game as unknown as Peek;
  const hud = game.hud as unknown as Peek['hud'];
  const stage = game.stage;
  const canvas = stage.renderer.domElement;
  const t0 = performance.now();
  const now = (): number => r2((performance.now() - t0) / 1000);
  const film = new URLSearchParams(location.search).get('film') === '1';
  const local = import.meta.env.DEV;
  let sink: Sink = local ? new DevSink() : new MemorySink();
  let id = '';
  let on = true;
  const events: string[] = [];
  const track: string[] = [];
  const unhook: (() => void)[] = [];

  const meta = (): Json => {
    const gl = stage.renderer.getContext();
    let gpu = '';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    } catch { /* not told */ }
    return {
      recorder: VERSION, started: new Date(Date.now() - (performance.now() - t0)).toISOString(), seconds: now(), build: import.meta.env.MODE,
      screen: { w: screen.width, h: screen.height, canvas: [canvas.width, canvas.height], dpr: devicePixelRatio },
      quality: game.settings.quality, gpu, film, beat: new URLSearchParams(location.search).get('beat'),
    };
  };

  const where = (): { x: number; z: number } => {
    const p = peek.player?.person.position;
    return p ? { x: r2(p.x), z: r2(p.z) } : { x: 0, z: 0 };
  };
  const push = (e: Json): void => { if (on) events.push(JSON.stringify({ t: now(), ...e }) + '\n'); };

  // ------------------------------------------------------------ pictures
  const small = document.createElement('canvas');
  const ctx = small.getContext('2d', { alpha: false });
  const queue: { kind: string; due: number }[] = [];
  let lastShot = -1e9;
  let encoding = false;
  const want = (kind: string, delayMs = 0): void => {
    if (queue.length > 8) queue.shift();
    queue.push({ kind, due: performance.now() + delayMs });
  };
  /** Copy the frame just drawn into a small canvas and encode it off the frame. */
  const capture = (kind: string): void => {
    if (!ctx || encoding || canvas.width === 0) return;
    const w = Math.min(SHOT_WIDTH, canvas.width);
    const h = Math.round((canvas.height * w) / canvas.width);
    if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
    ctx.drawImage(canvas, 0, 0, w, h);
    encoding = true;
    lastShot = performance.now();
    const t = now();
    const at = where();
    small.toBlob((blob) => {
      encoding = false;
      if (!blob || !on) return;
      void sink.shot(blob, kind).then((name) => { if (name) push({ type: 'shot', name, kind, at: t, ...at }); }, () => {});
    }, 'image/jpeg', 0.72);
  };

  // ------------------------------------------------------------ what the game says
  let action: { id: string; height: number; t: number; lean: number; reports: number } | null = null;
  const openAction = (idText: string): void => {
    const h = game.place?.hotspots.find((x) => x.id === idText);
    const ground = peek.player?.person.position.y ?? 0;
    action = { id: idText, height: h ? r2(h.at.y - ground) : -1, t: now(), lean: 0, reports: peek.player?.hands.history.length ?? 0 };
  };
  const closeAction = (): void => {
    if (!action) return;
    const all = peek.player?.hands.history ?? [];
    const reports = all.slice(action.reports).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 10000) / 10000 : v])));
    push({ type: 'action', id: action.id, height: action.height, lean: Math.round(action.lean), seconds: r2(now() - action.t), reports, ...where() });
    action = null;
  };
  const describePlace = (): void => {
    const p = game.place;
    if (!p) return;
    const spot = (id: string, at: { x: number; y: number; z: number }, item: boolean) => ({ id, x: r2(at.x), y: r2(at.y), z: r2(at.z), item });
    const moments = [...game.director.around()].map((m) => ({ id: m.id, x: r2(m.at.x), z: r2(m.at.z) }));
    push({ type: 'place', place: p.id, beat: game.beat.id, spawn: p.spawn, hotspots: [...p.hotspots.map((h) => spot(h.id, h.at, !!h.item)), spot(p.exit.id, p.exit.at, false)], moments });
  };
  unhook.push(listen((e: PlayEvent) => {
    try {
      push({ ...e, ...where() });
      switch (e.type) {
        case 'beat': describePlace(); want(`beat-${String(e.beat)}`, 2500); break;
        case 'pass': describePlace(); want('pass', 1500); break;
        case 'interact': openAction(String(e.id)); break;
        case 'moment-met': want('met', 300); break;
        case 'reply': want('reply', 200); break;
        case 'moment-done': want('ending', 600); break;
        case 'choice': want('choice', 300); break;
        case 'drive': want(e.on ? 'car-in' : 'car-out', 600); break;
        case 'look': want('look', 700); break;
      }
    } catch { /* never let a note break the game */ }
  }));

  // ------------------------------------------------------------ input that did nothing, idling
  let lastInput = performance.now();
  let idleSince = 0;
  const touched = (): void => {
    if (idleSince) { push({ type: 'idle-end', seconds: r2((performance.now() - idleSince) / 1000 + IDLE_S), ...where() }); idleSince = 0; }
    lastInput = performance.now();
  };
  const onKey = (e: KeyboardEvent): void => {
    touched();
    if (e.code === 'F8') { e.preventDefault(); if (!e.repeat) openNote(); return; }
    if (e.code === 'F9' && sink instanceof MemorySink) { e.preventDefault(); flush(false); void sink.download(); return; }
    if (e.repeat || !game.playable || game.paused || hud.menu() || noteOpen) return;
    const free = game.mode === 'free' || game.mode === 'drive';
    const nothing = (hud.actions ?? []).length === 0;
    if ((e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Space') && free && nothing) { push({ type: 'dead-key', key: 'E', mode: game.mode, ...where() }); want('dead-e'); }
    if (/^(Digit|Numpad)[123]$/.test(e.code) && !hud.answering) push({ type: 'dead-key', key: e.code.slice(-1), mode: game.mode, ...where() });
  };
  const onError = (e: ErrorEvent): void => push({ type: 'error', message: String(e.message).slice(0, 300), source: `${String(e.filename ?? '').replace(location.origin, '')}:${e.lineno}`, stack: String(e.error?.stack ?? '').split('\n').slice(0, 4).join(' | ').replace(new RegExp(location.origin, 'g'), '').slice(0, 600) });
  const onRejection = (e: PromiseRejectionEvent): void => push({ type: 'error', message: String((e.reason as Error)?.message ?? e.reason).slice(0, 300), stack: String((e.reason as Error)?.stack ?? '').split('\n').slice(0, 4).join(' | ').replace(new RegExp(location.origin, 'g'), '').slice(0, 600) });
  const consoleError = console.error;
  console.error = (...args: unknown[]) => {
    try { push({ type: 'error', message: args.map((a) => (a instanceof Error ? `${a.message} ${String(a.stack ?? '').split('\n')[1] ?? ''}` : String(a))).join(' ').replace(new RegExp(location.origin, 'g'), '').slice(0, 400) }); } catch { /* keep logging */ }
    consoleError.apply(console, args);
  };
  unhook.push(() => { console.error = consoleError; });
  const on$ = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, capture = false): void => {
    addEventListener(type, fn, { capture, passive: type !== 'keydown' });
    unhook.push(() => removeEventListener(type, fn, { capture }));
  };
  // Capture, so the state is read before the game's own key handling changes it.
  on$('keydown', onKey, true);
  for (const t of ['pointerdown', 'pointermove', 'wheel', 'touchstart'] as const) on$(t, touched, true);
  on$('error', onError);
  on$('unhandledrejection', onRejection);

  // ------------------------------------------------------------ F8: "look at this"
  let noteOpen = false;
  let noteBox: HTMLDivElement | null = null;
  const openNote = (): void => {
    if (noteOpen) return;
    capture('mark');
    const shotAt = now();
    // Paused quietly, without the pause menu, which would take the keyboard away from the note.
    const resume = game.playable && !game.paused;
    if (resume) { game.paused = true; game.input.release(); if (document.pointerLockElement) document.exitPointerLock(); }
    noteOpen = true;
    noteBox = document.createElement('div');
    noteBox.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:99;background:rgba(18,18,22,.92);color:#eee;padding:10px 12px;border-radius:8px;font:13px system-ui,sans-serif;width:min(420px,80vw);box-shadow:0 4px 18px rgba(0,0,0,.4)';
    noteBox.innerHTML = '<div style="margin-bottom:6px;opacity:.8">Marked for review. A note (optional), Enter to save, Esc to skip.</div>';
    const field = document.createElement('input');
    field.maxLength = 400;
    field.style.cssText = 'width:100%;box-sizing:border-box;padding:6px;border:0;border-radius:4px;font:inherit';
    noteBox.append(field);
    document.body.append(noteBox);
    const close = (save: boolean): void => {
      push({ type: 'mark', at: shotAt, note: save ? field.value.trim().slice(0, 400) : '', ...where() });
      noteBox?.remove();
      noteBox = null;
      noteOpen = false;
      if (resume && game.paused && !hud.menu()) game.paused = false;
      touched();
    };
    // The game must not see the letters typed here.
    field.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') close(true);
      if (e.key === 'Escape') close(false);
    });
    field.addEventListener('keyup', (e) => e.stopPropagation());
    setTimeout(() => field.focus(), 0);
  };

  // ------------------------------------------------------------ the dot on the title screen
  const dot = document.createElement('div');
  dot.title = 'This play is being recorded for review, on this computer only. F8 marks a moment.';
  dot.setAttribute('aria-hidden', 'true');
  dot.style.cssText = 'position:fixed;right:10px;bottom:10px;width:7px;height:7px;border-radius:50%;background:#e0584f;opacity:.45;z-index:50;pointer-events:none;display:none';
  document.body.append(dot);
  unhook.push(() => dot.remove());

  // ------------------------------------------------------------ every frame
  const frames = new FrameWindow();
  let framesAt = performance.now();
  let lastFrame = 0;
  let cpuMs = 0;
  let lean = 0;
  let nextTrack = 0;
  let prompt: string | null = null;
  let held = false;
  let showing = 0;
  const recent: { x: number; z: number }[] = [];
  let stuckFor = 0;
  let stuckSaid = false;
  const info = stage.renderer.info;
  let ownMs = 0;
  let ownN = 0;

  /** Pelvis-to-neck angle from vertical, read from the matrices the frame was drawn with. */
  const bones = new WeakMap<object, [ArrayLike<number>, ArrayLike<number>] | null>();
  const measureLean = (): number => {
    const person = peek.player?.person;
    if (!person || !person.object.visible) return 0;
    let pair = bones.get(person);
    if (pair === undefined) {
      try { pair = [person.bone('Bip01_Pelvis').matrixWorld.elements, person.bone('Bip01_Neck').matrixWorld.elements]; } catch { pair = null; }
      bones.set(person, pair);
    }
    if (!pair) return 0;
    const [a, b] = pair;
    return leanDegrees(a[12], a[13], a[14], b[12], b[13], b[14]);
  };

  const sample = (t: number): void => {
    const p = peek.player?.person;
    const cam = stage.camera.position;
    const label = (hud.actions ?? [])[0]?.label ?? null;
    const row: Json = {
      t: r2((t - t0) / 1000), beat: game.beat?.id, place: game.place?.id, mode: game.mode, paused: game.paused || undefined,
      x: p ? r2(p.position.x) : null, y: p ? r2(p.position.y) : null, z: p ? r2(p.position.z) : null, yaw: p ? r2(p.yaw) : null, speed: p ? r2(p.speed) : null,
      cam: [r2(cam.x), r2(cam.y), r2(cam.z), r2(game.rig.yaw), r2(game.rig.pitch)], car: game.car ? r2(game.car.speed) : undefined,
      prompt: label ?? undefined, push: r2(peek.push ?? 0), lean: Math.round(lean),
    };
    track.push(JSON.stringify(row) + '\n');
    lean = 0;
    // Pushing the stick without getting anywhere, for a second or more, is a stuck spot.
    if (p) {
      recent.push({ x: p.position.x, z: p.position.z });
      if (recent.length > TRACK_HZ) recent.shift();
      const moved = Math.hypot(p.position.x - recent[0].x, p.position.z - recent[0].z);
      if (game.mode === 'free' && !game.paused && (peek.push ?? 0) > 0.5 && recent.length === TRACK_HZ && moved < 0.12) {
        stuckFor += 1 / TRACK_HZ;
        if (stuckFor >= 1 && !stuckSaid) { stuckSaid = true; push({ type: 'stuck', yaw: r2(p.yaw), ...where() }); want('stuck'); }
      } else { if (stuckSaid) push({ type: 'unstuck', seconds: r2(stuckFor), ...where() }); stuckFor = 0; stuckSaid = false; }
    }
    if ((peek.push ?? 0) > 0.1) touched();
    if (!idleSince && game.mode === 'free' && !game.paused && !document.hidden && performance.now() - lastInput > IDLE_S * 1000) { idleSince = performance.now(); push({ type: 'idle', ...where() }); }
    dot.style.display = game.mode === 'title' ? 'block' : 'none';
    if (label !== prompt) { prompt = label; push({ type: 'prompt', label, ...where() }); }
  };

  const afterRender = (): void => {
    const t = performance.now();
    const playing = game.playable && !game.paused;
    if (playing) {
      const l = measureLean();
      if (l > lean) lean = l;
      if (action && l > action.lean) action.lean = l;
    }
    // Frame time is the gap between frames; the first after a pause or a hidden tab is not counted.
    const gap = lastFrame ? t - lastFrame : 0;
    lastFrame = t;
    if (playing && gap > 0 && gap < 2000) {
      if (frames.add(gap, cpuMs, info.render.calls, info.render.triangles)) { const w = where(); frames.worstAt = [w.x, w.z]; }
      if (gap > SLOW_MS && game.mode !== 'loading') { push({ type: 'slow-frame', ms: Math.round(gap), calls: info.render.calls, ...where() }); want('slow'); }
    }
    if (t - framesAt > FRAMES_MS) {
      framesAt = t;
      const f = frames.take();
      // What the recorder itself cost per frame, so its own weight shows up in every report.
      if (f) push({ type: 'frames', beat: game.beat?.id, place: game.place?.id, ...f, recorder: Math.round((ownMs / Math.max(ownN, 1)) * 1000) / 1000 });
      ownMs = 0;
      ownN = 0;
    }
    if (t >= nextTrack) { nextTrack = t + 1000 / TRACK_HZ; sample(t); }
    if (game.mode !== 'busy' && game.mode !== 'opening') closeAction();
    else if (!action && game.mode === 'busy') openAction(game.car ? 'car' : 'busy');
    // Holding starts at contact; a second picture shows what is being shown.
    const holding = peek.player?.hands.holding ?? false;
    if (holding && !held) { want('contact'); showing = t + 1500; }
    held = holding;
    if (showing && t >= showing) { showing = 0; want('showing'); }
    if (playing && t - lastShot > SHOT_EVERY_MS && queue.length === 0) want('every-20s');
    if (queue.length && queue[0].due <= t && t - lastShot >= SHOT_GAP_MS && !document.hidden && game.mode !== 'loading') capture(queue.shift()!.kind);
  };

  // Wrap the frame and the render; main.ts and the play-test tools call these through the object.
  const frame = game.frame.bind(game);
  const render = stage.render.bind(stage);
  game.frame = (dt: number) => {
    const a = performance.now();
    frame(dt);
    cpuMs = performance.now() - a;
  };
  stage.render = (dt: number) => {
    if (!on) { render(dt); return; }
    info.autoReset = false;
    info.reset();
    render(dt);
    const a = performance.now();
    try { afterRender(); } catch (e) { on = false; console.warn('review recorder stopped:', e); }
    ownMs += performance.now() - a;
    ownN++;
  };
  unhook.push(() => { game.frame = frame; stage.render = render; info.autoReset = true; });

  // ------------------------------------------------------------ sending
  const flush = (final = false): void => {
    if (!id) return;
    if (events.length) sink.lines('events', events.splice(0).join(''), final);
    if (track.length) sink.lines('track', track.splice(0).join(''), final);
    if (final) sink.session({ ...meta(), ended: new Date().toISOString() }, true);
  };
  const timer = setInterval(() => { try { flush(); } catch { /* next time */ } }, FLUSH_MS);
  unhook.push(() => clearInterval(timer));
  on$('pagehide', () => flush(true));
  const hidden = (): void => { if (document.hidden) flush(); };
  document.addEventListener('visibilitychange', hidden);
  unhook.push(() => document.removeEventListener('visibilitychange', hidden));

  let recorder: MediaRecorder | null = null;
  const startFilm = (): void => {
    if (!film || typeof MediaRecorder === 'undefined' || !local) return;
    const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    if (!type) return;
    recorder = new MediaRecorder(canvas.captureStream(15), { mimeType: type, videoBitsPerSecond: 900_000 });
    recorder.ondataavailable = (e) => { if (e.data.size) sink.film(e.data); };
    recorder.start(10000);
    unhook.push(() => recorder?.state === 'recording' && recorder.stop());
  };

  sink.start(meta()).catch(() => {
    // No dev server plugin here (a preview build, another server): keep it in the tab instead.
    sink = new MemorySink();
    return sink.start(meta());
  }).then((given) => {
    id = given;
    push({ type: 'recording', id, local: sink instanceof DevSink });
    startFilm();
  }, () => { on = false; });

  const api: Recorder = {
    get id() { return id; },
    mark: (note = '') => { capture('mark'); push({ type: 'mark', at: now(), note: note.slice(0, 400), ...where() }); },
    flush,
    stop: () => { flush(true); on = false; for (const u of unhook.splice(0)) u(); },
  };
  if (import.meta.env.DEV) Object.assign(window, { review: api });
  return api;
}
