import {
  Color, CylinderGeometry, DoubleSide, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, Quaternion, Scene,
  SphereGeometry, SpotLight, Vector3, type Object3D,
} from 'three';
import type { Person } from '../character/person';
import type { Beat } from '../play/beats';
import { Item } from '../play/item';
import { SIDES } from '../story/text';
import { actor, floor, freeze, palmAt, pose, surfaceY, wall, windowFrame } from '../world/build';
import { CollisionWorld } from '../world/collision';
import { at, plain, slab } from '../world/kit';
import { painted, rod, seeded } from '../world/models';
import { glazedDoor } from './cafe-props';
import { BOOK_SIZE, BookMass, cat as makeCat, counterBell, DESIGNS, fillRow, floorLamp, globe as makeGlobe, ladder as makeLadder, letter as makeLetter, oldBook, PROUD_BOOK, shelving, spineAtlas, streetView, type Row } from './bookshop-props';
import type { Actor, Cast, Hotspot, Place, PlaceBuilder, Stand } from './place';

/** Narrow and deep: the door and window give onto High Street at +Z. */
const [W, D, H] = [4.2, 9, 3.1];
const FRONT = D / 2;
const WIN = { x: -1.1, y: 0.5, w: 1.6, h: 2.0 };
const DOOR = { x: 1.32, w: 0.92, h: 2.25 };
const SHELF = { depth: 0.32, height: 2.95, levels: [0.12, 0.47, 0.82, 1.17, 1.52, 1.87, 2.22, 2.57] };
const COUNTER = { x0: 0.45, x1: 1.78, z0: -2.55, z1: -1.95, top: 0.95 };
const TABLE = { x: 0, z: 0.7, w: 1.25, d: 0.72, top: 0.76 };
const CHAIR = { x: -1.15, z: -3.4 };
const READ = { x: -0.42, z: -3.05 };
/** Beside the chair's left arm, where a hand can reach its chain from the open floor. */
const LAMP = { x: -0.68, z: -3.85 };
const GLOBE = { x: -1.15, z: 2.45 };
const DISPLAY = { x0: -1.95, x1: -0.25, z0: 3.82, z1: 4.42, top: 0.42 };
const BOOK_Z = 1.8;
/** Where the proud book's own centre sits along the shelf from BOOK_Z. */
const BOOK_SIT = -0.014;
/** A few steps in, so the camera has room behind the player. */
const SPAWN: Stand = { x: DOOR.x - 0.5, z: FRONT - 2.95, yaw: Math.PI - 0.25 };

/** Lines from books, each underlined in pencil by somebody. */
const PASSAGES = [
  ['The sea kept the shape of every boat', 'that crossed it, for a moment,', 'and then let it go.'],
  ['She wrote to him every Thursday,', 'and every Thursday the letter was', 'a little shorter, and a little truer.'],
  ['There are rooms you only find', 'by getting lost in a house', 'you thought you knew.'],
];
const LETTER = ['Dear R,', '', 'I kept the book. I meant to', 'bring it back on the Sunday.', '', 'It is the only thing of yours', 'I could not give back.', '', 'The tide was out all day.', 'I thought of you twice.', '', '- M.'];

const TEXT = {
  book: { prompt: 'Take the book that sticks out', line: '' },
  letter: { prompt: 'Read the letter', line: 'No surname. No address. It was folded into a book and someone kept it.' },
  cat: { prompt: 'Stroke the cat', line: 'She does not wake. One ear turns toward the hand, then away.' },
  globe: { prompt: 'Turn the globe', line: 'Some of the borders on it are gone now. The sea is all where it was.' },
  bell: { prompt: 'Ring the bell', line: 'The owner looks up, nods, and finds the place on the page again.' },
  ladder: { prompt: 'Push the ladder along', line: 'It rolls easily, as if it has done this ten thousand times.' },
  lamp: { prompt: 'Pull the lamp chain', line: 'A pool of warm light, just big enough for one reader.' },
  window: { prompt: 'Look out at the street', line: '' },
};
const WINDOW_LINE = {
  golden: 'Long light across the square. Someone outside stops to read the spines in the window, then walks on.',
  night: 'The square is dark now. From out there this window must look like a lantern.',
  late: 'Nobody out there. The street lamps go on lighting it anyway.',
};

const UP = new Vector3(0, 1, 0);

/** Lying cover up, the bottom edge toward someone facing `yaw`. */
function flat(x: number, y: number, z: number, yaw: number): Matrix4 {
  const q = new Quaternion().setFromAxisAngle(UP, yaw + Math.PI).multiply(new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, 0)));
  return pose(x, y, z, q);
}

/** The owner is the oldest person in the cast when that body exists. */
async function shopkeeper(cast: Cast): Promise<Person> {
  try { return await cast.person('elder'); } catch { return cast.person('owner'); }
}

