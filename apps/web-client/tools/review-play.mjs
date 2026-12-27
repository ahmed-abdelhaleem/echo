/**
 * Turn a recorded play into something a person or an AI model can read in one go.
 *
 *   node tools/review-play.mjs [session|latest]       playlogs/<session>/report.md, map.jpg, sheet-N.jpg
 *   node tools/review-play.mjs path/to/echo-playlog-*.json   unpack a play downloaded with F9, then review it
 *   node tools/review-play.mjs --compare A B           the same numbers side by side (A, B: sessions or "latest")
 *
 * Sessions are written by src/review/recorder.ts through tools/play-log-plugin.ts.
 * Everything stays on this machine; the browser used for pictures loads only local files.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyse, LIMIT, NEUTRAL, parseLines } from '../src/review/analyse.ts';
import * as plan from '../src/places/town-plan.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOGS = join(HERE, '..', 'playlogs');
const SESSION = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(?:-\d{1,2})?$/;
const SEVERITY = ['PLAYER', 'HIGH', 'MEDIUM', 'LOW'];
const PER_SHEET = 12;

const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function sessions() { return existsSync(LOGS) ? readdirSync(LOGS).filter((n) => SESSION.test(n) && existsSync(join(LOGS, n, 'session.json'))).sort() : []; }
function resolve(name) {
  if (!name || name === 'latest') { const all = sessions(); if (!all.length) throw new Error(`no sessions in ${LOGS}`); return all[all.length - 1]; }
  const n = basename(name.replace(/\/+$/, ''));
  if (!SESSION.test(n) || !existsSync(join(LOGS, n, 'session.json'))) throw new Error(`no session ${n} in ${LOGS}`);
  return n;
}

/** A play downloaded from a production build with F9: one JSON file, unpacked like a dev session. */
function unpack(file) {
  const d = JSON.parse(readFileSync(file, 'utf8'));
  if (!d.echoPlaylog || !SESSION.test(String(d.id))) throw new Error('not an Echo playlog file');
  const dir = join(LOGS, d.id);
  mkdirSync(join(dir, 'shots'), { recursive: true });
  writeFileSync(join(dir, 'session.json'), JSON.stringify(d.session ?? {}));
  writeFileSync(join(dir, 'events.jsonl'), String(d.events ?? ''));
  writeFileSync(join(dir, 'track.jsonl'), String(d.track ?? ''));
  for (const [name, url] of Object.entries(d.shots ?? {})) {
    if (!/^\d{4}-[a-z0-9-]{1,24}\.jpg$/.test(name) || !String(url).startsWith('data:image/jpeg;base64,')) continue;
    writeFileSync(join(dir, 'shots', name), Buffer.from(String(url).split(',')[1], 'base64'));
  }
  return d.id;
}

// ------------------------------------------------------------------ town names
const town = { blocks: Object.entries(plan.BLOCKS), spots: Object.entries(plan.SPOTS).map(([id, s]) => ({ id, x: s.x, z: s.z })) };
function townName(x, z) {
  const parts = [];
  const block = town.blocks.find(([, r]) => x >= r.x0 - 0.5 && x <= r.x1 + 0.5 && z >= r.z0 - 0.5 && z <= r.z1 + 0.5);
  if (block) parts.push(block[0]);
  else {
    let best = null;
    for (const r of plan.ROADS) { const n = plan.nearestOnRoad(r, x, z); if (n.d < r.width / 2 + r.pavement + 1.5 && (!best || n.d < best.d)) best = { name: r.name, d: n.d }; }
    if (best) parts.push(best.name);
  }
  let near = null;
  for (const s of town.spots) { const d = Math.hypot(s.x - x, s.z - z); if (d < 14 && (!near || d < near.d)) near = { id: s.id, d }; }
  if (near) parts.push(`near ${near.id}`);
  return `town: ${parts.join(', ') || 'open land'} (${Math.round(x)}, ${Math.round(z)})`;
}

