import { Vector3 } from 'three';
import { Owned } from '../open/dispose';
import type { LabStart } from '../open/lab';
import { BUILDERS } from '../places';
import type { PlaceId } from '../places/place';
import { JOURNEYS, type Beat } from '../play/beats';
import { Timeline } from '../play/timeline';

/**
 * Walk about in one place without the game round it: `/?lab=place&id=siwa&beat=siwa-night`.
 * W A S D walk, Shift hurries, the mouse or the arrow keys turn the camera. No stories, no
 * journal, no vehicles: only the place, its own people and its `motionFor`.
 */
const start: LabStart = async ({ stage, kit, cast, input, params, own }) => {
  const id = (params.get('id') ?? 'redsea') as PlaceId;
  const beats: Beat[] = Object.values(JOURNEYS).flatMap((j) => j.beats).filter((b) => b.place === id);
  const beat = beats.find((b) => b.id === params.get('beat')) ?? beats[0];
  if (!BUILDERS[id] || !beat) throw new Error(`No place "${id}" with a beat to begin`);
  const time = new Timeline();
  const placeOwn = own.add(new Owned());
  const place = await BUILDERS[id]({ kit, cast, time, stage, own: placeOwn });
  place.begin?.(beat);
  place.update(0, 0, stage.camera.position);
  stage.show(place.scene, place.look, place.far);
  const me = place.actors.find((a) => a.name === place.playerName)!;
  let yaw = place.view.yaw;
  let pitch = place.view.pitch;
  const head = new Vector3();
  let logic = 0;
  return {
    update(dt, now) {
      const t0 = performance.now();
      const i = input.read(dt);
      yaw -= i.lookX;
      pitch = Math.min(Math.max(pitch + i.lookY, -0.3), 1.2);
      time.update(dt);
      const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
      const motion = place.motionFor?.(me) ?? null;
      (motion ?? me.walker).steer(sin * i.moveY - cos * i.moveX, cos * i.moveY + sin * i.moveX, i.hurry, dt);
      for (const a of place.actors) {
        if (a !== me && !a.manual) a.walker.follow(dt);
        a.hands.beforeBody(dt);
        a.person.update(dt);
        a.hands.afterBody(dt);
      }
      head.copy(me.person.position).y += 1.45;
      const back = 4.2 * Math.cos(pitch);
      stage.camera.position.set(head.x - sin * back, head.y + 4.2 * Math.sin(pitch), head.z - cos * back);
      stage.camera.lookAt(head);
      place.update(dt, now, stage.camera.position);
      logic = performance.now() - t0;
    },
    stats: () => ({ logicMs: +logic.toFixed(2), actors: place.actors.length }),
  };
};

export default start;
