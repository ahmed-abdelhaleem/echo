/**
 * Proof that leaving an open place really frees it, and that coming back builds the same place.
 *
 *   node tools/memory-check.mjs [--trips=3] [--frames=600] [--settle=180] [--via=siwa] [--route=each|round] [--only=siwa,...] [--strict-harbor] [--out <file.json>]
 *
 * 1. Same place twice, exact. Opens Harbor's afternoon with a seeded Math.random, lets it run
 *    600 fixed frames with nobody at the controls (Echo.settle) and notes where the player,
 *    every townsperson, every car and every held seat is, to the millimetre. In the SAME page
 *    it goes to another journey (Harbor is freed), comes back (Harbor is built again), seeds
 *    again and takes the same note. Any difference fails.
 * 2. Nothing left behind. Three trips: with --route=each (the default) each one goes from
 *    Harbor to every other journey and back to Harbor in between (Harbor, Red Sea, Harbor,
 *    Siwa, Harbor, Stockholm, Harbor); --route=round goes through them all in one ring.
 *    --only names the journeys to visit. After each return to Harbor the renderer's geometry
 *    and texture counts must be within 2% of the first Harbor load; each other place, from
 *    its second trip on, within 2% of its own first visit (a place that grows each visit
 *    leaks too); the caches' shared materials must carry the same shader keys and hooks as before,
 *    none of the new places may hold more than 420 MB of textures (estimated from sizes;
 *    Harbor, which was above that before they existed, must only not grow), and the JS heap
 *    may not have grown by 15 MB over the three trips (Chromium only; skipped with a notice
 *    where the browser does not report it).
 *
 * Every count is taken after the same fixed settle: the opening skipped, then --settle frames
 * (180, three seconds) drawn with nobody at the controls. three counts a texture when it is
 * first drawn, and a place draws some only once its opening has gone, its crowd has walked into
 * view or a far level has swapped in; counted after 20 frames a first visit came out short of
 * the later ones, which find those pictures already in the caches (Stockholm: 336 against 347),
 * and that read as a leak. The count at 20 frames is printed beside it. A place must also hold
 * no more on a later visit than on the visit before it (within the 2%): growth from visit to
 * visit is what a leak looks like, whatever the first visit held.
 *
 * Exits 1 on any failure. Needs the dev server (ECHO_URL, default :5180).
 */
import { writeFileSync } from 'node:fs';
import { open } from './browser.mjs';

