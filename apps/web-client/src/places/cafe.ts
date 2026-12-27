import {
  AdditiveBlending, Box3, Color, DoubleSide, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, PointLight, Quaternion, Scene, Sphere, SpotLight, Vector3, type Object3D,
} from 'three';
import { minJerk, smooth } from '../character/clips';
import { FINGERS, type JointPose } from '../character/hands';
import { grip, Item, type HoldPose, type ItemSpec } from '../play/item';
import { workSpot } from '../play/walker';
import { rainGlass } from '../render/rain-glass';
import { CAFE } from '../story/text';
import { actor, door as panelDoor, floor, freeze, palmAt, pose, surfaceY, wall } from '../world/build';
import { CollisionWorld } from '../world/collision';
import { at, plain, slab } from '../world/kit';
import { painted, rod, seeded, sketchbook as makeSketchbook, tipJar } from '../world/models';
import { bottle, bulb, cupRing, espressoMachine, glazedDoor, grinder, hookRail, jar, menuBoard, pastryCase, rainStreaks, wrapper } from './cafe-props';
import { pencilSketch } from './cafe-sketch';
import type { Actor, Hotspot, Place, PlaceBuilder, Stagecraft, Stand } from './place';

const [W, D, H] = [7, 6, 3.0];
const FRONT = D / 2;
const WALL = 0.2;
const WIN = { x: -1.75, y: 0.62, w: 2.7, h: 1.85 };
const DOOR = { x: 1.55, w: 0.96, h: 2.25 };
/** Front counter, the customer side faces +Z. */
const FC = { x0: -W / 2, x1: 0.55, z0: -1.76, z1: -1.14, top: 1.02 };
/** Back counter along the back wall. */
const BC = { x0: -W / 2, x1: 0.85, z0: -D / 2, z1: -2.45, top: 0.94 };
const LAST = { x: -2.55, z: 1.85 };
const BOOK = { w: 0.15, h: 0.21, t: 0.019 };
const SPAWN: Stand = { x: -1.62, z: -2.1, yaw: 0.25 };

const UP = new Vector3(0, 1, 0);
const v = new Vector3();

/** A book lying cover up, its bottom edge toward someone facing `yaw`. */
function flat(x: number, y: number, z: number, yaw: number): Matrix4 {
  const q = new Quaternion().setFromAxisAngle(UP, yaw + Math.PI).multiply(new Quaternion().setFromEuler(new Euler(-Math.PI / 2, 0, 0)));
  return pose(x, y, z, q);
}

/** Where to stand so a book at (x, z) sits just ahead and a little to the right. */
function standFor(x: number, z: number, yaw: number, ahead = 0.43, right = 0.07): Stand {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  return { x: x - fx * ahead + fz * right, z: z - fz * ahead - fx * right, yaw };
}

