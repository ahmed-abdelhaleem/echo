import { BufferGeometry, CanvasTexture, Color, Mesh, MeshBasicMaterial, MeshStandardMaterial, Vector3 } from 'three';
import type { Hour } from '../play/beats';
import { painted, seeded } from '../world/models';
import { bookRoom, clearGlass, interior, laundryRoom, shopfront, SIGN } from './street-props';
import type { TownBuild } from './town-build';
import { kitBuilding } from './town-buildings-front';
import { house, type Opening } from './town-buildings-house';
import { Frame, rng, Signs, type Batch } from './town-buildings-kit';
import { BLOCKS, groundAt, SPOTS } from './town-plan';

/**
 * High Street's shops, with flats above: real shop windows with rooms behind the glass
 * (Tidewater Books and the launderette have built rooms, the rest painted ones in a lit
 * box), each with its own hours. Behind them, flats on Mill Lane and Ferry Street and the
 * shops' back yards.
 */

const B = BLOCKS.shops;
const LINE = B.z1;
const BACK = LINE - 10;

interface Shop {
  id: string; name: string; s0: number; s1: number; door: [number, number]; paint: number; fascia: string; letters: string;
  inside: 'books' | 'laundry' | CanvasTexture; light: number; font?: string;
  /** Brightness of the room at each hour. */
  hours: Record<Hour, number>;
}

/** A painted room for the shops without a built one: shelves, counter, goods, light. */
function room(kind: 'bakery' | 'florist' | 'pharmacy' | 'news'): CanvasTexture {
  const r = seeded(kind.length * 31 + 7);
  return painted(1024, 512, (c) => {
    const wall = c.createLinearGradient(0, 0, 0, 512);
    const tone = { bakery: ['#d9b98a', '#a07a4c'], florist: ['#cfd6c2', '#7d8a70'], pharmacy: ['#eef1ee', '#b8c2be'], news: ['#d8cdb4', '#8a7a5e'] }[kind];
    wall.addColorStop(0, tone[0]);
    wall.addColorStop(1, tone[1]);
    c.fillStyle = wall;
    c.fillRect(0, 0, 1024, 512);
    if (kind === 'bakery') {
      // Bread racks: rows of loaves, baskets of rolls, a counter with cakes under glass.
      for (const y of [120, 205, 290]) {
        c.fillStyle = '#6a4a2a';
        c.fillRect(40, y, 560, 10);
        for (let x = 50; x < 590; x += 38 + r() * 10) {
          c.fillStyle = `hsl(${28 + r() * 10}, ${55 + r() * 15}%, ${38 + r() * 18}%)`;
          c.beginPath();
          c.ellipse(x + 16, y - 14, 18 + r() * 4, 13 + r() * 3, 0, 0, Math.PI * 2);
          c.fill();
          c.fillStyle = 'rgba(255,230,180,0.35)';
          c.fillRect(x + 6, y - 22, 20, 3);
        }
      }
      c.fillStyle = '#5a3a22';
      c.fillRect(620, 330, 404, 182);
      c.fillStyle = 'rgba(220,235,240,0.35)';
      c.fillRect(630, 250, 380, 80);
      for (let x = 650; x < 990; x += 70) {
        c.fillStyle = ['#f2e2c8', '#c98a5a', '#e8c0c8', '#7a4a2a'][Math.floor(r() * 4)];
        c.beginPath();
        c.arc(x + 25, 312, 24, Math.PI, 0);
        c.fill();
      }
      c.fillStyle = '#3a2a1a';
      c.font = '600 44px Georgia, serif';
      c.fillText('Fresh this morning', 640, 120);
    } else if (kind === 'florist') {
      for (let i = 0; i < 26; i++) {
        const x = 30 + r() * 960;
        const y = 300 + r() * 160;
        c.fillStyle = '#3a4a3a';
        c.fillRect(x - 22, y, 44, 512 - y);
        for (let k = 0; k < 14; k++) {
          c.fillStyle = `hsl(${[350, 40, 300, 55, 10, 200][Math.floor(r() * 6)]}, ${60 + r() * 30}%, ${45 + r() * 25}%)`;
          c.beginPath();
          c.arc(x + (r() - 0.5) * 60, y - 10 - r() * 70, 6 + r() * 8, 0, Math.PI * 2);
          c.fill();
        }
        c.strokeStyle = '#3f6a2f';
        c.lineWidth = 3;
        for (let k = 0; k < 6; k++) { c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 70, y - 50 - r() * 50); c.stroke(); }
      }
      for (let i = 0; i < 9; i++) {
        c.fillStyle = '#4f7a3a';
        c.beginPath();
        c.ellipse(80 + i * 110, 60 + r() * 30, 50, 30, 0, 0, Math.PI * 2);
        c.fill();
      }
    } else if (kind === 'pharmacy') {
      for (const y of [110, 190, 270, 350]) {
        c.fillStyle = '#d9dedb';
        c.fillRect(20, y, 984, 8);
        for (let x = 30; x < 990; x += 22 + r() * 16) {
          c.fillStyle = `hsl(${[150, 200, 0, 30, 270][Math.floor(r() * 5)]}, ${30 + r() * 40}%, ${55 + r() * 30}%)`;
          const h = 26 + r() * 34;
          c.fillRect(x, y - h, 14 + r() * 8, h);
        }
      }
      c.fillStyle = '#e8ece9';
      c.fillRect(300, 380, 424, 132);
      c.fillStyle = '#2a8a5a';
      c.fillRect(470, 20, 84, 28);
      c.fillRect(498, 0, 28, 72);
    } else {
      for (const y of [140, 240]) {
        c.fillStyle = '#5a4a3a';
        c.fillRect(30, y, 600, 8);
        for (let x = 36; x < 620; x += 54) {
          c.fillStyle = `hsl(${r() * 360}, ${40 + r() * 40}%, ${40 + r() * 30}%)`;
          c.fillRect(x, y - 70, 46, 70);
          c.fillStyle = 'rgba(255,255,255,0.7)';
          c.fillRect(x + 5, y - 62, 36, 8);
        }
      }
      c.fillStyle = '#6a4a2a';
      c.fillRect(660, 300, 364, 212);
      for (let i = 0; i < 6; i++) {
        c.fillStyle = `hsl(${r() * 360}, 60%, 55%)`;
        c.fillRect(680 + i * 55, 260, 40, 40);
      }
    }
    // Light from above, falling off to the floor and corners.
    const lamp = c.createRadialGradient(512, 40, 20, 512, 200, 600);
    lamp.addColorStop(0, 'rgba(255,240,210,0.35)');
    lamp.addColorStop(1, 'rgba(0,0,0,0.35)');
    c.fillStyle = lamp;
    c.fillRect(0, 0, 1024, 512);
  });
}


