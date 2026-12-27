import { BLOCKS, PIER, PIER_HEAD, ROADS, SHORE, SPOTS, centreLine, landHeight, nearestOnRoad, shoreDistance, type Rect, type Road } from '../places/town-plan';
import type { MomentState } from '../play/journal';
import { frameFor, INK, label, onBand, pin, rectPts, roadWidth, sketch, toPx, WARM, type MapFrame, type MapSheet } from './map-sheet';

/**
 * A hand-drawn chart of Harbor for the journal, drawn from the town plan so it never
 * disagrees with the streets. North is up. The paper and the town are drawn once per
 * size; the player, the car and what has been noticed go on top each time it opens.
 */

/** The part of the world the chart shows: the town, the coast road, the pier and the headland. */
export const MAP_AREA: Rect = { x0: -188, x1: 218, z0: -154, z1: 100 };

export type { MapFrame } from './map-sheet';

/** Fit Harbor's area into a canvas of this many pixels, keeping its shape, with a margin. */
export const mapFrame = (width: number, height: number, margin = 10): MapFrame => frameFor(MAP_AREA, width, height, margin);

export interface MapMoment { id: string; title: string; x: number; z: number; state: MomentState | null; guided: boolean }
export interface MapState {
  player: { x: number; z: number; yaw: number };
  car: { x: number; z: number } | null;
  goal: { x: number; z: number } | null;
  moments: MapMoment[];
}

const inRect = (r: Rect, x: number, z: number, pad = 0): boolean => x >= r.x0 - pad && x <= r.x1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;

const PLACE_NAMES: [keyof typeof BLOCKS, string][] = [
  ['park', 'the park'], ['market', 'the market square'], ['promenade', 'the harbour front'], ['yard', 'the boatyard'],
  ['apartments', 'the apartment houses'], ['shops', 'the shops'], ['terraceWest', 'the terraces'], ['terraceNorth', 'the terraces'],
];
const LANDMARKS: [keyof typeof SPOTS, string][] = [
  ['lighthouse', 'the lighthouse'], ['pierHead', 'the end of the pier'], ['pierFoot', 'the pier'], ['viewpoint', 'the viewpoint'],
  ['orchard', 'the orchard'], ['fuel', 'the fuel station'], ['slipway', 'the slipway'], ['shelter', 'the bus shelter'], ['home', "Noor's door"],
];

/** Where a point is, in words, for people who cannot see the chart. */
export function whereIs(x: number, z: number): string {
  if (inRect(PIER, x, z) || inRect(PIER_HEAD, x, z)) return 'on the pier';
  let road: Road | null = null;
  let best = Infinity;
  for (const r of ROADS) {
    const d = nearestOnRoad(r, x, z).d - r.width / 2 - r.pavement;
    if (d < best) { best = d; road = r; }
  }
  if (road && best < 1.5) return `on ${road.name}`;
  for (const [k, name] of PLACE_NAMES) if (inRect(BLOCKS[k], x, z)) return `${k === 'promenade' || k === 'market' ? 'on' : 'in'} ${name}`;
  for (const [k, name] of LANDMARKS) if (Math.hypot(SPOTS[k].x - x, SPOTS[k].z - z) < 26) return `near ${name}`;
  if (shoreDistance(x, z) < 0) return 'out on the water';
  if (road && best < 14) return `near ${road.name}`;
  return 'on the edge of town';
}

/** A compass word for the way from one point to another, with +Z south. */
export function heading(dx: number, dz: number): string {
  const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  const a = Math.atan2(dx, -dz);
  return names[(Math.round(a / (Math.PI / 4)) + 8) % 8];
}

/** Where a street's name sits on the chart, in world metres, and how it is turned. Kept upright. */
export function roadLabels(): { id: string; name: string; x: number; z: number; angle: number }[] {
  return ROADS.map((r) => {
    const line = centreLine(r);
    // Streets are named in the middle; the coast road over the hills where there is room.
    const i = r.id === 'coast' ? line.findIndex((p) => p.x < 20 && p.z < -120) : Math.floor((line.length - 1) / 2);
    const a = line[Math.max(i, 0)];
    const b = line[Math.min(Math.max(i, 0) + 1, line.length - 1)];
    const mid = r.kind === 'street' ? { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 } : a;
    let angle = Math.atan2(b.z - a.z, b.x - a.x);
    if (angle > Math.PI / 2) angle -= Math.PI; else if (angle < -Math.PI / 2) angle += Math.PI;
    return { id: r.id, name: r.name, x: mid.x, z: mid.z, angle };
  });
}

