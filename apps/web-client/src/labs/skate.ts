import { Color, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, BoxGeometry, Scene, Vector3 } from 'three';
import type { Garment } from '../open/clothing';
import type { LabStart } from '../open/lab';
import { plainSky } from '../open/stub';
import { Walker } from '../play/walker';
import { CollisionWorld } from '../world/collision';
import { bodyStats, Filmer, type View } from '../motion/film';
import { SkateMotion } from '../motion/skate';
import type { Ice } from '../motion/types';

/**
 * Skating on its own: `/?lab=skate`. A 28 x 56 m rink with boards.
 *
 * `&mode=skate|hurry|unsure|turn|stop|glide|fall|start` chooses what she does (`glide` lets go
 * after 4 s, `stop` pulls back after 4 s, `start` is the first strokes from a standstill),
 * `&view=side|front|back|quarter|strip|game|…` where the camera is, `&who=noor`,
 * `&wear=coat+scarf+beanie+skates` (or `none`). `window.motionLab.view(name)` changes the view
 * while it runs. `stats()` gives the weight-bearing blades' sideways slip (the blade rule),
 * both knee angles in degrees and where the hips are across the path.
 */
const start: LabStart = async ({ stage, kit, cast, params, own }) => {
  const mode = params.get('mode') ?? 'skate';
  const person = await cast.person((params.get('who') ?? 'noor') as never);
  const scene = new Scene();
  plainSky(scene, { sky: 0xb9c6d4, sun: 0xfff2e2, reach: 34, from: [10, 18, 6] });
  const [hw, hd] = [14, 28];
  const ice = new Mesh(own.add(new PlaneGeometry(hw * 2, hd * 2).rotateX(-Math.PI / 2)), own.add(new MeshPhysicalMaterial({ color: new Color(0xdfe9f2), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 })));
  ice.receiveShadow = true;
  const snow = new Mesh(own.add(new PlaneGeometry(200, 200).rotateX(-Math.PI / 2)), own.add(new MeshStandardMaterial({ color: new Color(0xf2f4f7), roughness: 0.9 })));
  snow.position.y = -0.01;
  snow.receiveShadow = true;
  scene.add(ice, snow);
  const wood = own.add(new MeshStandardMaterial({ color: new Color(0x8a5a3a), roughness: 0.7 }));
  for (const [x, z, w, d] of [[0, -hd, hw * 2, 0.12], [0, hd, hw * 2, 0.12], [-hw, 0, 0.12, hd * 2], [hw, 0, 0.12, hd * 2]]) {
    const board = new Mesh(own.add(new BoxGeometry(w, 1.05, d)), wood);
    board.position.set(x, 0.52, z);
    board.castShadow = board.receiveShadow = true;
    scene.add(board);
  }
  // Short posts so the speed can be read against something.
  for (let z = -hd + 4; z < hd; z += 4) {
    const post = new Mesh(own.add(new BoxGeometry(0.08, 0.6, 0.08)), wood);
    post.position.set(-hw + 0.5, 0.3, z);
    scene.add(post);
  }

  // Clothes come in on their own, so a wardrobe that is being worked on does not stop the lab.
  const wear = (params.get('wear') ?? 'coat+scarf+beanie+skates').split(/[+ ]/) as (Garment | 'none')[];
  let blade = 0;
  let dressed = 0;
  if (wear[0] !== 'none') {
    try {
      const { GARMENTS, Wardrobe } = await import('../open/clothing');
      const d = await new Wardrobe(kit, own).dress(person, { wear: wear.filter((g): g is Garment => (GARMENTS as readonly string[]).includes(g)) });
      blade = d.lift;
      dressed = d.pieces.length;
    } catch (e) { console.warn(`skate lab: no clothes (${String(e).slice(0, 120)})`); }
  }

  const world = new CollisionWorld({ x0: -60, x1: 60, z0: -60, z1: 60 });
  const walker = new Walker(person, world);
  person.ground = () => 0;
  scene.add(person.object);
  const rink: Ice = {
    onIce: (x, z) => Math.abs(x) < hw && Math.abs(z) < hd,
    boards: { resolve: (p, r) => { p.x = Math.min(Math.max(p.x, -hw + r), hw - r); p.z = Math.min(Math.max(p.z, -hd + r), hd - r); } },
  };
  const motion = new SkateMotion({ person, walker }, rink, { blade });
  let now = 0;
  let frames = 0;
  // From the top, for a tool that wants the same film every time whatever ran before it took over.
  const restart = (): void => {
    motion.release();
    // Let her finish standing up where she was before she is moved, or the body is still on its way out of the old carriage.
    person.update(1);
    person.place(mode === 'turn' ? 5 : 0, mode === 'fall' ? hd - 5.5 : mode === 'turn' ? -6 : -hd + 3, 0);
    person.update(1 / 60);
    motion.begin();
    // `fall` comes in fast, a second from the boards.
    if (mode === 'fall') motion.speed = 4.6;
    motion.sure = mode === 'unsure' ? 0 : 1;
    now = 0;
    frames = 0;
  };
  restart();
  stage.show(scene, { exposure: 1, bloom: 0.3, vignette: 0.2 }, 200);
  const pivot = new Vector3();
  const prev = { L: new Vector3(), R: new Vector3() };
  let slip = 0;
  const filmer = new Filmer(stage.camera, world, params.get('view'));
  Object.assign(window, { motionLab: { view: (v: View): void => filmer.set(v), restart, get phase(): number { return motion.phase; } } });
  let gone = 0;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const knee = (side: 'L' | 'R'): number => {
    person.bone(`Bip01_${side}_Thigh`).getWorldPosition(a);
    person.bone(`Bip01_${side}_Calf`).getWorldPosition(b);
    person.bone(`Bip01_${side}_Foot`).getWorldPosition(c);
    return Math.round((a.sub(b).angleTo(c.sub(b)) * 180) / Math.PI);
  };
  return {
    update(dt) {
      now += dt;
      if (mode === 'unsure') motion.sure = Math.min(motion.sure, 0.02);
      const h = motion.heading;
      // Straight on; `turn` holds the stick to her left so she circles; `stop` pulls back after 4 s;
      // `glide` lets go after 4 s; `fall` hurries her into the far boards.
      let dx = Math.sin(h);
      let dz = Math.cos(h);
      if (mode === 'turn' && now > 2.5) { dx = Math.sin(h + 0.9); dz = Math.cos(h + 0.9); }
      if (mode === 'stop' && now > 4) { dx = -Math.sin(h); dz = -Math.cos(h); }
      if (mode === 'glide' && now > 4) dx = dz = 0;
      if (mode === 'stop' && motion.speed < 0.1 && now > 4) dx = dz = 0;
      const before = motion.pelvis.z;
      motion.steer(dx, dz, mode === 'hurry' || mode === 'fall', dt);
      gone += Math.abs(motion.pelvis.z - before);
      person.update(dt);
      // The blade rule: a foot bearing weight moves only along its blade.
      for (const side of ['L', 'R'] as const) {
        const at = person.bone(`Bip01_${side}_Foot`).getWorldPosition(pivot);
        const bl = motion.blades[side];
        if (frames > 60 && bl.role !== 'air' && bl.role !== 'plough' && bl.time > 0.05 && motion.state === 'skate') {
          const across = Math.abs((at.x - prev[side].x) * Math.cos(bl.yaw) - (at.z - prev[side].z) * Math.sin(bl.yaw)) / dt;
          slip = Math.max(slip * 0.98, across);
        }
        prev[side].copy(at);
      }
      frames++;
      const hip = person.bone('Bip01').getWorldPosition(pivot);
      filmer.update(dt, person, hip.setY(0.86), motion.heading, motion, 0);
    },
    stats: () => ({
      ...bodyStats(person), dressed, speed: +motion.speed.toFixed(2), slipCm: +(slip * 100).toFixed(1), cycle: +now.toFixed(2), phase: +motion.phase.toFixed(2),
      kneeL: knee('L'), kneeR: knee('R'), effort: +motion.effort.toFixed(2),
      role: ['glide', 'push', 'air', 'plough'].indexOf(motion.blades.L.role) * 10 + ['glide', 'push', 'air', 'plough'].indexOf(motion.blades.R.role),
    }),
  };
};

export default start;