// The views of each open place's tour are its landmarks: a play that never went near one missed it.
// The plans import as the game does (no file endings), so they are loaded through Vite.
const plain = async (file) => (await (await import('vite')).runnerImport(fileURLToPath(new URL(file, import.meta.url)), { root: join(HERE, '..'), logLevel: 'silent' })).module;
const OPEN_PLANS = {
  redsea: async () => (await plain('../src/places/redsea/plan.ts')).PLAN,
  siwa: async () => (await plain('../src/places/siwa/open-plan.ts')).SIWA_PLAN,
  stockholm: async () => (await plain('../src/places/stockholm/plan.ts')).stockholmPlan(),
};
const landmarks = { town: town.spots };
for (const [id, get] of Object.entries(OPEN_PLANS)) {
  try {
    const p = await get();
    landmarks[id] = p.tour.map((t, i) => ({ id: t.id ?? `view ${i + 1}`, x: t.x, z: t.z }));
  } catch (e) {
    // A place half way through being rebuilt still lets the rest be reviewed.
    console.warn(`no landmarks for ${id}: ${String(e?.message ?? e).split('\n')[0]}`);
  }
}

function load(id) {
  const dir = join(LOGS, id);
  const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
  const session = JSON.parse(read('session.json') || '{}');
  const events = parseLines(read('events.jsonl'));
  const track = parseLines(read('track.jsonl'));
  const review = analyse(events, track, { townName, landmarks });
  return { id, dir, session, events, track, review };
}

