/**
 * Is an open place fit to be played? The numbers of docs/journeys/architecture.md section 6,
 * and the mistakes a map makes, checked in the running game.
 *
 *   node tools/place-check.mjs <journey> [--only beat,beat] [--frames=40] [--out <file.json>]
 *
 * For every stretch of the journey:
 *   - it loads within 8 s (warm cache), with no console error;
 *   - at the spawn and at every view of the place's tour (`place.open.tour`), at 1920 x 1080
 *     and "Best": the frame within 12.0 ms (median, with the GPU finished), at most 900 draw
 *     calls and 2.5 M triangles;
 *   - at most 38 people alive in the crowd;
 *   - the way on, every hotspot, every moment and every tour stand can be walked to from the spawn;
 *   - nobody stands inside a blocker or on a road, no hotspot is used from inside one, and no
 *     parked vehicle is on a road;
 *   - the map sheet covers every one of those spots and has words for where it is.
 * Once per place: every sign's text can be drawn (no missing glyph, Arabic joined up). Where
 * the browser has no Arabic font that part is skipped, and says so.
 *
 * Once per place, on a production build made in memory (tools/place-chunks.mjs): every chunk
 * of the place's own code within 250 kB gzip, and no Harbor builder module in it (--no-build
 * leaves this out).
 *
 * Not checked here: memory (tools/memory-check.mjs). Exits 1 on any failure. Needs the dev server.
 */
import { writeFileSync } from 'node:fs';
import { open } from './browser.mjs';
import { CHUNK_LIMIT_KB, placeChunks } from './place-chunks.mjs';
import { JOURNEYS } from '../src/play/beats.ts';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const journey = args.find((a) => !a.startsWith('--') && JOURNEYS[a]);
if (!journey) { console.log(`usage: node tools/place-check.mjs <${Object.keys(JOURNEYS).join('|')}>`); process.exit(2); }
const only = flag('only')?.split(',');
const FRAMES = Number(flag('frames', 40));
const OUT = flag('out', null);
const LIMIT = { frameMs: 12.0, calls: 900, triangles: 2_500_000, load: 8, alive: 38 };

