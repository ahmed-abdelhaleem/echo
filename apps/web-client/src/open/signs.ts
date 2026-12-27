import {
  BoxGeometry, CanvasTexture, CylinderGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace,
} from 'three';
import type { Disposables } from './dispose';

/**
 * Signs for the open places: Arabic and Swedish words drawn into one canvas atlas per place.
 *
 * Arabic is drawn by the browser's own text engine with `direction = 'rtl'`, so its letters join
 * and the line runs right to left; letters are never placed one by one (the most common game
 * bug with Arabic). Numbers inside Arabic ("300 كم") stay left to right, as the bidi rules say.
 * The fonts are those already on the player's machine; `missingGlyphs()` says when one is not.
 *
 * The words come from the design's list of strings for native readers (design section 4 and
 * egypt.md A9 and B9). Layout is a pure function of a text measure, so it is tested in node;
 * drawing needs a canvas.
 */

export type PlaceId = 'redsea' | 'siwa' | 'stockholm';

/** How a sign looks: colours, border, lettering. */
export type SignStyle =
  /** Blue road or street plate, white letters and border (Egypt and Stockholm alike). */
  | 'street'
  /** Intercity road sign: blue, white border, on two posts. */
  | 'road'
  /** A shop's fascia board: a colour of its own, light letters. */
  | 'shop'
  /** A white notice with a red border and red letters: a rule. */
  | 'notice'
  /** Hand-painted on planks: dark letters on weathered wood. */
  | 'painted'
  /** Chalk on a blackboard: a hut's menu. */
  | 'chalk'
  /** A warning: red-bordered triangle above the word, on white. */
  | 'warning'
  /** Market banner: deep red with gold letters. */
  | 'banner';

export interface SignLine {
  text: string;
  /** Share of the sign's height this line may take, before it is shrunk to fit its width. */
  size?: number;
}

export interface SignSpec {
  id: string;
  lines: readonly SignLine[];
  style: SignStyle;
  /** Face size in metres. */
  width: number;
  height: number;
  /** For shop boards: the board's colour. */
  colour?: string;
}

/**
 * Every string of design section 4 written in a script other than Latin transliteration, and
 * the Swedish sign words: the words a reader must check. Spoken lines (subtitles) are listed
 * too: they need the same fonts.
 */
export const STRINGS = {
  arabic: ['كورنيش البحر', 'شارع السوق', 'ممكن أصورك؟', 'ممنوع السباحة – منطقة عمل', 'مرسى مطروح 300 كم', 'سيوة', 'قلعة شالي', 'السوق', 'تمور سيوة', 'زيت زيتون', 'عين كليوباترا', 'بحيرة الملح'],
  /** The shop and street signs of egypt.md A9. Hurghada (الغردقة) is left out: Marsa Sadaf is invented so as not to pretend to be it (design 5.5). */
  shops: ['سوق الدهار', 'مسجد الميناء الكبير', 'سوق السمك', 'ميناء الصيد', 'ورشة مراكب', 'شاطئ عام', 'الممشى السياحي', 'مطعم أسماك', 'مخبز بلدي', 'صيدلية', 'قهوة الحاج سعيد', 'ممنوع الوقوف', 'البحر الأحمر'],
  swedish: ['Gågata', 'Halkrisk', 'Skridskouthyrning', 'Skärgårdsbåtar', 'Julmarknad', 'alkoholfri', 'korv', 'lussekatter', 'pepparkakor'],
  /** Spoken, not on a board: shown as subtitles, so they need the fonts but no sign. */
  spoken: ['ممكن أصورك؟'],
} as const;