// ------------------------------------------------------------------ maps
const COLOURS = { free: '#1f9e6e', busy: '#c98a12', drive: '#2b63d1', opening: '#999', title: '#bbb' };
const SEV = ['#7a2fd0', '#d23b2f', '#e08a00', '#7f8a99'];
function svgMap(place, s, numbered, zoom = null) {
  const rows = s.track.filter((r) => r.place === place && r.x !== null);
  const spots = s.review.places.get(place) ?? [];
  const isTown = place === 'town';
  let box;
  if (zoom) box = zoom;
  else if (isTown) box = { x0: plan.TOWN.x0, x1: plan.TOWN.x1, z0: plan.TOWN.z0, z1: plan.TOWN.z1 };
  else {
    const xs = [...rows.map((r) => r.x), ...spots.map((h) => h.x)];
    const zs = [...rows.map((r) => r.z), ...spots.map((h) => h.z)];
    box = { x0: Math.min(...xs) - 1.5, x1: Math.max(...xs) + 1.5, z0: Math.min(...zs) - 1.5, z1: Math.max(...zs) + 1.5 };
  }
  const W = 900;
  const k = W / (box.x1 - box.x0);
  const H = Math.round((box.z1 - box.z0) * k);
  const X = (x) => ((x - box.x0) * k).toFixed(1);
  const Z = (z) => ((z - box.z0) * k).toFixed(1);
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H + 28}" viewBox="0 0 ${W} ${H + 28}" font-family="sans-serif">`, `<rect width="${W}" height="${H + 28}" fill="${isTown ? '#e8e4d8' : '#f3f1ec'}"/>`];
  if (isTown) {
    out.push(`<path d="M${plan.SHORE.map((p) => `${X(p.x)},${Z(p.z)}`).join(' L')} L${X(600)},${Z(-400)} L${X(600)},${Z(400)} L${X(-400)},${Z(400)} Z" fill="#a9c9dd"/>`);
    for (const [id, r] of town.blocks) out.push(`<rect x="${X(r.x0)}" y="${Z(r.z0)}" width="${(r.x1 - r.x0) * k}" height="${(r.z1 - r.z0) * k}" fill="#d6d0bf" stroke="#b9b09a"/><text x="${X(r.x0) * 1 + 3}" y="${Z(r.z0) * 1 + 11}" font-size="10" fill="#8a8170">${id}</text>`);
    for (const r of plan.ROADS) out.push(`<polyline points="${plan.centreLine(r).map((p) => `${X(p.x)},${Z(p.z)}`).join(' ')}" fill="none" stroke="#9a9a9a" stroke-width="${(r.width * k).toFixed(1)}" stroke-linejoin="round"/>`);
    for (const p of [plan.PIER, plan.PIER_HEAD]) out.push(`<rect x="${X(p.x0)}" y="${Z(p.z0)}" width="${(p.x1 - p.x0) * k}" height="${(p.z1 - p.z0) * k}" fill="#b08a5a"/>`);
    for (const sp of town.spots) out.push(`<circle cx="${X(sp.x)}" cy="${Z(sp.z)}" r="2" fill="#555"/><text x="${X(sp.x) * 1 + 3}" y="${Z(sp.z) * 1 - 2}" font-size="8" fill="#555">${sp.id}</text>`);
  } else {
    for (let x = Math.ceil(box.x0); x <= box.x1; x++) out.push(`<line x1="${X(x)}" y1="0" x2="${X(x)}" y2="${H}" stroke="#e2ded4"/>`);
    for (let z = Math.ceil(box.z0); z <= box.z1; z++) out.push(`<line x1="0" y1="${Z(z)}" x2="${W}" y2="${Z(z)}" stroke="#e2ded4"/>`);
  }
  for (const h of spots) out.push(`<rect x="${X(h.x) - 3}" y="${Z(h.z) - 3}" width="6" height="6" fill="#444"/><text x="${X(h.x) * 1 + 5}" y="${Z(h.z) * 1 + 3}" font-size="${isTown ? 9 : 11}" fill="#333">${esc(h.id)}</text>`);
  // The path, coloured by what the player was doing; a gap where they were moved.
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1]; const b = rows[i];
    if (Math.hypot(b.x - a.x, b.z - a.z) > (b.mode === 'drive' ? 12 : 3)) continue;
    out.push(`<line x1="${X(a.x)}" y1="${Z(a.z)}" x2="${X(b.x)}" y2="${Z(b.z)}" stroke="${COLOURS[b.mode] ?? '#666'}" stroke-width="${isTown ? 2.2 : 3}" stroke-linecap="round"/>`);
  }
  if (rows.length) out.push(`<circle cx="${X(rows[0].x)}" cy="${Z(rows[0].z)}" r="5" fill="none" stroke="#000" stroke-width="2"/>`);
  for (const [n, f] of numbered) if (f.place === place && f.x !== undefined) out.push(`<circle cx="${X(f.x)}" cy="${Z(f.z)}" r="8" fill="${SEV[f.severity]}" opacity=".9"/><text x="${X(f.x)}" y="${Z(f.z) * 1 + 3.5}" font-size="10" fill="#fff" text-anchor="middle">${n}</text>`);
  const legend = Object.entries(COLOURS).slice(0, 3).map(([m, c], i) => `<rect x="${10 + i * 90}" y="${H + 9}" width="14" height="10" fill="${c}"/><text x="${28 + i * 90}" y="${H + 18}" font-size="11">${m === 'free' ? 'walking' : m === 'busy' ? 'doing' : 'driving'}</text>`).join('');
  out.push(legend, `<text x="${W - 10}" y="${H + 18}" font-size="11" text-anchor="end">${esc(place)} · numbers are findings · ring is the start · ${zoom ? `close-up ${Math.round(box.x1 - box.x0)} m wide` : isTown ? 'whole town' : '1 m grid'}</text></svg>`);
  return out.join('\n');
}

