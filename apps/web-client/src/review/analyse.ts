/**
 * Turns a recorded play (events.jsonl, track.jsonl) into a timeline, numbers and ranked
 * findings. Pure and self-contained: tools/review-play.mjs runs it in Node, tests run it here.
 * Nothing in it judges the player: walking past, silence and leaving are all valid play.
 * Findings are about the game: bodies, hands, frames, prompts, places.
 */

export type Row = Record<string, unknown> & { t: number };
export interface Spot { id: string; x: number; y?: number; z: number }
export interface Finding {
  /** 0 = the player's own mark, 1 = high, 2 = medium, 3 = low. */
  severity: 0 | 1 | 2 | 3;
  kind: string;
  t: number;
  beat: string;
  place: string;
  where: string;
  text: string;
  shot: string;
  look: string;
  x?: number;
  z?: number;
}
export interface Segment {
  beat: string; place: string; t0: number; t1: number; walked: number; driven: number;
  looked: string[]; used: string[]; met: string[]; answered: string[]; ignored: string[]; walkedAway: string[]; endings: string[]; choice: unknown;
  idle: number; deadKeys: number; stuck: number; maxLean: number; frames: { avg: number; p95: number; worst: number; calls: number; tris: number } | null;
}
export interface Metrics {
  seconds: number; walked: number; driven: number; frameAvg: number; frameP95: number; frameWorst: number; slowFrames: number; calls: number; tris: number;
  maxLean: number; bows: number; contactErrors: number; releaseErrors: number; stuck: number; deadKeys: number; idleSeconds: number; errors: number;
  momentsMet: number; momentsAnswered: number; marks: number; shots: number; flicker: number;
}
export interface Review { segments: Segment[]; findings: Finding[]; metrics: Metrics; places: Map<string, Spot[]> }
export interface Options {
  /** Name the spot nearest a town position, e.g. "High Street near bookshop". */
  townName?: (x: number, z: number) => string;
  /** Landmarks of each open place; those never come near are listed as unvisited. */
  landmarks?: Partial<Record<string, Spot[]>>;
  /** Harbor's landmarks under their old name: the same as `landmarks.town`. */
  townSpots?: Spot[];
}

/**
 * The places that are open towns, walked and driven through rather than rooms. The same list
 * as OPEN_PLACES in src/places/place.ts (a test keeps them equal): this file stays free of
 * imports so it runs in plain Node.
 */
export const OPEN = ['town', 'redsea', 'siwa', 'stockholm'] as const;
const isOpen = (place: string): boolean => (OPEN as readonly string[]).includes(place);

/** Thresholds, in one place so the report can print what it measured against. */
export const LIMIT = {
  /** Degrees of torso lean from vertical that reads as bowing. */
  lean: 20, leanHigh: 35,
  /** Things this high (m above the feet) should be reached without bending. */
  standingHeight: 0.7,
  contact: 0.03, contactSoft: 0.01, release: 0.004, movedBeforeContact: 0.002, hold: 0.01,
  slowFrame: 100, p95: 20, calls: 900, tris: 2.5e6,
  /** Prompt changes within FLICKER_S seconds that count as flicker. */
  flicker: 6, flickerSeconds: 3,
  idle: 8, unvisited: 25, roomUnvisited: 3,
};

const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const r1 = (x: number): number => Math.round(x * 10) / 10;