/** The signs of each place. Ids are what a place asks the atlas for. */
export const SIGNS: Record<PlaceId, readonly SignSpec[]> = {
  redsea: [
    { id: 'corniche', style: 'street', width: 1.1, height: 0.32, lines: [{ text: 'كورنيش البحر', size: 0.62 }, { text: 'El Corniche', size: 0.28 }] },
    { id: 'souk-street', style: 'street', width: 1.0, height: 0.32, lines: [{ text: 'شارع السوق', size: 0.62 }, { text: 'Sharia El Souk', size: 0.28 }] },
    { id: 'dahar-market', style: 'shop', colour: '#2f6b5a', width: 3.2, height: 0.7, lines: [{ text: 'سوق الدهار' }] },
    { id: 'mosque', style: 'painted', width: 2.6, height: 0.55, lines: [{ text: 'مسجد الميناء الكبير' }] },
    { id: 'fish-market', style: 'shop', colour: '#1f5f8b', width: 3.0, height: 0.7, lines: [{ text: 'سوق السمك', size: 0.6 }, { text: 'Fish Market', size: 0.3 }] },
    { id: 'fishing-harbour', style: 'street', width: 1.4, height: 0.4, lines: [{ text: 'ميناء الصيد' }] },
    { id: 'boat-workshop', style: 'painted', width: 2.2, height: 0.55, lines: [{ text: 'ورشة مراكب' }] },
    { id: 'public-beach', style: 'street', width: 1.4, height: 0.4, lines: [{ text: 'شاطئ عام', size: 0.6 }, { text: 'Public Beach', size: 0.3 }] },
    { id: 'promenade', style: 'street', width: 1.6, height: 0.4, lines: [{ text: 'الممشى السياحي' }] },
    { id: 'fish-restaurant', style: 'shop', colour: '#8b2f2a', width: 3.0, height: 0.75, lines: [{ text: 'مطعم أسماك', size: 0.6 }, { text: 'Fish Restaurant', size: 0.3 }] },
    { id: 'bakery', style: 'shop', colour: '#a5682a', width: 2.4, height: 0.65, lines: [{ text: 'مخبز بلدي' }] },
    { id: 'pharmacy', style: 'shop', colour: '#2a7a3d', width: 2.4, height: 0.65, lines: [{ text: 'صيدلية', size: 0.6 }, { text: 'Pharmacy', size: 0.3 }] },
    { id: 'cafe', style: 'shop', colour: '#4a3a6b', width: 2.8, height: 0.7, lines: [{ text: 'قهوة الحاج سعيد' }] },
    { id: 'no-stopping', style: 'notice', width: 0.7, height: 0.45, lines: [{ text: 'ممنوع الوقوف' }] },
    { id: 'red-sea', style: 'painted', width: 2.0, height: 0.5, lines: [{ text: 'البحر الأحمر' }] },
  ],
  siwa: [
    { id: 'siwa', style: 'road', width: 1.8, height: 0.7, lines: [{ text: 'سيوة', size: 0.62 }, { text: 'Siwa', size: 0.3 }] },
    { id: 'matruh', style: 'road', width: 2.2, height: 0.8, lines: [{ text: 'مرسى مطروح 300 كم' }] },
    { id: 'shali', style: 'painted', width: 1.6, height: 0.45, lines: [{ text: 'قلعة شالي' }] },
    { id: 'market', style: 'painted', width: 1.2, height: 0.4, lines: [{ text: 'السوق' }] },
    { id: 'dates', style: 'painted', width: 1.4, height: 0.45, lines: [{ text: 'تمور سيوة' }] },
    { id: 'olive-oil', style: 'painted', width: 1.3, height: 0.45, lines: [{ text: 'زيت زيتون' }] },
    { id: 'cleopatra', style: 'street', width: 1.6, height: 0.45, lines: [{ text: 'عين كليوباترا' }] },
    { id: 'salt-lake', style: 'street', width: 1.5, height: 0.45, lines: [{ text: 'بحيرة الملح' }] },
    { id: 'no-swimming', style: 'notice', width: 1.4, height: 0.6, lines: [{ text: 'ممنوع السباحة – منطقة عمل' }] },
  ],
  stockholm: [
    { id: 'gagata', style: 'street', width: 0.6, height: 0.6, lines: [{ text: 'Gågata' }] },
    { id: 'halkrisk', style: 'warning', width: 0.6, height: 0.75, lines: [{ text: 'Halkrisk' }] },
    { id: 'skates', style: 'painted', width: 1.8, height: 0.4, lines: [{ text: 'Skridskouthyrning' }] },
    { id: 'boats', style: 'street', width: 1.6, height: 0.4, lines: [{ text: 'Skärgårdsbåtar' }] },
    { id: 'christmas-market', style: 'banner', width: 3.0, height: 0.7, lines: [{ text: 'Julmarknad' }] },
    { id: 'glogg', style: 'chalk', width: 0.6, height: 0.4, lines: [{ text: 'alkoholfri' }] },
    { id: 'menu', style: 'chalk', width: 0.6, height: 0.8, lines: [{ text: 'korv' }, { text: 'lussekatter' }, { text: 'pepparkakor' }] },
  ],
};

