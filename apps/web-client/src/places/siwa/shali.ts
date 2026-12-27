import { BoxGeometry, Color, IcosahedronGeometry, Vector3, type BufferGeometry } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { OpenBuild } from '../../open/build';
import { boxUV, hashed, meltedBlock, noise3, vary, type Mason } from './mason';
import type { Palette } from './materials';
import { SHALI, shaliMass, shaliPath, shaliPathY } from './plan';

/**
 * Shali: the old town of kershef on its rock, melted by the rains of a century ago into
 * stacked, slumped rooms with dark doorways and palm-log beams, rising to 26 m over the square
 * and seen from everywhere. The stepped path climbs from (8, -52) to the top terrace (-4, -98).
 */

const KERSHEF = 0xb9a78c;
const KERSHEF_LIGHT = 0xcdbea3;
const KERSHEF_DARK = 0x9a876c;
const PALM_LOG = 0x6e5a43;
const DARK = 0x1a1410;

/** On the path's tread or the terrace: where feet may be on the rock. */
export function onShaliWalk(x: number, z: number, margin = 0): boolean {
  if (Math.hypot(x - SHALI.terrace.x, z - SHALI.terrace.z) < SHALI.terraceRadius - 0.6 + margin) return true;
  const p = shaliPath(x, z);
  return p.t > -0.02 && p.t < 1.02 && p.off < SHALI.pathWidth / 2 - 0.35 + margin;
}

/** The terrace's open side, by angle from its middle (0 east, a quarter turn south): from just north of east round by the south to west-south-west. */
function openSide(a: number): boolean {
  return Math.cos(a - Math.PI * 0.55) > -0.42;
}

/** Keeps everyone on the path and the terrace once on the rock, and off the rock elsewhere. */
export function shaliLimit(p: { x: number; z: number }, r: number): boolean {
  const dx = p.x - SHALI.centre.x;
  const dz = p.z - SHALI.centre.z;
  const d = Math.hypot(dx, dz);
  if (d > SHALI.radius) return false;
  if (onShaliWalk(p.x, p.z)) return false;
  const a = SHALI.pathFoot;
  const b = SHALI.terrace;
  // Beside the path or the terrace: back onto it.
  const q = shaliPath(p.x, p.z);
  if (q.t > -0.02 && q.t < 1.02 && q.off < SHALI.pathWidth / 2 + 1.2 + r && shaliMass(p.x, p.z) > 0.3) {
    const tc = Math.min(1, Math.max(0, q.t));
    const cx = a.x + (b.x - a.x) * tc;
    const cz = a.z + (b.z - a.z) * tc;
    const k = (SHALI.pathWidth / 2 - 0.36) / Math.max(q.off, 1e-6);
    p.x = cx + (p.x - cx) * k;
    p.z = cz + (p.z - cz) * k;
    return true;
  }
  const tr = Math.hypot(p.x - b.x, p.z - b.z);
  if (tr < SHALI.terraceRadius + 1.2 + r) {
    const k = (SHALI.terraceRadius - 0.62) / Math.max(tr, 1e-6);
    p.x = b.x + (p.x - b.x) * k;
    p.z = b.z + (p.z - b.z) * k;
    return true;
  }
  if (shaliMass(p.x, p.z) < 0.35) return false;
  // On the rock away from the path: down its side, outward.
  let rr = d;
  while (rr < SHALI.radius + 1 && shaliMass(SHALI.centre.x + (dx / d) * rr, SHALI.centre.z + (dz / d) * rr) >= 0.35) rr += 0.2;
  p.x = SHALI.centre.x + (dx / d) * (rr + r * 0.2);
  p.z = SHALI.centre.z + (dz / d) * (rr + r * 0.2);
  return true;
}