// ---------------------------------------------------------------- drawing

/** The paper and the town: everything that never changes. */
export function drawBase(ctx: CanvasRenderingContext2D, f: MapFrame): void {
  const { width: w, height: h, scale: k } = f;
  const big = w > 460;
  ctx.clearRect(0, 0, w, h);
  // Land as warm dark paper.
  const paper = ctx.createRadialGradient(w * 0.45, h * 0.45, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
  paper.addColorStop(0, '#25221f');
  paper.addColorStop(1, '#17171a');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);

  // Hills as contour lines, faint, like an old survey.
  ctx.strokeStyle = '#e9dfcc1c';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const step = 4;
  const a = MAP_AREA;
  for (const level of [2, 4.5, 7, 9.5, 12, 14]) {
    for (let z = a.z0; z < a.z1; z += step) for (let x = a.x0; x < a.x1; x += step) {
      const c = [landHeight(x, z), landHeight(x + step, z), landHeight(x + step, z + step), landHeight(x, z + step)];
      const idx = (c[0] > level ? 1 : 0) | (c[1] > level ? 2 : 0) | (c[2] > level ? 4 : 0) | (c[3] > level ? 8 : 0);
      if (idx === 0 || idx === 15) continue;
      const corner = [[x, z], [x + step, z], [x + step, z + step], [x, z + step]];
      const cut: [number, number][] = [];
      for (let e = 0; e < 4; e++) {
        const c0 = c[e];
        const c1 = c[(e + 1) % 4];
        if ((c0 > level) === (c1 > level)) continue;
        const t = (level - c0) / (c1 - c0);
        const p0 = corner[e];
        const p1 = corner[(e + 1) % 4];
        cut.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
      }
      if (cut.length >= 2 && shoreDistance(cut[0][0], cut[0][1]) > 2) { ctx.moveTo(f.x(cut[0][0]), f.y(cut[0][1])); ctx.lineTo(f.x(cut[1][0]), f.y(cut[1][1])); }
    }
  }
  ctx.stroke();

  // The sea, south of the shore line.
  const shore = SHORE.map((p) => toPx(f, p));
  ctx.save();
  ctx.beginPath();
  sketch(ctx, shore, 0.8, 3);
  ctx.lineTo(w + 50, h + 50);
  ctx.lineTo(-50, h + 50);
  ctx.closePath();
  const sea = ctx.createLinearGradient(0, f.y(60), 0, h);
  sea.addColorStop(0, '#16283a');
  sea.addColorStop(1, '#0c1622');
  ctx.fillStyle = sea;
  ctx.fill();
  ctx.clip();
  // Little wave strokes, scattered but always the same.
  ctx.strokeStyle = '#a9c4dc2e';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < 260; i++) {
    const x = ((Math.sin(i * 91.7) * 0.5 + 0.5) * (w + 40)) - 20;
    const y = f.y(64) + ((Math.sin(i * 47.3 + 1.3) * 0.5 + 0.5) * (h - f.y(64) + 30));
    const s = 3 + (i % 3) * 1.5;
    ctx.moveTo(x - s, y);
    ctx.quadraticCurveTo(x - s / 2, y - 2, x, y);
    ctx.quadraticCurveTo(x + s / 2, y + 2, x + s, y);
  }
  ctx.stroke();
  ctx.restore();
  // The shore drawn twice, slightly apart, as a pen would.
  ctx.strokeStyle = '#e9dfcc99';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  sketch(ctx, shore, 0.9, 5);
  ctx.stroke();
  ctx.strokeStyle = '#e9dfcc33';
  ctx.beginPath();
  sketch(ctx, shore.map((p) => ({ x: p.x, y: p.y + 2.5 })), 1.2, 9);
  ctx.stroke();

  // Blocks: built land hatched, the park green with trees, the market paved.
  const built: (keyof typeof BLOCKS)[] = ['apartments', 'shops', 'terraceWest', 'terraceNorth', 'yard'];
  for (const [i, b] of built.entries()) {
    const pts = rectPts(f, BLOCKS[b]);
    ctx.save();
    ctx.beginPath();
    sketch(ctx, pts, 0.6, 11 + i, true);
    ctx.fillStyle = '#332e29';
    ctx.fill();
    ctx.clip();
    ctx.strokeStyle = '#e9dfcc1f';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let d = -h; d < w + h; d += 5) { ctx.moveTo(d, 0); ctx.lineTo(d + h, h); }
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = '#e9dfcc55';
    ctx.beginPath();
    sketch(ctx, pts, 0.6, 21 + i, true);
    ctx.stroke();
  }
  const park = rectPts(f, BLOCKS.park);
  ctx.beginPath();
  sketch(ctx, park, 0.7, 31, true);
  ctx.fillStyle = '#26382a';
  ctx.fill();
  ctx.strokeStyle = '#a7c79a66';
  ctx.stroke();
  ctx.strokeStyle = '#a7c79a88';
  ctx.lineWidth = 1;
  const r = Math.max(1.6, 2.2 * k);
  ctx.beginPath();
  for (let i = 0; i < 22; i++) {
    const x = BLOCKS.park.x0 + 4 + (Math.sin(i * 12.3) * 0.5 + 0.5) * (BLOCKS.park.x1 - BLOCKS.park.x0 - 8);
    const z = BLOCKS.park.z0 + 4 + (Math.sin(i * 7.9 + 2) * 0.5 + 0.5) * (BLOCKS.park.z1 - BLOCKS.park.z0 - 8);
    ctx.moveTo(f.x(x) + r, f.y(z));
    ctx.arc(f.x(x), f.y(z), r, 0, Math.PI * 2);
  }
  ctx.stroke();
  // The pond.
  ctx.beginPath();
  ctx.ellipse(f.x(SPOTS.pond.x - 3), f.y(SPOTS.pond.z + 4), 6 * k, 4 * k, 0.2, 0, Math.PI * 2);
  ctx.fillStyle = '#1c3346';
  ctx.fill();
  const market = rectPts(f, BLOCKS.market);
  ctx.beginPath();
  sketch(ctx, market, 0.6, 41, true);
  ctx.fillStyle = '#3a342c';
  ctx.fill();
  ctx.strokeStyle = '#e9dfcc55';
  ctx.stroke();
  ctx.fillStyle = '#e9dfcc30';
  for (let x = BLOCKS.market.x0 + 3; x < BLOCKS.market.x1; x += 5) for (let z = BLOCKS.market.z0 + 3; z < BLOCKS.market.z1; z += 5) ctx.fillRect(f.x(x), f.y(z), 1, 1);
  ctx.beginPath();
  ctx.arc(f.x(SPOTS.fountain.x), f.y(SPOTS.fountain.z), Math.max(2, 2.5 * k), 0, Math.PI * 2);
  ctx.strokeStyle = '#a9c4dc99';
  ctx.stroke();
  const prom = rectPts(f, BLOCKS.promenade);
  ctx.beginPath();
  sketch(ctx, prom, 0.4, 51, true);
  ctx.fillStyle = '#4a4236';
  ctx.fill();

  // Roads: pale bands with a pen edge, the coast road a little narrower.
  for (const pass of [0, 1]) {
    for (const [i, road] of ROADS.entries()) {
      const pts = centreLine(road).map((p) => toPx(f, p));
      ctx.beginPath();
      sketch(ctx, pts, 0.5, 61 + i);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const width = roadWidth(road, k);
      if (pass === 0) { ctx.strokeStyle = '#0e0f12d0'; ctx.lineWidth = width + 2; } else { ctx.strokeStyle = road.kind === 'street' ? '#d9ceb9' : '#bcb19e'; ctx.lineWidth = width; }
      ctx.stroke();
    }
  }

  // The pier on its legs and the lighthouse throwing its light.
  ctx.fillStyle = '#8c7a62';
  for (const p of [PIER, PIER_HEAD]) ctx.fillRect(f.x(p.x0), f.y(p.z0), (p.x1 - p.x0) * k, (p.z1 - p.z0) * k);
  ctx.strokeStyle = '#0e0f1288';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let z = PIER.z0 + 2; z < PIER_HEAD.z1; z += 2.5) { const r2 = z > PIER_HEAD.z0 ? PIER_HEAD : PIER; ctx.moveTo(f.x(r2.x0), f.y(z)); ctx.lineTo(f.x(r2.x1), f.y(z)); }
  ctx.stroke();
  const lx = f.x(SPOTS.lighthouse.x);
  const ly = f.y(SPOTS.lighthouse.z);
  const beam = ctx.createRadialGradient(lx, ly, 0, lx, ly, 40 * k + 20);
  beam.addColorStop(0, '#f0b77566');
  beam.addColorStop(1, '#f0b77500');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(lx, ly);
  ctx.arc(lx, ly, 40 * k + 20, 0.25, 0.85);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(lx, ly, Math.max(2.5, 2.4 * k), 0, Math.PI * 2);
  ctx.fillStyle = INK;
  ctx.fill();

  // Names: streets written on their band where it is wide enough, beside it where not.
  const s = Math.max(8.5, Math.min(12.5, w / 72));
  for (const l of roadLabels()) {
    if (!big && (l.id === 'hill' || l.id === 'mill')) continue;
    const road = ROADS.find((x) => x.id === l.id)!;
    const band = roadWidth(road, k);
    if (band >= s * 1.1) { onBand(ctx, l.name, f.x(l.x), f.y(l.z), s, l.angle); continue; }
    const off = band / 2 + s * 0.8;
    const side = l.id === 'coast' || l.id === 'quay' ? 1 : -1;
    label(ctx, l.name, f.x(l.x) - Math.sin(l.angle) * off * side, f.y(l.z) + Math.cos(l.angle) * off * side, s, { angle: l.angle });
  }
  const small = s * 0.92;
  const place = (text: string, x: number, z: number, size = small, color = '#e9dfccb3'): void => label(ctx, text, f.x(x), f.y(z), size, { color });
  if (big) {
    place('Park', (BLOCKS.park.x0 + BLOCKS.park.x1) / 2, BLOCKS.park.z0 + 7, small, '#cfe3c2cc');
    place('Market', (BLOCKS.market.x0 + BLOCKS.market.x1) / 2, BLOCKS.market.z1 - 6);
    place('Boatyard', (BLOCKS.yard.x0 + BLOCKS.yard.x1) / 2, -6);
    place('Orchard', SPOTS.orchard.x - 14, SPOTS.orchard.z + 4);
    place('Viewpoint', SPOTS.viewpoint.x, SPOTS.viewpoint.z - 6);
    // Noor's door, and the steps down to Harbor Street.
    pin(ctx, f.x(SPOTS.home.x), f.y(SPOTS.home.z - 3), 'Home', small);
    pin(ctx, f.x(SPOTS.harborStreet.x), f.y(SPOTS.harborStreet.z), 'Harbor Street', small, 'right');
  }
  if (big) label(ctx, 'Pier', f.x(PIER.x1) + s * 1.9, f.y(PIER.z0 + 18), small, { color: '#e9dfccb3' });
  label(ctx, 'Lighthouse', lx, ly + s * 1.3, small, { color: '#f0d3aa' });
  label(ctx, 'HARBOR', f.x(60), f.y(88), Math.max(11, s * 1.25), { italic: false, spaced: true, color: '#e9dfcc99' });
  // North.
  const nx0 = w - 22;
  const ny0 = 26;
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(nx0, ny0 - 11);
  ctx.lineTo(nx0 - 4.5, ny0 + 4);
  ctx.lineTo(nx0, ny0 + 1);
  ctx.lineTo(nx0 + 4.5, ny0 + 4);
  ctx.closePath();
  ctx.fill();
  label(ctx, 'N', nx0, ny0 + 13, 10, { italic: false });
  // A soft vignette, like the edge of a page.
  const edge = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
  edge.addColorStop(0, '#0000');
  edge.addColorStop(1, '#00000080');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);
}