/** Where to look in the code for each kind of trouble. */
export function codeHint(kind: string, place: string, extra = ''): string {
  const builder = place === 'town' ? 'src/places/town-build.ts, src/places/town-*.ts'
    : isOpen(place) ? `src/places/${place}/**, src/stories/${place}/**`
      : place ? `src/places/${place}*.ts` : 'src/places/';
  switch (kind) {
    case 'bow': return 'src/play/handling.ts (reach target and approach), src/character/person.ts (upper-body/spine pose), src/character/ik.ts; the stand point of the hotspot in ' + builder;
    case 'walk-lean': return 'src/character/person.ts (gait blend, lean), src/character/clips.ts';
    case 'contact': case 'release': case 'hold': case 'moved': return `src/play/handling.ts; the item's grip/spec in ${builder}${extra ? ` (item ${extra})` : ''}`;
    case 'slow': case 'frames': case 'budget': return `${builder} (instancing, merged c.fixed, lights), src/render/stage.ts (post passes)`;
    case 'stuck': return `src/world/collision.ts and the blockers placed in ${builder}`;
    case 'dead-e': return 'src/play/game.ts offers() (reach and the 1.3 rad view cone), the hotspot reach in ' + builder;
    case 'dead-e-drive': return 'src/play/game.ts overlay() (driving prompts show only below 0.7 m/s), src/play/vehicle.ts';
    case 'dead-reply': return 'src/play/director.ts replies, src/ui/hud.ts setReplies';
    case 'idle': return 'src/play/game.ts objective/goal and marks, src/ui/hud.ts';
    case 'unvisited': return `${builder} (is it visible, marked, on a path?), src/stories/`;
    case 'flicker': return 'src/play/game.ts offers() (hysteresis bias 0.18, score), src/ui/hud.ts setActions';
    case 'error': return extra || 'see stack';
    default: return builder;
  }
}

/** Split a JSON-lines file, skipping half-written lines. */
export function parseLines(text: string): Row[] {
  const out: Row[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const v = JSON.parse(line) as Row; if (v && typeof v === 'object') out.push(v); } catch { /* cut off by a closing tab */ }
  }
  return out.sort((a, b) => num(a.t) - num(b.t));
}

