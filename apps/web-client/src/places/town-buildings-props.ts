import { Color } from 'three';
import { HAND, SIGN } from './street-props';
import type { TownBuild } from './town-build';
import { bike } from './town-buildings-apartments';
import { ball, Frame, PROPS, rng, Signs, type Batch } from './town-buildings-kit';
import { BLOCKS, groundAt } from './town-plan';

/**
 * The small life of the pavements and the harbour front: chalk boards, door mats, bikes
 * against walls, awnings over two shops, cats, a poster column, and down by the water
 * crates, nets, buoys, coiled rope, life rings and a little hand crane. Every piece is
 * hidden beyond PROPS metres, a square at a time.
 */

const LINE = BLOCKS.shops.z1;
const at = (batch: Batch, x: number, z: number): Frame => new Frame(batch, 0, groundAt(x, z), 0, 0);

export function streetProps(c: TownBuild, batch: Batch): void {
  const r = rng(616);
  batch.small(PROPS, () => {
    boards(c, batch);
    mats(batch);
    awning(batch, 3.4, 8.6, [0x3f5a40, 0xf1e8d6]);
    awning(batch, 37.2, 42.8, [0xb8423a, 0xf4ecdc]);
    // Bikes leaning on walls, between doors.
    bike(at(batch, -34.6, -1.95), -34.6, -1.95, Math.PI / 2 + 0.04, 0x2a4a6a);
    bike(at(batch, 31.9, -1.95), 31.9, -1.95, -Math.PI / 2 - 0.03, 0xd8d0c0);
    bike(at(batch, -9.4, -1.95), -9.4, -1.95, Math.PI / 2, 0x8a2a2a);
    for (const [x, z] of [[-34.6, -1.95], [31.9, -1.95], [-9.4, -1.95]]) c.world.box('bike', x, z, 1.7, 0.45, { y1: groundAt(x, z) + 1 });
    // Cats: on a garden wall, a windowsill and the bakery step.
    cat(at(batch, -40, -48.1), -40, 0.8, -48.15, 0.3, 0xc8783a);
    cat(at(batch, -66.15, 13), -66.15, 0.8, 13, Math.PI / 2, 0x2a2624);
    cat(at(batch, 11.75, 39.1), 11.75, 0.72, 39.1, 2.6, 0x8a8278);
    posterColumn(c, batch, 52.2, 39.6, r);
    harbour(c, batch, r);
    forecourt(c, batch);
  });
}

/** Chalk boards outside the shops, standing open like a tent. */
function boards(c: TownBuild, batch: Batch): void {
  const S = Signs.of(c, 1);
  const list: [number, number, string, string[]][] = [
    [42.4, -1.55, 'Fresh today', ['sourdough', 'cinnamon buns', 'pasties £2.40']],
    [49.2, -1.1, 'The Lantern', ['fish & chips', 'quiz on Thursday', 'open till late']],
    [10.0, -1.4, 'Books', ['3 for £5', 'outside table', 'come in & browse']],
    [23.6, -1.25, 'Service washes', ['drop off by 10', 'ready by 4']],
    [34.0, -1.4, 'Papers', ['local news', 'lottery', 'ice creams']],
  ];
  for (const [x, z, title, lines] of list) {
    const uv = S.cell(200, 280, (g, W, H) => {
      g.fillStyle = '#23272a';
      g.fillRect(0, 0, W, H);
      g.strokeStyle = '#7a5a3a';
      g.lineWidth = 14;
      g.strokeRect(0, 0, W, H);
      g.fillStyle = '#f2efe6';
      g.textAlign = 'center';
      g.font = `600 30px ${HAND}`;
      g.fillText(title, W / 2, 52, W - 24);
      g.fillStyle = '#e8d890';
      g.fillRect(W * 0.2, 64, W * 0.6, 3);
      g.font = `400 24px ${HAND}`;
      g.fillStyle = '#f2efe6';
      lines.forEach((l, i) => g.fillText(l, W / 2, 110 + i * 44, W - 28));
    });
    const F = at(batch, x, z);
    const tilt = 0.2;
    const h = 0.95;
    // Two leaves leaning together; the sign faces the street (+z).
    for (const side of [1, -1]) {
      const zc = z + side * (Math.sin(tilt) * h) / 2;
      F.box('timber', x, (Math.cos(tilt) * h) / 2, zc, 0.62, h, 0.03, 0x5a4030, 0, 0);
    }
    const sign = S.put(c.fixed, uv, 0.5, 0.7, x, F.y + 0.47, z + Math.sin(tilt) * h / 2 + 0.035, 0);
    sign.rotation.x = -tilt;
    c.world.box('board', x, z, 0.65, 0.45, { y1: F.y + 1 });
  }
}

