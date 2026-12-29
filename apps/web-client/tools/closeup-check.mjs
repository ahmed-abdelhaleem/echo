/**
 * Can the player see what is being looked at? Picks up every item that has a close look and
 * counts how much of it the camera sees past the holder's own arms, hands, head and clothes.
 *
 * Usage: node tools/closeup-check.mjs [bedroom|cafe|bookshop|launderette ...] [--out=dir]
 * With --out it keeps a picture of each. Needs the dev server (port 5180 or ECHO_URL).
 * Exits 1 when less than LEAST of an item shows, or its middle is outside the picture.
 */
import { mkdirSync } from 'node:fs';
import { open } from './browser.mjs';

/** A hand has to cover something to hold it; below this the thing itself is hidden. */
const LEAST = 0.5;
const args = process.argv.slice(2);
const out = args.find((a) => a.startsWith('--out='))?.slice(6);
const beats = args.filter((a) => !a.startsWith('--'));
if (out) mkdirSync(out, { recursive: true });
let bad = 0;

/** Places reached through a door of the afternoon town. */
const INSIDE = ['bookshop', 'launderette'];

async function check(name) {
  const inside = INSIDE.includes(name) ? name : null;
  const beat = inside ? 'afternoon' : name;
  const { browser, page, errors } = await open(`/?beat=${beat}`, { width: 960, height: 540 });
  try {
    await page.evaluate(() => window.stepGame(5));
    await page.evaluate(() => window.game.skipOpening());
    await page.evaluate(() => window.stepGame(100));
    const goIn = async () => {
      if (!inside) return;
      await page.evaluate((id) => { const h = game.place.hotspots.find((x) => x.id === id); const p = game.player.person; p.place(h.stand.x, h.stand.z, h.stand.yaw); game.rig.snap(p.position, h.stand.yaw); }, inside);
      await page.evaluate(() => window.stepGame(10));
      await page.evaluate(() => game.hud.run('E'));
      for (let i = 0; i < 90 && !(await page.evaluate((id) => game.place.id === id && game.mode === 'free', inside)); i++) { await page.evaluate(() => window.stepGame(10)); await page.waitForTimeout(20); }
      if (!(await page.evaluate((id) => game.place.id === id, inside))) throw new Error(`never inside ${inside}`);
      await page.evaluate(() => window.stepGame(30));
    };
    await goIn();
    const ids = await page.evaluate(() => window.game.place.hotspots.filter((h) => h.item && h.enabled).map((h) => h.id));
    for (const id of ids) {
      await page.evaluate((b) => window.game.start(window.game.journey.beats.findIndex((x) => x.id === b)), beat).catch(() => {});
      await page.evaluate(() => window.stepGame(60));
      await page.evaluate(() => window.game.skipOpening());
      await page.evaluate(() => window.stepGame(30));
      await goIn();
      const r = await page.evaluate(async (hot) => {
        const T = await import('/@id/three');
        const g = window.game;
        const h = g.place.hotspots.find((x) => x.id === hot);
        const p = g.player.person;
        p.place(h.stand.x, h.stand.z, h.stand.yaw);
        g.rig.snap(p.position, h.stand.yaw);
        void g.interact(h).catch(() => {});
        for (let i = 0; i < 60 && !(g.answers ?? []).length; i++) await window.stepGame(10);
        await window.stepGame(60);
        const item = g.player.hands.held;
        if (!item) return { held: false };
        const cam = g.stage.camera;
        cam.updateMatrixWorld(true);
        g.place.scene.updateMatrixWorld(true);
        const box = new T.Box3();
        const inv = item.object.matrixWorld.clone().invert();
        item.object.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld.clone().premultiply(inv))); } });
        const ray = new T.Raycaster();
        const eye = cam.getWorldPosition(new T.Vector3());
        const body = [];
        p.object.traverse((o) => { if (o.isMesh && o.visible) { if (o.isSkinnedMesh) { o.computeBoundingSphere(); o.computeBoundingBox(); } body.push(o); } });
        const own = [];
        item.object.traverse((o) => { if (o.isMesh) own.push(o); });
        // Look through a grid over the item's outline on the picture.
        const lo = new T.Vector2(9, 9); const hi = new T.Vector2(-9, -9);
        const v = new T.Vector3();
        for (let i = 0; i < 8; i++) { v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(item.object.matrixWorld).project(cam); lo.min(v); hi.max(v); }
        let on = 0; let seen = 0;
        const N = 24;
        for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
          ray.setFromCamera(new T.Vector2(lo.x + ((i + 0.5) / N) * (hi.x - lo.x), lo.y + ((j + 0.5) / N) * (hi.y - lo.y)), cam);
          const hit = ray.intersectObjects(own, false)[0];
          if (!hit) continue;
          on++;
          const block = ray.intersectObjects(body, false)[0];
          if (!block || block.distance > hit.distance) seen++;
        }
        const mid = box.getCenter(new T.Vector3()).applyMatrix4(item.object.matrixWorld).project(cam);
        return { held: true, on, seen: on ? seen / on : 0, x: mid.x, y: mid.y, tall: (hi.y - lo.y) / 2, far: eye.distanceTo(item.position(new T.Vector3())) };
      }, id);
      if (out) { await page.waitForTimeout(700); await page.screenshot({ path: `${out}/${name}-${id}.jpg`, type: 'jpeg', quality: 82 }); }
      const why = !r.held ? 'not in hand' : r.seen < LEAST ? 'hidden' : Math.abs(r.x) > 0.8 || Math.abs(r.y) > 0.8 ? 'out of the picture' : '';
      if (why) bad++;
      console.log(`${name.padEnd(11)} ${id.padEnd(16)} ${r.held ? `${(r.seen * 100).toFixed(0).padStart(3)}% seen, ${(r.tall * 100).toFixed(0)}% of the picture high, middle ${r.x.toFixed(2)},${r.y.toFixed(2)}` : ''}${why ? `  !! ${why}` : ''}`);
    }
    if (errors.some((e) => e.startsWith('pageerror'))) { bad++; console.log(errors.slice(0, 4)); }
  } finally { await browser.close(); }
}

const list = beats.length ? beats : ['bedroom', 'cafe', ...INSIDE];
// Two browsers at a time.
for (let i = 0; i < list.length; i += 2) await Promise.all(list.slice(i, i + 2).map(check));
process.exit(bad ? 1 : 0);
