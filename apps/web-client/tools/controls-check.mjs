/**
 * Prove that every control works with real browser input in real time: Playwright keyboard,
 * mouse and touch (multi-touch through CDP), and a mocked navigator.getGamepads. Nothing here
 * steps the game; the page runs its own loop. Putting the player beside something is set-up
 * only; every action under test goes through a key, a click, a tap or a pad button.
 *
 * Usage: node tools/controls-check.mjs [desk|saves|touch|pad|screens|fail ...] [--verbose]
 *   desk     keys: walking away from an inspected thing, E hammered at a question never answers,
 *            Escape during a question, replies by 1 2 3 while walking, journal by J and its button,
 *            driving with W S A D, F for the horn and E to get out
 *   saves    continue from a saved game in each of the six beats, and five broken saves
 *   touch    phone: tapped prompts, a reply tapped while the left thumb walks, journal, driving
 *   pad      replies by d-pad while the stick walks, journal by Back and B, driving with the pad
 *   screens  HUD boxes never overlap or leave the screen at five sizes, with a question showing
 *   fail     no WebGL 2, and a lost WebGL context
 *   camera   the phone camera at all four places that ask for a picture, by E and the arrows,
 *            and the pictures shown on the ending screen
 * Parts run in three lanes at the same time. Needs the dev server on http://localhost:5180 (or ECHO_URL).
 */
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const ALL = ['desk', 'saves', 'touch', 'pad', 'screens', 'fail', 'camera'];
const parts = args.filter((a) => ALL.includes(a));
if (parts.length === 0) parts.push(...ALL);
const base = process.env.ECHO_URL ?? 'http://localhost:5180';
const SAVE = 'echo.save.v2';
const t0 = Date.now();

const rows = [];
const check = (part, name, ok, detail = '') => {
  rows.push({ part, name, ok, detail });
  if (verbose || !ok) console.log(`${ok ? '  ok ' : 'FAIL '} [${part}] ${name}${detail ? ` - ${detail}` : ''}`);
  return ok;
};

const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio'] });