/** The font stack for Arabic, as architecture 4 sets it. */
export const ARABIC_FONTS = "'Geeza Pro', 'Noto Naskh Arabic', 'Segoe UI', Tahoma, Arial, sans-serif";
/** For Swedish and English: a plain sans like the road signs, with handwriting for chalk. */
const LATIN_FONTS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const CHALK_FONTS = "'Chalkboard SE', 'Comic Sans MS', 'Segoe Print', 'Bradley Hand', sans-serif";

/** Text with any letter from the Arabic blocks runs right to left. */
export const isArabic = (text: string): boolean => /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);

/** How wide a text is in a CSS font, in pixels. A canvas context's `measureText` in the browser; anything in a test. */
export type Measure = (text: string, font: string) => number;

/** One placed line: its font, its size, where its middle is on the face, and its direction. */
export interface LaidLine { text: string; font: string; px: number; x: number; y: number; rtl: boolean; width: number }

/** One sign on the atlas: where its face is (pixels, top-left origin) and its lines. */
export interface LaidSign { spec: SignSpec; x: number; y: number; w: number; h: number; lines: LaidLine[]; frame: number }

export interface AtlasLayout { width: number; height: number; signs: LaidSign[] }

/** Pixels per metre of sign face. A 3 m shop board is 600 px wide: sharp at arm's length. */
const PX_PER_M = 200;
const GAP = 6;

function fontFor(spec: SignSpec, text: string, px: number): string {
  if (isArabic(text)) return `bold ${px}px ${ARABIC_FONTS}`;
  if (spec.style === 'chalk') return `${px}px ${CHALK_FONTS}`;
  return `bold ${px}px ${LATIN_FONTS}`;
}

/**
 * Lay every sign of a place on one atlas: faces packed in shelves, each line given the largest
 * size that fits both its share of the height and the face's width inside the border. Pure:
 * the same specs and measure always give the same layout.
 */
export function layout(specs: readonly SignSpec[], measure: Measure, width = 2048): AtlasLayout {
  const signs: LaidSign[] = [];
  let x = 0;
  let y = 0;
  let shelf = 0;
  // Tallest first, so shelves pack tight.
  const order = [...specs].sort((a, b) => b.height - a.height || a.id.localeCompare(b.id));
  for (const spec of order) {
    const w = Math.min(width, Math.round(spec.width * PX_PER_M));
    const h = Math.round(spec.height * PX_PER_M);
    if (x + w > width) { x = 0; y += shelf + GAP; shelf = 0; }
    const frame = Math.max(3, Math.round(Math.min(w, h) * 0.05));
    // A warning sign's triangle takes the top part of the face.
    const top = spec.style === 'warning' ? h * 0.62 : 0;
    // Letters' ink can reach past their advance (Arabic tails, faux bold): keep a margin.
    const innerW = (w - frame * 4) * 0.92;
    const innerH = h - top - frame * 3;
    const target = (text: string, room: number): number => Math.floor(room * (isArabic(text) ? 0.72 : 0.82));
    // A line that would have to shrink to well under its size is broken in two at the word
    // boundary nearest its middle (at a dash if it has one), as a sign painter would.
    const parts: { text: string; share: number }[] = [];
    for (const line of spec.lines) {
      const share = line.size ?? 0.8 / spec.lines.length;
      const px = target(line.text, innerH * share);
      const words = line.text.split(' ');
      const fit = innerW / measure(line.text, fontFor(spec, line.text, px));
      if (fit >= 0.62 || words.length < 2) { parts.push({ text: line.text, share }); continue; }
      const dash = words.findIndex((wd) => wd === '–' || wd === '-');
      let cut = dash > 0 ? dash : 1;
      if (dash <= 0) {
        let best = Infinity;
        for (let k = 1; k < words.length; k++) {
          const d = Math.abs(words.slice(0, k).join(' ').length - words.slice(k).join(' ').length);
          if (d < best) { best = d; cut = k; }
        }
      }
      const first = words.slice(0, cut).join(' ');
      const second = words.slice(dash > 0 ? cut + 1 : cut).join(' ');
      parts.push({ text: first, share: share / 2 }, { text: second, share: share / 2 });
    }
    const total = parts.reduce((a, p) => a + p.share, 0);
    let cy = top + frame * 1.5 + (innerH - innerH * Math.min(total, 1)) / 2;
    const lines: LaidLine[] = parts.map(({ text, share }) => {
      const room = innerH * share;
      // Arabic letters reach well above and below the line: give them more room.
      const rtl = isArabic(text);
      let px = target(text, room);
      let tw = measure(text, fontFor(spec, text, px));
      if (tw > innerW) {
        px = Math.max(8, Math.floor(px * (innerW / tw)));
        tw = measure(text, fontFor(spec, text, px));
      }
      const laid = { text, font: fontFor(spec, text, px), px, x: w / 2, y: cy + room / 2, rtl, width: tw };
      cy += room;
      return laid;
    });
    signs.push({ spec, x, y, w, h, lines, frame });
    x += w + GAP;
    shelf = Math.max(shelf, h);
  }
  const used = y + shelf;
  // Power-of-two height for mipmaps.
  let height = 64;
  while (height < used) height *= 2;
  return { width, height, signs };
}

