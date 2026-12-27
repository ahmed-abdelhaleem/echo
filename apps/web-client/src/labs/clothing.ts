import { Matrix4, Mesh, PlaneGeometry, Scene, Vector3 } from 'three';
import type { Person } from '../character/person';
import { GARMENTS, pokeThrough, Wardrobe, type Dressed, type Garment } from '../open/clothing';
import { crowd, outfit, OUTFITS, type CrowdPlace, type Look } from '../open/clothing-outfits';
import type { LabStart } from '../open/lab';
import { labCamera } from '../open/lab';
import { plainSky } from '../open/stub';
import { SkateMotion } from '../motion/skate';
import { SwimMotion } from '../motion/swim';
import type { Ice, Water } from '../motion/types';
import { styleOf } from '../play/cast';
import { Walker } from '../play/walker';
import { CollisionWorld } from '../world/collision';
import { plain } from '../world/kit';

/**
 * Dressed people, side by side.
 *
 * - `?lab=clothing&crowd=stockholm&seed=3&n=8`: a line-up of a place's crowd (redsea, siwa, stockholm).
 * - `&who=saga,marta,sune`: named people (`outfit(name)`); `who=all&from=0&n=8` pages through every name.
 * - `&bodies=mara,teen&wear=coat+scarf`: one outfit on several bodies; `wear=none` shows them as they come.
 * - `pose`: stand, walk, run, sit, crouch, reach, wave, skate, swim. `turn`: 0 front, 1 left side, 2 back, 3 right side.
 * - `view=game` looks from where the game's camera does (behind and above, 5 m); `eye` and `at` place it by hand.
 * - `plain=1` leaves everybody undressed, to compare cost.
 * - `stats()`: people, triangles added and hidden, the worst poke-through in millimetres.
 */