/** Mats at the front doors on High Street. */
function mats(batch: Batch): void {
  for (const [x, col] of [[-28, 0x5a3a2a], [-37, 0x2a2a2a], [-45.5, 0x4a3a2a], [40, 0x6a4a2a], [13.35, 0x2a3a3a]] as [number, number][]) {
    const F = at(batch, x, LINE + 0.6);
    F.box('paint', x, 0.012, LINE + 0.62, 0.95, 0.024, 0.5, col, 0, 1);
    F.box('paint', x, 0.02, LINE + 0.62, 0.8, 0.012, 0.36, new Color(col).multiplyScalar(1.4), 0, 1);
  }
}

/** A striped fabric awning over a shop window, x0..x1 along High Street. */
function awning(batch: Batch, x0: number, x1: number, [a, b]: [number, number]): void {
  const F = at(batch, (x0 + x1) / 2, LINE);
  const z0 = LINE + 0.05;
  const z1 = LINE + 1.45;
  const y0 = 3.38;
  const y1 = 2.66;
  const n = Math.round((x1 - x0) / 0.3);
  for (let k = 0; k < n; k++) {
    const u0 = x0 + ((x1 - x0) * k) / n;
    const u1 = x0 + ((x1 - x0) * (k + 1)) / n;
    const col = k % 2 ? b : a;
    F.quad('canvas', [u0, y1, z1], [u1, y1, z1], [u1, y0, z0], [u0, y0, z0], col);
    F.quad('canvas', [u1, y1 - 0.01, z1], [u0, y1 - 0.01, z1], [u0, y0 - 0.01, z0], [u1, y0 - 0.01, z0], new Color(col).multiplyScalar(0.7));
    // The valance hangs in scallops.
    F.quad('canvas', [u0, y1 - 0.22, z1], [u1, y1 - 0.22, z1], [u1, y1, z1], [u0, y1, z1], col);
    F.quad('canvas', [u1, y1 - 0.22, z1 - 0.004], [u0, y1 - 0.22, z1 - 0.004], [u0, y1, z1 - 0.004], [u1, y1, z1 - 0.004], new Color(col).multiplyScalar(0.7));
    F.tri('canvas', [u0, y1 - 0.22, z1], [(u0 + u1) / 2, y1 - 0.3, z1], [u1, y1 - 0.22, z1], new Color(col));
  }
  // The roller box and two arms.
  F.box('metal', (x0 + x1) / 2, y0 + 0.06, LINE + 0.1, x1 - x0 + 0.1, 0.14, 0.16, 0x2a2c2e, 0, 0);
  for (const x of [x0 + 0.1, x1 - 0.1]) {
    const len = Math.hypot(z1 - z0, y0 - y1 - 0.5);
    const p0: [number, number, number] = [x, y0 - 0.55, z0];
    const p1: [number, number, number] = [x, y1 + 0.02, z1];
    F.quad('metal', p0, [x, p0[1], p0[2]], [x, p1[1], p1[2]], p1, 0x2a2c2e);
    F.box('metal', x, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2, 0.03, 0.03, len, 0x2a2c2e, 0, 0);
  }
}

