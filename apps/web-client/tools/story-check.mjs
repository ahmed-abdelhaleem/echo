/**
 * Meet every optional moment of the town in its own beat, in several ways, and say how it went.
 *
 * Usage: node tools/story-check.mjs [id...] [--journey=harbor|redsea|siwa|stockholm] [--ways=first,second,third,silence,away] [--dt=20] [--pictures] [--out=dir]
 *   first|second|third  always give that reply (or the last there is), press E at its prompts
 *   silence             never answer and never press anything
 *   away                walk away 2 s after it began
 * For each it reports: started, lines spoken (over 100 characters flagged), replies offered,
 * the ending reached, game time taken, console errors, people left inside walls or on the road,
 * hands that closed (or held on) more than 3 cm from the grip of what they took,
 * items not given back, actors standing in the player, and moments talking over each other.
 * A moment still going at the end is fine when it waits for the player (a prompt to press, a
 * reply on offer, an activity ready to be done again): that is reported as "waits", not as a
 * failure. Only what a player could not get out of is flagged: an item left in the hands with
 * nothing to do with it, a moment that holds on with nothing to answer, people in walls or on
 * the road, people standing in the player, and two moments talking at once.
 * Activities (repeat) are met three ways (first, second, away): without the player they do nothing.
 * Phone moments may take up to 280 s of game time to find a calm moment.
 * The scrape is set off as the car would: standing by a parked car, the road says 'scrape-parked'.
 * --pictures films each moment three times, once per moment: a second after it begins
 * (<id>-start.jpg), at its first reply (<id>-reply.jpg) and as it ends (<id>-end.jpg), in --out
 * (default: TMPDIR).
 * A story person holding their own thing (what was in their hands when the beat began, or
 * something the player never had while the moment still goes on) is fine; so is someone who
 * stands inside a blocker without moving all meeting long (staff behind a counter): they are
 * listed as "staff", not failed.
 * Before a moment is met, the moment's `forCheck()` (or the place's `open.forCheck(id)`) is
 * called if there is one, to make ready what a player would have done first: skates on for a
 * practice on the ice. If it gives back a spot ({ x, z, yaw? }) the player is stood there.
 * Items a moment lists in `carriedOff` leave with somebody on purpose and are not flagged.
 * Three browsers share the moments. Needs the dev server on http://localhost:5180 (or ECHO_URL).
 */
import { mkdirSync } from 'node:fs';
import { install, launch } from './playtest.mjs';
import { JOURNEYS } from '../src/play/beats.ts';

const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const ids = args.filter((a) => !a.startsWith('--'));
const WAYS = (flag('ways') ?? 'first,second,third,silence,away').split(',');
const fps = Number(flag('dt') ?? 20);
const out = flag('out') ?? `${process.env.TMPDIR ?? '/tmp'}/story-check`;
const pictures = args.includes('--pictures');
if (pictures) mkdirSync(out, { recursive: true });
const JOURNEY = flag('journey') ?? 'harbor';
if (!JOURNEYS[JOURNEY]) throw new Error(`no journey "${JOURNEY}"`);
/** The stretches of the journey that happen in an open place: where optional moments live. */
const TOWN = JOURNEYS[JOURNEY].beats.filter((b) => ['town', 'redsea', 'siwa', 'stockholm'].includes(b.place)).map((b) => b.id);
const SAVE = JOURNEYS[JOURNEY].save;
const t0 = Date.now();

