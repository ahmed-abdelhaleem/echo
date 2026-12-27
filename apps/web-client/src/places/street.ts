import {
  Box3, Color, FogExp2, Group, HemisphereLight, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, RepeatWrapping, Scene, SpotLight, Vector3,
} from 'three';
import { clamp, smooth } from '../character/clips';
import { WetGround } from '../render/wet-ground';
import { STREET } from '../story/text';
import { actor, freeze, palmAt } from '../world/build';
import { CollisionWorld } from '../world/collision';
import { at, plain, slab } from '../world/kit';
import { painted, seeded } from '../world/models';
import type { Hotspot, Place, PlaceBuilder, Stagecraft } from './place';
import { KERB, Passerby, Visitor } from './street-people';
import { bookRoom, HAND, interior, laundryRoom, markings, picture, shelter, shopfront, shutter, signals, SIGN, stopFlag } from './street-props';
import { FilmLight, type Spill } from './street-light';
import { rain } from './street-rain';
import { buildSet, FOG, groundAt, L, SHADOW_LAYER, strips } from './street-set';
import { BodyShadows } from './street-shade';
import { traffic } from './street-traffic';

export const buildStreet: PlaceBuilder = async ({ kit, cast, time, stage }) => {
  const scene = new Scene();
  scene.background = new Color(0x05070c);
  scene.fog = new FogExp2(FOG, 0.028);
  const fixed = new Group();
  scene.add(fixed);
  const world = new CollisionWorld({ x0: -20.4, x1: L.rail - 0.1, z0: -10.5, z1: 8.2 });
  const wet = new WetGround(stage.renderer, scene, 0);
  const set = await buildSet(kit, scene, fixed, world, wet);
  const r = seeded(31);

  // Noor's shelter faces the road; its route map looks east along the pavement.
  const stopA = await shelter(kit, { len: L.shelter.x1 - L.shelter.x0, depth: 1.4, map: true, stop: 'Harbor Street  A', bench: true });
  fixed.add(at(stopA.group, (L.shelter.x0 + L.shelter.x1) / 2, L.kerbH, L.shelter.z, Math.PI));
  const stopB = await shelter(kit, { len: L.farShelter.x1 - L.farShelter.x0, depth: 1.4, map: false, stop: 'Harbor Street  B', bench: true });
  fixed.add(at(stopB.group, (L.farShelter.x0 + L.farShelter.x1) / 2, L.kerbH, L.farShelter.z));
  stopB.light.removeFromParent();
  scene.updateMatrixWorld(true);
  const mapAt = stopA.group.localToWorld(stopA.map.clone());
  const route = stopA.route.map((p) => stopA.group.localToWorld(p.clone()));
  const corner = stopA.group.localToWorld(stopA.benchCorner.clone());
  const edges = [stopA, stopB].flatMap((s) => s.drips.map(([a, b]) => [s.group.localToWorld(a.clone()), s.group.localToWorld(b.clone())] as [Vector3, Vector3]));
  for (const [s, back] of [[stopA, 0.62], [stopB, -0.62]] as const) {
    const c = s.group.getWorldPosition(new Vector3());
    // The glass is frosted at eye height: the camera stays on the near side of it, never behind it.
    world.box(`shelter-back${back}`, c.x, c.z + back, 3.1, 0.16, { y1: 2.4, camera: true });
    for (const end of [-1, 1]) world.box(`shelter-end${back}${end}`, c.x + end * 1.5, c.z + back * 0.55, 0.12, 0.85, { y1: 2.4, camera: true });
    world.box(`bench${back}`, c.x + (back > 0 ? 0.75 : -0.75), c.z + back * 0.6, 1.15, 0.5, { y1: 0.5 });
  }
  fixed.add(at(stopFlag('Harbor Street', 'A'), L.shelter.x1 + 0.9, L.kerbH, L.near.z0 + 0.35));
  fixed.add(at(stopFlag('Harbor Street', 'B'), L.farShelter.x0 - 0.7, L.kerbH, L.far.z1 - 0.35, Math.PI));
  world.post('flagA', L.shelter.x1 + 0.9, L.near.z0 + 0.35, 0.06);
  world.post('flagB', L.farShelter.x0 - 0.7, L.far.z1 - 0.35, 0.06);

  // Shops.
  const books = shopfront({ width: 6, name: 'Tidewater Books', fascia: '#1d3b33', letters: '#e2c07a', paint: 0x23443b, door: [4.2, 5.25], light: 0xffb56e, inside: bookRoom });
  fixed.add(at(books.group, L.bookshop.x1, L.kerbH, L.near.z1, Math.PI));
  const doorLocal = L.cafe.x1 - L.cafe.door;
  const cafe = shopfront({
    width: 6, name: 'Saffron Café', nameFont: 'italic 600 82px Georgia, serif', fascia: '#2a1a12', letters: '#f2b440', paint: 0x3b2418,
    door: [doorLocal - 0.5, doorLocal + 0.5], light: 0xffa654, inside: interior('cafe'), lightLevel: 0.75, leaf: false,
  });
  fixed.add(at(cafe.group, L.cafe.x1, L.kerbH, L.near.z1, Math.PI));
  const wash = shopfront({ width: 6, name: 'Launderette', nameFont: `600 70px ${SIGN}`, fascia: '#bcc7ca', letters: '#24556e', paint: 0x3b4d52, door: [0.5, 1.5], light: 0xd8ecff, inside: laundryRoom });
  fixed.add(at(wash.group, -2, L.kerbH, L.far.z0));
  fixed.add(at(shutter(2.7, 2.2), 2.5, L.kerbH + 1.1, L.near.z1 - 0.06, Math.PI));
  fixed.add(at(picture(painted(512, 96, (c) => {
    c.fillStyle = '#2f3531';
    c.fillRect(0, 0, 512, 96);
    c.fillStyle = '#c9d2c4';
    c.font = '500 54px Georgia, serif';
    c.textAlign = 'center';
    c.fillText('Marsh & Bloom', 256, 66);
  }), 2.7, 0.45), 2.5, L.kerbH + 2.7, L.near.z1 - 0.12, Math.PI));

  // The bookshop window: a display plinth, piles, a standing row, one face-out cover and the card.
  const set20 = await kit.model('book_encyclopedia_set_01');
  const volumes: Object3D[] = [];
  set20.traverse((o) => { if (/_book\d+$/.test(o.name)) volumes.push(o); });
  volumes.sort((a, b) => a.name.localeCompare(b.name));
  const plinthTop = L.kerbH + 0.66;
  const inside = L.near.z1 + 0.34;
  fixed.add(at(slab(3.7, 0.28, 0.62, plain(0x2b2019, 0.55), 0.01), -7.2, plinthTop - 0.14, inside + 0.02));
  fixed.add(at(slab(3.72, 0.012, 0.64, plain(0x6e2f2a, 0.85), 0.004), -7.2, plinthTop + 0.006, inside + 0.02));
  const top = plinthTop + 0.012;
  /** A book, centred on its footprint, lying flat or standing with its spine to the street. */
  const book = (i: number, flat: boolean, x: number, y: number, z: number, yaw: number, lean = 0): number => {
    const b = volumes[i % volumes.length].clone();
    b.position.set(0, 0, 0);
    b.rotation.set(0, 0, 0);
    const g = new Group();
    const turn = new Group();
    turn.add(b);
    if (flat) turn.rotation.z = Math.PI / 2;
    g.add(turn);
    g.updateMatrixWorld(true);
    const box = new Box3().setFromObject(turn);
    turn.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    fixed.add(at(g, x, y, z, yaw));
    g.rotation.z = lean;
    return flat ? box.max.y - box.min.y : box.max.x - box.min.x;
  };
  let pile = top;
  for (let i = 0; i < 6; i++) pile += book(i, true, -8.55 + (r() - 0.5) * 0.02, pile, inside - 0.02, (r() - 0.5) * 0.3);
  pile = top;
  for (let i = 6; i < 10; i++) pile += book(i, true, -5.85 + (r() - 0.5) * 0.02, pile, inside + 0.05, (r() - 0.5) * 0.35);
  let x = -8.15;
  for (let i = 10; i < 19; i++) x += book(i, false, x, top, inside + 0.16, Math.PI) * 1.02 + 0.002;
  book(19, false, x + 0.03, top + 0.012, inside + 0.16, Math.PI, 0.2);
  const cover = painted(256, 360, (c) => {
    c.fillStyle = '#2c4a63';
    c.fillRect(0, 0, 256, 360);
    c.fillStyle = '#f0c987';
    c.globalAlpha = 0.85;
    c.beginPath();
    c.arc(96, 150, 36, 0, 7);
    c.fill();
    c.beginPath();
    c.arc(160, 190, 36, 0, 7);
    c.fill();
    c.globalAlpha = 1;
    c.fillStyle = '#f4efe4';
    c.font = 'italic 44px Georgia, serif';
    c.textAlign = 'center';
    c.fillText('Almost', 128, 296);
    c.font = '18px Georgia, serif';
    c.fillText('a novel', 128, 328);
  });
  const face = new Group();
  face.add(at(picture(cover, 0.17, 0.24, { roughness: 0.5, glow: 0.05 }), 0, 0, 0.012));
  face.add(at(slab(0.175, 0.245, 0.022, plain(0x1e2f3f, 0.6), 0.003), 0, 0, 0));
  fixed.add(at(face, -6.55, top + 0.13, inside + 0.05, Math.PI));
  face.rotation.x = -0.18;
  const card = picture(painted(300, 400, (c) => {
    c.fillStyle = '#f3ead6';
    c.fillRect(0, 0, 300, 400);
    c.fillStyle = '#7a2e22';
    c.font = `46px ${HAND}`;
    c.fillText('Staff pick', 30, 70);
    c.strokeStyle = '#7a2e22';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(30, 84);
    c.quadraticCurveTo(150, 96, 260, 80);
    c.stroke();
    c.fillStyle = '#2b2b33';
    c.font = `31px ${HAND}`;
    ['Two strangers', 'who keep', 'almost meeting.', '', 'Read it twice.', '            — M.'].forEach((t, i) => c.fillText(t, 30, 150 + i * 40));
  }), 0.13, 0.175, { roughness: 0.85, glow: 0.1 });
  const cardAt = new Vector3(-7.05, top + 0.09, inside - 0.2);
  fixed.add(at(card, cardAt.x, cardAt.y, cardAt.z, Math.PI));
  card.rotation.x = 0.14;
  card.rotation.z = -0.05;
  fixed.add(at(slab(0.05, 0.02, 0.05, plain(0x222222, 0.5), 0.004), cardAt.x, top + 0.01, cardAt.z + 0.03));

  // The café: awning, a table left out in the rain, an A-board, a door that opens.
  const stripes = painted(256, 64, (c) => {
    for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#e9dcc0' : '#d98c1f'; c.fillRect(i * 32, 0, 32, 64); }
  });
  stripes.repeat.set(6, 1);
  stripes.wrapS = RepeatWrapping;
  const canvasM = new MeshStandardMaterial({ map: stripes, roughness: 0.8 });
  const awning = slab(6.1, 0.03, 1.5, canvasM, 0.01);
  awning.rotation.x = -0.3;
  fixed.add(at(awning, (L.cafe.x0 + L.cafe.x1) / 2, L.kerbH + 2.85, L.near.z1 - 0.72));
  fixed.add(at(slab(6.1, 0.2, 0.02, canvasM, 0.005), (L.cafe.x0 + L.cafe.x1) / 2, L.kerbH + 2.55, L.near.z1 - 1.44));
  await kit.put(fixed, 'outdoor_table_chair_set_01', 8.7, L.kerbH, 4.05, 0.2);
  world.box('cafe-table', 8.7, 4.05, 1.0, 1.7, { y1: 0.8, yaw: 0.2 });
  const board = await kit.put(fixed, 'standing_chalkboard_01', 7.0, L.kerbH, 3.55, -0.35);
  board.scale.setScalar(0.8);
  world.post('board', 7.0, 3.55, 0.3);
  for (const px of [L.cafe.x0 + 0.5, L.cafe.x1 - 0.5]) {
    await kit.put(fixed, 'planter_box_01', px, L.kerbH, L.near.z1 - 0.3, Math.PI);
    world.box(`planter${px}`, px, L.near.z1 - 0.3, 0.95, 0.45, { y1: 0.5 });
  }
  const hinge = new Group();
  const leaf = new Group();
  const frameM = plain(0x2e1c12, 0.45, 0, { envMapIntensity: 0.7 });
  const brass = plain(0xb08a4a, 0.28, 1);
  const DW = 0.96;
  const DH = 2.2;
  leaf.add(at(slab(DW, 0.14, 0.05, frameM, 0.01), DW / 2, 0.07, 0), at(slab(DW, 0.12, 0.05, frameM, 0.01), DW / 2, DH - 0.06, 0));
  leaf.add(at(slab(0.1, DH, 0.05, frameM, 0.01), 0.05, DH / 2, 0), at(slab(0.1, DH, 0.05, frameM, 0.01), DW - 0.05, DH / 2, 0));
  leaf.add(at(slab(DW, 0.28, 0.04, frameM, 0.01), DW / 2, 0.36, 0));
  const pane = new Mesh(new PlaneGeometry(DW - 0.2, DH - 0.7), new MeshPhysicalMaterial({ color: 0xffe2b8, roughness: 0.04, transparent: true, opacity: 0.16, envMapIntensity: 1.3, depthWrite: false }));
  pane.position.set(DW / 2, 1.27, 0);
  leaf.add(pane);
  const BAR = DW - 0.12;
  leaf.add(at(slab(0.026, 0.46, 0.026, brass, 0.012), BAR, 1.08, -0.075));
  for (const y of [0.88, 1.28]) leaf.add(at(slab(0.02, 0.02, 0.06, brass, 0.008), BAR, y, -0.045));
  freeze(leaf);
  hinge.add(leaf);
  hinge.position.set(L.cafe.door - DW / 2, L.kerbH, L.near.z1 + 0.02);
  scene.add(hinge);
  const doorBlock = world.box('cafe-door', L.cafe.door, L.near.z1 + 0.05, DW, 0.12, { y1: 2.2 });
  const openDoor = (a: number): void => {
    hinge.rotation.y = a;
    doorBlock.enabled = a < 0.05;
  };
  // Palm against the bar from the hinge side, fingers curling round toward the glass.
  const handle = (): Matrix4 => {
    leaf.updateWorldMatrix(true, false);
    const p = leaf.localToWorld(new Vector3(BAR - 0.032, 1.1, -0.08));
    const along = new Vector3(0, 0.2, 1).transformDirection(leaf.matrixWorld);
    const facing = new Vector3(1, 0, 0).transformDirection(leaf.matrixWorld);
    return palmAt(p, along, facing);
  };

  await kit.put(fixed, 'metal_trash_can', -4.4, L.kerbH, 3.95, 0.3, { parts: /^metal_trash_can(_handle_left|_handle_right)?$/ });
  world.post('bin', -4.4, 3.95, 0.32);
  // Somebody's car under a cover, parked by the side street.
  await kit.put(fixed, 'covered_car', -14.2, 0, 1.0, Math.PI / 2 + 0.02);
  world.box('covered-car', -14.2, 1.0, 4.5, 1.9, { y1: 1.4 });
  for (const [mx, mz] of [[-5.5, -0.9], [9.0, -1.4], [-12, -1.1]]) (await kit.put(fixed, 'water_manhole_cover', mx, 0.004, mz, r() * 3)).traverse((o) => { o.castShadow = false; });
  // Gullies at the kerb, where the water runs.
  const grate = new MeshStandardMaterial({
    color: 0x2a2b2d, roughness: 0.35, metalness: 0.8,
    map: painted(64, 64, (c) => { c.fillStyle = '#5a5b5e'; c.fillRect(0, 0, 64, 64); c.fillStyle = '#050505'; for (let i = 6; i < 60; i += 10) c.fillRect(i, 6, 5, 52); }),
  });
  for (const gx of [-15, -6.5, 0.8, 8.2]) fixed.add(at(slab(0.5, 0.02, 0.32, grate, 0.004), gx, 0.004, L.near.z0 - 0.22));
  for (const gx of [-11, -2.5, 6.8]) fixed.add(at(slab(0.5, 0.02, 0.32, grate, 0.004), gx, 0.004, L.far.z1 + 0.22));
  const plate = (text: string): Mesh => picture(painted(512, 110, (c) => {
    c.fillStyle = '#f2f0ea';
    c.fillRect(0, 0, 512, 110);
    c.strokeStyle = '#1b1b1b';
    c.lineWidth = 6;
    c.strokeRect(8, 8, 496, 94);
    c.fillStyle = '#1b1b1b';
    c.font = `600 58px ${SIGN}`;
    c.textAlign = 'center';
    c.fillText(text, 256, 74);
  }), 0.9, 0.2, { roughness: 0.4 });
  fixed.add(at(plate('HARBOR STREET'), -12.6, 3.1, L.near.z1 - 0.03, Math.PI));
  fixed.add(at(plate('HARBOR STREET'), -12.0, 3.1, L.far.z0 + 0.03));

  const paint = markings(wet);
  freeze(paint.group);
  scene.add(paint.group);
  const lights = signals(world);
  freeze(lights.group);
  scene.add(lights.group);

  // Light: sky fill, three sodium lamps that cast shadows, shop light spilling out.
  scene.add(new HemisphereLight(0x6a7ca0, 0x16120e, 0.5));
  const spots: SpotLight[] = [];
  for (const [i, p] of [set.lampPositions[2], set.lampPositions[3], set.lampPositions[6]].entries()) {
    const s = new SpotLight(0xffa04e, 55, 16, 1.05, 0.7, 1.6);
    // The street itself never moves: a lamp redraws its shadows only when something passes under it.
    s.shadow.autoUpdate = false;
    s.shadow.needsUpdate = true;
    spots.push(s);
    s.position.copy(p).add(new Vector3(0, -0.25, 0));
    s.target.position.set(p.x, 0, p.z + (i === 2 ? 1.0 : -1.0));
    s.castShadow = true;
    s.shadow.camera.layers.enable(SHADOW_LAYER);
    s.shadow.mapSize.setScalar(1024);
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.03;
    s.shadow.radius = 5;
    s.shadow.camera.near = 0.3;
    s.shadow.camera.far = 14;
    scene.add(s, s.target);
  }

  const cars = traffic(world);
  scene.add(cars.group);
  const weather = rain({
    lamps: [
      ...set.lampPositions.map((p) => ({ at: p, color: 0xffa04a, power: 1.6 })),
      { at: new Vector3(-8, 2.2, 4.2), color: 0xffb56e, power: 0.5 },
      { at: new Vector3(7, 2.2, 4.2), color: 0xffa654, power: 0.6 },
    ],
    dry: [
      { x0: L.shelter.x0 - 0.15, x1: L.shelter.x1 + 0.15, z0: L.shelter.z - 0.82, z1: L.shelter.z + 0.82, y: 2.6 },
      { x0: L.farShelter.x0 - 0.15, x1: L.farShelter.x1 + 0.15, z0: L.farShelter.z - 0.82, z1: L.farShelter.z + 0.82, y: 2.6 },
      { x0: L.cafe.x0, x1: L.cafe.x1, z0: L.near.z1 - 1.45, z1: 30, y: 3.2 },
      { x0: -40, x1: 10, z0: L.near.z1 + 0.05, z1: 40, y: 30 },
      { x0: -40, x1: 10, z0: -40, z1: L.far.z0 - 0.05, y: 30 },
      { x0: -40, x1: -20.5, z0: -40, z1: 40, y: 30 },
    ],
    raised: [
      { x0: -21, x1: 17.5, z0: L.near.z0, z1: 14, y: L.kerbH },
      { x0: -15.5, x1: 11, z0: L.far.z0, z1: L.far.z1, y: L.kerbH },
      { x0: 15, x1: 17.5, z0: -70, z1: 14, y: L.kerbH },
    ],
    edges: [...edges, [new Vector3(L.cafe.x0, L.kerbH + 2.55, L.near.z1 - 1.44), new Vector3(L.cafe.x1, L.kerbH + 2.55, L.near.z1 - 1.44)]],
  });
  scene.add(weather.group);
  wet.hidden.push(weather.group, paint.group);

  strips(fixed, wet, (g, keep) => freeze(g, keep));

  // People.
  const noor = actor('noor', await cast.person('noor'), world, time);
  const visitorActor = { ...actor('visitor', await cast.person('visitor'), world, time), manual: true };
  const walkerActor = { ...actor('passerby', await cast.person('passerby'), world, time), manual: true };
  const walkers = [noor.walker, visitorActor.walker, walkerActor.walker];
  for (const w of walkers) w.others = walkers.filter((o) => o !== w);
  const visitor = new Visitor(visitorActor, noor, cars.crossing, cars.bus, time, route, mapAt);
  const bodyShade = new BodyShadows([noor.person.object, visitorActor.person.object, walkerActor.person.object]);
  scene.add(bodyShade.mesh);
  const passer = new Passerby(walkerActor, cars.crossing);
  const spills: Spill[] = [
    { x0: L.bookshop.x0 + 0.2, x1: L.bookshop.x1 - 0.2, z: L.near.z1, y: 1.4, facing: -1, color: 0xffb56e, power: 1.3 },
    { x0: L.cafe.x0 + 0.2, x1: L.cafe.x1 - 0.2, z: L.near.z1, y: 1.4, facing: -1, color: 0xffa654, power: 1.4 },
    { x0: -1.8, x1: 3.8, z: L.far.z0, y: 1.4, facing: 1, color: 0xdce8f0, power: 0.7 },
    { x0: L.shelter.x0, x1: L.shelter.x1, z: L.shelter.z - 0.2, y: 2.2, facing: 0, color: 0xfff1dc, power: 0.35 },
    ...set.lampPositions.map((q, i) => ({ x0: q.x, x1: q.x, z: q.z, y: q.y, facing: 0, color: 0xffa04a, power: [2, 3, 6].includes(i) ? 0.35 : 0.8 })),
  ];
  const film = [noor, visitorActor, walkerActor].map((a) => new FilmLight(a.person, spills));
  for (const a of [noor, visitorActor, walkerActor]) {
    scene.add(a.person.object);
    // Pavements stand a kerb above the road, and the bus floor a step above that.
    a.person.ground = (x, z) => (cars.bus.inside(x, z) ? cars.bus.floor : groundAt(x, z));
  }

  // Hotspots.
  const t = STREET.spots;
  const spot = (id: keyof typeof t, h: Omit<Hotspot, 'id' | 'prompt' | 'line' | 'enabled'>): Hotspot => ({ id, prompt: t[id].prompt, line: t[id].line, enabled: true, ...h });
  let traceS = 0;
  const along = (s: number): Vector3 => {
    const k = clamp(s, 0, 1) * (route.length - 1);
    const i = Math.min(Math.floor(k), route.length - 2);
    return route[i].clone().lerp(route[i + 1], k - i);
  };
  // The fingertip rides the printed line; the palm sits a hand's length back from it.
  const fingertip = (): Matrix4 => {
    const tip = along(traceS);
    const dir = new Vector3(-1, -0.1, 0.06).normalize();
    return palmAt(tip.addScaledVector(dir, -0.1).add(new Vector3(0.012, 0, 0)), dir, new Vector3(0.1, -0.35, 0.9));
  };
  const visitorHead = new Vector3(visitor.home.x, 1.68, visitor.home.z);
  const talkStand = { x: visitor.home.x + 0.8, z: visitor.home.z + 0.45, yaw: 0 };
  talkStand.yaw = Math.atan2(visitor.home.x - talkStand.x, visitor.home.z - talkStand.z);
  const benchTouch = corner.clone().add(new Vector3(0.04, 0.022, 0.03));
  const railTouch = new Vector3(L.rail - 0.035, L.kerbH + 1.06 + 0.03, -0.93);
  const hotspots: Hotspot[] = [
    spot('route_map', {
      at: mapAt.clone(), stand: { x: mapAt.x + 0.45, z: mapAt.z + 0.06, yaw: -Math.PI / 2 }, reach: 1.5,
      shot: { position: new Vector3(mapAt.x + 0.78, 1.66, mapAt.z + 0.66), target: mapAt.clone().add(new Vector3(0, -0.06, 0.0)), fov: 46 },
      touch: {
        side: 'R', palm: fingertip, approach: new Vector3(1, 0.1, -0.2), fingers: 'point', seconds: 3.8, sound: 'touch',
        during: (s) => { traceS = 0.02 + smooth(clamp((s - 0.06) / 0.86, 0, 1)) * 0.98; },
      },
    }),
    spot('visitor', {
      at: visitorHead, stand: talkStand, reach: 1.7,
      shot: { position: new Vector3(visitor.home.x + 1.75, 1.58, visitor.home.z - 0.9), target: new Vector3(visitor.home.x + 0.4, 1.42, visitor.home.z + 0.25), fov: 42 },
      act: async () => {
        await visitor.talk();
        await time.wait(0.8);
      },
    }),
    // Only looked at: the worn corner is at seat height, and bending down to it for a glance
    // is not something anybody does.
    spot('bus_bench', {
      at: corner.clone(), stand: { x: benchTouch.x + 0.06, z: benchTouch.z - 0.62, yaw: 0 },
      shot: { position: corner.clone().add(new Vector3(-1.15, 0.85, -1.0)), target: corner.clone().add(new Vector3(0.1, -0.08, 0)), fov: 38 },
    }),
    spot('bookshop', {
      at: cardAt.clone().setY(1.2), stand: { x: cardAt.x + 0.15, z: L.near.z1 - 0.95, yaw: 0 }, reach: 1.8,
      shot: { position: new Vector3(cardAt.x + 0.35, 1.25, L.near.z1 - 0.55), target: cardAt.clone().add(new Vector3(-0.05, 0.0, 0)), fov: 36 },
    }),
    spot('crossing', {
      at: new Vector3(L.crossing.x, 1.0, L.near.z0 - 0.3), stand: { x: L.crossing.x - 0.95, z: L.near.z0 + 0.62, yaw: Math.PI - 0.25 }, reach: 1.8,
      shot: { position: new Vector3(L.crossing.x - 1.9, 1.8, L.near.z0 + 1.9), target: new Vector3(L.crossing.x + 0.4, 0.7, -2.2), fov: 50 },
    }),
    spot('harbor', {
      at: railTouch.clone(), stand: { x: railTouch.x - 0.45, z: railTouch.z - 0.06, yaw: Math.PI / 2 }, reach: 1.6,
      shot: { position: new Vector3(L.rail - 1.7, 1.78, -2.6), target: new Vector3(L.rail + 6, 0.5, 1.6), fov: 46 },
      touch: { side: 'R', palm: () => palmAt(railTouch, new Vector3(1, 0, -0.15), new Vector3(0, -1, 0)), approach: new Vector3(-0.3, 1, 0), fingers: 'wrap', seconds: 3.4, sound: 'touch' },
    }),
  ];

  const exit: Hotspot = {
    id: 'exit', prompt: STREET.next, line: '', at: new Vector3(L.cafe.door, 1.2, L.near.z1), enabled: true, reach: 1.6,
    stand: { x: L.cafe.door + DW / 2 + 0.2, z: L.near.z1 - 0.5, yaw: -0.15 },
    act: async (s) => {
      await s.player.hands.reach('R', handle, new Vector3(0.3, 0, -1), 'wrap', { seconds: 0.8 });
      s.sound('door', hinge.position);
      await time.run(1.4, (k) => {
        const e = smooth(k);
        openDoor(1.0 * e);
        s.player.person.arms.R.palm.copy(handle());
        cafe.light.intensity = 4 * (1 + 1.8 * e);
        cafe.glow[0].emissiveIntensity = 0.75 * (1 + 0.8 * e);
      });
      await s.player.hands.letGo('R', new Vector3(0.4, 0, -1), 0.4);
    },
  };

  // Outcomes.
  let clock = 0;
  const follow = new Vector3();
  const sendBus = (): void => {
    // No ordinary cars queue up ahead of the bus once it is on its way.
    cars.calm = true;
    if (cars.bus.state === 'away' && !visitor.gone) cars.bus.call();
  };
  const talked = (): Hotspot => hotspots.find((h) => h.id === 'visitor')!;
  /** Once an answer is given the bus is on its way for the visitor, whoever sees it come. */
  let wantBus = false;
  const flatTo = (a: Vector3, b: Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);
  /**
   * A last look at most `limit` seconds: from the far pavement just east of the stop, by
   * the kerb, into the open front of the shelter, so neither its glass nor the bus is in the way.
   */
  const lastLook = async (s: Stagecraft, limit: number): Promise<void> => {
    s.shot(new Vector3(L.farShelter.x1 + 2.2, groundAt(L.farShelter.x1 + 2.2, L.far.z1 - 1.05) + 2.2, L.far.z1 - 1.05), follow, 46, 1.0);
    await time.until(() => visitor.gone, limit);
    s.shot(null, undefined, 42, 1.0);
  };
  const walkTogether = async (s: Stagecraft): Promise<void> => {
    talked().enabled = false;
    // They set off at once, folding the paper away as they go.
    void visitor.endTalk();
    visitor.escort();
    wantBus = true;
    const start = clock;
    const from = noor.person.position.clone();
    let along = false;
    await s.play('Walk across with them.', () => {
      along ||= flatTo(noor.person.position, from) > 0.8;
      // Not walking along is fine too: after a few seconds they go on alone.
      if (!along && clock - start > 5) return true;
      return visitor.atStop || visitor.onTheirOwn || clock - start > 150;
    });
    if (!visitor.atStop) visitor.alone(along ? 1.4 : 1.6);
    // Seen to the stop: one last look as the bus comes, then the evening goes on.
    if (along && visitor.atStop && flatTo(noor.person.position, visitorActor.person.position) < 6) await lastLook(s, 6);
  };
  const pointAcross = async (s: Stagecraft): Promise<void> => {
    talked().enabled = false;
    const me = s.player;
    const target = new Vector3((L.farShelter.x0 + L.farShelter.x1) / 2, 1.5, L.farShelter.z);
    const yaw = Math.atan2(target.x - me.person.position.x, target.z - me.person.position.z);
    await Promise.all([visitor.endTalk(), me.walker.goTo(me.person.position.x, me.person.position.z, yaw)]);
    me.person.lookTarget = target;
    const shoulder = new Vector3();
    const aim = (): Matrix4 => {
      me.person.bone('Bip01_R_UpperArm').getWorldPosition(shoulder);
      const dir = target.clone().sub(shoulder).setY(0).normalize();
      dir.y = 0.1;
      dir.normalize();
      const side = new Vector3(dir.z, 0, -dir.x);
      return palmAt(shoulder.clone().addScaledVector(dir, 0.5), dir, new Vector3(0, -1, 0).addScaledVector(side, 0.4));
    };
    // From the shopfronts: both faces, the pointing hand and the crossing beyond them.
    const { home } = visitor;
    s.shot(new Vector3(home.x + 0.08, 1.68, home.z + 1.6), new Vector3(home.x + 0.2, 1.32, home.z - 2.1), 56, 1.2);
    await me.hands.reach('R', aim, new Vector3(0, -1, 0), 'point', { seconds: 0.9 });
    visitorActor.person.lookTarget = target;
    await time.wait(0.3);
    await visitor.nod();
    await me.hands.letGo('R', new Vector3(0, -1, 0), 0.6);
    visitor.alone(1.85);
    wantBus = true;
    // A moment watching them set off; the rest of their way goes on while the player does as they like.
    const parted = (): boolean => visitorActor.person.position.x > me.person.position.x + 0.9;
    await time.until(() => parted() || visitor.atStop, 2.5);
    me.person.lookTarget = null;
    s.shot(null, undefined, 42, 1.0);
  };

  // Traffic goes on by itself; a restart need not put it back in the same spot.
  cars.group.userData.ambient = true;
  let departIn = -1;
  // Lamps redraw their shadows when something moves within reach, and once more after;
  // somebody standing still under one refreshes it now and then, for gestures.
  const busy = spots.map(() => true);
  const last = new Map<Object3D, Vector3>();
  let frame = 0;
  let door = 0;
  const shadows = (): void => {
    frame++;
    bodyShade.update();
    const movers: [Vector3, boolean][] = [];
    const track = (o: Object3D): void => {
      let p = last.get(o);
      if (!p) last.set(o, p = o.position.clone().setY(-99));
      movers.push([o.position, p.distanceToSquared(o.position) > 1e-6]);
      p.copy(o.position);
    };
    for (const a of place.actors) if (a.person.object.visible) track(a.person.object);
    // Vehicles cast no lamp shadow (each carries its own soft shadow), so they never force a redraw.
    movers.push([hinge.position, hinge.rotation.y !== door]);
    door = hinge.rotation.y;
    const low = stage.quality === 'low';
    for (const [i, s] of spots.entries()) {
      const { x, z } = s.position;
      let near = false;
      let moving = false;
      for (const [q, moved] of movers) {
        if (Math.abs(q.x - x) > 9 || Math.abs(q.z - z) > 9) continue;
        near = true;
        if (moved) moving = true;
      }
      const every = low ? 2 : 1;
      if ((moving || busy[i]) && (frame + i) % every === 0) s.shadow.needsUpdate = true;
      else if (near && (frame + i) % 8 === 0) s.shadow.needsUpdate = true;
      busy[i] = moving;
    }
  };
  // Cheaper settings for lesser machines: a coarser mirror, fewer drops, smaller shadow maps.
  let quality = '';
  const settle = (): void => {
    if (stage.quality === quality) return;
    quality = stage.quality;
    wet.scale = quality === 'high' ? 0.5 : quality === 'medium' ? 0.4 : 0.3;
    weather.density(quality === 'low' ? 0.45 : quality === 'medium' ? 0.75 : 1);
    const size = quality === 'low' ? 512 : 1024;
    for (const s of spots) {
      if (s.shadow.mapSize.x === size) continue;
      s.shadow.map?.dispose();
      s.shadow.map = null;
      s.shadow.mapSize.setScalar(size);
      s.shadow.needsUpdate = true;
    }
  };
  const place: Place = {
    id: 'street', scene, world, playerName: 'noor',
    look: { exposure: 1.75, bloom: 0.7, vignette: 0.45, saturation: 0.06, contrast: 0.1 },
    bounce: { min: [-21, 0, -11], max: [17.5, 9, 9], probes: [12, 3, 6], bounces: 1, eye: [0, 2.2, -1], intensity: 1.25 },
    spawn: { x: -9.6, z: 3.3, yaw: Math.PI / 2 - 0.15 },
    view: { yaw: Math.PI / 2 - 0.2, pitch: 0.16 },
    opening: { from: new Vector3(14.5, 4.6, -2.8), to: new Vector3(12.0, 3.4, -1.6), target: new Vector3(-6, 1.4, 1.2), fov: 50 },
    surface: () => 'wet',
    hotspots, drops: [], exit,
    actors: [noor, visitorActor, walkerActor],
    outcomes: [walkTogether, pointAcross],
    unanswered: async () => { talked().enabled = false; await visitor.endTalk(); },
    baking: (on) => {
      wet.enabled = !on;
      weather.group.visible = !on;
      cars.group.visible = !on;
      set.glass.userData.gain.value = on ? 0.6 : 1;
      for (const s of spots) s.shadow.needsUpdate = true;
    },
    update: (dt, now, eye) => {
      clock = now;
      settle();
      wet.tick(now);
      weather.update(now, eye);
      cars.update(dt, place.actors.filter((a) => a.person.object.visible).map((a) => a.person));
      const c = cars.crossing;
      lights.setPed(c.phase === 'walk' ? 0 : c.phase === 'flash' ? 1 : 2, Math.floor(now * 2.5) % 2 === 0);
      lights.setCar(c.phase === 'cars' ? 0 : c.phase === 'amber' ? 1 : 2);
      // Noor waiting at either kerb of the crossing presses the button too.
      const p = noor.person.position;
      if (Math.abs(p.x - KERB.nearX) < 1.4 && (Math.abs(p.z - KERB.near) < 0.7 || Math.abs(p.z - KERB.far) < 0.7) && noor.person.speed < 0.2) c.requested = true;
      visitor.update(dt, now);
      // Gone on alone, or across with Noor: the bus is called for them.
      if (wantBus && !visitor.gone && (visitor.crossed || visitor.mode === 'alone' || visitor.mode === 'stop')) sendBus();
      passer.update(dt);
      // The bus leaves a moment after its passenger is aboard.
      if (cars.bus.state === 'stopped' && visitor.gone && departIn < 0) departIn = 1.4;
      if (departIn >= 0 && (departIn -= dt) < 0) { cars.bus.depart(); departIn = -1; }
      if (visitor.gone) follow.copy(cars.bus.group.position).setY(1.8);
      else follow.copy(visitorActor.person.position).setY(1.45);
      shadows();
      for (const f of film) f.update();
    },
    reset: () => {
      noor.hands.reset();
      noor.walker.cancel();
      noor.walker.burden = 1;
      noor.person.lookTarget = null;
      noor.person.place(place.spawn.x, place.spawn.z, place.spawn.yaw);
      cars.reset();
      cars.calm = false;
      visitor.reset();
      passer.reset();
      openDoor(0);
      cafe.light.intensity = 4;
      cafe.glow[0].emissiveIntensity = 0.75;
      traceS = 0;
      departIn = -1;
      wantBus = false;
      for (const h of hotspots) h.enabled = true;
      for (const s of spots) s.shadow.needsUpdate = true;
    },
  };
  place.reset();
  return place;
};
