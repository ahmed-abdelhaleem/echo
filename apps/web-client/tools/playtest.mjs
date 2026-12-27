/**
 * Play the whole evening like a player, by real key presses, and check it on every frame.
 *
 * Usage: node tools/playtest.mjs [--lane=evening|answers|town] [--journey=redsea|siwa|stockholm] [--dt=60] [--verbose]
 *   evening  afternoon -> bedroom -> evening -> street -> cafe -> late -> ending, first answers, by the exits
 *   answers  second answers, every hotspot and carry, restarts in the middle of things
 *   town     side places in and out, restart inside one, skipping a part from the journal
 *   --journey=<id> plays another journey instead: each stretch from its spawn to its way on, on foot, a restart,
 *            skipping a stretch from the journal, and the ending. While she skates the step check
 *            becomes "no weight-bearing blade slips sideways above 2 cm/s outside a stop"; while
 *            she swims, "the pelvis stays within 8 cm of the water line" (what the motion's own test holds it to).
 * Lanes run at the same time, two browsers at most (default: evening alone, answers then town).
 *
 * Needs the dev server on http://localhost:5180 (or ECHO_URL). Nothing is teleported: the
 * player walks from the spawn with W A S D (Shift to hurry) and turns the camera with the
 * arrow keys along findPath way-points, presses E at prompts, answers with 1 2 3 or by going
 * to the place that means the answer, and restarts through the pause menu. Every frame it
 * checks bones and camera for NaN, the body against enabled blockers (2 cm walking; 4.5 cm while
 * busy with the hands, since a torso is thinner front to back than the body circle), the step against
 * running speed, held items against their palm (2 cm), the camera against floor and walls,
 * and that no body bows (13 degrees) or sinks its hips (6 cm) for a reach 0.7 m up or more, with
 * looser limits down to 0.45 m (a standing body, not a squat). After each part it
 * checks the HandlingReports and that a restart left nothing behind. Exits 1 on any failure.
 */
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