/** Installed in the page after the player: meets one moment in one way. */
async function kit() {
  const { listen } = await import('/src/review/events.ts');
  // The roads and the parked cars are the place's own, read from its open descriptor.
  const onRoad = (x, z) => window.game.place.open?.onRoad(x, z) ?? false;
  window.__plan = { get PARKED() { return window.game.place.open?.parked ?? []; } };
  const { readFor } = await import('/src/play/director.ts');
  const { SEATS: seats } = await import('/src/places/town-seats.ts');
  const g = window.game;
  const pt = window.__pt;
  // Where a hand that ended short was, and what it reached for, to say with the finding.
  // (The class is taken from the game itself: after an edit the dev server serves a second copy of the module.)
  const kind = Object.getPrototypeOf(g.player.hands);
  const reach = kind.reach;
  kind.reach = async function (side, target, ...rest) {
    const left = await reach.call(this, side, target, ...rest);
    if (left > 0.03 && this.report) {
      const e = target().elements;
      const p = this.person.position;
      this.report.short = `from ${p.x.toFixed(2)},${p.z.toFixed(2)} yaw ${this.person.yaw.toFixed(2)} to ${e[12].toFixed(2)},${e[14].toFixed(2)}, ${(e[13] - p.y).toFixed(2)} up`;
    }
    return left;
  };
  const says = [];
  listen((e) => { if (e.type === 'moment-met' && job && e.id === job.id && job.met === null) job.met = g.clock - job.start; if (e.type === 'moment-done' && job && e.id === job.id) job.done = true; if (e.type === 'say') says.push({ id: e.id, name: e.name, text: e.text, t: g.clock, until: g.clock + readFor(String(e.text)) }); });
  const running = (id) => g.director.list.find((r) => r.moment.id === id);
  const where = (at) => (typeof at === 'function' ? at() : at);
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

  /** Every moment of the town and its beats. */
  const all = () => g.director.list.map((r) => ({ id: r.moment.id, title: r.moment.title, beats: r.moment.beats, radius: r.moment.radius, repeat: !!r.moment.repeat }));

  let job = null;

  /** Everybody whose hands this meeting may use. */
  const hands = (r) => [...new Set([g.player, ...r.moment.actors])].map((a) => ({ name: a.name, hands: a.hands }));

  /** Stand a little inside its radius, on free ground and off the road, facing it. */
  async function prepare(id, way) {
    const r = running(id);
    if (!r || !r.on) return { ok: false, why: `not on in ${g.beat.id}` };
    let at = where(r.moment.at);
    // The scrape happens only when a parked car is scraped: stand by one and let the road say so.
    if (id === 'scrape') {
      const { PARKED } = window.__plan;
      const car = PARKED.find((q) => q.id === 'p2');
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const x = car.x + Math.sin(a) * 2.6;
        const z = car.z + Math.cos(a) * 2.6;
        if (g.place.world.isFree(x, z, 0.3) && !onRoad(x, z)) { g.player.person.place(x, z, Math.atan2(car.x - x, car.z - z)); break; }
      }
      g.director.onRoad('scrape-parked');
      at = where(r.moment.at);
      if (at.y < -10) return { ok: false, why: 'the scrape did not take: no parked car near' };
    }
    // A moment that follows the player (somewhere to sit) is met beside the first free bench.
    if (flat(at, g.player.person.position) < 0.01) {
      const seat = seats.find((x) => x.kind === 'bench' && g.place.world.isFree(x.x + Math.sin(x.yaw) * 1.2, x.z + Math.cos(x.yaw) * 1.2, 0.3));
      if (seat) at = { x: seat.x + Math.sin(seat.yaw) * 0.6, y: 0, z: seat.z + Math.cos(seat.yaw) * 0.6 };
    }
    const w = g.place.world;
    // An endless radius (a message on the phone) is met anywhere: two metres will do.
    const d = Number.isFinite(r.moment.radius) ? Math.min(r.moment.radius * 0.6, Math.max(1.2, r.moment.radius - 1)) : 2;
    let spot = null;
    for (const k of [1, 0.75, 1.3, 0.5]) for (let i = 0; i < 16 && !spot; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = at.x + Math.sin(a) * d * k;
      const z = at.z + Math.cos(a) * d * k;
      if (w.isFree(x, z, 0.3) && !onRoad(x, z)) spot = { x, z };
    }
    if (!spot) return { ok: false, why: 'no free ground near it' };
    const yaw = Math.atan2(at.x - spot.x, at.z - spot.z);
    g.player.person.place(spot.x, spot.z, yaw);
    g.player.walker.cancel();
    g.rig.snap(g.player.person.position, yaw);
    says.length = 0;
    // Who holds what, and stands where, as the meeting begins: their own things and their own spot.
    const own = new Map(r.moment.actors.filter((a) => a.hands.item).map((a) => [a.name, a.hands.item.id]));
    const stood = new Map(r.moment.actors.map((a) => [a.name, { x: a.person.position.x, z: a.person.position.z, moved: 0 }]));
    job = { id, way, r, start: g.clock, met: null, ended: null, offers: [], offered: null, used: new Set(), shared: 0, picture: false, pressed: 0, carriedDuring: false, drove: false, own, stood, touched: new Set(), hands: hands(r).map((x) => ({ ...x, from: x.hands.history.length })) };
    // What a player would have done first (skates on), if the moment or the place says.
    try {
      const there = r.moment.forCheck ? await r.moment.forCheck() : await g.place.open?.forCheck?.(id);
      // It may say where a player would be by then (on the ice): stand her there instead.
      if (there && Number.isFinite(there.x) && Number.isFinite(there.z)) {
        const yaw = Number.isFinite(there.yaw) ? there.yaw : Math.atan2(at.x - there.x, at.z - there.z);
        g.player.person.place(there.x, there.z, yaw);
        g.player.walker.cancel();
        g.rig.snap(g.player.person.position, yaw);
      }
    } catch (e) { return { ok: false, why: `forCheck failed: ${String(e?.message ?? e).slice(0, 120)}` }; }
    return { ok: true };
  }

  /** Run until a picture is wanted or it is over. */
  async function advance(limit) {
    const j = job;
    const r = j.r;
    // A message on the phone waits for a calm moment, up to 280 s; an activity waits for the player.
    limit ??= !Number.isFinite(r.moment.radius) ? 280 : r.moment.repeat ? 45 : 200;
    // Nothing new said, offered or prompted for this long: it is waiting, and that is enough to know.
    const still = !Number.isFinite(r.moment.radius) ? 280 : r.moment.repeat ? 20 : 110;
    const pick = { first: 0, second: 1, third: 2 }[j.way];
    // Counted in frames: the game clock stands still while paused or loading.
    for (let f = 0; f < limit * pt.fps; f++) {
      if (g.paused || g.mode === 'loading' || !g.place.open) {
        j.odd = j.odd ?? `game ${g.paused ? 'paused' : g.mode === 'loading' ? 'loading' : `in ${g.place.id}`} at ${(g.clock - j.start).toFixed(0)} s`;
        return { done: true };
      }
      await pt.frames(1);
      const now = g.clock - j.start;
      j.ran = now;
      if (r.live && j.met === null) j.met = now;
      if (j.met === null && now > 12) return { done: true };
      // A moment that keeps offering itself again (an activity) counts as ended at its first finish.
      if (j.met !== null && !r.live && (!r.moment.repeat || j.met < now - 0.5 || j.done)) {
        j.ended = now;
        await pt.frames(30);
        if (window.__scPictures && !shot.has(`${j.id}-end`)) { shot.add(`${j.id}-end`); return { done: true, picture: 'end' }; }
        return { done: true };
      }
      if (window.__scPictures && j.met !== null && now > j.met + 1 && !shot.has(`${j.id}-start`)) { shot.add(`${j.id}-start`); return { picture: 'start' }; }
      if (g.carrying) j.carriedDuring = true;
      const had = g.player.hands.item ?? g.carrying;
      if (had) j.touched.add(had.id);
      for (const a of r.moment.actors) {
        const s = j.stood.get(a.name);
        if (s) s.moved = Math.max(s.moved, Math.hypot(a.person.position.x - s.x, a.person.position.z - s.z));
      }
      // What the moment shows the player right now; any change counts as something happening.
      const sign = `${says.length}|${r.offered ? r.offered.replies.length : 0}|${r.prompts.map((x) => x.id).join(',')}|${g.mode}`;
      if (sign !== j.sign) { j.sign = sign; j.changed = now; }
      if (j.met !== null && now - (j.changed ?? 0) > still && g.mode === 'free') return { done: true, timeout: true };
      for (const a of r.moment.actors) if (a.person.object.visible && flat(a.person.position, g.player.person.position) < 0.4) { j.shared++; j.sharedBy = `${a.name} ${flat(a.person.position, g.player.person.position).toFixed(2)} m, ${g.mode}`; }
      if (r.offered && r.offered !== j.offered) {
        j.offered = r.offered;
        j.offers.push(r.offered.replies.map((x) => x.label));
        j.answeredAt = g.clock + 0.7;
        if (window.__scPictures && !shot.has(`${j.id}-reply`)) { shot.add(`${j.id}-reply`); await pt.frames(2); return { picture: 'reply' }; }
      }
      if (j.way === 'away') {
        if (now > (j.met ?? 1e9) + 2) {
          const at = where(r.moment.at);
          const p = g.player.person.position;
          if (g.mode === 'free') pt.steer(p.x - at.x, p.z - at.z, true); else if (g.mode === 'busy') pt.hold(['KeyS']);
        }
        continue;
      }
      if (j.way === 'silence') continue;
      // Say the chosen thing, a moment after it is offered.
      if (r.offered && g.clock > j.answeredAt && g.hud.answering) {
        const n = r.offered.replies.length;
        pt.key(`Digit${Math.min(pick, n - 1) + 1}`);
        j.answeredAt = g.clock + 0.7;
        continue;
      }
      // Something to do with the hands or the body.
      if (g.mode === 'busy' && (g.answers ?? []).length > 0 && g.clock > (j.keyAt ?? 0)) {
        const keys = g.answers.map((a) => a.key);
        pt.key(pick === 1 && keys.includes('F') ? 'KeyF' : 'KeyE');
        j.keyAt = g.clock + 0.8;
        j.pressed++;
        continue;
      }
      // Sat down or busy with nothing more to do or say: a player would get up and walk on after a while.
      if ((g.player.person.seat || g.mode === 'busy') && !r.offered) {
        j.idle = (j.idle ?? 0) + 1 / pt.fps;
        if (j.idle > 8) { pt.hold(['KeyS']); await pt.frames(Math.round(0.6 * pt.fps)); pt.hold([]); j.idle = 0; j.rose = (j.rose ?? 0) + 1; }
      } else j.idle = 0;
      // Nothing happening yet: a curious player goes closer.
      if (g.mode === 'free' && !r.offered && !j.closer && j.met !== null && now - j.met > 4 && says.every((x) => x.id !== j.id) && ![...g.director.prompts()].some((x) => x.id.startsWith(`${j.id}:`))) {
        j.closer = true;
        const at = where(r.moment.at);
        await pt.walkTo({ id: '-', at, stand: at }, { done: () => flat(at, g.player.person.position) < 2 || !r.live || !!r.offered, seconds: 20 });
      }
      if (g.mode === 'free' && !r.offered) {
        const p = [...g.director.prompts()].find((x) => x.id.startsWith(`${j.id}:`) && !j.used.has(x.id) && flat(x.at(), g.player.person.position) < 30);
        if (p) {
          j.used.add(p.id);
          const at = p.at();
          const walked = await pt.walkTo({ id: p.id, at, stand: at }, { near: Math.max(0.5, p.reach - 0.6), seconds: 25 });
          if (walked.ok) { pt.key('KeyE'); j.pressed++; }
        }
      }
    }
    return { done: true, timeout: true };
  }
  /** Moments already pictured. */
  const shot = new Set();

  /** How it went. */
  function report() {
    const j = job;
    const r = j.r;
    pt.hold([]);
    const w = g.place.world;
    const walls = [];
    const staff = [];
    const road = [];
    const held = [];
    const live0 = !!r.live;
    for (const a of r.moment.actors) {
      if (!a.person.object.visible) continue;
      const p = a.person.position;
      if (!a.person.seat && !w.isFree(p.x, p.z, 0.12)) {
        // Behind a counter all meeting long, never moving: where the place put them.
        const s = j.stood.get(a.name);
        if (s && s.moved < 0.05) staff.push(`${a.name}@${p.x.toFixed(1)},${p.z.toFixed(1)}`);
        else walls.push(`${a.name}@${p.x.toFixed(1)},${p.z.toFixed(1)}`);
      }
      if (onRoad(p.x, p.z)) road.push(`${a.name}@${p.x.toFixed(1)},${p.z.toFixed(1)}`);
      const item = a.hands.item;
      // Their own: held from the start, or something the player never had while the moment goes on.
      // Or something the moment says leaves with somebody on purpose.
      const theirs = item && (j.own.get(a.name) === item.id || (live0 && !j.touched.has(item.id)) || r.moment.carriedOff?.includes(item.id));
      if ((item || a.hands.holding) && !theirs) held.push(`${a.name} holds ${item?.id}`);
    }
    // What the moment still offers: a prompt, a reply, or (for an activity) itself again.
    const live = !!r.live;
    const waits = live ? [r.offered ? `replies: ${r.offered.replies.map((x) => x.label.slice(0, 24)).join(' / ')}` : '', ...r.prompts.map((x) => `prompt "${x.prompt}"`)].filter(Boolean) : [];
    if (live && waits.length === 0 && r.moment.repeat) waits.push('ready again');
    // Marked on the map: someone waits for the player to go and do something (fetch the car).
    if (live && waits.length === 0 && r.mark) waits.push('marked on the map');
    const item = g.player.hands.item ?? g.carrying;
    // An item is stuck when nothing can be done with it: the moment is over, or it offers nothing.
    if (item && (!live || waits.length === 0) && !g.carrying) held.push(`player holds ${item.id} with nothing to do with it`);
    if (item && g.carrying && !live && !g.place.drops.some((d) => d.accepts.includes(item.id)) && !r.moment.carriedOff?.includes(item.id)) held.push(`player carries ${item.id} after it ended`);
    // Skating or swimming, the motion holds the body on a seat of its own: that is not sitting.
    if (g.player.person.seat && !g.motion?.holds) held.push('player left seated');
    if (g.mode !== 'free') held.push(`player left in mode ${g.mode}`);
    if (j.odd) held.push(j.odd);
    const mine = says.filter((s) => s.id === j.id);
    const over = [];
    for (const a of says) for (const b of says) if (a.id < b.id && a.t < b.until && b.t < a.until) over.push(`${a.id}/${b.id}`);
    // The same 3 cm at which a pick-up counts as out of reach (OUT_OF_REACH in play/handling.ts).
    const grips = j.hands.flatMap((x) => x.hands.history.slice(x.from).map((q) => ({ who: x.name, item: q.item, contact: q.contactError, hold: q.holdError, short: q.short ?? '' })));
    const loose = grips.filter((q) => q.contact > 0.03 || q.hold > 0.03).map((q) => `${q.who} took ${q.item} ${(q.contact * 100).toFixed(1)} cm off, held ${(q.hold * 100).toFixed(1)} cm off (${q.short})`);
    const state = g.save.evening.moments[j.id]?.state ?? null;
    const echo = g.save.evening.echoes.find((e) => e.id === j.id);
    return {
      started: j.met !== null, metAt: j.met, ran: j.ran ?? 0, took: j.ended !== null && j.met !== null ? j.ended - j.met : null, ended: j.ended !== null,
      lines: mine.length, long: mine.filter((s) => s.text.length > 100).map((s) => `${s.name}: ${s.text.slice(0, 60)}... (${s.text.length})`),
      offers: j.offers, pressed: j.pressed, state, ending: echo?.title ?? null, walls, staff, road, held, loose, shared: j.shared, sharedBy: j.sharedBy, over: [...new Set(over)],
      waits, stuck: live && waits.length === 0 && !r.moment.repeat && !!j.changed && j.ran - j.changed > 60,
      words: mine.map((s) => `${s.name}: ${s.text}`),
    };
  }

  window.__sc = { all, prepare, advance, report, live: () => job?.r.live };
}