export function shali(b: OpenBuild, p: Palette, m: Mason): void {
  const r = hashed(1203);
  const up = new Vector3();
  const v = new Vector3();
  const pathClear = (x: number, z: number, room: number): boolean => {
    const q = shaliPath(x, z);
    if (q.t > -0.08 && q.t < 1.06 && q.off < SHALI.pathWidth / 2 + room) return false;
    return Math.hypot(x - SHALI.terrace.x, z - SHALI.terrace.z) >= SHALI.terraceRadius + room;
  };

  // Rooms stacked on the rock, on a jittered grid; the higher the rock, the higher they stand.
  const cell = 5.2;
  for (let gz = -SHALI.radius; gz <= SHALI.radius; gz += cell) {
    for (let gx = -SHALI.radius; gx <= SHALI.radius; gx += cell) {
      const x = SHALI.centre.x + gx + (r() - 0.5) * 2.4;
      const z = SHALI.centre.z + gz + (r() - 0.5) * 2.4;
      const mass = shaliMass(x, z);
      if (mass < 0.6) { r(); r(); r(); continue; }
      const w = 3.4 + r() * 3.2;
      const d = 3.4 + r() * 3.2;
      const room = Math.max(w, d) / 2 + 0.4;
      if (!pathClear(x, z, room)) { r(); continue; }
      const yaw = (r() - 0.5) * 0.3 + (r() < 0.2 ? 0.6 : 0);
      // The foot sinks into the rock; the top stands 1.5 to 5 m above the rock line.
      const base = Math.max(0, mass - 2.6);
      let top = mass + 1.4 + r() * 3.6 * (0.6 + 0.4 * (mass / SHALI.top));
      // Round the terrace's open side nothing stands higher than its floor: from the top one looks out over the roofs
      // to the gardens, the lake and the sand, not at the back of the next room.
      const fromTop = Math.hypot(x - SHALI.terrace.x, z - SHALI.terrace.z);
      if (fromTop < 24 && openSide(Math.atan2(z - SHALI.terrace.z, x - SHALI.terrace.x))) top = Math.min(top, SHALI.top - 0.5 - (fromTop - SHALI.terraceRadius) * 0.12);
      const h = Math.max(1.2, top - base);
      const melt = 0.55 + r() * 0.45;
      const tone = r() < 0.25 ? KERSHEF_LIGHT : r() < 0.3 ? KERSHEF_DARK : KERSHEF;
      const colour = vary(tone, r, 0.07);
      m.put(p.kershef, meltedBlock(w, h, d, melt, x * 0.37 + z, 1.05), colour, x, base, z, yaw);
      // Dark doorways and windows on the faces that look out, each under a palm-log lintel.
      openings(m, p, r, x, base, z, w, d, h, yaw, mass, up, v);
    }
  }

  // The crown round the terrace: taller walls to the north, a low parapet from the east round by the south to the west, so the view is open.
  const t = SHALI.terrace;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const south = openSide(a);
    // The stair comes in from the foot's side: no wall across its head.
    const stair = Math.atan2(SHALI.pathFoot.z - t.z, SHALI.pathFoot.x - t.x);
    if (Math.abs(Math.atan2(Math.sin(a - stair), Math.cos(a - stair))) < 0.34) { r(); r(); continue; }
    const rr = SHALI.terraceRadius + 1.3;
    const x = t.x + Math.cos(a) * rr;
    const z = t.z + Math.sin(a) * rr;
    const h = south ? 0.62 + r() * 0.16 : 2.2 + r() * 3.4;
    m.put(p.kershef, meltedBlock(2.9, h + 0.8, south ? 0.8 : 1.3, south ? 0.5 : 0.85, i * 3.1, 0.8), vary(KERSHEF, r, 0.06), x, SHALI.top - 0.8, z, -a + Math.PI / 2);
    b.world.box('shali-crown', x, z, 2.9, south ? 0.8 : 1.3, { yaw: -a + Math.PI / 2, y0: SHALI.top - 1, y1: SHALI.top + h, camera: !south });
  }
  // The terrace floor is the ground sheet itself (a slab laid on it showed through in patches).

  // The old mosque's minaret beside the terrace: rounded, tapering, a little leaning.
  const mx = t.x - 10.5;
  const mz = t.z - 6;
  const mb = shaliMass(mx, mz) - 1;
  m.put(p.kershef, meltedBlock(3.2, 9, 3.2, 0.55, 41, 0.7), vary(KERSHEF_LIGHT, r, 0.03), mx, mb, mz, 0.2);
  m.put(p.kershef, meltedBlock(2.4, 4.5, 2.4, 0.6, 43, 0.6), vary(KERSHEF_LIGHT, r, 0.03), mx, mb + 8.6, mz, 0.25);
  m.put(p.kershef, meltedBlock(1.5, 2.2, 1.5, 0.9, 47, 0.5), vary(KERSHEF_LIGHT, r, 0.03), mx, mb + 12.8, mz, 0.3);
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + 0.2;
    m.box(p.dark, DARK, mx + Math.sin(a) * 1.22, mb + 10.6, mz + Math.cos(a) * 1.22, 0.45, 0.8, 0.12, a);
  }

  // The path: a stair of 0.17 m risers between low melted walls, the walls solid to everyone.
  const foot = SHALI.pathFoot;
  const len = Math.hypot(t.x - foot.x, t.z - foot.z);
  const yaw = Math.atan2(t.x - foot.x, t.z - foot.z);
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const sx = Math.cos(yaw);
  const sz = -Math.sin(yaw);
  const steps = Math.round(SHALI.top / 0.17);
  const run = len / steps;
  for (let i = 0; i < steps; i++) {
    const s = (i + 0.5) * run;
    const tread = shaliPathY((i + 1) / steps);
    const x = foot.x + fx * s;
    const z = foot.z + fz * s;
    // Worn: each step a slab of salt-mud, dished in the middle by feet, its nose rounded and chipped,
    // uneven in tone (the mud of the walls, not a pale board), a little askew.
    const tone = new Color(r() < 0.5 ? KERSHEF : KERSHEF_DARK).lerp(new Color(KERSHEF_LIGHT), 0.25).multiplyScalar(0.86 + ((i * 0.618) % 1) * 0.12);
    m.put(p.kershef, wornTread(SHALI.pathWidth + 0.1, 0.9, run + 0.06, i * 1.7), tone, x, tread - 0.9, z, yaw + (r() - 0.5) * 0.04, { cast: false });
  }
  // Walls either side, broken by doorways into the old rooms; they keep everyone on the stair.
  const seg = 3.2;
  const walls: { x: number; z: number; y: number; h: number; side: number }[] = [];
  for (let s = 0; s < len - SHALI.terraceRadius - 0.4 - seg / 2; s += seg) {
    for (const side of [-1, 1]) {
      const along = s + seg / 2;
      const tt = along / len;
      const x = foot.x + fx * along + sx * side * (SHALI.pathWidth / 2 + 0.35);
      const z = foot.z + fz * along + sz * side * (SHALI.pathWidth / 2 + 0.35);
      const y = shaliPathY(tt);
      // Low enough to see the town over while climbing (and for the camera to clear).
      const hh = 0.55 + r() * 0.75 + (r() < 0.14 ? 1.3 : 0);
      m.put(p.kershef, meltedBlock(seg + 0.3, hh + 0.6, 0.75, 0.7, s * 1.3 + side, 0.6), vary(KERSHEF, r, 0.06), x, y - 0.6, z, yaw);
      walls.push({ x, z, y, h: hh, side });
      if (r() < 0.3 && hh > 1.8) {
        // A dark doorway in the wall, palm lintel over it.
        m.box(p.dark, DARK, x - sx * side * 0.32, y + 0.85, z - sz * side * 0.32, 0.8, 1.6, 0.14, yaw + Math.PI / 2);
        m.log(p.palmWood, PALM_LOG, new Vector3(x - sx * side * 0.4 - fx * 0.7, y + 1.75, z - sz * side * 0.4 - fz * 0.7), new Vector3(x - sx * side * 0.4 + fx * 0.7, y + 1.75, z - sz * side * 0.4 + fz * 0.7), 0.09);
      }
    }
  }
  // The foot of the path: an arched gate in a thick wall, the sign beside it is put up with the others.
  const gx = foot.x + fx * 1.4;
  const gz = foot.z + fz * 1.4;
  for (const side of [-1, 1]) {
    m.put(p.kershef, meltedBlock(2.2, 4.2, 1.6, 0.45, 91 + side, 0.6), vary(KERSHEF_LIGHT, r, 0.04), gx + sx * side * 2.4, 0, gz + sz * side * 2.4, yaw);
    b.world.box('shali-gate', gx + sx * side * 2.4, gz + sz * side * 2.4, 2.2, 1.6, { yaw, y1: 4, camera: true });
  }
  m.put(p.kershef, meltedBlock(6.8, 1.1, 1.6, 0.5, 97, 0.6), vary(KERSHEF_LIGHT, r, 0.04), gx, 3.3, gz, yaw);
  m.log(p.palmWood, PALM_LOG, new Vector3(gx - sx * 1.5, 3.25, gz - sz * 1.5), new Vector3(gx + sx * 1.5, 3.25, gz + sz * 1.5), 0.12);

  b.world.limits.push(shaliLimit);
  closeUp(m, p, walls, { fx, fz, sx, sz, yaw, steps, run });
}