/** The colours of a style: board, border, letters. */
function colours(spec: SignSpec): { board: string; border: string; ink: string } {
  switch (spec.style) {
    case 'street': case 'road': return { board: '#1f4f9a', border: '#f4f4f0', ink: '#f8f8f4' };
    case 'shop': return { board: spec.colour ?? '#2f5f6b', border: '#e9dfc8', ink: '#fbf6e8' };
    case 'notice': return { board: '#f6f4ee', border: '#c22a22', ink: '#b8221c' };
    case 'painted': return { board: '#b08a5e', border: '#6b4e32', ink: '#2c2016' };
    case 'chalk': return { board: '#23282a', border: '#7a5a3a', ink: '#f0eee6' };
    case 'warning': return { board: '#f6f4ee', border: '#c22a22', ink: '#1a1a1a' };
    case 'banner': return { board: '#8e1f24', border: '#d9b45a', ink: '#f2d27a' };
  }
}

/** Draw a laid-out atlas onto a 2D context of its size. */
export function draw(c: CanvasRenderingContext2D, laid: AtlasLayout): void {
  c.clearRect(0, 0, laid.width, laid.height);
  for (const s of laid.signs) {
    const { board, border, ink } = colours(s.spec);
    c.save();
    c.translate(s.x, s.y);
    c.fillStyle = border;
    c.fillRect(0, 0, s.w, s.h);
    c.fillStyle = board;
    c.fillRect(s.frame, s.frame, s.w - s.frame * 2, s.h - s.frame * 2);
    if (s.spec.style === 'painted') {
      // Planks: darker seams and grain, and paint worn thin.
      for (let k = 1; k < 4; k++) { c.fillStyle = 'rgba(60, 40, 20, 0.35)'; c.fillRect(s.frame, (s.h / 4) * k, s.w - s.frame * 2, 2); }
      for (let k = 0; k < s.w / 6; k++) { c.fillStyle = `rgba(80, 55, 30, ${0.05 + ((k * 37) % 10) / 100})`; c.fillRect(s.frame, ((k * 53) % s.h), s.w - s.frame * 2, 1); }
    }
    if (s.spec.style === 'street' || s.spec.style === 'road') {
      // A thin inner line inside the white border, as on enamel plates.
      c.strokeStyle = border;
      c.lineWidth = Math.max(1, s.frame * 0.3);
      c.strokeRect(s.frame * 1.8, s.frame * 1.8, s.w - s.frame * 3.6, s.h - s.frame * 3.6);
    }
    if (s.spec.style === 'warning') {
      // A red triangle with a sliding car, the Swedish slippery-road sign, above the word.
      const tw = Math.min(s.w * 0.8, s.h * 0.62);
      const cx = s.w / 2;
      const ty = s.frame * 2;
      c.fillStyle = '#c22a22';
      c.beginPath();
      c.moveTo(cx, ty); c.lineTo(cx + tw / 2, ty + tw * 0.86); c.lineTo(cx - tw / 2, ty + tw * 0.86); c.closePath();
      c.fill();
      c.fillStyle = '#f2c81a';
      const inset = tw * 0.16;
      c.beginPath();
      c.moveTo(cx, ty + inset * 1.3); c.lineTo(cx + tw / 2 - inset, ty + tw * 0.86 - inset * 0.6); c.lineTo(cx - tw / 2 + inset, ty + tw * 0.86 - inset * 0.6); c.closePath();
      c.fill();
      c.strokeStyle = '#1a1a1a';
      c.lineWidth = Math.max(2, tw * 0.03);
      c.beginPath();
      for (let k = 0; k < 2; k++) {
        const y0 = ty + tw * (0.62 + k * 0.08);
        c.moveTo(cx - tw * 0.14, y0);
        c.bezierCurveTo(cx - tw * 0.05, y0 - tw * 0.04, cx + tw * 0.05, y0 + tw * 0.04, cx + tw * 0.14, y0);
      }
      c.stroke();
      c.fillStyle = '#1a1a1a';
      c.fillRect(cx - tw * 0.1, ty + tw * 0.42, tw * 0.2, tw * 0.11);
    }
    c.fillStyle = ink;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const l of s.lines) {
      c.font = l.font;
      // The whole line goes to the text engine at once, right to left for Arabic: it joins and
      // shapes the letters itself.
      c.direction = l.rtl ? 'rtl' : 'ltr';
      if (s.spec.style === 'chalk') c.globalAlpha = 0.9;
      c.fillText(l.text, l.x, l.y);
      c.globalAlpha = 1;
    }
    c.restore();
  }
}

