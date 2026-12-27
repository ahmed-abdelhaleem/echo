import { centreLine, nearestRoad } from '../open/roads';
import type { Point, Rect, Road } from '../open/types';

/**
 * The journal's chart of an open place, and the pen it is drawn with. A place describes its
 * sheet as data (`sheetFrom`) or draws it itself with the strokes below; Harbor's own chart
 * (ui/map.ts) uses the same strokes. North is up.
 */
export interface MapSheet {
  /** Name for screen readers: "Map of Siwa". */
  name: string;
  /** The part of the world the chart shows. */
  area: Rect;
  /** Paper, land, water, roads, names: drawn once per canvas size. */
  draw(ctx: CanvasRenderingContext2D, f: MapFrame): void;
  /** Where a point is, in words, for people who cannot see the chart. */
  whereIs(x: number, z: number): string;
}

/** World metres to canvas pixels. */
export interface MapFrame { scale: number; x(wx: number): number; y(wz: number): number; width: number; height: number }

/** Fit an area into a canvas of this many pixels, keeping its shape, with a margin. */
export function frameFor(area: Rect, width: number, height: number, margin = 10): MapFrame {
  const a = area;
  const scale = Math.min((width - 2 * margin) / (a.x1 - a.x0), (height - 2 * margin) / (a.z1 - a.z0));
  const ox = (width - (a.x1 - a.x0) * scale) / 2 - a.x0 * scale;
  const oy = (height - (a.z1 - a.z0) * scale) / 2 - a.z0 * scale;
  return { scale, width, height, x: (wx) => ox + wx * scale, y: (wz) => oy + wz * scale };
}

// ---------------------------------------------------------------- the pen

export const INK = '#e9dfcc';
export const WARM = '#f0b775';
export const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';

/** A wobble that is the same every time, so the chart looks drawn by hand and never shimmers. */
const wobble = (s: number, seed: number): number => Math.sin(s * 0.19 + seed) * 0.6 + Math.sin(s * 0.47 + seed * 2.3) * 0.4;

/** Add a hand-drawn line through `pts` to the current path. */
export function sketch(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], amp: number, seed: number, closed = false): void {
  const path = closed ? [...pts, pts[0]] : pts;
  let s = 0;
  ctx.moveTo(path[0].x, path[0].y);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(len / 5));
    const nx = -(b.y - a.y) / (len || 1);
    const ny = (b.x - a.x) / (len || 1);
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const w = wobble(s + len * t, seed) * amp;
      ctx.lineTo(a.x + (b.x - a.x) * t + nx * w, a.y + (b.y - a.y) * t + ny * w);
    }
    s += len;
  }
}

export const rectPts = (f: MapFrame, r: Rect): { x: number; y: number }[] => [
  { x: f.x(r.x0), y: f.y(r.z0) }, { x: f.x(r.x1), y: f.y(r.z0) }, { x: f.x(r.x1), y: f.y(r.z1) }, { x: f.x(r.x0), y: f.y(r.z1) },
];
export const toPx = (f: MapFrame, p: Point): { x: number; y: number } => ({ x: f.x(p.x), y: f.y(p.z) });

/** A name in pale ink with a dark edge, readable over anything. */
export function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, opts: { angle?: number; color?: string; italic?: boolean; spaced?: boolean; align?: CanvasTextAlign } = {}): void {
  ctx.save();
  ctx.translate(x, y);
  if (opts.angle) ctx.rotate(opts.angle);
  ctx.font = `${opts.italic === false ? '' : 'italic '}${size}px ${SERIF}`;
  ctx.textAlign = opts.align ?? 'center';
  ctx.textBaseline = 'middle';
  if (opts.spaced) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${(size * 0.32).toFixed(1)}px`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2.5, size * 0.32);
  ctx.strokeStyle = '#0d1016d9';
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = opts.color ?? INK;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** Pixels across a road's band at this scale. */
export const roadWidth = (road: Road, k: number): number => Math.max(2, road.width * k * (road.kind === 'street' ? 0.95 : 0.8));

/** A name in dark ink on the pale band of its road, like a printed street map. */
export function onBand(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, angle: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.font = `italic 600 ${size}px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2a241d';
  ctx.fillText(text, 0, 0.5);
  ctx.restore();
}

/** A small pin with a name beside it. */
export function pin(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, size: number, side: 'left' | 'right' = 'left'): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - size * 0.9);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - size * 0.9, 2.2, 0, Math.PI * 2);
  ctx.fillStyle = INK;
  ctx.fill();
  label(ctx, text, x + (side === 'right' ? -4 : 4), y - size * 1.25, size, { align: side === 'right' ? 'right' : 'left', color: '#e9dfccd9' });
}

// ---------------------------------------------------------------- a sheet from data

/** Land as warm dark paper. Clears the canvas first. */
export function drawPaper(ctx: CanvasRenderingContext2D, f: MapFrame, inner = '#25221f', outer = '#17171a'): void {
  const { width: w, height: h } = f;
  ctx.clearRect(0, 0, w, h);
  const paper = ctx.createRadialGradient(w * 0.45, h * 0.45, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
  paper.addColorStop(0, inner);
  paper.addColorStop(1, outer);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);
}

