import { Color, DoubleSide, Fog, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, Scene, Vector3 } from 'three';
import type { Garment } from '../open/clothing';
import type { LabStart } from '../open/lab';
import { plainSky } from '../open/stub';
import { Walker } from '../play/walker';
import { CollisionWorld } from '../world/collision';
import { bodyStats, Filmer, type View } from '../motion/film';
import { FloatMotion, SwimMotion } from '../motion/swim';
import { WaterBody } from '../motion/wade';
import type { Water } from '../motion/types';

/**
 * Swimming, treading water, floating, wading and looking under, on their own: `/?lab=swim`.
 *
 * `&mode=swim|hurry|easy|tread|float|salt|under|wade|turn|stopgo` chooses what she does
 * (`stopgo`: swims 5 s, is left alone 8 s so she treads and lies back, then swims again),
 * `&view=side|front|back|close|top|under|left|quarter|strip|game` where the camera is,
 * `&who=noor`, `&wear=swim-tunic+leggings` (or `none`). `window.motionLab.view(name)` changes
 * the view while it runs, for tools that film contact sheets. `stats()` gives heights over
 * the water line in centimetres: pelvis, shoulders, mouth, ears, the higher hand, the lower foot.
 */
const start: LabStart = async ({ stage, kit, cast, params, own }) => {
  const mode = params.get('mode') ?? 'swim';
  const person = await cast.person((params.get('who') ?? 'noor') as never);
  const scene = new Scene();
  plainSky(scene, { sky: 0x9fc4d8, sun: 0xfff1dc, reach: 30, from: [12, 26, 8] });
  scene.fog = new Fog(0x9fc4d8, 60, 160);
  // A sandy bed shelving from the beach (z < 0) to 1.9 m deep, and the sea surface at 0.
  const shore = (z: number): number => Math.max(-1.9, Math.min(0.25, -z * 0.09));
  const bedGeo = new PlaneGeometry(80, 200, 40, 200).rotateX(-Math.PI / 2);
  const pos = bedGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, mode === 'wade' ? shore(pos.getZ(i)) : -1.9);
  bedGeo.computeVertexNormals();
  const bed = new Mesh(bedGeo, own.add(new MeshStandardMaterial({ color: new Color(0xd8c7a0), roughness: 0.95 })));
  bed.receiveShadow = true;
  own.add(bedGeo);
  const seaGeo = own.add(new PlaneGeometry(80, 200).rotateX(-Math.PI / 2));
  // Clear enough to see the stroke under it, dense enough that what is under reads as under.
  const sea = new Mesh(seaGeo, own.add(new MeshStandardMaterial({ color: new Color(0x3a9db0), transparent: true, opacity: 0.34, roughness: 0.1, metalness: 0, side: DoubleSide, depthWrite: false })));
  scene.add(bed, sea);

  // Clothes come in on their own, so a wardrobe that is being worked on does not stop the lab.
  const wear = (params.get('wear') ?? 'swim-tunic+leggings').split(/[+ ]/) as (Garment | 'none')[];
  let dressed = 0;
  if (wear[0] !== 'none') {
    try {
      const { GARMENTS, Wardrobe } = await import('../open/clothing');
      dressed = (await new Wardrobe(kit, own).dress(person, { wear: wear.filter((g): g is Garment => (GARMENTS as readonly string[]).includes(g)) })).pieces.length;
    } catch (e) { console.warn(`swim lab: no clothes (${String(e).slice(0, 120)})`); }
  }

  const world = new CollisionWorld({ x0: -40, x1: 40, z0: -100, z1: 100 });
  const walker = new Walker(person, world);
  const ground = mode === 'wade' ? (_x: number, z: number): number => shore(z) : (): number => -1.9;
  person.ground = ground;
  scene.add(person.object);
  // The head's own axes as she stands, to find her mouth and ears afterwards.
  person.place(0, 0, 0);
  person.update(1 / 60);
  const headRest = person.bone('Bip01_Head').getWorldQuaternion(new Quaternion()).invert();
  const onHead = (x: number, y: number, z: number): Vector3 => person.bone('Bip01_Head').localToWorld(new Vector3(x, y, z).applyQuaternion(headRest));

  const swell = (x: number, z: number, t: number): number => 0.03 * Math.sin(t * 1.3 + z * 0.35) + 0.015 * Math.sin(t * 2.1 + x * 0.6);
  let now = 0;
  const water: Water = { surfaceY: (x, z, t) => swell(x, z, t), depthAt: (x, z) => -ground(x, z) + swell(x, z, now) };
  const who = { person, walker };
  const motion = mode === 'salt' ? new FloatMotion(who, water, { clock: () => now }) : new SwimMotion(who, water, { clock: () => now });
  const body = mode === 'wade' ? new WaterBody(who, water, { clock: () => now }) : null;
  if (mode === 'wade') person.place(0, Number(params.get('from') ?? 4), 0);
  else {
    person.place(0, 0, 0);
    person.speed = mode === 'tread' || mode === 'float' || mode === 'salt' ? 0 : 0.9;
    motion.begin();
    if (mode === 'under') motion.lookUnder(true);
    if (mode === 'easy') motion.easy = true;
  }
  stage.show(scene, { exposure: 1, bloom: 0.3, vignette: 0.2 }, 200);
  const pivot = new Vector3();
  const filmer = new Filmer(stage.camera, world, params.get('view'), mode !== 'wade');
  // From the top, for a tool that wants the same film every time whatever ran before it took over.
  const restart = (): void => {
    if (mode === 'wade') return;
    motion.release();
    // Let her finish standing up where she was before she is moved, or the body is still on its way out of the old carriage.
    person.update(1);
    person.place(0, 0, 0);
    person.speed = mode === 'tread' || mode === 'float' || mode === 'salt' ? 0 : 0.9;
    motion.begin();
    if (mode === 'under') motion.lookUnder(true);
    now = 0;
  };
  Object.assign(window, { motionLab: { view: (v: View): void => filmer.set(v), restart, get phase(): number { return motion.phase; } } });
  const v = new Vector3();
  return {
    update(dt) {
      now += dt;
      const t = now;
      // Straight ahead, or a slow S for `turn`; `float` and `tread` are left alone.
      let steer = 1;
      if (mode === 'float' || mode === 'tread') steer = 0;
      if (mode === 'salt') steer = t > 6 ? 1 : 0;
      if (mode === 'stopgo') steer = t % 15 < 5 ? 1 : 0;
      if (mode === 'wade') steer = 0.45;
      const yaw = mode === 'turn' ? Math.sin(t * 0.4) * 1.2 : 0;
      const m = body ? body.update(dt) : motion;
      if (mode === 'under' && !motion.under) motion.lookUnder(true);
      if (mode === 'tread') Object.assign(motion, { trod: 0 });
      (m ?? walker).steer(Math.sin(yaw) * steer, Math.cos(yaw) * steer, mode === 'hurry', dt);
      person.update(dt);
      const hip = person.bone('Bip01').getWorldPosition(pivot);
      filmer.update(dt, person, hip.setY(mode === 'wade' ? hip.y : 0), person.yaw, m, 0);
    },
    stats: () => {
      const s = swell(person.position.x, person.position.z, now);
      const cm = (y: number): number => Math.round((y - s) * 100);
      const y = (n: string): number => person.bone(n).getWorldPosition(v).y;
      return {
        ...bodyStats(person), dressed, phase: +motion.phase.toFixed(3), speed: +motion.speed.toFixed(3), floating: +motion.floating.toFixed(2), upright: +motion.upright.toFixed(2),
        pelvisCm: cm(y('Bip01')), shoulderCm: cm(Math.max(y('Bip01_L_UpperArm'), y('Bip01_R_UpperArm'))), mouthCm: cm(onHead(0, 0.025, 0.085).y), earCm: cm(onHead(0.075, 0.06, 0).y),
        handCm: cm(Math.max(y('Bip01_L_Hand'), y('Bip01_R_Hand'))), footCm: cm(Math.min(y('Bip01_L_Foot'), y('Bip01_R_Foot'))), toeCm: cm(Math.max(y('Bip01_L_Toe0'), y('Bip01_R_Toe0'))),
      };
    },
  };
};

export default start;
