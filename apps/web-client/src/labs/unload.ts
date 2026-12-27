import { Scene } from 'three';
import { disposeLoaded, Owned } from '../open/dispose';
import type { LabStart } from '../open/lab';
import { BUILDERS } from '../places';
import type { PlaceId } from '../places/place';
import { JOURNEYS } from '../play/beats';
import { Timeline } from '../play/timeline';

/**
 * Build a place, draw it, free it, and again: `/?lab=unload&id=siwa&n=5`. `stats()` says how
 * many geometries and textures the graphics card held before the first build and after each
 * freeing; they should be the same. Nothing is treated as owned by the caches here, so the
 * whole of what a place draws is counted (the caches upload again on the next build).
 */
const start: LabStart = async ({ stage, kit, cast, params }) => {
  const id = (params.get('id') ?? 'siwa') as PlaceId;
  const n = Math.max(1, Number(params.get('n') ?? 3));
  const beat = Object.values(JOURNEYS).flatMap((j) => j.beats).find((b) => b.place === id);
  if (!BUILDERS[id] || !beat) throw new Error(`No open place "${id}"`);
  const memory = stage.renderer.info.memory;
  const build = async (): Promise<{ place: Awaited<ReturnType<typeof BUILDERS[PlaceId]>>; own: Owned }> => {
    const own = new Owned();
    const place = await BUILDERS[id]({ kit, cast, time: new Timeline(), stage, own });
    place.begin?.(beat);
    place.update(0, 0, stage.camera.position);
    stage.show(place.scene, place.look, place.far);
    const o = place.opening;
    stage.camera.position.copy(o.to);
    stage.camera.lookAt(o.target);
    for (let i = 0; i < 3; i++) stage.render(1 / 60);
    return { place, own };
  };
  // The first build uploads what the caches keep for good on first use (noise textures of the picture passes); count from after it.
  let made = await build();
  stage.clear();
  disposeLoaded(made, stage, () => false);
  stage.render(1 / 60);
  const start0 = { geometries: memory.geometries, textures: memory.textures };
  const stats: Record<string, number> = { cycles: n, startGeometries: start0.geometries, startTextures: start0.textures, loadedGeometries: 0, loadedTextures: 0, leftGeometries: 0, leftTextures: 0, leftByPictureAlone: 0, leftByPlace: 0, registered: 0 };
  for (let i = 0; i < n; i++) {
    made = await build();
    stats.loadedGeometries = memory.geometries;
    stats.loadedTextures = memory.textures;
    stats.registered = made.own.size;
    stage.clear();
    disposeLoaded(made, stage, () => false);
    stage.render(1 / 60);
    // The most that was ever left behind, so one bad round cannot hide behind a good last one.
    stats.leftGeometries = Math.max(stats.leftGeometries, memory.geometries - start0.geometries);
    stats.leftTextures = Math.max(stats.leftTextures, memory.textures - start0.textures);
  }
  // Control: the same number of changes of scene with nothing in them. Whatever is left by these
  // is the picture passes' own (at Best and Balanced, Stage.build leaves one texture each time), not a place's.
  const control = memory.textures;
  for (let i = 0; i < n; i++) {
    stage.show(new Scene(), {}, made.place.far);
    stage.render(1 / 60);
    stage.clear();
    stage.render(1 / 60);
  }
  stats.leftByPictureAlone = memory.textures - control;
  stats.leftByPlace = stats.leftTextures - stats.leftByPictureAlone;
  made = await build();
  return { stats: () => stats };
};

export default start;
