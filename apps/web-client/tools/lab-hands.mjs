import { open } from './browser.mjs';
const [out, ...ids] = process.argv.slice(2);
const cams = { suitcase: [-2.3, 1.2, 1.9, -0.1, 0.75, 0.05], default: [-1.35, 1.45, 1.55, -0.02, 1.08, 0.28] };
await Promise.all(ids.map(async (id) => {
  const { browser, page, errors } = await open('/lab.html', { width: 1800, height: 1200 });
  const r = await page.evaluate(([i, c]) => window.record(i, 5, 3, 17, c), [id, cams[id] ?? cams.default]);
  await page.screenshot({ path: `${out}/hand_${id}.jpg`, quality: 85, type: 'jpeg' });
  console.log(id, JSON.stringify(r), errors.slice(0, 3));
  await browser.close();
}));