/**
 * Characters the browser has no font for among `texts`, and Arabic texts it does not shape.
 *
 * A character is missing when it draws exactly like a character no font has (a private-use
 * code point, drawn as an empty box or nothing), or draws nothing at all. An Arabic text is
 * unshaped when it measures the same as its letters measured one by one: joined letters take
 * their narrower connected forms. Unshaped texts are reported as `unshaped: <text>`.
 */
export function missingGlyphs(texts: readonly string[], c: CanvasRenderingContext2D): string[] {
  const out: string[] = [];
  const size = 32;
  const font = (ch: string): string => `${size}px ${isArabic(ch) ? ARABIC_FONTS : LATIN_FONTS}`;
  const picture = (ch: string): string => {
    c.clearRect(0, 0, size * 2, size * 2);
    c.font = font(ch);
    c.fillStyle = '#000';
    c.textBaseline = 'middle';
    c.direction = isArabic(ch) ? 'rtl' : 'ltr';
    c.textAlign = 'center';
    c.fillText(ch, size, size);
    const d = c.getImageData(0, 0, size * 2, size * 2).data;
    let key = '';
    for (let i = 3; i < d.length; i += 16) key += d[i] > 127 ? '1' : '0';
    return key;
  };
  const none = picture('\uE000');
  const empty = '0'.repeat(none.length);
  const chars = new Set<string>();
  for (const t of texts) for (const ch of t) if (!/\s/.test(ch)) chars.add(ch);
  for (const ch of [...chars].sort()) {
    const p = picture(ch);
    if (p === none || p === empty) out.push(ch);
  }
  for (const t of texts) {
    if (!isArabic(t)) continue;
    const words = t.split(/\s+/).filter((w) => [...w].length > 1 && isArabic(w));
    if (!words.length) continue;
    let alone = 0;
    let joined = 0;
    for (const w of words) {
      c.font = font(w);
      joined += c.measureText(w).width;
      for (const ch of w) alone += c.measureText(ch).width;
    }
    if (Math.abs(alone - joined) < 0.5) out.push(`unshaped: ${t}`);
  }
  return out;
}

