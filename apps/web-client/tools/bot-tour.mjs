/**
 * The same yardstick for every build: a fixed tour of the evening, played headless.
 *
 *   node tools/bot-tour.mjs [--out <dir>] [--against <earlier dir>] [--only beat,beat] [--journey <id>]
 *
 * Every beat of the journey once (Harbor's unless --journey names another); in an open place the views its
 * descriptor lists (`place.open.tour`): at each hour of the town the same 16 views, each from free ground off the road
 * and clear of parked cars (fountain, stalls, zebra crossing, fuel kiosk, orchard, West Street...);
 * in the afternoon a look inside the bookshop and the launderette; one pick-up in each place;
 * a short drive when there is a car. Pictures get fixed names (town-golden-fountain.jpg,
 * pickup-bedroom.jpg, ...) so two runs line up. metrics.json holds frame time at 1280x720
 * with the GPU finished, draw calls, triangles, the most torso lean during each pick-up,
 * hand contact errors, and brightness, contrast, nearly black and blown-out pixels per picture.
 * --against writes against.md and against-N.jpg (before | after) and lists what got worse.
 * Parts that fail (a place still being built) are written down and the tour goes on.
 * Default output: playlogs/bot/<date-time>/. Needs the dev server (ECHO_URL, default :5180).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { open } from './browser.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const pad = (n) => String(n).padStart(2, '0');
const d = new Date();
const out = resolve(arg('--out') ?? join(HERE, '..', 'playlogs', 'bot', `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`));
const against = arg('--against');
const only = arg('--only')?.split(',');
/** Side places looked into once, in the afternoon, through their own doors. */
const INSIDE = ['bookshop', 'launderette'];
const JOURNEY = arg('--journey') ?? 'harbor';
/** Beyond these, a change counts as worse. */
const WORSE = { frameMs: 0.15, frameMsAbs: 1, calls: 0.1, tris: 0.15, lean: 5, black: 0.05, blown: 0.03, contrast: 0.15 };

const started = Date.now();
const metrics = { started: d.toISOString(), viewport: [1280, 720], beats: {}, pictures: {}, pickups: {}, drive: null, failures: [], seconds: 0 };
const fail = (where, e) => { const m = String(e?.message ?? e).split('\n')[0].slice(0, 200); metrics.failures.push({ where, error: m }); console.log('FAILED', where, m); };

