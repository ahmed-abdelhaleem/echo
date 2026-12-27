// Motion lab: developer page used by tools/shots.mjs to look at bodies in isolation.
import { AmbientLight, Color, DirectionalLight, GridHelper, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector3, WebGLRenderer } from 'three';
import { ClipLibrary } from './character/clips';
import { loadPersonModel, Person } from './character/person';
import { Matrix4 } from 'three';
import { Handling } from './play/handling';
import { Item, type ItemSpec } from './play/item';
import { Timeline } from './play/timeline';
import { Kit, slab, plain } from './world/kit';
import * as models from './world/models';

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.append(renderer.domElement);
const scene = new Scene();
scene.background = new Color(0x8a8f96);
scene.add(new HemisphereLight(0xffffff, 0x554433, 1.6), new AmbientLight(0xffffff, 0.2));
const sun = new DirectionalLight(0xffffff, 2.5);
sun.position.set(2, 4, 3);
sun.castShadow = true;
scene.add(sun);
const floor = new Mesh(new PlaneGeometry(20, 20), new MeshStandardMaterial({ color: 0x777777 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor, new GridHelper(20, 40, 0x333333, 0x666666));
const camera = new PerspectiveCamera(35, innerWidth / innerHeight, 0.05, 50);
const base = 'assets/people/';
const clips = await ClipLibrary.load(base);
const people: Record<string, Person> = {};
for (const [name, style] of [['noor', 'f'], ['amira', 'f'], ['visitor', 'm'], ['owner', 'm'], ['passerby', 'm']] as const) {
  people[name] = new Person(await loadPersonModel(base, name), clips, style);
}
const kit = new Kit('assets/');
const table = slab(1.2, 0.04, 0.6, plain(0x8a6a4a));
table.position.set(0, 0.73, 0.62);
scene.add(table);
const specs: Record<string, ItemSpec> = {
  mug: models.mug(), phone: models.phone(), photograph: await models.photograph(kit, models.painted(4, 4, () => {})), suitcase: await models.suitcase(kit),
  sketchbook: models.sketchbook(models.painted(64, 64, (c) => { c.fillStyle = '#eee4d0'; c.fillRect(0, 0, 64, 64); })),
};
const places: Record<string, [number, number, number, number, number]> = {
  // x, y, z, yaw, tilt back
  mug: [-0.12, 0.75, 0.44, Math.PI, 0], phone: [-0.1, 0.835, 0.44, Math.PI, 0.45], photograph: [-0.05, 0.75, 0.48, Math.PI, 0],
  sketchbook: [-0.05, 0.86, 0.48, Math.PI, 0.4], suitcase: [-0.33, 0, 0.1, Math.PI / 2, 0],
};
const time = new Timeline();
const noor = people.noor;
const hands = new Handling(noor, time);
let active: Item | null = null;
const film = document.createElement('canvas');
Object.assign(film.style, { position: 'fixed', inset: '0', display: 'none' });
document.body.append(film);
async function step(n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    time.update(1 / 60);
    for (let k = 0; k < 6; k++) await Promise.resolve();
    hands.beforeBody(1 / 60); noor.update(1 / 60); hands.afterBody(1 / 60);
  }
}
/** Record a handling sequence as a contact sheet. */
async function record(id: string, cols: number, rows: number, every: number, cam: [number, number, number, number, number, number], fov = 32): Promise<unknown> {
  for (const s of Object.values(specs)) s.object.removeFromParent();
  hands.reset(); time.cancel();
  scene.add(noor.object);
  for (const [n, p] of Object.entries(people)) if (n !== 'noor') scene.remove(p.object);
  table.visible = id !== 'suitcase';
  noor.place(0, 0, 0);
  const s = specs[id];
  const [x, y, z, yaw, tilt] = places[id];
  s.object.position.set(x, y, z); s.object.rotation.set(-tilt, yaw, 0, 'YXZ'); s.object.scale.setScalar(1);
  scene.add(s.object);
  active = new Item(s);
  noor.lookTarget = active.position(new Vector3());
  await step(20);
  let phase = 'pickup';
  let error = '';
  void (async () => { await hands.pickUp(active!); phase = 'hold'; await time.wait(0.8); phase = 'down'; await hands.putDown(); phase = 'done'; })().catch((e) => { error = String(e); });
  const w = Math.floor(innerWidth / cols); const h = Math.floor(innerHeight / rows);
  film.width = innerWidth; film.height = innerHeight; film.style.display = 'block';
  const g = film.getContext('2d')!;
  camera.fov = fov; camera.aspect = w / h; camera.updateProjectionMatrix();
  camera.position.set(cam[0], cam[1], cam[2]); camera.lookAt(cam[3], cam[4], cam[5]);
  for (let i = 0; i < cols * rows; i++) {
    active.position(noor.lookTarget!);
    renderer.render(scene, camera);
    const src = renderer.domElement; const cw = src.width; const ch = src.height;
    g.drawImage(src, 0, 0, cw, ch, (i % cols) * w, Math.floor(i / cols) * h, w, h);
    g.fillStyle = '#ff0'; g.font = '14px sans-serif'; g.fillText(`${((i * every) / 60).toFixed(2)}s ${phase}`, (i % cols) * w + 6, Math.floor(i / cols) * h + 16);
    await step(every);
  }
  return { phase, error, report: hands.report };
}
void Matrix4;
Object.assign(window, {
  record, step,
  lab: {
    people, scene, camera, renderer, Vector3, clips,
    show(...names: string[]) { for (const [n, p] of Object.entries(people)) (names.includes(n) ? scene.add(p.object) : scene.remove(p.object)); },
    look(px: number, py: number, pz: number, tx: number, ty: number, tz: number) { camera.position.set(px, py, pz); camera.lookAt(tx, ty, tz); renderer.render(scene, camera); },
  },
  ready: true,
});
