import { dayWord, JOURNEYS, type Journey, type JourneyId } from '../play/beats';
import type { Save } from '../play/settings';
import { STORY } from '../story/text';

/**
 * The four journeys on the title screen. Each card shows a small painting of its place made
 * here in code (or the last picture the player took there), its words, and Begin or Continue.
 * Harbor's buttons keep the ids `begin` and `continue`, which the tools and the old screen use.
 */

export const JOURNEY_ORDER: readonly JourneyId[] = ['harbor', 'redsea', 'siwa', 'stockholm'];

/** What a card says, worked out from the journey and its save. Plain data, so it can be tested. */
export interface CardWords {
  id: JourneyId;
  eyebrow: string;
  title: string;
  lede: string;
  /** "Noor's evening". */
  who: string;
  /** The stretch to go on with, or null when there is nothing to continue. */
  resume: string | null;
  /** The label of the button that starts from the beginning. */
  begin: 'Begin' | 'New game';
}

export function cardWords(j: Journey, save: Pick<Save, 'chapter'>): CardWords {
  const on = save.chapter > 0 && save.chapter < j.beats.length;
  return {
    id: j.id, eyebrow: j.eyebrow, title: j.title, lede: j.lede, who: `${j.who}’s ${dayWord(j.id)}`,
    resume: on ? STORY[j.beats[save.chapter].id].title : null,
    begin: on ? 'New game' : 'Begin',
  };
}

/** Element ids of a card's buttons: Harbor keeps the ones the title always had. */
export const cardIds = (id: JourneyId): { begin: string; resume: string; where: string } => (id === 'harbor'
  ? { begin: 'begin', resume: 'continue', where: 'continue-where' }
  : { begin: `begin-${id}`, resume: `continue-${id}`, where: `continue-where-${id}` });

/** A picture taken in the game, cut to the card's 16:9 and made small: 320 x 180 JPEG. Null if it cannot be read. */
export async function cardPicture(url: string, width = 320, height = 180): Promise<string | null> {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    // Cover: fill the card, cutting the longer side evenly.
    const k = Math.max(width / img.naturalWidth, height / img.naturalHeight);
    const w = img.naturalWidth * k;
    const h = img.naturalHeight * k;
    ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
    return c.toDataURL('image/jpeg', 0.78);
  } catch {
    return null;
  }
}

export interface CardHandlers {
  begin(id: JourneyId): void;
  resume(id: JourneyId): void;
}

/** The cards as DOM: built once, then `update` sets the words and pictures from the saves. */
export class TitleCards {
  private readonly cards = new Map<JourneyId, { li: HTMLLIElement; canvas: HTMLCanvasElement; img: HTMLImageElement; painted: string }>();

  constructor(list: HTMLElement, on: CardHandlers) {
    for (const id of JOURNEY_ORDER) {
      const ids = cardIds(id);
      const li = document.createElement('li');
      li.className = `card card-${id}`;
      li.dataset.journey = id;
      li.innerHTML = `
        <div class="art"><canvas aria-hidden="true"></canvas><img alt="" hidden></div>
        <div class="words">
          <p class="where"></p>
          <h2 id="card-title-${id}"></h2>
          <p class="lede"></p>
          <p class="who"></p>
          <div class="go">
            <button id="${ids.resume}" class="resume" hidden><span>Continue</span><small id="${ids.where}"></small></button>
            <button id="${ids.begin}" class="begin">Begin</button>
          </div>
        </div>`;
      li.setAttribute('aria-labelledby', `card-title-${id}`);
      const resume = li.querySelector<HTMLButtonElement>('.resume')!;
      const begin = li.querySelector<HTMLButtonElement>('.begin')!;
      // main.ts sets Harbor's own handlers on #begin and #continue, as before; the others are wired here.
      if (id !== 'harbor') {
        resume.onclick = () => on.resume(id);
        begin.onclick = () => on.begin(id);
      }
      // A tap on the picture does what the card's first button does.
      li.querySelector<HTMLElement>('.art')!.addEventListener('click', () => (resume.hidden ? begin : resume).click());
      list.append(li);
      this.cards.set(id, { li, canvas: li.querySelector('canvas')!, img: li.querySelector('img')!, painted: '' });
    }
    new ResizeObserver(() => this.paint()).observe(list);
  }

  /** Words, buttons and pictures from the saves; `first` is the card the menu starts on. */
  update(saves: (id: JourneyId) => Save, first: JourneyId): void {
    for (const id of JOURNEY_ORDER) {
      const card = this.cards.get(id)!;
      const save = saves(id);
      const w = cardWords(JOURNEYS[id], save);
      const q = <T extends HTMLElement>(s: string): T => card.li.querySelector<T>(s)!;
      q('.where').textContent = w.eyebrow;
      q('h2').textContent = w.title;
      q('.lede').textContent = w.lede;
      q('.who').textContent = w.who;
      const resume = q<HTMLButtonElement>('.resume');
      const begin = q<HTMLButtonElement>('.begin');
      resume.hidden = w.resume === null;
      q('small').textContent = w.resume ?? '';
      resume.setAttribute('aria-label', w.resume ? `Continue ${w.title} at ${w.resume}` : '');
      begin.textContent = w.begin;
      begin.setAttribute('aria-label', `${w.begin === 'Begin' ? 'Begin' : 'Start again'}: ${w.title}`);
      // The menu opens on the journey played last.
      for (const b of [resume, begin]) b.toggleAttribute('data-first', id === first);
      card.li.classList.toggle('last', id === first);
      card.img.hidden = !save.card;
      if (save.card) { card.img.src = save.card; card.img.alt = `The last picture you took in ${JOURNEYS[id].eyebrow}`; } else card.img.removeAttribute('src');
    }
    this.paint();
  }