const STATE_FILL: Record<MomentState, string> = { noticed: '#0000', joined: INK, done: WARM, left: '#8a8478', dismissed: '#0000' };

/** What moves: noticed moments, the goal, the car, the player. */
export function drawMarks(ctx: CanvasRenderingContext2D, f: MapFrame, s: MapState): void {
  const r = Math.max(3, Math.min(5, f.width / 160));
  for (const m of s.moments) {
    if (!m.state || m.state === 'dismissed') continue;
    const x = f.x(m.x);
    const y = f.y(m.z);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = STATE_FILL[m.state];
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = m.state === 'left' ? '#8a8478' : INK;
    ctx.stroke();
    if (m.guided) { ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.strokeStyle = WARM; ctx.stroke(); }
  }
  if (s.goal) {
    const x = f.x(s.goal.x);
    const y = f.y(s.goal.z);
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = WARM;
    ctx.beginPath();
    ctx.arc(x, y, r + 3.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 2, 0, Math.PI * 2);
    ctx.fillStyle = WARM;
    ctx.fill();
  }
  if (s.car) {
    const x = f.x(s.car.x);
    const y = f.y(s.car.z);
    ctx.fillStyle = '#9fb7cc';
    ctx.strokeStyle = '#0d1016';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x - 5, y - 3.2, 10, 6.4, 2);
    ctx.fill();
    ctx.stroke();
  }
  // The player: a warm arrowhead pointing where they face.
  const x = f.x(s.player.x);
  const y = f.y(s.player.z);
  const fx = Math.sin(s.player.yaw);
  const fy = Math.cos(s.player.yaw);
  const halo = ctx.createRadialGradient(x, y, 0, x, y, 18);
  halo.addColorStop(0, '#f0b77555');
  halo.addColorStop(1, '#f0b77500');
  ctx.fillStyle = halo;
  ctx.fillRect(x - 18, y - 18, 36, 36);
  const L = 9;
  ctx.beginPath();
  ctx.moveTo(x + fx * L, y + fy * L);
  ctx.lineTo(x - fx * L * 0.6 - fy * L * 0.6, y - fy * L * 0.6 + fx * L * 0.6);
  ctx.lineTo(x - fx * L * 0.25, y - fy * L * 0.25);
  ctx.lineTo(x - fx * L * 0.6 + fy * L * 0.6, y - fy * L * 0.6 - fx * L * 0.6);
  ctx.closePath();
  ctx.fillStyle = WARM;
  ctx.strokeStyle = '#0d1016';
  ctx.lineWidth = 1.5;
  ctx.fill();
  ctx.stroke();
}