const SHOP_GLASS = clearGlass();

/** A board hung from a bracket over the pavement, painted the same on both sides. */
function hangingSign(F: Frame, c: TownBuild, s: number, text: string, sub: string, ground: string, ink: string): void {
  const S = Signs.of(c);
  const uv = S.cell(256, 256, (g) => {
    g.fillStyle = ground;
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = ink;
    g.lineWidth = 8;
    g.strokeRect(12, 12, 232, 232);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.font = `700 54px ${SIGN}`;
    g.fillText(text, 128, 120);
    g.font = `400 30px Georgia, serif`;
    g.fillText(sub, 128, 175);
  });
  for (const side of [1, -1]) {
    const yaw = F.yaw + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
    S.put(c.fixed, uv, 0.62, 0.62, F.wx(s, 0.75) + Math.cos(F.yaw) * 0.012 * side, F.y + 3.55, F.wz(s, 0.75) - Math.sin(F.yaw) * 0.012 * side, yaw);
  }
  F.box('metal', s, 3.92, 0.5, 0.03, 0.03, 0.95, 0x1a1a1a, 0);
  F.box('metal', s, 3.75, 0.05, 0.08, 0.5, 0.05, 0x1a1a1a, 0);
}

/** Put a shopfront into a hole of a building front and light it by the hour. */
function fit(c: TownBuild, F: Frame, shop: Shop): void {
  const W = shop.s1 - shop.s0;
  const inside = shop.inside === 'books' ? bookRoom : shop.inside === 'laundry' ? laundryRoom : shop.inside;
  const front = shopfront({ width: W, name: shop.name, fascia: shop.fascia, letters: shop.letters, paint: shop.paint, door: shop.door, light: shop.light, inside, nameFont: shop.font });
  front.group.remove(front.light);
  // Plain painted parts join the batches; every shop shares one glass.
  front.group.updateMatrixWorld(true);
  front.group.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const mat = m.material as MeshStandardMaterial;
    if (mat.name === '' && mat.transparent && mat.isMeshStandardMaterial) { m.material = SHOP_GLASS; return; }
    if (mat.map && mat.emissiveMap === mat.map && !front.glow.includes(mat)) {
      // The fascia lettering joins the sign atlas.
      const img = mat.map.image as HTMLCanvasElement;
      // Copied at the painted size, so the names stay sharp up close.
      const uv = Signs.of(c, 1).copy(img, img.width, img.height);
      const a = m.geometry.attributes.uv;
      for (let i = 0; i < a.count; i++) a.setXY(i, uv[0] + a.getX(i) * (uv[2] - uv[0]), uv[1] + a.getY(i) * (uv[3] - uv[1]));
      m.material = Signs.of(c, 1).material;
      return;
    }
    if (mat.isMeshStandardMaterial && !mat.map && mat.emissive.getHex() !== 0 && m.geometry.attributes.uv) {
      // The lit ceiling of the window display.
      F.mesh('neon', m.geometry.clone().applyMatrix4(m.matrixWorld).translate(shop.s0, 0, 0), mat.emissive.clone().multiplyScalar(mat.emissiveIntensity * 0.8));
      m.geometry = new BufferGeometry();
      return;
    }
    if (!mat.isMeshStandardMaterial || mat.map || mat.transparent || mat.emissive.getHex() !== 0 || !m.geometry.attributes.uv) return;
    F.mesh(mat.metalness > 0.5 ? 'metal' : 'paint', m.geometry.clone().applyMatrix4(m.matrixWorld).translate(shop.s0, 0, 0), mat.color);
    m.geometry = new BufferGeometry();
  });
  front.group.position.set(F.wx(shop.s0, 0), F.y, F.wz(shop.s0, 0));
  front.group.rotation.y = F.yaw;
  // Built rooms are lit once and drawn unlit, so dim them by hand when the shop shuts.
  const basics: MeshBasicMaterial[] = [];
  front.group.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && (m.material as MeshBasicMaterial).isMeshBasicMaterial) basics.push(m.material as MeshBasicMaterial);
  });
  for (const m of front.glow) c.glows.push({ material: m, golden: shop.hours.golden, night: shop.hours.night, late: shop.hours.late });
  if (basics.length) c.tints.push({ apply: (hour) => { for (const m of basics) m.color.setScalar(shop.hours[hour]); } });
  c.fixed.add(front.group);
  const mid = (shop.s0 + shop.s1) / 2;
  c.lamps.push({ at: new Vector3(F.wx(mid, 0.9), F.y + 2.3, F.wz(mid, 0.9)), color: shop.light, power: 4, reach: 6 });
}

