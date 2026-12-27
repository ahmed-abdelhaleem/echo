/**
 * Convert Microsoft Rocketbox FBX files (MIT) into Echo's runtime formats.
 *
 *   node tools/convert-people.mjs <raw-dir> [--append] [--drop=<material>]
 *
 * With --append the clips already in clips.{json,bin} are kept byte for byte, with
 * their bone order, and only clips with new names are added after them.
 *
 * --drop leaves out one material of the bodies, e.g. a headcloth the game replaces.
 *
 * <raw-dir>/av/<name>.fbx    -> public/assets/people/<name>.glb  (metres, no textures)
 * <raw-dir>/anim/<clip>.fbx  -> public/assets/people/clips.{json,bin}
 *
 * Clips are resampled to 30 fps. Bone rotations are int16 quaternions; only the
 * root keeps a position. Travel and turning are split out of the root into a
 * separate curve so gameplay code, not the clip, owns where a person stands.
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { installDomStubs } from './dom-stubs.mjs';
installDomStubs();
const THREE = await import('three');
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
const { mergeVertices } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');

const raw = process.argv[2];
const append = process.argv.includes('--append');
const drop = process.argv.find((a) => a.startsWith('--drop='))?.slice(7);
const out = new URL('../public/assets/people/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const FPS = 30;
const CM = 0.01;

const parse = (file) => {
  const b = readFileSync(file);
  return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
};

const before = append ? JSON.parse(readFileSync(join(out, 'clips.json'), 'utf8')) : null;
let boneNames = before ? [...before.bones].sort() : null;
for (const file of readdirSync(join(raw, 'av')).filter((f) => f.endsWith('.fbx'))) {
  const name = basename(file, '.fbx');
  const group = parse(join(raw, 'av', file));
  // Children's skeletons are called Bip02; the rig is otherwise the same.
  group.traverse((o) => { o.name = o.name.replace(/^Bip02/, 'Bip01'); });
  let skinned;
  group.traverse((o) => { if (o.isSkinnedMesh) skinned = o; });
  const root = group.getObjectByName('Bip01');
  // Centimetres to metres: scale vertices, bone offsets and bind matrices together.
  root.traverse((b) => b.position.multiplyScalar(CM));
  const { skeleton } = skinned;
  for (const inverse of skeleton.boneInverses) {
    const e = inverse.elements;
    e[12] *= CM; e[13] *= CM; e[14] *= CM;
  }
  skinned.geometry.scale(CM, CM, CM);
  const b = skinned.bindMatrix.elements; b[12] *= CM; b[13] *= CM; b[14] *= CM;
  skinned.bindMatrixInverse.copy(skinned.bindMatrix).invert();
  skinned.position.multiplyScalar(CM);
  const g = skinned.geometry;
  for (const key of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(key)) g.deleteAttribute(key);
  }
  g.morphAttributes = {};
  // One mesh per material: the FBX splits a material into many runs, and each would be a draw call.
  // A body with a single material (the donkey) has no runs at all.
  if (!g.groups.length) g.addGroup(0, g.attributes.position.count, 0);
  const byMaterial = new Map();
  for (const gr of g.groups) byMaterial.set(gr.materialIndex, [...(byMaterial.get(gr.materialIndex) ?? []), gr]);
  const groups = [...byMaterial.values()].map((runs) => runs[0]);
  const parts = [...byMaterial.values()].map((runs) => {
    const p = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(g.attributes)) {
      const n = runs.reduce((s, r) => s + r.count, 0) * a.itemSize;
      const out = new a.array.constructor(n);
      let at = 0;
      for (const r of runs) { out.set(a.array.subarray(r.start * a.itemSize, (r.start + r.count) * a.itemSize), at); at += r.count * a.itemSize; }
      p.setAttribute(k, new THREE.BufferAttribute(out, a.itemSize, a.normalized));
    }
    return mergeVertices(p, 1e-5);
  });
  const scene = new THREE.Group();
  scene.name = name;
  scene.add(root);
  const materials = [].concat(skinned.material);
  parts.forEach((p, i) => {
    const matName = materials[groups[i].materialIndex].name.split('_').slice(1).join('_');
    if (matName === drop) return;
    p.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(p.attributes.skinIndex.array), 4));
    const mesh = new THREE.SkinnedMesh(p, new THREE.MeshStandardMaterial({ name: matName }));
    mesh.name = `${name}_${matName}`;
    mesh.bind(skeleton, skinned.bindMatrix);
    scene.add(mesh);
  });
  scene.updateMatrixWorld(true);
  const names = skeleton.bones.map((x) => x.name);
  boneNames ??= [...names].sort();
  const missing = boneNames.filter((n) => n !== 'Bip01' && !names.includes(n));
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: false });
  writeFileSync(join(out, `${name}.glb`), Buffer.from(glb));
  console.log(name, (glb.byteLength / 1e6).toFixed(2), 'MB', parts.map((p) => p.attributes.position.count), missing.length > 40 ? 'not a person: own skeleton' : `missing ${missing.join(' ')}`);
}

const ROOT = 'Bip01';
const bones = before ? before.bones : [ROOT, ...boneNames.filter((n) => n !== ROOT)];
const clips = [];
const chunks = [];
let offset = 0;
if (before) {
  const bin = readFileSync(join(out, 'clips.bin'));
  chunks.push(bin);
  offset = bin.length;
}
const kept = new Set(before?.clips.map((c) => c.name) ?? []);
const push = (typed) => {
  const at = offset;
  const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  const pad = (4 - (buf.length % 4)) % 4;
  chunks.push(buf, Buffer.alloc(pad));
  offset += buf.length + pad;
  return at;
};

for (const file of readdirSync(join(raw, 'anim')).filter((f) => f.endsWith('.fbx')).sort()) {
  const name = basename(file, '.fbx');
  if (kept.has(name)) { console.log('kept', name); continue; }
  const group = parse(join(raw, 'anim', file));
  const clip = group.animations[0];
  const frames = Math.max(2, Math.round(clip.duration * FPS) + 1);
  const mixer = new THREE.AnimationMixer(group);
  mixer.clipAction(clip).play();
  const nodes = bones.map((n) => group.getObjectByName(n));
  const quats = new Int16Array(frames * bones.length * 4);
  const rootPos = new Float32Array(frames * 3);
  const travel = new Float32Array(frames * 3); // x, z, yaw relative to frame 0
  const feet = { l: [], r: [] };
  const q = new THREE.Quaternion(); const v = new THREE.Vector3(); const fwd = new THREE.Vector3();
  let start = null; let prevYaw = 0;
  const prev = new Float32Array(bones.length * 4);
  for (let f = 0; f < frames; f++) {
    mixer.setTime(Math.min(clip.duration - 1e-4, f / FPS));
    group.updateMatrixWorld(true);
    // Heading comes from the thigh line, which stays level through a walk cycle.
    const l = group.getObjectByName('Bip01_L_Thigh').getWorldPosition(new THREE.Vector3());
    const r = group.getObjectByName('Bip01_R_Thigh').getWorldPosition(new THREE.Vector3());
    fwd.set(-(l.z - r.z), 0, l.x - r.x).normalize();
    let yaw = Math.atan2(fwd.x, fwd.z);
    nodes[0].getWorldPosition(v).multiplyScalar(CM);
    start ??= { x: v.x, z: v.z };
    if (f > 0) { while (yaw - prevYaw > Math.PI) yaw -= 2 * Math.PI; while (yaw - prevYaw < -Math.PI) yaw += 2 * Math.PI; }
    prevYaw = yaw;
    travel.set([v.x - start.x, v.z - start.z, yaw], f * 3);
    rootPos.set([v.x - start.x, v.y, v.z - start.z], f * 3);
    nodes.forEach((n, i) => {
      if (n) q.copy(n.quaternion); else q.identity();
      const o = i * 4;
      if (f > 0 && q.x * prev[o] + q.y * prev[o + 1] + q.z * prev[o + 2] + q.w * prev[o + 3] < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      prev.set([q.x, q.y, q.z, q.w], o);
      quats.set([q.x, q.y, q.z, q.w].map((c) => Math.round(THREE.MathUtils.clamp(c, -1, 1) * 32767)), (f * bones.length + i) * 4);
    });
    for (const s of ['l', 'r']) {
      const p = group.getObjectByName(`Bip01_${s.toUpperCase()}_Toe0`).getWorldPosition(new THREE.Vector3());
      feet[s].push([p.x * CM, p.y * CM, p.z * CM].map((n) => +n.toFixed(4)));
    }
  }
  const last = (frames - 1) * 3;
  clips.push({
    name, frames, duration: +((frames - 1) / FPS).toFixed(4),
    quats: push(quats), root: push(rootPos), travel: push(travel),
    distance: +Math.hypot(travel[last], travel[last + 1]).toFixed(3),
    turn: +(travel[last + 2] - travel[2]).toFixed(3),
    missing: nodes.filter((n) => !n).length,
    feet,
  });
}
// Foot curves are only needed here, to report cadence; the runtime measures contacts itself.
writeFileSync(join(out, 'clips.bin'), Buffer.concat(chunks));
writeFileSync(join(out, 'clips.json'), JSON.stringify({ fps: FPS, bones, clips: [...(before?.clips ?? []), ...clips.map(({ feet, missing, ...c }) => c)] }));
for (const c of clips) console.log(c.name.padEnd(28), `${c.duration}s`.padEnd(9), 'dist', c.distance, 'turn', ((c.turn * 180) / Math.PI).toFixed(0), 'missing', c.missing, 'toeL y', Math.min(...c.feet.l.map((p) => p[1])).toFixed(3), Math.max(...c.feet.l.map((p) => p[1])).toFixed(3));
console.log('clips.bin', (offset / 1e6).toFixed(2), 'MB');