/**
 * Shali at arm's length (its own random numbers, so nothing above moves): treads worn hollow and
 * chipped at the nose, stones and lumps of rock salt standing out of the stair walls, heaps of
 * slumped mud at their feet, fallen beams, and a railing of palm wood wherever the wall beside
 * the stair is too low to stop a fall, and along the terrace's open side.
 */
function closeUp(m: Mason, p: Palette, walls: readonly { x: number; z: number; y: number; h: number; side: number }[], d: { fx: number; fz: number; sx: number; sz: number; yaw: number; steps: number; run: number }): void {
  const r = hashed(4409);
  const foot = SHALI.pathFoot;
  // The mason takes each geometry it is given (and moves it), so every stone is its own: lumps of
  // limestone and rock salt, irregular and faceted, never balls.
  let made = 0;
  const stone = (sharp: boolean): BufferGeometry => lump(4409 + made++ * 7.3, sharp);
  const { fx, fz, sx, sz, yaw } = d;
  const slope = SHALI.top / Math.hypot(SHALI.terrace.x - foot.x, SHALI.terrace.z - foot.z);
  // Treads: a darker hollow worn in the middle of each, and the odd broken nose.
  for (let i = 0; i < d.steps; i++) {
    const s = (i + 0.5) * d.run;
    const y = shaliPathY((i + 1) / d.steps);
    const x = foot.x + fx * s;
    const z = foot.z + fz * s;
    // The hollow is worn into the tread itself (wornTread); here, grit and the odd chip broken off a nose lie on it.
    r(); r(); r();
    if (r() < 0.3) {
      const side = r() < 0.5 ? -1 : 1;
      const u = side * (0.4 + r() * 0.6);
      const k = 0.035 + r() * 0.03;
      m.put(p.kershef, stone(true), vary(KERSHEF_DARK, r, 0.08), x + sx * u - fx * d.run * 0.3, y + k * 0.25, z + sz * u - fz * d.run * 0.3, r() * 3, { cast: false, scale: new Vector3(k, k * 0.45, k * 0.8) });
    }
    // Stones the size of a fist trodden into the step's nose, standing proud of the mud.
    for (let q = 0; q < 2; q++) {
      if (r() < 0.45) { r(); r(); continue; }
      const u = (r() - 0.5) * (SHALI.pathWidth - 0.4);
      const k = 0.04 + r() * 0.04;
      m.put(p.kershef, stone(false), vary(r() < 0.6 ? 0x8f8679 : 0xa88a68, r, 0.1), x + sx * u - fx * d.run * 0.42, y - k * 0.55, z + sz * u - fz * d.run * 0.42, r() * 6, { cast: false, scale: new Vector3(k, k * 0.8, k), pitch: r() - 0.5 });
    }
  }
  for (const w of walls) {
    const inward = -w.side;
    // Stones and rock salt pressed into the wall's face toward the stair: buried more than half in the
    // mud, so each shows as an irregular lump or a broken face, not a ball stuck on.
    const n = 7 + Math.floor(r() * 6);
    for (let k = 0; k < n; k++) {
      const u = (r() - 0.5) * 2.8;
      // The wall's top is level while the stair under it climbs: keep each stone inside the face that is there.
      const tread = w.y + u * slope;
      // The melted top falls away at the edges: stones stay well under it, pressed flat into the face.
      const hy = tread - 0.05 + r() * Math.max(0, w.y + w.h - 0.45 - tread);
      const salt = r() < 0.3;
      if (hy > w.y + w.h - 0.4) continue;
      const sz0 = salt ? 0.03 + r() * 0.035 : 0.035 + r() * 0.06;
      const px = w.x + fx * u + sx * inward * 0.3;
      const pz = w.z + fz * u + sz * inward * 0.3;
      // Rock salt breaks in flat-faced chips; limestone is rounder and lumpier.
      m.put(p.kershef, stone(salt), salt ? new Color(0xe6e2d6).multiplyScalar(0.9 + r() * 0.1) : vary(r() < 0.5 ? 0x8f8679 : 0xa88a68, r, 0.1), px, hy, pz, r() * 6, { cast: false, scale: new Vector3(sz0 * (0.8 + r() * 0.6), sz0 * (0.5 + r() * 0.4), sz0 * (0.8 + r() * 0.5)), pitch: (r() - 0.5) * 0.8, roll: (r() - 0.5) * 0.8 });
    }
    // Slumped mud at the wall's foot, outside the tread.
    if (r() < 0.45) {
      const u = (r() - 0.5) * 2.2;
      const len = 0.6 + r() * 0.9;
      m.put(p.kershef, meltedBlock(len, 0.22 + r() * 0.15, 0.32, 0.9, w.x * 3.1 + u, 0.3), vary(KERSHEF_DARK, r, 0.06), w.x + fx * u + sx * inward * 0.42, w.y + u * slope - 0.12, w.z + fz * u + sz * inward * 0.42, yaw + (r() - 0.5) * 0.3, { cast: false });
    }
    // A beam fallen from a roof, leaning on the wall's top on the outer side.
    if (r() < 0.18) {
      const u = (r() - 0.5) * 2;
      const a = new Vector3(w.x + fx * u + sx * w.side * 0.2, w.y + w.h + 0.05, w.z + fz * u + sz * w.side * 0.2);
      const b = new Vector3(a.x + sx * w.side * 1.6 + fx * (r() - 0.5), a.y - 0.9, a.z + sz * w.side * 1.6 + fz * (r() - 0.5));
      m.log(p.palmWood, vary(PALM_LOG, r, 0.12), a, b, 0.08, 5, { cast: false });
    }
    // Railing: where the wall is lower than a hip, a palm-wood rail on posts along its inner edge, a metre over the stair.
    if (w.h < 0.95) {
      const rail = new Color(PALM_LOG).multiplyScalar(1.1);
      const ends = [-1.5, 0, 1.5].map((u) => new Vector3(w.x + fx * u + sx * inward * 0.2, 0, w.z + fz * u + sz * inward * 0.2));
      for (const e of ends) {
        const tt = Math.max(0, Math.min(1, ((e.x - foot.x) * fx + (e.z - foot.z) * fz) / Math.hypot(SHALI.terrace.x - foot.x, SHALI.terrace.z - foot.z)));
        e.y = shaliPathY(tt);
        m.log(p.palmWood, rail, new Vector3(e.x, Math.max(e.y, w.y + w.h) - 0.05, e.z), new Vector3(e.x, e.y + 1.02, e.z), 0.045, 5, { cast: false });
      }
      m.log(p.palmWood, rail, new Vector3(ends[0].x, ends[0].y + 1.0, ends[0].z), new Vector3(ends[2].x, ends[2].y + 1.0, ends[2].z), 0.04, 5, { cast: false });
    }
  }
  // The terrace's open side: a rail on the low parapet, posts on its inner edge.
  const t = SHALI.terrace;
  const stair = Math.atan2(foot.z - t.z, foot.x - t.x);
  const rr = SHALI.terraceRadius + 0.95;
  let prev: Vector3 | null = null;
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const open = openSide(a) && Math.abs(Math.atan2(Math.sin(a - stair), Math.cos(a - stair))) > 0.4;
    if (!open) { prev = null; continue; }
    const x = t.x + Math.cos(a) * rr;
    const z = t.z + Math.sin(a) * rr;
    const top = new Vector3(x, SHALI.top + 1.0, z);
    if (i % 2 === 0) m.log(p.palmWood, PALM_LOG, new Vector3(x, SHALI.top + 0.5, z), top, 0.045, 5, { cast: false });
    if (prev) m.log(p.palmWood, PALM_LOG, prev, top, 0.04, 5, { cast: false });
    prev = top;
  }
}