async function tour() {
  if (against && !existsSync(join(against, 'metrics.json'))) throw new Error(`no metrics.json in ${against}`);
  mkdirSync(out, { recursive: true });
  const { browser, page, errors } = await open('/?beat=afternoon&review=0', { width: 1280, height: 720 });
  try {
    await page.evaluate(() => {
      // Probe: the most torso lean (pelvis-neck from vertical) since it was last read.
      const P = (window.__probe = { lean: 0 });
      const frame = game.frame.bind(game);
      game.frame = (dt) => {
        frame(dt);
        const p = game.player?.person;
        if (!p || !game.playable) return;
        try {
          p.object.updateMatrixWorld(true);
          const a = p.bone('Bip01_Pelvis').matrixWorld.elements; const b = p.bone('Bip01_Neck').matrixWorld.elements;
          const dx = b[12] - a[12]; const dy = b[13] - a[13]; const dz = b[14] - a[14];
          const lean = (Math.acos(Math.min(1, dy / Math.hypot(dx, dy, dz))) * 180) / Math.PI;
          if (lean > P.lean) P.lean = lean;
        } catch { /* a body without these bones */ }
      };
      // Pictures come from the canvas right after drawing, without the HUD; stats from a small copy.
      const small = document.createElement('canvas'); small.width = 320; small.height = 180;
      const sctx = small.getContext('2d', { willReadFrequently: true });
      const mid = document.createElement('canvas'); mid.width = 960; mid.height = 540;
      const mctx = mid.getContext('2d');
      window.__picture = () => {
        game.stage.render(1 / 60);
        const c = game.stage.renderer.domElement;
        sctx.drawImage(c, 0, 0, 320, 180);
        mctx.drawImage(c, 0, 0, 960, 540);
        const px = sctx.getImageData(0, 0, 320, 180).data;
        let sum = 0; let sq = 0; let black = 0; let blown = 0; const n = px.length / 4;
        for (let i = 0; i < px.length; i += 4) {
          const y = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
          sum += y; sq += y * y;
          if (y < 8) black++;
          if (px[i] > 250 && px[i + 1] > 250 && px[i + 2] > 250) blown++;
        }
        const mean = sum / n;
        return { jpeg: mid.toDataURL('image/jpeg', 0.8), stats: { brightness: +(mean / 255).toFixed(3), contrast: +(Math.sqrt(Math.max(0, sq / n - mean * mean)) / 255).toFixed(3), black: +(black / n).toFixed(4), blown: +(blown / n).toFixed(4) } };
      };
      window.__time = async (n) => {
        const r = game.stage.renderer; const gl = r.getContext(); const one = new Uint8Array(4);
        r.info.autoReset = false;
        const ms = []; let calls = 0; let tris = 0;
        for (let i = 0; i < n; i++) {
          r.info.reset();
          const a = performance.now();
          game.frame(1 / 60);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); // waits for the GPU
          ms.push(performance.now() - a);
          calls = Math.max(calls, r.info.render.calls); tris = Math.max(tris, r.info.render.triangles);
          await new Promise((ok) => setTimeout(ok, 0));
        }
        ms.sort((x, y) => x - y);
        return { median: +ms[Math.floor(n / 2)].toFixed(2), p90: +ms[Math.floor(n * 0.9)].toFixed(2), max: +ms[n - 1].toFixed(2), calls, tris };
      };
      document.head.insertAdjacentHTML('beforeend', '<style>body > :not(#game){visibility:hidden!important}</style>');
    });
    const step = (n) => page.evaluate((k) => window.stepGame(k), n);
    // From here on only the tour moves time, so every run sees the same frames.
    await step(1);
    // Asked only now: until that first step the page runs on its own clock, and every extra
    // question before it lets another of its frames through, which moves the town's people.
    const BEATS = await page.evaluate((j) => window.JOURNEYS[j]?.beats.map((b) => b.id) ?? null, JOURNEY);
    if (!BEATS) throw new Error(`no journey "${JOURNEY}"`);
    const picture = async (name) => {
      const r = await page.evaluate(() => window.__picture());
      writeFileSync(join(out, `${name}.jpg`), Buffer.from(r.jpeg.split(',')[1], 'base64'));
      metrics.pictures[name] = r.stats;
    };
    const until = async (test, frames, arg) => {
      for (let i = 0; i < frames; i += 10) {
        if (await page.evaluate(test, arg)) return true;
        // A place being built needs real time, not frames.
        if (await page.evaluate(() => game.mode === 'loading')) { await page.waitForTimeout(100); i -= 10; continue; }
        await step(10);
      }
      return false;
    };

    for (const [index, beat] of BEATS.entries()) {
      if (only && !only.includes(beat)) continue;
      const t0 = Date.now();
      try {
        await page.evaluate(([i, j]) => { void game.start(i, j); }, [index, JOURNEY]);
        await page.waitForFunction(([i, j]) => game.journey.id === j && game.index === i && (game.mode === 'opening' || game.mode === 'free'), [index, JOURNEY], { timeout: 45000 });
        await page.evaluate(() => game.skipOpening?.());
        if (!(await until(() => game.mode === 'free', 600))) throw new Error(`never free (mode ${await page.evaluate(() => game.mode)})`);
        await step(30);
        const timing = await page.evaluate(() => window.__time(40));
        await picture(`beat-${beat}`);
        const place = await page.evaluate(() => game.place.id);
        metrics.beats[beat] = { place, load: (Date.now() - t0) / 1000, ...timing, views: {} };
        console.log(beat, place, JSON.stringify(timing));

        // The views the place itself lists. Harbor's pictures keep the names they always had.
        const views = await page.evaluate(() => (game.place.open?.tour ?? []).map((s, i) => ({ id: s.id ?? `view${i + 1}`, x: s.x, z: s.z, yaw: s.yaw, at: !!s.at })));
        if (views.length) {
          const hour = beat === 'afternoon' ? 'golden' : beat === 'evening' ? 'night' : 'late';
          const prefix = place === 'town' ? `town-${hour}` : beat;
          for (const s of views) {
            const id = s.id;
            try {
              const where = await page.evaluate(({ x, z, yaw, at }) => {
                const p = game.player.person;
                // A view that is a place to stand is used as it is.
                if (!at) { p.place(x, z, yaw); game.rig.snap(p.position, yaw, 0.12); return { x, z, yaw }; }
                const { onRoad, parked } = game.place.open;
                const w = game.place.world;
                const cars = [...parked, ...(game.place.vehicles ?? []).map((v) => v.position)];
                const clear = (px, pz, r) => w.isFree(px, pz, r) && cars.every((c) => Math.hypot(c.x - px, c.z - pz) > 3);
                // About six metres back, turned a little or nearer when that ground is taken; the camera behind must be clear too.
                let best = null;
                // Off the road if at all possible; a door across the street may need the road.
                for (const road of [false, true]) for (const d of [6, 5, 7, 4, 8, 3]) for (const a of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4]) {
                  if (best) break;
                  const f = yaw + a;
                  const px = x - Math.sin(f) * d;
                  const pz = z - Math.cos(f) * d;
                  if (clear(px, pz, 0.35) && (road || !onRoad(px, pz)) && clear(px - Math.sin(f) * 3.4, pz - Math.cos(f) * 3.4, 0.3)) best = { x: px, z: pz, yaw: f };
                }
                best ??= { x: x - Math.sin(yaw) * 6, z: z - Math.cos(yaw) * 6, yaw, odd: true };
                p.place(best.x, best.z, best.yaw);
                game.rig.snap(p.position, best.yaw, 0.12);
                return best;
              }, s);
              if (where.odd) fail(`${beat}/${id}`, 'no free ground found for this view');
              await step(20);
              const t = await page.evaluate(() => window.__time(12));
              metrics.beats[beat].views[id] = t;
              await picture(`${prefix}-${id}`);
            } catch (e) { fail(`${beat}/${id}`, e); }
          }
        }

        // Inside the side places once, in through the door and out again.
        if (place === 'town' && beat === 'afternoon') for (const id of INSIDE) {
          try {
            const door = await page.evaluate((id) => {
              const h = game.place.hotspots.find((x) => x.id === id);
              if (!h) return false;
              const p = game.player.person;
              p.place(h.stand.x, h.stand.z, h.stand.yaw);
              game.rig.snap(p.position, h.stand.yaw);
              return true;
            }, id);
            if (!door) throw new Error(`no ${id} door`);
            await step(10);
            await page.evaluate(() => game.hud.run('E'));
            if (!(await until((id) => game.place.id === id && game.mode === 'free', 900, id))) throw new Error(`never inside ${id} (mode ${await page.evaluate(() => game.mode)})`);
            await step(30);
            metrics.beats[beat].views[`inside-${id}`] = await page.evaluate(() => window.__time(12));
            await picture(`inside-${id}`);
            await pickup(id);
            await page.evaluate(() => { const h = game.place.exit; const p = game.player.person; p.place(h.stand.x, h.stand.z, h.stand.yaw); game.rig.snap(p.position, h.stand.yaw); });
            await step(10);
            const offer = await page.evaluate(() => { const o = game.offer; if (o) o.run(); return o?.id ?? 'nothing'; });
            if (!(await until(() => game.place.id === 'town' && game.mode === 'free', 900))) throw new Error(`never back out of ${id} (E offered ${offer}; mode ${await page.evaluate(() => game.mode)})`);
          } catch (e) { fail(`${beat}/inside-${id}`, e); }
        }

        // One pick-up per place, if the place has anything to pick up.
        await pickup(place);

        // A short drive, once, if there is a car.
        if (place === 'town' && !metrics.drive) {
          try {
            const car = await page.evaluate(() => {
              const c = game.place.vehicles?.[0]; if (!c) return null;
              const s = c.door('driver'); const p = game.player.person; p.place(s.x, s.z, s.yaw); game.rig.snap(p.position, s.yaw);
              return c.id;
            });
            if (car) {
              await step(10);
              await page.evaluate(() => { window.__probe.lean = 0; game.hud.run('E'); });
              if (!(await until(() => game.mode === 'drive', 600))) throw new Error('could not get in');
              const from = await page.evaluate(() => ({ x: game.car.position.x, z: game.car.position.z }));
              await page.keyboard.down('KeyW');
              await step(150);
              await page.keyboard.up('KeyW');
              const t = await page.evaluate(() => window.__time(12));
              await picture('drive');
              await page.keyboard.down('KeyS'); await step(120); await page.keyboard.up('KeyS');
              await until(() => Math.abs(game.car.speed) < 0.5, 300);
              await step(10);
              const moved = await page.evaluate((f) => Math.hypot(game.car.position.x - f.x, game.car.position.z - f.z), from);
              await page.evaluate(() => game.hud.run('E'));
              const out = await until(() => game.mode === 'free', 600);
              metrics.drive = { car, metres: +moved.toFixed(1), gotOut: out, lean: +(await page.evaluate(() => window.__probe.lean)).toFixed(1), ...t };
              console.log('drive', JSON.stringify(metrics.drive));
            }
          } catch (e) { fail(`${beat}/drive`, e); }
        }
      } catch (e) { fail(beat, e); }
    }
    metrics.errors = errors.slice(0, 20);

    /** Pick up the first thing that can be picked up here, and put it back. */
    async function pickup(place) {
      try {
        const item = await page.evaluate(() => {
          const h = game.place.hotspots.find((x) => x.item && x.enabled !== false);
          if (!h) return null;
          const p = game.player.person;
          p.place(h.stand.x - Math.sin(h.stand.yaw) * 0.25, h.stand.z - Math.cos(h.stand.yaw) * 0.25, h.stand.yaw);
          game.rig.snap(p.position, h.stand.yaw);
          return { id: h.id, height: +(h.at.y - p.position.y).toFixed(2), history: game.player.hands.history.length };
        });
        if (item && !metrics.pickups[place]) {
          await step(10);
          await page.evaluate(() => { window.__probe.lean = 0; game.hud.run('E'); });
          const held = await until(() => game.player.hands.holding, 400);
          await step(40);
          await picture(`pickup-${place}`);
          // Put it back, and press on through anything else asked of the hands.
          for (let k = 0; k < 6 && (await page.evaluate(() => game.mode !== 'free')); k++) {
            await page.evaluate(() => game.hud.run('E'));
            await until(() => game.mode === 'free', 150);
          }
          const r = await page.evaluate((k) => ({ lean: +window.__probe.lean.toFixed(1), reports: game.player.hands.history.slice(k) }), item.history);
          metrics.pickups[place] = { item: item.id, height: item.height, held, lean: r.lean, contactError: Math.max(0, ...r.reports.map((x) => x.contactError)), releaseError: Math.max(0, ...r.reports.map((x) => x.releaseError)) };
          console.log('pickup', place, JSON.stringify(metrics.pickups[place]));
        }
      } catch (e) { fail(`${place}/pickup`, e); }
    }
  } finally { await browser.close(); }
  metrics.seconds = Math.round((Date.now() - started) / 1000);
  writeFileSync(join(out, 'metrics.json'), JSON.stringify(metrics, null, 1));
  console.log(`${out} in ${metrics.seconds} s, ${Object.keys(metrics.pictures).length} pictures, ${metrics.failures.length} failures`);
  if (against) await compare(against);
}

