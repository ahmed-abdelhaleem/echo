import { open } from './browser.mjs';
const out = process.argv[2];
const { browser, page, errors } = await open('/lab.html', { width: 1500, height: 800 });
const info = await page.evaluate(() => {
  const g = document.createElement('canvas').getContext('webgl2'); const d = g.getExtension('WEBGL_debug_renderer_info');
  const L = window.lab; L.show('noor', 'amira', 'visitor', 'owner', 'passerby');
  Object.values(L.people).forEach((p, i) => { p.place((i - 2) * 0.9, 0, 0); for (let k = 0; k < 60; k++) p.update(1 / 60); });
  L.look(0, 1.3, 5.2, 0, 0.9, 0);
  return { gpu: g.getParameter(d.UNMASKED_RENDERER_WEBGL), gaits: L.people.noor.gaits.map((g) => [g.clip.name, g.clip.speed.toFixed(2), g.start.toFixed(2), Array.from(g.left).join(''), Array.from(g.right).join('')]) };
});
console.log(info, errors.slice(0, 5));
await page.screenshot({ path: `${out}/people.png` });
// Walk: strip of frames with the body moving at 1.4 m/s, reporting planted-toe slip.
const slip = await page.evaluate(() => {
  const L = window.lab; L.show('noor'); const p = L.people.noor; p.place(0, -3, 0);
  let max = 0; let sum = 0; let n = 0;
  for (let i = 0; i < 240; i++) { p.speed = Math.min(1.4, i / 40); p.position.z += p.speed / 60; p.update(1 / 60); for (const f of [p.feet.left, p.feet.right]) if (f.locked && i > 60) { max = Math.max(max, f.slip); sum += f.slip; n++; } }
  L.look(3.2, 1.2, p.position.z, 0, 0.9, p.position.z);
  return { maxSlipMm: max * 1000, meanSlipMm: (sum / n) * 1000, z: p.position.z };
});
console.log(slip);
await page.screenshot({ path: `${out}/walk1.png` });
await page.evaluate(() => { const L = window.lab; const p = L.people.noor; for (let i = 0; i < 18; i++) { p.position.z += 1.4 / 60; p.update(1 / 60); } L.look(3.2, 1.2, p.position.z, 0, 0.9, p.position.z); });
await page.screenshot({ path: `${out}/walk2.png` });
await browser.close();
