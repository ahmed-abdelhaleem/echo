/**
 * Real-time cost per frame at a given size, at each quality.
 *
 * Usage: fps.mjs <beat> [w] [h] [scale]             a stretch of the game
 *        fps.mjs --lab=<name>[&key=value…] [w] [h] [scale]   a developer lab (src/labs/<name>.ts);
 *                                                   what follows the name goes to the lab as its query
 *        add --frames=<n> for more or fewer than 60 timed frames
 */
import { open } from './browser.mjs';
const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const [chapter = '0', w = '1920', h = '1080', scale = '1'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const lab = flags.find((f) => f.startsWith('--lab='))?.slice(6) ?? null;
const frames = Number(flags.find((f) => f.startsWith('--frames='))?.slice(9) ?? 60);
const { browser, page } = await open(lab ? `/?lab=${lab}` : `/?beat=${chapter}`, { width: +w, height: +h, scale: +scale });
await page.waitForTimeout(1500);
for (const q of ['high', 'medium', 'low']) {
  console.log(q, JSON.stringify(await page.evaluate(async ({ quality, frames, isLab }) => {
    const stage = isLab ? lab.stage : game.stage;
    const step = isLab ? (n) => lab.step(n, 1 / 60, true) : (n) => stepGame(n, 1 / 60, true);
    stage.setQuality(quality);
    if (!isLab) game.skipOpening();
    const info = stage.renderer.info; info.autoReset = false;
    const gl = stage.renderer.getContext(); const px = new Uint8Array(4);
    await step(20);
    const t = [];
    // Reading a pixel back makes the GPU finish the frame, so its time is in the measurement.
    for (let i = 0; i < frames; i++) { info.reset(); const a = performance.now(); await step(1); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - a); }
    t.sort((x, y) => x - y);
    return {
      medianMs: +t[Math.floor(frames / 2)].toFixed(1), p95Ms: +t[Math.floor(frames * 0.95)].toFixed(1), calls: info.render.calls, triangles: info.render.triangles,
      textures: info.memory.textures, geometries: info.memory.geometries, ...(isLab ? lab.stats() : {}),
    };
  }, { quality: q, frames, isLab: !!lab })));
}
await browser.close();