/** One lane: a browser, and the moments given to it. */
async function lane(n, queue, rows, opened = null) {
  if (queue.length === 0) { await opened?.browser.close(); return; }
  const { browser, page, errors } = opened ?? await launch(`/?beat=${queue[0].beat}`, { storage: { [SAVE]: null, 'echo.quiet': '1' } });
  await page.evaluate(install, fps);
  await page.evaluate(kit);
  await page.evaluate((on) => { window.__scPictures = on; }, pictures);
  await page.evaluate(() => window.__pt.skipOpening());
  // Each lane takes the next meeting as it gets free, so the three finish together.
  for (let job = queue.shift(); job; job = queue.shift()) {
    const mark = errors.length;
    const t = Date.now();
    if (process.env.SC_TRACE) console.log(`.. ${job.id} ${job.way}`);
    // A page that stops answering is stuck in a loop: say where, then give up on this lane.
    let hung = '';
    const watch = setTimeout(async () => {
      try {
        const cdp = await page.context().newCDPSession(page);
        const paused = new Promise((r) => cdp.once('Debugger.paused', r));
        await cdp.send('Debugger.enable');
        await cdp.send('Debugger.pause');
        const e = await Promise.race([paused, new Promise((r) => setTimeout(() => r(null), 5000))]);
        hung = e ? e.callFrames.slice(0, 8).map((f) => `${f.functionName || '(anon)'} ${f.url.replace(/^.*\/src\//, 'src/').replace(/\?.*$/, '')}:${f.location.lineNumber + 1}`).join(' < ') : 'no stack';
        console.log(`!! ${job.id} ${job.way} hung: ${hung}`);
      } catch (e) { hung = `watchdog: ${e.message}`; console.log(`!! ${job.id} ${job.way} hung (${hung})`); }
      await browser.close();
    }, Number(process.env.SC_WATCH ?? 45000));
    let row;
    try {
      // Every meeting starts from a fresh beat.
      await page.evaluate((b) => window.__pt.start(window.game.journey.beats.findIndex((x) => x.id === b)), job.beat);
      if (process.env.SC_TRACE) console.log('   started the beat');
      const ready = await page.evaluate(([id, way]) => window.__sc.prepare(id, way), [job.id, job.way]);
      if (process.env.SC_TRACE) console.log('   prepared', JSON.stringify(ready));
      if (!ready.ok) row = { ...job, why: ready.why };
      else {
        for (let k = 0; ; k++) {
          // SC_STEP=n runs the meeting n game seconds at a time and says where it stands, to find a hang.
          const step = Number(process.env.SC_STEP ?? 0);
          const s = await page.evaluate((n) => window.__sc.advance(n || undefined), step);
          if (step) {
            console.log(`   ${job.id} +${(k + 1) * step}s`, await page.evaluate(() => JSON.stringify({ mode: game.mode, live: window.__sc.live(), seat: !!game.player.person.seat, p: [game.player.person.position.x.toFixed(1), game.player.person.position.z.toFixed(1)], offer: game.offer?.id })));
            if (!s.done || (s.timeout && k < 20)) continue;
          }
          if (s.picture) {
            // Let the CSS fade of the fresh beat finish first.
            await page.waitForFunction(() => !document.getElementById('fade').classList.contains('on'), null, { timeout: 3000 }).catch(() => {});
            await page.waitForTimeout(500);
            await page.evaluate(() => window.__pt.picture());
            await page.screenshot({ path: `${out}/${job.id}-${s.picture}.jpg`, type: 'jpeg', quality: 60 });
            if (!s.done) continue;
          }
          break;
        }
        row = { ...job, ...(await page.evaluate(() => window.__sc.report())) };
      }
    } catch (e) { row = { ...job, why: String(e.message).split('\n')[0].slice(0, 200) }; }
    clearTimeout(watch);
    if (hung) row = { ...job, why: `page hung: ${hung}` };
    row.errors = errors.slice(mark);
    row.real = (Date.now() - t) / 1000;
    rows.push(row);
    console.log(line(row));
    if (hung) break;
  }
  await browser.close().catch(() => {});
  void n;
}