export function analyse(events: Row[], track: Row[], o: Options = {}): Review {
  const findings: Finding[] = [];
  const shots = events.filter((e) => e.type === 'shot').map((e) => ({ name: str(e.name), kind: str(e.kind), t: num(e.at, e.t) }));
  const shotNear = (t: number, kind = ''): string => {
    let best = '';
    let d = 4;
    for (const s of shots) {
      const k = Math.abs(s.t - t) - (kind && s.kind.startsWith(kind) ? 2 : 0);
      if (k < d && Math.abs(s.t - t) < 6) { d = k; best = s.name; }
    }
    return best;
  };
  // Which beat and place each moment of time belongs to.
  const marks: { t: number; beat: string; place: string }[] = [];
  for (const e of events) {
    if (e.type === 'beat') marks.push({ t: e.t, beat: str(e.beat), place: '' });
    if (e.type === 'place') { const m = marks[marks.length - 1]; if (m && !m.place) m.place = str(e.place); else marks.push({ t: e.t, beat: str(e.beat), place: str(e.place) }); }
  }
  for (const r of track) if (!marks.length && r.beat) marks.push({ t: r.t, beat: str(r.beat), place: str(r.place) });
  const at = (t: number): { beat: string; place: string } => {
    let m = { beat: '', place: '' };
    for (const k of marks) if (k.t <= t + 1e-6) m = k;
    return m;
  };
  const places = new Map<string, Spot[]>();
  for (const e of events) if (e.type === 'place' && Array.isArray(e.hotspots)) places.set(str(e.place), (e.hotspots as Spot[]).map((h) => ({ id: h.id, x: h.x, y: h.y, z: h.z })));
  const whereName = (place: string, x: number, z: number): string => {
    if (place === 'town' && o.townName) return o.townName(x, z);
    let near = '';
    let d = 4;
    for (const h of places.get(place) ?? []) { const k = Math.hypot(h.x - x, h.z - z); if (k < d) { d = k; near = h.id; } }
    return `${place || '?'} (${r1(x)}, ${r1(z)})${near ? ` near ${near}` : ''}`;
  };
  const add = (severity: Finding['severity'], kind: string, t: number, x: number | undefined, z: number | undefined, text: string, shot: string, look: string): void => {
    const { beat, place } = at(t);
    findings.push({ severity, kind, t, beat, place, where: x === undefined || z === undefined ? place : whereName(place, x, z), text, shot, look, x, z });
  };

  // The player's own marks come first.
  for (const e of events) if (e.type === 'mark') add(0, 'mark', num(e.at, e.t), num(e.x), num(e.z), e.note ? `Player note: "${str(e.note)}"` : 'Player marked this moment (no note).', shotNear(num(e.at, e.t), 'mark'), 'look at the picture first');

  for (const e of events) if (e.type === 'error') add(1, 'error', e.t, undefined, undefined, `Error: ${str(e.message)}`, '', codeHint('error', '', str(e.stack || e.source)));

  // Bowing to things that are within easy reach standing up.
  for (const e of events) {
    if (e.type !== 'action') continue;
    const lean = num(e.lean);
    const h = num(e.height, -1);
    if (lean > LIMIT.lean && (h > LIMIT.standingHeight || h < 0)) {
      const sev = lean > LIMIT.leanHigh ? 1 : 2;
      add(h < 0 && sev === 2 ? 3 : sev, 'bow', e.t - num(e.seconds), num(e.x), num(e.z), `Torso leaned ${Math.round(lean)}° (pelvis-neck from vertical) during "${str(e.id)}"${h >= 0 ? `, for something ${h.toFixed(2)} m above the feet` : ''}. Over ${LIMIT.lean}° for things above ${LIMIT.standingHeight} m reads as bowing.`, shotNear(e.t - num(e.seconds) / 2, 'contact'), codeHint('bow', at(e.t).place));
    }
    for (const r of Array.isArray(e.reports) ? (e.reports as Row[]) : []) {
      const item = str(r.item);
      const c = num(r.contactError);
      if (c > LIMIT.contactSoft) add(c > LIMIT.contact ? 1 : 2, 'contact', e.t, num(e.x), num(e.z), `Hand closed ${(c * 100).toFixed(1)} cm from the grip of "${item}"${c > LIMIT.contact ? ' (out of reach: the thing was only looked at)' : ''}.`, shotNear(e.t - num(e.seconds), 'contact'), codeHint('contact', at(e.t).place, item));
      if (num(r.releaseError) > LIMIT.release) add(2, 'release', e.t, num(e.x), num(e.z), `"${item}" was put down ${(num(r.releaseError) * 100).toFixed(1)} cm from where it rests.`, shotNear(e.t), codeHint('release', at(e.t).place, item));
      if (num(r.movedBeforeContact) > LIMIT.movedBeforeContact) add(2, 'moved', e.t, num(e.x), num(e.z), `"${item}" moved ${(num(r.movedBeforeContact) * 100).toFixed(1)} cm before the hand touched it.`, shotNear(e.t - num(e.seconds), 'contact'), codeHint('moved', at(e.t).place, item));
      if (num(r.holdError) > LIMIT.hold) add(3, 'hold', e.t, num(e.x), num(e.z), `"${item}" drifted ${(num(r.holdError) * 100).toFixed(1)} cm from the palm while held.`, shotNear(e.t, 'showing'), codeHint('hold', at(e.t).place, item));
    }
  }
  // Leaning while just walking about, one finding per stretch.
  let leanRun: Row | null = null;
  let leanMax = 0;
  const closeLean = (end: number): void => {
    if (leanRun) add(leanMax > LIMIT.leanHigh ? 1 : 2, 'walk-lean', leanRun.t, num(leanRun.x), num(leanRun.z), `Torso leaned up to ${Math.round(leanMax)}° while ${str(leanRun.mode) === 'free' ? 'walking or standing' : str(leanRun.mode)}, ${r1(end - leanRun.t)} s.`, shotNear(leanRun.t), codeHint('walk-lean', str(leanRun.place)));
    leanRun = null; leanMax = 0;
  };
  for (const r of track) {
    if (r.mode === 'free' && num(r.lean) > LIMIT.lean && !r.paused) { if (!leanRun) leanRun = r; leanMax = Math.max(leanMax, num(r.lean)); } else if (leanRun && r.t - leanRun.t > 0) closeLean(r.t);
  }
  if (leanRun) closeLean(track[track.length - 1].t);

  // Frames: hitches by place, slow stretches, and the budget.
  const loads = events.filter((e) => e.type === 'beat' || e.type === 'pass' || e.type === 'drive').map((e) => e.t);
  const slow = events.filter((e) => e.type === 'slow-frame');
  const clusters = new Map<string, Row[]>();
  for (const e of slow) {
    const settling = loads.some((t) => e.t >= t - 0.5 && e.t < t + 3);
    const key = `${at(e.t).place}:${Math.round(num(e.x) / 10)}:${Math.round(num(e.z) / 10)}:${settling ? 'load' : ''}`;
    clusters.set(key, [...(clusters.get(key) ?? []), e]);
  }
  for (const [key, list] of clusters) {
    const worst = list.reduce((a, b) => (num(b.ms) > num(a.ms) ? b : a));
    const settling = key.endsWith(':load');
    add(settling ? 3 : list.length > 2 || num(worst.ms) > 250 ? 1 : 2, 'slow', worst.t, num(worst.x), num(worst.z), `${list.length} frame${list.length > 1 ? 's' : ''} over ${LIMIT.slowFrame} ms (worst ${num(worst.ms)} ms, ${num(worst.calls)} draw calls)${settling ? ' just after arriving or getting in/out (first-use compile or upload?)' : ''}.`, shotNear(worst.t, 'slow'), codeHint('slow', at(worst.t).place));
  }
  const frames = events.filter((e) => e.type === 'frames');
  for (const f of frames) {
    if (num(f.calls) > LIMIT.calls || num(f.tris) > LIMIT.tris) add(1, 'budget', f.t, num((f.at as number[])?.[0]), num((f.at as number[])?.[1]), `Over budget: ${num(f.calls)} draw calls (limit ${LIMIT.calls}), ${(num(f.tris) / 1e6).toFixed(2)} M triangles (limit ${LIMIT.tris / 1e6} M).`, shotNear(f.t), codeHint('budget', at(f.t).place));
  }
  const slowWindows = frames.filter((f) => num(f.p95) > LIMIT.p95 && num(f.n) > 30);
  if (slowWindows.length) {
    const byPlace = new Map<string, Row[]>();
    for (const f of slowWindows) byPlace.set(str(f.place), [...(byPlace.get(str(f.place)) ?? []), f]);
    for (const [place, list] of byPlace) {
      const w = list.reduce((a, b) => (num(b.p95) > num(a.p95) ? b : a));
      add(2, 'frames', w.t, num((w.at as number[])?.[0]), num((w.at as number[])?.[1]), `${list.length} five-second stretch${list.length > 1 ? 'es' : ''} in ${place} with 95th-percentile frame over ${LIMIT.p95} ms (worst stretch p95 ${num(w.p95)} ms, avg ${num(w.avg)} ms, ${num(w.calls)} calls).`, shotNear(w.t), codeHint('frames', place));
    }
  }

  for (const e of events) if (e.type === 'stuck') add(2, 'stuck', e.t, num(e.x), num(e.z), 'Pushed to move for over a second without getting anywhere.', shotNear(e.t, 'stuck'), codeHint('stuck', at(e.t).place));

  // Presses that did nothing; near a hotspot that means the prompt did not appear where expected.
  for (const e of events) {
    if (e.type !== 'dead-key') continue;
    const place = at(e.t).place;
    let near = '';
    let d = 3;
    for (const h of places.get(place) ?? []) { const k = Math.hypot(h.x - num(e.x), h.z - num(e.z)); if (k < d) { d = k; near = h.id; } }
    if (e.key === 'E') add(near ? 2 : 3, 'dead-e', e.t, num(e.x), num(e.z), `Pressed E ${str(e.mode) === 'drive' ? 'while driving ' : ''}with no prompt showing${near ? `, ${d.toFixed(1)} m from "${near}": the prompt did not show where the player expected it` : ''}.`, shotNear(e.t, 'dead-e'), codeHint(e.mode === 'drive' ? 'dead-e-drive' : 'dead-e', place));
    else add(3, 'dead-reply', e.t, num(e.x), num(e.z), `Pressed ${str(e.key)} with no replies on screen.`, shotNear(e.t), codeHint('dead-reply', place));
  }
  for (const e of events) if (e.type === 'idle-end') {
    const start = [...events].reverse().find((x) => x.type === 'idle' && x.t <= e.t) ?? e;
    add(3, 'idle', e.t - num(e.seconds), num(start.x), num(start.z), `No input for ${Math.round(num(e.seconds))} s while free to move (unsure where to go, or just enjoying the view?).`, shotNear(e.t - num(e.seconds) + 2), codeHint('idle', at(e.t).place));
  }

  // Prompts that come and go quickly.
  const prompts = events.filter((e) => e.type === 'prompt');
  for (let i = 0, last = -1e9; i < prompts.length; i++) {
    let j = i;
    while (j + 1 < prompts.length && prompts[j + 1].t - prompts[i].t < LIMIT.flickerSeconds) j++;
    if (j - i + 1 >= LIMIT.flicker && prompts[i].t > last) {
      const labels = [...new Set(prompts.slice(i, j + 1).map((p) => str(p.label) || '(none)'))];
      add(2, 'flicker', prompts[i].t, num(prompts[i].x), num(prompts[i].z), `Prompt changed ${j - i + 1} times in ${LIMIT.flickerSeconds} s: ${labels.join(' / ')}.`, shotNear(prompts[i].t), codeHint('flicker', at(prompts[i].t).place));
      last = prompts[j].t;
      i = j;
    }
  }

  // Places nobody came near.
  const used = new Set(events.filter((e) => e.type === 'look' || e.type === 'interact').map((e) => str(e.id)));
  for (const [place, spots] of places) {
    const rows = track.filter((r) => r.place === place && r.x !== null);
    if (!rows.length) continue;
    const reach = isOpen(place) ? 6 : LIMIT.roomUnvisited;
    const missed = spots.filter((h) => !used.has(h.id) && !rows.some((r) => Math.hypot(num(r.x) - h.x, num(r.z) - h.z) < reach));
    if (missed.length) add(3, 'unvisited', rows[0].t, undefined, undefined, `Never came near in ${place}: ${missed.map((h) => h.id).join(', ')}.`, '', codeHint('unvisited', place));
    const marks = isOpen(place) ? o.landmarks?.[place] ?? (place === 'town' ? o.townSpots : undefined) : undefined;
    if (marks) {
      const far = marks.filter((s) => !rows.some((r) => Math.hypot(num(r.x) - s.x, num(r.z) - s.z) < LIMIT.unvisited));
      const name = place === 'town' ? 'Town' : `${place.charAt(0).toUpperCase()}${place.slice(1)}`;
      if (far.length) add(3, 'unvisited', rows[0].t, undefined, undefined, `${name} landmarks never within ${LIMIT.unvisited} m: ${far.map((s) => s.id).join(', ')}.`, '', codeHint('unvisited', place));
    }
  }

  findings.sort((a, b) => a.severity - b.severity || a.t - b.t);
  const segments = timeline(events, track, marks);
  return { segments, findings, metrics: metrics(events, track, segments, findings), places };
}