const flag = (name, fallback) => {
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const TRIPS = Number(flag('trips', 3));
const FRAMES = Number(flag('frames', 600));
const SETTLE = Number(flag('settle', 180));
const VIA = flag('via', 'siwa');
const OUT = flag('out', null);
const STRICT = process.argv.includes('--strict-harbor');
const ROUTE = flag('route', 'each');
const ONLY = flag('only', null)?.split(',');
const LIMITS = { counts: 0.02, textureBytes: 420 * 1024 * 1024, heap: 15 * 1024 * 1024 };
const SEED = 20261224;

/** Runs before the page's own scripts: the same random numbers every time, restartable. */
const seededRandom = `(() => {
  let s = 1;
  window.__seed = (n) => { s = n >>> 0; };
  Math.random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();`;

const failures = [];
const notices = [];
const fail = (what) => { failures.push(what); console.log('FAIL', what); };
const ok = (what) => console.log('ok  ', what);
const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;

const started = Date.now();
const { browser, page, errors } = await open('/?beat=afternoon&review=0', {
  width: 1280, height: 720, init: seededRandom, args: ['--enable-precise-memory-info', '--js-flags=--expose-gc'],
});
const report = { seed: SEED, frames: FRAMES, first: null, proof: null, trips: [], heap: null, failures, notices };

try {
  /** Start the first stretch of a journey and wait until it can be played. */
  const go = async (journey) => {
    const t0 = Date.now();
    await page.evaluate((j) => { window.__seed(1); void game.start(0, j); }, journey);
    await page.waitForFunction((j) => game.journey.id === j && game.place?.id === JOURNEYS[j].beats[0].place && (game.mode === 'opening' || game.mode === 'free'), journey, { timeout: 60000 });
    await page.evaluate(async () => { game.skipOpening?.(); await stepGame(20, 1 / 60, true); });
    const seconds = (Date.now() - t0) / 1000;
    // The fixed settle every count is taken after (see the head of this file).
    early = await page.evaluate(() => { const m = Echo.memory(); return { geometries: m.geometries, textures: m.textures }; });
    await page.evaluate((n) => stepGame(n, 1 / 60, true), Math.max(0, SETTLE - 20));
    return seconds;
  };
  /** The counts 20 frames into the last place gone to, before the settle: printed, never judged. */
  let early = { geometries: 0, textures: 0 };
  const memory = () => page.evaluate(() => Echo.memory());
  const settle = () => page.evaluate(([seed, frames]) => { window.__seed(seed); return Echo.settle(frames, 1 / 60); }, [SEED, FRAMES]);
  const prints = () => page.evaluate(() => Echo.fingerprint());
  const heap = () => page.evaluate(() => {
    if (typeof gc !== 'function' || !performance.memory) return null;
    gc(); gc();
    return performance.memory.usedJSHeapSize;
  });

  // ---- 1. The same town twice, in one page. The first load is settled exactly as every later one (`go`).
  await page.evaluate(async (n) => { game.skipOpening?.(); await stepGame(20, 1 / 60, true); await stepGame(n, 1 / 60, true); }, Math.max(0, SETTLE - 20));
  const s1 = await settle();
  await page.evaluate(() => stepGame(3, 1 / 60, true));
  const m1 = await memory();
  const f1 = await prints();
  report.first = m1;
  console.log(`Harbor, first load: ${m1.geometries} geometries, ${m1.textures} textures, ${m1.programs} programs, about ${mb(m1.textureBytes)} of textures; ${s1.census.length} people, ${s1.traffic.length} cars, ${s1.seats.length} seats held`);
  if (!s1.census.length || !s1.traffic.length) fail('the first note is empty: no people or no cars were found, so the comparison would prove nothing');

  await go(VIA);
  const away = await memory();
  if (away.loaded.includes('town')) fail(`Harbor is still loaded beside ${VIA}`);
  else ok(`Harbor freed for ${VIA}: ${away.geometries} geometries, ${away.textures} textures held`);
  await go('harbor');
  const s2 = await settle();
  await page.evaluate(() => stepGame(3, 1 / 60, true));
  const m2 = await memory();
  const f2 = await prints();

  const same = JSON.stringify(s1) === JSON.stringify(s2);
  const differences = [];
  if (!same) {
    for (const key of ['player', 'people', 'census', 'traffic', 'seats']) {
      const a = [s1[key]].flat(); const b = [s2[key]].flat();
      if (a.length !== b.length) differences.push(`${key}: ${a.length} before, ${b.length} after`);
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) { differences.push(`${key}[${i}]: ${JSON.stringify(a[i])} -> ${JSON.stringify(b[i])}`); if (differences.length > 12) break; }
      }
    }
    fail(`Harbor built again is not the same town after ${FRAMES} frames:\n      ${differences.slice(0, 12).join('\n      ')}`);
  } else ok(`Harbor built again is the same town to the millimetre after ${FRAMES} frames (${s1.census.length} people, ${s1.traffic.length} cars)`);
  report.proof = { same, differences, before: s1, after: s2 };

  const within = (label, now, first) => {
    const off = Math.abs(now - first) / first;
    if (off > LIMITS.counts) fail(`${label}: ${now} against ${first} on the first load (${(off * 100).toFixed(1)}%, limit 2%)`);
    else ok(`${label}: ${now} against ${first} (${(off * 100).toFixed(1)}%)`);
  };
  const samePrints = (label, a, b) => {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    // A hook's number only means "the same function as before" within one life of a cached
    // material; a material freed and loaded again has a new one. Its key and defines are compared.
    const strip = (v) => v?.replace(/#\d+#/, '#');
    const changed = [...keys].filter((k) => a[k] !== undefined && b[k] !== undefined && strip(a[k]) !== strip(b[k]));
    if (changed.length) fail(`${label}: shared materials changed: ${changed.slice(0, 5).map((k) => `${k}: ${a[k]} -> ${b[k]}`).join('; ')}`);
    else ok(`${label}: ${keys.size} shared materials carry the same shader keys`);
  };
  within('geometries after one round trip', m2.geometries, m1.geometries);
  within('textures after one round trip', m2.textures, m1.textures);
  samePrints('after one round trip', f1, f2);

  // ---- 2. Three round trips through every journey.
  const heap0 = await heap();
  const journeys = (await page.evaluate(() => Object.keys(JOURNEYS).filter((j) => j !== 'harbor'))).filter((j) => !ONLY || ONLY.includes(j));
  const route = ROUTE === 'round' ? [...journeys, 'harbor'] : journeys.flatMap((j) => [j, 'harbor']);
  /** Each other place as first seen, to hold its later visits to; and as last seen, to catch growth from visit to visit. */
  const firstSeen = {};
  const lastSeen = {};
  for (let trip = 1; trip <= TRIPS; trip++) {
    const row = { trip, places: {}, homes: [] };
    for (const [step, j] of route.entries()) {
      const seconds = await go(j);
      const m = await memory();
      row.places[j] = { seconds, ...m, cached: undefined };
      if (j === 'harbor') {
        row.homes.push(m);
        // Back in Harbor after each place: the place it came from must have left nothing.
        const from = route[step - 1];
        if (from && from !== 'harbor' && ROUTE !== 'round') {
          const off = (now, was) => Math.abs(now - was) / was;
          if (off(m.geometries, m1.geometries) > LIMITS.counts || off(m.textures, m1.textures) > LIMITS.counts) fail(`trip ${trip}: back in Harbor from ${from}: ${m.geometries} geometries, ${m.textures} textures against ${m1.geometries}, ${m1.textures} on the first load`);
        }
      } else if (!firstSeen[j]) firstSeen[j] = m;
      else {
        const was = firstSeen[j];
        for (const k of ['geometries', 'textures']) {
          const off = Math.abs(m[k] - was[k]) / was[k];
          if (off > LIMITS.counts) fail(`trip ${trip}, ${j}: ${m[k]} ${k} against ${was[k]} on its first visit (${(off * 100).toFixed(1)}%)`);
          // A leak grows every visit: more than on the visit before is one, whatever the first held.
          const before = lastSeen[j][k];
          if (m[k] > before * (1 + LIMITS.counts)) fail(`trip ${trip}, ${j}: ${m[k]} ${k} against ${before} on the visit before (it grows from visit to visit)`);
        }
      }
      if (j !== 'harbor') lastSeen[j] = m;
      const open = m.loaded.filter((p) => ['town', 'redsea', 'siwa', 'stockholm'].includes(p));
      if (open.length !== 1) fail(`trip ${trip}, ${j}: ${open.length} open places loaded (${open.join(', ')})`);
      if (j === 'harbor' && !STRICT) {
        // Harbor was over the figure before there were other places, and is not touched by this
        // check's limit: it must only not grow. Said out loud every run so it is not forgotten.
        if (m.textureBytes > m1.textureBytes * (1 + LIMITS.counts)) fail(`trip ${trip}, harbor: about ${mb(m.textureBytes)} of textures against ${mb(m1.textureBytes)} on the first load`);
        if (trip === 1 && m.textureBytes > LIMITS.textureBytes) { notices.push(`Harbor holds about ${mb(m.textureBytes)} of textures by this estimate, over the ${mb(LIMITS.textureBytes)} set for an open place (--strict-harbor makes this fail)`); console.log('NOTICE', notices.at(-1)); }
      } else if (m.textureBytes > LIMITS.textureBytes) fail(`trip ${trip}, ${j}: about ${mb(m.textureBytes)} of textures, limit ${mb(LIMITS.textureBytes)}`);
      row.places[j].early = early;
      console.log(`     trip ${trip} ${j.padEnd(9)} ${seconds.toFixed(1).padStart(5)} s  ${String(m.geometries).padStart(5)} geometries  ${String(m.textures).padStart(4)} textures  ${String(m.programs).padStart(3)} programs  about ${mb(m.textureBytes)}   (at 20 frames: ${early.geometries} / ${early.textures})`);
    }
    const home = row.places.harbor;
    within(`trip ${trip}: geometries back in Harbor`, home.geometries, m1.geometries);
    within(`trip ${trip}: textures back in Harbor`, home.textures, m1.textures);
    samePrints(`trip ${trip}`, f1, await prints());
    report.trips.push(row);
  }
  const heap1 = await heap();
  if (heap0 === null || heap1 === null) {
    notices.push('JS heap not checked: this browser does not report it (needs Chromium with --enable-precise-memory-info and --js-flags=--expose-gc)');
    console.log('SKIPPED heap growth:', notices.at(-1));
  } else {
    report.heap = { before: heap0, after: heap1, grown: heap1 - heap0 };
    if (heap1 - heap0 > LIMITS.heap) fail(`JS heap grew ${mb(heap1 - heap0)} over ${TRIPS} round trips (limit ${mb(LIMITS.heap)}): ${mb(heap0)} -> ${mb(heap1)}`);
    else ok(`JS heap ${mb(heap0)} -> ${mb(heap1)} over ${TRIPS} round trips (${mb(heap1 - heap0)}, limit ${mb(LIMITS.heap)})`);
  }

  // The frozen sound graph of a headless page warns about values it cannot reach; nothing to do with memory.
  const real = errors.filter((e) => !/outside nominal range|AudioContext/.test(e));
  if (real.length) fail(`console: ${real.length} errors or warnings, first: ${real[0]}`);
} catch (e) {
  fail(`stopped: ${String(e?.message ?? e).split('\n')[0]}`);
  if (errors.length) console.log(errors.slice(0, 8).join('\n'));
} finally {
  await browser.close();
}

report.seconds = (Date.now() - started) / 1000;
if (OUT) writeFileSync(OUT, JSON.stringify(report, null, 1));
console.log(failures.length ? `\nmemory-check: ${failures.length} FAILED in ${report.seconds.toFixed(0)} s` : `\nmemory-check: all good in ${report.seconds.toFixed(0)} s`);
process.exit(failures.length ? 1 : 0);