/** A browser page on the game that never reloads under the test and keeps every error. */
export async function launch(path, { width = 960, height = 540, base = process.env.ECHO_URL ?? 'http://localhost:5180', storage } = {}) {
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width, height } });
  // Other people edit the source while this runs; never let the dev server reload the page.
  await page.routeWebSocket(/.*/, () => {});
  const errors = [];
  const warnings = [];
  page.on('console', (m) => {
    const text = m.text();
    if (text.startsWith('[pt]')) { if (process.env.PT_VERBOSE) console.log(text); return; }
    if (m.type() === 'error') errors.push(text.slice(0, 300));
    if (m.type() === 'warning') warnings.push(text.slice(0, 300));
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`.slice(0, 300)));
  if (storage) await page.addInitScript((s) => { if (!sessionStorage.getItem('pt.seeded')) { sessionStorage.setItem('pt.seeded', '1'); for (const [k, v] of Object.entries(s)) if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } }, storage);
  await page.goto(base + path);
  await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
  return { browser, page, errors, warnings };
}

/** Installed in the page: a player that uses the keyboard, plus per-frame checks. Returned as window.__pt. */
export async function install(fps) {
  const { findPath } = await import('/src/world/collision.ts');
  const { BODY_RADIUS } = await import('/src/play/walker.ts');
  const g = window.game;
  const DT = 1 / fps;
  const HURRY = 2.35;
  // Stop the page's own loop and skip drawing: the checks do not need pixels.
  await window.stepGame(0);
  const draw = g.stage.render.bind(g.stage);
  g.stage.render = () => {};

  const channel = new MessageChannel();
  let wake = null;
  channel.port1.onmessage = () => { const w = wake; wake = null; w?.(); };
  const yieldTask = () => new Promise((r) => { wake = r; channel.port2.postMessage(0); });
  const log = (...a) => console.log('[pt]', ...a);
  const angleTo = (a, b) => { const d = (((b - a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); return d - Math.PI; };

  const blank = () => ({ frames: 0, nan: [], blocker: [], step: [], held: [], camFloor: [], camWall: [], bow: [], sink: [], blade: [], water: [], skated: 0, swum: 0, worstGap: Infinity, worstStep: 0, worstHeld: 0, worstBow: 0, worstSink: 0, worstBlade: 0, worstWater: 0 });
  /** Where each foot was a frame ago, while skating. */
  let feet = null;
  const footAt = new (g.stage.camera.position.constructor)();
  let stats = blank();
  let phase = '';
  let last = null;
  const note = (list, text) => { if (list.length < 4) list.push(`${phase}: ${text}`); else list.length++; };

  function footprint(b, x, z) {
    const dx = x - b.x;
    const dz = z - b.z;
    if (b.hd === 0) return Math.hypot(dx, dz) - b.hw;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const lx = Math.abs(c * dx - s * dz) - b.hw;
    const lz = Math.abs(s * dx + c * dz) - b.hd;
    const out = Math.hypot(Math.max(lx, 0), Math.max(lz, 0));
    return out > 0 ? out : Math.max(lx, lz);
  }

  function nanIn(o) {
    let bad = null;
    o.traverse((x) => {
      if (bad) return;
      const e = x.matrixWorld.elements;
      for (let i = 0; i < 16; i++) if (!Number.isFinite(e[i])) { bad = x.name || x.type; return; }
    });
    return bad;
  }

  const m = new (g.stage.camera.matrixWorld.constructor)();
  const m2 = m.clone();
  const people = () => [...g.place.actors, ...g.director.actors];
  /**
   * Most a back may bow, and the hips sink (knees plus the legs' own give), for a reach whose
   * palm is `h` above the feet. From 0.7 m up a body stands: 13 degrees, 6 cm. Lower down the
   * knees and back give more, still standing at 0.45 m; below that, crouching is fine.
   */
  const DEG = Math.PI / 180;
  const ramp = (h, points) => {
    for (let i = 1; i < points.length; i++) if (h >= points[i][0]) { const [h0, v0] = points[i - 1]; const [h1, v1] = points[i]; return v1 + ((v0 - v1) * (h - h1)) / (h0 - h1); }
    return points[points.length - 1][1];
  };
  const BOW_AT = [[0.7, 13 * DEG], [0.68, 22 * DEG], [0.6, 28 * DEG], [0.45, 42 * DEG]];
  const SINK_AT = [[0.7, 0.06], [0.68, 0.12], [0.6, 0.2], [0.45, 0.36]];
  const bowLimit = (h) => (h >= 0.7 ? BOW_AT[0][1] : ramp(h, BOW_AT));
  const sinkLimit = (h) => (h >= 0.7 ? SINK_AT[0][1] : ramp(h, SINK_AT));

  function check() {
    const mode = g.mode;
    if (mode === 'loading' || mode === 'title' || mode === 'ending' || !g.place) { last = null; return; }
    stats.frames++;
    const place = g.place;
    const me = g.player.person;
    const everyone = people();
    if (stats.frames % 6 === 0) for (const a of everyone) { if (!a.person.object.visible) continue; const bad = nanIn(a.person.object); if (bad) note(stats.nan, `${a.name} bone ${bad}`); }
    const cam = g.stage.camera;
    if (![cam.position.x, cam.position.y, cam.position.z, cam.quaternion.x, cam.quaternion.w].every(Number.isFinite)) note(stats.nan, 'camera');
    const p = me.position;
    const key = `${g.run}|${g.index}|${place.id}`;
    // Another way of getting about (place.motionFor) has its own rules in place of the walking ones.
    const motion = mode === 'free' ? g.motion : null;
    if (motion?.id === 'skate' && motion.blades) {
      stats.skated++;
      const now = {};
      for (const side of ['L', 'R']) {
        const at = me.bone(`Bip01_${side}_Foot`).getWorldPosition(footAt);
        now[side] = { x: at.x, z: at.z };
        const b = motion.blades[side];
        // A blade carrying weight goes only the way it points; pushing off, in the air or ploughing to a stop it may not.
        if (feet && b.role === 'glide' && motion.state === 'skate') {
          const across = Math.abs((at.x - feet[side].x) * Math.cos(b.yaw) - (at.z - feet[side].z) * Math.sin(b.yaw)) / DT;
          stats.worstBlade = Math.max(stats.worstBlade, across);
          if (across > 0.02) note(stats.blade, `${side} blade slips ${(across * 100).toFixed(1)} cm/s sideways at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
        }
      }
      feet = now;
    } else feet = null;
    if (motion?.id === 'swim' && typeof motion.surface === 'function' && motion.pelvis && motion.floating === 0 && !motion.under) {
      stats.swum++;
      const off = Math.abs(motion.pelvis.y - motion.surface());
      stats.worstWater = Math.max(stats.worstWater, off);
      if (off > 0.08) note(stats.water, `pelvis ${(off * 100).toFixed(0)} cm from the water line at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    }
    if (last && last.key === key && mode !== 'drive' && !g.car && !motion) {
      const step = Math.hypot(p.x - last.x, p.z - last.z) / DT;
      stats.worstStep = Math.max(stats.worstStep, step);
      if (step > HURRY * 1.1) note(stats.step, `${step.toFixed(2)} m/s in mode ${mode} from ${last.x.toFixed(2)},${last.z.toFixed(2)} to ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
    }
    last = { key, x: p.x, z: p.z };
    const w = place.world;
    if (!g.car && !me.seat) {
      let gap = Math.min(p.x - w.area.x0, w.area.x1 - p.x, p.z - w.area.z0, w.area.z1 - p.z);
      let near = 'area';
      for (const b of w.blockers) {
        if (!b.enabled || Math.abs(b.x - p.x) > b.hw + b.hd + 1 || Math.abs(b.z - p.z) > b.hw + b.hd + 1) continue;
        const d = footprint(b, p.x, p.z);
        if (d < gap) { gap = d; near = b.name; }
      }
      if (gap < stats.worstGap) { stats.worstGap = gap; stats.worstGapAt = `${near} (${phase}, ${mode})`; }
      // Working with the hands a body may stand a little into the circle on purpose: a torso is
      // thinner front to back than the 0.24 m circle, and a working stand (WORK_ROOM) comes 4 cm in
      // so nobody bows. Arriving at one, and easing back out after, the walker squeezes the circle
      // itself (Walker.squeeze): as deep as that, and no deeper, is let through when not busy.
      const room = BODY_RADIUS * (1 - (g.player.walker.squeeze ?? 1));
      const working = mode === 'busy' || (!!g.question && !!g.player.hands.item && me.speed < 0.05);
      if (gap < BODY_RADIUS - (working ? 0.045 : Math.max(0.02, room + 0.003))) note(stats.blocker, `${(BODY_RADIUS - gap).toFixed(3)} m into ${near} at ${p.x.toFixed(2)},${p.z.toFixed(2)} (${mode})`);
    }
    for (const a of everyone) {
      const h = a.hands;
      if (h.holding && h.item) {
        m.multiplyMatrices(h.item.object.matrixWorld, h.mainGrip.matrix);
        (h.mainSide === 'L' ? a.person.left : a.person.right).palmWorld(m2);
        const d = Math.hypot(m.elements[12] - m2.elements[12], m.elements[13] - m2.elements[13], m.elements[14] - m2.elements[14]);
        stats.worstHeld = Math.max(stats.worstHeld, d);
        if (d > 0.02) note(stats.held, `${a.name} ${h.item.id} ${(d * 100).toFixed(1)} cm off the palm`);
      }
      // Bowing and squatting are for the floor: a reach to a table keeps the body standing.
      const body = a.person;
      if (body.seat || (a === g.player && (g.car || mode === 'drive'))) continue;
      let high = Infinity;
      for (const s of ['L', 'R']) if (body.arms[s].weight >= 0.5) high = Math.min(high, body.arms[s].palm.elements[13] - body.position.y);
      if (high < 0.45 || high === Infinity) continue;
      const bow = Math.abs(body.lean);
      const sink = body.drop + (body.feet?.sunk ?? 0);
      if (bow > bowLimit(high) + 0.01) note(stats.bow, `${a.name} bows ${(bow / DEG).toFixed(0)} deg (most ${(bowLimit(high) / DEG).toFixed(0)}) for a reach ${high.toFixed(2)} m up`);
      if (sink > sinkLimit(high) + 0.002) note(stats.sink, `${a.name} sinks ${(sink * 100).toFixed(0)} cm (most ${(sinkLimit(high) * 100).toFixed(0)}) for a reach ${high.toFixed(2)} m up`);
      if (high >= 0.7) { stats.worstBow = Math.max(stats.worstBow, bow); stats.worstSink = Math.max(stats.worstSink, sink); }
    }
    const floor = me.ground(cam.position.x, cam.position.z);
    if (cam.position.y < floor + 0.1) note(stats.camFloor, `camera y ${cam.position.y.toFixed(2)}`);
    // The opening flies in through cut-away walls on purpose.
    if (mode !== 'opening') for (const b of w.blockers) {
      if (!b.blocksCamera || !b.enabled || cam.position.y < b.y0 || cam.position.y > b.y1 || Math.abs(b.x - cam.position.x) > b.hw + b.hd || Math.abs(b.z - cam.position.z) > b.hw + b.hd) continue;
      if (footprint(b, cam.position.x, cam.position.z) < -0.02) note(stats.camWall, `camera inside ${b.name}`);
    }
  }

  async function frames(n = 1) {
    for (let i = 0; i < n; i++) {
      g.frame(DT);
      for (let k = 0; k < 8; k++) await Promise.resolve();
      check();
      await yieldTask();
    }
  }

  /** Real time passes too, for the game's own timers (fades, loading). */
  async function until(test, seconds, label) {
    const end = performance.now() + seconds * 1000;
    let n = 0;
    while (!test()) {
      if (performance.now() > end && n > seconds * fps) throw new Error(`timed out: ${label} (mode ${g.mode}, place ${g.place?.id})`);
      // While a part loads the game does nothing per frame; leave the thread to the bake.
      if (g.mode === 'loading' || g.mode === 'ending') { await new Promise((r) => setTimeout(r, 16)); n++; continue; }
      await frames(1);
      n++;
    }
  }

  // ---------------------------------------------------------------- keys

  const held = new Set();
  const send = (type, code) => document.body.dispatchEvent(new KeyboardEvent(type, { code, key: code.replace(/^Key|^Digit/, ''), bubbles: true }));
  function key(code) { send('keydown', code); send('keyup', code); }
  /** Hold exactly these keys, letting go of the rest. */
  function hold(codes = []) {
    for (const c of [...held]) if (!codes.includes(c)) { send('keyup', c); held.delete(c); }
    for (const c of codes) if (!held.has(c)) { send('keydown', c); held.add(c); }
  }
  /** Eight ways to walk, relative to the camera: [angle from its yaw, keys]. D walks toward yaw - 90 degrees. */
  const WAYS = [[0, ['KeyW']], [-Math.PI / 4, ['KeyW', 'KeyD']], [-Math.PI / 2, ['KeyD']], [-Math.PI * 0.75, ['KeyS', 'KeyD']], [Math.PI, ['KeyS']], [Math.PI * 0.75, ['KeyS', 'KeyA']], [Math.PI / 2, ['KeyA']], [Math.PI / 4, ['KeyW', 'KeyA']]];
  /**
   * Keys that walk toward a world direction, as a player does: the arrows turn the view that
   * way and W walks; while the view is still far off, a diagonal or side key walks meanwhile.
   */
  function steer(dx, dz, hurry, turn = true) {
    const want = Math.atan2(dx, dz);
    const off = angleTo(g.rig.yaw, want);
    let best = WAYS[0];
    if (!turn || Math.abs(off) > 0.5) for (const w of WAYS) if (Math.abs(angleTo(w[0], off)) < Math.abs(angleTo(best[0], off))) best = w;
    const codes = [...best[1]];
    // Arrow right turns the view clockwise, which lowers the yaw.
    if (turn && off > 0.06) codes.push('ArrowLeft');
    if (turn && off < -0.06) codes.push('ArrowRight');
    if (hurry) codes.push('ShiftLeft');
    hold(codes);
  }

  /** Walk with the keys to where a spot can be used: until `done()` (default: its prompt is up). */
  async function walkTo(spot, { hurry = false, seconds = 120, done, near = 0.12 } = {}) {
    const me = g.player.person;
    const stand = spot.stand ?? spot.at;
    const ready = done ?? (() => g.offer?.id === spot.id);
    let path = findPath(g.place.world, me.position, stand, BODY_RADIUS);
    let atStand = 0;
    let since = 0;
    let lastPos = { x: me.position.x, z: me.position.z };
    let stuck = 0;
    const place = g.place;
    try {
      for (let t = 0; t < seconds; t += DT) {
        if (g.place !== place || (g.mode !== 'free' && g.mode !== 'drive')) return { ok: false, why: `mode became ${g.mode} in ${g.place.id}` };
        if (ready()) return { ok: true, seconds: t };
        const p = me.position;
        let next = path[0];
        while (next && path.length > 1 && Math.hypot(next.x - p.x, next.z - p.z) < 0.35) { path.shift(); next = path[0]; }
        const d = next ? Math.hypot(next.x - p.x, next.z - p.z) : 0;
        const end = path.length <= 1;
        if (next && !(end && d < near)) steer(next.x - p.x, next.z - p.z, hurry && !g.carrying && (!end || d > 3) && Math.hypot(stand.x - p.x, stand.z - p.z) > 3);
        else {
          // There: let go of the walk keys and turn the view toward the thing itself.
          const off = angleTo(g.rig.yaw, Math.atan2(spot.at.x - p.x, spot.at.z - p.z));
          hold(off > 0.15 ? ['ArrowLeft'] : off < -0.15 ? ['ArrowRight'] : []);
        }
        await frames(1);
        since += DT;
        if (since > 0.75) {
          since = 0;
          const moved = Math.hypot(p.x - lastPos.x, p.z - lastPos.z);
          lastPos = { x: p.x, z: p.z };
          const away = Math.hypot(stand.x - p.x, stand.z - p.z);
          stuck = moved < 0.05 && away > 0.3 ? stuck + 1 : 0;
          if (stuck === 2 || stuck === 4) {
            // Like a player would: step back and a little aside, then try again.
            hold(['KeyS', stuck === 2 ? 'KeyA' : 'KeyD']);
            await frames(Math.round(0.35 * fps));
          }
          if (stuck > 5) return { ok: false, why: `stuck at ${p.x.toFixed(2)},${p.z.toFixed(2)} on the way to ${spot.id} (${away.toFixed(1)} m to go; its stand is ${g.place.world.isFree(stand.x, stand.z, BODY_RADIUS) ? 'free' : 'inside a blocker'})` };
          path = findPath(g.place.world, p, stand, BODY_RADIUS);
        }
        if (Math.hypot(stand.x - p.x, stand.z - p.z) < 0.3) atStand += DT;
        if (atStand > 3) return { ok: false, why: `standing at ${spot.id} but the prompt is ${g.offer ? `"${g.offer.id}"` : 'absent'}` };
      }
      return { ok: false, why: `did not reach ${spot.id} in ${seconds} s` };
    } finally { hold([]); }
  }

  const question = () => !!g.question;
  const settled = () => g.mode === 'free' && g.answers === null && !g.question && !g.locked;

  /** Answer prompts until the game hands control back (or leaves the part). */
  async function finish(plan = {}, limit = 90) {
    const index = g.index;
    const run = g.run;
    const place = g.place;
    for (let t = 0; t < limit * fps; t++) {
      if (g.index !== index || g.run !== run || g.place !== place || g.mode === 'loading' || g.mode === 'ending') return 'left';
      if (question()) {
        if (plan.whenAsked) return 'asked';
        const pick = plan.pick ?? 0;
        const spot = g.question.options[pick]?.at;
        if (spot) {
          // An answer given by going somewhere: walk there and use it.
          const id = `answer${pick}`;
          const r = await walkTo({ id, at: spot, stand: spot }, { done: () => g.offer?.id === id, near: 0.9 });
          if (!r.ok) return `answer place: ${r.why}`;
          key('KeyE');
        } else {
          await frames(Math.round(0.8 * fps));
          if (!g.hud.answering) { await frames(1); continue; }
          key(`Digit${pick + 1}`);
        }
        await frames(3);
        if (g.question) { if (t > limit * fps - 10) return 'answer not taken'; continue; }
        plan.picked = true;
        if (plan.afterPick) { await frames(plan.afterPick); return 'stopped'; }
        continue;
      }
      const answers = g.answers ?? [];
      if (g.mode === 'busy' && answers.length > 0) {
        if (plan.whenHeld) return 'held';
        await frames(Math.round(0.6 * fps));
        const now = g.answers ?? [];
        if (now.length === 0 || g.mode !== 'busy') continue;
        // "Skip ahead" races the outcome on real time behind a dark screen; stepped frames
        // would outrun it, so the outcome is simply played out.
        if (now.every((a) => a.label === 'Skip ahead')) continue;
        if (plan.walkAway && now.some((a) => a.label === 'Put it back')) {
          // Moving on puts it back by itself.
          hold(['KeyS']);
          await frames(Math.round(0.4 * fps));
          hold([]);
          continue;
        }
        key(plan.keep && now.some((a) => a.key === 'F') ? 'KeyF' : 'KeyE');
        await frames(2);
        continue;
      }
      if (settled()) return 'free';
      await frames(1);
    }
    return 'timeout';
  }

  /** Walk up to a hotspot (or drop) and use it. */
  async function use(spot, plan = {}) {
    phase = `${g.place.id}:${spot.id}`;
    const walked = await walkTo(spot, plan);
    if (!walked.ok) return { ok: false, why: walked.why };
    key('KeyE');
    await frames(3);
    if (plan.during) {
      await until(() => plan.during(), 20, `${spot.id} reaching the moment to restart`);
      return { ok: true, how: 'stopped' };
    }
    const how = await finish(plan);
    return { ok: how === 'free' || how === 'left' || how === 'stopped' || how === 'asked' || how === 'held', why: how, how };
  }

  async function skipOpening() {
    await until(() => g.mode === 'opening' || g.mode === 'free', 90, 'part start');
    phase = `${g.place.id}:opening`;
    await frames(Math.round(0.5 * fps));
    if (g.mode === 'opening') key('KeyE');
    await until(() => g.mode === 'free', 20, 'opening to finish');
    phase = `${g.place.id}:spawn`;
    await frames(Math.round(0.3 * fps));
  }

  async function start(index, journey) {
    await g.start(index, journey);
    await skipOpening();
  }

  /** Restart through the pause menu, like a player. */
  async function restart() {
    key('KeyP');
    await frames(2);
    const paused = g.paused;
    document.getElementById('restart').click();
    await skipOpening();
    return paused;
  }

  /** Skip the rest of a part from the journal: J, then the button twice. */
  async function skip() {
    const index = g.index;
    key('KeyJ');
    await frames(2);
    if (!g.hud.showing('journal')) return 'J did not open the journal';
    const b = document.getElementById('journal-skip');
    b.click();
    if (document.getElementById('journal-stay').hidden) return 'the skip button did not ask first';
    b.click();
    await until(() => g.index !== index && (g.mode === 'opening' || g.mode === 'free'), 60, 'the next part after skipping');
    await skipOpening();
    return '';
  }

  /** World transforms of everything in a small place except people. */
  function snapshot() {
    const skip = new Set();
    for (const a of people()) a.person.object.traverse((o) => skip.add(o));
    g.place.scene.traverse((o) => { if (o.userData.ambient) o.traverse((c) => skip.add(c)); });
    const out = new Map();
    g.place.scene.updateMatrixWorld(true);
    g.place.scene.traverse((o) => { if (!skip.has(o)) out.set(o, [...o.matrixWorld.elements]); });
    return out;
  }
  const changed = (a, b) => {
    const names = [];
    for (const [o, e] of a) {
      const f = b.get(o);
      if (f && e.some((v, i) => Math.abs(v - f[i]) > 1e-3)) names.push(o.name || o.type);
    }
    return names;
  };

  let ambient = new Set();
  let baseline = null;
  /** Note what moves by itself, so a restart is only blamed for the rest. The town is too big to watch whole. */
  async function remember() {
    if (g.place.id === 'town') { baseline = null; return 0; }
    const a = snapshot();
    await frames(Math.round(2 * fps));
    const b = snapshot();
    ambient = new Set([...a.keys()].filter((o) => { const f = b.get(o); return f && a.get(o).some((v, i) => Math.abs(v - f[i]) > 1e-3); }));
    baseline = a;
    return ambient.size;
  }

  /** Everything a restart must put back. */
  function clean() {
    const problems = [];
    const place = g.place;
    if (g.mode !== 'free') problems.push(`mode ${g.mode}`);
    if (g.paused) problems.push('still paused');
    if (g.seen.size) problems.push(`seen ${[...g.seen]}`);
    if (g.chosen !== null) problems.push(`chosen ${g.chosen}`);
    if (g.carrying) problems.push(`carrying ${g.carrying.id}`);
    if (g.answers !== null) problems.push('answers pending');
    if (g.question) problems.push('question still open');
    if (g.hud.answering) problems.push('replies still showing');
    if (g.locked) problems.push('interaction still locked');
    if (g.car) problems.push('still in the car');
    if (g.objectiveOverride !== null) problems.push(`objective override "${g.objectiveOverride}"`);
    if (g.player.walker.burden !== 1) problems.push(`walker burden ${g.player.walker.burden}`);
    if (g.rig.framing) problems.push('camera still on an authored shot');
    if (g.player.person.seat) problems.push('player still seated');
    if (document.getElementById('caption').classList.contains('on')) problems.push(`caption "${document.getElementById('caption').innerText.slice(0, 40)}"`);
    // A moment may begin again at once (a message on the phone): only one already joined is left over.
    for (const [id, m] of Object.entries(g.save.evening.moments)) if (m.beat === g.beat.id && m.state === 'joined') problems.push(`moment ${id} still joined`);
    for (const a of place.actors) {
      if (a.hands.item || a.hands.holding) problems.push(`${a.name} still has ${a.hands.item?.id}`);
      if (a.manual) continue;
      for (const s of ['L', 'R']) if (a.person.arms[s].weight > 0.01) problems.push(`${a.name} ${s} arm weight ${a.person.arms[s].weight.toFixed(2)}`);
      if (Math.abs(a.person.lean) > 0.01 || a.person.drop > 0.01) problems.push(`${a.name} still bent`);
    }
    for (const h of place.hotspots) {
      const item = h.item;
      if (!item) continue;
      if (item.held) problems.push(`${item.id} marked held`);
      const e = item.object.matrixWorld.elements;
      const f = item.home.elements;
      const d = Math.hypot(e[12] - f[12], e[13] - f[13], e[14] - f[14]);
      if (d > 0.001) problems.push(`${item.id} ${(d * 100).toFixed(1)} cm from home`);
    }
    const p = g.player.person.position;
    const s = place.spawn;
    if (Math.hypot(p.x - s.x, p.z - s.z) > 0.3) problems.push(`player ${Math.hypot(p.x - s.x, p.z - s.z).toFixed(2)} m from spawn`);
    if (baseline && place.id !== 'town') {
      const fixed = new Map([...baseline.keys()].filter((o) => !ambient.has(o)).map((o) => [o, baseline.get(o)]));
      const real = changed(fixed, snapshot());
      if (real.length) problems.push(`scene objects not reset: ${[...new Set(real)].slice(0, 6).join(', ')}`);
    }
    return problems;
  }

  const take = () => { const s = stats; stats = blank(); return s; };
  const reports = () => people().flatMap((a) => a.hands.history.map((r) => ({ actor: a.name, ...r })));
  const chapter = () => ({ id: g.place.id, beat: g.beat.id, index: g.index, steps: g.chapter.steps, title: g.chapter.title, choice: !!g.chapter.choice });
  /** Draw one picture now, for a screenshot taken from outside. */
  const picture = () => draw(0);

  window.__pt = { fps, use, walkTo, finish, start, restart, skip, skipOpening, frames, until, key, hold, steer, clean, remember, take, reports, chapter, settled, picture, log, setPhase: (p) => { phase = p; } };
}

