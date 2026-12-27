/** Open every stretch of the evening once, wait until it can be played, and take its picture. node tools/smoke.mjs <outDir> [beat...] */
import { open } from './browser.mjs';

const [out, ...only] = process.argv.slice(2);
const beats = only.length ? only : ['afternoon', 'bedroom', 'evening', 'street', 'cafe', 'late'];
let bad = 0;
await Promise.all([0, 1].map(async (lane) => {
  for (const beat of beats.filter((_, i) => i % 2 === lane)) {
    const { browser, page, errors } = await open(`/?beat=${beat}`, { width: 1280, height: 720 });
    try {
      await page.waitForFunction(() => window.ready === true && game.mode === 'free', null, { timeout: 90000 });
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${out}/${beat}.png` });
      console.log(beat, await page.evaluate(() => JSON.stringify({ mode: game.mode, calls: game.stage.renderer.info.render.calls, triangles: game.stage.renderer.info.render.triangles })));
    } catch (e) { bad++; console.log(beat, 'FAILED', e.message.split('\n')[0], await page.evaluate(() => window.game?.mode).catch(() => '')); }
    for (const e of errors) { bad++; console.log(beat, 'ERROR', e); }
    await browser.close();
  }
}));
process.exit(bad ? 1 : 0);
