// Developer aid: list the parts, sizes and positions inside prop GLBs.
import { readFileSync } from 'node:fs';
const mul = (a, b) => { const o = Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
const trs = (n) => { if (n.matrix) return n.matrix; const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1]; const [a, b, c] = n.scale ?? [1, 1, 1]; const [p, q, r] = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, p, q, r, 1]; };
for (const f of process.argv.slice(2)) {
  const b = readFileSync(f); const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
  console.log(`== ${f.split('/').pop()}`);
  const walk = (i, m) => { const n = j.nodes[i]; const w = mul(m, trs(n)); if (n.mesh !== undefined) { const lo = [1e9, 1e9, 1e9]; const hi = [-1e9, -1e9, -1e9];
    for (const p of j.meshes[n.mesh].primitives) { const a = j.accessors[p.attributes.POSITION]; for (let c = 0; c < 8; c++) { const v = [0, 1, 2].map((k) => ((c >> k) & 1 ? a.max[k] : a.min[k])); for (let k = 0; k < 3; k++) { const q = w[k] * v[0] + w[4 + k] * v[1] + w[8 + k] * v[2] + w[12 + k]; lo[k] = Math.min(lo[k], q); hi[k] = Math.max(hi[k], q); } } }
    console.log('  ', n.name, 'min', lo.map((v) => +v.toFixed(2)).join(','), 'max', hi.map((v) => +v.toFixed(2)).join(',')); } (n.children ?? []).forEach((c) => walk(c, w)); };
  j.scenes[j.scene ?? 0].nodes.forEach((i) => walk(i, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
}
