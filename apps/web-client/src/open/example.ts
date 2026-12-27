import { BoxGeometry, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from 'three';
import { CAR_COLOURS, TRAFFIC_KINDS } from '../drive/car-model';
import { graphFrom } from '../drive/lanes';
import { resetRoad } from '../drive/road-state';
import { traffic } from '../drive/traffic';
import { GroundSit } from '../motion/ground-sit';
import { IceBody } from '../motion/skate';
import type { Marks } from '../motion/types';
import { WaterBody } from '../motion/wade';
import type { Motion, Place, PlaceContext } from '../places/place';
import { sky, type SkyOptions } from '../places/town-sky';
import { HOURS } from '../places/town-sky-dome';
import { unloadLamps } from '../places/town-sky-lamps';
import { JOURNEYS, type BeatId, type Hour, type JourneyId } from '../play/beats';
import { STORY } from '../story/text';
import { sheetFrom } from '../ui/map-sheet';
import { Cart, Donkey, DONKEY, loadDonkey } from './animals';
import { openBuild, openPlace, type OpenPlan, type Stretch } from './build';
import { Wardrobe } from './clothing';
import { Crowd, type CrowdLink, type Pastime } from './crowd';
import { grove } from './plants';
import { reef } from './reef';
import { groundGeometry, Sand } from './sand';
import { benchSeats, SeatBook } from './seats';
import { signAtlas } from './signs';
import { Breath, iceMaterial, Snow, SnowFall } from './snow';
import { Trail, type Marker, type MarkKind } from './trail';
import type { Point, Road } from './types';
import { PALETTES, water } from './water';

/**
 * A small open place that uses every shared system once, as a real place would: the worked
 * example for `docs/journeys/api.md`, and something true to run the whole engine against
 * (`/?lab=example&kind=warm|cold`). It is not a place of the game.
 *
 * `warm`: a beach falling east into a sea with a patch of reef, palms, a donkey cart.
 * `cold`: snow on the ground and falling, breath, a rink to skate on, bare trees.
 * Both: sky and lamps, the trail map, a crowd with benches, a sign, a dressed player, cars.
 *
 * It stands in for the place of the journey named, with a stretch for each of its beats.
 */
export async function examplePlace(c: PlaceContext, journey: JourneyId, kind: 'warm' | 'cold'): Promise<Place> {
  const beats = JOURNEYS[journey].beats;
  const warm = kind === 'warm';

  // ---- 1. The plan: every coordinate and every function of position, before anything is built.
  const area = { x0: -60, x1: 60, z0: -60, z1: 60 };
  // Flat land at 1 m; in the warm one it falls to the east, under the sea from x = 30.
  const ground = (x: number, _z: number): number => (warm ? Math.max(-2.4, 1 - Math.max(0, x - 10) * 0.05) : 0);
  const street: Road = { id: 'shore', name: 'Shore Road', kind: 'street', points: [{ x: -55, z: -40 }, { x: 5, z: -40 }], width: 6, pavement: 1.5 };
  const onRoad = (x: number, z: number): boolean => Math.abs(z + 40) < 3 && x > -58 && x < 8;
  const rink = { x0: -30, x1: -10, z0: 10, z1: 40 };
  const onIce = (x: number, z: number): boolean => !warm && x > rink.x0 && x < rink.x1 && z > rink.z0 && z < rink.z1;
  const stretches: Partial<Record<BeatId, Stretch>> = {};
  beats.forEach((beat, i) => {
    stretches[beat.id] = {
      spawn: { x: -20 + i * 4, z: -20, yaw: 0 }, view: { yaw: 0.4, pitch: 0.16 },
      opening: { from: new Vector3(-40, 9, -50), to: new Vector3(-30, 5, -40), target: new Vector3(-10, 1.5, -10), fov: 46 },
      exit: { prompt: STORY[beat.id].next, at: new Vector3(-50, 2.2, -30), stand: { x: -49, z: -30, yaw: -Math.PI / 2 }, reach: 2 },
    };
  });
  const plan: OpenPlan = {
    id: beats[0].place, area, ground, onRoad, roads: [street],
    surface: (x, z) => (onIce(x, z) ? 'ice' : warm ? (ground(x, z) < 0.05 ? 'shallows' : 'sand') : 'snow'),
    parked: [{ id: 'van', x: -30, z: -36.2, yaw: Math.PI / 2 }],
    tour: [{ id: 'shore', x: -25, z: -25, yaw: 0.6 }, { id: 'water', x: 5, z: 10, yaw: Math.PI / 2 }],
    map: sheetFrom({
      name: 'Map of the example', area: { x0: -70, x1: 70, z0: -70, z1: 70 }, title: { text: 'Example', x: 0, z: 62 },
      washes: [{ shape: area, fill: '#3a342c', edge: '#e9dfcc55', texture: 'dots' }], roads: [street],
      where: { roads: [street], areas: [{ shape: rink, phrase: 'by the rink' }], nowhere: 'on the open ground' },
    }),
    playerName: JOURNEYS[journey].beats[0].place === 'siwa' ? 'omar' : 'noor', playerBody: 'teen', stretches,
    look: { exposure: 1, bloom: 0.4, vignette: 0.3 }, far: 600, seed: 3,
  };

  // ---- 2. The build context. Everything the scene sweep cannot find goes into `b.own`.
  const b = openBuild(c, plan);
  const { own, scene, fixed } = b;
  const quality = (): typeof c.stage.quality => c.stage.quality;

  // ---- 3. Ground that keeps marks: one trail map, read by the sand, snow and ice materials.
  const trail = new Trail(c.stage.renderer, own, { size: 64 });
  const sand = new Sand(trail);
  const snow = new Snow({ stage: c.stage, own }, trail);
  const land = new Mesh(groundGeometry(ground, warm ? { ...area, x1: 34 } : area, 1), warm ? sand.material({ kind: 'beach', wetLine: 0.25 }) : snow.material({ dirt: 0.1, prints: 0.06 }));
  land.receiveShadow = true;
  // Not into `fixed`: the tiling would merge it with other things of the same material, and it is one big sheet anyway.
  scene.add(land);
  if (!warm) {
    const ice = new Mesh(new PlaneGeometry(rink.x1 - rink.x0, rink.z1 - rink.z0).rotateX(-Math.PI / 2), iceMaterial({ trail, worn: 0.4 }));
    ice.position.set((rink.x0 + rink.x1) / 2, 0.02, (rink.z0 + rink.z1) / 2);
    ice.receiveShadow = true;
    scene.add(ice);
  }

  // ---- 4. Water, and what lives in it. The sea draws its own bed from `depth`.
  const sea = warm ? water({
    mode: 'sea', level: 0, depth: (x, z) => -ground(x, z), area: { x0: 26, x1: 60, z0: -60, z1: 60 }, palette: PALETTES.reef,
    swell: { height: 0.25, length: 22, toward: [-1, 0.2] }, alwaysSwim: (x) => x > 52, own, quality,
    bed: { material: await c.kit.surface('sand_03', { size: 2.2, color: 0xffe2ae, grey: true, env: 0.2 }), cell: 1 },
  }) : null;
  if (sea) scene.add(sea.group);
  const life = sea ? reef({
    water: sea, bed: ground, cover: (x) => (x > 50 ? 0.8 : 0), area: { x0: 48, x1: 60, z0: -20, z1: 20 },
    heads: 40, rock: 80, clams: 3, anemone: { x: 54, z: 0 }, ray: { x: 50, z: 6 }, turtle: null, seed: 3, own, quality,
  }) : null;
  if (life) scene.add(life.group);

  // ---- 5. Things that stand: plants, a sign, benches, a lamp. Small fixed pieces go into `b.fixed`.
  const trees = grove(warm
    ? [-40, -28, -16].map((x, i) => ({ kind: 'date-palm' as const, x, y: ground(x, 30), z: 30 + i * 3, seed: i }))
    : [-45, -38, 0, 12].map((x, i) => ({ kind: (i % 2 ? 'birch' : 'lime') as 'birch' | 'lime', x, y: 0, z: 46 + (i % 2) * 4, seed: i })), own, { near: 55 });
  scene.add(trees.object);
  const signs = signAtlas(warm ? 'redsea' : 'stockholm', own);
  const board = signs.board(signs.layout.signs[0].spec.id, { posts: 1.4 });
  board.position.set(-12, ground(-12, -30), -30);
  scene.add(board);
  const benches = [{ id: 'b1', x: -30, z: -8, yaw: 0 }, { id: 'b2', x: -6, z: -8, yaw: 0 }];
  const seats = new SeatBook(benches.flatMap((s) => benchSeats(s, ground)));
  const wood = own.add(new MeshStandardMaterial({ color: 0x7b5a3c, roughness: 0.7 }));
  for (const s of benches) {
    const plank = new Mesh(new BoxGeometry(1.7, 0.06, 0.45), wood);
    plank.position.set(s.x, ground(s.x, s.z) + 0.42, s.z);
    plank.castShadow = true;
    fixed.add(plank);
    b.world.box(`bench-${s.id}`, s.x, s.z, 1.7, 0.45, { yaw: s.yaw, y1: 0.5 });
  }
  // A lamp is light only: the sky gathers `b.lamps` into the grid every material reads.
  b.lamps.push({ at: new Vector3(-18, ground(-18, -12) + 4, -12), color: 0xffcf8a, power: 9, reach: 16 });

  // ---- 6. The sky and its lights, one look per stretch, keyed by beat id.
  const hours: Hour[] = ['golden', 'night', 'late'];
  const looks = Object.fromEntries(beats.map((x, i) => [x.id, HOURS[hours[i % 3]]])) as SkyOptions<BeatId>['looks'];
  const above = sky(b, {
    looks,
    lamplight: Object.fromEntries(beats.map((x, i) => [x.id, i % 3 ? { on: 1.2, wet: 0.2 } : { on: 0, wet: 0 }])) as SkyOptions<BeatId>['lamplight'],
    glow: Object.fromEntries(beats.map((x, i) => [x.id, i % 3 ? 1 : 0])) as SkyOptions<BeatId>['glow'],
    slot: Object.fromEntries(beats.map((x, i) => [x.id, hours[i % 3]])) as SkyOptions<BeatId>['slot'],
    area, eye: [0, 20, 0], shadowReach: 40,
  });

  // ---- 7. People: a crowd on a small network, sitting only where the seat book lets them.
  const nodes: Point[] = [{ x: -45, z: -12 }, { x: -20, z: -12 }, { x: 0, z: -12 }, { x: 0, z: 20 }, { x: -45, z: 20 }];
  const links: CrowdLink[] = [{ a: 0, b: 1 }, { a: 1, b: 2 }, { a: 2, b: 3 }, { a: 3, b: 4 }, { a: 4, b: 0 }];
  const pastimes: Pastime[] = [
    ...seats.all.map((s) => ({ kind: 'sit' as const, x: s.x, z: s.z, yaw: s.yaw, seat: s.id })),
    { kind: 'talk', x: -10, z: 4, yaw: 0 }, { kind: 'view', x: 2, z: 12, yaw: Math.PI / 2 },
  ];
  const wardrobe = new Wardrobe(c.kit, own);
  const crowd = await Crowd.load({ cast: c.cast, scene, camera: c.stage.camera }, {
    network: { nodes, links }, pastimes, bodies: ['town_a', 'town_b', 'tourist', 'elder', 'volunteer', 'fisher'],
    count: Object.fromEntries(beats.map((x) => [x.id, 4])), seed: 7, ground, onRoad, seats,
    free: (x, z, r) => b.world.isFree(x, z, r),
    // Clothes for the place, on as soon as they are made; the body walks meanwhile.
    dress: (person, seed) => { if (!warm) void wardrobe.dress(person, { wear: seed % 2 ? ['coat', 'beanie'] : ['puffer', 'scarf'] }); },
  });
  own.add(crowd);

  // ---- 8. Roads: cars on a graph, with their own table of who is out in which stretch.
  const end = (id: string, x: number): { id: string; x: number; z: number; lights: boolean } => ({ id, x, z: -40, lights: false });
  const cars = await traffic(b, {
    graph: graphFrom({
      nodes: [end('west', -55), end('east', 5)],
      edges: [
        { id: 'shore', a: 'west', b: 'east', points: [{ x: -55, z: -40 }, { x: 5, z: -40 }], top: 8 },
        { id: 'back', a: 'east', b: 'west', points: [{ x: 5, z: -40 }, { x: 5, z: -54 }, { x: -55, z: -54 }, { x: -55, z: -40 }], top: 8 },
      ],
      ring: ['shore', 'back'],
    }),
    parked: plan.parked.map((p) => ({ ...p, kind: 'van' })), ground,
    byBeat: Object.fromEntries(beats.map((x, i) => [x.id, { cars: 1, ring: 1, seed: 5 + i, lights: i % 3 > 0 }])),
    kinds: TRAFFIC_KINDS, colours: CAR_COLOURS, crowd, player: plan.playerBody ?? plan.playerName,
  });

  // ---- 9. An animal with work to do (warm only): the caller moves it, it finds its own feet.
  let donkey: Donkey | null = null;
  let cart: Cart | null = null;
  if (warm) {
    const model = own.add(await loadDonkey());
    donkey = own.add(new Donkey(model, { seed: 1 }));
    donkey.ground = ground;
    donkey.place(-50, 8, Math.PI / 2);
    cart = own.add(new Cart());
    cart.ground = ground;
    cart.hitchTo(donkey);
    scene.add(donkey.object, cart.object);
  }

  // ---- 10. Weather (cold only).
  const fall = warm ? null : new SnowFall({ stage: c.stage, own }, snow);
  const breath = warm ? null : new Breath({ stage: c.stage, own });
  if (fall && breath) { fall.amount = 0.5; scene.add(fall.object, breath.object); }
  // Snow lies only where the sky can see: one picture from above, after the scenery is in.
  if (!warm) snow.mask(scene, [fixed], area);

  // ---- 11. Assemble. The player exists from here on; swimming and skating hang on them.
  let swims: WaterBody | null = null;
  let skates: IceBody | null = null;
  let sits: GroundSit | null = null;
  let motion: Motion | null = null;
  const place = await openPlace(b, {
    crowd,
    motionFor: (who) => (who.name === plan.playerName ? motion : null),
    muffle: () => (sea?.view.under ? 1 : 0),
    lists: () => (life ? [{ title: 'Seen on the reef', rows: life.seen() }] : []),
    seats: () => seats.all.filter((s) => seats.who(s.id)).map((s) => s.id),
    // Called once inside `openPlace` too, before it returns: use only what exists by then.
    begin: (beat, stretch) => {
      above.set(beat.id);
      crowd.begin(beat.id, new Vector3(stretch.spawn.x, 0, stretch.spawn.z));
      cars.begin(beat);
    },
    update: (dt, now, camera, focus) => {
      // Motion first: it decides what carries the body this frame.
      motion = swims?.update(dt) ?? skates?.update(dt) ?? null;
      sits?.update(dt);
      above.update(dt, now, camera, focus);
      crowd.update(dt, now, camera, focus);
      cars.update(dt, now, camera);
      if (donkey && cart) {
        // Back and forth along the top of the beach at a walk.
        const to = Math.floor(now / 40) % 2 === 0 ? 1 : -1;
        donkey.yaw = to * Math.PI / 2;
        donkey.position.x = Math.min(Math.max(donkey.position.x + to * DONKEY.walk * dt, -50), 0);
        donkey.update(dt);
        cart.update(dt);
      }
      trail.watch([me.person as Marker, ...crowd.census().map((p) => p.person as Marker)], focus);
      trail.update(focus);
      trees.update(camera);
      sea?.update(dt, now, camera);
      life?.update(dt, now, c.stage.camera, swims?.motion ? me.person.position : null, sea?.view.under ?? false);
      snow.setQuality(c.stage.quality);
      fall?.update(now, camera);
      breath?.update(dt, now, camera, [me.person, ...crowd.census().map((p) => p.person)]);
    },
    reset: () => {
      swims?.release();
      skates?.release();
      sits?.release();
      motion = null;
      crowd.reset(me.person.position);
      cars.reset();
    },
    // Module-wide things go back first; `own` is emptied after this returns.
    dispose: () => { above.dispose(); unloadLamps(); resetRoad(); },
  });
  const me = place.actors[0];
  // What a motion leaves behind goes into the same trail map the feet mark.
  const kinds: Record<Parameters<Marks>[2], MarkKind> = { blade: 'blade', scrape: 'blade', fall: 'foot', sit: 'foot' };
  const marks: Marks = (x, z, k, dir) => trail.stamp(x, z, kinds[k], dir);
  if (sea) swims = new WaterBody(me, sea);
  else skates = new IceBody(me, { onIce, boards: b.world }, { marks });
  sits = new GroundSit(me.person, ground, marks);
  await wardrobe.dress(me.person, { wear: warm ? ['swim-tunic', 'leggings'] : ['coat', 'scarf', 'beanie', 'mittens'] });
  return place;
}