/** A cat sitting upright, facing `yaw`, its seat at height y. */
function cat(F: Frame, x: number, y: number, z: number, yaw: number, colour: number): void {
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const col = new Color(colour);
  ball(F, 'paint', x - fx * 0.04, y + 0.1, z - fz * 0.04, 0.11, col, 1.15, 7, 3);
  ball(F, 'paint', x + fx * 0.05, y + 0.25, z + fz * 0.05, 0.075, col, 0.95, 7, 3);
  for (const s of [-1, 1]) {
    const ex = x + fx * 0.05 - fz * s * 0.045;
    const ez = z + fz * 0.05 + fx * s * 0.045;
    F.tri('paint', [ex - fz * 0.025, y + 0.3, ez + fx * 0.025], [ex + fz * 0.025, y + 0.3, ez - fx * 0.025], [ex, y + 0.37, ez], col);
    F.tri('paint', [ex + fz * 0.025, y + 0.3, ez - fx * 0.025], [ex - fz * 0.025, y + 0.3, ez + fx * 0.025], [ex, y + 0.37, ez], col);
  }
  // The tail curled round the feet.
  F.box('paint', x - fx * 0.12 + fz * 0.08, y + 0.02, z - fz * 0.12 - fx * 0.08, 0.04, 0.04, 0.24, col, yaw + 1.1, 0);
}

/** A round poster column with a little dome, posters pasted all round. */
function posterColumn(c: TownBuild, batch: Batch, x: number, z: number, r: () => number): void {
  const F = at(batch, x, z);
  F.cylinder('paint', x, 0, z, 0.5, 0.3, 0x2a3a34, 12);
  F.cylinder('paint', x, 0.3, z, 0.44, 2.1, 0xe8e0cc, 12);
  F.cylinder('paint', x, 2.4, z, 0.52, 0.12, 0x2a3a34, 12);
  F.cylinder('paint', x, 2.52, z, 0.5, 0.3, 0x2a3a34, 12, 0.05);
  c.world.post('poster column', x, z, 0.52, F.y + 2.8);
  const S = Signs.of(c, 1);
  const posters: [string, string, string, string][] = [
    ['#c0392b', '#f4efe2', 'HARBOUR', 'regatta · Sat 14th'], ['#1f3a4a', '#f2e6c8', 'Jazz on', 'the pier · Fridays'], ['#f2d060', '#222', 'Car boot', 'Sunday · ferry yard'],
    ['#2f5a40', '#f4efe2', 'Lantern', 'parade · bring a light'], ['#f4efe2', '#7a2a2a', 'Lost dog', 'brown, friendly · Rex'], ['#5a3a6a', '#f4efe2', 'Choir', 'all voices welcome'],
  ];
  posters.forEach(([bg, ink, a, b], i) => {
    const uv = S.cell(150, 210, (g, W, H) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
      g.fillStyle = ink;
      g.textAlign = 'center';
      g.font = `700 30px ${SIGN}`;
      g.fillText(a, W / 2, 62, W - 14);
      g.beginPath();
      g.arc(W / 2, 112, 26, 0, 7);
      g.fill();
      g.font = `400 19px ${HAND}`;
      g.fillText(b, W / 2, 176, W - 12);
    });
    const a0 = (i / posters.length) * Math.PI * 2 + r() * 0.2;
    S.put(c.fixed, uv, 0.42, 0.6, x + Math.sin(a0) * 0.452, F.y + 1.3 + (i % 2) * 0.12, z + Math.cos(a0) * 0.452, a0);
  });
}