/** A closed piece of ground or water: filled, optionally hatched or dotted, with a pen edge. */
export interface Wash {
  /** World outline; a Rect is its four corners. */
  shape: Rect | readonly Point[];
  fill: string;
  /** Edge colour; left out for no edge. */
  edge?: string;
  /** `hatch` for built land, `dots` for paving or sand, `waves` for water. */
  texture?: 'hatch' | 'dots' | 'waves';
}

const outline = (f: MapFrame, shape: Rect | readonly Point[]): { x: number; y: number }[] =>
  ('x0' in shape ? rectPts(f, shape) : shape.map((p) => toPx(f, p)));

/** Fill one wash. `seed` keeps each one's wobble its own. */
export function drawWash(ctx: CanvasRenderingContext2D, f: MapFrame, wash: Wash, seed: number): void {
  const { width: w, height: h } = f;
  const pts = outline(f, wash.shape);
  ctx.save();
  ctx.beginPath();
  sketch(ctx, pts, 0.6, seed, true);
  ctx.fillStyle = wash.fill;
  ctx.fill();
  if (wash.texture) {
    ctx.clip();
    const x0 = Math.min(...pts.map((p) => p.x));
    const x1 = Math.max(...pts.map((p) => p.x));
    const y0 = Math.min(...pts.map((p) => p.y));
    const y1 = Math.max(...pts.map((p) => p.y));
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (wash.texture === 'hatch') {
      ctx.strokeStyle = '#e9dfcc1f';
      for (let d = -h; d < w + h; d += 5) { ctx.moveTo(d, 0); ctx.lineTo(d + h, h); }
      ctx.stroke();
    } else if (wash.texture === 'dots') {
      ctx.fillStyle = '#e9dfcc30';
      for (let x = x0 + 2; x < x1; x += 6) for (let y = y0 + 2; y < y1; y += 6) ctx.fillRect(x + Math.sin(x * 3.1 + y) * 1.5, y + Math.sin(y * 2.3 + x) * 1.5, 1, 1);
    } else {
      // Little wave strokes, scattered but always the same.
      ctx.strokeStyle = '#a9c4dc2e';
      const n = Math.min(400, Math.ceil(((x1 - x0) * (y1 - y0)) / 700));
      for (let i = 0; i < n; i++) {
        const x = x0 + (Math.sin(i * 91.7 + seed) * 0.5 + 0.5) * (x1 - x0);
        const y = y0 + (Math.sin(i * 47.3 + 1.3 + seed) * 0.5 + 0.5) * (y1 - y0);
        const s = 3 + (i % 3) * 1.5;
        ctx.moveTo(x - s, y);
        ctx.quadraticCurveTo(x - s / 2, y - 2, x, y);
        ctx.quadraticCurveTo(x + s / 2, y + 2, x + s, y);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
  if (wash.edge) {
    ctx.strokeStyle = wash.edge;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    sketch(ctx, pts, 0.7, seed + 10, true);
    ctx.stroke();
  }
}

/** Roads as pale bands with a pen edge, streets a little wider than tracks. */
export function drawRoads(ctx: CanvasRenderingContext2D, f: MapFrame, roads: readonly Road[], colours: { street: string; coast: string } = { street: '#d9ceb9', coast: '#bcb19e' }): void {
  for (const pass of [0, 1]) {
    for (const [i, road] of roads.entries()) {
      const pts = centreLine(road).map((p) => toPx(f, p));
      ctx.beginPath();
      sketch(ctx, pts, 0.5, 61 + i);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const width = roadWidth(road, f.scale);
      if (pass === 0) { ctx.strokeStyle = '#0e0f12d0'; ctx.lineWidth = width + 2; } else { ctx.strokeStyle = colours[road.kind]; ctx.lineWidth = width; }
      ctx.stroke();
    }
  }
}

/** Where a road's name sits, in world metres, and how it is turned. Kept upright. `along` is 0..1 down the road. */
export function roadLabel(road: Road, along = 0.5): { x: number; z: number; angle: number } {
  const line = centreLine(road);
  const i = Math.min(Math.max(Math.floor((line.length - 1) * along), 0), line.length - 2);
  const a = line[i];
  const b = line[i + 1];
  // A straight street has two points: its name goes half way between them.
  const mid = line.length === 2 ? { x: a.x + (b.x - a.x) * along, z: a.z + (b.z - a.z) * along } : a;
  let angle = Math.atan2(b.z - a.z, b.x - a.x);
  if (angle > Math.PI / 2) angle -= Math.PI; else if (angle < -Math.PI / 2) angle += Math.PI;
  return { x: mid.x, z: mid.z, angle };
}

/** Road names: written on the band where it is wide enough, beside it where not. Roads without a name are skipped. */
export function drawRoadNames(ctx: CanvasRenderingContext2D, f: MapFrame, roads: readonly Road[], size: number, along: Record<string, number> = {}): void {
  for (const road of roads) {
    if (!road.name) continue;
    const l = roadLabel(road, along[road.id] ?? 0.5);
    const band = roadWidth(road, f.scale);
    if (band >= size * 1.1) { onBand(ctx, road.name, f.x(l.x), f.y(l.z), size, l.angle); continue; }
    const off = band / 2 + size * 0.8;
    label(ctx, road.name, f.x(l.x) + Math.sin(l.angle) * off, f.y(l.z) - Math.cos(l.angle) * off, size, { angle: l.angle });
  }
}

/** The north arrow, top right. */
export function drawNorth(ctx: CanvasRenderingContext2D, f: MapFrame): void {
  const x = f.width - 22;
  const y = 26;
  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x, y - 11);
  ctx.lineTo(x - 4.5, y + 4);
  ctx.lineTo(x, y + 1);
  ctx.lineTo(x + 4.5, y + 4);
  ctx.closePath();
  ctx.fill();
  label(ctx, 'N', x, y + 13, 10, { italic: false });
}

/** A soft vignette, like the edge of a page. */
export function drawEdge(ctx: CanvasRenderingContext2D, f: MapFrame): void {
  const { width: w, height: h } = f;
  const edge = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.72);
  edge.addColorStop(0, '#0000');
  edge.addColorStop(1, '#00000080');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);
}

