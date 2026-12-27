/**
 * Check that every asset the game asks for exists, and list what nothing uses.
 * Usage: node tools/check-assets.mjs [--quiet]
 *
 * References are found the way the code builds paths:
 *   kit.put(parent, 'id') / kit.model('id')      -> props/<id>.glb
 *   kit.surface('id')  and the Surface union     -> materials/<id>_{color,normal,arm}.webp
 *   Cast names (noor, amira, ...)                -> people/<name>.glb plus one texture per material
 *   ClipLibrary                                  -> people/clips.json, people/clips.bin
 *   any literal 'assets/...ext' or '<dir>/<file>.<ext>' string
 * Exits 1 when something referenced is missing.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const assets = join(root, 'public/assets');
const quiet = process.argv.includes('--quiet');

const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

const sources = walk(join(root, 'src')).filter((f) => /\.(ts|tsx|js|mjs|css|html)$/.test(f));
for (const f of ['index.html', 'lab.html', 'scene-lab.html']) try { statSync(join(root, f)); sources.push(join(root, f)); } catch { /* optional */ }
const code = sources.map((f) => [f, readFileSync(f, 'utf8')]);
const files = walk(assets).map((f) => relative(assets, f).split('\\').join('/'));
const have = new Set(files);

/** asset path -> where it was asked for */
const wanted = new Map();
const want = (path, where) => { if (!wanted.has(path)) wanted.set(path, new Set()); wanted.get(path).add(where); };
const dynamic = [];
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

for (const [file, text] of code) {
  const at = (i) => `${relative(root, file)}:${lineOf(text, i)}`;
  for (const m of text.matchAll(/\bkit\.(put|model)\(([^)]*)\)/g)) {
    const args = m[2];
    // put(parent, id, ...) or model(id, ...): the first string literal is the id.
    const id = /^[^'"`]*?(['"])([\w.-]+)\1/.exec(args);
    // A constant in the same file, e.g. const KIT = 'facade_kit'.
    const name = /^\s*(?:\w+\s*,\s*)?([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(m[1] === 'model' ? args : args.replace(/^[^,]*,/, ''));
    const constant = name && new RegExp(`const\\s+${name[1]}\\s*=\\s*(['"])([\\w.-]+)\\1`).exec(text);
    if (id) want(`props/${id[2]}.glb`, at(m.index));
    else if (constant) want(`props/${constant[2]}.glb`, at(m.index));
    else dynamic.push(`${at(m.index)} kit.${m[1]}(${args.slice(0, 60)})`);
  }
  for (const m of text.matchAll(/\b(?:kit\.)?surface\(\s*(['"])([\w-]+)\1/g)) {
    for (const part of ['color', 'normal', 'arm']) want(`materials/${m[2]}_${part}.webp`, at(m.index));
  }
  for (const m of text.matchAll(/(['"`])((?:assets\/)?(?:props|materials|people|light|audio|sounds?)\/[\w./-]+\.(?:glb|gltf|webp|png|jpe?g|hdr|exr|json|bin|ogg|mp3|wav|m4a))\1/g)) {
    want(m[2].replace(/^assets\//, ''), at(m.index));
  }
}

// Every declared surface must be complete, even if no scene uses it yet.
const kit = code.find(([f]) => f.endsWith('world/kit.ts'))?.[1] ?? '';
const union = /export type Surface\s*=([^;]+);/.exec(kit);
const surfaces = union ? [...union[1].matchAll(/'([\w-]+)'/g)].map((m) => m[1]) : [];
for (const s of surfaces) for (const part of ['color', 'normal', 'arm']) want(`materials/${s}_${part}.webp`, 'Surface type in src/world/kit.ts');

// People: the cast union names every body; each material needs its texture.
const place = code.find(([f]) => f.endsWith('places/place.ts'))?.[1] ?? '';
const cast = /person\(name:\s*([^)]+)\)/.exec(place);
const people = cast ? [...cast[1].matchAll(/'([\w-]+)'/g)].map((m) => m[1]) : [];
const optional = new Set();
for (const name of people) {
  const glb = `people/${name}.glb`;
  want(glb, 'Cast in src/places/place.ts');
  if (!have.has(glb)) continue;
  const b = readFileSync(join(assets, glb));
  const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  for (const part of new Set((json.materials ?? []).map((m) => m.name))) {
    if (part.includes('opacity')) want(`people/${name}_opacity.webp`, `material "${part}" of ${glb}`);
    else {
      want(`people/${name}_${part}_color.webp`, `material "${part}" of ${glb}`);
      // Normal maps are optional in loadPersonModel, but a missing one is still worth knowing.
      const normal = `people/${name}_${part}_normal.webp`;
      want(normal, `material "${part}" of ${glb}`);
      optional.add(normal);
    }
  }
}
if (code.some(([, t]) => t.includes('clips.json'))) { want('people/clips.json', 'ClipLibrary'); want('people/clips.bin', 'ClipLibrary'); }

const size = (p) => statSync(join(assets, p)).size;
const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;
const missing = [...wanted.keys()].filter((p) => !have.has(p) && !optional.has(p)).sort();
const softMissing = [...wanted.keys()].filter((p) => !have.has(p) && optional.has(p)).sort();
const unused = files.filter((f) => !wanted.has(f)).sort();
const total = files.reduce((s, f) => s + size(f), 0);
const used = files.filter((f) => wanted.has(f)).reduce((s, f) => s + size(f), 0);

console.log(`assets: ${files.length} files, ${mb(total)} (${mb(used)} referenced, ${mb(total - used)} unused)`);
const byDir = new Map();
for (const f of files) { const d = f.split('/')[0]; byDir.set(d, (byDir.get(d) ?? 0) + size(f)); }
console.log('  ' + [...byDir].map(([d, n]) => `${d} ${mb(n)}`).join(', '));
console.log(`referenced: ${wanted.size} paths from ${sources.length} source files`);
if (missing.length) {
  console.log(`\nMISSING (${missing.length}):`);
  for (const p of missing) console.log(`  ${p}  <- ${[...wanted.get(p)].slice(0, 3).join(', ')}`);
}
if (softMissing.length) {
  console.log(`\nmissing but optional (${softMissing.length}):`);
  for (const p of softMissing) console.log(`  ${p}`);
}
if (dynamic.length) {
  console.log(`\ncould not resolve (${dynamic.length}), check by hand:`);
  for (const d of dynamic) console.log(`  ${d}`);
}
if (unused.length && !quiet) {
  console.log(`\nunused (${unused.length}, ${mb(unused.reduce((s, f) => s + size(f), 0))}):`);
  for (const f of unused) console.log(`  ${f.padEnd(52)} ${mb(size(f)).padStart(9)}`);
}
console.log(missing.length ? '\nFAIL: missing assets' : '\nOK: every referenced asset exists');
process.exit(missing.length ? 1 : 0);