// ================================================================== the lanes

const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? (args.includes(`--${name}`) ? true : undefined);

/** One lane: its own browser, its own rows. */
async function lane(name, beat, body, fps, out) {
  const t0 = Date.now();
  let session;
  try {
    session = await launch(`/?beat=${beat}`, { storage: { 'echo.save.v2': null, 'echo.save.redsea.v1': null, 'echo.save.siwa.v1': null, 'echo.save.stockholm.v1': null, 'echo.quiet': '1' } });
  } catch (e) { out(name, 'game becomes ready', false, String(e.message).split('\n')[0]); return; }
  const { browser, page, errors, warnings } = session;
  let reloaded = false;
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) reloaded = true; });
  await page.evaluate(install, fps);
  const pt = (fn, arg) => page.evaluate(fn, arg);
  const ctx = {
    pt, page, errors, fps,
    row: (check, ok, detail = '') => out(name, check, ok, detail),
    take: () => pt(() => window.__pt.take()),
    since: (mark, label) => { const mine = errors.slice(mark); out(name, `${label}: no console errors`, mine.length === 0, mine.slice(0, 3).join(' | ')); },
    frameRows(label, s) {
      const list = (a) => (a.length > 4 ? [...a.slice(0, 4), `... ${a.length} in all`] : a).join('; ');
      out(name, `${label}: no NaN in bones or camera`, s.nan.length === 0, s.nan.length ? list(s.nan) : `${s.frames} frames, ${(s.frames / fps).toFixed(0)} s of play`);
      out(name, `${label}: body clear of blockers (2 cm, 4.5 busy)`, s.blocker.length === 0, s.blocker.length ? list(s.blocker) : `closest ${Number.isFinite(s.worstGap) ? s.worstGap.toFixed(3) : '-'} m to ${s.worstGapAt ?? '-'}`);
      out(name, `${label}: steps within running speed`, s.step.length === 0, s.step.length ? list(s.step) : `fastest ${s.worstStep.toFixed(2)} m/s`);
      out(name, `${label}: held items on the palm (2 cm)`, s.held.length === 0, s.held.length ? list(s.held) : `worst ${(s.worstHeld * 100).toFixed(2)} cm`);
      out(name, `${label}: no bowing for reaches from 0.45 m (13 deg from 0.7 m)`, s.bow.length === 0, s.bow.length ? list(s.bow) : `worst ${((s.worstBow * 180) / Math.PI).toFixed(1)} deg from 0.7 m`);
      out(name, `${label}: no squatting for reaches from 0.45 m (6 cm from 0.7 m)`, (s.sink ?? []).length === 0, (s.sink ?? []).length ? list(s.sink) : `worst ${((s.worstSink ?? 0) * 100).toFixed(1)} cm from 0.7 m`);
      out(name, `${label}: camera above the floor`, s.camFloor.length === 0, list(s.camFloor));
      out(name, `${label}: camera outside walls`, s.camWall.length === 0, list(s.camWall));
      // Only where there was ice or water to be on: a lane that never skated says nothing about blades.
      if (s.skated) out(name, `${label}: no weight-bearing blade slips sideways (2 cm/s)`, s.blade.length === 0, s.blade.length ? list(s.blade) : `worst ${(s.worstBlade * 100).toFixed(1)} cm/s over ${s.skated} frames`);
      if (s.swum) out(name, `${label}: pelvis at the water line while swimming (8 cm)`, s.water.length === 0, s.water.length ? list(s.water) : `worst ${(s.worstWater * 100).toFixed(1)} cm over ${s.swum} frames`);
    },
    gateRows(label, list) {
      const bad = [];
      for (const r of list) {
        const fails = [];
        for (const [k, v] of Object.entries(r)) if (typeof v === 'number' && !Number.isFinite(v)) fails.push(`${k} NaN`);
        if (r.movedBeforeContact >= 0.001) fails.push(`moved ${(r.movedBeforeContact * 1000).toFixed(1)} mm before contact`);
        if (r.contactError >= 0.02) fails.push(`contact ${(r.contactError * 100).toFixed(1)} cm`);
        if (r.holdError >= 0.02) fails.push(`hold ${(r.holdError * 100).toFixed(1)} cm`);
        if (r.releaseError >= 0.005) fails.push(`release ${(r.releaseError * 1000).toFixed(1)} mm`);
        if (r.peakSpeed >= 2.5) fails.push(`peak ${r.peakSpeed.toFixed(2)} m/s`);
        if (fails.length) bad.push(`${r.actor}/${r.item}: ${fails.join(', ')}`);
      }
      out(name, `${label}: handling gates (${list.length} reports)`, bad.length === 0, bad.length ? bad.join('; ') : list.map((r) => `${r.item} c${(r.contactError * 1000).toFixed(1)}/h${(r.holdError * 1000).toFixed(1)}/r${(r.releaseError * 1000).toFixed(1)}mm`).join(', '));
    },
  };
  try {
    await pt(() => window.__pt.skipOpening());
    await body(ctx);
  } catch (e) {
    out(name, 'lane', false, String(e.message ?? e).split('\n')[0].slice(0, 300));
    if (errors.length) console.log(`[${name}] errors:`, errors.slice(0, 5));
  }
  if (reloaded) out(name, 'page not reloaded mid-test', false, 'HMR or navigation reloaded the page');
  if (warnings.length) console.log(`[${name}] ${warnings.length} console warnings, first: ${warnings[0]}`);
  console.log(`[${name}] done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  await browser.close();
}

/** Play the part on screen to its end: every story step, the answer, then the way on. */
async function playPart(c, pick, { label = `pick ${pick}`, every = false, exit = true } = {}) {
  const info = await c.pt(() => window.__pt.chapter());
  const tag = `${info.beat} ${label}`;
  const mark = c.errors.length;
  const before = (await c.pt(() => window.__pt.reports())).length;
  await c.take();
  if (every) await everything(c, tag);
  const failures = [];
  for (const id of info.steps) {
    if (await c.pt((id) => window.game.seen.has(id), id)) continue;
    const r = await c.pt(async ({ id, pick }) => { const h = window.game.place.hotspots.find((x) => x.id === id); return h ? window.__pt.use(h, { pick, hurry: true }) : { ok: false, why: 'no such hotspot' }; }, { id, pick });
    if (!r.ok) failures.push(`step ${id}: ${r.why}`);
  }
  const chosen = await c.pt(() => window.game.chosen);
  if (info.choice) c.row(`${tag}: story steps and answer`, failures.length === 0 && chosen === pick, failures.join('; ') || `chosen ${chosen}`);
  else if (failures.length) c.row(`${tag}: story steps`, false, failures.join('; '));
  const gates = (await c.pt(() => window.__pt.reports())).slice(before);
  if (exit && (chosen === pick || !info.choice)) {
    const t = Date.now();
    const r = await c.pt(async () => window.__pt.use(window.game.place.exit, { hurry: true }));
    c.row(`${tag}: reach the way on`, r.ok || r.how === 'left', r.ok ? `${((Date.now() - t) / 1000).toFixed(0)} s real` : r.why);
    c.frameRows(tag, await c.take());
    c.gateRows(tag, gates);
    const next = await c.pt(async (index) => {
      const g = window.game;
      try {
        await window.__pt.until(() => g.mode === 'ending' || (g.index === index + 1 && (g.mode === 'opening' || g.mode === 'free')), 75, 'next part');
      } catch (e) { return { ok: false, why: e.message }; }
      if (g.mode === 'ending') {
        await window.__pt.until(() => g.hud.showing('ending'), 10, 'ending screen').catch(() => {});
        return { ok: g.hud.showing('ending'), where: 'ending' };
      }
      await window.__pt.skipOpening();
      return { ok: true, where: g.beat.id };
    }, info.index);
    c.row(`${tag}: the way on leads on`, next.ok, next.ok ? `to ${next.where}` : next.why);
  } else {
    c.frameRows(tag, await c.take());
    c.gateRows(tag, gates);
  }
  c.since(mark, tag);
}

/** Use every other hotspot, take everything that can be carried somewhere, and walk away from things being looked at. */
async function everything(c, tag) {
  const extra = await c.pt(() => window.game.place.hotspots.filter((h) => h.enabled && !h.passage && !window.game.chapter.steps.includes(h.id)).map((h) => h.id));
  let away = false;
  for (const id of extra) {
    away = !away;
    const r = await c.pt(async ({ id, away }) => {
      const g = window.game;
      const h = g.place.hotspots.find((x) => x.id === id);
      const r = await window.__pt.use(h, { pick: 0, walkAway: away });
      if (r.ok && !window.__pt.settled()) return { ok: false, why: `not free afterwards (mode ${g.mode})` };
      if (r.ok && h.item && g.player.hands.item) return { ok: false, why: `${h.item.id} still in hand after walking away` };
      return r;
    }, { id, away });
    c.row(`${tag}: hotspot "${id}"${away ? ' (walked away)' : ''}`, r.ok, r.ok ? '' : r.why);
  }
  const carries = await c.pt(() => {
    const g = window.game;
    return g.place.hotspots.filter((x) => x.enabled && x.item && !g.chapter.steps.includes(x.id) && g.place.drops.some((d) => d.accepts.includes(x.item.id)))
      .map((h) => ({ id: h.id, drop: g.place.drops.find((d) => d.accepts.includes(h.item.id)).id }));
  });
  for (const carry of carries) {
    const r = await c.pt(async (cr) => {
      const g = window.game;
      const h = g.place.hotspots.find((x) => x.id === cr.id);
      const took = await window.__pt.use(h, { keep: true, pick: 0 });
      if (!took.ok) return { ok: false, why: `taking ${cr.id}: ${took.why}` };
      if (!g.carrying) return { ok: false, why: '"Keep hold of it" left nothing in hand' };
      await window.__pt.frames(20);
      const drop = g.place.drops.find((d) => d.id === cr.drop);
      const put = await window.__pt.use(drop, {});
      if (!put.ok) return { ok: false, why: `dropping at ${cr.drop}: ${put.why}` };
      if (g.carrying || g.player.hands.item) return { ok: false, why: 'still carrying after the drop' };
      return { ok: true };
    }, carry);
    c.row(`${tag}: carry "${carry.id}" to "${carry.drop}"`, r.ok, r.why ?? '');
  }
}

/** Interrupt a part at one moment, restart from the pause menu, and check that nothing is left behind. */
async function restartDuring(c, moment) {
  const mark = c.errors.length;
  const r = await c.pt(async (moment) => {
    const g = window.game;
    const steps = g.chapter.steps.map((id) => g.place.hotspots.find((h) => h.id === id));
    const lost = g.chapter.steps.filter((id, i) => !steps[i]);
    if (lost.length) return { ok: false, why: `story steps without a hotspot: ${lost.join(', ')}` };
    const handled = steps.find((h) => h.item || h.touch) ?? steps[0];
    const busyHands = () => g.player.person.arms.L.weight > 0.3 || g.player.person.arms.R.weight > 0.3;
    let got;
    if (moment === 'reach') got = await window.__pt.use(handled, { during: () => busyHands() && !g.player.hands.holding });
    else if (moment === 'hold') got = await window.__pt.use(handled, { whenHeld: true });
    else if (moment === 'carry') {
      const h = g.place.hotspots.find((x) => x.enabled && x.item && g.place.drops.some((d) => d.accepts.includes(x.item.id)) && !g.chapter.steps.includes(x.id));
      if (!h) return { ok: true, state: 'nothing here can be carried' };
      got = await window.__pt.use(h, { keep: true, pick: 0 });
      if (got.ok && !g.carrying) return { ok: false, why: '"Keep hold of it" left nothing in hand' };
      // A few steps with it before restarting.
      window.__pt.hold(['KeyS']);
      await window.__pt.frames(30);
      window.__pt.hold([]);
    } else {
      for (const h of steps.slice(0, -1)) { const s = await window.__pt.use(h, { pick: 0 }); if (!s.ok) return { ok: false, why: `step ${h.id}: ${s.why}` }; }
      got = await window.__pt.use(steps[steps.length - 1], moment === 'question' ? { whenAsked: true } : { pick: 1, afterPick: 20 });
      if (got.ok && moment === 'question' && !g.question) return { ok: false, why: 'the question never came' };
      if (got.ok && moment === 'question') {
        // Escape in the middle of a question pauses, and pausing again goes back to it unchanged.
        window.__pt.key('Escape');
        await window.__pt.frames(2);
        if (!g.paused) return { ok: false, why: 'Escape did not pause during the question' };
        window.__pt.key('Escape');
        await window.__pt.frames(2);
        if (g.paused || !g.question) return { ok: false, why: `after Escape twice: paused ${g.paused}, question ${!!g.question}` };
      }
      if (got.ok && moment === 'outcome' && g.chosen !== null && g.mode === 'free') return { ok: true, state: 'outcome already over' };
    }
    if (!got.ok) return { ok: false, why: got.why };
    const state = { holding: g.player.hands.holding, item: g.player.hands.item?.id ?? null, carrying: g.carrying?.id ?? null, mode: g.mode, question: !!g.question };
    const run = g.run;
    const paused = await window.__pt.restart();
    await window.__pt.frames(30);
    const problems = window.__pt.clean();
    if (!paused) problems.unshift('P did not pause');
    if (g.run === run) problems.unshift('restart did not start a new run');
    // Still playable afterwards.
    const again = await window.__pt.use(handled, { pick: 0 });
    if (!again.ok) problems.push(`after restart, ${handled.id} fails: ${again.why}`);
    return { ok: problems.length === 0, why: problems.join('; '), state };
  }, moment);
  const beat = await c.pt(() => window.game.beat.id);
  c.row(`${beat}: restart during ${moment}`, r.ok, r.ok ? `interrupted ${JSON.stringify(r.state)}` : r.why);
  await c.pt(() => window.__pt.restart());
  c.since(mark, `${beat}: restart during ${moment}`);
}

/** Into a side place through its door, use what is there, and out again to the same door. */
async function sidePlace(c, id, { restartInside = false } = {}) {
  const mark = c.errors.length;
  const r = await c.pt(async ({ id, restartInside }) => {
    const g = window.game;
    const door = g.place.hotspots.find((h) => h.id === id);
    if (!door) return { ok: false, why: `no ${id} door in ${g.place.id}` };
    const r = await window.__pt.use(door, { hurry: true });
    if (!r.ok) return { ok: false, why: `door: ${r.why}` };
    await window.__pt.until(() => g.place.id === id && g.mode === 'free', 40, `inside ${id}`);
    const inside = [];
    for (const h of g.place.hotspots.filter((x) => x.enabled && !x.passage)) {
      const u = await window.__pt.use(h, { pick: 0, walkAway: inside.length % 2 === 1 });
      inside.push(`${h.id}${u.ok ? '' : ` FAILED ${u.why}`}`);
      if (!window.__pt.settled()) await window.__pt.until(() => window.__pt.settled(), 20, `free after ${h.id}`).catch(() => {});
    }
    if (restartInside) {
      const paused = await window.__pt.restart();
      await window.__pt.frames(20);
      const problems = window.__pt.clean();
      if (!paused) problems.push('P did not pause');
      if (g.place.id !== 'town') problems.push(`restart left the player in ${g.place.id}`);
      return { ok: problems.length === 0, why: problems.join('; '), inside };
    }
    const out = await window.__pt.use(g.place.exit, {});
    if (!out.ok && out.how !== 'left') return { ok: false, why: `way out: ${out.why}`, inside };
    await window.__pt.until(() => g.place.id === 'town' && g.mode === 'free', 40, 'back in the town');
    const p = g.player.person.position;
    const d = Math.hypot(p.x - door.at.x, p.z - door.at.z);
    if (d > 4) return { ok: false, why: `came out ${d.toFixed(1)} m from the ${id} door`, inside };
    if (g.carrying || g.player.hands.item) return { ok: false, why: 'came out holding something of the inside', inside };
    return { ok: !inside.some((x) => x.includes('FAILED')), why: inside.filter((x) => x.includes('FAILED')).join('; '), inside };
  }, { id, restartInside });
  c.row(`side place ${id}${restartInside ? ': restart inside' : ': in and out'}`, r.ok, r.ok ? `used ${r.inside?.join(', ')}` : r.why);
  c.since(mark, `side place ${id}`);
}

const LANES = {
  /** The whole evening in order, through every way on, first answers. */
  async evening(c) {
    await sidePlace(c, 'bookshop');
    for (let i = 0; i < 6; i++) {
      // A part that did not lead on is opened directly, so the rest still gets played.
      if ((await c.pt(() => window.game.index)) !== i) await c.pt((k) => window.__pt.start(k), i);
      await playPart(c, 0, { label: i === 0 ? 'after the bookshop' : 'pick 0' });
    }
    const end = await c.pt(() => ({ ending: window.game.hud.showing('ending'), save: JSON.parse(localStorage.getItem('echo.save.v2') ?? 'null'), rows: document.querySelectorAll('#ending-rows > *').length }));
    c.row('ending: told back', end.ending && end.rows >= 3, `${end.rows} rows`);
    c.row('ending: answers saved in echo.save.v2', JSON.stringify(end.save?.choices) === '[0,0,0]', JSON.stringify(end.save?.choices));
  },
  /** The other answers, every hotspot, and restarts in the middle of things. */
  async answers(c) {
    for (const beat of [1, 3, 4]) {
      await c.pt((i) => window.__pt.start(i), beat);
      await c.pt(() => window.__pt.remember());
      await c.take();
      for (const moment of ['reach', 'hold', 'carry', 'question', 'outcome']) await restartDuring(c, moment);
      c.frameRows(`${['', 'bedroom', '', 'street', 'cafe'][beat]} restarts`, await c.take());
      await playPart(c, 1, { label: 'pick 1, every hotspot', every: true, exit: beat === 4 });
    }
  },
  /** The other side place, a restart inside it, and skipping a part from the journal. */
  async town(c) {
    await sidePlace(c, 'launderette');
    await sidePlace(c, 'bookshop', { restartInside: true });
    const why = await c.pt(() => window.__pt.skip());
    const where = await c.pt(() => window.game.beat.id);
    c.row('skip the afternoon from the journal', !why && where === 'bedroom', why || `now in ${where}`);
    // Skipping the last part ends the evening.
    await c.pt(() => window.__pt.start(5));
    const end = await c.pt(async () => { await window.__pt.skip().catch(() => {}); return window.game.mode; });
    c.row('skip the last part ends the evening', end === 'ending', `mode ${end}`);
    c.frameRows('town lane', await c.take());
  },
};

/**
 * A journey other than Harbor, stretch by stretch: from the spawn to the way on by the keys,
 * a restart and a skip on the way, and the ending. What the place adds (moments, activities,
 * swimming, skating) is checked by the per-frame rules while the player crosses it.
 */
const journeyLane = (journey) => async (c) => {
  const beats = await c.pt((j) => window.JOURNEYS[j].beats.map((b) => ({ id: b.id, place: b.place })), journey);
  for (const [i, beat] of beats.entries()) {
    if ((await c.pt(() => window.game.index)) !== i) await c.pt(([k, j]) => window.__pt.start(k, j), [i, journey]);
    const at = await c.pt(() => ({ place: window.game.place.id, beat: window.game.beat.id, journey: window.game.journey.id, open: !!window.game.place.open, sheet: window.game.place.open?.map?.name ?? '' }));
    c.row(`${beat.id}: begins in its own place`, at.place === beat.place && at.beat === beat.id && at.journey === journey && at.open, `${at.journey}/${at.beat} in ${at.place}${at.sheet ? `, ${at.sheet}` : ''}`);
    const mark = c.errors.length;
    if (i === 0) {
      // Walk a little, restart from the pause menu, and be back at the spawn with nothing left over.
      await c.pt(async () => { window.__pt.hold(['KeyW']); await window.__pt.frames(90); window.__pt.hold([]); });
      const paused = await c.pt(() => window.__pt.restart());
      const left = await c.pt(() => window.__pt.clean());
      c.row(`${beat.id}: restart from the pause menu puts everything back`, paused && left.length === 0, left.join('; '));
    }
    const journal = await c.pt(async () => {
      window.__pt.key('KeyJ');
      await window.__pt.frames(3);
      const shown = window.game.hud.showing('journal');
      const map = document.querySelector('#journal-map canvas');
      const label = map?.getAttribute('aria-label') ?? '';
      window.__pt.key('KeyJ');
      await window.__pt.frames(3);
      return { shown, label, closed: !window.game.paused };
    });
    c.row(`${beat.id}: the journal opens with the place's own map and closes`, journal.shown && journal.closed && journal.label.length > 0, journal.label);
    const used = await c.pt(async () => window.__pt.use(window.game.place.exit, { hurry: true, seconds: 240 }));
    const last = i === beats.length - 1;
    if (used.ok) await c.pt(([k, end]) => window.__pt.until(() => (end ? window.game.mode === 'ending' : window.game.index === k + 1 && (window.game.mode === 'opening' || window.game.mode === 'free')), 60, 'what follows the way on'), [i, last]).catch(() => {});
    const then = await c.pt(() => ({ mode: window.game.mode, index: window.game.index }));
    c.row(`${beat.id}: the way on is reached on foot and leads on`, used.ok && (last ? then.mode === 'ending' : then.index === i + 1), used.ok ? `now ${last ? then.mode : `stretch ${then.index}`}` : used.why);
    if (!last) await c.pt(() => window.__pt.skipOpening());
    c.since(mark, beat.id);
  }
  // The ending is written while the screen is dark; wait for it to be shown.
  await c.page.waitForFunction(() => document.getElementById('ending').classList.contains('on'), null, { timeout: 15000 }).catch(() => {});
  const heading = await c.pt(() => `${document.getElementById('ending-eyebrow')?.textContent ?? ''} / ${document.getElementById('ending-lede')?.textContent ?? ''}`);
  c.row(`the ending is told as ${journey}'s day`, /day/i.test(heading) && !/evening/i.test(heading), heading.slice(0, 90));
  // Skipping a stretch from the journal leads to the next one.
  await c.pt((j) => window.__pt.start(0, j), journey);
  const why = await c.pt(() => window.__pt.skip());
  const where = await c.pt(() => window.game.beat.id);
  c.row('skip the first stretch from the journal', !why && where === beats[1].id, why || `now in ${where}`);
  c.frameRows(`${journey} lane`, await c.take());
};

