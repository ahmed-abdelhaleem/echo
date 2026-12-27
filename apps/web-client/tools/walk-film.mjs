/** Film the player walking under scripted steering. Usage: walk-film.mjs <out.jpg> <chapter> <seconds of forward> [turn rate] */
import { writeFileSync } from 'node:fs';
import { open } from './browser.mjs';
const [out, chapter = '0', turn = '0.5', count = '12', every = '9'] = process.argv.slice(2);
const { browser, page, errors } = await open(`/?chapter=${chapter}`, { width: 640, height: 400 });
await page.evaluate(async () => { await stepGame(5); game.skipOpening(); await stepGame(110); });
await page.waitForTimeout(900);
const shots = [];
const log = [];
for (let i = 0; i < +count; i++) {
  log.push(await page.evaluate(async ([k, t]) => {
    game.input.scripted = { moveY: 1, moveX: 0, lookX: t / 60, lookY: 0 };
    const p = game.player.person; let slip = 0; let peak = 0;
    for (let j = 0; j < k; j++) { await stepGame(1); slip = Math.max(slip, p.feet.left.slip, p.feet.right.slip); peak = Math.max(peak, p.speed); }
    return [+p.speed.toFixed(2), +(slip * 1000).toFixed(3), +p.position.x.toFixed(2), +p.position.z.toFixed(2)];
  }, [+every, +turn]));
  shots.push((await page.screenshot({ type: 'jpeg', quality: 80 })).toString('base64'));
}
console.log('speed, slip mm, x, z:', JSON.stringify(log), errors.slice(0, 3));
const sheet = await browser.newPage({ viewport: { width: 1920, height: 400 * Math.ceil(shots.length / 3) } });
await sheet.setContent(`<style>body{margin:0;display:grid;grid-template-columns:repeat(3,1fr)}img{width:100%;display:block}</style>${shots.map((s) => `<img src="data:image/jpeg;base64,${s}">`).join('')}`);
writeFileSync(out, await sheet.screenshot({ type: 'jpeg', quality: 80 }));
await browser.close();