export async function shops(c: TownBuild, batch: Batch): Promise<void> {
  const r = rng(77);
  const door = (s0: number): Opening => ({ s0, s1: s0 + 1.1, y0: 0, y1: 2.75, kind: 'door', glass: 'glassB' });
  const hole = (s0: number, s1: number): Opening => ({ s0, s1, y0: -0.6, y1: 3.0, kind: 'hole' });
  const window = (s0: number, s1: number): Opening => ({ s0, s1, y0: 0.95, y1: 2.5, kind: 'window', floor: 0, glass: 'glassA' });
  const bx = (x: number): number => x;
  const list: { x0: number; x1: number; bays: ('plain' | 'large' | 'small' | 'double' | 'offset' | 'balcony')[]; floors: number; wall: 'brick' | 'render'; tint: number; roof: 'slate' | 'clay' | 'flat'; shops: Shop[]; extra: Opening[]; right?: 'auto' }[] = [
    {
      x0: 3, x1: 9, bays: ['small', 'small'], floors: 3, wall: 'render', tint: 0xe7cfc6, roof: 'slate', extra: [],
      shops: [{ id: 'florist', name: 'Sea Pink Flowers', s0: 0.25, s1: 5.75, door: [3.9, 5.0], paint: 0x5a7a5a, fascia: '#3f5a40', letters: '#f1e8d6', inside: room('florist'), light: 0xfff0d8, hours: { golden: 1, night: 0.7, late: 0.05 } }],
    },
    {
      x0: 9, x1: 18, bays: ['large', 'double', 'large'], floors: 4, wall: 'brick', tint: 0xb8907c, roof: 'slate', extra: [door(6.8), window(8.1, 8.75)],
      shops: [{ id: 'bookshop', name: 'Tidewater Books', s0: SPOTS.bookshop.x - 9 - 2.8, s1: SPOTS.bookshop.x - 9 + 2.8, door: [3.6, 4.7], paint: 0x24473f, fascia: '#1f3d36', letters: '#e9dcb8', inside: 'books', light: 0xffc98a, hours: { golden: 1, night: 0.95, late: 0.12 } }],
    },
    {
      x0: 18, x1: 33, bays: ['small', 'offset', 'small', 'offset', 'small'], floors: 3, wall: 'render', tint: 0xa6b9ad, roof: 'clay', extra: [door(11.6), window(13.1, 14.6)],
      shops: [
        { id: 'pharmacy', name: 'Harbor Pharmacy', s0: 0.3, s1: 4.7, door: [0.6, 1.7], paint: 0xe9ece8, fascia: '#2a7a52', letters: '#ffffff', inside: room('pharmacy'), light: 0xf2fbff, font: `600 64px ${SIGN}`, hours: { golden: 1, night: 0.6, late: 0.25 } },
        { id: 'launderette', name: 'Bright Tide Launderette', s0: SPOTS.launderette.x - 18 - 3, s1: SPOTS.launderette.x - 18 + 3, door: [0.7, 1.8], paint: 0x2f5f86, fascia: '#24506f', letters: '#f4f1e8', inside: 'laundry', light: 0xe6f3ff, font: `600 58px ${SIGN}`, hours: { golden: 1, night: 1, late: 1 } },
      ],
    },
    {
      x0: 33, x1: 45, bays: ['double', 'large', 'large', 'small'], floors: 4, wall: 'render', tint: 0xeee2c4, roof: 'slate', extra: [door(10.6)],
      shops: [
        { id: 'news', name: 'Gull & Post', s0: 0.3, s1: 3.7, door: [2.4, 3.4], paint: 0x7a2a2a, fascia: '#6a2222', letters: '#f2e6c8', inside: room('news'), light: 0xfff2d8, hours: { golden: 1, night: 0.8, late: 0.05 } },
        { id: 'bakery', name: "Fenwick's Bakery", s0: SPOTS.bakery.x - 33 - 3, s1: SPOTS.bakery.x - 33 + 3, door: [2.45, 3.55], paint: 0xd8c29a, fascia: '#efe3c4', letters: '#5a3a22', inside: room('bakery'), light: 0xffd8a0, hours: { golden: 1, night: 0.35, late: 0.04 } },
      ],
    },
    {
      x0: 45, x1: 54, bays: ['large', 'large', 'large'], floors: 4, wall: 'brick', tint: 0x8a6a5e, roof: 'flat', extra: [], right: 'auto',
      shops: [{ id: 'pub', name: 'The Lantern', s0: 0.3, s1: 8.7, door: [6.9, 8.0], paint: 0x1f2a24, fascia: '#16201b', letters: '#d9b46a', inside: interior('cafe'), light: 0xffb870, hours: { golden: 0.9, night: 1, late: 0.5 } }],
    },
  ];
  for (const [i, b] of list.entries()) {
    const built = await kitBuilding(c, batch, {
      rect: { x0: bx(b.x0), x1: bx(b.x1), z0: BACK, z1: LINE }, facing: 's', bays: b.bays, floors: b.floors, wall: b.wall, tint: b.tint, roof: b.roof, ridge: 'x',
      seed: 200 + i, back: 'auto', left: i === 0 ? 'auto' : 'blank', right: b.right ?? 'blank', name: `shops ${i}`,
      ground: [...b.shops.map((s) => hole(s.s0, s.s1)), ...b.extra], door: [0x2a3a4a, 0x5a2a2a, 0x2a4a3a][i % 3],
    });
    for (const s of b.shops) fit(c, built.frame, s);
  }
  const at = (x: number): Frame => new Frame(batch, x, groundAt(x, LINE), LINE, 0);
  // Bracket signs and a green cross over the pharmacy.
  hangingSign(at(0), c, 9.4, 'BOOKS', 'new & used', '#1f3d36', '#e9dcb8');
  hangingSign(at(0), c, 32.6, 'BREAD', 'since 1931', '#efe3c4', '#5a3a22');
  hangingSign(at(0), c, 53.6, 'INN', 'The Lantern', '#16201b', '#d9b46a');
  const P = at(0);
  P.box('neon', 18.6, 3.75, 0.45, 0.12, 0.5, 0.5, new Color(0.2, 1.0, 0.45), 0);
  P.box('neon', 18.6, 3.75, 0.45, 0.12, 0.16, 0.5, new Color(0.2, 1.0, 0.45), 0);
  P.box('neon', 18.6, 3.75, 0.45, 0.13, 0.5, 0.16, new Color(0.2, 1.0, 0.45), 0);
  P.box('metal', 18.6, 3.75, 0.12, 0.05, 0.05, 0.3, 0x1a1a1a, 0);
  // Outside the florist, buckets of flowers on a stepped stand.
  for (let k = 0; k < 6; k++) {
    const x = 3.6 + k * 0.42;
    P.box('timber', x, 0.25 + (k % 2) * 0.15, 0.35, 0.4, 0.5 + (k % 2) * 0.3, 0.5, 0x6a5038, 0, 1);
    P.cylinder('metal', x, 0.5 + (k % 2) * 0.3, 0.35, 0.14, 0.26, 0x8a9094, 8, 0.16);
    for (let f = 0; f < 6; f++) P.box('leaf', x + (r() - 0.5) * 0.18, 0.95 + (k % 2) * 0.3 + r() * 0.2, 0.35 + (r() - 0.5) * 0.18, 0.09, 0.09, 0.09, new Color().setHSL([0.95, 0.08, 0.83, 0.14, 0][k % 5], 0.7, 0.55), r());
  }
  c.world.box('flower stand', 4.65, LINE + 0.35, 2.6, 0.6, { y1: groundAt(4.6, LINE) + 1.2 });
  // A bench outside the bakery and two café tables by the pub.
  P.box('timber', 46.3, 0.45, 0.45, 1.4, 0.06, 0.4, 0x6a4a30, 0, 0);
  for (const x of [45.75, 46.85]) P.box('metal', x, 0.22, 0.45, 0.05, 0.44, 0.35, 0x1a1a1a, 0, 1);
  c.world.box('pub bench', 46.3, LINE + 0.45, 1.4, 0.45, { y1: groundAt(46, LINE) + 0.5 });

  backs(c, batch);
}