/** Dark openings with palm lintels on a block's outward faces, and beam ends along its top. */
function openings(m: Mason, p: Palette, r: () => number, x: number, base: number, z: number, w: number, d: number, h: number, yaw: number, mass: number, _up: Vector3, _v: Vector3): void {
  const out = new Vector3(x - SHALI.centre.x, 0, z - SHALI.centre.z).normalize();
  const faces = [
    { n: [Math.sin(yaw), Math.cos(yaw)], half: d / 2, len: w },
    { n: [-Math.sin(yaw), -Math.cos(yaw)], half: d / 2, len: w },
    { n: [Math.cos(yaw), -Math.sin(yaw)], half: w / 2, len: d },
    { n: [-Math.cos(yaw), Math.sin(yaw)], half: w / 2, len: d },
  ];
  const top = base + h;
  for (const f of faces) {
    const facing = f.n[0] * out.x + f.n[1] * out.z;
    if (facing < 0.2) continue;
    const holes = r() < 0.75 ? 1 + Math.floor(r() * 2) : 0;
    const along = [-f.n[1], f.n[0]];
    for (let i = 0; i < holes; i++) {
      const u = (r() - 0.5) * (f.len - 1.6);
      const hy = Math.max(mass - 0.2, base + 0.4) + r() * Math.max(0.2, top - Math.max(mass, base) - 2.2);
      if (hy + 1.2 > top - 0.4) continue;
      const tall = r() < 0.4;
      const hw = tall ? 0.7 : 0.45 + r() * 0.2;
      const hh = tall ? 1.4 : 0.55 + r() * 0.3;
      const cx = x + f.n[0] * (f.half + 0.03) + along[0] * u;
      const cz = z + f.n[1] * (f.half + 0.03) + along[1] * u;
      const fyaw = Math.atan2(f.n[0], f.n[1]);
      m.box(p.dark, DARK, cx, hy + hh / 2, cz, hw, hh, 0.16, fyaw, { cast: false });
      const ly = hy + hh + 0.08;
      m.log(p.palmWood, vary(PALM_LOG, r, 0.08), new Vector3(cx - along[0] * (hw / 2 + 0.25) + f.n[0] * 0.04, ly, cz - along[1] * (hw / 2 + 0.25) + f.n[1] * 0.04),
        new Vector3(cx + along[0] * (hw / 2 + 0.25) + f.n[0] * 0.04, ly, cz + along[1] * (hw / 2 + 0.25) + f.n[1] * 0.04), 0.07, 5, { cast: false });
    }
    // Beam ends: the palm logs of the roof poke out under the top.
    if (r() < 0.55) {
      const n = 2 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const u = ((i + 0.5) / n - 0.5) * (f.len - 0.8);
        const by = top - 0.55 - r() * 0.3;
        const bx = x + f.n[0] * (f.half - 0.3) + along[0] * u;
        const bz = z + f.n[1] * (f.half - 0.3) + along[1] * u;
        m.log(p.palmWood, vary(PALM_LOG, r, 0.1), new Vector3(bx, by, bz), new Vector3(bx + f.n[0] * (0.7 + r() * 0.5), by - 0.05, bz + f.n[1] * (0.7 + r() * 0.5)), 0.09, 5, { cast: false });
      }
    }
  }
}

