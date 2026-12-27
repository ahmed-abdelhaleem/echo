/**
 * Prove that not answering is an answer, and that what follows an answer can be skipped.
 *
 * Usage: node tools/silence-check.mjs
 * In each of the three chapters: the last reply leaves the question open and the way on opens;
 * in the first two, walking out with the question open goes on to the next part; it is told at
 * the end; "Skip ahead" ends what follows an answer within seconds; playing the part again
 * forgets the answer. Needs the dev server on http://localhost:5180 (or ECHO_URL). Exits 1 on failure.
 */
import { install, launch } from './playtest.mjs';

let bad = 0;
const row = (name, ok, detail = '') => { if (!ok) bad++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`); };

async function chapter(id) {
  const { browser, page, errors } = await launch(`/?beat=${id}&review=0`);
  try {
    await page.evaluate(install, 60);
    const ask = () => page.evaluate(async () => {
      const g = window.game;
      await window.__pt.skipOpening();
      const steps = g.chapter.steps.map((s) => g.place.hotspots.find((h) => h.id === s));
      for (const h of steps.slice(0, -1)) await window.__pt.use(h, { pick: 0 });
      const r = await window.__pt.use(steps.at(-1), { whenAsked: true });
      return { ok: r.ok && !!g.question, why: r.why };
    });
    const state = () => page.evaluate(() => { const g = window.game; return { beat: g.beat.id, mode: g.mode, done: g.done, chosen: g.chosen, question: !!g.question, choices: g.save.choices, quiet: g.save.evening.echoes.filter((e) => e.id.startsWith('quiet-')).map((e) => e.id), objective: g.objective }; });
    const step = (seconds) => page.evaluate((s) => window.stepGame(Math.round(s * 60)), seconds);

    let r = await ask();
    row(`${id}: the question comes`, r.ok, r.why ?? '');
    await step(2);
    const last = await page.evaluate(() => { const b = [...document.querySelectorAll('#replies-list button')]; return { n: b.length, text: b.at(-1)?.textContent }; });
    await page.keyboard.press(String(last.n));
    for (let i = 0, x; i < 20 && (x = await state(), !x.done || x.mode !== 'free'); i++) await step(1);
    let s = await state();
    row(`${id}: "${last.text}" leaves it open and opens the way on`, s.done && s.chosen === null && !s.question && s.mode === 'free' && s.quiet.includes(`quiet-${id}`), JSON.stringify(s));

    await page.evaluate(() => window.game.restart());
    await page.waitForFunction(() => window.game.mode !== 'loading', null, { timeout: 20000 });
    s = await state();
    row(`${id}: playing it again forgets that`, !s.done && s.quiet.length === 0, JSON.stringify(s));

    if (id !== 'cafe') {
      r = await ask();
      await step(2);
      const out = await page.evaluate(async () => {
        const g = window.game; const x = g.place.exit; const run = g.run;
        const went = await window.__pt.walkTo({ id: 'exit', at: x.at, stand: x.stand, reach: x.reach }, { seconds: 60 });
        return { went, offer: g.offer?.id ?? null, run };
      }).catch((e) => ({ went: String(e) }));
      row(`${id}: the way on is offered while the question is open`, out.offer === 'exit', JSON.stringify(out));
      if (out.offer === 'exit') await page.keyboard.press('e');
      await step(0.5);
      await page.waitForFunction((was) => window.game.beat.id !== was && window.game.mode !== 'loading', id, { timeout: 20000 }).catch(() => {});
      s = await state();
      row(`${id}: walking out goes on with the evening`, s.beat !== id && s.quiet.includes(`quiet-${id}`), JSON.stringify(s));
      await page.goto(page.url());
      await page.waitForFunction(() => window.ready === true, null, { timeout: 60000 });
      await page.evaluate(install, 60);
    }

    r = await ask();
    await step(2);
    await page.evaluate(() => window.game.question.pick(0));
    for (let i = 0; i < 30 && !(await page.evaluate(() => window.game.outcome)); i++) await step(0.1);
    const label = await page.evaluate(async () => { await window.stepGame(30); return [...document.querySelectorAll('#actions button')].map((b) => b.textContent).join('|') || JSON.stringify(window.game.hud.actions); });
    const t = Date.now();
    await page.keyboard.press('e');
    const over = await page.waitForFunction(() => window.game.chosen === 0 && !window.game.racing, null, { timeout: 30000 }).then(() => true, () => false);
    const took = (Date.now() - t) / 1000;
    s = await state();
    row(`${id}: "Skip ahead" is offered and ends what follows quickly`, over && label.includes('Skip ahead') && took < 8, `${took.toFixed(1)} s, ${label}`);
    row(`${id}: no console errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) { row(`${id}: ran to the end`, false, String(e).slice(0, 300)); } finally { await browser.close(); }
}

await Promise.all(['bedroom', 'street', 'cafe'].map(chapter));
process.exit(bad ? 1 : 0);