/** Down by the water: working clutter against the railing, clear of benches and the pier. */
function harbour(c: TownBuild, batch: Batch, r: () => number): void {
  const zr = 61.35;
  // Crates and fish boxes.
  for (const x0 of [-86, 31, 57]) {
    const F = at(batch, x0, zr);
    for (let k = 0; k < 5; k++) {
      const blue = x0 === 57;
      F.box(blue ? 'paint' : 'timber', x0 + (k % 3) * 0.62, 0.17 + Math.floor(k / 3) * 0.34, zr - (k % 2) * 0.06, 0.58, 0.32, 0.42, blue ? 0x2a5a8a : 0x8a6a48, (r() - 0.5) * 0.15, 1);
    }
    c.world.box('crates', x0 + 0.62, zr, 2.0, 0.6, { y1: F.y + 0.8 });
    coil(F, x0 + 2.3, zr - 0.05, 0xc8b890);
    for (let k = 0; k < 3; k++) ball(F, 'paint', x0 - 0.7 - k * 0.42, 0.2, zr + (k % 2) * 0.12, 0.2, [0xe8582a, 0xf4f0e8, 0xd83a2a][k], 1.05, 8, 4);
  }
  // Nets heaped on a pallet, floats knotted along their edge.
  for (const x0 of [-60, 5, 80]) {
    const F = at(batch, x0, zr);
    F.box('timber', x0, 0.07, zr, 1.4, 0.14, 1.0, 0x7a6048, 0, 1);
    for (let k = 0; k < 6; k++) ball(F, 'paint', x0 - 0.5 + (k % 3) * 0.5, 0.25 + Math.floor(k / 3) * 0.12, zr - 0.2 + Math.floor(k / 3) * 0.3, 0.34, new Color(0x2f4a3a).multiplyScalar(0.8 + r() * 0.4), 0.55, 7, 3);
    for (let k = 0; k < 5; k++) ball(F, 'paint', x0 - 0.6 + k * 0.3, 0.42 + (k % 2) * 0.06, zr + 0.28, 0.06, 0xf0a020, 1, 6, 3);
    c.world.box('nets', x0, zr, 1.5, 1.1, { y1: F.y + 0.6 });
  }
  // Life rings on posts by the railing.
  for (const x0 of [-40, 26, 64, 96]) {
    const F = at(batch, x0, 61.9);
    F.box('timber', x0, 0.75, 61.95, 0.1, 1.5, 0.1, 0x3a3a3a, 0, 1);
    F.box('paint', x0, 1.3, 61.86, 0.8, 0.5, 0.06, 0xf4f0e6, 0, 0);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      F.box('paint', x0 + Math.cos(a) * 0.27, 1.05 + Math.sin(a) * 0.27, 61.8, 0.16, 0.08, 0.08, k % 3 === 0 ? 0xf4f0e6 : 0xe8582a, 0, 0);
    }
    c.world.post('life ring', x0, 61.95, 0.12, F.y + 1.5);
  }
  crane(c, at(batch, -66, 61.6), -66, 61.6);
}

/** Rope coiled flat: a few drums stacked. */
function coil(F: Frame, x: number, z: number, colour: number): void {
  for (let k = 0; k < 3; k++) F.cylinder('timber', x, k * 0.05, z, 0.34 - k * 0.03, 0.05, new Color(colour).multiplyScalar(0.9 + k * 0.08), 10, 0.33 - k * 0.03);
  F.cylinder('paint', x, 0.15, z, 0.12, 0.01, 0x2a2622, 8);
}