async function pictures(s, numbered) {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const placesSeen = [...new Set(s.track.filter((r) => r.place && r.x !== null).map((r) => r.place))];
    if (placesSeen.length) {
      const svgs = [];
      for (const p of placesSeen) {
        svgs.push(svgMap(p, s, numbered));
        writeFileSync(join(s.dir, `map-${p}.svg`), svgs[svgs.length - 1]);
        // The town is big and a walk is small: add a close-up of where the player actually went.
        const rows = s.track.filter((r) => r.place === p && r.x !== null);
        if (p === 'town' && rows.length) {
          const xs = rows.map((r) => r.x); const zs = rows.map((r) => r.z);
          const cx = (Math.min(...xs) + Math.max(...xs)) / 2; const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
          const half = Math.max(25, (Math.max(...xs) - Math.min(...xs)) / 2 + 12, ((Math.max(...zs) - Math.min(...zs)) / 2 + 12) * 1.5);
          if (half < 160) svgs.push(svgMap(p, s, numbered, { x0: cx - half, x1: cx + half, z0: cz - half / 1.5, z1: cz + half / 1.5 }));
        }
      }
      await page.setViewportSize({ width: 1820, height: 600 });
      await page.setContent(`<style>body{margin:0;background:#fff}main{display:inline-flex;flex-wrap:wrap;gap:10px;max-width:1820px}</style><main>${svgs.join('')}</main>`);
      writeFileSync(join(s.dir, 'map.jpg'), await page.locator('main').screenshot({ type: 'jpeg', quality: 80 }));
    }
    const shots = s.events.filter((e) => e.type === 'shot' && existsSync(join(s.dir, 'shots', String(e.name))));
    const sheets = [];
    for (let i = 0; i < shots.length; i += PER_SHEET) {
      const part = shots.slice(i, i + PER_SHEET);
      const cells = part.map((e, j) => {
        const data = readFileSync(join(s.dir, 'shots', e.name)).toString('base64');
        const beat = s.review.segments.filter((g) => g.t0 <= e.t).pop()?.beat ?? '';
        return `<figure><img src="data:image/jpeg;base64,${data}"><figcaption>#${i + j + 1} ${esc(e.name)} · ${clock(e.at ?? e.t)} · ${esc(beat)}</figcaption></figure>`;
      }).join('');
      await page.setViewportSize({ width: 1920, height: 300 });
      await page.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(4,480px)}figure{margin:0;position:relative}img{width:480px;height:270px;object-fit:cover;display:block}figcaption{position:absolute;left:0;bottom:0;background:rgba(0,0,0,.7);color:#fff;font:13px sans-serif;padding:2px 6px}</style>${cells}`);
      const name = `sheet-${sheets.length + 1}.jpg`;
      writeFileSync(join(s.dir, name), await page.screenshot({ type: 'jpeg', quality: 78, fullPage: true }));
      sheets.push({ name, from: i + 1, to: i + part.length });
    }
    return { sheets, index: new Map(shots.map((e, i) => [e.name, i + 1])) };
  } finally { await browser.close(); }
}

/** One line per kind of trouble at one spot, with how often it happened. */
function collapse(findings) {
  const out = [];
  const seen = new Map();
  for (const f of findings) {
    const key = `${f.severity}|${f.kind}|${f.where}|${f.kind === 'mark' || f.kind === 'unvisited' ? f.t + f.text : ''}`;
    const had = seen.get(key);
    if (had) { had.count++; continue; }
    const g = { ...f, count: 1 };
    seen.set(key, g);
    out.push(g);
  }
  return out;
}

