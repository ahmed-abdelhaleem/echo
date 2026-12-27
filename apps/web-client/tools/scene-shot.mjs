// Usage: scene-shot.mjs <outdir> <place> name:px,py,pz:tx,ty,tz[:fov] ...
import { open } from './browser.mjs';
const [out, place, ...shots] = process.argv.slice(2);
const { browser, page, errors } = await open(`/scene-lab.html?place=${place}`, { width: 1600, height: 900 });
console.log(JSON.stringify(await page.evaluate(() => ({ ...window.timing, calls: window.stage.renderer.info.render, programs: window.stage.renderer.info.programs.length }))));
for (const s of shots) {
  const [name, p, t, fov] = s.split(':');
  await page.evaluate(([a, b, f]) => window.shot(a, b, f), [p.split(',').map(Number), t.split(',').map(Number), fov ? +fov : 50]);
  await page.screenshot({ path: `${out}/${place}_${name}.jpg`, type: 'jpeg', quality: 85 });
}
console.log(errors.slice(0, 6));
await browser.close();