export const buildBookshop: PlaceBuilder = async ({ kit, cast, time }) => {
  const scene = new Scene();
  scene.background = new Color(0x05070c);
  const fixed = new Group();
  scene.add(fixed);
  const world = new CollisionWorld({ x0: -W / 2, x1: W / 2, z0: -D / 2, z1: FRONT });
  const random = seeded(41);

  const [boards, green, shelfWood, oak, runner, mat, pavement] = await Promise.all([
    kit.surface('wood_floor_worn', { size: 1.4, color: 0x8a6c55 }),
    kit.surface('painted_plaster_wall', { size: 2.2, color: 0x4f6a5a, grey: true, normal: 0.6 }),
    kit.surface('dark_wood', { size: 1.0, color: 0x7a5236, roughness: 0.75, env: 0.6 }),
    kit.surface('oak_veneer_01', { size: 1.1, color: 0xa77d56, roughness: 0.7, env: 0.6 }),
    kit.surface('poly_wool_herringbone', { size: 0.5, color: 0x7d3328, grey: true }),
    kit.surface('poly_wool_herringbone', { size: 0.3, color: 0x6a5338, grey: true }),
    kit.surface('concrete_pavement_02', { size: 1.6, color: 0x8a8580, roughness: 0.8 }),
  ]);
  const brass = plain(0xb08d57, 0.32, 1);
  const ceilingBoards = await kit.surface('dark_wood', { size: 1.2, color: 0x4e3a2a, roughness: 0.85 });
  const frameMat = plain(0x203029, 0.45, 0.1);

  // ------------------------------------------------------------ shell
  fixed.add(floor(W + 0.4, D + 0.4, boards));
  const lid = floor(W + 0.4, D + 0.4, ceilingBoards);
  lid.position.y = H + 0.1;
  fixed.add(lid);
  for (let z = -3.75; z < FRONT; z += 1.5) fixed.add(at(slab(W, 0.16, 0.14, shelfWood, 0.01), 0, H - 0.08, z));
  fixed.add(at(wall(W + 0.3, H, [], green), 0, 0, -D / 2, 0));
  fixed.add(at(wall(W + 0.3, H, [{ x: -WIN.x, y: WIN.y, w: WIN.w, h: WIN.h }, { x: -DOOR.x, y: 0, w: DOOR.w, h: DOOR.h }], green, 0.2), 0, 0, FRONT, Math.PI));
  fixed.add(at(wall(D, H, [], green), -W / 2, 0, 0, Math.PI / 2));
  fixed.add(at(wall(D, H, [], green), W / 2, 0, 0, -Math.PI / 2));
  // Dark panelling under the window and round the door, with a skirting.
  fixed.add(at(slab(WIN.w + 0.2, WIN.y, 0.03, shelfWood, 0.004), WIN.x, WIN.y / 2, FRONT - 0.015));
  fixed.add(at(slab(W, 0.14, 0.03, shelfWood, 0.006), 0, 0.07, FRONT - 0.02));
  // A runner down the middle and a mat by the door.
  fixed.add(at(slab(0.95, 0.012, 6.4, runner, 0.004), 0, 0.006, 0.1));
  fixed.add(at(slab(0.9, 0.016, 0.6, mat, 0.004), DOOR.x, 0.008, FRONT - 0.45));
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

  // ------------------------------------------------------------ the window, the door and the street
  const glass = new MeshPhysicalMaterial({ color: 0xe6eee8, roughness: 0.04, transparent: true, opacity: 0.1, envMapIntensity: 1.2, depthWrite: false });
  const pane = new Mesh(new PlaneGeometry(WIN.w, WIN.h), glass);
  pane.userData.treatAsOpaque = true;
  scene.add(at(pane, WIN.x, WIN.y + WIN.h / 2, FRONT + 0.06, Math.PI));
  fixed.add(at(windowFrame(WIN.w, WIN.h, frameMat, { columns: 3, rows: [WIN.h / 2 - 0.45] }, 0.09), WIN.x, WIN.y + WIN.h / 2, FRONT + 0.06));
  // Gilt lettering on the glass, read backwards from in here.
  const gilt = painted(1024, 256, (c) => {
    c.translate(1024, 0);
    c.scale(-1, 1);
    c.fillStyle = '#d7b15a';
    c.font = '600 92px Georgia, "Times New Roman", serif';
    c.textAlign = 'center';
    c.fillText('TIDEWATER', 512, 120);
    c.font = 'italic 54px Georgia, serif';
    c.fillText('books, new & old', 512, 200);
  });
  const lettering = new Mesh(new PlaneGeometry(1.3, 0.325), new MeshBasicMaterial({ map: gilt, transparent: true, depthWrite: false, color: 0xb09060 }));
  scene.add(at(lettering, WIN.x, WIN.y + WIN.h - 0.55, FRONT + 0.05, Math.PI));
  const doorPane = glass.clone();
  const sign = painted(256, 128, (c) => { c.fillStyle = '#efe6d2'; c.fillRect(0, 0, 256, 128); c.fillStyle = '#2b3a33'; c.font = '600 46px Georgia, serif'; c.textAlign = 'center'; c.fillText('OPEN', 128, 82); });
  const signBack = painted(256, 128, (c) => { c.fillStyle = '#efe6d2'; c.fillRect(0, 0, 256, 128); c.fillStyle = '#2b3a33'; c.font = '600 42px Georgia, serif'; c.textAlign = 'center'; c.fillText('CLOSED', 128, 80); });
  const way = glazedDoor(DOOR.w, DOOR.h, frameMat, doorPane, brass, signBack, sign);
  way.group.position.set(DOOR.x, 0, FRONT + 0.03);
  way.group.rotation.y = Math.PI;
  scene.add(way.group);
  // The bell on its spring above the door.
  const spring = rod(0.003, 0.14, brass);
  spring.rotation.z = Math.PI / 2;
  fixed.add(at(spring, DOOR.x + 0.3, DOOR.h + 0.1, FRONT - 0.08));
  const doorBell = new Mesh(new SphereGeometry(0.035, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), brass);
  doorBell.rotation.x = Math.PI;
  fixed.add(at(doorBell, DOOR.x + 0.23, DOOR.h + 0.06, FRONT - 0.08));
  // Outside: the pavement, the road, the far pavement, then the square painted at its real distance.
  const tarmac = await kit.surface('asphalt_02', { size: 2.2, color: 0x55524f, roughness: 0.7 });
  fixed.add(at(slab(30, 0.1, 3.1, pavement, 0.004), 0, -0.05 + 0.12, FRONT + 1.55));
  fixed.add(at(slab(30, 0.1, 7, tarmac, 0.004), 0, -0.05, FRONT + 6.5));
  fixed.add(at(slab(30, 0.1, 3, pavement, 0.004), 0, -0.05 + 0.12, FRONT + 11.5));
  const views = { golden: streetView('golden'), night: streetView('night'), late: streetView('late') };
  const backdrop = new MeshBasicMaterial({ map: views.golden });
  scene.add(at(new Mesh(new PlaneGeometry(34, 14.2), backdrop), 0, 7.1 + 0.07, FRONT + 13, Math.PI));

  // ------------------------------------------------------------ shelves and books
  const atlas = spineAtlas();
  const books = new BookMass();
  const backing = plain(0x2a1f17, 0.9);
  const rows = (length: number, skip?: (level: number) => [number, number][] | undefined): Row[] => SHELF.levels.map((y, i) => ({
    x0: -length / 2 + 0.03, x1: length / 2 - 0.03, y, front: -0.02, depth: SHELF.depth - 0.03, clear: (SHELF.levels[i + 1] ?? SHELF.height - 0.09) - y - 0.024, skip: skip?.(y),
  }));
  const run = (length: number, x: number, z: number, yaw: number, skip?: (level: number) => [number, number][] | undefined, from = 0): Group => {
    const s = shelving(length, SHELF.height, SHELF.depth, shelfWood, backing, SHELF.levels);
    s.group.position.set(x, 0, z);
    s.group.rotation.y = yaw;
    fixed.add(s.group);
    s.group.updateMatrixWorld(true);
    const m = s.group.matrixWorld;
    for (const row of rows(length, skip).slice(from)) {
      // Each bay is filled on its own, between its uprights.
      for (const [a, b] of s.bays) fillRow(books, { ...row, x0: a + 0.004, x1: b - 0.004 }, m, random);
    }
    return s.group;
  };
  const westLen = 7.58;
  run(westLen, -W / 2 + SHELF.depth, -0.39, Math.PI / 2);
  // The book with its spine sticking out is on the east wall at chest height.
  const eastLen = 5.0;
  const eastZ = 0.9;
  run(eastLen, W / 2 - SHELF.depth, eastZ, -Math.PI / 2, (y) => (y === 1.17 ? [[BOOK_Z - eastZ + BOOK_SIT + PROUD_BOOK.gap[0], BOOK_Z - eastZ + BOOK_SIT + PROUD_BOOK.gap[1]]] : undefined));
  run(1.6, W / 2 - SHELF.depth, -3.5, -Math.PI / 2);
  run(2.38, -0.59, -D / 2 + SHELF.depth, 0);
  // Above the stockroom door, a single shelf of boxed sets.
  world.box('shelves-w', -W / 2 + SHELF.depth / 2, -0.39, SHELF.depth + 0.04, westLen, { y1: H, camera: true });
  world.box('shelves-e', W / 2 - SHELF.depth / 2, eastZ, SHELF.depth + 0.04, eastLen, { y1: H, camera: true });
  world.box('shelves-e2', W / 2 - SHELF.depth / 2, -3.5, SHELF.depth + 0.04, 1.6, { y1: H, camera: true });
  world.box('shelves-n', -0.59, -D / 2 + SHELF.depth / 2, 2.38, SHELF.depth + 0.04, { y1: H, camera: true });
  // Stockroom: a curtain over a doorway at the back.
  const curtainCloth = await kit.surface('rough_linen', { size: 0.5, color: 0x5a2f2a, grey: true });
  fixed.add(at(slab(0.82, 2.15, 0.03, curtainCloth, 0.01), 1.2, 1.1, -D / 2 + 0.06));
  for (let i = 0; i < 6; i++) fixed.add(at(slab(0.05, 2.1, 0.04, curtainCloth, 0.02), 0.84 + i * 0.14, 1.1, -D / 2 + 0.085));
  const curtainRod = rod(0.012, 0.95, brass);
  curtainRod.rotation.z = Math.PI / 2;
  fixed.add(at(curtainRod, 1.2, 2.2, -D / 2 + 0.1));

  // ------------------------------------------------------------ the counter, till and bell
  const cw = COUNTER.x1 - COUNTER.x0;
  const cx = (COUNTER.x0 + COUNTER.x1) / 2;
  const cz = (COUNTER.z0 + COUNTER.z1) / 2;
  fixed.add(at(slab(cw, COUNTER.top - 0.04, COUNTER.z1 - COUNTER.z0 - 0.06, shelfWood, 0.01), cx, (COUNTER.top - 0.04) / 2, cz));
  fixed.add(at(slab(cw + 0.06, 0.04, COUNTER.z1 - COUNTER.z0 + 0.04, oak, 0.008), cx, COUNTER.top - 0.02, cz));
  for (let i = 0; i < 4; i++) fixed.add(at(slab(cw / 4 - 0.08, 0.6, 0.012, shelfWood, 0.006), COUNTER.x0 + cw / 8 + (i * cw) / 4, 0.42, COUNTER.z1 - 0.025));
  world.box('counter', cx, cz, cw, COUNTER.z1 - COUNTER.z0, { y1: COUNTER.top });
  await kit.put(fixed, 'CashRegister_01', 1.45, COUNTER.top, cz - 0.05, Math.PI, { scale: 0.55 });
  const BELL = new Vector3(0.82, COUNTER.top, COUNTER.z1 - 0.14);
  const bell = counterBell(brass);
  fixed.add(at(bell, BELL.x, BELL.y, BELL.z));
  // A green banker's lamp at the end, a spike of receipts, a pencil.
  const shadeGlow = new MeshStandardMaterial({ color: 0x1d4a32, emissive: 0xffd9a0, emissiveIntensity: 0.25, roughness: 0.25, metalness: 0.1, side: DoubleSide });
  const banker = new Group();
  banker.add(at(new Mesh(new CylinderGeometry(0.07, 0.08, 0.02, 24), brass), 0, 0.01, 0));
  banker.add(at(rod(0.007, 0.3, brass), 0, 0.16, 0));
  const shade = new Mesh(new CylinderGeometry(0.05, 0.06, 0.24, 24, 1, true, 0, Math.PI), shadeGlow);
  shade.rotation.set(0, 0, Math.PI / 2);
  banker.add(at(shade, 0, 0.32, -0.02));
  fixed.add(at(banker, 1.68, COUNTER.top, cz - 0.12));
  const spike = rod(0.002, 0.12, brass);
  fixed.add(at(spike, 1.12, COUNTER.top + 0.06, cz - 0.15));
  for (let i = 0; i < 5; i++) fixed.add(at(slab(0.07, 0.0008, 0.11, plain(0xece4d0, 0.9), 0.0004), 1.12, COUNTER.top + 0.01 + i * 0.008, cz - 0.15, random() * 0.6));
  for (let i = 0; i < 4; i++) {
    const m = new Matrix4().compose(new Vector3(0.62, COUNTER.top, cz - 0.08 - i * 0.002), new Quaternion().setFromEuler(new Euler(0, 0.1 * i, Math.PI / 2)), new Vector3(1, 1, 1));
    m.premultiply(new Matrix4().makeTranslation(0, i * 0.035 + 0.0175, 0));
    books.add(m, 0.035, 0.24 - i * 0.02, 0.17, Math.floor(random() * DESIGNS), 0.95);
  }

  // ------------------------------------------------------------ the table of things left behind
  const tableTop = TABLE.top;
  fixed.add(at(slab(TABLE.w, 0.04, TABLE.d, oak, 0.01), TABLE.x, tableTop - 0.02, TABLE.z));
  fixed.add(at(slab(TABLE.w - 0.12, 0.08, TABLE.d - 0.12, shelfWood, 0.006), TABLE.x, tableTop - 0.08, TABLE.z));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) fixed.add(at(slab(0.05, tableTop - 0.04, 0.05, shelfWood, 0.008), TABLE.x + sx * (TABLE.w / 2 - 0.07), (tableTop - 0.04) / 2, TABLE.z + sz * (TABLE.d / 2 - 0.07)));
  world.box('table', TABLE.x, TABLE.z, TABLE.w, TABLE.d, { y1: tableTop });
  const card = painted(512, 256, (c) => {
    c.fillStyle = '#efe6d0';
    c.fillRect(0, 0, 512, 256);
    c.fillStyle = '#2d2a26';
    c.font = 'italic 50px "Snell Roundhand", "Segoe Script", "Bradley Hand", cursive';
    c.textAlign = 'center';
    c.fillText('Left behind in books', 256, 110);
    c.font = '26px Georgia, serif';
    c.fillText('found between the pages. take one, leave one.', 256, 178);
  });
  const tent = new Group();
  for (const s of [-1, 1]) {
    const face = new Mesh(new PlaneGeometry(0.24, 0.12), new MeshStandardMaterial({ map: card, roughness: 0.85, side: DoubleSide }));
    face.position.set(0, 0.058, s * 0.022);
    face.rotation.x = s * 0.36;
    if (s < 0) face.rotation.y = Math.PI;
    tent.add(face);
  }
  fixed.add(at(tent, TABLE.x - 0.3, tableTop, TABLE.z - 0.18, 0.1));
  // What people found: postcards, a ticket, a pressed flower, photo strips, bookmarks, a list.
  const scrap = (w: number, h: number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void, x: number, z: number, yaw: number, lift = 0): void => {
    const W2 = Math.round(w * 2000);
    const H2 = Math.round(h * 2000);
    const tex = painted(W2, H2, (c) => draw(c, W2, H2));
    const m = new Mesh(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: tex, roughness: 0.85, envMapIntensity: 0.3 }));
    m.rotation.set(-Math.PI / 2, 0, yaw);
    m.receiveShadow = true;
    fixed.add(at(m, TABLE.x + x, tableTop + 0.0012 + lift, TABLE.z + z));
  };
  scrap(0.15, 0.1, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#9fc2d6'); g.addColorStop(0.55, '#e9d3a8'); g.addColorStop(0.56, '#4f7c8c'); g.addColorStop(1, '#2f5664');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff8e8'; c.font = `italic ${h * 0.14}px Georgia`; c.fillText('Greetings from the coast', w * 0.06, h * 0.18);
  }, 0.33, -0.1, 0.25);
  scrap(0.14, 0.095, (c, w, h) => {
    c.fillStyle = '#efe7d6'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#7a8a9a'; c.lineWidth = 2; c.beginPath(); c.moveTo(w * 0.55, h * 0.1); c.lineTo(w * 0.55, h * 0.9); c.stroke();
    c.fillStyle = '#2e3b55'; c.font = `italic ${h * 0.1}px "Bradley Hand", cursive`;
    ['Weather fine.', 'Sea too cold.', 'Wish you', 'were here. A.'].forEach((l, i) => c.fillText(l, w * 0.06, h * (0.25 + i * 0.16)));
  }, 0.12, 0.08, -0.35, 0.0006);
  scrap(0.09, 0.045, (c, w, h) => {
    c.fillStyle = '#e9c9a0'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#7a2e24'; c.font = `600 ${h * 0.22}px Helvetica, Arial`; c.fillText('HARBOR — CITY', w * 0.06, h * 0.32);
    c.fillStyle = '#3b2a22'; c.font = `${h * 0.18}px Helvetica`; c.fillText('ADULT SINGLE  14 MAR', w * 0.06, h * 0.62); c.fillText('NOT VALID FOR RETURN', w * 0.06, h * 0.88);
  }, -0.12, 0.2, 0.6);
  scrap(0.05, 0.16, (c, w, h) => {
    c.fillStyle = '#1e1c22'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) { c.fillStyle = `rgb(${150 + i * 10},${140 + i * 8},${130})`; c.fillRect(w * 0.1, h * (0.03 + i * 0.245), w * 0.8, h * 0.21); c.fillStyle = 'rgba(30,25,25,0.6)'; c.beginPath(); c.ellipse(w * 0.4, h * (0.12 + i * 0.245), w * 0.18, h * 0.07, 0, 0, 7); c.fill(); c.beginPath(); c.ellipse(w * 0.64, h * (0.13 + i * 0.245), w * 0.16, h * 0.065, 0, 0, 7); c.fill(); }
  }, 0.45, 0.18, -0.2);
  scrap(0.045, 0.17, (c, w, h) => {
    c.fillStyle = '#7a2e3a'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#d9b35c'; c.lineWidth = 2; c.strokeRect(4, 4, w - 8, h - 8);
    c.fillStyle = '#d9b35c'; c.font = `italic ${w * 0.3}px Georgia`; c.save(); c.translate(w * 0.62, h * 0.85); c.rotate(-Math.PI / 2); c.fillText('read slowly', 0, 0); c.restore();
  }, -0.42, 0.05, 0.1);
  // A pressed flower: a few flattened petals and a stem.
  scrap(0.08, 0.11, (c, w, h) => {
    c.fillStyle = '#ece3cf'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#6b7a4a'; c.lineWidth = 3; c.beginPath(); c.moveTo(w * 0.5, h * 0.95); c.quadraticCurveTo(w * 0.4, h * 0.6, w * 0.52, h * 0.35); c.stroke();
    for (let i = 0; i < 6; i++) { c.fillStyle = 'rgba(150,80,110,0.75)'; c.beginPath(); c.ellipse(w * 0.52 + Math.cos(i) * w * 0.13, h * 0.3 + Math.sin(i) * h * 0.08, w * 0.12, h * 0.05, i, 0, 7); c.fill(); }
  }, -0.2, -0.2, 0.3);
  scrap(0.07, 0.12, (c, w, h) => {
    c.fillStyle = '#f4f0e4'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(120,150,190,0.6)'; for (let y = h * 0.15; y < h; y += h * 0.09) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    c.fillStyle = '#333'; c.font = `${h * 0.075}px "Bradley Hand", cursive`;
    ['eggs', 'lemons', 'stamps', 'call Dad', 'bulb (bathroom)'].forEach((l, i) => c.fillText(l, w * 0.1, h * (0.22 + i * 0.09)));
  }, 0.0, 0.25, -0.15);
  for (let i = 0; i < 3; i++) {
    const m = new Matrix4().compose(new Vector3(TABLE.x - 0.48, tableTop + i * 0.03 + 0.015, TABLE.z + 0.22), new Quaternion().setFromEuler(new Euler(0, 0.2 - i * 0.15, Math.PI / 2)), new Vector3(1, 1, 1));
    books.add(m, 0.03, 0.21, 0.15, Math.floor(random() * DESIGNS));
  }

  // ------------------------------------------------------------ reading corner
  await kit.put(fixed, 'mid_century_lounge_chair', CHAIR.x, 0, CHAIR.z, 0.55);
  world.box('chair', CHAIR.x, CHAIR.z, 0.9, 0.9, { yaw: 0.55, y1: 1 });
  const side = await kit.put(fixed, 'round_wooden_table_02', READ.x, 0, READ.z, 0.3, { scale: 0.72 });
  world.post('reading-table', READ.x, READ.z, 0.32, 0.6);
  const readTop = surfaceY(side, READ.x + 0.02, READ.z + 0.02);
  // A cup left on the reading table, and two books waiting.
  const cupMat = plain(0xe9e1d2, 0.3);
  const cup = new Mesh(new CylinderGeometry(0.04, 0.032, 0.075, 24), cupMat);
  fixed.add(at(cup, READ.x - 0.12, readTop + 0.0375, READ.z + 0.05));
  fixed.add(at(new Mesh(new CylinderGeometry(0.07, 0.07, 0.008, 24), cupMat), READ.x - 0.12, readTop + 0.004, READ.z + 0.05));
  for (let i = 0; i < 2; i++) {
    const m = new Matrix4().compose(new Vector3(READ.x + 0.16, readTop + i * 0.032 + 0.016, READ.z - 0.06), new Quaternion().setFromEuler(new Euler(0, 0.6 + i * 0.3, Math.PI / 2)), new Vector3(1, 1, 1));
    books.add(m, 0.032, 0.22, 0.15, Math.floor(random() * DESIGNS));
  }
  const lampGlow = new MeshStandardMaterial({ color: 0xe8d2a8, emissive: 0xffb466, emissiveIntensity: 1.6, side: DoubleSide, roughness: 0.9 });
  const standard = floorLamp(brass, lampGlow);
  fixed.add(at(standard, LAMP.x, 0, LAMP.z));
  world.post('lamp', LAMP.x, LAMP.z, 0.18, 1.6);

  // ------------------------------------------------------------ window display
  fixed.add(at(slab(DISPLAY.x1 - DISPLAY.x0, DISPLAY.top, DISPLAY.z1 - DISPLAY.z0, shelfWood, 0.01), (DISPLAY.x0 + DISPLAY.x1) / 2, DISPLAY.top / 2, (DISPLAY.z0 + DISPLAY.z1) / 2));
  fixed.add(at(slab(DISPLAY.x1 - DISPLAY.x0 - 0.04, 0.01, DISPLAY.z1 - DISPLAY.z0 - 0.04, plain(0x6d3a2c, 0.95), 0.003), (DISPLAY.x0 + DISPLAY.x1) / 2, DISPLAY.top + 0.005, (DISPLAY.z0 + DISPLAY.z1) / 2));
  world.box('display', (DISPLAY.x0 + DISPLAY.x1) / 2, (DISPLAY.z0 + DISPLAY.z1) / 2, DISPLAY.x1 - DISPLAY.x0, DISPLAY.z1 - DISPLAY.z0 + 0.1, { y1: DISPLAY.top });
  // Books stood up on little easels, faces to the street.
  for (const [i, x] of [-1.75, -1.42, -1.1].entries()) {
    const m = new Matrix4().compose(new Vector3(x, DISPLAY.top + 0.01, DISPLAY.z0 + 0.32), new Quaternion().setFromEuler(new Euler(0.25, Math.PI / 2, 0, 'YXZ')), new Vector3(1, 1, 1));
    books.add(m, 0.03, 0.23 + i * 0.02, 0.16, Math.floor(random() * DESIGNS));
    fixed.add(at(slab(0.012, 0.16, 0.012, brass, 0.003), x, DISPLAY.top + 0.08, DISPLAY.z0 + 0.4));
  }
  // The cat's stack, in the corner of the window where the sun lands, near the front edge of the
  // display so she can be stroked standing up (from the middle it took a bow over the display).
  const STACK = new Vector3(-0.62, DISPLAY.top + 0.01, DISPLAY.z0 + 0.15);
  let stackY = STACK.y;
  for (const [i, [t, w, d]] of [[0.05, 0.34, 0.26], [0.045, 0.31, 0.24], [0.04, 0.3, 0.23], [0.038, 0.27, 0.2]].entries()) {
    const m = new Matrix4().compose(new Vector3(STACK.x + w / 2, stackY + t / 2, STACK.z), new Quaternion().setFromEuler(new Euler(0, 0.12 - i * 0.09, Math.PI / 2)), new Vector3(1, 1, 1));
    books.add(m, t, w, d, Math.floor(random() * DESIGNS));
    stackY += t;
  }
  const kitty = makeCat();
  kitty.group.position.set(STACK.x, stackY, STACK.z);
  kitty.group.rotation.y = 2.6;
  scene.add(kitty.group);

  // ------------------------------------------------------------ globe and ladder
  const theGlobe = makeGlobe(shelfWood, brass);
  theGlobe.group.position.set(GLOBE.x, 0, GLOBE.z);
  scene.add(theGlobe.group);
  world.post('globe', GLOBE.x, GLOBE.z, 0.32, 1.2);
  const RAIL = { x: -W / 2 + SHELF.depth + 0.05, y: 2.82, z0: -4.0, z1: 3.2 };
  const rail = rod(0.012, RAIL.z1 - RAIL.z0, brass);
  rail.rotation.x = Math.PI / 2;
  fixed.add(at(rail, RAIL.x, RAIL.y, (RAIL.z0 + RAIL.z1) / 2));
  for (let z = RAIL.z0; z <= RAIL.z1 + 0.01; z += 1.2) fixed.add(at(slab(0.06, 0.02, 0.02, brass, 0.004), RAIL.x - 0.03, RAIL.y, z));
  const steps = makeLadder(RAIL.y, oak, brass);
  steps.rotation.y = Math.PI / 2;
  scene.add(steps);
  const LADDER_Z = [-2.3, -0.75];
  const ladderFoot = RAIL.x + RAIL.y * Math.tan(0.26);
  let ladderZ = LADDER_Z[0];
  let ladderFrom = ladderZ;
  let ladderTo = ladderZ;
  const ladderBlock = world.box('ladder', (RAIL.x + ladderFoot) / 2, ladderZ, ladderFoot - RAIL.x + 0.1, 0.55, { y1: 2.8, moving: true });
  const setLadder = (z: number): void => {
    ladderZ = z;
    steps.position.set(ladderFoot, 0, z);
    ladderBlock.z = z;
  };

  // ------------------------------------------------------------ lights
  const pendantGlow = new MeshStandardMaterial({ color: 0xf3ebdd, emissive: 0xffd7a8, emissiveIntensity: 2.2, roughness: 0.4 });
  const cordMat = plain(0x1a1a1a, 0.6);
  const pendants: PointLight[] = [];
  for (const z of [2.6, 0.1, -2.4]) {
    const y = 2.45;
    scene.add(at(new Mesh(new SphereGeometry(0.13, 32, 20), pendantGlow), 0, y, z));
    fixed.add(at(new Mesh(new CylinderGeometry(0.04, 0.05, 0.06, 20), brass), 0, y + 0.14, z));
    fixed.add(at(rod(0.004, H - y - 0.17, cordMat), 0, (H + y + 0.17) / 2, z));
    const p = new PointLight(0xffd4a0, 3.2, 6, 1.6);
    p.position.set(0, y - 0.05, z);
    scene.add(p);
    pendants.push(p);
  }
  const shadowed = (l: SpotLight, size = 1024): void => {
    l.castShadow = true;
    l.shadow.mapSize.setScalar(size);
    l.shadow.camera.near = 0.1;
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.02;
    l.shadow.radius = 5;
  };
  // A wide downlight from the middle of the ceiling, so things sit on the floor with a shadow.
  const wash = new SpotLight(0xffd9b0, 14, 9, 1.25, 0.9, 1.5);
  wash.position.set(0, H - 0.15, 0.1);
  wash.target.position.set(0, 0, -0.2);
  scene.add(wash, wash.target);
  shadowed(wash);
  const reading = new SpotLight(0xffbd7a, 10, 5, 1.1, 0.85, 1.6);
  reading.position.set(LAMP.x + 0.05, 1.45, LAMP.z + 0.05);
  reading.target.position.set(CHAIR.x + 0.3, 0.4, CHAIR.z + 0.4);
  scene.add(reading, reading.target);
  shadowed(reading);
  const readingGlow = new PointLight(0xffb070, 1.4, 3, 1.7);
  readingGlow.position.set(LAMP.x, 1.62, LAMP.z);
  scene.add(readingGlow);
  const bankerLight = new PointLight(0xffd9a0, 1.2, 2.6, 1.8);
  bankerLight.position.set(1.62, COUNTER.top + 0.25, cz);
  scene.add(bankerLight);
  // The sun, low over the square in the afternoon; a street lamp after dark.
  const outside = new SpotLight(0xffc48a, 260, 22, 0.32, 0.35, 1.4);
  outside.target.position.set(-0.6, 0, 1.6);
  scene.add(outside, outside.target);
  shadowed(outside, 2048);
  // Light that has come in the window and bounced: warm and soft.
  const fill = new PointLight(0xffc08a, 2, 6, 1.4);
  fill.position.set(WIN.x, 1.5, FRONT - 1.0);
  scene.add(fill);

  // ------------------------------------------------------------ things to take
  const bookColours = [0x5b2a2a, 0x2c4057, 0x3d5a3e];
  const volume = oldBook(bookColours[1], 'The Quiet\nHarbour');
  // It comes off the shelf the way a book does: drawn straight out by the spine for its own
  // depth (back edge clear of the shelf face), and only then turned to read.
  volume.pull = new Vector3(-PROUD_BOOK.pull, 0, 0);
  const shelfBook = pose(W / 2 - SHELF.depth + BOOK_SIZE[0] / 2 - PROUD_BOOK.proud, 1.17 + BOOK_SIZE[1] / 2, BOOK_Z + BOOK_SIT);
  shelfBook.decompose(volume.object.position, volume.object.quaternion, volume.object.scale);
  scene.add(volume.object);
  const bookItem = new Item(volume);
  const note = makeLetter(LETTER);
  const LETTER_YAW = 0;
  const tableLetter = flat(TABLE.x + 0.12, tableTop + 0.002, TABLE.z - 0.25, LETTER_YAW);
  tableLetter.decompose(note.object.position, note.object.quaternion, note.object.scale);
  scene.add(note.object);
  const letterItem = new Item(note);

  // Small things only add shadow passes; contact shading comes from the bounce light.
  fixed.updateMatrixWorld(true);
  fixed.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.geometry.computeBoundingSphere();
    if (m.geometry.boundingSphere!.radius * o.matrixWorld.getMaxScaleOnAxis() < 0.1) m.castShadow = false;
  });
  freeze(fixed);
  freeze(way.group, (o) => o === way.leaf);
  scene.add(books.mesh(atlas));

  // ------------------------------------------------------------ people
  const noor = actor('noor', await cast.person('noor'), world, time);
  const keeper: Actor = actor('owner', await shopkeeper(cast), world, time);
  noor.walker.others = [keeper.walker];
  keeper.walker.others = [noor.walker];
  scene.add(noor.person.object, keeper.person.object);
  const reads = keeper.person.style === 'f' ? 'f_documents_check' : 'm_documents_check';
  const POSTS: Stand[] = [
    { x: 1.18, z: -3.05, yaw: 0 },
    { x: W / 2 - SHELF.depth - 0.5, z: 0.2, yaw: Math.PI / 2 },
    { x: 0.25, z: -3.75, yaw: Math.PI },
  ];
  let post = 0;
  let busy = false;
  let dwell = 6;
  let ownerRun = 0;
  const settle = (): void => {
    // Reading behind the counter; at the shelves, a hand goes up now and then to straighten a row.
    keeper.person.play(reads, { loop: true, upperBody: true, fade: 0.8, from: random() * 4 });
    if (post === 0) return;
    const run = ownerRun;
    void (async () => {
      try {
        await time.wait(2.5);
        if (run !== ownerRun) return;
        keeper.person.stopActs(0.6);
        const p = keeper.person.position;
        const shelfAt = (): Matrix4 => {
          const f = new Vector3(Math.sin(keeper.person.yaw), 0, Math.cos(keeper.person.yaw));
          return palmAt(new Vector3(p.x + f.x * 0.42, 1.45, p.z + f.z * 0.42 + 0.08), new Vector3(0, 1, 0), f.clone().negate().add(new Vector3(0, 0, 0.3)));
        };
        await keeper.hands.reach('R', shelfAt, new Vector3(-Math.sin(keeper.person.yaw), 0, -Math.cos(keeper.person.yaw)), 'open', { seconds: 0.9 });
        await time.wait(1.4);
        await keeper.hands.letGo('R', new Vector3(0, -1, 0), 0.7);
        if (run === ownerRun) keeper.person.play(reads, { loop: true, upperBody: true, fade: 0.8 });
      } catch { /* cancelled */ }
    })();
  };
  const wander = (): void => {
    busy = true;
    const run = ++ownerRun;
    keeper.person.stopActs(0.5);
    post = (post + 1 + (random() < 0.3 ? 1 : 0)) % POSTS.length;
    const s = POSTS[post];
    void keeper.walker.goTo(s.x, s.z, s.yaw, 0.85).then(() => {
      if (run !== ownerRun) return;
      busy = false;
      dwell = 18 + random() * 20;
      settle();
    });
  };
  let glanceFor = 0;
  const glance = (seconds: number): void => {
    glanceFor = seconds;
    keeper.person.lookTarget = noor.person.position.clone().add(new Vector3(0, 1.55, 0));
  };

  // ------------------------------------------------------------ hotspots
  const spot = (id: keyof typeof TEXT, h: Omit<Hotspot, 'id' | 'prompt' | 'line' | 'enabled'>): Hotspot => ({ id, prompt: TEXT[id].prompt, line: TEXT[id].line, enabled: true, ...h });
  let passage = 0;
  let lampOn = true;
  // Where the stroking and the sweep start, set before the reach so the hand goes there first.
  kitty.group.updateMatrixWorld(true);
  // Only the near half of her, head and shoulders: the display is in the way of standing closer,
  // and the far half would take a bow over the stack to reach.
  const CAT_STROKE = { from: 0.17, length: 0.09 };
  const catPalm = kitty.group.localToWorld(new Vector3(CAT_STROKE.from, 0.2, 0.01));
  const globePalm = new Vector3(GLOBE.x + 0.17, theGlobe.centre.y + 0.22, GLOBE.z + 0.14);
  const bookSpot = spot('book', {
    at: new Vector3(W / 2 - SHELF.depth - 0.03, 1.27, BOOK_Z), stand: { x: W / 2 - SHELF.depth - 0.55, z: BOOK_Z - 0.08, yaw: Math.PI / 2 }, item: bookItem,
    act: async (s) => {
      // Open it at the page someone marked, and read the line.
      const lines = PASSAGES[passage % PASSAGES.length];
      volume.write(lines);
      bookSpot.line = `"${lines.join(' ')}"`;
      passage++;
      s.sound('page', volume.object.position);
      await time.run(0.9, (k) => volume.open(k * k * (3 - 2 * k) * 0.92));
    },
  });
  const letterSpot = spot('letter', { at: new Vector3(TABLE.x + 0.12, tableTop + 0.03, TABLE.z - 0.25), stand: { x: TABLE.x + 0.05, z: TABLE.z - 0.66, yaw: 0 }, item: letterItem, act: async (s) => { s.sound('paper', note.object.position); } });
  const hotspots: Hotspot[] = [
    bookSpot,
    letterSpot,
    spot('cat', {
      at: new Vector3(STACK.x, stackY + 0.15, STACK.z), stand: { x: STACK.x - 0.05, z: DISPLAY.z0 - 0.22, yaw: 0.3 }, reach: 1.0,
      touch: {
        side: 'R', palm: () => palmAt(catPalm, new Vector3(-0.3, 0, 1).normalize(), new Vector3(0, -1, 0)), approach: new Vector3(0, 1, -0.3), fingers: 'open', seconds: 3.4, sound: 'cloth',
        during: (k) => {
          // Slow strokes from the head toward the tail.
          const stroke = (k * 2.2) % 1;
          const base = kitty.group.localToWorld(new Vector3(CAT_STROKE.from - stroke * CAT_STROKE.length, 0.2 - Math.sin(stroke * Math.PI) * 0.01, 0.01));
          catPalm.copy(base);
          kitty.stroke(1);
        },
      },
      shot: { position: new Vector3(STACK.x + 0.95, 1.25, STACK.z - 1.1), target: new Vector3(STACK.x, stackY + 0.05, STACK.z), fov: 40 },
    }),
    spot('globe', {
      at: theGlobe.centre.clone().add(new Vector3(GLOBE.x, 0, GLOBE.z)), stand: { x: GLOBE.x + 0.56, z: GLOBE.z - 0.05, yaw: -Math.PI / 2 },
      touch: {
        side: 'R', palm: () => palmAt(globePalm, new Vector3(-1, 0, -0.3).normalize(), new Vector3(-0.5, -1, 0).normalize()), approach: new Vector3(0.3, 1, 0), fingers: 'open', seconds: 1.6,
        during: (k) => {
          // The hand sweeps across the near side and sets it turning.
          globePalm.set(GLOBE.x + 0.17, theGlobe.centre.y + 0.22, GLOBE.z + 0.14 - k * 0.28);
          if (k > 0.3) theGlobe.spin = Math.max(theGlobe.spin, 2.6);
        },
      },
      shot: { position: new Vector3(GLOBE.x + 1.1, 1.45, GLOBE.z - 0.9), target: new Vector3(GLOBE.x, 0.95, GLOBE.z), fov: 42 },
    }),
    spot('bell', {
      at: BELL.clone().add(new Vector3(0, 0.06, 0)), stand: { x: BELL.x + 0.05, z: COUNTER.z1 + 0.45, yaw: Math.PI },
      touch: {
        side: 'R', palm: () => palmAt(new Vector3(BELL.x, BELL.y + 0.1, BELL.z), new Vector3(0, 0, -1), new Vector3(0, -1, 0)), approach: new Vector3(0, 1, 0.3), fingers: 'point', seconds: 0.6, sound: 'desk-bell',
      },
      act: async () => { glance(4); },
    }),
    spot('ladder', {
      at: new Vector3(ladderFoot - 0.2, 1.1, ladderZ), stand: { x: ladderFoot + 0.32, z: ladderZ + 0.05, yaw: -Math.PI / 2 }, reach: 1.4,
      touch: {
        side: 'R', palm: () => palmAt(new Vector3(ladderFoot - 0.3, 1.15, ladderZ + 0.22), new Vector3(0, 1, 0), new Vector3(-1, 0, 0)), approach: new Vector3(1, 0, 0), fingers: 'open', seconds: 1.8, sound: 'touch',
        during: (k) => setLadder(ladderFrom + (ladderTo - ladderFrom) * k * k * (3 - 2 * k)),
      },
    }),
    spot('lamp', {
      at: new Vector3(LAMP.x + 0.04, 1.3, LAMP.z), stand: { x: LAMP.x + 0.38, z: LAMP.z + 0.25, yaw: -2.2 },
      touch: { side: 'L', palm: () => palmAt(new Vector3(LAMP.x + 0.04, 1.26, LAMP.z), new Vector3(0, 1, 0), new Vector3(-0.7, 0, -0.7)), approach: new Vector3(0.7, 0, 0.7), fingers: 'point', seconds: 0.5, sound: 'tap' },
      act: async () => {
        lampOn = !lampOn;
        const from = lampOn ? 0 : 1;
        await time.run(0.25, (k) => setLamp(from + (lampOn ? k : -k)));
        hotspots[6].line = lampOn ? TEXT.lamp.line : 'The corner goes back to the evening.';
      },
    }),
    spot('window', {
      // The west end of the window, well clear of the cat, which has its own place further east.
      at: new Vector3(WIN.x - 0.35, 1.4, FRONT), stand: { x: WIN.x - 0.35, z: DISPLAY.z0 - 0.47, yaw: 0.05 },
      shot: { position: new Vector3(WIN.x + 1.3, 1.6, FRONT - 1.6), target: new Vector3(WIN.x - 0.4, 1.3, FRONT + 3), fov: 50 },
    }),
  ];
  const ladderSpot = hotspots[5];
  // Before each push, decide which way it goes and put the hand on the side it is pushed from.
  ladderSpot.act = async () => {};
  const ladderTouch = ladderSpot.touch!;
  const before = ladderTouch.during!;
  let pushing = false;
  ladderTouch.during = (k) => {
    if (!pushing) { pushing = true; ladderFrom = ladderZ; ladderTo = ladderZ < (LADDER_Z[0] + LADDER_Z[1]) / 2 ? LADDER_Z[1] : LADDER_Z[0]; }
    before(k);
    if (k >= 1) pushing = false;
  };
  ladderSpot.act = async () => {
    pushing = false;
    ladderSpot.at.set(ladderFoot - 0.2, 1.1, ladderZ);
    Object.assign(ladderSpot.stand, { x: ladderFoot + 0.32, z: ladderZ + 0.05 });
  };

  const setLamp = (k: number): void => {
    reading.intensity = 10 * k;
    readingGlow.intensity = 1.4 * k;
    lampGlow.emissiveIntensity = 0.15 + 1.45 * k;
  };

  const counterAt = (item: Item): Matrix4 => item.id === 'letter' ? flat(1.05, COUNTER.top + 0.001, COUNTER.z1 - 0.18, Math.PI) : flat(1.0, COUNTER.top, COUNTER.z1 - 0.2, Math.PI - 0.15);
  const drops: Place['drops'] = [
    {
      id: 'reading', prompt: 'Put it on the reading table', accepts: ['book'], at: new Vector3(READ.x, readTop + 0.05, READ.z), reach: 1.3,
      stand: { x: READ.x + 0.15, z: READ.z + 0.62, yaw: Math.PI }, where: () => flat(READ.x + 0.08, readTop, READ.z + 0.1, Math.PI + 0.3),
      line: 'Left open at the page, for whoever sits here next.',
      onPlaced: () => { volume.open(0.0); },
    },
    {
      id: 'counter', prompt: 'Leave it on the counter', accepts: ['book', 'letter'], at: new Vector3(1.0, COUNTER.top + 0.05, COUNTER.z1 - 0.2), reach: 1.3,
      stand: { x: 1.02, z: COUNTER.z1 + 0.45, yaw: Math.PI }, where: counterAt, line: '',
      onPlaced: (item) => {
        drops[1].line = item.id === 'letter' ? 'The owner reads the first line, folds it again and keeps it by the till.' : 'The owner glances at the spine and sets it to one side, for you or for later.';
        glance(3);
      },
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
      outside.intensity = 260;
      outside.position.set(-3.6, 4.4, FRONT + 6.2);
      outside.target.position.set(-0.4, 0, 1.4);
      outside.angle = 0.34;
    } else {
      // A street lamp across the pavement, warm and much weaker.
      outside.color.set(0xffad66);
      outside.intensity = h === 'late' ? 45 : 60;
      outside.position.set(0.6, 4.2, FRONT + 3.2);
      outside.target.position.set(-0.6, 0, 2.6);
      outside.angle = 0.55;
    }
    fill.intensity = day ? 2.2 : 0.3;
    backdrop.color.setScalar(day ? 0.5 : h === 'late' ? 0.35 : 0.45);
    TEXT.window.line = WINDOW_LINE[h];
    hotspots[7].line = WINDOW_LINE[h];
  };

  const place: Place = {
    id: 'bookshop', scene, world, playerName: 'noor',
    look: { exposure: 1.7, bloom: 0.5, vignette: 0.45, saturation: 0.02, contrast: 0.12 },
    bounce: { min: [-W / 2, 0, -D / 2], max: [W / 2, H, FRONT], probes: [5, 4, 11], bounces: 2, eye: [0, 1.5, 0.5], intensity: 1.25 },
    spawn: SPAWN,
    view: { yaw: SPAWN.yaw, pitch: 0.16 },
    opening: { from: new Vector3(0.9, 2.2, 3.6), to: new Vector3(0.6, 1.9, 3.1), target: new Vector3(-0.4, 1.2, -2.5), fov: 52 },
    surface: (_x, z) => (z > FRONT - 0.75 ? 'stone' : 'wood'),
    hotspots,
    drops,
    exit: {
      id: 'exit', prompt: SIDES.bookshop.next, line: '', at: new Vector3(DOOR.x, 1.1, FRONT), enabled: true, reach: 1.6,
      stand: { x: DOOR.x, z: FRONT - 0.5, yaw: 0 },
      act: async (s) => {
        // The door swings out and the bell over it rings.
        const leaf = way.leaf;
        const handle = (): Matrix4 => {
          leaf.updateWorldMatrix(true, false);
          const p = leaf.localToWorld(new Vector3(way.handle[0], way.handle[1], way.handle[2]));
          return palmAt(p, new Vector3(0, 1, 0), new Vector3(0, 0, 1));
        };
        await s.player.hands.reach('R', handle, new Vector3(0, 0, -1), 'open', { seconds: 0.6 });
        s.sound('bell-shop', new Vector3(DOOR.x + 0.23, DOOR.h + 0.06, FRONT - 0.08));
        await time.run(0.7, (k) => { way.open(-0.9 * k * k * (3 - 2 * k)); s.player.person.arms.R.palm.copy(handle()); });
        await s.player.hands.letGo('R', new Vector3(0, 0, -1), 0.3);
      },
    },
    actors: [noor, keeper],
    begin: (beat: Beat) => {
      light(beat.hour ?? 'golden');
    },
    baking: (on) => {
      // Bake under the lamps alone; the sun is direct light and changes with the hour.
      outside.visible = !on;
      fill.visible = !on;
      pendantGlow.emissiveIntensity = on ? 18 : 2.2;
      lampGlow.emissiveIntensity = on ? 10 : 1.6;
      backdrop.color.setScalar(on ? 0.5 : hour === 'golden' ? 0.5 : 0.45);
      for (const o of [noor.person.object, keeper.person.object, kitty.group] as Object3D[]) o.visible = !on;
    },
    update: (dt, now) => {
      kitty.update(dt, now);
      theGlobe.update(dt);
      if (!busy && !keeper.walker.busy) {
        dwell -= dt;
        // Never set off while the player is right in the way.
        if (dwell < 0 && noor.person.position.distanceTo(keeper.person.position) > 1.4) wander();
      }
      if (glanceFor > 0) {
        glanceFor -= dt;
        keeper.person.lookTarget?.copy(noor.person.position).add(new Vector3(0, 1.55, 0));
        if (glanceFor <= 0) keeper.person.lookTarget = null;
      }
    },
    reset: () => {
      ownerRun++;
      busy = false;
      for (const a of [noor, keeper]) { a.hands.reset(); a.walker.cancel(); a.person.lookTarget = null; a.person.stopActs(0); }
      noor.person.place(SPAWN.x, SPAWN.z, SPAWN.yaw);
      post = 0;
      keeper.person.place(POSTS[0].x, POSTS[0].z, POSTS[0].yaw);
      dwell = 10 + random() * 8;
      settle();
      for (const item of [bookItem, letterItem]) { item.setWorld(item.home); item.captureRest(); item.held = false; }
      volume.open(0);
      lampOn = true;
      setLamp(1);
      hotspots[6].line = TEXT.lamp.line;
      setLadder(LADDER_Z[0]);
      ladderSpot.at.set(ladderFoot - 0.2, 1.1, ladderZ);
      Object.assign(ladderSpot.stand, { x: ladderFoot + 0.32, z: ladderZ + 0.05 });
      theGlobe.spin = 0;
      way.open(0);
      glanceFor = 0;
    },
  };
  light('golden');
  place.reset();
  return place;
};
