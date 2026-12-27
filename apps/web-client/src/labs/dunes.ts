import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { labCamera, type LabStart } from '../open/lab';
import { beach, duneGeometry, dunes, groundGeometry, MARSA_SADAF_BEACH, Plumes, Sand, SIWA_DUNES, Streamers } from '../open/sand';
import { Trail, type Marker } from '../open/trail';
import type { Rect } from '../open/types';
import { churn, labWalker, labWorld, owned, plainify } from './snow';

/**
 * Dunes lab: `/?lab=dunes&hour=golden|noon|night|late`. Siwa's sand sea as the design draws it
 * (ridges NNW to SSE, 12 and 32 degree faces, the big dune's pad at (36, 178)), the sand
 * material, streamers off the crests, a pick-up stand-in driving a loop over the big dune
 * with its ruts and plumes, and someone walking on the pad. `&beach=1` shows Marsa Sadaf's
 * beach instead. `&salt=1` lays a salt flat's crust on the floor below the dunes (x -70..10,
 * z 70..124) and looks over it. `&churn=20` builds and frees the sand twenty times first.
 */
const AREA: Rect = { x0: -200, x1: 200, z0: 60, z1: 320 };

const start: LabStart = async (c) => {
  const onBeach = c.params.get('beach') === '1';
  const salted = !onBeach && c.params.get('salt') === '1';
  const field = dunes(SIWA_DUNES);
  const height = onBeach ? beach(MARSA_SADAF_BEACH) : field.height;
  // The Siwa afternoon sun, low in the west-south-west.
  const w = labWorld(c, { area: onBeach ? { x0: 0, x1: 200, z0: 40, z1: 200 } : AREA, light: onBeach ? [-0.67, 0.31, 0.67] : [-0.82, 0.16, 0.55], reach: 70, night: onBeach ? 0.5 : 0.6 });
  const trail = new Trail(c.stage.renderer, c.own, { size: Number(c.params.get('trail') ?? 192) });
  const sand = new Sand(trail, field.wind, { kit: c.kit });
  await sand.ready;
  const fixed = new Group();
  w.scene.add(fixed);

  if (onBeach) {
    const g = groundGeometry(height, { x0: 20, x1: 200, z0: 40, z1: 200 }, 0.5);
    const m = new Mesh(g, sand.material({ kind: 'beach', wetLine: 0.25 }));
    m.receiveShadow = true;
    fixed.add(m);
    const sea = new Mesh(new BoxGeometry(200, 0.02, 200), new MeshStandardMaterial({ color: 0x2a8a9a, roughness: 0.08, transparent: true, opacity: 0.75 }));
    sea.position.set(190, -0.01, 120);
    w.scene.add(sea);
  } else {
    const ground = new Mesh(duneGeometry(field, AREA, 1.25), sand.material({ kind: 'dune' }));
    ground.receiveShadow = true;
    ground.castShadow = true;
    fixed.add(ground);
  }
  if (salted) {
    const pan: Rect = { x0: -70, x1: 10, z0: 70, z1: 124 };
    const m = new Mesh(groundGeometry((x, z) => height(x, z) + 0.03, pan, 0.5), sand.material({ kind: 'salt' }));
    m.receiveShadow = true;
    fixed.add(m);
  }
  const streamers = onBeach ? null : new Streamers(c, field.crests(AREA, 2.5, 4), { wind: field.wind });
  if (streamers) w.scene.add(streamers.object);
  const plumes = new Plumes(c);
  plumes.wind.set(field.wind.x, field.wind.z);
  w.scene.add(plumes.object);

  // The pick-up: a white box on four wheels, driven round a loop up the wind side to the pad and back down.
  const truck = new Group();
  const paint = new MeshStandardMaterial({ color: 0xe9e6df, roughness: 0.45 });
  const body = new Mesh(new BoxGeometry(1.85, 1.1, 4.7), paint);
  body.position.y = 1.05;
  const cab = new Mesh(new BoxGeometry(1.75, 0.75, 1.9), paint);
  cab.position.set(0, 1.95, 0.45);
  const tyre = new MeshStandardMaterial({ color: 0x1c1b1a, roughness: 0.9 });
  const wheels = [[-0.85, 1.45], [0.85, 1.45], [-0.85, -1.45], [0.85, -1.45]].map(([x, z]) => {
    const m = new Mesh(new CylinderGeometry(0.4, 0.4, 0.3, 16).rotateZ(Math.PI / 2), tyre);
    m.position.set(x, 0.4, z);
    return m;
  });
  for (const m of [body, cab, ...wheels]) { m.castShadow = true; truck.add(m); }
  w.scene.add(truck);
  const loop: [number, number][] = onBeach ? [[60, 90], [80, 130], [70, 170], [50, 120]] : [[-40, 205], [-5, 196], [26, 183], [33, 179], [30, 172], [8, 168], [-30, 175], [-55, 190]];
  const lengths = loop.map((p, i) => Math.hypot(loop[(i + 1) % loop.length][0] - p[0], loop[(i + 1) % loop.length][1] - p[1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  const at = (s: number): { x: number; z: number; yaw: number } => {
    let d = ((s % total) + total) % total;
    for (let i = 0; i < loop.length; i++) {
      if (d <= lengths[i]) {
        const [x0, z0] = loop[i];
        const [x1, z1] = loop[(i + 1) % loop.length];
        const t = d / lengths[i];
        return { x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, yaw: Math.atan2(x1 - x0, z1 - z0) };
      }
      d -= lengths[i];
    }
    return { x: loop[0][0], z: loop[0][1], yaw: 0 };
  };
  const walker = await labWalker(c, 'mara', onBeach ? [[70, 80], [84, 100], [72, 118], [62, 98]] : [[30, 176], [40, 174], [41, 182], [32, 183]], height, AREA);
  w.scene.add(walker.who.person.object);

  const plain = c.params.get('plain') === '1';
  if (plain) plainify(w.scene, ['sand:'], [streamers?.object, plumes.object]);
  w.finish();
  // `&stand=x,z` puts the eye where someone standing there would have it.
  const stand = (c.params.get('stand') ?? '').split(',').map(Number);
  const eye: [number, number, number] = stand.length === 2 && stand.every(Number.isFinite) ? [stand[0], height(stand[0], stand[1]) + 1.7, stand[1]] : onBeach ? [64, 3, 70] : salted ? [-20, 2, 80] : [48, 25, 172];
  if (stand.length === 2) c.params.delete('eye');
  const fly = labCamera(c, eye, onBeach ? [90, 0, 110] : salted ? [-30, 0, 100] : [-60, 8, 205]);
  const churned = c.params.get('churn') ? churn(c, Number(c.params.get('churn')), (own, s) => {
    const t = new Trail(c.stage.renderer, own, { size: 192 });
    const sd = new Sand(t, field.wind);
    const st = new Streamers({ stage: c.stage, own }, field.crests(AREA, 2.5, 4), { wind: field.wind });
    const pl = new Plumes({ stage: c.stage, own });
    t.update(new Vector3(30, 0, 180));
    s.add(st.object, pl.object, owned(own, new Mesh(duneGeometry(field, { x0: 0, x1: 40, z0: 160, z1: 200 }, 2), sd.material({ kind: 'dune' }))));
  }) : {};

  let s = 0;
  const wheel = new Vector3();
  const focus = new Vector3();
  let ms = 0;
  return {
    update(dt, now) {
      fly(dt);
      const speed = onBeach ? 4 : 7;
      s += speed * dt;
      const p = at(s);
      const front = height(p.x + Math.sin(p.yaw) * 1.45, p.z + Math.cos(p.yaw) * 1.45);
      const back = height(p.x - Math.sin(p.yaw) * 1.45, p.z - Math.cos(p.yaw) * 1.45);
      truck.position.set(p.x, (front + back) / 2, p.z);
      truck.rotation.set(0, 0, 0);
      truck.rotateY(p.yaw);
      truck.rotateX(-Math.atan2(front - back, 2.9));
      const climb = Math.max(0, (front - back) / 2.9);
      truck.updateMatrixWorld();
      for (let i = 0; i < wheels.length; i++) {
        wheel.set(0, -0.38, 0).applyMatrix4(wheels[i].matrixWorld);
        trail.drag(`wheel${i}`, wheel.x, wheel.z, 'wheel');
        // Rear wheels dig on a climb; any wheel throws a little at speed on soft sand.
        if (i >= 2) plumes.emit(wheel.x, wheel.y, wheel.z, Math.sin(p.yaw) * speed, Math.cos(p.yaw) * speed, Math.min(1, 0.25 + climb * 3), dt);
      }
      walker.update(dt);
      const t0 = performance.now();
      if (!plain) {
        trail.watch([walker.who.person as Marker], walker.who.person.position);
        trail.update(focus.set(p.x, 0, p.z));
      }
      ms = performance.now() - t0;
      plumes.update(dt);
      streamers?.update(now, 1);
      sand.uniforms.uSandGlint.value = w.hour === 'golden' ? 1 : 0.15;
      w.update(now, c.stage.camera.position, walker.who.person.position);
    },
    stats: () => ({ trailMs: +ms.toFixed(3), stamps: trail.drawn, streamers: streamers?.count ?? 0, plumes: plumes.alive, ...churned }),
  };
};

export default start;