/** What got worse since an earlier run, and pictures side by side where they changed most. */
async function compare(dir) {
  const before = JSON.parse(readFileSync(join(dir, 'metrics.json'), 'utf8'));
  const now = metrics;
  const worse = [];
  const better = [];
  const rel = (a, b) => (a ? (b - a) / a : 0);
  for (const [beat, b] of Object.entries(before.beats)) {
    const a = now.beats[beat];
    if (!a) { worse.push(`${beat}: did not run this time`); continue; }
    if (rel(b.median, a.median) > WORSE.frameMs && a.median - b.median > WORSE.frameMsAbs) worse.push(`${beat}: frame ${b.median} → ${a.median} ms`);
    else if (b.median - a.median > WORSE.frameMsAbs) better.push(`${beat}: frame ${b.median} → ${a.median} ms`);
    if (rel(b.calls, a.calls) > WORSE.calls) worse.push(`${beat}: draw calls ${b.calls} → ${a.calls}`);
    if (rel(b.tris, a.tris) > WORSE.tris) worse.push(`${beat}: triangles ${b.tris} → ${a.tris}`);
    for (const [v, x] of Object.entries(b.views ?? {})) {
      const y = a.views?.[v];
      if (y && rel(x.median, y.median) > WORSE.frameMs && y.median - x.median > WORSE.frameMsAbs) worse.push(`${beat}/${v}: frame ${x.median} → ${y.median} ms, calls ${x.calls} → ${y.calls}`);
    }
  }
  for (const [place, b] of Object.entries(before.pickups)) {
    const a = now.pickups[place];
    if (!a) { worse.push(`pickup ${place}: did not happen`); continue; }
    if (a.lean - b.lean > WORSE.lean) worse.push(`pickup ${place} (${a.item}): lean ${b.lean}° → ${a.lean}°`);
    else if (b.lean - a.lean > WORSE.lean) better.push(`pickup ${place}: lean ${b.lean}° → ${a.lean}°`);
    if (a.contactError > Math.max(0.01, b.contactError * 1.5)) worse.push(`pickup ${place}: contact error ${(b.contactError * 100).toFixed(1)} → ${(a.contactError * 100).toFixed(1)} cm`);
  }
  const changes = [];
  for (const [name, b] of Object.entries(before.pictures)) {
    const a = now.pictures[name];
    if (!a) { worse.push(`picture ${name}: missing`); continue; }
    // More dark pixels only counts when the picture did not get brighter overall (new dark shapes in a lit view are fine).
    if (a.black - b.black > WORSE.black && a.brightness <= b.brightness + 0.02) worse.push(`${name}: nearly black pixels ${(b.black * 100).toFixed(1)}% → ${(a.black * 100).toFixed(1)}%`);
    if (a.blown - b.blown > WORSE.blown) worse.push(`${name}: blown-out pixels ${(b.blown * 100).toFixed(1)}% → ${(a.blown * 100).toFixed(1)}%`);
    if (rel(b.contrast, a.contrast) < -WORSE.contrast) worse.push(`${name}: contrast ${b.contrast} → ${a.contrast} (flatter)`);
    changes.push({ name, score: Math.abs(a.brightness - b.brightness) + Math.abs(a.contrast - b.contrast) + Math.abs(a.black - b.black) + Math.abs(a.blown - b.blown) });
  }
  if (before.failures?.length < now.failures.length) worse.push(`failures ${before.failures.length} → ${now.failures.length}: ${now.failures.map((f) => f.where).join(', ')}`);
  changes.sort((x, y) => y.score - x.score);
  const pairs = changes.filter((c) => existsSync(join(dir, `${c.name}.jpg`)) && existsSync(join(out, `${c.name}.jpg`))).slice(0, 24);
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ headless: true });
  const sheets = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 300 } });
    for (let i = 0; i < pairs.length; i += 6) {
      const rows = pairs.slice(i, i + 6).map((c) => {
        const img = (f) => `data:image/jpeg;base64,${readFileSync(f).toString('base64')}`;
        return `<figure><img src="${img(join(dir, `${c.name}.jpg`))}"><figcaption>before · ${c.name}</figcaption></figure><figure><img src="${img(join(out, `${c.name}.jpg`))}"><figcaption>after · ${c.name}</figcaption></figure>`;
      }).join('');
      await page.setContent(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(4,480px)}figure{margin:0;position:relative}img{width:480px;height:270px;display:block}figcaption{position:absolute;left:0;bottom:0;background:rgba(0,0,0,.7);color:#fff;font:13px sans-serif;padding:2px 6px}</style>${rows}`);
      const name = `against-${sheets.length + 1}.jpg`;
      writeFileSync(join(out, name), await page.screenshot({ type: 'jpeg', quality: 78, fullPage: true }));
      sheets.push(name);
    }
  } finally { await browser.close(); }
  const md = [`# Bot tour ${out} against ${resolve(dir)}`, '', `## Worse (${worse.length})`, ...(worse.length ? worse.map((w) => `- ${w}`) : ['- nothing beyond the thresholds']), '', `## Better (${better.length})`, ...better.map((w) => `- ${w}`), '',
    `Thresholds: frame +${WORSE.frameMs * 100}% and +${WORSE.frameMsAbs} ms, calls +${WORSE.calls * 100}%, triangles +${WORSE.tris * 100}%, lean +${WORSE.lean}°, black +${WORSE.black * 100} pts, blown +${WORSE.blown * 100} pts, contrast -${WORSE.contrast * 100}%.`, '',
    `Before | after, most changed first: ${sheets.join(', ') || 'none'}`];
  writeFileSync(join(out, 'against.md'), md.join('\n') + '\n');
  console.log(md.join('\n'));
}

await tour().catch((e) => { console.error(e.message); process.exit(1); });