/**
 * A stone of unit size, its own shape for its seed: a lumpy rounded lump (limestone, a pebble of the
 * mud) or, `sharp`, a chip with flat broken faces (rock salt, a piece knocked off a step).
 */
function lump(seed: number, sharp: boolean): BufferGeometry {
  let g: BufferGeometry = new IcosahedronGeometry(1, sharp ? 0 : 1);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  if (!sharp) g = mergeVertices(g, 1e-4);
  const pos = g.attributes.position;
  const a = (seed * 0.37) % 10;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Big dents and bulges, then a finer roughness; a chip's corners pulled in and out further.
    const k = 1 + noise3(x * 1.3 + a, y * 1.3 - a, z * 1.3 + a * 0.5) * (sharp ? 0.42 : 0.3) + noise3(x * 3.1 - a, y * 3.1, z * 3.1 + a) * (sharp ? 0.12 : 0.08);
    pos.setXYZ(i, x * k, y * k * (sharp ? 0.75 : 0.85), z * k);
  }
  g.computeVertexNormals();
  return boxUV(g);
}

/**
 * One step of Shali's stair (its own space: bottom at 0, top at `h`, nose toward -z): a slab of
 * salt-mud whose top is dished across the middle where feet go, its nose rounded off and, here and
 * there, broken back in a chip.
 */