/** A sign as an object: its face from the atlas on a backing board, on posts for road signs. */
export interface SignAtlas {
  readonly texture: CanvasTexture;
  readonly layout: AtlasLayout;
  /** The sign's board, face toward -z (toward a viewer standing in front), its bottom edge at y = 0 or on its posts. */
  board(id: string, options?: { posts?: number }): Group;
  /** Characters or texts the browser cannot draw (see `missingGlyphs`). */
  missingGlyphs(): string[];
}

/**
 * One place's atlas, drawn once. Everything made from it (texture, materials, geometry) is
 * registered in `own`; boards share the face material.
 */
export function signAtlas(place: PlaceId | readonly SignSpec[], own: Disposables): SignAtlas {
  const specs = typeof place === 'string' ? SIGNS[place] : place;
  // Without a page to draw on (a place built in a test) the boards are laid out by a rough measure and left blank.
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  const c = canvas?.getContext('2d') ?? null;
  const measure: Measure = (text, font) => {
    if (!c) return text.length * Number(/([\d.]+)px/.exec(font)?.[1] ?? 16) * 0.55;
    c.font = font;
    c.direction = isArabic(text) ? 'rtl' : 'ltr';
    return c.measureText(text).width;
  };
  const laid = layout(specs, measure);
  if (canvas && c) {
    canvas.width = laid.width;
    canvas.height = laid.height;
    draw(c, laid);
  }
  const texture = own.add(new CanvasTexture(canvas as HTMLCanvasElement));
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  const face = own.add(new MeshStandardMaterial({ name: 'sign face', map: texture, roughness: 0.6, metalness: 0 }));
  const back = own.add(new MeshStandardMaterial({ name: 'sign back', color: 0x6d6f70, roughness: 0.7, metalness: 0.3 }));
  const wood = own.add(new MeshStandardMaterial({ name: 'sign wood', color: 0x6b4e32, roughness: 0.9 }));
  const post = own.add(new CylinderGeometry(0.035, 0.035, 1, 8).translate(0, 0.5, 0));
  const byId = new Map(laid.signs.map((s) => [s.spec.id, s]));
  return {
    texture,
    layout: laid,
    board(id, options = {}) {
      const s = byId.get(id);
      if (!s) throw new Error(`No sign "${id}". There are: ${[...byId.keys()].join(', ')}`);
      const { width: w, height: h, style } = s.spec;
      const g = new Group();
      g.name = `sign ${id}`;
      const lift = options.posts ?? 0;
      const plane = own.add(new PlaneGeometry(w, h));
      // Map the plane onto this sign's rectangle of the atlas (canvas y runs down, v up).
      const uv = plane.attributes.uv as Float32BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, (s.x + uv.getX(i) * s.w) / laid.width, 1 - (s.y + (1 - uv.getY(i)) * s.h) / laid.height);
      }
      // The face looks toward -z.
      plane.rotateY(Math.PI).translate(0, lift + h / 2, -0.011);
      const thick = style === 'painted' || style === 'chalk' ? 0.03 : 0.018;
      const box = own.add(new BoxGeometry(w, h, thick).translate(0, lift + h / 2, thick / 2 - 0.01));
      const faceMesh = new Mesh(plane, face);
      const backMesh = new Mesh(box, style === 'painted' || style === 'chalk' ? wood : back);
      for (const m of [faceMesh, backMesh]) { m.castShadow = true; m.receiveShadow = true; g.add(m); }
      if (lift > 0) {
        const xs = w > 1.2 ? [-w * 0.35, w * 0.35] : [0];
        for (const x of xs) {
          const p = new Mesh(post, back);
          p.scale.set(1, lift + h * 0.9, 1);
          p.position.set(x, 0, 0.03);
          p.castShadow = true;
          g.add(p);
        }
      }
      return g;
    },
    missingGlyphs: () => {
      // A small canvas of its own: drawing the test letters on the atlas would spoil it.
      if (typeof document === 'undefined') return [];
      const probe = document.createElement('canvas');
      probe.width = probe.height = 64;
      return missingGlyphs(specs.flatMap((s) => s.lines.map((l) => l.text)), probe.getContext('2d', { willReadFrequently: true })!);
    },
  };
}