  /** Paint each card at its shown size; again only when that size changes. */
  private paint(): void {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    for (const [id, card] of this.cards) {
      const w = Math.round(card.canvas.clientWidth * dpr);
      const h = Math.round(card.canvas.clientHeight * dpr);
      const key = `${w}x${h}`;
      if (w < 2 || h < 2 || key === card.painted) continue;
      card.canvas.width = w;
      card.canvas.height = h;
      const ctx = card.canvas.getContext('2d');
      if (!ctx) continue;
      PAINTERS[id](ctx, w, h);
      card.painted = key;
    }
  }
}

// ---------------------------------------------------------------- paintings

type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

/** A small repeatable random source: the same painting every time. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function vertical(ctx: CanvasRenderingContext2D, y0: number, y1: number, stops: [number, string][]): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  for (const [at, c] of stops) g.addColorStop(at, c);
  return g;
}

/** A soft round light, added to what is under it so it brightens instead of greying. `colour` is #rrggbb. */
function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, alpha: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, colour);
  g.addColorStop(0.3, `${colour}55`);
  g.addColorStop(1, `${colour}00`);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
  ctx.restore();
}

/** A ridge line across the picture: smooth noise from a few sines and random bumps. */
function ridge(w: number, base: number, amp: number, rand: () => number, steps = 48, jag = 0.35): [number, number][] {
  const a = rand() * 6;
  const b = rand() * 6;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const x = (i / steps) * w;
    const u = i / steps;
    const y = base - amp * (0.55 * Math.sin(u * 5.1 + a) + 0.3 * Math.sin(u * 11.3 + b) + jag * (rand() - 0.5));
    pts.push([x, y]);
  }
  return pts;
}

function fillBelow(ctx: CanvasRenderingContext2D, pts: [number, number][], bottom: number, style: string | CanvasGradient): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], bottom);
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.lineTo(pts[pts.length - 1][0], bottom);
  ctx.closePath();
  ctx.fillStyle = style;
  ctx.fill();
}

/** A soft vignette and a faint grain, so the four read as paintings of one hand. */
function finish(ctx: CanvasRenderingContext2D, w: number, h: number, rand: () => number): void {
  const v = ctx.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.35, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'transparent');
  v.addColorStop(1, 'rgba(4,5,9,0.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = 0.05;
  const n = Math.round((w * h) / 90);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = rand() < 0.5 ? '#fff' : '#000';
    ctx.fillRect(rand() * w, rand() * h, 1, 1);
  }
  ctx.restore();
}

