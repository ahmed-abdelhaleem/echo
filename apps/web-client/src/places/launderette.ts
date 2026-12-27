import {
  Color, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, Quaternion, RepeatWrapping, Scene, SpotLight, Vector3,
  type Object3D,
} from 'three';
import type { Beat } from '../play/beats';
import { Item } from '../play/item';
import { SIDES } from '../story/text';
import { actor, floor, freeze, palmAt, pose, wall, windowFrame } from '../world/build';
import { CollisionWorld } from '../world/collision';
import { at, plain, slab } from '../world/kit';
import { painted, seeded } from '../world/models';
import { streetView } from './bookshop-props';
import { glazedDoor } from './cafe-props';
import { basket as makeBasket, machine, neon, notice, seat, shared, sock as makeSock, towel as makeTowel, tube, vending, type Machine } from './launderette-props';
import type { Hotspot, Place, PlaceBuilder, Stand } from './place';

/** A deep tiled room off High Street: washers down the west wall, dryers on the east, a folding island. */
const [W, D, H] = [6, 7.5, 2.9];
const FRONT = D / 2;
const WIN = { x: -1.05, y: 0.75, w: 3.3, h: 1.75 };
const DOOR = { x: 2.05, w: 1.0, h: 2.2 };
const ROW_Z = (i: number): number => -2.9 + i * 0.68;
const WASHER_X = -W / 2 + 0.7;
const DRYER_X = W / 2 - 0.7;
const ISLAND = { x: 0, z: -1.2, w: 0.9, d: 2.4, top: 0.9 };
const BOARD = { x: -0.7, y: 1.55, w: 1.7, h: 0.95 };
const VEND_Z = 1.25;
const SEATS = [-2.35, -1.8, -1.25, -0.7];
/** A few steps in, so the camera has room behind the player. */
const SPAWN: Stand = { x: DOOR.x - 0.5, z: FRONT - 2.9, yaw: Math.PI - 0.25 };
/** Which washer is which: two going already, one waiting for a coin, one to look into. */
const RUNNING = [0, 2, 3];
const COIN = 4;
const DRUM = 2;

const TEXT = {
  coin: { prompt: 'Put a coin in', line: 'The drum lurches, fills, and settles into turning. Somebody\'s washing will be done sooner.' },
  drum: { prompt: 'Look into the drum', line: 'Red, then blue, then white, then red. Someone\'s week going round.' },
  fold: { prompt: 'Fold the towel', line: 'In three, then in half. It is still warm from the dryer.' },
  towel: { prompt: 'Pick up the towel', line: 'Folded, it looks like it belongs to someone careful.' },
  sock: { prompt: 'Pick up the sock', line: 'One sock, striped, left on the lid. Its other half is somewhere else tonight.' },
  notices: { prompt: 'Read the notices', line: 'Guitar lessons. A lost cat called Biscuit. A room to let, no pets. A bicycle, hardly used.' },
  vending: { prompt: 'Put a hand on the machine', line: 'It hums a note somewhere under the washers. The cans glow like an aquarium.' },
  window: { prompt: 'Look out at the street', line: '' },
};
const WINDOW_LINE = {
  golden: 'People pass on High Street with bags and dogs. The sign in the window is lit already, though nobody needs it yet.',
  night: 'The street outside is dark. The neon puts a pink edge on everything near the glass.',
  late: 'Nobody out there. In here the machines keep turning as if it were the middle of the day.',
};
const BOARD_NOTES: [string, string[], number, number][] = [
  ['#fff7a8', ['GUITAR', 'LESSONS', 'beginners', 'welcome'], 0xd23a3a, 0.04],
  ['#ffffff', ['LOST CAT', 'ginger,', 'answers to', 'Biscuit'], 0x2f5d8c, -0.05],
  ['#e8f4ff', ['ROOM', 'TO LET', 'no pets'], 0x2a9a4a, 0.02],
  ['#ffd8e0', ['Bicycle', 'for sale', 'hardly used'], 0xf2c230, -0.03],
  ['#f4ead2', ['Choir', 'Thursdays', 'St Anne\'s', 'all voices'], 0xd23a3a, 0.06],
];