const start: LabStart = async ({ stage, kit, cast, input, params, own }) => {
  const scene = new Scene();
  const cold = params.get('crowd') === 'stockholm' || params.get('ground') === 'snow';
  plainSky(scene, cold ? { sky: 0xb9c6d2, sun: 0xfff1de, reach: 9, from: [6, 9, -7] } : { sky: 0xa9c4dc, sun: 0xfff0d6, reach: 9, from: [6, 9, -7] });
  const ground = new Mesh(own.add(new PlaneGeometry(60, 60).rotateX(-Math.PI / 2)), plain(cold ? 0xdde2e8 : 0xb7a98c, 0.95));
  ground.receiveShadow = true;
  scene.add(ground);
  const pose = params.get('pose') ?? 'stand';
  if (pose === 'swim') ground.position.y = -1.9;
  const n = Number(params.get('n') ?? 8);
  const from = Number(params.get('from') ?? 0);
  const wear = params.get('wear');
  const who = params.get('who');
  const place = params.get('crowd') as CrowdPlace | null;
  const looks: Look[] = wear
    ? (params.get('bodies') ?? 'mara,teen,volunteer').split(',').map((body) => ({ body, wear: wear.split(/[+ ]/).filter((g): g is Garment => (GARMENTS as readonly string[]).includes(g)) }))
    : who ? (who === 'all' ? OUTFITS.slice(from, from + n) : who.split(',')).map((name) => outfit(name))
      : crowd(place ?? 'stockholm', Number(params.get('seed') ?? 1), n);
  const wardrobe = new Wardrobe(kit, own);
  const turn = Number(params.get('turn') ?? 0);
  const people: { person: Person; dressed: Dressed | null; look: Look; move?: (dt: number) => void }[] = [];
  const gap = Number(params.get('gap') ?? 0.85);
  const world = new CollisionWorld({ x0: -60, x1: 60, z0: -60, z1: 60 });
  const rink: Ice = { onIce: () => true, boards: { resolve: () => {} } };
  const clock = { now: 0 };
  const water: Water = { surfaceY: () => 0, depthAt: () => 1.9 };
  const built = performance.now();
  let i = 0;
  for (const look of looks) {
    const person = await cast.person(look.body);
    const x = (i - (looks.length - 1) / 2) * gap;
    person.place(x, 0, Math.PI - (turn * Math.PI) / 2);
    scene.add(person.object);
    const dressed = params.get('plain') ? null : wardrobe.dressNow(person, look);
    const style = styleOf(look.body);
    let move: ((dt: number) => void) | undefined;
    if (pose === 'walk') person.speed = 1.25;
    if (pose === 'run') person.speed = 3.4;
    if (pose === 'sit') person.seat = { hip: new Vector3(x, 0.5, 0), yaw: person.yaw, fade: 0.01 };
    if (pose === 'crouch') person.play(`${style}_crouch_idle`, { loop: true, fade: 0 });
    if (pose === 'wave') person.play(`${style}_wave_01`, { loop: true, fade: 0 });
    if (pose === 'reach') {
      // Both hands out low in front, as for something on a table.
      const fwd = new Vector3(Math.sin(person.yaw), 0, Math.cos(person.yaw));
      for (const [sd, s] of [['L', 1], ['R', -1]] as const) {
        const at = new Vector3(x, 0.85, 0).addScaledVector(fwd, 0.42).add(new Vector3(-fwd.z, 0, fwd.x).multiplyScalar(0.16 * s));
        person.arms[sd].palm.copy(new Matrix4().makeRotationY(person.yaw).setPosition(at));
        person.arms[sd].weight = 1;
      }
      person.lean = 0.35;
    }
    if (pose === 'skate' || pose === 'swim') {
      // Everybody sets off along +x, side on to the camera unless turned.
      const walker = new Walker(person, world);
      person.ground = () => (pose === 'swim' ? -1.9 : 0);
      person.place(0, (i - (looks.length - 1) / 2) * 1.6, Math.PI / 2 - (turn * Math.PI) / 2);
      const [dx, dz] = [Math.sin(person.yaw), Math.cos(person.yaw)];
      if (pose === 'skate') {
        const motion = new SkateMotion({ person, walker }, rink, { blade: dressed?.lift ?? 0 });
        motion.begin();
        motion.sure = 1;
        move = (dt) => motion.steer(dx, dz, false, dt);
      } else {
        const motion = new SwimMotion({ person, walker }, water, { clock: () => clock.now });
        person.speed = 0.9;
        motion.begin();
        move = (dt) => motion.steer(dx, dz, false, dt);
      }
    }
    // The feet are planted from the bones' world matrices on the first update: bring them to where the body now stands,
    // or the feet stay near the middle of the line-up and every body leans or sits toward it.
    person.object.updateMatrixWorld(true);
    person.feet.reset();
    people.push({ person, dressed, look, move });
    i++;
  }
  const buildMs = performance.now() - built;
  Object.assign(window, { clothingLab: { people, wardrobe } });
  stage.show(scene, { exposure: 1, bloom: 0.2, vignette: 0.2 }, 80);
  stage.sky(scene, [0, 3, 0]);
  const width = (looks.length - 1) * gap;
  const back = Math.max(2.5, width * 0.62 + 1.2);
  const game = params.get('view') === 'game';
  const fly = labCamera({ stage, input, params }, game ? [0, 2.9, -5] : [0, 1.25, -back], game ? [0, 1.1, 0] : [0, 1.0, 0]);
  const moving = pose === 'skate' || pose === 'swim';
  const eye = new Vector3();
  const centre = new Vector3();
  let worst = 0;
  let pokes = 0;
  let frames = 0;
  return {
    update(dt) {
      // A long first frame (the page loading, a hidden tab) throws planted feet out and the body leans after them.
      dt = Math.min(dt, 1 / 20);
      clock.now += dt;
      for (const p of people) { p.move?.(dt); p.person.update(dt); }
      fly(dt);
      if (moving) {
        // Keep up with them.
        centre.set(0, 0, 0);
        for (const p of people) centre.add(p.person.position);
        centre.divideScalar(people.length);
        const d = Number(params.get('dist') ?? 2.5 + people.length * 0.9);
        eye.set(centre.x + (game ? -d * 0.8 : 0), pose === 'swim' ? (game ? 2.2 : 0.9) : game ? 2.6 : 1.2, centre.z - d * (game ? 0.6 : 1));
        stage.camera.position.copy(eye);
        stage.camera.lookAt(centre.x, pose === 'swim' ? 0 : 0.95, centre.z);
      }
      if (++frames === 40 || frames % 300 === 0) {
        worst = 0;
        pokes = 0;
        for (const p of people) {
          if (!p.dressed) continue;
          const r = pokeThrough(p.person, p.dressed);
          worst = Math.max(worst, r.worst);
          pokes += r.count;
        }
      }
    },
    stats: () => {
      let added = 0;
      let hidden = 0;
      for (const p of people) if (p.dressed) { const c = wardrobe.cost(p.person, p.look); added += c.added; hidden += c.hidden; }
      // Each dressed body against the same body plain: triangles, and meshes (one draw call each, two with a shadow).
      let worstRatio = 0;
      let sumRatio = 0;
      let extraMeshes = 0;
      for (const p of people) {
        if (!p.dressed) continue;
        let now = 0;
        p.person.object.traverse((o) => { const m = o as Mesh; if (m.isMesh && m.visible) now += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3; });
        const c = wardrobe.cost(p.person, p.look);
        const ratio = now / (now - c.added + c.hidden);
        worstRatio = Math.max(worstRatio, ratio);
        sumRatio += ratio;
        extraMeshes = Math.max(extraMeshes, p.dressed.pieces.length);
      }
      const dressed = people.filter((p) => p.dressed).length || 1;
      return { people: people.length, pokes, worstMm: Math.round(worst * 1000), added, hidden, worstRatio: +worstRatio.toFixed(2), meanRatio: +(sumRatio / dressed).toFixed(2), extraMeshes, buildMs: Math.round(buildMs) };
    },
  };
};

export default start;
