import { Mesh, PlaneGeometry, Scene } from 'three';
import type { LabStart } from '../open/lab';
import { labCamera } from '../open/lab';
import { grove, PLANT_KINDS, plantSize, type PlantKind, type PlantSpot } from '../open/plants';
import { plainSky } from '../open/stub';
import { AIR } from '../places/town-sky-dome';
import { seeded } from '../world/models';
import { plain } from '../world/kit';
import { labWorld } from './snow';

/**
 * Trees and palms: `/?lab=plants&set=row` stands one of every kind in a row;
 * `set=oasis` plants some five hundred date palms with doums and olives among them, to see the
 * cards far off and time it; `kind=date-palm` one kind in a row of five variants.
 * `near=` moves the change from whole trees to cards, `mid=` from whole trees to their middle version. `wind=0` stops time for still pictures.
 * `hour=golden|noon|night|late` lights it as the ground labs do.
 * `stats()` gives how many are drawn whole and as cards.
 */
const start: LabStart = (c) => {
  const { stage, input, params, own } = c;
  // `hour=golden|noon|night|late`: the ground labs' sky and sun instead of the plain grey one, to
  // judge whole trees and cards in the light they will be seen in.
  const hour = params.get('hour');
  const world = hour ? labWorld(c, { area: { x0: -120, x1: 120, z0: -120, z1: 220 }, reach: 60, light: [-0.62, 0.2, 0.76] }) : null;
  const scene = world?.scene ?? new Scene();
  if (!world) plainSky(scene, { sky: 0xbfcad3, sun: 0xfff0dc, reach: 40, from: [30, 45, -20] });
  const ground = new Mesh(new PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2), plain(0xb3a083, 0.97));
  ground.receiveShadow = true;
  scene.add(ground);
  const set = params.get('set') ?? 'row';
  const kind = params.get('kind') as PlantKind | null;
  const spots: PlantSpot[] = [];
  if (kind && PLANT_KINDS.includes(kind)) {
    const gap = plantSize(kind).radius * 2.4;
    for (let i = 0; i < 5; i++) spots.push({ kind, x: (i - 2) * gap, y: 0, z: 0, seed: i, yaw: i * 1.3 });
  } else if (set === 'oasis') {
    const r = seeded(5);
    // Rows of date palms as in a Siwa garden, slightly irregular, with others between.
    for (let row = -12; row <= 12; row++) for (let col = -10; col <= 10; col++) {
      if (r() < 0.12) continue;
      const k: PlantKind = r() < 0.9 ? 'date-palm' : r() < 0.5 ? 'olive' : 'doum-palm';
      spots.push({ kind: k, x: col * 8 + (r() - 0.5) * 2.5, y: 0, z: 20 + row * 8 + (r() - 0.5) * 2.5, scale: 0.8 + r() * 0.35, seed: Math.floor(r() * 1000) });
    }
  } else {
    let x = -((PLANT_KINDS.length - 1) * 9) / 2;
    for (const k of PLANT_KINDS) { spots.push({ kind: k, x, y: 0, z: 0, seed: 1, yaw: 0.4 }); x += 9; }
  }
  const trees = grove(spots, own, { near: Number(params.get('near') ?? 55), mid: params.has('mid') ? Number(params.get('mid')) : undefined });
  scene.add(trees.object);
  if (world) world.finish();
  else {
    stage.show(scene, { exposure: 1, bloom: 0.15, vignette: 0.2 }, 1500);
    stage.sky(scene, [0, 10, 0]);
  }
  const fly = labCamera({ stage, input, params }, [0, 6, -38], [0, 6, 0]);
  const wind = params.get('wind') !== '0';
  return {
    update(dt, now) {
      fly(dt);
      world?.update(now, stage.camera.position, stage.camera.position);
      AIR.uTime.value = wind ? now : 0;
      trees.update(stage.camera.position);
    },
    stats: () => ({ trees: spots.length, near: trees.drawn.near, far: trees.drawn.far }),
  };
};

export default start;
