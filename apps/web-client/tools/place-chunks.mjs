/**
 * The size of an open place's code in a production build (architecture 6: 250 kB gzip per
 * place chunk, and no Harbor builder module in it, checked on the build's chunk graph).
 *
 *   node tools/place-chunks.mjs [redsea|siwa|stockholm ...]
 *
 * Builds once in memory (nothing is written to dist/). A place's code is the chunk its builder
 * (`src/places/<id>/index.ts`) is fetched as, the chunk of its stories (`src/stories/<id>/index.ts`)
 * and every chunk only those two pull in; chunks shared with anything else (three, the engine)
 * are left out. Used by tools/place-check.mjs.
 */
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const CHUNK_LIMIT_KB = 250;
/** Harbor's builder modules: a new place must not pull any of them in. Sky and the build type are shared on purpose. */
const HARBOR = /src\/(places\/(town(?!-build|-sky)[^/]*|harbor-open|street[^/]*|cafe[^/]*|bedroom|bookshop[^/]*|launderette[^/]*)\.ts|drive\/harbor-graph\.ts|stories\/(?!shared\/|redsea\/|siwa\/|stockholm\/|index\.ts)[^/]+\.ts)$/;

/** Build in memory and measure each named place. */
export async function placeChunks(places) {
  const { build } = await import('vite');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const t0 = Date.now();
  const result = await build({ root, logLevel: 'silent', build: { write: false } });
  const output = (Array.isArray(result) ? result[0] : result).output.filter((c) => c.type === 'chunk');
  const byName = new Map(output.map((c) => [c.fileName, c]));
  const importers = new Map();
  for (const c of output) for (const i of [...c.imports, ...c.dynamicImports]) importers.set(i, [...(importers.get(i) ?? []), c.fileName]);
  const seconds = (Date.now() - t0) / 1000;
  const rows = {};
  for (const place of places) {
    const heads = output.filter((c) => c.facadeModuleId && new RegExp(`src/(places|stories)/${place}/index\\.ts$`).test(c.facadeModuleId)).map((c) => c.fileName);
    // Grow the place's own set: a chunk joins when everything that imports it is already in.
    const mine = new Set(heads);
    for (let grew = true; grew;) {
      grew = false;
      for (const f of [...mine]) for (const i of byName.get(f)?.imports ?? []) {
        if (mine.has(i)) continue;
        if ((importers.get(i) ?? []).every((by) => mine.has(by))) { mine.add(i); grew = true; }
      }
    }
    // No Harbor builder in the place's own code. (The page's entry chunk, which every place
    // shares, carries Harbor's stories list; that is Harbor's, not the place's.)
    const harbor = [...mine].flatMap((f) => (byName.get(f)?.moduleIds ?? []).filter((m) => HARBOR.test(m)).map((m) => m.replace(/^.*\/src\//, 'src/')));
    const chunks = [...mine].map((f) => ({ file: f, kb: +(gzipSync(byName.get(f).code).length / 1024).toFixed(1), head: heads.includes(f) }));
    const largest = chunks.reduce((m, c) => Math.max(m, c.kb), 0);
    const total = +chunks.reduce((s, c) => s + c.kb, 0).toFixed(1);
    rows[place] = { heads: heads.length, chunks, largest, total, harbor: [...new Set(harbor)] };
  }
  return { seconds, rows };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const places = process.argv.slice(2).length ? process.argv.slice(2) : ['redsea', 'siwa', 'stockholm'];
  const { seconds, rows } = await placeChunks(places);
  let bad = 0;
  for (const [place, r] of Object.entries(rows)) {
    const over = r.chunks.filter((c) => c.kb > CHUNK_LIMIT_KB);
    const ok = r.heads > 0 && over.length === 0 && r.harbor.length === 0;
    if (!ok) bad++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${place.padEnd(10)} largest ${r.largest} kB gzip, ${r.total} kB in ${r.chunks.length} chunks of its own${r.harbor.length ? `; Harbor modules: ${r.harbor.join(', ')}` : ''}${r.heads ? '' : '; no chunk found'}`);
    for (const c of r.chunks) console.log(`       ${c.file.padEnd(40)} ${String(c.kb).padStart(7)} kB${c.head ? '  (fetched by the game)' : ''}`);
  }
  console.log(`built in ${seconds.toFixed(0)} s`);
  process.exit(bad ? 1 : 0);
}