async function main() {
  const fps = Number(flag('dt') ?? 60);
  if (flag('verbose')) process.env.PT_VERBOSE = '1';
  const t0 = Date.now();
  const rows = [];
  const out = (lane, check, ok, detail = '') => {
    rows.push({ lane, check, ok, detail });
    if (flag('verbose') || !ok) console.log(`${ok ? '  ok ' : 'FAIL '} [${lane}] ${check}${detail ? ` - ${detail}` : ''}`);
  };
  const only = flag('lane');
  const journey = flag('journey');
  const start = { evening: 'afternoon', answers: 'bedroom', town: 'afternoon' };
  if (journey) {
    const { JOURNEYS } = await import('../src/play/beats.ts');
    if (!JOURNEYS[journey] || journey === 'harbor') throw new Error(`--journey takes redsea, siwa or stockholm; Harbor is the three lanes`);
    start[journey] = JOURNEYS[journey].beats[0].id;
    LANES[journey] = journeyLane(journey);
  }
  const plan = journey ? [[journey]] : only ? [[only]] : [['evening'], ['answers', 'town']];
  await Promise.all(plan.map(async (names) => { for (const n of names) await lane(n, start[n], LANES[n], fps, out); }));

  const failed = rows.filter((r) => !r.ok);
  const width = Math.min(60, Math.max(...rows.map((r) => r.check.length)));
  console.log(`\n${'lane'.padEnd(8)} ${'check'.padEnd(width)} result`);
  for (const r of rows) console.log(`${r.lane.padEnd(8)} ${r.check.slice(0, width).padEnd(width)} ${r.ok ? 'pass' : 'FAIL'}${r.detail ? `  ${r.detail.slice(0, r.ok ? 110 : 400)}` : ''}`);
  console.log(`\n${rows.length - failed.length}/${rows.length} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exit(failed.length ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