/** Harbor at dusk: the last orange under a deep blue, a lighthouse on the headland, lit windows on the quay. */
const harbor: Painter = (ctx, w, h) => {
  const rand = seeded(11);
  const sea = h * 0.62;
  ctx.fillStyle = vertical(ctx, 0, sea, [[0, '#0d1630'], [0.45, '#2a2f58'], [0.75, '#8a4f5c'], [0.92, '#e08a54'], [1, '#f4b56a']]);
  ctx.fillRect(0, 0, w, sea);
  glow(ctx, w * 0.36, sea, w * 0.45, '#ffb066', 0.45);
  // First stars, only high up where it is dark enough.
  ctx.fillStyle = '#fff6e0';
  for (let i = 0; i < 40; i++) {
    const y = rand() * sea * 0.42;
    ctx.globalAlpha = 0.25 + rand() * 0.6 * (1 - y / (sea * 0.42));
    const r = rand() < 0.15 ? 1.4 : 0.8;
    ctx.fillRect(rand() * w, y, r * (w / 400), r * (w / 400));
  }
  ctx.globalAlpha = 1;
  // The headland, far and blue, with the lighthouse.
  const head = ridge(w * 0.42, sea - h * 0.05, h * 0.05, rand, 24, 0.2);
  fillBelow(ctx, head, sea + 1, '#1f2140');
  const lx = w * 0.12;
  const ly = sea - h * 0.11;
  ctx.fillStyle = '#d9d2c4';
  ctx.beginPath();
  ctx.moveTo(lx - w * 0.009, ly + h * 0.07);
  ctx.lineTo(lx - w * 0.006, ly);
  ctx.lineTo(lx + w * 0.006, ly);
  ctx.lineTo(lx + w * 0.009, ly + h * 0.07);
  ctx.fill();
  ctx.fillStyle = '#ffe6a8';
  ctx.fillRect(lx - w * 0.007, ly - h * 0.018, w * 0.014, h * 0.018);
  glow(ctx, lx, ly - h * 0.01, w * 0.045, '#fff0c0', 0.9);
  // The beam, faint across the dusk.
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = vertical(ctx, ly - h * 0.06, ly + h * 0.02, [[0, 'transparent'], [0.5, '#fff1c8'], [1, 'transparent']]);
  ctx.beginPath();
  ctx.moveTo(lx, ly - h * 0.01);
  ctx.lineTo(w * 0.62, ly - h * 0.07);
  ctx.lineTo(w * 0.62, ly + h * 0.03);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // The sea, darker than the sky, with the sunset laid on it in broken strokes.
  ctx.fillStyle = vertical(ctx, sea, h, [[0, '#3b3150'], [0.35, '#1c1c33'], [1, '#0b0d18']]);
  ctx.fillRect(0, sea, w, h - sea);
  for (let i = 0; i < 70; i++) {
    const y = sea + Math.pow(rand(), 1.6) * (h - sea);
    const k = (y - sea) / (h - sea);
    const x = w * 0.36 + (rand() - 0.5) * w * (0.12 + k * 0.5);
    ctx.globalAlpha = 0.5 * (1 - k) + 0.1;
    ctx.fillStyle = rand() < 0.7 ? '#f2a35e' : '#ffd8a0';
    ctx.fillRect(x, y, w * (0.01 + rand() * 0.04) * (0.4 + k), Math.max(1, h * 0.004));
  }
  ctx.globalAlpha = 1;
  // The town on the quay to the right: roofs, gables, windows lit one by one.
  const quay = sea + h * 0.07;
  let x = w * 0.5;
  while (x < w) {
    const bw = w * (0.035 + rand() * 0.05);
    const bh = h * (0.1 + rand() * 0.16) * (0.7 + (x - w * 0.5) / w);
    const top = quay - bh;
    ctx.fillStyle = rand() < 0.5 ? '#161626' : '#1c1a2c';
    ctx.beginPath();
    ctx.moveTo(x, quay);
    ctx.lineTo(x, top);
    if (rand() < 0.55) { ctx.lineTo(x + bw / 2, top - bh * 0.22); }
    ctx.lineTo(x + bw, top);
    ctx.lineTo(x + bw, quay);
    ctx.fill();
    for (let wy = top + bh * 0.18; wy < quay - bh * 0.2; wy += bh * 0.22) {
      for (let wx = x + bw * 0.18; wx < x + bw * 0.8; wx += bw * 0.3) {
        if (rand() < 0.42) continue;
        ctx.fillStyle = rand() < 0.8 ? '#ffc777' : '#ffe0a8';
        ctx.fillRect(wx, wy, bw * 0.13, bh * 0.09);
        glow(ctx, wx + bw * 0.06, wy + bh * 0.04, bw * 0.35, '#ffb85c', 0.12);
      }
    }
    x += bw + w * 0.004;
  }
  // The quay wall and its lamps, with their long reflections.
  ctx.fillStyle = '#0e0f1a';
  ctx.fillRect(w * 0.46, quay, w * 0.54, h * 0.025);
  for (let i = 0; i < 6; i++) {
    const px = w * (0.52 + i * 0.085);
    ctx.fillStyle = '#ffd38a';
    ctx.fillRect(px, quay - h * 0.05, Math.max(1, w * 0.002), h * 0.05);
    glow(ctx, px, quay - h * 0.055, w * 0.025, '#ffcf80', 0.9);
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#ffbf6a';
    ctx.fillRect(px - w * 0.002, quay + h * 0.03, w * 0.005, (h - quay) * (0.5 + rand() * 0.4));
    ctx.globalAlpha = 1;
  }
  // Two boats at their moorings, masts against the glow.
  for (const [bx, s] of [[0.3, 1], [0.41, 0.75]] as const) {
    const by = sea + h * 0.12 * s + h * 0.04;
    ctx.fillStyle = '#0c0d17';
    ctx.beginPath();
    ctx.moveTo(w * bx - w * 0.05 * s, by - h * 0.02 * s);
    ctx.lineTo(w * bx + w * 0.05 * s, by - h * 0.02 * s);
    ctx.lineTo(w * bx + w * 0.035 * s, by + h * 0.012 * s);
    ctx.lineTo(w * bx - w * 0.04 * s, by + h * 0.012 * s);
    ctx.fill();
    ctx.fillRect(w * bx - w * 0.001, by - h * 0.2 * s, Math.max(1, w * 0.0025 * s), h * 0.18 * s);
  }
  finish(ctx, w, h, rand);
};