function timeline(events: Row[], track: Row[], marks: { t: number; beat: string; place: string }[]): Segment[] {
  const end = Math.max(num(track[track.length - 1]?.t), num(events[events.length - 1]?.t));
  return marks.map((m, i) => {
    const t1 = marks[i + 1]?.t ?? end;
    const stop = marks[i + 1]?.t ?? Infinity;
    const ev = events.filter((e) => e.t >= m.t && e.t < stop);
    const rows = track.filter((r) => r.t >= m.t && r.t < stop);
    let walked = 0;
    let driven = 0;
    for (let k = 1; k < rows.length; k++) {
      const a = rows[k - 1];
      const b = rows[k];
      if (a.x === null || b.x === null || a.place !== b.place) continue;
      const d = Math.hypot(num(b.x) - num(a.x), num(b.z) - num(a.z));
      // A jump of metres in a fifth of a second is a teleport (a door, a test tool), not walking.
      if (d > (b.mode === 'drive' ? 12 : 3)) continue;
      if (b.mode === 'drive') driven += d; else walked += d;
    }
    const ids = (type: string, f: (e: Row) => boolean = () => true): string[] => [...new Set(ev.filter((e) => e.type === type && f(e)).map((e) => str(e.id)))];
    const fr = ev.filter((e) => e.type === 'frames');
    const n = fr.reduce((s, f) => s + num(f.n), 0);
    return {
      beat: m.beat, place: m.place, t0: m.t, t1, walked: Math.round(walked), driven: Math.round(driven),
      looked: ids('look'), used: ids('interact'), met: ids('moment-met'), answered: ids('reply', (e) => e.reply !== null && e.reply !== undefined),
      ignored: ids('reply', (e) => e.reply === null || e.reply === undefined), walkedAway: ids('moment-left'),
      endings: ev.filter((e) => e.type === 'moment-done').map((e) => `${str(e.id)}${e.ending ? `: ${str(typeof e.ending === 'object' ? (e.ending as Row).id ?? JSON.stringify(e.ending) : e.ending)}` : ''}`),
      choice: ev.find((e) => e.type === 'choice')?.pick ?? null,
      idle: Math.round(ev.filter((e) => e.type === 'idle-end').reduce((s, e) => s + num(e.seconds), 0)),
      deadKeys: ev.filter((e) => e.type === 'dead-key').length, stuck: ev.filter((e) => e.type === 'stuck').length,
      maxLean: Math.max(0, ...rows.map((r) => num(r.lean))),
      frames: n ? { avg: r1(fr.reduce((s, f) => s + num(f.avg) * num(f.n), 0) / n), p95: Math.max(...fr.map((f) => num(f.p95))), worst: Math.max(...fr.map((f) => num(f.worst))), calls: Math.max(...fr.map((f) => num(f.calls))), tris: Math.max(...fr.map((f) => num(f.tris))) } : null,
    };
  });
}