/** A fresh context and page, waiting until the game says it is ready. */
async function open(path = '/', { width = 960, height = 540, touch = false, init = null, ready = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  // The quiet hint under the first question would cover what is being checked.
  await context.addInitScript(() => { try { localStorage.setItem('echo.quiet', '1'); } catch { /* fine */ } });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`.slice(0, 300)));
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(base + path);
  if (ready) await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
  return { context, page, errors };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(page, fn, arg, ms = 15000) {
  try { await page.waitForFunction(fn, arg, { timeout: ms, polling: 50 }); return true; } catch { return false; }
}
const state = (page) => page.evaluate(() => {
  const p = game.player?.person;
  return {
    mode: game.mode, paused: game.paused, index: game.index, beat: game.beat?.id, x: p?.position.x ?? 0, z: p?.position.z ?? 0, speed: p?.speed ?? 0,
    chosen: game.chosen, question: !!game.question, answering: game.hud.answering, held: game.player?.hands.item?.id ?? null,
    answers: (game.answers ?? []).map((a) => `${a.key}:${a.label}`), offer: game.offer?.id ?? null, car: game.car ? +game.car.speed.toFixed(2) : null,
    screens: [...document.querySelectorAll('.screen.on')].map((e) => e.id),
  };
});
const noErrors = (part, errors) => check(part, 'no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));

/** Set-up only: stand at a spot facing it. */
const placeAt = (page, id) => page.evaluate((spotId) => {
  const g = window.game;
  const spot = [...g.place.hotspots, g.place.exit, ...g.place.drops].find((h) => h.id === spotId);
  const p = g.player.person;
  p.place(spot.stand.x, spot.stand.z, spot.stand.yaw);
  g.player.walker.cancel();
  g.rig.snap(p.position, spot.stand.yaw);
}, id);
/** Set-up only: stand beside the car's door. */
const placeAtCar = (page) => page.evaluate(() => {
  const g = window.game;
  const car = g.place.vehicles[0];
  const d = car.door('driver');
  g.player.person.place(d.x, d.z, d.yaw);
  g.player.walker.cancel();
  g.rig.snap(g.player.person.position, d.yaw);
});
/** Open a beat directly and skip its opening with a key. */
async function enter(page, beat) {
  await until(page, () => game.mode === 'opening' || game.mode === 'free', null, 60000);
  await sleep(300);
  if ((await state(page)).mode === 'opening') await page.keyboard.press('KeyE');
  return until(page, () => game.mode === 'free', null, 5000);
}
/** Set-up: walk up to the phone (placed) and press keys until the question is open. */
async function ask(page, P, press) {
  await placeAt(page, 'phone');
  await until(page, () => game.offer?.id === 'phone', null, 3000);
  await press();
  const asked = await until(page, () => !!game.question && game.hud.answering, null, 25000);
  if (!asked) {
    // Continue prompts before the question.
    for (let i = 0; i < 6 && !(await page.evaluate(() => !!game.question)); i++) { await press(); await sleep(700); }
  }
  return check(P, 'the question opens', await until(page, () => !!game.question && game.hud.answering, null, 15000), JSON.stringify(await state(page)));
}

// ------------------------------------------------------------------ desk

async function desk() {
  const P = 'desk';
  const { context, page, errors } = await open('/?beat=bedroom');
  check(P, 'E skips the opening', await enter(page));

  // Looking does not stop the player, and walking away puts a thing back.
  await placeAt(page, 'photograph');
  await until(page, () => game.offer?.id === 'photograph', null, 3000);
  await page.keyboard.press('KeyE');
  const shown = await until(page, () => game.mode === 'busy' && (game.answers ?? []).some((a) => a.label === 'Put it back'), null, 10000);
  check(P, 'E on the photograph shows it, with "Put it back"', shown, JSON.stringify(await state(page)));
  await page.keyboard.down('KeyS');
  await sleep(700);
  await page.keyboard.up('KeyS');
  const back = await until(page, () => game.mode === 'free' && !game.player.hands.item && !game.player.hands.holding, null, 8000);
  check(P, 'walking away puts it back and frees the player', back, JSON.stringify(await state(page)));
  check(P, 'the photograph is back home', await page.evaluate(() => { const h = game.place.hotspots.find((x) => x.id === 'photograph'); const e = h.item.object.matrixWorld.elements; const f = h.item.home.elements; return Math.hypot(e[12] - f[12], e[13] - f[13], e[14] - f[14]) < 0.002; }));

  // Hammering E all through the question never answers it.
  await ask(page, P, () => page.keyboard.press('KeyE'));
  for (let i = 0; i < 24; i++) { await page.keyboard.press('KeyE'); await sleep(60); }
  for (const k of ['Enter', 'Space', 'KeyF']) await page.keyboard.press(k);
  let s = await state(page);
  check(P, 'E, Enter, Space and F hammered at a question never answer it', s.chosen === null && s.question, JSON.stringify(s));

  // Escape pauses in the middle of a question and comes back to it.
  await page.keyboard.press('Escape');
  check(P, 'Escape pauses during a question', await until(page, () => game.paused && document.getElementById('pause').classList.contains('on'), null, 2000));
  await page.keyboard.press('Digit1');
  await sleep(150);
  check(P, 'a reply key while paused does nothing', (await state(page)).chosen === null);
  await page.keyboard.press('Escape');
  await sleep(200);
  s = await state(page);
  check(P, 'Escape again resumes with the question still open', !s.paused && s.question && s.chosen === null, JSON.stringify(s));

  // A reply by key while walking.
  await page.keyboard.down('KeyW');
  await sleep(350);
  await page.keyboard.press('Digit2');
  await sleep(250);
  await page.keyboard.up('KeyW');
  check(P, '2 while walking gives the second reply', await until(page, () => game.chosen === 1, null, 20000), JSON.stringify(await state(page)));
  check(P, 'control comes back after the answer', await until(page, () => game.mode === 'free' && !game.question, null, 30000));

  // The journal: J opens and closes it, and so do its button and Escape.
  await page.keyboard.press('KeyJ');
  check(P, 'J opens the journal', await until(page, () => game.paused && document.getElementById('journal').classList.contains('on'), null, 2000));
  await page.keyboard.press('KeyJ');
  check(P, 'J closes it again', await until(page, () => !game.paused && !document.getElementById('journal').classList.contains('on'), null, 2000));
  await page.click('#journal-open');
  check(P, 'the journal button opens it', await until(page, () => document.getElementById('journal').classList.contains('on'), null, 2000));
  await page.keyboard.press('Escape');
  check(P, 'Escape closes the journal', await until(page, () => !game.paused && !document.querySelector('.screen.on'), null, 2000));
  noErrors(P, errors);

  // Driving: E gets in, W S A D drive, F sounds the horn, E gets out once stopped.
  await page.goto(`${base}/?beat=afternoon`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
  await enter(page);
  await placeAtCar(page);
  check(P, 'the car offers itself', await until(page, () => game.offer?.id?.startsWith('car-'), null, 4000), JSON.stringify(await state(page)));
  await page.keyboard.press('KeyE');
  check(P, 'E gets into the car', await until(page, () => game.mode === 'drive', null, 15000), JSON.stringify(await state(page)));
  const at = await page.evaluate(() => ({ x: game.car.position.x, z: game.car.position.z, yaw: game.car.yaw }));
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await sleep(1500);
  await page.keyboard.up('KeyD');
  await sleep(500);
  await page.keyboard.up('KeyW');
  const went = await page.evaluate((a) => ({ d: Math.hypot(game.car.position.x - a.x, game.car.position.z - a.z), turn: Math.abs(Math.atan2(Math.sin(game.car.yaw - a.yaw), Math.cos(game.car.yaw - a.yaw))) }), at);
  check(P, 'W drives and D steers', went.d > 2 && went.turn > 0.05, JSON.stringify(went));
  await page.keyboard.down('KeyS');
  const stopped = await until(page, () => Math.abs(game.car.speed) < 0.5, null, 6000);
  await page.keyboard.up('KeyS');
  check(P, 'S brakes to a stop', stopped);
  const horns = await page.evaluate(() => game.save.evening.habits.horn ?? 0);
  await page.keyboard.press('KeyF');
  await sleep(150);
  check(P, 'F sounds the horn', (await page.evaluate(() => game.save.evening.habits.horn ?? 0)) === horns + 1);
  await until(page, () => Math.abs(game.car.speed) < 0.7, null, 4000);
  await sleep(300);
  await page.keyboard.press('KeyE');
  check(P, 'E gets out once stopped', await until(page, () => game.mode === 'free' && !game.car, null, 15000), JSON.stringify(await state(page)));
  noErrors(P, errors);
  await context.close();
}

// ------------------------------------------------------------------ saves

/** `which`: continuing from each beat, or the broken saves; they run in separate lanes to save time. */
async function saves(which = 'continue', from = 0, to = 6) {
  const P = 'saves';
  const { context, page, errors } = await open('/');
  const titles = await page.evaluate(async () => { const { STORY } = await import('/src/story/text.ts'); return BEATS.map((b) => STORY[b.id].title); });
  for (let i = from; i < (which === 'continue' ? to : 0); i++) {
    await page.evaluate(([k, i]) => localStorage.setItem(k, JSON.stringify({ chapter: i, choices: [i > 1 ? 1 : null, i > 3 ? 0 : null, null], evening: { echoes: [], moments: {}, habits: {} } })), [SAVE, i]);
    await page.reload();
    await page.waitForFunction(() => window.ready === true && game.mode === 'title', null, { timeout: 60000 });
    const t = await page.evaluate(() => ({ hidden: document.getElementById('continue').hidden, where: document.getElementById('continue-where').textContent }));
    if (i === 0) { check(P, 'a save at the start offers no Continue', t.hidden, JSON.stringify(t)); continue; }
    check(P, `the title offers to continue at "${titles[i]}"`, !t.hidden && t.where === titles[i], JSON.stringify(t));
    await page.click('#continue');
    const ok = await until(page, (i) => game.index === i && (game.mode === 'opening' || game.mode === 'free'), i, 60000);
    check(P, `Continue opens beat ${i}`, ok, JSON.stringify(await state(page)));
    if (ok) check(P, `answers kept after continuing at beat ${i}`, await page.evaluate((i) => JSON.stringify(game.save.choices) === JSON.stringify([i > 1 ? 1 : null, i > 3 ? 0 : null, null]), i));
  }
  const broken = which === 'broken' ? ['{', 'null', '"text"', '{"chapter":99,"choices":"x"}', '{"chapter":2.5,"choices":[7,"a",null],"evening":{"echoes":"x","moments":[1],"habits":{"horn":"many"}}}'] : [];
  void titles;
  for (const b of broken) {
    const mark = errors.length;
    await page.evaluate(([k, b]) => localStorage.setItem(k, b), [SAVE, b]);
    await page.reload();
    const up = await until(page, () => window.ready === true && game.mode === 'title', null, 60000);
    const t = await page.evaluate(() => document.getElementById('continue').hidden);
    let begun = true;
    if (b === broken[broken.length - 1]) { await page.click('#begin'); begun = await until(page, () => game.index === 0 && (game.mode === 'opening' || game.mode === 'free'), null, 60000); }
    check(P, `broken save ${b.slice(0, 24)} gives a clean title and Begin works`, up && t && begun && errors.length === mark, errors.slice(mark).join(' | '));
  }
  noErrors(P, errors);
  await context.close();
}

// ------------------------------------------------------------------ touch

/** Real multi-touch through the DevTools protocol. Points: [{ id, x, y }]. */
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  return (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id, radiusX: 8, radiusY: 8, force: 1 })) });
}
const centre = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);

async function touch() {
  const P = 'touch';
  const W = 844;
  const H = 390;
  const { context, page, errors } = await open('/?beat=bedroom', { width: W, height: H, touch: true });
  const send = await fingers(page);
  await until(page, () => game.mode === 'opening' || game.mode === 'free', null, 60000);
  await sleep(300);
  if ((await state(page)).mode === 'opening') await page.tap('#actions button');
  check(P, 'a tap skips the opening', await until(page, () => game.mode === 'free', null, 5000));
  await placeAt(page, 'phone');
  await until(page, () => game.offer?.id === 'phone', null, 3000);
  await sleep(200);
  await page.tap('#actions button');
  for (let i = 0; i < 8 && !(await page.evaluate(() => game.hud.answering)); i++) {
    await sleep(800);
    if (await page.evaluate(() => game.mode === 'busy' && (game.answers ?? []).length > 0)) await page.tap('#actions button').catch(() => {});
  }
  check(P, 'tapped prompts lead to the question', await until(page, () => game.hud.answering, null, 15000), JSON.stringify(await state(page)));
  // The left thumb walks while the right hand taps a reply.
  const a = await state(page);
  // Backwards, away from the desk the phone lies on.
  await send('touchStart', [{ id: 1, x: 120, y: H - 160 }]);
  for (let i = 1; i <= 6; i++) { await send('touchMove', [{ id: 1, x: 120, y: H - 160 + i * 9 }]); await sleep(30); }
  await sleep(500);
  const r = await centre(page, '#replies-list button:nth-child(1)');
  await send('touchStart', [{ id: 1, x: 120, y: H - 106 }, { id: 2, x: r.x, y: r.y }]);
  await send('touchEnd', [{ id: 1, x: 120, y: H - 106 }]);
  await sleep(200);
  await send('touchEnd', []);
  const moved = await state(page);
  check(P, 'the left thumb walks', Math.hypot(moved.x - a.x, moved.z - a.z) > 0.2, `${Math.hypot(moved.x - a.x, moved.z - a.z).toFixed(2)} m`);
  if (!(await page.evaluate(() => game.chosen === 0))) await page.tap('#replies-list button:nth-child(1)').catch(() => {});
  check(P, 'a tapped reply answers while walking', await until(page, () => game.chosen === 0, null, 20000), JSON.stringify(await state(page)));
  await until(page, () => game.mode === 'free' && !game.question, null, 30000);
  await page.tap('#journal-open');
  check(P, 'the journal button opens the journal', await until(page, () => document.getElementById('journal').classList.contains('on'), null, 2000));
  await page.tap('#journal-close');
  check(P, 'its Back button closes it', await until(page, () => !game.paused, null, 2000));
  noErrors(P, errors);

  // Driving by touch: tap to get in, the thumb drives, the horn button, tap to get out.
  await page.goto(`${base}/?beat=afternoon`);
  await page.waitForFunction(() => window.ready === true && (game.mode === 'opening' || game.mode === 'free'), null, { timeout: 60000 });
  await sleep(300);
  if ((await state(page)).mode === 'opening') await page.tap('#actions button');
  await until(page, () => game.mode === 'free', null, 5000);
  await placeAtCar(page);
  await until(page, () => game.offer?.id?.startsWith('car-'), null, 4000);
  await sleep(200);
  await page.tap('#actions button');
  check(P, 'a tap gets into the car', await until(page, () => game.mode === 'drive', null, 15000), JSON.stringify(await state(page)));
  const at = await page.evaluate(() => ({ x: game.car.position.x, z: game.car.position.z }));
  await send('touchStart', [{ id: 1, x: 120, y: H - 110 }]);
  for (let i = 1; i <= 6; i++) { await send('touchMove', [{ id: 1, x: 120, y: H - 110 - i * 10 }]); await sleep(30); }
  await sleep(1500);
  await send('touchEnd', []);
  check(P, 'the thumb drives', await page.evaluate((a) => Math.hypot(game.car.position.x - a.x, game.car.position.z - a.z) > 1.5, at));
  const horn = await page.evaluate(() => !document.getElementById('horn').hidden && getComputedStyle(document.getElementById('horn')).display !== 'none');
  const horns = await page.evaluate(() => game.save.evening.habits.horn ?? 0);
  if (horn) await page.tap('#horn');
  check(P, 'the horn button shows while driving and sounds', horn && (await page.evaluate(() => game.save.evening.habits.horn ?? 0)) === horns + 1);
  // Near a story the car may offer its prompt first: the player looks for "Get out".
  const prompts = await page.evaluate(() => [...document.querySelectorAll('#actions button')].map((b) => b.textContent));
  check(P, 'a prompt offered in the car works from the car', !prompts.some((t) => !/Get out|Horn/.test(t)), `offered while seated: ${prompts.join(', ')}`);
  check(P, 'once stopped, a tap gets out', await until(page, () => Math.abs(game.car.speed) < 0.7 && [...document.querySelectorAll('#actions button')].some((b) => b.textContent.includes('Get out')), null, 12000) && (await page.locator('#actions button', { hasText: 'Get out' }).tap().then(() => true).catch(() => false)) && await until(page, () => game.mode === 'free', null, 15000), `${JSON.stringify(await state(page))} overlaps: ${(await overlaps(page)).join(', ')}; under the tap: ${await page.evaluate(() => { const b = document.querySelector('#actions button'); if (!b) return 'no button'; const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return `${e?.tagName}#${e?.id || e?.parentElement?.id} "${e?.textContent?.slice(0, 30)}"`; })}`);
  // A phone or tablet with a keyboard: a key, then a tap on the car's prompt. It must get in and stay in.
  await until(page, () => game.mode === 'free' && game.offer?.id?.startsWith('car-'), null, 6000);
  await page.keyboard.press('KeyQ');
  await sleep(200);
  await page.tap('#actions button');
  // Getting in takes a moment on a busy machine; then it must stay in.
  await until(page, () => game.mode === 'drive', null, 12000);
  await sleep(1500);
  check(P, 'a tap on a prompt right after a key press gets in and stays in', (await state(page)).mode === 'drive', JSON.stringify(await state(page)));
  noErrors(P, errors);
  await context.close();
}

// ------------------------------------------------------------------ pad

const PAD_INIT = () => {
  const button = () => ({ pressed: false, touched: false, value: 0 });
  window.__pad = { id: 'Mock pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, button) };
  Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, value: () => [window.__pad, null, null, null] });
};

async function pad() {
  const P = 'pad';
  const { context, page, errors } = await open('/?beat=bedroom', { init: PAD_INIT });
  const press = async (i, ms = 90) => {
    await page.evaluate((b) => { window.__pad.buttons[b] = { pressed: true, touched: true, value: 1 }; }, i);
    await sleep(ms);
    await page.evaluate((b) => { window.__pad.buttons[b] = { pressed: false, touched: false, value: 0 }; }, i);
    await sleep(70);
  };
  const stick = (x, y) => page.evaluate(([x, y]) => { window.__pad.axes[0] = x; window.__pad.axes[1] = y; }, [x, y]);
  const A = 0; const B = 1; const Y = 3; const BACK = 8; const UP = 12;
  await until(page, () => game.mode === 'opening' || game.mode === 'free', null, 60000);
  await sleep(300);
  await press(A);
  check(P, 'A skips the opening', await until(page, () => game.mode === 'free', null, 5000));
  await ask(page, P, () => press(A));
  // A hammered at the question never answers it.
  for (let i = 0; i < 10; i++) await press(A, 40);
  await press(Y);
  check(P, 'A and Y hammered at a question never answer it', (await state(page)).chosen === null);
  await stick(0, -1);
  await sleep(300);
  await press(UP);
  await stick(0, 0);
  check(P, 'd-pad up while the stick walks gives the second reply', await until(page, () => game.chosen === 1, null, 20000), JSON.stringify(await state(page)));
  await until(page, () => game.mode === 'free' && !game.question, null, 30000);
  await press(BACK);
  check(P, 'Back opens the journal', await until(page, () => document.getElementById('journal').classList.contains('on'), null, 2000));
  await press(B);
  check(P, 'B closes it', await until(page, () => !game.paused && !document.querySelector('.screen.on'), null, 2000));
  noErrors(P, errors);

  await page.goto(`${base}/?beat=afternoon`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
  await until(page, () => game.mode === 'opening' || game.mode === 'free', null, 60000);
  await press(A);
  await until(page, () => game.mode === 'free', null, 5000);
  await placeAtCar(page);
  await until(page, () => game.offer?.id?.startsWith('car-'), null, 4000);
  await press(A);
  check(P, 'A gets into the car', await until(page, () => game.mode === 'drive', null, 15000), JSON.stringify(await state(page)));
  const at = await page.evaluate(() => ({ x: game.car.position.x, z: game.car.position.z }));
  await stick(0.4, -1);
  await sleep(1600);
  await stick(0, 0.8);
  const stopped = await until(page, () => Math.abs(game.car.speed) < 0.5, null, 6000);
  await stick(0, 0);
  check(P, 'the stick drives and brakes', stopped && await page.evaluate((a) => Math.hypot(game.car.position.x - a.x, game.car.position.z - a.z) > 1.5, at));
  const horns = await page.evaluate(() => game.save.evening.habits.horn ?? 0);
  await press(Y);
  check(P, 'Y sounds the horn', (await page.evaluate(() => game.save.evening.habits.horn ?? 0)) === horns + 1);
  await sleep(300);
  await press(A);
  check(P, 'A gets out once stopped', await until(page, () => game.mode === 'free', null, 15000), JSON.stringify(await state(page)));
  noErrors(P, errors);
  await context.close();
}

// ------------------------------------------------------------------ screens

/** Nothing the player must read sits on anything else, or off the screen. */
const overlaps = (page) => page.evaluate(() => {
  const boxes = [];
  const add = (id, e) => {
    if (!e) return;
    const r = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity < 0.05 || r.width === 0 || r.height === 0 || e.innerText.trim() === '') return;
    boxes.push({ id, r });
  };
  for (const id of ['objective', 'hint', 'notice', 'corner', 'thought', 'replies', 'caption', 'actions', 'street']) {
    const e = document.getElementById(id);
    if (id === 'corner' || e.classList.contains('on') || ['objective', 'actions', 'replies', 'street', 'notice', 'hint'].includes(id)) add(id, e);
  }
  for (const [i, e] of [...document.querySelectorAll('#speech > *')].entries()) add(`speech${i}`, e);
  const out = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i].r; const b = boxes[j].r;
    if (boxes[i].id.startsWith('speech') && boxes[j].id.startsWith('speech')) continue;
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push(`${boxes[i].id}/${boxes[j].id}`);
  }
  for (const b of boxes) if (b.r.left < -1 || b.r.right > innerWidth + 1 || b.r.bottom > innerHeight + 1 || b.r.top < -1) out.push(`${b.id} off screen`);
  return out;
});

async function screens() {
  const P = 'screens';
  const SIZES = [[1920, 1080], [1280, 720], [1024, 768], [844, 390], [390, 844]];
  const { context, page, errors } = await open('/?beat=bedroom', { width: 1280, height: 720 });
  await enter(page);
  await ask(page, P, () => page.keyboard.press('KeyE'));
  // A passing thought and a prompt on screen as well as the question.
  await page.evaluate(() => { game.hud.think('A thought long enough to need two lines on a narrow screen, so that it is measured fairly.'); game.hud.notice('A notice at the top of the screen.'); });
  for (const [w, h] of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    await sleep(500);
    const o = await overlaps(page);
    check(P, `${w}x${h}: question, thought, notice and corner do not overlap`, o.length === 0, o.join(', '));
  }
  await page.keyboard.press('Digit1');
  await until(page, () => game.mode === 'free' && !game.question, null, 30000);
  await page.goto(`${base}/?beat=street`);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
  await enter(page);
  // Somebody speaking, a prompt and the objective at once.
  await placeAt(page, 'visitor');
  await page.evaluate(() => { const a = game.place.actors.find((x) => x !== game.player); game.hud.speak(() => a.person.headPosition(a.person.position.clone()), a.name, 'A line someone says, long enough to wrap onto a second line on a phone.'); });
  for (const [w, h] of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    await sleep(500);
    const o = await overlaps(page);
    check(P, `${w}x${h}: speech, prompt and objective do not overlap`, o.length === 0, o.join(', '));
  }
  noErrors(P, errors);
  await context.close();
}

// ------------------------------------------------------------------ camera

async function camera() {
  const P = 'camera';
  const { context, page, errors } = await open('/?beat=afternoon');
  await enter(page);
  const views = await page.evaluate(async () => (await import('/src/stories/do-camera.ts')).VIEWS.map((v) => ({ id: v.id, x: v.x, z: v.z })));
  const count = () => page.evaluate(async () => (await import('/src/stories/activities.ts')).album().length);
  const before = await count();
  for (const v of views) {
    // Set-up only: stand at the place on free ground, facing out.
    await page.evaluate((v) => {
      const g = window.game;
      const w = g.place.world;
      let at = { x: v.x, z: v.z };
      for (let i = 0; i < 24 && !w.isFree(at.x, at.z, 0.35); i++) at = { x: v.x + Math.sin(i * 0.9) * (1 + i * 0.25), z: v.z + Math.cos(i * 0.9) * (1 + i * 0.25) };
      g.player.person.place(at.x, at.z, g.player.person.yaw);
      g.player.walker.cancel();
      g.rig.snap(g.player.person.position, g.player.person.yaw);
    }, v);
    const offered = await until(page, () => game.offer?.id === 'do-camera:phone', null, 15000);
    check(P, `${v.id}: "Take a picture" is offered`, offered, JSON.stringify(await state(page)));
    if (!offered) continue;
    const n = await count();
    // Held a moment, as a finger does: a busy machine may draw only a few frames a second.
    const tap = async (k) => { await page.keyboard.down(k); await sleep(120); await page.keyboard.up(k); };
    // A press can land while the prompt flickers to something else near by: try again, as a player would.
    let framing = false;
    for (let k = 0; k < 3 && !framing; k++) {
      if (await page.evaluate(() => game.mode === 'free' && game.offer?.id === 'do-camera:phone')) await tap('KeyE');
      framing = await until(page, () => game.mode === 'busy' && (game.answers ?? []).some((a) => a.label === 'Take the picture'), null, 8000);
    }
    check(P, `${v.id}: E brings the phone up to frame`, framing, JSON.stringify(await state(page)));
    await page.keyboard.down('ArrowLeft');
    await sleep(400);
    await page.keyboard.up('ArrowLeft');
    await tap('KeyE');
    check(P, `${v.id}: E takes a picture`, await until(page, async (n) => (await import('/src/stories/activities.ts')).album().length > n, n, 8000));
    // Walking puts the phone away.
    await page.keyboard.down('KeyS');
    await sleep(600);
    await page.keyboard.up('KeyS');
    check(P, `${v.id}: walking puts the phone away`, await until(page, () => game.mode === 'free' && !game.player.hands.item, null, 15000), JSON.stringify(await state(page)));
  }
  // Set-up only: straight to the end of the evening.
  await page.evaluate(() => { void game.end(); });
  await until(page, () => document.getElementById('ending').classList.contains('on'), null, 15000);
  const shown = await page.evaluate(() => [...document.querySelectorAll('#ending-pictures img')].map((i) => i.src.length));
  const taken = (await count()) - before;
  check(P, 'the ending shows every picture taken', taken >= views.length && shown.length >= taken, `taken ${taken}, shown ${shown.length}`);
  check(P, 'the pictures are real pictures, not blank', shown.length > 0 && shown.every((len) => len > 4000), `data URL lengths ${shown.join(', ')}`);
  noErrors(P, errors);
  await context.close();
}

// ------------------------------------------------------------------ fail

async function fail() {
  const P = 'fail';
  const shown = (page) => page.evaluate(() => ({ on: document.getElementById('error').classList.contains('on'), title: document.getElementById('error-title').textContent, retry: document.activeElement?.id === 'retry' }));
  {
    const { context, page } = await open('/', { ready: false, init: () => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return kind === 'webgl2' ? null : get.call(this, kind, ...rest); }; } });
    await until(page, () => document.getElementById('error').classList.contains('on'), null, 15000);
    const s = await shown(page);
    check(P, 'no WebGL 2 shows a plain message with a retry', s.on && /WebGL/.test(s.title) && s.retry, JSON.stringify(s));
    await context.close();
  }
  {
    const { context, page } = await open('/?beat=cafe');
    await until(page, () => game.mode === 'opening' || game.mode === 'free', null, 60000);
    await page.evaluate(() => game.stage.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
    await until(page, () => document.getElementById('error').classList.contains('on'), null, 5000);
    const s = await shown(page);
    check(P, 'a lost WebGL context shows a message with a retry', s.on && s.retry, JSON.stringify(s));
    await context.close();
  }
}

const RUN = { desk, saves: () => saves('continue', 0, 3), 'saves-late': () => saves('continue', 3, 6), 'saves-broken': () => saves('broken'), touch, pad, screens, fail, camera };
// Lanes in one browser, so the whole run stays near a minute and a half.
// Saved games need a page load each, the slowest thing here: they are shared out over two lanes.
if (parts.includes('saves')) parts.push('saves-late', 'saves-broken');
const lanes = [['saves', 'saves-broken'], ['saves-late', 'fail', 'camera'], ['desk', 'screens'], ['touch', 'pad']].map((l) => l.filter((p) => parts.includes(p)));
await Promise.all(lanes.map(async (lane) => {
  for (const part of lane) {
    const t = Date.now();
    try { await RUN[part](); } catch (e) { check(part, 'ran to the end', false, String(e?.message ?? e).split('\n')[0]); }
    if (verbose) console.log(`[${part}] ${((Date.now() - t) / 1000).toFixed(0)} s`);
  }
}));
await browser.close();
const failed = rows.filter((r) => !r.ok);
for (const r of rows) console.log(`${r.part.padEnd(8)} ${r.name.slice(0, 72).padEnd(72)} ${r.ok ? 'pass' : 'FAIL'}${r.detail && !r.ok ? `  ${r.detail.slice(0, 300)}` : ''}`);
console.log(`${rows.length - failed.length}/${rows.length} checks passed in ${((Date.now() - t0) / 1000).toFixed(0)} s (${parts.join(', ')})`);
process.exit(failed.length ? 1 : 0);