/** Flats on Mill Lane and Ferry Street, and the yards behind the shops. */
function backs(c: TownBuild, batch: Batch): void {
  const tints: [number, 'brick' | 'render'][] = [[0xd8c0a0, 'render'], [0xb08470, 'brick'], [0xe6dcc8, 'render'], [0xc8b0a0, 'render']];
  const spans: [number, number][] = [[3, 15], [15, 27.5], [27.5, 40], [40, 54]];
  spans.forEach(([a, b], i) => house(c, batch, {
    rect: { x0: a, x1: b, z0: B.z0, z1: B.z0 + 9.4 }, facing: 'n', floors: 3 + (i % 2), groundH: 3.1, floorH: 2.9, wall: tints[i][1], tint: tints[i][0],
    roof: i === 2 ? 'flat' : 'slate', ridge: 'x', seed: 220 + i, left: i === 3 ? 'auto' : 'blank', right: i === 0 ? 'auto' : 'blank', back: 'auto', name: `shops north ${i}`,
  }));
  house(c, batch, {
    rect: { x0: 44, x1: B.x1, z0: B.z0 + 9.4, z1: BACK }, facing: 'e', floors: 3, groundH: 3.1, floorH: 2.9, wall: 'brick', tint: 0xa47864, roof: 'slate', ridge: 'x',
    seed: 225, left: 'none', right: 'none', back: 'auto', name: 'shops ferry',
  });
  house(c, batch, {
    rect: { x0: B.x0, x1: 12, z0: B.z0 + 9.4, z1: BACK }, facing: 'w', floors: 3, groundH: 3.1, floorH: 2.9, wall: 'render', tint: 0xd6ccb4, roof: 'clay', ridge: 'x',
    seed: 226, left: 'none', right: 'none', back: 'auto', name: 'shops lane',
  });
  // The yard: single-storey stores behind the shops, a wall with a gate to the lane.
  const F = new Frame(batch, 0, groundAt(28, -20), 0, 0);
  const y0 = 0;
  F.quad('paving', [12, y0 + 0.012, BACK], [44, y0 + 0.012, BACK], [44, y0 + 0.012, B.z0 + 9.4], [12, y0 + 0.012, B.z0 + 9.4], 0x8f8a82);
  for (const [a, b] of [[12, 20], [21, 33], [34, 44]] as const) {
    house(c, batch, {
      rect: { x0: a, x1: b, z0: BACK - 3.2, z1: BACK }, facing: 'n', floors: 1, groundH: 2.8, wall: 'brick', tint: 0x9c7a68, roof: 'iron', ridge: 'x', pitch: 0.18,
      seed: 230 + a, left: 'blank', right: 'blank', back: 'none', chimneys: 0, name: 'shop store',
    });
  }
  // Bins and crates by the stores.
  const r = rng(91);
  for (let i = 0; i < 9; i++) {
    const x = 13 + i * 3.4 + r();
    F.box('metal', x, 0.6, BACK - 4, 1.0, 1.2, 0.8, [0x2a4a2a, 0x3a3a3a, 0x2a3a5a][i % 3], 0, 1);
    c.world.box('bin', x, BACK - 4, 1.0, 0.8, { y1: F.y + 1.2 });
  }
}