function line(r) {
  if (r.why) return `${r.id.padEnd(16)} ${r.way.padEnd(8)} NOT RUN: ${r.why}`;
  const bad = [];
  if (!r.started) bad.push('never started');
  if (r.stuck) bad.push('holds on with nothing to answer');
  if (r.long.length) bad.push(`${r.long.length} long lines`);
  if (r.walls.length) bad.push(`inside walls: ${r.walls.join(' ')}`);
  if (r.road.length) bad.push(`on the road: ${r.road.join(' ')}`);
  if (r.held.length) bad.push(r.held.join(', '));
  if (r.loose.length) bad.push(r.loose.join(', '));
  if (r.shared > 10) bad.push(`actor in the player for ${r.shared} frames (last ${r.sharedBy})`);
  if (r.over.length) bad.push(`talking over: ${r.over.join(' ')}`);
  if (r.errors.length) bad.push(`errors: ${r.errors.slice(0, 2).join(' | ')}`);
  const offers = r.offers.map((o) => o.length).join('+') || '0';
  const how = r.ended ? `ended after ${r.took.toFixed(0)}s` : r.waits.length ? `waits after ${r.ran.toFixed(0)}s (${r.waits.join('; ')})` : `ran ${r.ran.toFixed(0)}s`;
  const staff = r.staff?.length ? ` staff ${r.staff.join(' ')}` : '';
  return `${r.id.padEnd(16)} ${r.way.padEnd(8)} ${r.started ? `met ${r.metAt.toFixed(1)}s` : 'unmet'} ${how} lines ${r.lines} replies ${offers} keys ${r.pressed} state ${r.state ?? '-'}${r.ending ? ` "${r.ending}"` : ''}${staff} (${r.real.toFixed(0)}s real)${bad.length ? `  !! ${bad.join('; ')}` : ''}`;
}

