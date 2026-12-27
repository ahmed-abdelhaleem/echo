/**
 * Drive the real game and keep a contact sheet.
 * Usage: play.mjs <out.jpg> <beat: afternoon|bedroom|evening|street|cafe|late> [cols] [w] [h] -- <commands...>
 *   go:<hotspot>   walk near a hotspot by steering, then press E
 *   key:<E|F>      press a prompt key            pick:<0-2>  give a reply
 *   step:<n>       advance n frames              snap        take a picture
 *   film:<n>:<k>   n pictures, k frames apart    at:x,z,yaw  place the player
 *   hold:<keys>:<n>  hold keys (KeyW+ShiftLeft) through n frames, as a player would
 *   walk:<n>:<k>   n pictures k frames apart while walking with W along the street the camera faces
 *   beginning      start from the title with the Begin button instead of skipping the opening
 */
import { writeFileSync } from 'node:fs';
import { open } from './browser.mjs';

const cut = process.argv.indexOf('--');
const [out, beat = 'afternoon', cols = '4', w = '800', h = '450'] = process.argv.slice(2, cut);
const { browser, page, errors } = await open(`/?beat=${beat}`, { width: +w, height: +h });
const shots = [];
const step = (n) => page.evaluate((k) => window.stepGame(k), n);
const state = () => page.evaluate(() => ({ mode: game.mode, prompt: document.getElementById('actions').innerText.replace(/\s+/g, ' '), objective: game.objective, caption: document.querySelector('#caption.on')?.innerText ?? '', thought: document.querySelector('#thought.on')?.innerText ?? '', replies: document.querySelector('#replies.on')?.innerText.replace(/\s+/g, ' ') ?? '' }));
const snap = async () => { await page.waitForTimeout(450); shots.push((await page.screenshot({ type: 'jpeg', quality: 82 })).toString('base64')); };
const settle = async (test, limit = 1500) => { for (let i = 0; i < limit; i += 15) { if (await page.evaluate(test)) return true; await step(15); } return false; };
const keys = (type, list) => page.evaluate(([t, l]) => { for (const code of l) document.body.dispatchEvent(new KeyboardEvent(t, { code, bubbles: true })); }, [type, list]);
await step(5);
if (!process.argv.includes('beginning')) await page.evaluate(() => game.skipOpening());
await step(100);
// CSS fades run on real time, so let the loading screen finish.
await page.waitForTimeout(900);
for (const c of process.argv.slice(cut + 1)) {
  const [name, a, b] = c.split(':');
  if (name === 'step') await step(+a);
  if (name === 'snap') await snap();
  if (name === 'film') for (let i = 0; i < +a; i++) { await step(+b); await snap(); }
  if (name === 'at') await page.evaluate(([x, z, yaw]) => { game.player.person.place(x, z, yaw); game.rig.snap(game.player.person.position, yaw); }, a.split(',').map(Number));
  if (name === 'key') { await page.evaluate((k) => game.hud.run(k), a); await step(1); }
  if (name === 'pick') { await page.evaluate((k) => game.hud.reply(k), +a); await step(2); }
  if (name === 'ready') { const ok = await settle(() => game.mode === 'free' || (game.answers ?? []).length > 0); if (!ok) console.log('NEVER READY', await state()); }
  if (name === 'go') {
    // Walk with the real path-finder to just inside reach, then press E like a player.
    const ok = await page.evaluate((id) => {
      const spot = [...game.place.hotspots, game.place.exit, ...game.place.drops].find((x) => x.id === id);
      const p = game.player.person; p.place(spot.stand.x - Math.sin(spot.stand.yaw) * 0.25, spot.stand.z - Math.cos(spot.stand.yaw) * 0.25, spot.stand.yaw + 0.4);
      game.rig.snap(p.position, spot.stand.yaw); return true;
    }, a);
    await step(10);
    const s = await state();
    if (!ok || !s.prompt.startsWith('E')) console.log('NO PROMPT for', a, s);
    await page.evaluate(() => game.hud.run('E'));
  }
  if (name === 'say') console.log(JSON.stringify(await state()));
  if (name === 'hold') { const list = a.split('+'); await keys('keydown', list); await step(+b); await keys('keyup', list); }
  if (name === 'walk') for (let i = 0; i < +a; i++) { await keys('keydown', ['KeyW']); await step(+b); await keys('keyup', ['KeyW']); await snap(); }
}
console.log(JSON.stringify(await page.evaluate(() => game.player.hands.history.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(4) : v]))))));
if (errors.length) console.log(errors.slice(0, 6));
if (shots.length) {
  const sheet = await browser.newPage({ viewport: { width: +w * +cols, height: +h * Math.ceil(shots.length / +cols) } });
  await sheet.setContent(`<style>body{margin:0;display:grid;grid-template-columns:repeat(${cols},1fr)}img{width:100%;display:block}</style>${shots.map((s) => `<img src="data:image/jpeg;base64,${s}">`).join('')}`);
  writeFileSync(out, await sheet.screenshot({ type: 'jpeg', quality: 82 }));
}
await browser.close();
