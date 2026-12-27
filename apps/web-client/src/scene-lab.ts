// Developer page: build one place, bake its light and allow scripted shots.
import { Vector3 } from 'three';
import { ClipLibrary } from './character/clips';
import { loadPersonModel, Person } from './character/person';
import { BUILDERS } from './places';
import type { PlaceId } from './places/place';
import { Timeline } from './play/timeline';
import { Stage } from './render/stage';
import { Kit } from './world/kit';

const id = (new URLSearchParams(location.search).get('place') ?? 'bedroom') as PlaceId;
const stage = new Stage(document.body);
const base = 'assets/people/';
const clips = await ClipLibrary.load(base);
const time = new Timeline();
const t0 = performance.now();
const place = await BUILDERS[id]({
  kit: new Kit('assets/'), time, stage,
  cast: { person: async (n) => new Person(await loadPersonModel(base, n), clips, n === 'noor' || n === 'amira' ? 'f' : 'm') },
});
const t1 = performance.now();
for (const a of place.actors) for (let i = 0; i < 30; i++) a.person.update(1 / 60);
place.update(0, 3, new Vector3(0, 1.5, 0));
place.baking?.(true);
await stage.light(place.scene, place.bounce!, () => {});
place.baking?.(false);
stage.show(place.scene, place.look);
const t2 = performance.now();
Object.assign(window, {
  place, stage, time, timing: { build: t1 - t0, bake: t2 - t1 },
  shot(p: number[], t: number[], fov = 50): void {
    stage.camera.fov = fov;
    stage.camera.updateProjectionMatrix();
    stage.camera.position.set(p[0], p[1], p[2]);
    stage.camera.lookAt(t[0], t[1], t[2]);
    for (let i = 0; i < 3; i++) stage.render(1 / 60);
  },
  ready: true,
});
