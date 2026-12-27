import { Color, Mesh, MeshStandardMaterial, PlaneGeometry, Scene, Vector3 } from 'three';
import type { LabStart } from '../open/lab';
import { plainSky } from '../open/stub';
import { bodyStats, frame, VIEWS, type View } from '../motion/film';

/** The fixed views; this lab has no chase camera to wear. */
type Fixed = Exclude<View, 'game'>;
import { GroundSit, type GroundPose } from '../motion/ground-sit';

/**
 * Sitting and lying on the ground on their own: `/?lab=sit`, on flat sand.
 *
 * `&mode=cross|legs-out|lie-back` chooses the pose, `&view=…` the camera, `&who=noor`. She sits
 * down at once, stays `&hold=` seconds (default 4) and gets up again; then it repeats.
 * `window.motionLab.view(name)` changes the view while it runs.
 */
const start: LabStart = async ({ stage, cast, params, own }) => {
  const pose = (params.get('mode') ?? 'cross') as GroundPose;
  const hold = Number(params.get('hold') ?? 4);
  let view = (params.get('view') ?? 'side') as Fixed;
  const person = await cast.person((params.get('who') ?? 'noor') as never);
  const scene = new Scene();
  plainSky(scene, { sky: 0xc9d6e2, sun: 0xfff0dc, reach: 20, from: [8, 14, 5] });
  const sand = new Mesh(own.add(new PlaneGeometry(80, 80).rotateX(-Math.PI / 2)), own.add(new MeshStandardMaterial({ color: new Color(0xd8c7a3), roughness: 0.95 })));
  sand.receiveShadow = true;
  scene.add(sand);
  person.ground = () => 0;
  scene.add(person.object);
  person.place(0, 0, 0);
  const sit = new GroundSit(person, () => 0);
  stage.show(scene, { exposure: 1, bloom: 0.2, vignette: 0.2 }, 120);
  const pivot = new Vector3();
  let now = 0;
  let since = 0;
  Object.assign(window, { motionLab: { view: (v: View): void => { if (VIEWS.includes(v) && v !== 'game') view = v; } } });
  return {
    update(dt) {
      now += dt;
      if (!sit.busy) { sit.sit(pose, 0); since = 0; }
      if (sit.state === 'sat') { since += dt; if (since > hold) sit.stand(); }
      sit.update(dt);
      person.update(dt);
      frame(stage.camera, view, person.bone('Bip01').getWorldPosition(pivot).setY(0.6), 0, 0);
    },
    stats: () => ({ ...bodyStats(person), sat: ['off', 'down', 'sat', 'up'].indexOf(sit.state), cycle: +now.toFixed(2) }),
  };
};

export default start;