/** Harbor's chart behind the interface every open place's chart has. */
export const HARBOR_SHEET: MapSheet = { name: 'Map of Harbor', area: MAP_AREA, draw: drawBase, whereIs };

/** Draws a place's chart into a canvas at its shown size, reusing the base drawing while the size and the sheet hold. */
export class PlaceMap {
  private base: HTMLCanvasElement | null = null;
  private key = '';

  constructor(private readonly canvas: HTMLCanvasElement, public sheet: MapSheet) {}

  draw(s: MapState): void {
    const c = this.canvas;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(c.clientWidth));
    const h = Math.max(1, Math.round(c.clientHeight));
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const f = frameFor(this.sheet.area, w, h);
    // A new sheet (another place) is drawn afresh even at the same size.
    const key = `${this.sheet.name}|${w}x${h}@${dpr}`;
    if (key !== this.key || !this.base) {
      this.base ??= document.createElement('canvas');
      this.base.width = c.width;
      this.base.height = c.height;
      const b = this.base.getContext('2d')!;
      b.setTransform(dpr, 0, 0, dpr, 0, 0);
      b.clearRect(0, 0, w, h);
      this.sheet.draw(b, f);
      this.key = key;
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(this.base, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMarks(ctx, f, s);
  }
}

/** Harbor's chart, as it always was. */
export class TownMap extends PlaceMap {
  constructor(canvas: HTMLCanvasElement) { super(canvas, HARBOR_SHEET); }
}