function wornTread(w: number, h: number, d: number, seed: number): BufferGeometry {
  let g: BufferGeometry = new BoxGeometry(w, h, d, 14, 3, 4);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4);
  g.translate(0, h / 2, 0);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const top = y > h - 1e-3;
    const front = z < -d / 2 + 1e-3;
    if (top) {
      const across = Math.min(1, Math.abs(x) / (w / 2));
      // Feet wear the middle two-thirds hollow by a few centimetres, deepest just behind the nose.
      const wear = Math.max(0, 1 - across * across * 1.5) * (0.75 + 0.35 * noise3(x * 2.2 + seed, 0, z * 3));
      const along = 1 - Math.abs((z + d * 0.15) / (d * 0.65));
      y -= 0.035 * wear * Math.max(0, Math.min(1, along + 0.4));
    }
    // The nose worn round: its top edge rolled back and down a few centimetres; here and there broken back in a bite.
    if (front && y > h - 0.32) {
      const k = (y - (h - 0.32)) / 0.32;
      const bite = Math.max(0, noise3(x * 2.4 + seed * 1.3, 1.7, seed) - 0.3) * 1.4;
      z += (0.035 + bite * 0.09) * k * k;
      y -= (top ? 0.025 + bite * 0.06 : 0);
    }
    if (top && z < -d / 2 + d / 4 + 1e-3 && !front) y -= 0.008;
    x += noise3(x * 4 + seed, y * 4, z * 4) * 0.012;
    pos.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return boxUV(g);
}
