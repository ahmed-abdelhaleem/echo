import { Vector3 } from 'three';
import { disposeLoaded, Owned } from '../open/dispose';
import { examplePlace } from '../open/example';
import type { LabStart } from '../open/lab';
import type { Place } from '../places/place';
import { JOURNEYS, type JourneyId } from '../play/beats';
import { Timeline } from '../play/timeline';

/**
 * The worked example of `docs/journeys/api.md`, running: `/?lab=example&kind=warm|cold`.
 *
 * W A S D walk (into the sea to swim, onto the rink to skate), the mouse or the arrows turn.
 * `beat=0|1|2` picks the stretch (day, lamps, late). `cycles=n` builds and frees the place n
 * times first; `stats()` then says what the graphics card kept (`left…` should be 0).
 * `eye=x,y,z&at=x,y,z` fixes the camera for a picture; `walk=x,z` holds a direction down.
 */
const start: LabStart = async ({ stage, kit, cast, input, params }) => {
  const kind = params.get('kind') === 'cold' ? 'cold' : 'warm';
  const journey: JourneyId = kind === 'cold' ? 'stockholm' : 'redsea';
  const beat = JOURNEYS[journey].beats[Number(params.get('beat') ?? 0)] ?? JOURNEYS[journey].beats[0];
  const memory = stage.renderer.info.memory;
  const build = async (): Promise<{ place: Place; time: Timeline }> => {
    const time = new Timeline();
    const place = await examplePlace({ kit, cast, time, stage, own: new Owned() }, journey, kind);
    place.begin?.(beat);
    place.update(0, 0, stage.camera.position);
    stage.show(place.scene, place.look, place.far);
    stage.camera.position.copy(place.opening.to);
    stage.camera.lookAt(place.opening.target);
    for (let i = 0; i < 2; i++) stage.render(1 / 60);
    return { place, time };
  };
  const free = (l: { place: Place }): void => {
    stage.clear();
    disposeLoaded(l, stage, () => false);
    stage.render(1 / 60);
  };
  const n = Number(params.get('cycles') ?? 0);
  const stats: Record<string, number> = {};
  if (n > 0) {
    // The first build uploads what stays for the life of the page (noise for the picture passes); count from after it.
    free(await build());
    const before = { g: memory.geometries, t: memory.textures };
    for (let i = 0; i < n; i++) {
      free(await build());
      stats.leftGeometries = Math.max(stats.leftGeometries ?? 0, memory.geometries - before.g);
      stats.leftTextures = Math.max(stats.leftTextures ?? 0, memory.textures - before.t);
    }
    stats.cycles = n;
  }
  const { place, time } = await build();
  const me = place.actors.find((a) => a.name === place.playerName)!;
  const nums = (key: string): number[] | null => {
    const v = (params.get(key) ?? '').split(',').map(Number);
    return v.length >= 2 && v.every(Number.isFinite) ? v : null;
  };
  const start = nums('from');
  if (start) me.person.place(start[0], start[1], 0);
  const [eye, at, walk] = [nums('eye'), nums('at'), nums('walk')];
  let yaw = place.view.yaw;
  let pitch = place.view.pitch;
  const head = new Vector3();
  let logic = 0;
  let motion = 'walk';
  return {
    update(dt, now) {
      const t0 = performance.now();
      const i = input.read(dt);
      yaw -= i.lookX;
      pitch = Math.min(Math.max(pitch + i.lookY, -0.3), 1.2);
      time.update(dt);
      const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
      const m = place.motionFor?.(me) ?? null;
      motion = m?.id ?? 'walk';
      const [dx, dz] = walk ? [walk[0], walk[1]] : [sin * i.moveY - cos * i.moveX, cos * i.moveY + sin * i.moveX];
      (m ?? me.walker).steer(dx, dz, i.hurry, dt);
      for (const a of place.actors) {
        a.hands.beforeBody(dt);
        a.person.update(dt);
        a.hands.afterBody(dt);
      }
      head.copy(me.person.position).y += 1.45;
      if (eye && at) {
        stage.camera.position.set(eye[0], eye[1], eye[2]);
        stage.camera.lookAt(at[0], at[1], at[2]);
      } else {
        const back = 4.2 * Math.cos(pitch);
        stage.camera.position.set(head.x - sin * back, head.y + 4.2 * Math.sin(pitch), head.z - cos * back);
        stage.camera.lookAt(head);
      }
      place.update(dt, now, stage.camera.position);
      logic = performance.now() - t0;
    },
    stats: () => ({
      ...stats, logicMs: +logic.toFixed(2), x: +me.person.position.x.toFixed(2), z: +me.person.position.z.toFixed(2), y: +me.person.position.y.toFixed(2),
      swimming: motion === 'swim' || motion === 'float' ? 1 : 0, skating: motion === 'skate' ? 1 : 0, people: place.open?.crowd?.census().length ?? 0,
    }),
  };
};

export default start;