const failures = [];
const notices = [];
const rows = [];
const check = (where, what, ok, detail = '') => {
  rows.push({ where, what, ok, detail });
  if (!ok) failures.push(`${where}: ${what}${detail ? ` (${detail})` : ''}`);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${where.padEnd(16)} ${what}${detail ? `  ${detail}` : ''}`);
};

const beats = JOURNEYS[journey].beats.filter((b) => !only || only.includes(b.id));
const { browser, page, errors } = await open(`/?beat=${beats[0].id}&review=0`, { width: 1920, height: 1080 });
const report = { journey, limits: LIMIT, beats: {}, failures, notices };
try {
  await page.evaluate(() => {
    game.stage.setQuality('high');
    window.__time = async (n) => {
      const r = game.stage.renderer; const gl = r.getContext(); const one = new Uint8Array(4);
      r.info.autoReset = false;
      const ms = []; let calls = 0; let tris = 0;
      await stepGame(20, 1 / 60, true);
      for (let i = 0; i < n; i++) {
        r.info.reset();
        const a = performance.now();
        await stepGame(1, 1 / 60, true);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); // waits for the GPU
        ms.push(performance.now() - a);
        calls = Math.max(calls, r.info.render.calls); tris = Math.max(tris, r.info.render.triangles);
      }
      ms.sort((x, y) => x - y);
      return { median: +ms[n >> 1].toFixed(2), p90: +ms[Math.floor(n * 0.9)].toFixed(2), calls, tris };
    };
  });

  for (const beat of beats) {
    const index = JOURNEYS[journey].beats.findIndex((b) => b.id === beat.id);
    const mark = errors.length;
    const t0 = Date.now();
    await page.evaluate(([i, j]) => { void game.start(i, j); }, [index, journey]);
    await page.waitForFunction(([i, j]) => game.journey.id === j && game.index === i && (game.mode === 'opening' || game.mode === 'free'), [index, journey], { timeout: 60000 });
    const load = (Date.now() - t0) / 1000;
    await page.evaluate(async () => { game.skipOpening?.(); await stepGame(30, 1 / 60, true); });
    // The first stretch is opened by the page itself and counts the page's own start; later ones are a true Begin-to-shot time.
    check(beat.id, `loads within ${LIMIT.load} s`, load <= LIMIT.load, `${load.toFixed(1)} s`);
    const isOpen = await page.evaluate(() => !!game.place.open);
    check(beat.id, 'is an open place with a descriptor', isOpen);
    if (!isOpen) continue;

    // ---- The map's mistakes.
    const plan = await page.evaluate(async () => {
      const { findPath } = await import('/src/world/collision.ts');
      const { BODY_RADIUS } = await import('/src/play/walker.ts');
      const place = game.place; const o = place.open; const w = place.world; const s = place.spawn;
      const at = (v) => (typeof v === 'function' ? v() : v);
      const spots = [
        { id: 'the way on', ...place.exit.stand },
        ...place.hotspots.map((h) => ({ id: `hotspot ${h.id}`, ...h.stand })),
        ...o.tour.filter((t) => !t.at).map((t, i) => ({ id: `tour ${t.id ?? i + 1}`, x: t.x, z: t.z })),
      ];
      const moments = (place.moments ?? []).filter((m) => m.beats.includes(game.beat.id)).map((m) => ({ id: `moment ${m.id}`, x: at(m.at).x, z: at(m.at).z, r: Number.isFinite(m.radius) ? m.radius : 0 }));
      const unreachable = [];
      for (const t of spots) {
        const path = findPath(w, s, t, BODY_RADIUS);
        const end = path[path.length - 1];
        if (!end || Math.hypot(end.x - t.x, end.z - t.z) > 1) unreachable.push(`${t.id} at ${t.x.toFixed(1)},${t.z.toFixed(1)}`);
      }
      // A moment is met by coming within its radius, not by standing on its middle.
      for (const m of moments) {
        if (!m.r) continue;
        const path = findPath(w, s, m, BODY_RADIUS);
        const end = path[path.length - 1];
        if (!end || Math.hypot(end.x - m.x, end.z - m.z) > Math.max(1, m.r)) unreachable.push(`${m.id} at ${m.x.toFixed(1)},${m.z.toFixed(1)}`);
      }
      const people = [...place.actors, ...game.director.actors].filter((a) => a.person.object.visible && a.person.object.parent).map((a) => ({ id: a.name, x: a.person.position.x, z: a.person.position.z, seated: !!a.person.seat }));
      const inside = [
        ...spots.filter((t) => !w.isFree(t.x, t.z, BODY_RADIUS * 0.9)).map((t) => t.id),
        ...people.filter((p) => !p.seated && !w.isFree(p.x, p.z, 0.12)).map((p) => `${p.id} at ${p.x.toFixed(1)},${p.z.toFixed(1)}`),
      ];
      const onRoad = [
        ...people.filter((p) => o.onRoad(p.x, p.z)).map((p) => `${p.id} at ${p.x.toFixed(1)},${p.z.toFixed(1)}`),
        ...spots.filter((t) => t.id !== 'the way on' && o.onRoad(t.x, t.z)).map((t) => t.id),
        ...o.parked.filter((c) => o.onRoad(c.x, c.z)).map((c) => `parked ${c.id}`),
      ];
      const a = o.map.area;
      const offMap = [...spots, ...moments, { id: 'spawn', x: s.x, z: s.z }].filter((t) => t.x < a.x0 || t.x > a.x1 || t.z < a.z0 || t.z > a.z1 || !o.map.whereIs(t.x, t.z)).map((t) => t.id);
      const crowd = o.crowd?.census().length ?? 0;
      return { spots: spots.length, moments: moments.length, unreachable, inside, onRoad, offMap, crowd, people: people.length, sheet: o.map.name, tour: o.tour.map((t, i) => ({ id: t.id ?? `view${i + 1}`, x: t.x, z: t.z, yaw: t.yaw, at: !!t.at })) };
    });
    const list = (a) => (a.length > 5 ? `${a.slice(0, 5).join('; ')}; ... ${a.length} in all` : a.join('; '));
    check(beat.id, `everything can be walked to from the spawn (${plan.spots} spots, ${plan.moments} moments)`, plan.unreachable.length === 0, list(plan.unreachable));
    check(beat.id, 'nobody and no spot is inside a blocker', plan.inside.length === 0, list(plan.inside));
    check(beat.id, 'nobody, no spot and no parked vehicle is on a road', plan.onRoad.length === 0, list(plan.onRoad));
    check(beat.id, `"${plan.sheet}" covers every spot and has words for it`, plan.offMap.length === 0, list(plan.offMap));
    check(beat.id, `at most ${LIMIT.alive} people alive`, plan.crowd <= LIMIT.alive, `${plan.crowd} in the crowd, ${plan.people} of the place and its stories`);

    // ---- The budgets, at the spawn and at every view.
    const views = [{ id: 'spawn', spawn: true }, ...plan.tour];
    const times = {};
    for (const v of views) {
      const t = await page.evaluate(async ([view, n]) => {
        const p = game.player.person;
        if (!view.spawn) {
          // A view that names what to look at is seen from six metres back, as tools/bot-tour does.
          const d = view.at ? 6 : 0;
          p.place(view.x - Math.sin(view.yaw) * d, view.z - Math.cos(view.yaw) * d, view.yaw);
          game.rig.snap(p.position, view.yaw, 0.12);
        }
        return window.__time(n);
      }, [v, FRAMES]);
      times[v.id] = t;
      const over = [t.median > LIMIT.frameMs ? `frame ${t.median} ms` : '', t.calls > LIMIT.calls ? `${t.calls} draw calls` : '', t.tris > LIMIT.triangles ? `${(t.tris / 1e6).toFixed(2)} M triangles` : ''].filter(Boolean);
      check(beat.id, `view ${v.id} within the frame budget`, over.length === 0, over.length ? over.join(', ') : `${t.median} ms, ${t.calls} calls, ${(t.tris / 1e6).toFixed(2)} M triangles`);
    }
    const mine = errors.slice(mark).filter((e) => !/outside nominal range|AudioContext/.test(e));
    check(beat.id, 'no console errors or warnings', mine.length === 0, mine.slice(0, 2).join(' | ').slice(0, 300));
    report.beats[beat.id] = { load, ...plan, views: times };
  }

  // ---- Signs, once for the place.
  const signs = await page.evaluate(async (place) => {
    const { SIGNS, ARABIC_FONTS, signAtlas } = await import('/src/open/signs.ts');
    const { Owned } = await import('/src/open/dispose.ts');
    if (!SIGNS[place]) return { none: true };
    const arabic = SIGNS[place].some((s) => s.lines.some((l) => /[\u0600-\u06ff]/.test(l.text)));
    // A browser with no Arabic font draws boxes, each as wide alone as in a word; a real font joins the letters and the word comes out narrower.
    const c = document.createElement('canvas').getContext('2d');
    c.font = `40px ${ARABIC_FONTS}`;
    const word = '\u0633\u0644\u0627\u0645';
    const drawn = Math.abs(c.measureText(word).width - [...word].reduce((sum, ch) => sum + c.measureText(ch).width, 0)) > 0.5;
    if (arabic && !drawn) return { skipped: true };
    const own = new Owned();
    const missing = signAtlas(place, own).missingGlyphs();
    own.dispose();
    return { missing, count: SIGNS[place].length };
  }, JOURNEYS[journey].beats[0].place);
  if (signs.none) check('signs', 'the place has signs to check', true, 'none listed for this place');
  else if (signs.skipped) { notices.push('SKIPPED the sign check: this browser has no Arabic font'); console.log(notices.at(-1)); }
  else check('signs', `every sign can be drawn (${signs.count} boards)`, signs.missing.length === 0, signs.missing.slice(0, 6).join(' '));
  // ---- The place's code, once, on a production build.
  if (!args.includes('--no-build')) {
    const place = JOURNEYS[journey].beats[0].place;
    if (place === 'town') check('code', 'Harbor is not a lazily fetched open place', true, 'no chunk budget');
    else {
      const { rows: chunks } = await placeChunks([place]);
      const r = chunks[place];
      check('code', 'the place is fetched as chunks of its own', r.heads > 0, `${r.heads} fetched by the game`);
      const over = r.chunks.filter((c) => c.kb > CHUNK_LIMIT_KB);
      check('code', `every chunk of its own within ${CHUNK_LIMIT_KB} kB gzip`, over.length === 0, over.length ? over.map((c) => `${c.file} ${c.kb} kB`).join(', ') : `largest ${r.largest} kB, ${r.total} kB in ${r.chunks.length}`);
      check('code', 'no Harbor builder module in its chunks', r.harbor.length === 0, r.harbor.slice(0, 6).join(', '));
      report.code = r;
    }
  }
} catch (e) {
  check('place-check', 'ran to the end', false, String(e?.message ?? e).split('\n')[0]);
  if (errors.length) console.log(errors.slice(0, 6).join('\n'));
} finally {
  await browser.close();
}
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 1));
console.log(failures.length ? `\nplace-check ${journey}: ${failures.length} FAILED of ${rows.length}` : `\nplace-check ${journey}: ${rows.length} checks passed`);
process.exit(failures.length ? 1 : 0);