export const buildCafe: PlaceBuilder = async ({ kit, cast, time, stage }) => {
  const scene = new Scene();
  scene.background = new Color(0x04060b);
  const fixed = new Group();
  scene.add(fixed);
  const world = new CollisionWorld({ x0: -W / 2, x1: W / 2, z0: -D / 2, z1: D / 2 });
  const random = seeded(23);

  const [parquet, saffron, panelWood, darkWood, oak, tiles, floorTiles, pavement, asphalt, brick] = await Promise.all([
    kit.surface('herringbone_parquet', { size: 1.3, color: 0x8c7a66, env: 0.6 }),
    kit.surface('painted_plaster_wall', { size: 2.2, color: 0x948470, grey: true, normal: 0.7 }),
    kit.surface('dark_wood', { size: 1.1, color: 0x8a6448 }),
    kit.surface('dark_wood', { size: 0.9, color: 0x6e4c35, roughness: 0.7, env: 0.7 }),
    kit.surface('oak_veneer_01', { size: 1.2, color: 0xb98c62, roughness: 0.75, env: 0.7 }),
    kit.surface('long_white_tiles', { size: 0.9, color: 0xf1ece2, roughness: 0.6, env: 0.9 }),
    kit.surface('long_white_tiles', { size: 0.7, color: 0x6c645c, grey: true, roughness: 0.7 }),
    kit.surface('concrete_pavement_02', { size: 1.6, color: 0x5f5d5c, roughness: 0.42, env: 1.3 }),
    kit.surface('asphalt_02', { size: 2.2, color: 0x3d3d40, roughness: 0.3, env: 1.4 }),
    kit.surface('red_brick_03', { size: 1.6, color: 0x6a4a40, roughness: 0.9 }),
  ]);
  const ceiling = plain(0x2e2b28, 0.9);
  const iron = plain(0x1f2422, 0.45, 0.5);
  const brass = plain(0xb08d57, 0.3, 1);

  // ------------------------------------------------------------ shell
  const parquetFloor = floor(W + 0.4, D + 0.4, parquet);
  fixed.add(parquetFloor);
  // Behind the counter the floor is tiled, slightly proud of the parquet.
  fixed.add(at(slab(BC.x1 + W / 2 + 0.2, 0.004, BC.z1 - FC.z0 + 0.7 + 0.3, floorTiles, 0.001), (BC.x1 - W / 2) / 2 + 0.05, 0.002, (-D / 2 + FC.z0) / 2));
  const lid = floor(W + 0.4, D + 0.4, ceiling);
  lid.position.y = H + 0.1;
  fixed.add(lid);
  for (const x of [-2.55, -0.95, 0.65, 2.25]) fixed.add(at(slab(0.16, 0.2, D, darkWood, 0.01), x, H - 0.1, 0));
  fixed.add(at(wall(W + 0.4, H, [], saffron), 0, 0, -D / 2, 0));
  fixed.add(at(wall(W + 0.4, H, [{ x: -WIN.x, y: WIN.y, w: WIN.w, h: WIN.h }, { x: -DOOR.x, y: 0, w: DOOR.w, h: DOOR.h }], saffron, WALL), 0, 0, FRONT, Math.PI));
  fixed.add(at(wall(D, H, [], saffron), -W / 2, 0, 0, Math.PI / 2));
  fixed.add(at(wall(D, H, [], saffron), W / 2, 0, 0, -Math.PI / 2));

  // Dark wood panelling to chair-rail height, with a rail and skirting.
  const wainscot = (x0: number, x1: number, place: (o: Object3D, along: number) => void, gaps: [number, number][] = []): void => {
    const pieces: [number, number][] = [];
    let from = x0;
    for (const [a, b] of [...gaps].sort((p, q) => p[0] - q[0])) { if (a > from) pieces.push([from, a]); from = Math.max(from, b); }
    if (x1 > from) pieces.push([from, x1]);
    for (const [a, b] of pieces) {
      const len = b - a;
      const mid = (a + b) / 2;
      place(at(slab(len, 1.0, 0.02, panelWood, 0.003), 0, 0.5, 0.01), mid);
      place(at(slab(len, 0.05, 0.045, darkWood, 0.01), 0, 1.03, 0.022), mid);
      place(at(slab(len, 0.14, 0.03, darkWood, 0.006), 0, 0.07, 0.015), mid);
      const n = Math.max(1, Math.round(len / 0.62));
      for (let i = 0; i <= n; i++) place(at(slab(0.06, 0.82, 0.03, darkWood, 0.006), -len / 2 + 0.03 + ((len - 0.06) * i) / n, 0.55, 0.016), mid);
    }
  };
  const onWall = (origin: Vector3, yaw: number) => (o: Object3D, along: number): void => {
    const g = new Group();
    g.add(o);
    g.position.set(origin.x + Math.cos(yaw) * along, 0, origin.z - Math.sin(yaw) * along);
    g.rotation.y = yaw;
    fixed.add(g);
  };
  wainscot(-W / 2, W / 2, onWall(new Vector3(0, 0, FRONT), Math.PI), [[-WIN.x - WIN.w / 2, -WIN.x + WIN.w / 2], [-DOOR.x - DOOR.w / 2 - 0.08, -DOOR.x + DOOR.w / 2 + 0.08]]);
  wainscot(-D / 2, D / 2, onWall(new Vector3(-W / 2, 0, 0), Math.PI / 2));
  wainscot(-D / 2, D / 2, onWall(new Vector3(W / 2, 0, 0), -Math.PI / 2));
  wainscot(BC.x1, W / 2, onWall(new Vector3(0, 0, -D / 2), 0), [[1.1, 2.0]]);
  // Tiles behind the back counter, capped with a wooden trim.
  fixed.add(at(slab(BC.x1 + W / 2, 2.4 - BC.top, 0.012, tiles, 0.002), (BC.x1 - W / 2) / 2, (2.4 + BC.top) / 2, -D / 2 + 0.006));
  fixed.add(at(slab(BC.x1 + W / 2, 0.05, 0.04, darkWood, 0.008), (BC.x1 - W / 2) / 2, 2.425, -D / 2 + 0.02));
  fixed.add(at(slab(W, 0.06, 0.05, darkWood, 0.008), 0, H - 0.03, -D / 2 + 0.025));

  world.box('wall-n', 0, -D / 2 - 0.1, W + 1, 0.2, { y1: H, camera: true });
  world.box('wall-s', 0, FRONT + 0.1, W + 1, 0.2, { y1: H, camera: true });
  world.box('wall-w', -W / 2 - 0.1, 0, 0.2, D + 1, { y1: H, camera: true });
  world.box('wall-e', W / 2 + 0.1, 0, 0.2, D + 1, { y1: H, camera: true });
  world.box('ceiling', 0, 0, W + 1, D + 1, { y0: H - 0.05, y1: H + 0.2, camera: true });
  // The ceiling only stops the camera, never the body.
  const roof = world.blockers.pop()!;
  const castCamera = world.castCamera.bind(world);
  world.castCamera = (ox, oy, oz, dx, dy, dz, max, pad) => {
    const d = castCamera(ox, oy, oz, dx, dy, dz, max, pad);
    return dy > 1e-4 ? Math.min(d, Math.max(0, (roof.y0 - 0.12 - pad - oy) / dy)) : d;
  };

  // ------------------------------------------------------------ front: window and door
  const winGlass = rainGlass({ size: [WIN.w, WIN.h], sky: 0x121821, horizon: 0x4c5c72, lights: [0xffb45e, 0xbcd0ea], brightness: 0.7, clear: 0.9 });
  const pane = new Mesh(new PlaneGeometry(WIN.w, WIN.h), winGlass);
  pane.renderOrder = 2;
  scene.add(at(pane, WIN.x, WIN.y + WIN.h / 2, FRONT + 0.1, Math.PI));
  const frameMat = plain(0x1c2421, 0.4, 0.2);
  const wf = new Group();
  const t = 0.06;
  wf.add(at(slab(WIN.w, t, 0.09, frameMat), 0, WIN.h / 2 - t / 2, 0), at(slab(WIN.w, t, 0.09, frameMat), 0, -WIN.h / 2 + t / 2, 0));
  wf.add(at(slab(t, WIN.h, 0.09, frameMat), -WIN.w / 2 + t / 2, 0, 0), at(slab(t, WIN.h, 0.09, frameMat), WIN.w / 2 - t / 2, 0, 0));
  wf.add(at(slab(0.05, WIN.h, 0.07, frameMat), 0, 0, 0), at(slab(WIN.w, 0.04, 0.07, frameMat), 0, WIN.h / 2 - 0.42, 0));
  fixed.add(at(wf, WIN.x, WIN.y + WIN.h / 2, FRONT + 0.1));
  fixed.add(at(slab(WIN.w + 0.16, 0.04, 0.3, darkWood, 0.008), WIN.x, WIN.y - 0.02, FRONT + 0.03));
  // Gold leaf lettering on the glass, read backwards from inside.
  const letters = painted(1024, 256, (c) => {
    c.clearRect(0, 0, 1024, 256);
    c.translate(1024, 0);
    c.scale(-1, 1);
    c.textAlign = 'center';
    c.font = 'italic 112px Georgia, serif';
    c.fillStyle = '#d9a648';
    c.fillText('Saffron Café', 512, 130);
    c.font = '34px Georgia, serif';
    c.fillText('COFFEE · TEA · CAKE', 512, 196);
  });
  const lettering = new Mesh(new PlaneGeometry(1.5, 0.375), new MeshStandardMaterial({ map: letters, transparent: true, roughness: 0.25, metalness: 0.6, envMapIntensity: 1.2, side: DoubleSide, depthWrite: false }));
  lettering.renderOrder = 3;
  fixed.add(at(lettering, WIN.x + 0.35, 1.68, FRONT + 0.085, Math.PI));

  const doorGlass = rainGlass({ size: [DOOR.w - 0.18, DOOR.h - 0.38], sky: 0x121821, horizon: 0x4c5c72, lights: [0xffb45e, 0xbcd0ea], brightness: 0.7, clear: 0.9 });
  // The card is turned for the night: CLOSED to the street, OPEN to the room.
  const card = (word: string, size: number): ReturnType<typeof painted> => painted(256, 128, (c) => {
    c.fillStyle = '#efe6d2';
    c.fillRect(0, 0, 256, 128);
    c.strokeStyle = '#7a2a1e';
    c.lineWidth = 6;
    c.strokeRect(8, 8, 240, 112);
    c.fillStyle = '#7a2a1e';
    c.font = `bold ${size}px Georgia, serif`;
    c.textAlign = 'center';
    c.fillText(word, 128, 64 + size * 0.37);
  });
  const way = glazedDoor(DOOR.w, DOOR.h, frameMat, doorGlass, brass, card('OPEN', 58), card('CLOSED', 48));
  way.group.position.set(DOOR.x, 0, FRONT + 0.1);
  scene.add(way.group);
  way.group.traverse((o) => { if ((o as Mesh).material === doorGlass) (o as Mesh).renderOrder = 2; });

  // ------------------------------------------------------------ the street outside
  const outside = new Group();
  const curb = 5.6;
  const road = -0.12;
  outside.add(at(floor(20, curb - FRONT, pavement), 0, 0, (FRONT + curb) / 2));
  outside.add(at(slab(20, 0.14, 0.18, plain(0x77746f, 0.5), 0.02), 0, -0.05, curb + 0.02));
  outside.add(at(floor(20, 7.2, asphalt), 0, road, curb + 3.6));
  outside.add(at(floor(20, 2.4, pavement), 0, 0, curb + 7.4));
  // Across the road: a dark brick terrace with a few lit windows and a closed shop.
  const across = curb + 8.6;
  outside.add(at(wall(22, 9, [], brick, 0.3), 0, 0, across, Math.PI));
  // Lit rooms, each a little different: where the curtains part, how warm the lamp is,
  // a blind half down, someone moving about inside.
  const litRoom = (deep: string, glow: string, core: string, part: number, blind: number, figure: number): MeshStandardMaterial => {
    const curtains = painted(128, 192, (c) => {
      const g = c.createLinearGradient(0, 0, 128, 0);
      g.addColorStop(0, deep); g.addColorStop(Math.max(0.05, part - 0.22), glow); g.addColorStop(part, core); g.addColorStop(Math.min(0.95, part + 0.22), glow); g.addColorStop(1, deep);
      c.fillStyle = g; c.fillRect(0, 0, 128, 192);
      const lamp = c.createRadialGradient(part * 128, 60, 2, part * 128, 60, 70);
      lamp.addColorStop(0, 'rgba(255,240,210,0.35)'); lamp.addColorStop(1, 'rgba(255,240,210,0)');
      c.fillStyle = lamp; c.fillRect(0, 0, 128, 192);
      c.fillStyle = 'rgba(40,20,10,0.45)';
      for (let i = 0; i < 6; i++) c.fillRect(8 + i * 20 + part * 6, 0, 3, 192);
      if (figure > 0) {
        c.fillStyle = 'rgba(20,12,8,0.82)';
        c.beginPath(); c.ellipse(figure * 128, 78, 9, 11, 0, 0, 7); c.fill();
        c.fillRect(figure * 128 - 15, 90, 30, 102);
      }
      if (blind > 0) {
        c.fillStyle = '#c9b08a'; c.fillRect(0, 0, 128, blind * 192);
        c.fillStyle = 'rgba(60,40,20,0.35)';
        for (let y = 6; y < blind * 192; y += 9) c.fillRect(0, y, 128, 2);
      }
      c.fillStyle = '#1a120c'; c.fillRect(60, 0, 8, 192); c.fillRect(0, 92, 128, 8);
    });
    return new MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: curtains, emissiveIntensity: 0.9, roughness: 0.4 });
  };
  const lit = [
    litRoom('#5a3418', '#e0a060', '#ffd9a0', 0.5, 0, 0),
    litRoom('#4a3020', '#c9a070', '#f4e2c0', 0.32, 0.38, 0),
    litRoom('#5e2c14', '#d88a48', '#ffc884', 0.66, 0, 0.62),
    litRoom('#3c3428', '#b0a080', '#e8e4d0', 0.44, 0.55, 0.3),
  ];
  let litCount = 0;
  // A room lit only by a screen somewhere low down, seen past the frame.
  const screenRoom = painted(128, 192, (c) => {
    const g = c.createRadialGradient(80, 150, 4, 80, 150, 120);
    g.addColorStop(0, '#6f86a8'); g.addColorStop(0.35, '#2a3446'); g.addColorStop(1, '#07090d');
    c.fillStyle = g; c.fillRect(0, 0, 128, 192);
    c.fillStyle = '#05070a'; c.fillRect(0, 0, 128, 26); c.fillRect(14, 120, 40, 72);
    c.fillStyle = '#16130f'; c.fillRect(60, 0, 8, 192); c.fillRect(0, 92, 128, 8);
  });
  const dim = new MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: screenRoom, emissiveIntensity: 0.55, roughness: 0.3 });
  // Unlit rooms: black glass that catches a little of the street.
  const blackGlass = painted(128, 192, (c) => {
    const g = c.createLinearGradient(0, 0, 128, 192);
    g.addColorStop(0, '#2a2f38'); g.addColorStop(0.45, '#0c0f14'); g.addColorStop(0.55, '#151a22'); g.addColorStop(1, '#07080b');
    c.fillStyle = g; c.fillRect(0, 0, 128, 192);
    c.fillStyle = '#16130f'; c.fillRect(60, 0, 8, 192); c.fillRect(0, 92, 128, 8);
  });
  const dark = new MeshStandardMaterial({ color: 0xffffff, map: blackGlass, roughness: 0.12, metalness: 0.3, envMapIntensity: 1.2 });
  const sill = plain(0x3a3633, 0.8);
  const slat = plain(0x1a1b1e, 0.5, 0.6);
  for (let i = 0; i < 9; i++) for (let j = 0; j < 2; j++) {
    const x = -8.4 + i * 2.1;
    const y = 3.9 + j * 2.6;
    const m = random() < 0.26 ? lit[litCount++ % lit.length] : random() < 0.3 ? dim : dark;
    outside.add(at(slab(1.0, 1.5, 0.05, m, 0.004), x, y, across - 0.02));
    outside.add(at(slab(1.12, 0.08, 0.16, sill, 0.01), x, y - 0.8, across - 0.06));
  }
  outside.add(at(slab(6.5, 2.5, 0.08, plain(0x2a2c30, 0.45, 0.6), 0.01), 1.2, 1.25, across - 0.05));
  for (let i = 0; i < 24; i++) outside.add(at(slab(6.5, 0.012, 0.09, slat, 0.002), 1.2, 0.12 + i * 0.1, across - 0.07));
  // The shop's painted fascia, its letters just catching the street lamp.
  const fascia = painted(1024, 80, (c) => {
    c.fillStyle = '#1b2421'; c.fillRect(0, 0, 1024, 80);
    c.strokeStyle = '#8f8463'; c.lineWidth = 3; c.strokeRect(6, 6, 1012, 68);
    c.fillStyle = '#d8ccaa'; c.font = 'bold 46px Georgia, serif'; c.textAlign = 'center';
    c.fillText('H. NAJJAR  ·  HARDWARE  ·  KEYS CUT', 512, 56);
  });
  const shopSign = new MeshStandardMaterial({ color: 0xffffff, map: fascia, emissive: 0xffffff, emissiveMap: fascia, emissiveIntensity: 0.12, roughness: 0.6 });
  // A slab textures every face alike, so the lettering goes on a plane in front.
  outside.add(at(slab(6.5, 0.5, 0.1, plain(0x1b2421, 0.6), 0.01), 1.2, 2.85, across - 0.07));
  const fasciaFace = new Mesh(new PlaneGeometry(6.5, 0.5), shopSign);
  outside.add(at(fasciaFace, 1.2, 2.85, across - 0.125, Math.PI));
  outside.add(at(slab(22, 0.3, 0.2, plain(0x2b2725, 0.9), 0.02), 0, 3.2, across - 0.1));
  // Our own frontage on either side of the window and door.
  outside.add(at(wall(20, 4.4, [{ x: -WIN.x, y: WIN.y, w: WIN.w, h: WIN.h }, { x: -DOOR.x, y: 0, w: DOOR.w, h: DOOR.h }], plain(0x24201d, 0.8), 0.04), 0, 0, FRONT + WALL + 0.04, Math.PI));
  fixed.add(outside);
  const LAMP = { x: -0.95, z: curb - 0.3 };
  const lamp = await kit.put(fixed, 'street_lamp_01', LAMP.x, 0, LAMP.z, Math.PI);
  const car = await kit.put(fixed, 'covered_car', 3.4, road, curb + 1.25, Math.PI / 2);
  void lamp;
  void car;
  const rain = rainStreaks(-8, 8, FRONT + WALL + 0.35, curb + 6, 5, 1600);
  scene.add(rain.mesh);

  // ------------------------------------------------------------ counters
  // Front counter: panelled front, oak top, a brass foot rail.
  const fcLen = FC.x1 - FC.x0;
  const fcX = (FC.x0 + FC.x1) / 2;
  const fcZ = (FC.z0 + FC.z1) / 2;
  fixed.add(at(slab(fcLen, FC.top - 0.04, FC.z1 - FC.z0 - 0.04, darkWood, 0.01), fcX, (FC.top - 0.04) / 2, fcZ - 0.02));
  for (let x = FC.x0 + 0.2; x < FC.x1 - 0.05; x += 0.105) fixed.add(at(slab(0.07, FC.top - 0.2, 0.02, panelWood, 0.005), x, (FC.top - 0.04) / 2 + 0.04, FC.z1 - 0.03));
  fixed.add(at(slab(fcLen + 0.06, 0.045, FC.z1 - FC.z0 + 0.06, oak, 0.008), fcX + 0.03, FC.top - 0.0225, fcZ + 0.01));
  const footRail = rod(0.022, fcLen - 0.3, brass);
  footRail.rotation.z = Math.PI / 2;
  fixed.add(at(footRail, fcX - 0.05, 0.22, FC.z1 + 0.16));
  for (let x = FC.x0 + 0.4; x < FC.x1; x += 1.2) fixed.add(at(rod(0.012, 0.2, brass), x, 0.12, FC.z1 + 0.16));
  world.box('front-counter', fcX, fcZ, fcLen + 0.06, FC.z1 - FC.z0 + 0.1, { y1: FC.top });

  // Back counter with cupboards, a dark top and two open shelves above.
  const bcLen = BC.x1 - BC.x0;
  const bcX = (BC.x0 + BC.x1) / 2;
  const bcZ = (BC.z0 + BC.z1) / 2;
  fixed.add(at(slab(bcLen, BC.top - 0.04, BC.z1 - BC.z0 - 0.03, panelWood, 0.01), bcX, (BC.top - 0.04) / 2, bcZ - 0.015));
  for (let i = 0; i < 7; i++) {
    const x = BC.x0 + 0.33 + i * 0.6;
    if (x > BC.x1 - 0.2) break;
    fixed.add(at(slab(0.56, BC.top - 0.2, 0.02, darkWood, 0.005), x, (BC.top - 0.04) / 2 + 0.03, BC.z1 - 0.008));
    fixed.add(at(slab(0.012, 0.11, 0.02, brass, 0.004), x + 0.2, BC.top - 0.22, BC.z1 + 0.008));
  }
  fixed.add(at(slab(bcLen, 0.04, BC.z1 - BC.z0 + 0.02, plain(0x2a2623, 0.56, 0, { envMapIntensity: 1 }), 0.006), bcX, BC.top - 0.02, bcZ + 0.01));
  world.box('back-counter', bcX, bcZ, bcLen, BC.z1 - BC.z0 + 0.02, { y1: BC.top });
  const shelves = [1.52, 1.98];
  for (const y of shelves) {
    fixed.add(at(slab(bcLen - 0.3, 0.035, 0.24, darkWood, 0.006), bcX - 0.1, y, -D / 2 + 0.12));
    for (let x = BC.x0 + 0.4; x < BC.x1 - 0.3; x += 1.1) fixed.add(at(slab(0.02, 0.14, 0.2, iron, 0.004), x, y - 0.085, -D / 2 + 0.11));
  }

  const machine = espressoMachine();
  fixed.add(at(machine, -1.35, BC.top, -2.73));
  fixed.add(at(grinder(), -0.78, BC.top, -2.76));
  fixed.add(at(grinder(), -1.95, BC.top, -2.78));
  // Cups warming on the machine and stacked by it.
  const teaSet = await kit.model('tea_set_01');
  teaSet.updateMatrixWorld(true);
  /** One piece of the tea set, re-centred so it stands on its own origin. */
  const part = (name: RegExp): Object3D => {
    let found: Object3D | null = null;
    teaSet.traverse((o) => { if (!found && name.test(o.name)) found = o; });
    const o = (found as Object3D | null)!.clone(true);
    o.matrixWorld.decompose(o.position, o.quaternion, o.scale);
    const box = new Box3().setFromObject(o);
    const g = new Group();
    o.position.sub(new Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2));
    g.add(o);
    return g;
  };
  const cupTop = BC.top + 0.47;
  for (const [x, z] of [[-1.52, -2.8], [-1.3, -2.78], [-1.14, -2.83]]) fixed.add(at(part(/cup_small_01$/), x, cupTop, z, random() * 6));
  for (let i = 0; i < 3; i++) fixed.add(at(part(/saucer_circular_03$/), -0.4, FC.top + i * 0.016, -1.5, i * 0.4));
  for (let i = 0; i < 3; i++) fixed.add(at(part(/cup_small_02$/), -0.18 + (i % 2) * 0.11, FC.top + Math.floor(i / 2) * 0.065, -1.5 - (i % 2) * 0.04, i));
  fixed.add(at(part(/teapot_01$/), -2.95, shelves[0] + 0.018, -D / 2 + 0.13, 0.4));
  fixed.add(at(part(/sugar_cup_01$/), -2.62, shelves[0] + 0.018, -D / 2 + 0.12, 0.2));
  fixed.add(at(part(/sugar_cup_01_lid/), -2.62, shelves[0] + 0.018 + 0.068, -D / 2 + 0.12, 0.2));
  // Jars and bottles on the shelves.
  const contents = [0x3b2414, 0xe8e1d0, 0xb88a52, 0x5e7a3a, 0x9b3a2a, 0xd9b45a];
  let sx = -3.25;
  while (sx < 0.45) {
    const r = 0.045 + random() * 0.03;
    if (sx > -3.05 && sx < -2.45) { sx += 0.12; continue; }
    fixed.add(at(jar(r, 0.15 + random() * 0.08, 0.45 + random() * 0.45, contents[Math.floor(random() * contents.length)], random), sx + r, shelves[0] + 0.018, -D / 2 + 0.12));
    sx += r * 2 + 0.03 + random() * 0.05;
  }
  const glassColours = [0x6b2a1c, 0x2f4a2c, 0x7a5a1c, 0x5a1c2a, 0x253a4a];
  sx = -3.3;
  while (sx < 0.5) {
    const h = 0.24 + random() * 0.1;
    fixed.add(at(bottle(h, glassColours[Math.floor(random() * glassColours.length)], 0x2a2a2a), sx, shelves[1] + 0.018, -D / 2 + 0.11 + random() * 0.04));
    sx += 0.1 + random() * 0.07;
    if (random() < 0.18) sx += 0.25;
  }
  await kit.put(fixed, 'wicker_basket_01', -0.05, BC.top, -2.72, 0.1, { scale: 0.9 });
  await kit.put(fixed, 'jug_01', -2.4, BC.top, -2.75, 2.5, { scale: 0.8 });

  // The till and the pastry case on the front counter.
  await kit.put(fixed, 'CashRegister_01', -2.62, FC.top, -1.47, Math.PI, { scale: 0.62 });
  const glassCase = pastryCase(0.82, 0.46, 0.4, darkWood);
  const CASE = { x: -1.05, z: -1.42 };
  fixed.add(at(glassCase.group, CASE.x, FC.top, CASE.z));
  const caseFloor = FC.top + glassCase.floor;
  const caseShelf = FC.top + glassCase.shelf;
  // Three left: two croissants and a carrot cake, one croissant turned to the wall.
  await kit.put(fixed, 'croissant', CASE.x - 0.2, caseFloor, CASE.z + 0.05, 0.35, { scale: 0.9 });
  await kit.put(fixed, 'croissant', CASE.x + 0.06, caseFloor, CASE.z + 0.02, Math.PI - 0.15, { scale: 0.9 });
  await kit.put(fixed, 'carrot_cake', CASE.x + 0.16, caseShelf, CASE.z - 0.02, 0.6, { scale: 0.62 });
  for (const x of [-0.22, 0.02, 0.24]) fixed.add(at(slab(0.16, 0.004, 0.16, plain(0x93897b, 0.9), 0.002), CASE.x + x, caseShelf + 0.002, CASE.z));
  const tip = tipJar();
  const TIP = { x: -1.85, z: -1.24 };
  fixed.add(at(tip, TIP.x, FC.top, TIP.z, Math.PI + 0.3));
  // A cake stand with a glass dome, empty now.
  fixed.add(at(rod(0.012, 0.1, brass), -0.05, FC.top + 0.05, -1.35));

  // ------------------------------------------------------------ the back corner and walls
  const kitchen = panelDoor(0.86, 2.05, darkWood, darkWood);
  fixed.add(at(kitchen.group, 1.55, 0, -D / 2 + 0.01, 0));
  const menu = menuBoard(1.15, 0.78, darkWood);
  fixed.add(at(menu, 2.75, 1.78, -D / 2 + 0.01));
  await kit.put(fixed, 'potted_plant_04', 3.05, 0, -2.55, 0.3, { scale: 2.6 });
  world.post('plant', 3.05, -2.55, 0.22);
  await kit.put(fixed, 'ceramic_vase_01', 2.55, 0, -2.75, 0.8);
  world.post('vase', 2.55, -2.75, 0.12);
  const branches = new MeshStandardMaterial({ color: 0x5a3d26, roughness: 0.8 });
  for (let i = 0; i < 6; i++) {
    const b = rod(0.005, 0.5 + random() * 0.35, branches);
    b.rotation.set((random() - 0.5) * 0.6, 0, (random() - 0.5) * 0.7);
    fixed.add(at(b, 2.55, 0.62, -2.75));
  }
  // Pictures and sconces on the long walls.
  const print = (w: number, h: number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void): MeshStandardMaterial =>
    new MeshStandardMaterial({ roughness: 0.75, envMapIntensity: 0.3, map: painted(Math.round(w * 600), Math.round(h * 600), (c) => draw(c, c.canvas.width, c.canvas.height)) });
  const frame1 = await kit.put(fixed, 'hanging_picture_frame_01', -W / 2 + 0.002, 1.82, 0.35, Math.PI / 2, { scale: 0.85 });
  void frame1;
  const harbour = print(0.44, 0.62, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#d9c29a'); g.addColorStop(0.55, '#c98d4f'); g.addColorStop(0.56, '#3f5a66'); g.addColorStop(1, '#22323a');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.fillStyle = '#e9c27a'; c.beginPath(); c.arc(w * 0.62, h * 0.42, w * 0.09, 0, 7); c.fill();
    c.fillStyle = '#1d2226';
    for (let i = 0; i < 5; i++) c.fillRect(w * (0.1 + i * 0.17), h * (0.47 - (i % 2) * 0.04), w * 0.08, h * 0.09 + (i % 2) * h * 0.04);
  });
  const p1 = new Mesh(new PlaneGeometry(0.4, 0.58), harbour);
  fixed.add(at(p1, -W / 2 + 0.02, 1.82, 0.35, Math.PI / 2));
  await kit.put(fixed, 'hanging_picture_frame_02', -W / 2 + 0.002, 1.78, -0.75, Math.PI / 2, { scale: 0.8 });
  const spice = print(0.5, 0.36, (c, w, h) => {
    c.fillStyle = '#e8dcc2'; c.fillRect(0, 0, w, h);
    const colours = ['#c9821e', '#9b3a22', '#d6b23a', '#5c6b34', '#7a3a2a'];
    for (let i = 0; i < 5; i++) { c.fillStyle = colours[i]; c.beginPath(); c.arc(w * (0.14 + i * 0.18), h * 0.55, w * 0.07, 0, 7); c.fill(); }
    c.fillStyle = '#4a3828'; c.font = `italic ${Math.round(h * 0.12)}px Georgia, serif`; c.textAlign = 'center'; c.fillText('saffron · sumac · turmeric', w / 2, h * 0.24);
  });
  const p2 = new Mesh(new PlaneGeometry(0.5, 0.36), spice);
  fixed.add(at(p2, -W / 2 + 0.035, 1.75, -0.75, Math.PI / 2));
  await kit.put(fixed, 'hanging_picture_frame_01', W / 2 - 0.002, 1.85, -0.6, -Math.PI / 2, { scale: 0.75 });
  const p3 = new Mesh(new PlaneGeometry(0.35, 0.52), print(0.35, 0.52, (c, w, h) => {
    c.fillStyle = '#2c3b36'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#d8c79b'; c.lineWidth = 3;
    for (let i = 0; i < 9; i++) { c.beginPath(); c.ellipse(w / 2, h * 0.55, w * (0.05 + i * 0.035), h * (0.03 + i * 0.03), 0.3, 0, 7); c.stroke(); }
  }));
  fixed.add(at(p3, W / 2 - 0.02, 1.85, -0.6, -Math.PI / 2));
  // The sconces' own bulbs, lit, and the warm wash they throw on the plaster.
  const wash = painted(128, 160, (c) => {
    // Centred on the sconce and fully gone before any edge of the plane.
    c.translate(64, 60);
    c.scale(1, 1.2);
    const g = c.createRadialGradient(0, 2, 2, 0, 6, 54);
    [[0, 0.55], [0.12, 0.36], [0.3, 0.17], [0.5, 0.07], [0.72, 0.022], [0.9, 0.004], [1, 0]].forEach(([k, a]) => g.addColorStop(k, `rgba(255,${Math.round(190 - 30 * k)},${Math.round(120 - 30 * k)},${a})`));
    c.fillStyle = g; c.fillRect(-64, -60, 128, 160);
  });
  const wallGlow = new MeshBasicMaterial({ map: wash, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: true });
  const sconceGlow = new MeshStandardMaterial({ color: 0xfff0dc, emissive: 0xffbf7a, emissiveIntensity: 3, roughness: 0.4 });
  for (const z of [-0.2, 1.05]) {
    const sconce = await kit.put(fixed, 'industrial_wall_sconce', -W / 2, 1.62, z, Math.PI / 2);
    sconce.traverse((o) => { const m = o as Mesh; if (m.isMesh && /_bulb$/.test((m.material as MeshStandardMaterial).name)) m.material = sconceGlow; });
    const glow = new Mesh(new PlaneGeometry(1.1, 1.3), wallGlow);
    glow.renderOrder = 1;
    // Keep the AO pass from treating the wash as a surface of its own.
    glow.userData.treatAsOpaque = true;
    scene.add(at(glow, -W / 2 + 0.012, 1.45, z, Math.PI / 2));
  }
  fixed.add(at(hookRail(0.9, darkWood, brass), W / 2 - 0.01, 1.68, 2.25, -Math.PI / 2));
  // Amira's coat, hanging on the rail by the door.
  const coat = slab(0.36, 0.85, 0.08, await kit.surface('poly_wool_herringbone', { size: 0.4, color: 0x5b4a3e, grey: true }), 0.04);
  fixed.add(at(coat, W / 2 - 0.08, 1.22, 2.0, -Math.PI / 2));
  // Tonight's board, chalked by hand.
  const chalk = painted(512, 640, (c) => {
    c.fillStyle = '#23292b'; c.fillRect(0, 0, 512, 640);
    for (let i = 0; i < 40; i++) {
      c.fillStyle = `rgba(200,205,200,${0.015 + random() * 0.03})`;
      c.beginPath(); c.ellipse(random() * 512, random() * 640, 40 + random() * 90, 14 + random() * 30, random() * 3, 0, 7); c.fill();
    }
    c.fillStyle = '#ece8dc'; c.strokeStyle = '#ece8dc'; c.textAlign = 'center';
    c.font = 'italic 64px Georgia, serif'; c.fillText('Saffron', 256, 92);
    c.lineWidth = 3; c.beginPath(); c.moveTo(130, 120); c.lineTo(382, 120); c.stroke();
    c.font = '38px Georgia, serif';
    ['cardamom coffee', 'mint tea', 'saffron milk', 'carrot cake'].forEach((line, i) => c.fillText(line, 256, 200 + i * 70));
    c.fillStyle = '#e8b45a'; c.font = 'italic 34px Georgia, serif'; c.fillText('open till nine', 256, 520);
    c.fillStyle = '#d98c7a'; c.beginPath(); c.arc(256, 580, 10, 0, 7); c.fill();
  });
  const chalkBoard = new MeshStandardMaterial({ map: chalk, roughness: 0.95, envMapIntensity: 0.2 });
  const board = await kit.put(fixed, 'standing_chalkboard_01', 2.95, 0, 1.7, -Math.PI / 2 + 0.2, { scale: 0.85 });
  board.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || !/_board$/.test((m.material as MeshStandardMaterial).name)) return;
    // The board's own UVs only cover part of the face, so lay the chalk flat across it.
    m.geometry = m.geometry.clone();
    m.geometry.computeBoundingBox();
    const { min, max } = m.geometry.boundingBox!;
    const p = m.geometry.attributes.position;
    const uv = m.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - min.x) / (max.x - min.x), (p.getY(i) - min.y) / (max.y - min.y));
    uv.needsUpdate = true;
    m.material = chalkBoard;
  });
  world.box('chalkboard', 2.95, 1.7, 0.75, 0.72, { yaw: -Math.PI / 2 + 0.2, y1: 1.3 });

  // ------------------------------------------------------------ tables and chairs
  const tables: Group[] = [];
  const table = async (x: number, z: number, yaw: number, tall = 1): Promise<number> => {
    const g = await kit.put(fixed, 'round_wooden_table_02', x, 0, z, yaw);
    g.scale.y *= tall;
    g.updateMatrixWorld(true);
    tables.push(g);
    world.post(`table${tables.length}`, x, z, 0.42);
    return surfaceY(g, x + 0.1, z + 0.1);
  };
  // A touch taller than the others, so the forgotten book is taken standing up.
  const lastTop = await table(LAST.x, LAST.z, 0.3, 1.06);
  const t2Top = await table(-0.95, 1.95, 1.1);
  const t3Top = await table(-1.1, 0.3, 0.6);
  const t4Top = await table(2.35, 0.25, 2.0);
  // The painted chairs come in a darker stained wood; the materials are shared with
  // other places, so they are copied first.
  const stained = new Map<string, MeshStandardMaterial>();
  const stain = (o: Object3D): void => o.traverse((m) => {
    const mesh = m as Mesh;
    if (!mesh.isMesh) return;
    const from = mesh.material as MeshStandardMaterial;
    let to = stained.get(from.uuid);
    if (!to) { to = from.clone(); to.color.setHex(0x5a4230); to.roughness = Math.min(to.roughness, 0.62); stained.set(from.uuid, to); }
    mesh.material = to;
  });
  // Chairs lifted onto the tables for the night: seat flat on the top, legs up, the back
  // hanging down past the table's edge so nothing goes through it.
  const upturned = async (id: string, t: Group, top: number, yaw: number): Promise<void> => {
    const c = await kit.put(fixed, id, 0, 0, 0, 0);
    stain(c);
    c.updateMatrixWorld(true);
    const points: Vector3[] = [];
    c.traverse((m) => {
      const mesh = m as Mesh;
      if (!mesh.isMesh) return;
      const p = mesh.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) points.push(new Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld));
    });
    const tall = Math.max(...points.map((p) => p.y));
    const high = points.filter((p) => p.y > tall * 0.75);
    const side = Math.sign(high.reduce((a, p) => a + p.z, 0)) || -1;
    // The seat is as high as anything at the front of the chair goes.
    const seat = Math.max(...points.filter((p) => p.z * side < 0 && p.y < tall * 0.75).map((p) => p.y));
    const backNear = Math.min(...points.filter((p) => p.y > seat + 0.03).map((p) => p.z * side));
    const box = new Box3().setFromObject(t, true);
    const radius = (box.max.x - box.min.x + box.max.z - box.min.z) / 4;
    const d = Math.max(0, radius + 0.02 - backNear);
    // Turned over, the back points the other way: away from the centre along -side.
    c.position.set(t.position.x - side * Math.sin(yaw) * d, top + seat + 0.002, t.position.z - side * Math.cos(yaw) * d);
    c.rotation.set(Math.PI, yaw, 0, 'YXZ');
  };
  await upturned('painted_wooden_chair_01', tables[1], t2Top, 0.2);
  await upturned('painted_wooden_chair_01', tables[1], t2Top, Math.PI + 0.15);
  await upturned('painted_wooden_chair_01', tables[2], t3Top, 0.5);
  await upturned('painted_wooden_chair_01', tables[2], t3Top, Math.PI + 0.4);
  await upturned('painted_wooden_chair_01', tables[3], t4Top, -0.3);
  await upturned('painted_wooden_chair_01', tables[3], t4Top, Math.PI - 0.2);
  // The last table still has its chairs down: the guest's, pushed back toward the window.
  const guestChair = await kit.put(fixed, 'dining_chair_02', LAST.x + 0.08, 0, LAST.z + 0.62, Math.PI + 0.35);
  void guestChair;
  world.box('guest-chair', LAST.x + 0.08, LAST.z + 0.62, 0.46, 0.5, { yaw: Math.PI + 0.35, y1: 0.95 });
  stain(await kit.put(fixed, 'painted_wooden_chair_01', LAST.x - 0.62, 0, LAST.z - 0.05, Math.PI / 2 - 0.2));
  world.box('last-chair', LAST.x - 0.62, LAST.z - 0.05, 0.46, 0.5, { yaw: Math.PI / 2 - 0.2, y1: 0.95 });
  for (const [x, z] of [[-3.05, -0.84], [-2.4, -0.84]]) {
    await kit.put(fixed, 'bar_chair_round_01', x, 0, z, random() * 2);
    world.post('stool', x, z, 0.22);
  }
  await kit.put(fixed, 'potted_plant_04', WIN.x - 0.95, WIN.y, FRONT + 0.06, 0.4, { scale: 1.3 });
  // A sugar bowl and the ring left by the guest's cup on the last table.
  const RING = new Vector3(LAST.x + 0.14, lastTop + 0.0006, LAST.z + 0.2);
  const ring = cupRing(0.036);
  fixed.add(at(ring, RING.x, RING.y, RING.z));
  fixed.add(at(part(/sugar_cup_01$/), LAST.x - 0.12, lastTop, LAST.z + 0.22, 0.6));
  fixed.add(at(part(/sugar_cup_01_lid/), LAST.x - 0.12, lastTop + 0.068, LAST.z + 0.22, 0.6));
  const pencil = rod(0.0036, 0.17, plain(0x2f3c34, 0.5));
  pencil.rotation.set(0, 0, Math.PI / 2);
  const pencilHolder = new Group();
  pencilHolder.add(pencil);
  fixed.add(at(pencilHolder, LAST.x + 0.02, lastTop + 0.004, LAST.z - 0.08, 0.7));

  // ------------------------------------------------------------ lamps
  const bulbGlow = new MeshStandardMaterial({ color: 0x2a2018, emissive: 0xffc27a, emissiveIntensity: 3, roughness: 0.5 });
  const pendant = async (x: number, z: number, drop = 0): Promise<number> => {
    await kit.put(fixed, 'hanging_industrial_lamp', x, H + drop, z, random() * 3, { scale: 0.72 });
    const y = H + drop - 1.3 * 0.72;
    scene.add(at(bulb(bulbGlow), x, y, z));
    return y;
  };
  const lampY = await pendant(LAST.x, LAST.z, 0.02);
  await pendant(-0.95, 1.95, 0.02);
  await pendant(-2.4, fcZ, 0.12);
  await pendant(-0.9, fcZ, 0.12);
  await pendant(2.35, 0.25, 0.02);

  const lights: SpotLight[] = [];
  const beam = (color: number, intensity: number, from: Vector3, to: Vector3, angle: number, distance: number, decay = 1.6): SpotLight => {
    const l = new SpotLight(color, intensity, distance, angle, 0.75, decay);
    l.position.copy(from);
    l.target.position.copy(to);
    scene.add(l, l.target);
    lights.push(l);
    return l;
  };
  // Warm white, so paper and tiles still read white under the lamps.
  // It fades slowly with distance, so a hand lifted toward the lamp does not burn out.
  beam(0xffd9b2, 11.5, new Vector3(LAST.x, lampY - 0.02, LAST.z), new Vector3(LAST.x, 0, LAST.z), 1.05, 7, 0.8);
  beam(0xffd9b2, 18, new Vector3(-1.65, H - 0.6, fcZ), new Vector3(-1.65, 0, fcZ - 0.1), 1.15, 7);
  const streetBeam = beam(0xffb35c, 90, new Vector3(LAMP.x, 3.7, LAMP.z - 0.2), new Vector3(-1.6, 0, 1.4), 0.8, 16);
  for (const l of lights) {
    l.castShadow = true;
    l.shadow.mapSize.setScalar(1024);
    l.shadow.camera.near = 0.1;
    l.shadow.bias = -0.0004;
    l.shadow.normalBias = 0.02;
    l.shadow.radius = 5;
    // Redrawn only while something moves in view of the light; see update.
    l.shadow.autoUpdate = false;
    l.shadow.needsUpdate = true;
  }
  const point = (color: number, intensity: number, x: number, y: number, z: number, distance: number): PointLight => {
    const l = new PointLight(color, intensity, distance, 1.7);
    l.position.set(x, y, z);
    scene.add(l);
    return l;
  };
  // Small pools under the other two pendants, with dark between them.
  point(0xffcf9e, 2.2, -0.95, lampY - 0.05, 1.95, 3.2);
  point(0xffcf9e, 2.2, 2.35, lampY - 0.05, 0.25, 3.2);
  // A work lamp under the shelf, over the end of the back counter where things are wrapped.
  const workLamp = new Vector3(0.5, 1.4, -D / 2 + 0.2);
  scene.add(at(slab(0.5, 0.022, 0.05, plain(0x2a211a, 0.5), 0.004), workLamp.x, workLamp.y + 0.03, workLamp.z));
  scene.add(at(slab(0.46, 0.008, 0.03, new MeshStandardMaterial({ color: 0x221a10, emissive: 0xffd2a0, emissiveIntensity: 5, roughness: 0.6 }), 0.002), workLamp.x, workLamp.y + 0.016, workLamp.z));
  point(0xffd2a0, 1.5, workLamp.x, workLamp.y - 0.06, workLamp.z + 0.12, 2.4);
  // A small lamp just inside, over the door: it lights the faces of people meeting there.
  const doorLamp = new Vector3(DOOR.x - 0.1, DOOR.h + 0.12, FRONT - 0.42);
  scene.add(at(slab(0.16, 0.05, 0.1, plain(0x2a211a, 0.5), 0.01), doorLamp.x, doorLamp.y + 0.03, FRONT - 0.05));
  point(0xffcb96, 3.2, doorLamp.x, doorLamp.y - 0.04, doorLamp.z, 3.4);
  // Blue street light coming in through the window and the door: a soft cone just inside
  // each opening, aimed down into the room, so the solid wall still keeps it out.
  const coldBeam = (x: number, y: number, tx: number, tz: number, angle: number, intensity: number): SpotLight => {
    const l = new SpotLight(0x8daeff, intensity, 7, angle, 1, 1.7);
    l.position.set(x, y, FRONT - 0.06);
    l.target.position.set(tx, 0, tz);
    scene.add(l, l.target);
    return l;
  };
  coldBeam(WIN.x, WIN.y + WIN.h - 0.05, WIN.x + 0.15, FRONT - 2.4, 0.85, 12);
  const COLD = 6;
  const cold = coldBeam(DOOR.x, DOOR.h - 0.05, DOOR.x - 0.2, FRONT - 2.2, 0.6, COLD);

  // ------------------------------------------------------------ the sketchbook
  const page = painted(600, 846, (c) => { c.fillStyle = '#efe6d4'; c.fillRect(0, 0, 600, 846); });
  const base = makeSketchbook(page);
  const book = base;
  // Grips made for a book lying flat: the right hand slides under the edge that sticks
  // out past the table, fingers along it, palm up.
  const main = grip([0.066, -0.055, -0.012], [-0.12, 1, 0], [-0.15, 0, 1], 'plate', [0.6, -0.4, -0.7]);
  const second = base.second!;
  const inspect: HoldPose = { right: 0.04, up: 0.0, forward: 0.37, pitch: -0.66 };
  const reading: HoldPose = { right: 0.11, up: 0.0, forward: 0.35, pitch: -0.5, yaw: -0.14 };
  const carry: HoldPose = { right: 0.2, up: -0.22, forward: 0.2, pitch: -0.35, yaw: 0.35 };
  let coverHeld = false;
  let closing: Promise<void> | null = null;
  const spec: ItemSpec = {
    id: 'sketchbook', object: base.object, hand: 'R', main, second, inspect, burden: 0.95, zoom: 30, shape: base.shape,
    get carry(): HoldPose { if (coverHeld) void closeCover(0.5).catch(() => {}); return carry; },
    get liftHeight(): number { if (coverHeld) void closeCover(0.45).catch(() => {}); return 0.06; },
  };

  const TABLE_YAW = 0;
  const tableBook = flat(LAST.x - 0.317, lastTop, LAST.z - 0.2, TABLE_YAW);
  const tableStand = standFor(LAST.x - 0.317, LAST.z - 0.2, TABLE_YAW);
  /** A step closer than for a look, so a quick hand reaches the book without bending. */
  const FETCH_STAND = standFor(LAST.x - 0.317, LAST.z - 0.2, TABLE_YAW, 0.39);
  const COUNTER_YAW = Math.PI;
  const counterBookAt = new Vector3(FC.x1 + 0.03 - BOOK.w / 2 + 0.045, FC.top, -1.3);
  const counterBook = flat(counterBookAt.x, counterBookAt.y, counterBookAt.z, COUNTER_YAW);
  // Far enough back that the body clears the counter's front.
  const counterStand = standFor(counterBookAt.x, counterBookAt.z, COUNTER_YAW, 0.48);
  tableBook.decompose(book.object.position, book.object.quaternion, book.object.scale);
  scene.add(book.object);
  const item = new Item(spec);

  // Wrapping paper laid out on the back counter, ready.
  const paper = new MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.88, side: DoubleSide, envMapIntensity: 0.4 });
  const wrap = wrapper(BOOK.w, BOOK.h, BOOK.t, paper);
  const WRAP_YAW = Math.PI;
  const wrapAt = flat(0.42, BC.top, -2.605, WRAP_YAW);
  wrapAt.decompose(wrap.group.position, wrap.group.quaternion, wrap.group.scale);
  scene.add(wrap.group);
  const wrapEdge = flat(BC.x1 - BOOK.w / 2 + 0.045, BC.top, -2.605, WRAP_YAW);
  const wrapEdgeStand = standFor(BC.x1 - BOOK.w / 2 + 0.045, -2.605, WRAP_YAW, 0.39);
  const wrapStand = standFor(0.42, -2.605, WRAP_YAW, 0.385, 0.0);
  // A pad of the same paper with its brown roll behind.
  fixed.add(at(slab(0.4, 0.012, 0.3, plain(0xece7dc, 0.9), 0.002), 0.2, BC.top + 0.006, -2.86));
  const roll = rod(0.035, 0.42, plain(0xa57c52, 0.85));
  roll.rotation.z = Math.PI / 2;
  fixed.add(at(roll, 0.2, BC.top + 0.05, -2.93));

  // Small things would only add shadow passes; contact shading comes from the AO.
  fixed.updateMatrixWorld(true);
  fixed.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.geometry.computeBoundingSphere();
    if (m.geometry.boundingSphere!.radius * o.matrixWorld.getMaxScaleOnAxis() < 0.13) m.castShadow = false;
  });
  freeze(fixed);
  // Clear glass that writes no depth stays out of the AO pass; otherwise the AO is worked
  // out on the glass and each pane shows as a pale sheet over what is behind it.
  fixed.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && (m.material as MeshStandardMaterial).transparent && !(m.material as MeshStandardMaterial).depthWrite) m.userData.treatAsOpaque = true;
  });
  freeze(way.group, (o) => o === way.leaf);
  freeze(way.leaf, (o) => (o as Mesh).material === doorGlass);

  // ------------------------------------------------------------ people
  const amira = actor('amira', await cast.person('amira'), world, time);
  const outdoors = new CollisionWorld({ x0: -9, x1: 9, z0: FRONT + WALL + 0.02, z1: across - 0.3 });
  outdoors.post('lamp', LAMP.x, LAMP.z, 0.18);
  outdoors.box('car', 3.4, curb + 1.25, 4.4, 1.9);
  // The doorway is the one way back in.
  const owner: Actor = actor('owner', await cast.person('owner'), outdoors, time);
  owner.person.ground = (_x, z) => (z > curb + 0.1 && z < curb + 7.2 ? road : 0);
  amira.walker.others = [owner.walker];
  owner.walker.others = [amira.walker];
  scene.add(amira.person.object, owner.person.object);

  // ------------------------------------------------------------ handling helpers
  // The left hand lies flat on the cover, fingers toward the top and the wrist past the
  // bottom edge, so the forearm never crosses the cover as it turns. The thumb finds the
  // free edge and folds round it.
  const coverGrip = palmAt(new Vector3(0.098, -0.062, 0.0105), new Vector3(-0.12, 1, 0), new Vector3(0, 0, -1));
  const coverShape = { kind: 'box', min: [0, -0.105, -0.0013], max: [0.15, 0.105, 0.0013] } as const;
  let coverFingers: JointPose | null = null;
  const coverPalm = (): Matrix4 => {
    const hinge = book.object.children[3];
    hinge.updateWorldMatrix(true, false);
    return new Matrix4().multiplyMatrices(hinge.matrixWorld, coverGrip);
  };
  const facing = (): Vector3 => new Vector3(0, 0, 1).transformDirection(book.object.matrixWorld);
  async function openCover(): Promise<void> {
    coverFingers ??= amira.person.left.fit(coverGrip, coverShape, FINGERS.plate);
    await amira.hands.reach('L', coverPalm, facing(), coverFingers, { seconds: 0.7, standoff: 0.05 });
    coverHeld = true;
    await time.run(1.5, (k) => book.open(minJerk(k)));
  }
  async function closeCover(seconds: number): Promise<void> {
    if (!coverHeld) return closing ?? undefined;
    coverHeld = false;
    const run = async (): Promise<void> => {
      const arm = amira.person.arms.L;
      await time.run(seconds, (k) => { book.open(1 - minJerk(k)); arm.palm.copy(coverPalm()); });
      await amira.hands.letGo('L', facing(), 0.4);
    };
    closing = run().finally(() => { closing = null; });
    return closing;
  }

  const walkTo = async (s: Stand): Promise<void> => {
    let there = false;
    void amira.walker.goTo(s.x, s.z, s.yaw).then(() => { there = true; });
    await time.until(() => there, 12);
    amira.walker.cancel();
  };
  let bookWhere: 'table' | 'counter' | 'away' = 'table';
  /** Have the book in Amira's hands, closed, wherever it was left. */
  const fetchBook = async (): Promise<void> => {
    if (amira.hands.item === item) {
      if (coverHeld) await closeCover(0.5);
      else if (closing) await closing;
      return;
    }
    const stand = bookWhere === 'counter' ? counterStand : FETCH_STAND;
    const at = item.position(new Vector3());
    // The walk may end a few centimetres off; a hand only closes on what it truly reaches, so
    // look again for the best place to stand from where the feet are and try once more.
    for (let tries = 0; tries < 2 && amira.hands.item !== item; tries++) {
      await walkTo(workSpot(stand, at, 'R', world));
      await amira.hands.pickUp(item, carry);
    }
    if (amira.hands.item === item) await amira.hands.moveTo(carry, { seconds: 0.5 });
  };

  // ------------------------------------------------------------ the owner outside
  const OWNER_WAIT = [{ x: 0.95, z: curb - 0.55, yaw: 0.15 }, { x: 0.45, z: curb - 0.65, yaw: -0.2 }];
  const AWAY = { x: 0.2, z: curb + 6.3 };
  const GONE = { x: -8.6, z: curb + 7.3 };
  const THRESHOLD: Stand = { x: DOOR.x - 0.12, z: FRONT + WALL + 0.36, yaw: Math.PI };
  let ownerMode: 'waiting' | 'leaving' | 'returning' | 'gone' = 'waiting';
  let ownerRun = 0;
  let paceTimer = 4;
  let paceIndex = 0;
  const ownerWalk = (x: number, z: number, yaw: number | null, pace: number): Promise<void> => owner.walker.goTo(x, z, yaw, pace);
  const leave = async (pace: number): Promise<void> => {
    const run = ++ownerRun;
    ownerMode = 'leaving';
    await ownerWalk(AWAY.x, AWAY.z, null, pace);
    if (run !== ownerRun) return;
    await ownerWalk(GONE.x, GONE.z, null, pace);
    if (run !== ownerRun) return;
    ownerMode = 'gone';
    owner.person.object.visible = false;
    if (owner.hands.item === item) book.object.visible = false;
  };

  // ------------------------------------------------------------ door
  const handle = (): Matrix4 => {
    way.leaf.updateWorldMatrix(true, false);
    const p = way.leaf.localToWorld(new Vector3(...way.handle));
    const across = new Vector3(1, 0, 0).transformDirection(way.leaf.matrixWorld);
    const push = new Vector3(0, 0, 1).transformDirection(way.leaf.matrixWorld);
    return palmAt(p.addScaledVector(push, -0.012), across.multiplyScalar(-1).add(new Vector3(0, 0.25, 0)), push);
  };
  const DOOR_STAND: Stand = { x: DOOR.x - 0.42, z: FRONT - 0.34, yaw: 0 };
  let doorAmount = 0;
  const setDoor = (a: number): void => { doorAmount = a; way.open(a); };
  let doorHand: 'L' | 'R' | null = null;
  const freeHand = (): 'L' | 'R' => (amira.hands.item ? 'L' : 'R');
  /** Push the door open with a hand on the bar, then let it swing on; the cold comes in. */
  const pushDoor = async (s: Stagecraft, to: number): Promise<void> => {
    const side = freeHand();
    await amira.hands.reach(side, handle, new Vector3(0, 0, -1), 'wrap', { seconds: 0.7 });
    s.sound('door');
    const from = doorAmount;
    const weather = (): void => {
      cold.intensity = COLD + 6 * smooth(doorAmount / 1.2);
      rain.material.opacity = 0.1 + 0.12 * smooth(doorAmount / 1.2);
    };
    // The hand rides the bar as far as the arm can follow, speeding the door up...
    const pushed = Math.min(0.45, to - from);
    const PUSH = 0.55;
    await time.run(PUSH, (k) => {
      setDoor(from + pushed * k * k);
      amira.person.arms[side].palm.copy(handle());
      weather();
    });
    // ...then lets go, and the door only slows from there until it stops.
    const away = amira.hands.letGo(side, new Vector3(0, 0, -1), 0.45);
    const start = from + pushed;
    const left = to - start;
    if (left > 0.001) {
      const speed = (2 * pushed) / PUSH;
      // A quadratic ease-out that leaves at the speed the hand gave it.
      const swing = (2 * left) / speed;
      await time.run(swing, (k) => {
        setDoor(start + left * (1 - (1 - k) * (1 - k)));
        weather();
      });
    }
    await away;
  };
  const closeDoor = async (s: Stagecraft): Promise<void> => {
    const from = doorAmount;
    await time.run(2.4, (k) => {
      // The closer swings it back, slowing as it catches.
      setDoor(from * (1 - smooth(k)));
      cold.intensity = COLD + 6 * smooth(doorAmount / 1.2);
      rain.material.opacity = 0.1 + 0.12 * smooth(doorAmount / 1.2);
    });
    s.sound('door-shut');
  };

  // ------------------------------------------------------------ hotspots
  const story = CAFE.spots;
  const spot = (id: keyof typeof story, h: Omit<Hotspot, 'id' | 'prompt' | 'line' | 'enabled'>): Hotspot => ({ id, prompt: story[id].prompt, line: story[id].line, enabled: true, ...h });
  let sketchSeen = false;
  const bookAtTable = new Vector3().setFromMatrixPosition(tableBook).add(new Vector3(0, 0.03, 0));
  const sketchSpot = spot('sketchbook', {
    at: bookAtTable.clone(), stand: { ...tableStand }, item,
    act: async () => {
      // Let go with the left hand, then turn the cover with it.
      await amira.hands.moveTo(reading, { seconds: 0.55 });
      await openCover();
      sketchSeen = true;
    },
  });
  const glassPalm = (): Matrix4 => palmAt(new Vector3(CASE.x + 0.12, FC.top + 0.25, CASE.z + 0.235), new Vector3(0.15, 1, 0), new Vector3(0, 0, -1));
  const jarPalm = (): Matrix4 => palmAt(new Vector3(TIP.x + 0.065, FC.top + 0.07, TIP.z + 0.025), new Vector3(-0.1, 1, -0.1), new Vector3(-1, 0, -0.25));
  const hotspots: Hotspot[] = [
    sketchSpot,
    spot('door', {
      at: new Vector3(DOOR.x, 1.3, FRONT + 0.1), stand: DOOR_STAND, reach: 1.4,
      act: async (s) => {
        const side = freeHand();
        await amira.hands.reach(side, handle, new Vector3(0, 0, -1), 'wrap', { seconds: 0.8 });
        doorHand = side;
        amira.person.lookTarget = owner.person.position.clone().add(new Vector3(0, 1.5, 0));
        if (ownerMode === 'waiting') void leave(0.95);
        s.shot(new Vector3(DOOR.x + 0.25, 1.7, FRONT - 1.7), new Vector3(DOOR.x - 0.3, 1.3, FRONT + 4), 46, 1.4);
        await time.run(2.4, () => { amira.person.lookTarget?.copy(owner.person.position).add(new Vector3(0, 1.5, 0)); });
        if (!sketchSeen) await releaseDoor();
      },
    }),
    spot('tip_jar', {
      at: new Vector3(TIP.x, FC.top + 0.08, TIP.z), stand: standFor(TIP.x, TIP.z, Math.PI, 0.42, 0.1),
      touch: { side: 'R', palm: jarPalm, approach: new Vector3(0.5, 0.2, 0.8).normalize(), fingers: 'mug', seconds: 2.4, sound: 'glass' },
    }),
    spot('pastries', {
      at: new Vector3(CASE.x, FC.top + 0.2, CASE.z), stand: standFor(CASE.x + 0.12, CASE.z, Math.PI, 0.5, 0.08),
      touch: { side: 'R', palm: glassPalm, approach: new Vector3(0, 0, 1), fingers: 'open', seconds: 2.8, sound: 'glass' },
      shot: { position: new Vector3(CASE.x + 0.55, FC.top + 0.55, CASE.z + 0.75), target: new Vector3(CASE.x - 0.05, FC.top + 0.12, CASE.z), fov: 40 },
    }),
    // Only looked at: a hand flat on a table top means bending down to it.
    spot('last_table', {
      at: RING.clone(), stand: { x: RING.x + 0.5, z: RING.z - 0.42, yaw: -0.9 },
      shot: { position: new Vector3(LAST.x + 0.2, 1.42, LAST.z + 0.82), target: RING.clone().add(new Vector3(0.05, 0.05, -0.1)), fov: 42 },
    }),
    spot('rain_window', {
      at: new Vector3(-1.75, 1.45, FRONT), stand: { x: -1.75, z: FRONT - 0.58, yaw: 0.05 },
      shot: { position: new Vector3(-0.85, 1.55, FRONT - 1.0), target: new Vector3(-2.2, 1.4, FRONT + 2.5), fov: 46 },
      act: async () => {
        await time.run(3.2, (k) => { winGlass.uniforms.gain.value = 0.7 + 0.9 * Math.sin(Math.PI * smooth(k)); });
      },
    }),
  ];
  async function releaseDoor(): Promise<void> {
    if (!doorHand) return;
    const side = doorHand;
    doorHand = null;
    await amira.hands.letGo(side, new Vector3(0, 0, -1), 0.45);
  }

  const drops: Place['drops'] = [{
    id: 'counter', prompt: 'Leave it on the counter', accepts: ['sketchbook'], at: counterBookAt.clone().add(new Vector3(0, 0.03, 0)), stand: counterStand, reach: 1.3,
    where: () => counterBook.clone(),
    onPlaced: () => {
      bookWhere = 'counter';
      item.home.copy(counterBook);
      sketchSpot.at.copy(counterBookAt).add(new Vector3(0, 0.03, 0));
      Object.assign(sketchSpot.stand, counterStand);
    },
  }];

  // ------------------------------------------------------------ outcomes
  const OFFER: HoldPose = { right: 0.06, up: -0.1, forward: 0.42, pitch: -0.12 };
  // The owner lays his palm on the back cover above Amira's fingers, his fingers curling
  // over the top edge and his thumb round the side.
  const OWNER_GRIP = grip([-0.012, 0.085, -0.012], [-0.25, 1, 0], [0, 0, 1], 'plate');
  const OWNER_HOLD: HoldPose = { right: 0.06, up: -0.14, forward: 0.32, pitch: -0.35, yaw: Math.PI };
  // Then lowered and carried on the hand, cover up, as he walks off.
  const OWNER_CARRY: HoldPose = { right: 0.16, up: -0.36, forward: 0.2, pitch: -0.9, yaw: Math.PI - 0.15 };

  /** Still in the doorway: the closer waits until Amira has stepped back in. */
  const inDoorway = (): boolean => amira.person.position.z > FRONT - 0.55 && Math.abs(amira.person.position.x - DOOR.x) < 0.9;
  const callAfter = async (s: Stagecraft): Promise<void> => {
    s.shot(null);
    await releaseDoor();
    // He has stopped across the road to put his hood up, so he is still within call.
    const run = ++ownerRun;
    ownerMode = 'returning';
    owner.walker.cancel();
    if (!owner.person.object.visible) {
      // Round the corner out of sight, near enough to have heard the door.
      owner.person.place(-2.6, curb + 3.4, Math.PI / 2);
      owner.person.object.visible = true;
    }
    await fetchBook();
    await walkTo(DOOR_STAND);
    // Over Amira's shoulder, out through the door: the call, the owner turning, the handover.
    s.shot(new Vector3(DOOR.x - 1.25, 1.75, FRONT - 1.55), new Vector3(DOOR.x + 0.15, 1.3, FRONT + 1.2), 52, 1.0);
    const opening = pushDoor(s, 1.45);
    await time.wait(0.35);
    s.sound('rain-open');
    // Amira calls out as the door swings; the owner turns and hurries back.
    s.sound('call');
    owner.person.lookTarget = new Vector3(DOOR.x, 1.5, FRONT);
    let back = false;
    void ownerWalk(THRESHOLD.x, THRESHOLD.z, THRESHOLD.yaw, 2.0).then(() => { back = true; });
    await opening;
    await walkTo({ x: DOOR.x + 0.04, z: FRONT - 0.27, yaw: 0 });
    amira.person.lookTarget = owner.person.position.clone().add(new Vector3(0, 1.55, 0));
    // The book comes up to be offered as he arrives.
    await time.until(() => back || run !== ownerRun || Math.hypot(owner.person.position.x - THRESHOLD.x, owner.person.position.z - THRESHOLD.z) < 1.6, 12);
    const has = amira.hands.item === item;
    if (has) await amira.hands.moveTo(OFFER, { seconds: 0.7 });
    await time.until(() => back || run !== ownerRun, 8);
    owner.person.lookTarget = amira.person.position.clone().add(new Vector3(0, 1.3, 0));
    if (has && amira.hands.item === item) await owner.hands.receive(amira.hands, 'R', OWNER_GRIP, OWNER_HOLD);
    sketchSpot.enabled = false;
    bookWhere = 'away';
    // The book is his again. The thanks, his going and the door closing all happen while the
    // player can already move.
    void (async () => {
      const face = amira.person.position.clone().add(new Vector3(0, 1.55, 0));
      amira.person.lookTarget = owner.person.position.clone().add(new Vector3(0, 1.6, 0));
      await time.run(1.1, (k) => { owner.person.lookTarget?.copy(face).setY(face.y - Math.sin(k * Math.PI) * 0.55); });
      if (run !== ownerRun) return;
      if (owner.hands.item === item) await owner.hands.moveTo(OWNER_CARRY, { seconds: 0.8 });
      owner.person.lookTarget = null;
      amira.person.lookTarget = null;
      void leave(1.15);
      await time.wait(1.0);
      await time.until(() => !inDoorway() || run !== ownerRun, 60);
      if (run !== ownerRun) return;
      await closeDoor(s);
    })().catch(() => {});
  };

  const keepSafe = async (s: Stagecraft): Promise<void> => {
    s.shot(null);
    await releaseDoor();
    await fetchBook();
    const walk = walkTo(wrapEdgeStand);
    const near = (): boolean => Math.hypot(amira.person.position.x - wrapEdgeStand.x, amira.person.position.z - wrapEdgeStand.z) < 1.3;
    await Promise.race([walk, time.until(near, 20)]);
    s.shot(new Vector3(1.35, 1.5, -2.2), new Vector3(0.5, BC.top + 0.02, -2.68), 42, 1.4);
    await walk;
    await amira.hands.putDown(wrapEdge.clone());
    // Slide it onto the paper with a flat hand.
    const from = new Vector3().setFromMatrixPosition(wrapEdge);
    const to = new Vector3().setFromMatrixPosition(wrapAt);
    const q = new Quaternion().setFromRotationMatrix(wrapAt);
    const slidePalm = (): Matrix4 => {
      const p = item.position(new Vector3()).add(new Vector3(0, BOOK.t + 0.012, 0.02));
      return palmAt(p, new Vector3(0, 0, -1), new Vector3(0, -1, 0));
    };
    await amira.hands.reach('R', slidePalm, new Vector3(0, 1, 0), 'plate', { seconds: 0.6 });
    void walkTo(wrapStand);
    await time.run(1.2, (k) => {
      item.setWorld(new Matrix4().compose(v.lerpVectors(from, to, minJerk(k)), q, new Vector3(1, 1, 1)));
      amira.person.arms.R.palm.copy(slidePalm());
    });
    item.captureRest();
    await amira.hands.letGo('R', new Vector3(0, 1, 0), 0.4);
    await time.until(() => !amira.walker.busy, 3);
    // Fold the long sides, then the ends, each hand following the paper's edge.
    // With `across`, the hand comes in from its own side instead of from behind the paper.
    const tipPalm = (tipObject: Object3D, across = 0): (() => Matrix4) => () => {
      tipObject.updateWorldMatrix(true, false);
      const m = tipObject.matrixWorld;
      const p = new Vector3().setFromMatrixPosition(m);
      const n = new Vector3(0, 0, 1).transformDirection(m);
      const back = new Vector3(0, -1, 0).transformDirection(m);
      return palmAt(p.addScaledVector(n, -0.012).addScaledVector(back, 0.02), across ? new Vector3(across, 0, 0) : back, n);
    };
    const fold = async (left: () => Matrix4, right: () => Matrix4, set: (k: number) => void): Promise<void> => {
      set(0.12);
      await Promise.all([amira.hands.reach('L', left, new Vector3(0, 1, 0), 'plate', { seconds: 0.6 }), amira.hands.reach('R', right, new Vector3(0, 1, 0), 'plate', { seconds: 0.6 })]);
      s.sound('paper');
      await time.run(1.0, (k) => {
        set(0.12 + 0.88 * minJerk(k));
        amira.person.arms.L.palm.copy(left());
        amira.person.arms.R.palm.copy(right());
      });
      await Promise.all([amira.hands.letGo('L', new Vector3(0, 1, 0), 0.35), amira.hands.letGo('R', new Vector3(0, 1, 0), 0.35)]);
    };
    await fold(tipPalm(wrap.tips.left), tipPalm(wrap.tips.right), (k) => wrap.fold(k, 0));
    await fold(tipPalm(wrap.tips.near, 1), tipPalm(wrap.tips.far, -1), (k) => wrap.fold(1, k));
    // A last press on the parcel.
    const press = (): Matrix4 => palmAt(item.position(new Vector3()).add(new Vector3(0.02, BOOK.t + 0.02, 0.03)), new Vector3(0, 0, -1), new Vector3(0, -1, 0));
    await amira.hands.reach('R', press, new Vector3(0, 1, 0), 'plate', { seconds: 0.5 });
    await time.wait(0.3);
    await amira.hands.letGo('R', new Vector3(0, 1, 0), 0.45);
    sketchSpot.enabled = false;
    bookWhere = 'away';
  };

  // ------------------------------------------------------------ the drawing on the last page
  let drawn = false;
  const drawSketch = (): void => {
    drawn = true;
    const camera = new PerspectiveCamera(36, 600 / 846, 0.05, 40);
    camera.position.set(LAST.x + 0.05, 1.18, LAST.z + 0.55);
    camera.lookAt(SPAWN.x - 0.05, 1.3, SPAWN.z);
    camera.updateMatrixWorld(true);
    const hidden: Object3D[] = [book.object, owner.person.object, rain.mesh, wrap.group];
    const was = hidden.map((o) => o.visible);
    for (const o of hidden) o.visible = false;
    amira.person.place(SPAWN.x, SPAWN.z, 0.35);
    amira.person.lookTarget = camera.position.clone().add(new Vector3(0.4, -0.5, 0));
    for (let i = 0; i < 40; i++) amira.person.update(1 / 60);
    const canvas = page.image as HTMLCanvasElement;
    pencilSketch(stage.renderer, scene, camera, canvas);
    page.needsUpdate = true;
    hidden.forEach((o, i) => { o.visible = was[i]; });
    amira.person.lookTarget = null;
    amira.person.place(place.spawn.x, place.spawn.z, place.spawn.yaw);
  };

  // The two lamps inside only take shadows from the room: the street, its lamp and car
  // and the owner out there stay out of their shadow passes.
  const INDOOR = 1;
  const streetSide = new Set<Object3D>([outside, lamp, car, owner.person.object]);
  const indoors = (o: Object3D): void => {
    if (streetSide.has(o)) return;
    o.layers.enable(INDOOR);
    o.children.forEach(indoors);
  };
  indoors(scene);
  for (const l of lights) if (l !== streetBeam) l.shadow.camera.layers.set(INDOOR);

  // A light's shadow map is redrawn only on a frame when something in its view has moved.
  // Someone standing still still sways a little, so is redrawn at a quarter rate.
  interface Mover { object: Object3D; person: boolean; indoor: boolean; radius: number; centre: (out: Vector3) => void; sample: (out: number[]) => void; last: number[]; now: number[]; moved: boolean }
  const matrices = (out: number[], ...parts: (Object3D | Matrix4)[]): void => {
    for (const p of parts) {
      const m = p instanceof Matrix4 ? p : (p.updateWorldMatrix(true, false), p.matrixWorld);
      for (const e of m.elements) out.push(e);
    }
  };
  const someone = (a: Actor, indoor: boolean): Mover => ({
    object: a.person.object, person: true, indoor, radius: 0.75, last: [], now: [], moved: true,
    centre: (out) => { a.person.object.getWorldPosition(out).y += 0.9; },
    sample: (out) => {
      const { L, R } = a.person.arms;
      matrices(out, a.person.object, L.palm, R.palm);
      out.push(L.weight, R.weight, L.fingerWeight, R.fingerWeight);
    },
  });
  const thing = (object: Object3D, parts: Object3D[], radius: number, middle = new Vector3()): Mover => ({
    object, person: false, indoor: true, radius, last: [], now: [], moved: true,
    centre: (out) => { object.localToWorld(out.copy(middle)); },
    sample: (out) => matrices(out, ...parts),
  });
  const movers: Mover[] = [
    someone(amira, true),
    someone(owner, false),
    thing(book.object, [book.object, book.object.children[3]], 0.3),
    thing(way.leaf, [way.leaf], 1.25, new Vector3(-DOOR.w / 2, DOOR.h / 2, 0)),
    thing(wrap.group, [wrap.group, wrap.tips.left, wrap.tips.right, wrap.tips.near, wrap.tips.far], 0.3),
  ];
  const reach = new Sphere();
  const wasMoving = lights.map(() => true);
  let tick = 0;
  const refreshShadows = (all = false): void => {
    tick++;
    for (const m of movers) {
      m.now.length = 0;
      m.sample(m.now);
      m.moved = m.now.length !== m.last.length || m.now.some((x, i) => x !== m.last[i]);
      [m.last, m.now] = [m.now, m.last];
    }
    lights.forEach((l, i) => {
      const view = l.shadow.getFrustum();
      let moving = false;
      let idle = false;
      for (const m of movers) {
        if (!m.object.visible || (!m.indoor && l !== streetBeam)) continue;
        if (!m.moved && !(m.person && tick % 4 === 0)) continue;
        m.centre(reach.center);
        reach.radius = m.radius;
        if (!view.intersectsSphere(reach)) continue;
        if (m.moved) moving = true;
        else idle = true;
      }
      // Once more after the last movement, so whatever just left the view is gone from it.
      if (all || moving || idle || wasMoving[i]) l.shadow.needsUpdate = true;
      wasMoving[i] = moving;
    });
  };

  const place: Place = {
    id: 'cafe', scene, world, playerName: 'amira',
    look: { exposure: 1.8, bloom: 0.55, vignette: 0.45, saturation: -0.05, contrast: 0.14 },
    bounce: { min: [-W / 2, 0, -D / 2], max: [W / 2, H, curb], probes: [7, 3, 8], bounces: 2, eye: [-0.6, 1.5, 0.6], intensity: 1.2 },
    spawn: SPAWN,
    view: { yaw: 0.35 - Math.PI, pitch: 0.22 },
    opening: { from: new Vector3(0.9, 2.15, 2.55), to: new Vector3(0.45, 1.85, 2.2), target: new Vector3(-1.6, 1.15, -1.9), fov: 50 },
    surface: (x, z) => (z > FRONT ? 'wet' : z < FC.z0 + 0.02 && x < BC.x1 + 0.2 ? 'tile' : 'wood'),
    hotspots,
    drops,
    exit: {
      id: 'exit', prompt: CAFE.next, line: '', at: new Vector3(DOOR.x, 1.1, FRONT + 0.1), enabled: true,
      stand: DOOR_STAND,
      act: async (s) => {
        await releaseDoor();
        await pushDoor(s, 1.3);
      },
    },
    actors: [amira, owner],
    outcomes: [callAfter, keepSafe],
    // Going back to the door calls the owner; taking the book behind the counter keeps it.
    answers: [{ at: new Vector3(DOOR.x, 1.25, FRONT), reach: 1.7 }, { at: new Vector3(wrapEdgeStand.x, BC.top + 0.05, wrapEdgeStand.z - 0.4), reach: 1.7 }],
    baking: (on) => {
      winGlass.uniforms.gain.value = on ? 4 : 0.7;
      doorGlass.uniforms.gain.value = on ? 4 : 0.7;
      bulbGlow.emissiveIntensity = on ? 30 : 3;
      sconceGlow.emissiveIntensity = on ? 25 : 3;
      glassCase.glow.emissiveIntensity = on ? 8 : 2.2;
      for (const o of [amira.person.object, owner.person.object]) o.visible = !on;
      refreshShadows(true);
      if (!on && !drawn) drawSketch();
    },
    update: (dt, now) => {
      winGlass.uniforms.time.value = now;
      doorGlass.uniforms.time.value = now + 7;
      rain.update(now);
      refreshShadows();
      if (coverHeld) amira.person.arms.L.palm.copy(coverPalm());
      if (ownerMode === 'waiting' && !owner.walker.busy) {
        paceTimer -= dt;
        if (paceTimer < 0) {
          paceIndex = 1 - paceIndex;
          paceTimer = 5 + random() * 4;
          const p = OWNER_WAIT[paceIndex];
          void ownerWalk(p.x, p.z, p.yaw, 0.6);
        }
      }
    },
    reset: () => {
      ownerRun++;
      for (const a of [amira, owner]) { a.hands.reset(); a.walker.cancel(); a.person.lookTarget = null; a.person.object.visible = true; }
      amira.person.place(SPAWN.x, SPAWN.z, SPAWN.yaw);
      owner.person.place(OWNER_WAIT[0].x, OWNER_WAIT[0].z, OWNER_WAIT[0].yaw);
      ownerMode = 'waiting';
      paceTimer = 3;
      paceIndex = 0;
      coverHeld = false;
      closing = null;
      doorHand = null;
      sketchSeen = false;
      bookWhere = 'table';
      item.home.copy(tableBook);
      item.setWorld(tableBook);
      item.captureRest();
      item.held = false;
      book.open(0);
      book.object.visible = true;
      sketchSpot.enabled = true;
      sketchSpot.at.copy(bookAtTable);
      Object.assign(sketchSpot.stand, tableStand);
      wrap.fold(0, 0);
      setDoor(0);
      cold.intensity = COLD;
      refreshShadows(true);
      rain.material.opacity = 0.1;
      winGlass.uniforms.gain.value = 0.7;
    },
  };
  place.reset();
  return place;
};

