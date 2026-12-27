// Developer aid: print the skeleton, meshes and clips of an FBX file.
import { readFileSync } from 'node:fs';
import { installDomStubs } from './dom-stubs.mjs';
installDomStubs();
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
const THREE = await import('three');
for (const file of process.argv.slice(2)) {
  const b = readFileSync(file);
  const g = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  g.updateMatrixWorld(true);
  console.log('==', file, 'rot', g.rotation.toArray().slice(0, 3), 'scale', g.scale.toArray(), 'children', g.children.map((c) => `${c.name}:${c.type}`));
  g.traverse((o) => {
    if (o.isMesh) {
      const box = new THREE.Box3().setFromObject(o);
      console.log(' mesh', o.name, o.type, o.geometry.attributes.position.count, [].concat(o.material).map((m) => m.name), 'bones', o.skeleton?.bones.length, 'box', box.min.toArray().map((v) => +v.toFixed(1)), box.max.toArray().map((v) => +v.toFixed(1)));
    }
  });
  const v = new THREE.Vector3();
  const bones = [];
  g.traverse((o) => { if (o.isBone || /^Bip/.test(o.name)) bones.push(`${o.name}<${o.parent.name}(${o.getWorldPosition(v).toArray().map((n) => n.toFixed(0))})`); });
  console.log(' bones', bones.length, bones.slice(0, 90).join(' '));
  for (const a of g.animations) console.log(' clip', a.name, a.duration.toFixed(2), a.tracks.length, a.tracks.slice(0, 4).map((t) => `${t.name}[${t.times.length}]`));
}