export const buildLaunderette: PlaceBuilder = async ({ kit, cast, time }) => {
  const scene = new Scene();
  scene.background = new Color(0x05070c);
  const fixed = new Group();
  scene.add(fixed);
  const world = new CollisionWorld({ x0: -W / 2, x1: W / 2, z0: -D / 2, z1: FRONT });
  const m = shared();

  const [tiles, plaster, pavement, tarmac] = await Promise.all([
    kit.surface('long_white_tiles', { size: 1.2, color: 0xdfe8e4 }),
    kit.surface('painted_plaster_wall', { size: 2.2, color: 0xbcd4cc, grey: true, normal: 0.5 }),
    kit.surface('concrete_pavement_02', { size: 1.6, color: 0x8a8580, roughness: 0.8 }),
    kit.surface('asphalt_02', { size: 2.2, color: 0x55524f, roughness: 0.7 }),
  ]);
  // Vinyl tiles in a checker, a little scuffed where people stand.
  const checker = painted(512, 512, (c) => {
    const r = seeded(9);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      c.fillStyle = (x + y) % 2 ? '#3a4144' : '#cfcabd';
      c.fillRect(x * 128, y * 128, 128, 128);
    }
    for (let i = 0; i < 3000; i++) { c.fillStyle = `rgba(60,55,50,${r() * 0.08})`; c.fillRect(r() * 512, r() * 512, 2 + r() * 6, 1 + r() * 3); }
    c.strokeStyle = 'rgba(0,0,0,0.25)';
    for (let k = 0; k <= 512; k += 128) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k, 512); c.moveTo(0, k); c.lineTo(512, k); c.stroke(); }
  });
  checker.wrapS = checker.wrapT = RepeatWrapping;
  checker.repeat.set(W / 1.2, D / 1.2);
  const vinyl = new MeshStandardMaterial({ map: checker, roughness: 0.32, envMapIntensity: 0.7 });
  const ceilingTiles = plain(0xe8e8e2, 0.85);
  const frameMat = plain(0x9aa3a8, 0.35, 0.8);
  const steelBeam = plain(0x6c7378, 0.35, 0.9);

  // ------------------------------------------------------------ shell
  fixed.add(floor(W + 0.4, D + 0.4, vinyl));
  const lid = floor(W + 0.4, D + 0.4, ceilingTiles);
  lid.position.y = H + 0.1;
  fixed.add(lid);
  // A suspended grid under the slab.
  for (let x = -W / 2 + 0.6; x < W / 2; x += 0.6) fixed.add(at(slab(0.02, 0.015, D, frameMat, 0.002), x, H - 0.008, 0));
  for (let z = -D / 2 + 0.6; z < FRONT; z += 0.6) fixed.add(at(slab(W, 0.015, 0.02, frameMat, 0.002), 0, H - 0.008, z));
  const TILE_TOP = 1.45;
  // Tiles to shoulder height, painted plaster above, a dark band between.
  const sideWall = (x: number, yaw: number): void => {
    fixed.add(at(wall(D, TILE_TOP, [], tiles, 0.12), x, 0, 0, yaw));
    fixed.add(at(wall(D, H - TILE_TOP, [], plaster, 0.12), x, TILE_TOP, 0, yaw));
  };
  sideWall(-W / 2, Math.PI / 2);
  sideWall(W / 2, -Math.PI / 2);
  fixed.add(at(wall(W + 0.3, TILE_TOP, [], tiles, 0.12), 0, 0, -D / 2, 0));
  fixed.add(at(wall(W + 0.3, H - TILE_TOP, [], plaster, 0.12), 0, TILE_TOP, -D / 2, 0));
  fixed.add(at(wall(W + 0.3, H, [{ x: -WIN.x, y: WIN.y, w: WIN.w, h: WIN.h }, { x: -DOOR.x, y: 0, w: DOOR.w, h: DOOR.h }], plaster, 0.2), 0, 0, FRONT, Math.PI));
  const band = plain(0x2f6f6a, 0.4);
  fixed.add(at(slab(0.03, 0.06, D, band, 0.004), -W / 2 + 0.075, TILE_TOP, 0), at(slab(0.03, 0.06, D, band, 0.004), W / 2 - 0.075, TILE_TOP, 0));
  fixed.add(at(slab(W, 0.06, 0.03, band, 0.004), 0, TILE_TOP, -D / 2 + 0.075));
  world.box('wall-n', 0, -D / 2 - 0.1, W + 1, 0.2, { y1: H, camera: true });
  world.box('wall-s', 0, FRONT + 0.1, W + 1, 0.2, { y1: H, camera: true });
  world.box('wall-w', -W / 2 - 0.1, 0, 0.2, D + 1, { y1: H, camera: true });
  world.box('wall-e', W / 2 + 0.1, 0, 0.2, D + 1, { y1: H, camera: true });
  world.box('ceiling', 0, 0, W + 1, D + 1, { y0: H - 0.05, y1: H + 0.2, camera: true });
  const roof = world.blockers.pop()!;
  const castCamera = world.castCamera.bind(world);
  world.castCamera = (ox, oy, oz, dx, dy, dz, max, pad) => {
    const d = castCamera(ox, oy, oz, dx, dy, dz, max, pad);
    return dy > 1e-4 ? Math.min(d, Math.max(0, (roof.y0 - 0.12 - pad - oy) / dy)) : d;
  };

  // ------------------------------------------------------------ window, door, street
  const glass = new MeshPhysicalMaterial({ color: 0xe6eef0, roughness: 0.04, transparent: true, opacity: 0.1, envMapIntensity: 1.2, depthWrite: false });
  const pane = new Mesh(new PlaneGeometry(WIN.w, WIN.h), glass);
  pane.userData.treatAsOpaque = true;
  scene.add(at(pane, WIN.x, WIN.y + WIN.h / 2, FRONT + 0.06, Math.PI));
  fixed.add(at(windowFrame(WIN.w, WIN.h, frameMat, { columns: 2, rows: [] }, 0.08), WIN.x, WIN.y + WIN.h / 2, FRONT + 0.06));
  fixed.add(at(slab(WIN.w + 0.1, 0.04, 0.3, plain(0xd9d6cc, 0.5), 0.006), WIN.x, WIN.y - 0.02, FRONT - 0.1));
  const sign = neon('Launderette', 'OPEN TILL LATE', '#ff3ea5', '#3ad6ff');
  scene.add(at(sign, WIN.x + 0.6, WIN.y + WIN.h - 0.4, FRONT - 0.04, Math.PI));
  const doorPane = glass.clone();
  const hours = painted(256, 128, (c) => { c.fillStyle = '#f4f4f0'; c.fillRect(0, 0, 256, 128); c.fillStyle = '#2a2d30'; c.font = '600 30px "Avenir Next", Helvetica, Arial'; c.textAlign = 'center'; c.fillText('OPEN 7 - 11', 128, 56); c.font = '22px Helvetica, Arial'; c.fillText('every day', 128, 92); });
  const way = glazedDoor(DOOR.w, DOOR.h, frameMat, doorPane, frameMat, hours, hours);
  way.group.position.set(DOOR.x, 0, FRONT + 0.03);
  way.group.rotation.y = Math.PI;
  scene.add(way.group);
  fixed.add(at(slab(30, 0.1, 3.1, pavement, 0.004), 0, -0.05 + 0.12, FRONT + 1.55));
  fixed.add(at(slab(30, 0.1, 7, tarmac, 0.004), 0, -0.05, FRONT + 6.5));
  fixed.add(at(slab(30, 0.1, 3, pavement, 0.004), 0, -0.05 + 0.12, FRONT + 11.5));
  const views = { golden: streetView('golden'), night: streetView('night'), late: streetView('late') };
  const backdrop = new MeshBasicMaterial({ map: views.golden });
  scene.add(at(new Mesh(new PlaneGeometry(34, 14.2), backdrop), 0, 7.17, FRONT + 13, Math.PI));

  // ------------------------------------------------------------ machines
  const washers: Machine[] = [];
  const dryers: Machine[] = [];
  const moving: Object3D[] = [];
  for (let i = 0; i < 6; i++) {
    const w = machine('washer', m, 100 + i, i !== 5);
    w.group.position.set(WASHER_X, 0, ROW_Z(i));
    w.group.rotation.y = Math.PI / 2;
    fixed.add(w.group);
    washers.push(w);
    moving.push(...w.moving);
  }
  world.box('washers', -W / 2 + 0.35, ROW_Z(2.5), 0.72, 6 * 0.68, { y1: 0.9 });
  for (let i = 0; i < 8; i++) {
    const d = machine('dryer', m, 200 + i, i % 3 !== 1);
    d.group.position.set(DRYER_X, i % 2 ? 0.76 : 0, ROW_Z(Math.floor(i / 2)));
    d.group.rotation.y = -Math.PI / 2;
    fixed.add(d.group);
    dryers.push(d);
    moving.push(...d.moving);
  }
  world.box('dryers', W / 2 - 0.35, ROW_Z(1.5), 0.72, 4 * 0.68, { y1: 1.55, camera: true });
  // A plinth and a top shelf over the dryers, where people leave things.
  fixed.add(at(slab(0.7, 0.02, 4 * 0.68, m.enamel, 0.004), W / 2 - 0.35, 1.51, ROW_Z(1.5)));
  // Soap shelf above the washers.
  fixed.add(at(slab(0.24, 0.03, 4.2, plain(0xd9d6cc, 0.5), 0.006), -W / 2 + 0.12, 1.7, ROW_Z(2.5)));
  const r = seeded(4);
  for (let i = 0; i < 9; i++) {
    const bottle = plain([0x2f7ad9, 0xe8e8e8, 0xd94a2a, 0x3aa86a][Math.floor(r() * 4)], 0.3);
    fixed.add(at(slab(0.08, 0.2 + r() * 0.08, 0.12, bottle, 0.02), -W / 2 + 0.12, 1.82, ROW_Z(0.3 + i * 0.5)));
  }

  // The vending machine, humming by the dryers.
  const vend = vending(m);
  vend.group.position.set(W / 2 - 0.77, 0, VEND_Z);
  vend.group.rotation.y = -Math.PI / 2;
  fixed.add(vend.group);
  world.box('vending', W / 2 - 0.4, VEND_Z, 0.8, 0.9, { y1: 1.9, camera: true });

  // The folding island in the middle: steel legs, a laminate top, a basket, a towel.
  const laminate = plain(0xe8e4d8, 0.35, 0, { envMapIntensity: 0.8 });
  fixed.add(at(slab(ISLAND.w, 0.04, ISLAND.d, laminate, 0.01), ISLAND.x, ISLAND.top - 0.02, ISLAND.z));
  fixed.add(at(slab(ISLAND.w - 0.1, 0.03, ISLAND.d - 0.1, steelBeam, 0.004), ISLAND.x, 0.25, ISLAND.z));
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) fixed.add(at(slab(0.04, ISLAND.top - 0.04, 0.04, steelBeam, 0.006), ISLAND.x + dx * (ISLAND.w / 2 - 0.05), (ISLAND.top - 0.04) / 2, ISLAND.z + dz * (ISLAND.d / 2 - 0.05)));
  world.box('island', ISLAND.x, ISLAND.z, ISLAND.w, ISLAND.d, { y1: ISLAND.top });
  const tub = makeBasket(0x3a8ad0);
  tub.position.set(ISLAND.x, ISLAND.top, ISLAND.z + 0.65);
  fixed.add(tub);
  // Folded things already in it.
  for (let i = 0; i < 3; i++) fixed.add(at(slab(0.36, 0.05, 0.24, plain([0xe8e2d4, 0x9ab8d0, 0xd9a03a][i], 0.95), 0.02), ISLAND.x, ISLAND.top + 0.04 + i * 0.05, ISLAND.z + 0.65));
  // A box of washing powder and a forgotten paperback.
  fixed.add(at(slab(0.18, 0.24, 0.08, plain(0xf2a020, 0.5), 0.01), ISLAND.x + 0.25, ISLAND.top + 0.12, ISLAND.z - 0.95));

  // Plastic seats on a steel beam under the window, facing in.
  const colours = [0xe8542a, 0xf2b630, 0xe8542a, 0x2f8ad0];
  fixed.add(at(slab(2.35, 0.05, 0.08, steelBeam, 0.01), (SEATS[0] + SEATS[3]) / 2, 0.38, FRONT - 0.48));
  for (const x of [SEATS[0] - 0.15, SEATS[3] + 0.15]) fixed.add(at(slab(0.05, 0.38, 0.05, steelBeam, 0.01), x, 0.19, FRONT - 0.48));
  SEATS.forEach((x, i) => {
    const s = seat(colours[i]);
    s.position.set(x, 0, FRONT - 0.45);
    s.rotation.y = Math.PI;
    fixed.add(s);
  });
  world.box('seats', (SEATS[0] + SEATS[3]) / 2, FRONT - 0.45, 2.4, 0.55, { y1: 0.85 });
  // The bin and a plant by the door.
  // The model holds a row of cans; only the one with a blocker is placed, as on the street.
  await kit.put(fixed, 'metal_trash_can', DOOR.x - 0.75, 0, FRONT - 0.35, 0, { scale: 0.9, parts: /^metal_trash_can(_handle_left|_handle_right)?$/ });
  world.box('bin', DOOR.x - 0.75, FRONT - 0.35, 0.4, 0.4, { y1: 0.7 });
  await kit.put(fixed, 'potted_plant_02', W / 2 - 0.3, 0, FRONT - 0.35);
  world.box('plant', W / 2 - 0.3, FRONT - 0.35, 0.5, 0.5, { y1: 1.2 });

  // The notice board: cork in a frame, crowded.
  const cork = painted(512, 288, (c) => {
    const rr = seeded(6);
    c.fillStyle = '#b48a5a';
    c.fillRect(0, 0, 512, 288);
    for (let i = 0; i < 9000; i++) { c.fillStyle = rr() < 0.5 ? 'rgba(90,60,30,0.35)' : 'rgba(230,200,150,0.3)'; c.fillRect(rr() * 512, rr() * 288, 2, 2); }
  });
  fixed.add(at(slab(BOARD.w + 0.06, BOARD.h + 0.06, 0.03, plain(0x6a4a2e, 0.6), 0.008), BOARD.x, BOARD.y, -D / 2 + 0.075));
  const corkBoard = new Mesh(new PlaneGeometry(BOARD.w, BOARD.h), new MeshStandardMaterial({ map: cork, roughness: 0.95 }));
  fixed.add(at(corkBoard, BOARD.x, BOARD.y, -D / 2 + 0.092));
  BOARD_NOTES.forEach(([paper, lines, pin, tilt], i) => {
    const n = notice(0.24 + (i % 2) * 0.04, 0.3, (c, w, h) => {
      c.fillStyle = paper;
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#1d1a17';
      c.textAlign = 'center';
      lines.forEach((t, k) => { c.font = k < 2 ? `700 ${Math.round(w / 6)}px "Marker Felt", "Comic Sans MS", sans-serif` : `${Math.round(w / 9)}px "Marker Felt", "Comic Sans MS", sans-serif`; c.fillText(t, w / 2, h * 0.2 + k * h * 0.17); });
      // Tear-off phone number tabs along the bottom.
      if (i % 2 === 0) for (let k = 0; k < 6; k++) { c.strokeStyle = '#8a8a8a'; c.strokeRect(k * w / 6, h * 0.86, w / 6, h * 0.14); }
    }, pin, tilt);
    fixed.add(at(n, BOARD.x - 0.6 + i * 0.3, BOARD.y + (i % 2 ? -0.2 : 0.18), -D / 2 + 0.094));
  });
  // A printed sign beside it.
  const rules = painted(256, 320, (c) => {
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, 256, 320);
    c.fillStyle = '#2f6f6a'; c.fillRect(0, 0, 256, 56);
    c.fillStyle = '#fff'; c.font = '700 28px Helvetica, Arial'; c.textAlign = 'center'; c.fillText('WASH  £4', 128, 38);
    c.fillStyle = '#222'; c.font = '22px Helvetica, Arial';
    ['Dry  £1 / 10 min', '', 'Last wash 10pm', '', 'Please take your', 'washing with you'].forEach((t, k) => c.fillText(t, 128, 100 + k * 34));
  });
  fixed.add(at(new Mesh(new PlaneGeometry(0.4, 0.5), new MeshStandardMaterial({ map: rules, roughness: 0.4 })), BOARD.x + 1.35, BOARD.y, -D / 2 + 0.08));

  // ------------------------------------------------------------ light
  const metal = plain(0xf0f0ec, 0.5, 0.2);
  const diffuser = new MeshStandardMaterial({ color: 0xffffff, emissive: 0xeaf4ff, emissiveIntensity: 2.4, roughness: 0.5 });
  const flickerTube = diffuser.clone();
  const TUBES: [number, number][] = [[-1.3, -2.4], [1.3, -2.4], [-1.3, 0], [1.3, 0], [-1.3, 2.3], [1.3, 2.3]];
  for (const [x, z] of TUBES) {
    const t = tube(1.25, metal, x > 0 && z > 2 ? flickerTube : diffuser);
    t.position.set(x, H - 0.3, z);
    t.rotation.y = Math.PI / 2;
    (x > 0 && z > 2 ? scene : fixed).add(t);
  }
  const strips: PointLight[] = [];
  for (const [x, z] of [[0, -2.4], [0, 0], [0, 2.3]]) {
    const l = new PointLight(0xe6f0ff, 3.2, 9, 1.3);
    l.position.set(x, H - 0.45, z);
    scene.add(l);
    strips.push(l);
  }
  const wash = new SpotLight(0xeaf2ff, 22, 12, 1.0, 0.8, 1.2);
  wash.position.set(0, H - 0.2, -0.6);
  wash.target.position.set(0, 0, -0.6);
  wash.castShadow = true;
  wash.shadow.mapSize.setScalar(1024);
  wash.shadow.bias = -0.0004;
  wash.shadow.normalBias = 0.02;
  wash.shadow.radius = 4;
  scene.add(wash, wash.target);
  const pink = new PointLight(0xff3ea5, 2.4, 3.5, 1.6);
  pink.position.set(WIN.x + 0.6, WIN.y + WIN.h - 0.4, FRONT - 0.35);
  scene.add(pink);
  const can = new PointLight(0xdbe8ff, 1.6, 2.6, 1.6);
  can.position.set(W / 2 - 1.1, 1.2, VEND_Z);
  scene.add(can);
  const outside = new SpotLight(0xffc48a, 200, 22, 0.4, 0.4, 1.4);
  outside.castShadow = true;
  outside.shadow.mapSize.setScalar(1024);
  outside.shadow.bias = -0.0004;
  outside.shadow.normalBias = 0.02;
  scene.add(outside, outside.target);

  // ------------------------------------------------------------ things to carry
  const theTowel = makeTowel(0x6aa6c8);
  pose(ISLAND.x + 0.14, ISLAND.top, ISLAND.z - 0.2, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.2)).decompose(theTowel.object.position, theTowel.object.quaternion, theTowel.object.scale);
  scene.add(theTowel.object);
  const towelItem = new Item(theTowel);
  const theSock = makeSock();
  const SOCK = new Vector3(WASHER_X - 0.2, 0.862, ROW_Z(5) + 0.05);
  pose(SOCK.x, SOCK.y, SOCK.z, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 2.1)).decompose(theSock.object.position, theSock.object.quaternion, theSock.object.scale);
  scene.add(theSock.object);
  const sockItem = new Item(theSock);

  // Small things only add shadow passes.
  fixed.updateMatrixWorld(true);
  fixed.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.computeBoundingSphere();
    if (mesh.geometry.boundingSphere!.radius * o.matrixWorld.getMaxScaleOnAxis() < 0.1) mesh.castShadow = false;
  });
  freeze(fixed, (o) => moving.includes(o));
  freeze(way.group, (o) => o === way.leaf);

  // ------------------------------------------------------------ people
  const noor = actor('noor', await cast.person('noor'), world, time);
  scene.add(noor.person.object);
  // Someone waiting for a wash, on the seats under the window.
  const waiting = actor('visitor', await cast.person('visitor'), world, time);
  scene.add(waiting.person.object);
  const sitter = waiting.person;
  const sitX = SEATS[1];
  const sitAt = (): void => {
    sitter.place(sitX, FRONT - 0.9, Math.PI);
    const s = sitter.style;
    sitter.seat = {
      hip: new Vector3(sitX, 0.56, FRONT - 0.5), yaw: Math.PI, clip: s === 'f' ? 'f_sit_chair_idle_relaxed_01' : 'm_sit_chair_idle_relaxed_01', fade: 0,
      feet: { L: new Vector3(sitX + 0.12, 0.08, FRONT - 0.95), R: new Vector3(sitX - 0.12, 0.08, FRONT - 0.95) },
    };
  };
  let lookAbout = 8;

  // ------------------------------------------------------------ hotspots
  const spot = (id: keyof typeof TEXT, h: Omit<Hotspot, 'id' | 'prompt' | 'line' | 'enabled'>): Hotspot => ({ id, prompt: TEXT[id].prompt, line: TEXT[id].line, enabled: true, ...h });
  fixed.updateMatrixWorld(true);
  const world3 = (mc: Machine, p: Vector3): Vector3 => mc.group.localToWorld(p.clone());
  const coinAt = world3(washers[COIN], washers[COIN].slot);
  const drumAt = world3(washers[DRUM], washers[DRUM].glass);
  const vendAt = new Vector3(W / 2 - 0.77, 1.15, VEND_Z - 0.1);
  const foldPalm = new Vector3();
  const towelHome = theTowel.object.position.clone();
  /** The hand smooths each fold flat as it goes. Set before the reach too, so the hand goes to the towel, not the floor. */
  const foldAt = (k: number): Vector3 => foldPalm.set(towelHome.x + 0.14 - (k * 3 % 1) * 0.17, towelHome.y + 0.05 + 0.03 * (1 - k), towelHome.z + 0.12 - k * 0.24);
  foldAt(0);
  const coinSpot = spot('coin', {
    at: coinAt.clone(), stand: { x: WASHER_X + 0.5, z: coinAt.z + 0.08, yaw: -Math.PI / 2 }, reach: 1.3,
    touch: {
      side: 'R', palm: () => palmAt(new Vector3(coinAt.x + 0.035, coinAt.y, coinAt.z), new Vector3(-1, 0, 0), new Vector3(0, -1, 0)), approach: new Vector3(1, 0.2, 0), fingers: 'point', seconds: 0.7, sound: 'coin',
    },
    act: async (s) => {
      await time.wait(0.35);
      s.sound('washer-start', drumAt);
      washers[COIN].setRunning(true);
      coinSpot.enabled = false;
    },
  });
  const foldSpot = spot('fold', {
    at: towelHome.clone().add(new Vector3(0, 0.08, 0)), stand: { x: ISLAND.x + ISLAND.w / 2 + 0.3, z: towelHome.z, yaw: -Math.PI / 2 }, reach: 1.3,
    touch: {
      side: 'R', palm: () => palmAt(foldPalm, new Vector3(-1, 0, 0), new Vector3(0, -1, 0)), approach: new Vector3(0.3, 1, 0), fingers: 'open', seconds: 2.6, sound: 'cloth',
      during: (k) => {
        theTowel.fold(k * k * (3 - 2 * k));
        foldAt(k);
      },
    },
    act: async () => { foldSpot.enabled = false; towelSpot.enabled = true; },
  });
  const towelSpot: Hotspot = { ...spot('towel', { at: towelHome.clone().add(new Vector3(0, 0.05, 0)), stand: { x: ISLAND.x + ISLAND.w / 2 + 0.3, z: towelHome.z, yaw: -Math.PI / 2 }, reach: 1.3, item: towelItem }), enabled: false };
  const hotspots: Hotspot[] = [
    coinSpot,
    spot('drum', {
      at: drumAt.clone(), stand: { x: WASHER_X + 0.55, z: drumAt.z, yaw: -Math.PI / 2 }, reach: 1.3,
      shot: { position: new Vector3(drumAt.x + 0.5, drumAt.y + 0.2, drumAt.z + 0.12), target: new Vector3(drumAt.x - 0.4, drumAt.y - 0.04, drumAt.z), fov: 42 },
    }),
    foldSpot,
    towelSpot,
    spot('sock', { at: SOCK.clone().add(new Vector3(0, 0.03, 0)), stand: { x: WASHER_X + 0.38, z: SOCK.z, yaw: -Math.PI / 2 }, reach: 1.3, item: sockItem, act: async (s) => { s.sound('cloth', SOCK); } }),
    spot('notices', {
      at: new Vector3(BOARD.x, BOARD.y, -D / 2 + 0.1), stand: { x: BOARD.x, z: -D / 2 + 0.85, yaw: Math.PI }, reach: 1.5,
      shot: { position: new Vector3(BOARD.x + 0.2, BOARD.y + 0.05, -D / 2 + 1.25), target: new Vector3(BOARD.x, BOARD.y - 0.02, -D / 2), fov: 46 },
    }),
    spot('vending', {
      at: vendAt.clone(), stand: { x: W / 2 - 1.25, z: VEND_Z - 0.1, yaw: Math.PI / 2 }, reach: 1.3,
      touch: { side: 'R', palm: () => palmAt(new Vector3(W / 2 - 0.77 - 0.01, 1.2, VEND_Z - 0.05), new Vector3(0, 1, 0), new Vector3(1, 0, 0)), approach: new Vector3(-1, 0, 0), fingers: 'open', seconds: 2.2, sound: 'touch' },
    }),
    spot('window', {
      at: new Vector3(WIN.x, 1.5, FRONT), stand: { x: WIN.x + 0.9, z: FRONT - 1.05, yaw: 0.2 }, reach: 1.6,
      shot: { position: new Vector3(WIN.x + 1.1, 1.65, FRONT - 1.5), target: new Vector3(WIN.x - 0.6, 1.3, FRONT + 3), fov: 50 },
    }),
  ];

  // Lying flat, or pinned upright to the cork.
  const flatIn = (x: number, y: number, z: number, yaw: number): Matrix4 => pose(x, y, z, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw));
  const pinned = pose(BOARD.x + 0.62, BOARD.y - 0.18, -D / 2 + 0.1, new Quaternion().setFromEuler(new Euler(Math.PI / 2, 0, 0.5)));
  const drops: Place['drops'] = [
    {
      id: 'board', prompt: 'Pin it to the notice board', accepts: ['sock'], at: new Vector3(BOARD.x + 0.62, BOARD.y - 0.18, -D / 2 + 0.1), reach: 1.5,
      stand: { x: BOARD.x + 0.5, z: -D / 2 + 0.72, yaw: Math.PI }, where: () => pinned,
      line: 'Up between the lost cat and the guitar lessons, where its owner might see it.',
    },
    {
      id: 'basket', prompt: 'Put it in the basket', accepts: ['towel', 'sock'], at: new Vector3(ISLAND.x, ISLAND.top + 0.2, ISLAND.z + 0.65), reach: 1.3,
      stand: { x: ISLAND.x + ISLAND.w / 2 + 0.3, z: ISLAND.z + 0.65, yaw: -Math.PI / 2 },
      where: (item) => item.id === 'towel' ? flatIn(ISLAND.x, ISLAND.top + 0.19, ISLAND.z + 0.65, Math.PI / 2) : flatIn(ISLAND.x + 0.05, ISLAND.top + 0.2, ISLAND.z + 0.6, 0.8),
      line: '',
      onPlaced: (item) => { drops[1].line = item.id === 'towel' ? 'On top of the pile, squarer than the rest.' : 'In with the clean things. Someone will find it at home.'; },
    },
  ];

  // ------------------------------------------------------------ the hour
  let hour: 'golden' | 'night' | 'late' = 'golden';
  const light = (h: typeof hour): void => {
    hour = h;
    backdrop.map = views[h];
    backdrop.needsUpdate = true;
    const day = h === 'golden';
    if (day) {
      outside.color.set(0xffc48a);
      outside.intensity = 120;
      outside.position.set(-4.2, 4.4, FRONT + 6);
      outside.target.position.set(-0.8, 0, 1.8);
      outside.angle = 0.4;
    } else {
      outside.color.set(0xffad66);
      outside.intensity = h === 'late' ? 25 : 35;
      outside.position.set(0.2, 4.2, FRONT + 3.2);
      outside.target.position.set(-0.6, 0, 2.4);
      outside.angle = 0.55;
    }
    backdrop.color.setScalar(day ? 0.5 : h === 'late' ? 0.32 : 0.42);
    pink.intensity = day ? 1.2 : 3;
    hotspots[7].line = WINDOW_LINE[h];
  };

  let flicker = 0;
  const place: Place = {
    id: 'launderette', scene, world, playerName: 'noor',
    look: { exposure: 1.0, bloom: 0.6, vignette: 0.35, saturation: 0.05, contrast: 0.1 },
    bounce: { min: [-W / 2, 0, -D / 2], max: [W / 2, H, FRONT], probes: [6, 4, 8], bounces: 2, eye: [0, 1.5, 0.5], intensity: 0.9 },
    spawn: SPAWN,
    view: { yaw: SPAWN.yaw, pitch: 0.16 },
    opening: { from: new Vector3(1.6, 2.2, 3.2), to: new Vector3(1.3, 1.9, 2.8), target: new Vector3(-0.6, 1.0, -2.5), fov: 54 },
    surface: (_x, z) => (z > FRONT - 0.5 ? 'stone' : 'tile'),
    hotspots,
    drops,
    exit: {
      id: 'exit', prompt: SIDES.launderette.next, line: '', at: new Vector3(DOOR.x, 1.1, FRONT), enabled: true, reach: 1.6,
      stand: { x: DOOR.x, z: FRONT - 0.5, yaw: 0 },
      act: async (s) => {
        const leaf = way.leaf;
        const handle = (): Matrix4 => {
          leaf.updateWorldMatrix(true, false);
          return palmAt(leaf.localToWorld(new Vector3(...way.handle)), new Vector3(0, 1, 0), new Vector3(0, 0, 1));
        };
        await s.player.hands.reach('R', handle, new Vector3(0, 0, -1), 'open', { seconds: 0.6 });
        await time.run(0.7, (k) => { way.open(-0.9 * k * k * (3 - 2 * k)); s.player.person.arms.R.palm.copy(handle()); });
        await s.player.hands.letGo('R', new Vector3(0, 0, -1), 0.3);
      },
    },
    actors: [noor, waiting],
    begin: (beat: Beat) => { light(beat.hour ?? 'golden'); },
    baking: (on) => {
      outside.visible = !on;
      diffuser.emissiveIntensity = on ? 5 : 2.4;
      backdrop.color.setScalar(on ? 0.5 : hour === 'golden' ? 0.5 : 0.42);
      for (const o of [noor.person.object, waiting.person.object, theTowel.object, theSock.object] as Object3D[]) o.visible = !on;
    },
    update: (dt, now) => {
      for (const w of washers) w.update(dt, now);
      for (const d of dryers) d.update(dt, now);
      // One tube near the door never quite settles.
      flicker -= dt;
      if (flicker < 0) flicker = 6 + Math.sin(now * 1.7) * 3 + 3;
      flickerTube.emissiveIntensity = flicker < 0.35 && Math.sin(now * 90) > 0 ? 0.5 : 2.4;
      lookAbout -= dt;
      if (lookAbout < 0) {
        // Now and then the person waiting looks up at the machines, then back down.
        sitter.lookTarget = sitter.lookTarget ? null : drumAt.clone().setY(0.9);
        lookAbout = sitter.lookTarget ? 3 + Math.abs(Math.sin(now)) * 3 : 10 + Math.abs(Math.sin(now * 0.7)) * 12;
      }
    },
    reset: () => {
      noor.hands.reset();
      noor.walker.cancel();
      noor.person.lookTarget = null;
      noor.person.place(SPAWN.x, SPAWN.z, SPAWN.yaw);
      sitter.lookTarget = null;
      sitAt();
      lookAbout = 8;
      washers.forEach((w, i) => w.setRunning(RUNNING.includes(i)));
      dryers.forEach((d, i) => d.setRunning(i % 3 !== 1 && i !== 6));
      coinSpot.enabled = true;
      theTowel.fold(0);
      foldAt(0);
      foldSpot.enabled = true;
      towelSpot.enabled = false;
      for (const item of [towelItem, sockItem]) { item.setWorld(item.home); item.captureRest(); item.held = false; }
      way.open(0);
    },
  };
  light('golden');
  place.reset();
  return place;
};
