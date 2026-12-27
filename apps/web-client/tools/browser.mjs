/** Open a page of the running dev server in a GPU-backed headless Chromium. */
import { chromium } from 'playwright-core';

export async function open(path = '/', { width = 1280, height = 720, scale = 1, base = process.env.ECHO_URL ?? 'http://localhost:5180', args = [], init = null } = {}) {
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio', ...args] });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`.slice(0, 400)); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  // Edits made while this runs must not reload the page half way through.
  await page.routeWebSocket(/.*/, () => {});
  // Something to run in the page before any of its own scripts (a seeded Math.random, say).
  if (init) await page.addInitScript(init);
  await page.goto(base + path);
  try {
    // A page error means it will never become ready, so stop at once.
    const failed = new Promise((_, reject) => page.on('pageerror', (e) => reject(e)));
    failed.catch(() => {});
    await Promise.race([page.waitForFunction(() => window.ready === true, null, { timeout: 30000 }), failed]);
  } catch (e) {
    console.log(errors.slice(0, 10));
    await browser.close();
    throw e;
  }
  return { browser, page, errors };
}