/** Text size for names at this canvas width. */
export const nameSize = (f: MapFrame): number => Math.max(8.5, Math.min(12.5, f.width / 72));

/** Everything a plain sheet shows. */
export interface SheetData {
  name: string;
  area: Rect;
  /** The place's name in spaced capitals, and where it is written. */
  title?: { text: string; x: number; z: number };
  /** Drawn in order, under the roads: water, gardens, built blocks, sand. */
  washes: readonly Wash[];
  roads: readonly Road[];
  /** Names written on the land. `big` ones are left off a small chart. */
  labels?: readonly { text: string; x: number; z: number; color?: string; big?: boolean }[];
  pins?: readonly { text: string; x: number; z: number; side?: 'left' | 'right' }[];
  /** For `whereIs`: named ground, most particular first, then landmarks. */
  where: WhereData;
  /** Drawn over the roads and under the names, for what data cannot say (a pier, a reef, a rink). */
  extra?(ctx: CanvasRenderingContext2D, f: MapFrame): void;
}

/** What the words for a point are made from. */
export interface WhereData {
  roads: readonly Road[];
  /** "in the palm gardens", "on the quay": the whole phrase, first match wins. */
  areas?: readonly { shape: Rect; phrase: string }[];
  /** "the lighthouse": said as "near …" within `reach` metres (26 if left out). */
  landmarks?: readonly { x: number; z: number; name: string; reach?: number }[];
  /** True over water; said as `afloat`. */
  water?(x: number, z: number): boolean;
  afloat?: string;
  /** Said when nothing else fits: "on the edge of town". */
  nowhere: string;
}

const inRect = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** The words for where a point is, in the order Harbor says them: road underfoot, named ground, landmark, water, a road near by. */
export function whereFrom(d: WhereData): (x: number, z: number) => string {
  // A track without a name is never said, and must not hide a named road beside it.
  const named = d.roads.filter((r) => r.name);
  return (x, z) => {
    const near = nearestRoad(named, x, z);
    if (near && near.off < 1.5) return `on ${near.road.name}`;
    for (const a of d.areas ?? []) if (inRect(a.shape, x, z)) return a.phrase;
    for (const l of d.landmarks ?? []) if (Math.hypot(l.x - x, l.z - z) < (l.reach ?? 26)) return `near ${l.name}`;
    if (d.water?.(x, z)) return d.afloat ?? 'out on the water';
    if (near && near.off < 14) return `near ${near.road.name}`;
    return d.nowhere;
  };
}

/** A sheet drawn from data alone. */
export function sheetFrom(d: SheetData): MapSheet {
  return {
    name: d.name,
    area: d.area,
    whereIs: whereFrom(d.where),
    draw(ctx, f) {
      const big = f.width > 460;
      const size = nameSize(f);
      drawPaper(ctx, f);
      d.washes.forEach((w, i) => drawWash(ctx, f, w, 11 + i * 3));
      drawRoads(ctx, f, d.roads);
      d.extra?.(ctx, f);
      drawRoadNames(ctx, f, d.roads, size);
      const small = size * 0.92;
      for (const l of d.labels ?? []) if (big || !l.big) label(ctx, l.text, f.x(l.x), f.y(l.z), small, { color: l.color ?? '#e9dfccb3' });
      if (big) for (const p of d.pins ?? []) pin(ctx, f.x(p.x), f.y(p.z), p.text, small, p.side);
      if (d.title) label(ctx, d.title.text.toUpperCase(), f.x(d.title.x), f.y(d.title.z), Math.max(11, size * 1.25), { italic: false, spaced: true, color: '#e9dfcc99' });
      drawNorth(ctx, f);
      drawEdge(ctx, f);
    },
  };
}