async function report(id) {
  const s = load(id);
  const { review, session } = s;
  const findings = collapse(review.findings);
  const numbered = findings.map((f, i) => [i + 1, f]);
  let pics = { sheets: [], index: new Map() };
  try { pics = await pictures(s, numbered); } catch (e) { console.warn('pictures skipped:', e.message.split('\n')[0]); }
  const shotRef = (name) => (name ? `shots/${name}${pics.index.has(name) ? ` (sheet-${Math.ceil(pics.index.get(name) / PER_SHEET)}.jpg #${pics.index.get(name)})` : ''}` : '');
  const m = review.metrics;
  const L = [];
  L.push(`# Play review ${id}`, '');
  L.push(`${session.started ?? ''} · ${clock(m.seconds)} played · build ${session.build ?? '?'} · quality ${session.quality ?? '?'} · canvas ${session.screen?.canvas?.join('x') ?? '?'} · GPU ${session.gpu ?? '?'}${session.film ? ' · film.webm recorded' : ''}`, '');
  L.push('How to use this: read FINDINGS top down; open the named picture (shots/ or the sheet) before changing code; "look" names where in src/ to start. The map (map.jpg) shows the path and numbered findings. Walking past things, silence and leaving are valid play, never bugs.', '');
  L.push(`## Findings (${findings.length})`, '');
  if (!findings.length) L.push('Nothing crossed a threshold.', '');
  for (const [n, f] of numbered) {
    L.push(`${n}. **[${SEVERITY[f.severity]}] ${f.kind}** ${clock(f.t)} · ${f.beat || '?'} · ${f.where}${f.count > 1 ? ` · ×${f.count}` : ''}`);
    L.push(`   ${f.text}`);
    if (f.shot) L.push(`   picture: ${shotRef(f.shot)}`);
    L.push(`   look: ${f.look}`);
  }
  L.push('', '## Timeline', '');
  for (const g of review.segments) {
    L.push(`### ${g.beat || '?'} (${g.place || '?'}) ${clock(g.t0)}–${clock(g.t1)}, ${((g.t1 - g.t0) / 60).toFixed(1)} min`);
    const list = (a) => (a.length ? a.join(', ') : '—');
    L.push(`- walked ${g.walked} m, driven ${g.driven} m; idle ${g.idle} s; max torso lean ${g.maxLean}°`);
    L.push(`- looked at: ${list(g.looked)}; used: ${list(g.used)}`);
    L.push(`- moments met: ${list(g.met)}; answered: ${list(g.answered)}; let pass in silence: ${list(g.ignored)}; walked away from: ${list(g.walkedAway)}`);
    if (g.endings.length) L.push(`- endings: ${g.endings.join('; ')}`);
    if (g.choice !== null) L.push(`- choice: ${JSON.stringify(g.choice)}`);
    if (g.frames) L.push(`- frames: avg ${g.frames.avg} ms, worst 5 s p95 ${g.frames.p95} ms, worst ${g.frames.worst} ms, up to ${g.frames.calls} draw calls, ${(g.frames.tris / 1e6).toFixed(2)} M triangles`);
    if (g.deadKeys || g.stuck) L.push(`- presses that did nothing: ${g.deadKeys}; stuck: ${g.stuck}`);
  }
  L.push('', '## Numbers', '', '| metric | value |', '|---|---|');
  for (const [k, v] of Object.entries(m)) L.push(`| ${k} | ${v} |`);
  L.push('', `Thresholds: lean ${LIMIT.lean}° (high ${LIMIT.leanHigh}°) for things above ${LIMIT.standingHeight} m; hand contact ${LIMIT.contactSoft * 100} cm (out of reach ${LIMIT.contact * 100} cm); release ${LIMIT.release * 100} cm; slow frame ${LIMIT.slowFrame} ms; p95 ${LIMIT.p95} ms; budget ${LIMIT.calls} calls, ${LIMIT.tris / 1e6} M triangles; flicker ${LIMIT.flicker} prompt changes in ${LIMIT.flickerSeconds} s.`);
  L.push('', '## Pictures', '');
  if (existsSync(join(s.dir, 'map.jpg'))) L.push('- map.jpg: path per place (green walking, orange doing, blue driving), numbered findings');
  for (const sh of pics.sheets) L.push(`- ${sh.name}: pictures #${sh.from}–#${sh.to}`);
  if (existsSync(join(s.dir, 'film.webm'))) L.push('- film.webm: low-bitrate video of the whole play');
  writeFileSync(join(s.dir, 'report.md'), L.join('\n') + '\n');
  console.log(join(s.dir, 'report.md'));
  console.log(`${findings.length} findings: ${[0, 1, 2, 3].map((k) => `${findings.filter((f) => f.severity === k).length} ${SEVERITY[k].toLowerCase()}`).join(', ')}`);
}

function compare(a, b) {
  const A = load(resolve(a));
  const B = load(resolve(b));
  const L = [`# ${A.id} → ${B.id}`, '', `| metric | ${A.id} | ${B.id} | change |`, '|---|---|---|---|'];
  for (const k of Object.keys(A.review.metrics)) {
    const x = A.review.metrics[k]; const y = B.review.metrics[k];
    const note = x === y ? '' : NEUTRAL.has(k) ? (y > x ? 'more' : 'less') : y < x ? 'better' : 'WORSE';
    L.push(`| ${k} | ${x} | ${y} | ${note} |`);
  }
  const out = join(LOGS, `compare-${A.id}-vs-${B.id}.md`);
  writeFileSync(out, L.join('\n') + '\n');
  console.log(L.join('\n'));
  console.log(out);
}

const args = process.argv.slice(2);
try {
  if (args[0] === '--compare') compare(args[1], args[2] ?? 'latest');
  else if (args[0]?.endsWith('.json')) await report(unpack(args[0]));
  else await report(resolve(args[0]));
} catch (e) { console.error(e.message); process.exit(1); }