// Which moments exist, and in which beat to meet each.
// The first lane's browser asks the game; the other two open meanwhile.
const first = launch(`/?beat=${TOWN[0]}`, { storage: { [SAVE]: null, 'echo.quiet': '1' } });
const others = TOWN.slice(1, 3).map((b) => launch(`/?beat=${b}`, { storage: { [SAVE]: null, 'echo.quiet': '1' } }));
const list = await (async () => {
  const { page } = await first;
  await page.waitForFunction(() => window.game.director && window.game.mode !== 'loading', null, { timeout: 60000 });
  return page.evaluate(() => window.game.director.list.map((r) => ({ id: r.moment.id, beats: r.moment.beats, repeat: !!r.moment.repeat, phone: !Number.isFinite(r.moment.radius) })));
})();
const chosen = list.filter((m) => ids.length === 0 || ids.includes(m.id));
console.log(`${chosen.length} moments: ${chosen.map((m) => `${m.id}(${m.beats.join('/')})`).join(', ')}`);
const jobs = chosen.flatMap((m) => {
  const beat = m.beats.find((b) => TOWN.includes(b));
  const ways = m.repeat && !flag('ways') ? WAYS.filter((w) => w === 'first' || w === 'second' || w === 'away') : WAYS;
  return beat ? ways.map((way) => ({ id: m.id, beat, way, cost: m.phone ? 3 : m.repeat ? 1 : 2 })) : [];
});
// The longest first, so nobody is left with a phone call at the end.
jobs.sort((a, b) => b.cost - a.cost);
const rows = [];
await Promise.all([first, ...others].map(async (b, n) => lane(n, jobs, rows, await b)));

// What was said, once per moment, for reading.
const said = new Map();
for (const r of rows) if (r.words?.length > (said.get(r.id)?.length ?? 0)) said.set(r.id, r.words);
console.log('\n== words');
for (const [id, words] of said) console.log(`${id}:\n  ${words.join('\n  ')}`);
const bad = rows.filter((r) => r.why || !r.started || r.stuck || r.errors.length || r.walls?.length || r.road?.length || r.held?.length || r.loose?.length || r.over?.length || r.shared > 10 || r.long?.length);
const waiting = rows.filter((r) => !r.why && r.started && !r.ended && !bad.includes(r)).length;
console.log(`\n${rows.length - bad.length}/${rows.length} meetings clean (${waiting} of them still waiting for the player) in ${((Date.now() - t0) / 1000).toFixed(0)} s${pictures ? `; pictures in ${out}` : ''}`);
for (const r of bad) console.log(`  !! ${line(r).replace(/\s+/g, ' ')}`);
process.exit(bad.length ? 1 : 0);