/** A small hand crane for lifting catch and gear onto the quay, its jib over the water. */
function crane(c: TownBuild, F: Frame, x: number, z: number): void {
  const iron = 0x3a5a6a;
  F.box('stone', x, 0.1, z, 1.0, 0.2, 1.0, 0x9a948a, 0, 1);
  F.cylinder('metal', x, 0.2, z, 0.12, 3.2, iron, 8, 0.1);
  F.box('metal', x, 3.35, z + 1.0, 0.12, 0.14, 2.6, iron, 0, 0);
  // The brace from the mast to the jib, as two thin faces.
  const a: [number, number, number] = [x, 2.0, z + 0.08];
  const b: [number, number, number] = [x, 3.28, z + 1.6];
  F.quad('metal', [x - 0.04, a[1], a[2]], [x + 0.04, a[1], a[2]], [x + 0.04, b[1], b[2]], [x - 0.04, b[1], b[2]], iron);
  F.quad('metal', [x + 0.04, a[1], a[2]], [x - 0.04, a[1], a[2]], [x - 0.04, b[1], b[2]], [x + 0.04, b[1], b[2]], iron);
  // Winch drum and handle, the fall of rope and a hook.
  F.cylinder('metal', x + 0.2, 1.0, z, 0.1, 0.2, 0x2a2c2e, 8);
  F.box('metal', x + 0.35, 1.1, z, 0.3, 0.03, 0.03, 0x2a2c2e, 0, 0);
  F.box('timber', x, 2.6, z + 2.2, 0.02, 1.5, 0.02, 0xc8b890, 0, 0);
  F.box('metal', x, 1.82, z + 2.2, 0.08, 0.12, 0.05, 0x2a2c2e, 0, 0);
  c.world.post('crane', x, z, 0.55, F.y + 3.4);
}

/** The fuel station forecourt was bare: tyres, gas bottles in a cage, an ice chest, a bench. */
function forecourt(c: TownBuild, batch: Batch): void {
  const F = at(batch, -84, 30);
  // Gas bottle cage against the kiosk.
  F.box('metal', -89.2, 0.75, 25.1, 2.0, 1.5, 0.8, 0x6a7a80, 0, 1);
  for (let k = 0; k < 6; k++) F.cylinder('paint', -89.9 + (k % 3) * 0.55, 0.05, 25.0 + Math.floor(k / 3) * 0.3, 0.14, 0.75, [0x2a5aa0, 0xd8a020, 0x2a5aa0][k % 3], 8, 0.12);
  c.world.box('gas cage', -89.2, 25.1, 2.0, 0.8, { y1: F.y + 1.5 });
  // Ice chest and a stand of logs and charcoal.
  F.box('paint', -89.6, 0.5, 35.6, 1.5, 1.0, 0.7, 0xf0f4f6, 0, 1);
  F.box('paint', -89.6, 0.75, 35.96, 1.3, 0.3, 0.02, 0x2a7ac0, 0, 0);
  c.world.box('ice chest', -89.6, 35.6, 1.5, 0.7, { y1: F.y + 1 });
  for (let k = 0; k < 4; k++) F.box('canvas', -89.5 + k * 0.4, 0.2, 37.0, 0.36, 0.4, 0.3, [0x8a6a3a, 0x2a2a2a][k % 2], 0, 1);
  c.world.box('logs', -88.9, 37.0, 1.6, 0.4, { y1: F.y + 0.4 });
  // A stack of tyres and a bench by the air post.
  for (let k = 0; k < 4; k++) F.cylinder('dark', -76.8, k * 0.2, 25.6, 0.33, 0.2, 0x1a1a1a, 10, 0.3);
  c.world.post('tyres', -76.8, 25.6, 0.36, F.y + 0.8);
  F.box('timber', -80.5, 0.45, 24.8, 1.6, 0.05, 0.4, 0x7a5a3a, 0, 0);
  for (const x of [-81.1, -79.9]) F.box('metal', x, 0.22, 24.8, 0.05, 0.44, 0.35, 0x1a1a1a, 0, 1);
  c.world.box('bench', -80.5, 24.8, 1.6, 0.45, { y1: F.y + 0.5 });
  // Bin and a newspaper rack by the door.
  F.cylinder('metal', -89.3, 0, 33.9, 0.27, 0.85, 0x1f6a5a, 10, 0.3);
  c.world.post('bin', -89.3, 33.9, 0.3, F.y + 0.9);
}