function metrics(events: Row[], track: Row[], segments: Segment[], findings: Finding[]): Metrics {
  const fr = events.filter((e) => e.type === 'frames');
  const n = fr.reduce((s, f) => s + num(f.n), 0);
  const reports = events.filter((e) => e.type === 'action').flatMap((e) => (Array.isArray(e.reports) ? (e.reports as Row[]) : []));
  return {
    seconds: Math.round(Math.max(num(track[track.length - 1]?.t), num(events[events.length - 1]?.t))),
    walked: segments.reduce((s, x) => s + x.walked, 0), driven: segments.reduce((s, x) => s + x.driven, 0),
    frameAvg: n ? r1(fr.reduce((s, f) => s + num(f.avg) * num(f.n), 0) / n) : 0,
    frameP95: n ? r1(fr.reduce((s, f) => s + num(f.p95) * num(f.n), 0) / n) : 0,
    frameWorst: Math.round(Math.max(0, ...fr.map((f) => num(f.worst)))),
    slowFrames: events.filter((e) => e.type === 'slow-frame').length,
    calls: Math.max(0, ...fr.map((f) => num(f.calls))), tris: Math.max(0, ...fr.map((f) => num(f.tris))),
    maxLean: Math.max(0, ...track.map((r) => num(r.lean))),
    bows: findings.filter((f) => f.kind === 'bow').length,
    contactErrors: reports.filter((r) => num(r.contactError) > LIMIT.contactSoft).length,
    releaseErrors: reports.filter((r) => num(r.releaseError) > LIMIT.release).length,
    stuck: events.filter((e) => e.type === 'stuck').length, deadKeys: events.filter((e) => e.type === 'dead-key').length,
    idleSeconds: Math.round(events.filter((e) => e.type === 'idle-end').reduce((s, e) => s + num(e.seconds), 0)),
    errors: events.filter((e) => e.type === 'error').length,
    momentsMet: new Set(events.filter((e) => e.type === 'moment-met').map((e) => e.id)).size,
    momentsAnswered: events.filter((e) => e.type === 'reply' && e.reply !== null && e.reply !== undefined).length,
    marks: events.filter((e) => e.type === 'mark').length, shots: events.filter((e) => e.type === 'shot').length,
    flicker: findings.filter((f) => f.kind === 'flicker').length,
  };
}

/** Lower is better for every metric except these, which only describe how the play went. */
export const NEUTRAL = new Set<keyof Metrics>(['walked', 'driven', 'momentsMet', 'momentsAnswered', 'shots', 'marks', 'seconds']);