/** Marsa Sadaf: clear turquoise water over coral heads, a white town on the shore, bare mountains behind. */
const redsea: Painter = (ctx, w, h) => {
  const rand = seeded(23);
  const shore = h * 0.4;
  ctx.fillStyle = vertical(ctx, 0, shore, [[0, '#6ea8d6'], [0.6, '#bcd7e3'], [1, '#f1e4cc']]);
  ctx.fillRect(0, 0, w, shore);
  glow(ctx, w * 0.05, shore * 0.55, w * 0.4, '#fff4dc', 0.5);
  // Bare mountains: big jagged massifs, the far range lost in haze, the near one lit from the left.
  const range = (base: number, amp: number, top: string, foot: string, shade: string, jag: number): void => {
    const pts = ridge(w, base, amp, rand, 34, jag);
    fillBelow(ctx, pts, shore + 2, vertical(ctx, base - amp, shore, [[0, top], [1, foot]]));
    // Faces turned away from the sun (falling to the right) lie in shade.
    ctx.fillStyle = shade;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      if (y1 <= y0) continue;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x1 - (x1 - x0) * 0.2, shore + 2);
      ctx.lineTo(x0 + (x1 - x0) * 0.35, shore + 2);
      ctx.closePath();
      ctx.fill();
    }
  };
  range(shore - h * 0.17, h * 0.1, '#d9c3bd', '#e6d6c8', 'rgba(150,120,140,0.18)', 0.6);
  range(shore - h * 0.08, h * 0.09, '#c48d6e', '#d7b394', 'rgba(110,70,70,0.3)', 0.8);
  // Haze lying at the foot of the mountains.
  ctx.fillStyle = vertical(ctx, shore - h * 0.08, shore, [[0, '#f3e6d000'], [1, '#f3e6d0cc']]);
  ctx.fillRect(0, shore - h * 0.08, w, h * 0.08);
  // The town along the shore: low white and sand boxes, a few palms, one minaret.
  let x = -w * 0.02;
  while (x < w) {
    const bw = w * (0.018 + rand() * 0.035);
    const bh = h * (0.018 + rand() * 0.035);
    ctx.fillStyle = rand() < 0.6 ? '#f6f2e8' : '#e6d6b8';
    ctx.fillRect(x, shore - bh, bw, bh);
    ctx.fillStyle = 'rgba(110,90,80,0.3)';
    ctx.fillRect(x + bw * 0.72, shore - bh, bw * 0.28, bh);
    if (rand() < 0.5) { ctx.fillStyle = 'rgba(60,70,90,0.5)'; ctx.fillRect(x + bw * 0.2, shore - bh * 0.6, bw * 0.12, bh * 0.25); }
    x += bw + w * (0.002 + rand() * 0.012);
  }
  for (let i = 0; i < 7; i++) {
    const px = w * (0.05 + rand() * 0.9);
    const ph = h * (0.04 + rand() * 0.03);
    ctx.strokeStyle = '#5b5a3e';
    ctx.lineWidth = Math.max(1, w * 0.002);
    ctx.beginPath();
    ctx.moveTo(px, shore);
    ctx.lineTo(px + w * 0.003, shore - ph);
    ctx.stroke();
    ctx.fillStyle = '#4f6b3c';
    for (let f = 0; f < 6; f++) {
      const a = Math.PI * (1 + f / 5);
      ctx.beginPath();
      ctx.ellipse(px + w * 0.003 + Math.cos(a) * w * 0.006, shore - ph + Math.sin(a) * h * 0.006 + h * 0.004, w * 0.008, h * 0.0035, a, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const mx = w * 0.64;
  ctx.fillStyle = '#fbf8f0';
  ctx.fillRect(mx, shore - h * 0.13, w * 0.011, h * 0.13);
  ctx.fillRect(mx - w * 0.003, shore - h * 0.1, w * 0.017, h * 0.008);
  ctx.beginPath();
  ctx.moveTo(mx - w * 0.001, shore - h * 0.13);
  ctx.lineTo(mx + w * 0.0055, shore - h * 0.165);
  ctx.lineTo(mx + w * 0.012, shore - h * 0.13);
  ctx.fill();
  // The beach, then the water, near to far: deep over the reef's edge, bright turquoise over sand.
  ctx.fillStyle = '#efe3c6';
  ctx.fillRect(0, shore, w, h * 0.022);
  const water = shore + h * 0.022;
  ctx.fillStyle = vertical(ctx, water, h, [[0, '#a9efe2'], [0.18, '#55d2cb'], [0.42, '#22b6c0'], [0.75, '#1597b0'], [1, '#0d7b9b']]);
  ctx.fillRect(0, water, w, h - water);
  // Coral heads seen through the water: clusters of rounded lumps, larger and clearer near.
  const palette = ['#7a6a88', '#9b6f62', '#5f7f74', '#6d7d8f', '#a88a5e'];
  for (let i = 0; i < 34; i++) {
    const k = Math.pow(rand(), 0.7);
    const y = water + h * 0.08 + k * (h - water - h * 0.04);
    const cx = rand() * w;
    const size = w * (0.012 + rand() * 0.02) * (0.4 + k * 1.6);
    const tone = palette[Math.floor(rand() * palette.length)];
    ctx.save();
    ctx.globalAlpha = 0.35 + k * 0.4;
    for (let j = 0; j < 7; j++) {
      const ox = (rand() - 0.5) * size * 2.2;
      const oy = (rand() - 0.5) * size * 0.6;
      const r = size * (0.35 + rand() * 0.5);
      const g = ctx.createRadialGradient(cx + ox - r * 0.3, y + oy - r * 0.25, r * 0.1, cx + ox, y + oy, r);
      g.addColorStop(0, '#e6d2b8');
      g.addColorStop(0.35, tone);
      g.addColorStop(1, '#0d5e70');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx + ox, y + oy, r, r * (0.45 + k * 0.2), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  // Water over all of it, so the coral sits under the surface rather than on it.
  ctx.fillStyle = vertical(ctx, water, h, [[0, '#7fe6dc66'], [1, '#0f88a833']]);
  ctx.fillRect(0, water, w, h - water);
  // Sunlight netted on the bottom, stronger near.
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.strokeStyle = '#d8fff6';
  for (let i = 0; i < 140; i++) {
    const k = rand();
    const y = water + h * 0.05 + k * (h - water);
    const x0 = rand() * w;
    const len = w * (0.015 + k * 0.05);
    ctx.globalAlpha = 0.08 + k * 0.22;
    ctx.lineWidth = Math.max(1, h * 0.002 * (0.6 + k * 1.4));
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.bezierCurveTo(x0 + len * 0.3, y - h * 0.01 * k, x0 + len * 0.6, y + h * 0.012 * k, x0 + len, y);
    ctx.stroke();
  }
  // Glints on the surface far off, toward the sun.
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 60; i++) {
    const y = water + Math.pow(rand(), 2) * h * 0.2;
    ctx.globalAlpha = 0.3 + rand() * 0.5;
    ctx.fillRect(rand() * w * 0.7, y, w * (0.004 + rand() * 0.012), Math.max(1, h * 0.002));
  }
  ctx.restore();
  // A small white dive boat at anchor, with its shadow on the sand below.
  const bx = w * 0.72;
  const by = water + h * 0.13;
  ctx.fillStyle = 'rgba(8,70,90,0.35)';
  ctx.beginPath();
  ctx.ellipse(bx + w * 0.03, by + h * 0.07, w * 0.055, h * 0.012, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fdfcf8';
  ctx.beginPath();
  ctx.moveTo(bx - w * 0.055, by - h * 0.01);
  ctx.lineTo(bx + w * 0.055, by - h * 0.012);
  ctx.lineTo(bx + w * 0.042, by + h * 0.014);
  ctx.lineTo(bx - w * 0.046, by + h * 0.014);
  ctx.fill();
  ctx.fillStyle = '#2a6f92';
  ctx.fillRect(bx - w * 0.048, by + h * 0.005, w * 0.092, h * 0.005);
  ctx.fillStyle = '#f2efe6';
  ctx.fillRect(bx - w * 0.02, by - h * 0.034, w * 0.034, h * 0.024);
  ctx.fillStyle = '#7fb8cf';
  ctx.fillRect(bx - w * 0.016, by - h * 0.03, w * 0.026, h * 0.008);
  finish(ctx, w, h, rand);
};

/** Siwa: the mud-brick fortress glowing over the palm gardens, dunes in the low sun. */
const siwa: Painter = (ctx, w, h) => {
  const rand = seeded(37);
  const horizon = h * 0.58;
  ctx.fillStyle = vertical(ctx, 0, horizon, [[0, '#86aacb'], [0.45, '#d8cdb4'], [0.8, '#f2c995'], [1, '#f5d2a0']]);
  ctx.fillRect(0, 0, w, horizon);
  glow(ctx, w * 0.04, horizon - h * 0.1, w * 0.4, '#fff2cf', 0.7);
  // Flat-topped hills far off, pale in the haze.
  ctx.fillStyle = '#d4b39a';
  ctx.beginPath();
  ctx.moveTo(0, horizon);
  const mesas: [number, number, number][] = [[0.02, 0.16, 0.05], [0.24, 0.36, 0.035], [0.78, 0.98, 0.045]];
  for (const [a, b, top] of mesas) {
    ctx.lineTo(w * a, horizon);
    ctx.lineTo(w * (a + 0.03), horizon - h * top);
    ctx.lineTo(w * (b - 0.03), horizon - h * top);
    ctx.lineTo(w * b, horizon);
  }
  ctx.lineTo(w, horizon);
  ctx.lineTo(w, horizon + 2);
  ctx.lineTo(0, horizon + 2);
  ctx.fill();
  // The ground under everything: the oasis floor, olive and dusty.
  ctx.fillStyle = vertical(ctx, horizon, h, [[0, '#7d7550'], [1, '#3e4026']]);
  ctx.fillRect(0, horizon, w, h - horizon);
  // The fortress: one eroded mass of mud brick on its hill, towers melted round at the top,
  // lit from the low sun on the left, full of small dark openings.
  const fx = w * 0.6;
  const half = w * 0.24;
  const foot = horizon + h * 0.06;
  ctx.fillStyle = vertical(ctx, foot - h * 0.1, foot, [[0, '#c79f74'], [1, '#9c7a55']]);
  ctx.beginPath();
  ctx.moveTo(fx - half * 1.35, foot);
  ctx.bezierCurveTo(fx - half * 0.6, foot - h * 0.11, fx + half * 0.6, foot - h * 0.11, fx + half * 1.35, foot);
  ctx.fill();
  // Heights wander from tower to tower over the shape of the hill, so the skyline is broken and terraced.
  const cols: { x: number; w: number; top: number; round: number }[] = [];
  let drift = 0;
  for (let cx = fx - half; cx < fx + half;) {
    const cw = w * (0.014 + rand() * 0.026);
    const u = (cx + cw / 2 - fx) / half;
    drift = drift * 0.5 + (rand() - 0.5) * h * 0.07;
    const top = foot - h * 0.06 - h * 0.27 * Math.max(0, Math.cos(u * 1.5)) ** 0.7 + drift;
    cols.push({ x: cx, w: Math.min(cw, fx + half - cx), top: Math.min(top, foot - h * 0.03), round: 0.15 + rand() * 0.35 });
    cx += cw;
  }
  const lit = ctx.createLinearGradient(fx - half, 0, fx + half, 0);
  lit.addColorStop(0, '#f6d2a2');
  lit.addColorStop(0.45, '#d8a676');
  lit.addColorStop(1, '#7c5644');
  ctx.fillStyle = lit;
  ctx.beginPath();
  ctx.moveTo(cols[0].x, foot);
  for (const c of cols) {
    const r = c.w * c.round;
    ctx.lineTo(c.x, c.top + r);
    ctx.quadraticCurveTo(c.x, c.top, c.x + r, c.top);
    ctx.lineTo(c.x + c.w - r, c.top);
    ctx.quadraticCurveTo(c.x + c.w, c.top, c.x + c.w, c.top + r);
  }
  ctx.lineTo(fx + half, foot);
  ctx.closePath();
  ctx.fill();
  // Shadowed seams where one tower stands behind another, and the openings.
  for (let i = 1; i < cols.length; i++) {
    const c = cols[i];
    const p = cols[i - 1];
    const seamTop = Math.max(c.top, p.top) + c.w * 0.3;
    ctx.fillStyle = 'rgba(90,55,40,0.28)';
    ctx.fillRect(c.x - Math.max(1, w * 0.0015), seamTop, Math.max(1.5, w * 0.003), foot - seamTop);
    if (c.top > p.top) {
      // A lower tower's right side falls into its neighbour's shade.
      ctx.fillStyle = 'rgba(110,70,50,0.22)';
      ctx.fillRect(c.x + c.w * 0.55, c.top + c.w * 0.4, c.w * 0.45, foot - c.top);
    }
    // A ledge where a lower storey steps out.
    if (rand() < 0.5) {
      const ly = c.top + (foot - c.top) * (0.3 + rand() * 0.4);
      ctx.fillStyle = 'rgba(255,236,200,0.35)';
      ctx.fillRect(c.x, ly, c.w, Math.max(1, h * 0.004));
      ctx.fillStyle = 'rgba(90,55,40,0.25)';
      ctx.fillRect(c.x, ly + Math.max(1, h * 0.004), c.w, Math.max(1, h * 0.008));
    }
    for (let y = c.top + h * 0.025; y < foot - h * 0.025; y += h * (0.025 + rand() * 0.025)) {
      if (rand() < 0.5) continue;
      ctx.fillStyle = rand() < 0.75 ? '#5d3b29' : '#3b251b';
      ctx.fillRect(c.x + c.w * (0.15 + rand() * 0.55), y, Math.max(1.5, c.w * 0.16), Math.max(2, h * 0.013));
    }
  }
  // The minaret beside it: a slim tapering tower with a little cap.
  const mx = fx + half * 1.08;
  ctx.fillStyle = '#e3b886';
  ctx.beginPath();
  ctx.moveTo(mx - w * 0.012, foot);
  ctx.lineTo(mx - w * 0.006, foot - h * 0.3);
  ctx.lineTo(mx + w * 0.006, foot - h * 0.3);
  ctx.lineTo(mx + w * 0.012, foot);
  ctx.fill();
  ctx.fillStyle = '#c49464';
  ctx.beginPath();
  ctx.ellipse(mx, foot - h * 0.305, w * 0.008, h * 0.018, 0, Math.PI, 0);
  ctx.fill();
  // Palm gardens in front of it: crowns of fronds over a dark green belt.
  ctx.fillStyle = '#3f4a24';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, horizon + h * 0.12);
  for (let i = 0; i <= 30; i++) ctx.lineTo((i / 30) * w, horizon + h * (0.09 + rand() * 0.04));
  ctx.lineTo(w, h);
  ctx.fill();
  const palm = (px: number, py: number, s: number): void => {
    const lean = (rand() - 0.5) * w * 0.025 * s;
    const tx = px + lean;
    const ty = py - h * 0.22 * s;
    ctx.strokeStyle = '#5a4630';
    ctx.lineWidth = Math.max(1, w * 0.0035 * s);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(px + lean * 0.15, py - h * 0.12 * s, tx, ty);
    ctx.stroke();
    for (let f = 0; f < 11; f++) {
      const a = Math.PI * (0.95 + (f / 10) * 1.1) + (rand() - 0.5) * 0.25;
      const len = w * 0.045 * s * (0.75 + rand() * 0.4);
      const droop = h * 0.035 * s * (0.6 + Math.abs(Math.cos(a)));
      const ex = tx + Math.cos(a) * len;
      const ey = ty + Math.sin(a) * len * 0.35 + droop;
      ctx.strokeStyle = f % 3 === 0 ? '#6f8240' : f % 3 === 1 ? '#4f6a2e' : '#5d7536';
      ctx.lineWidth = Math.max(1, w * 0.004 * s);
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.quadraticCurveTo(tx + Math.cos(a) * len * 0.55, ty + Math.sin(a) * len * 0.45 - h * 0.015 * s, ex, ey);
      ctx.stroke();
    }
  };
  const palms: [number, number, number][] = [];
  for (let i = 0; i < 22; i++) palms.push([w * (0.15 + rand() * 0.85), horizon + h * (0.12 + rand() * 0.1), 0.45 + rand() * 0.35]);
  palms.sort((a, b) => a[1] - b[1]);
  for (const [px, py, sc] of palms) palm(px, py, sc);
  // The dunes in front: a long lit face up to a sharp crest, the lee side in violet shade.
  const crestX = w * 0.3;
  const crestY = horizon + h * 0.12;
  ctx.fillStyle = vertical(ctx, crestY, h, [[0, '#f7cf98'], [0.5, '#eeb57a'], [1, '#d99a62']]);
  ctx.beginPath();
  ctx.moveTo(-w * 0.02, h * 0.86);
  ctx.bezierCurveTo(w * 0.08, h * 0.8, w * 0.2, crestY + h * 0.02, crestX, crestY);
  ctx.bezierCurveTo(w * 0.45, crestY + h * 0.06, w * 0.62, h * 0.88, w * 0.8, h * 1.01);
  ctx.lineTo(-w * 0.02, h * 1.01);
  ctx.closePath();
  ctx.fill();
  // The slip face beyond the crest, out of the sun: violet, darkest just under the crest.
  ctx.fillStyle = vertical(ctx, crestY, h, [[0, 'rgba(96,58,96,0.75)'], [1, 'rgba(140,90,110,0.45)']]);
  ctx.beginPath();
  ctx.moveTo(crestX, crestY);
  ctx.bezierCurveTo(w * 0.45, crestY + h * 0.06, w * 0.62, h * 0.88, w * 0.8, h * 1.01);
  ctx.lineTo(w * 0.58, h * 1.01);
  ctx.bezierCurveTo(w * 0.47, h * 0.84, w * 0.38, crestY + h * 0.07, crestX, crestY);
  ctx.fill();
  // A bright line along the crest where the sun just catches it.
  ctx.strokeStyle = 'rgba(255,236,200,0.8)';
  ctx.lineWidth = Math.max(1, h * 0.004);
  ctx.beginPath();
  ctx.moveTo(w * 0.12, h * 0.8);
  ctx.bezierCurveTo(w * 0.2, crestY + h * 0.03, w * 0.26, crestY + h * 0.005, crestX, crestY);
  ctx.stroke();
  // A lower dune to the right, and wind ripples on the lit faces.
  ctx.fillStyle = vertical(ctx, h * 0.84, h, [[0, '#f3c286'], [1, '#d8975e']]);
  ctx.beginPath();
  ctx.moveTo(w * 0.62, h * 1.01);
  ctx.bezierCurveTo(w * 0.75, h * 0.9, w * 0.85, h * 0.85, w * 0.95, h * 0.84);
  ctx.bezierCurveTo(w * 1.0, h * 0.86, w * 1.02, h * 0.9, w * 1.02, h * 1.01);
  ctx.fill();
  ctx.strokeStyle = 'rgba(176,110,64,0.35)';
  ctx.lineWidth = Math.max(1, h * 0.0025);
  for (let i = 0; i < 10; i++) {
    const t = i / 10;
    const y = crestY + h * 0.06 + t * (h - crestY);
    ctx.beginPath();
    ctx.moveTo(-w * 0.02, y + h * 0.02);
    ctx.quadraticCurveTo(w * 0.12, y - h * 0.02, crestX * (0.85 + t * 0.6) - w * 0.04, y + h * 0.015);
    ctx.stroke();
  }
  finish(ctx, w, h, rand);
};

/** Gamla stan at blue hour: narrow gabled houses with snow on the roofs, warm windows, snow beginning. */
const stockholm: Painter = (ctx, w, h) => {
  const rand = seeded(53);
  const street = h * 0.86;
  ctx.fillStyle = vertical(ctx, 0, street, [[0, '#0f1d44'], [0.35, '#213a6b'], [0.6, '#4e5b8d'], [0.78, '#9a7f97'], [0.9, '#dc9a82']]);
  ctx.fillRect(0, 0, w, street);
  // The cathedral's spire behind the roofs.
  const sx = w * 0.68;
  ctx.fillStyle = '#1b2a52';
  ctx.beginPath();
  ctx.moveTo(sx - w * 0.016, h * 0.36);
  ctx.lineTo(sx, h * 0.06);
  ctx.lineTo(sx + w * 0.016, h * 0.36);
  ctx.fill();
  ctx.fillRect(sx - w * 0.028, h * 0.34, w * 0.056, h * 0.3);
  ctx.fillStyle = '#ffd78f';
  ctx.beginPath();
  ctx.arc(sx, h * 0.42, w * 0.008, 0, Math.PI * 2);
  ctx.fill();
  // The houses: narrow, five storeys, ochre, rust, pale yellow, dusty pink.
  const tones = ['#c4934e', '#a85840', '#d1b77c', '#b2704a', '#c08d7c', '#9b955f', '#b9a07a'];
  const houses: { x: number; bw: number; top: number; floors: number }[] = [];
  const draws: (() => void)[] = [];
  let x = -w * 0.03;
  let last = -1;
  while (x < w) {
    const bw = w * (0.085 + rand() * 0.055);
    const floors = 4 + Math.floor(rand() * 2);
    const bh = h * 0.075 * floors;
    const top = street - bh;
    const gable = rand() < 0.6;
    const peak = top - bw * (gable ? 0.55 : 0.22);
    let ti = Math.floor(rand() * tones.length);
    if (ti === last) ti = (ti + 1) % tones.length;
    last = ti;
    ctx.fillStyle = tones[ti];
    ctx.beginPath();
    ctx.moveTo(x, street);
    ctx.lineTo(x, top);
    const steps = 3;
    if (gable) {
      // A stepped gable, as on the old merchants' houses.
      for (let i = 0; i < steps; i++) {
        const y1 = top - ((i + 1) / steps) * (top - peak);
        const xi = x + (bw / 2) * ((i + 1) / (steps + 1));
        ctx.lineTo(xi, top - (i / steps) * (top - peak));
        ctx.lineTo(xi, y1);
      }
      for (let i = steps - 1; i >= 0; i--) {
        const xi = x + bw - (bw / 2) * ((i + 1) / (steps + 1));
        ctx.lineTo(xi, top - ((i + 1) / steps) * (top - peak));
        ctx.lineTo(xi, top - (i / steps) * (top - peak));
      }
    } else {
      ctx.lineTo(x + bw / 2, peak);
    }
    ctx.lineTo(x + bw, top);
    ctx.lineTo(x + bw, street);
    ctx.fill();
    // Blue hour lies over every wall, darker low down; the windows are painted after it, so they stay warm.
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = vertical(ctx, peak, street, [[0, '#a7b3dc'], [1, '#5d6799']]);
    ctx.fill();
    ctx.restore();
    const hx0 = x;
    // Snow on the steps or along the roof, with a blue shadow under it.
    draws.push(() => {
      const x = hx0;
      ctx.lineCap = 'round';
      for (const [colour, dy, width] of [['#7f8fbf', h * 0.006, h * 0.012], ['#eef3ff', 0, h * 0.011]] as const) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = Math.max(1.5, width);
        ctx.beginPath();
        if (gable) {
          for (let i = 0; i < steps; i++) {
            const y1 = top - ((i + 1) / steps) * (top - peak) + dy;
            const xi = x + (bw / 2) * ((i + 1) / (steps + 1));
            const xj = x + bw - (bw / 2) * ((i + 1) / (steps + 1));
            ctx.moveTo(xi - bw * 0.03, y1);
            ctx.lineTo(xi + bw * 0.04, y1);
            ctx.moveTo(xj - bw * 0.04, y1);
            ctx.lineTo(xj + bw * 0.03, y1);
          }
        } else {
          ctx.moveTo(x + bw * 0.02, top + dy);
          ctx.lineTo(x + bw / 2, peak + dy);
          ctx.lineTo(x + bw * 0.98, top + dy);
        }
        ctx.stroke();
      }
    });
    houses.push({ x, bw, top, floors });
    x += bw;
  }
  for (const d of draws) d();
  for (const { x: hx, bw, top, floors } of houses) {
    const cols = bw > w * 0.11 ? 3 : 2;
    const fh = (street - top) / floors;
    for (let f = 0; f < floors; f++) {
      const shop = f === floors - 1;
      for (let c = 0; c < cols; c++) {
        const ww = bw * (cols === 3 ? 0.15 : 0.2);
        const wx = hx + bw * ((c + 0.5) / cols) - ww / 2;
        const wh = fh * (shop ? 0.55 : 0.5);
        const wy = top + f * fh + fh * (shop ? 0.3 : 0.24);
        const on = shop ? rand() < 0.65 : rand() < 0.42;
        ctx.fillStyle = on ? (rand() < 0.75 ? '#ffc76f' : '#ffe1a6') : '#232c4c';
        ctx.fillRect(wx, wy, ww, wh);
        // A sill with a line of snow.
        ctx.fillStyle = '#dfe6f8';
        ctx.fillRect(wx - ww * 0.1, wy + wh, ww * 1.2, Math.max(1, h * 0.004));
        if (!on) continue;
        glow(ctx, wx + ww / 2, wy + wh / 2, ww * 1.6, '#ffb24a', 0.35);
        const mark = rand();
        ctx.fillStyle = '#fff6dc';
        if (mark < 0.2) {
          // A candle arch: seven lights on a low triangle.
          for (let k = 0; k < 7; k++) {
            const u = k / 6;
            const d = Math.max(1, ww * 0.07);
            ctx.fillRect(wx + ww * (0.1 + u * 0.8) - d / 2, wy + wh * (0.85 - (1 - Math.abs(u - 0.5) * 2) * 0.35), d, d);
          }
        } else if (mark < 0.34) {
          // An Advent star hanging in the window.
          const cx = wx + ww / 2;
          const cy = wy + wh * 0.42;
          const r0 = ww * 0.3;
          ctx.beginPath();
          for (let k = 0; k < 10; k++) {
            const a = -Math.PI / 2 + (k * Math.PI) / 5;
            const rr = k % 2 ? r0 * 0.42 : r0;
            ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
          }
          ctx.fill();
        } else {
          // Mullions.
          ctx.fillStyle = 'rgba(90,60,40,0.55)';
          ctx.fillRect(wx + ww / 2 - Math.max(0.5, ww * 0.04), wy, Math.max(1, ww * 0.08), wh);
          ctx.fillRect(wx, wy + wh * 0.45, ww, Math.max(1, wh * 0.06));
        }
      }
    }
  }
  // The lane: cleared, wet and dark, the windows laid on it in long streaks; snow banked at the edge.
  ctx.fillStyle = vertical(ctx, street, h, [[0, '#262a44'], [1, '#12141f']]);
  ctx.fillRect(0, street, w, h - street);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 40; i++) {
    ctx.globalAlpha = 0.12 + rand() * 0.2;
    ctx.fillStyle = rand() < 0.8 ? '#ffb85c' : '#8fa4d8';
    ctx.fillRect(rand() * w, street + h * 0.012, w * (0.003 + rand() * 0.006), (h - street) * (0.3 + rand() * 0.7));
  }
  ctx.restore();
  ctx.fillStyle = '#e4eaf8';
  ctx.beginPath();
  ctx.moveTo(0, street + h * 0.014);
  for (let i = 0; i <= 30; i++) ctx.lineTo((i / 30) * w, street - h * (0.002 + rand() * 0.01));
  ctx.lineTo(w, street + h * 0.014);
  ctx.fill();
  // A lantern on a bracket, its halo, and snow falling through the light.
  const lx = w * 0.2;
  const ly = street - h * 0.3;
  ctx.strokeStyle = '#0d0f1c';
  ctx.lineWidth = Math.max(1, w * 0.003);
  ctx.beginPath();
  ctx.moveTo(lx - w * 0.03, ly - h * 0.03);
  ctx.lineTo(lx, ly - h * 0.03);
  ctx.lineTo(lx, ly - h * 0.01);
  ctx.stroke();
  ctx.fillStyle = '#fff1d0';
  ctx.fillRect(lx - w * 0.006, ly - h * 0.01, w * 0.012, h * 0.028);
  glow(ctx, lx, ly, w * 0.14, '#ffd59a', 0.75);
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 170; i++) {
    const fx = rand() * w;
    const fy = rand() * h;
    const near = Math.hypot(fx - lx, (fy - ly) * 1.3) < w * 0.12;
    ctx.globalAlpha = near ? 0.95 : 0.3 + rand() * 0.4;
    const r = (rand() < 0.2 ? 1.7 : 0.9) * Math.max(1, w / 420);
    ctx.beginPath();
    ctx.arc(fx, fy, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  finish(ctx, w, h, rand);
};

const PAINTERS: Record<JourneyId, Painter> = { harbor, redsea, siwa, stockholm };

/** For tests and the lab: paint one card into any 2D context. */
export const paintCard = (id: JourneyId, ctx: CanvasRenderingContext2D, w: number, h: number): void => PAINTERS[id](ctx, w, h);
