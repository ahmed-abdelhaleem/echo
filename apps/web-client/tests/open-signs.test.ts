import { describe, expect, it } from 'vitest';
import { draw, isArabic, layout, missingGlyphs, SIGNS, STRINGS, type Measure, type PlaceId } from '../src/open/signs';

// No canvas in node: a measure that gives every character a fixed advance per pixel of size,
// Arabic a little narrower when joined (as a shaping engine makes it).
const measure: Measure = (text, font) => {
  const px = Number(/(\d+)px/.exec(font)![1]);
  return [...text].length * px * (isArabic(text) ? 0.45 : 0.55);
};

const PLACES: PlaceId[] = ['redsea', 'siwa', 'stockholm'];
const onSigns = (place?: PlaceId): string[] => (place ? SIGNS[place] : PLACES.flatMap((p) => SIGNS[p])).flatMap((s) => s.lines.map((l) => l.text));

describe('signs', () => {
  it('carry every Arabic string of design section 4 that is written on a board', () => {
    const all = onSigns();
    for (const t of STRINGS.arabic) {
      if ((STRINGS.spoken as readonly string[]).includes(t)) continue;
      expect(all, t).toContain(t);
    }
  });

  it('carry the shop and street signs of egypt.md A9 in Marsa Sadaf, and the B9 signs in Siwa', () => {
    for (const t of STRINGS.shops) expect(onSigns('redsea'), t).toContain(t);
    for (const t of ['سيوة', 'قلعة شالي', 'السوق', 'تمور سيوة', 'زيت زيتون', 'عين كليوباترا', 'بحيرة الملح', 'مرسى مطروح 300 كم', 'ممنوع السباحة – منطقة عمل']) expect(onSigns('siwa'), t).toContain(t);
  });

  it('carry the Swedish sign words in Stockholm and nothing in Arabic there', () => {
    for (const t of STRINGS.swedish) expect(onSigns('stockholm'), t).toContain(t);
    expect(onSigns('stockholm').some(isArabic)).toBe(false);
  });

  it('never name Hurghada: Marsa Sadaf is invented', () => {
    expect(onSigns().some((t) => t.includes('الغردقة'))).toBe(false);
  });

  it('tell Arabic from Latin', () => {
    expect(isArabic('سيوة')).toBe(true);
    expect(isArabic('مرسى مطروح 300 كم')).toBe(true);
    expect(isArabic('Skärgårdsbåtar')).toBe(false);
  });

  for (const place of PLACES) {
    it(`${place}: every sign has its own place on one atlas, and every line fits its face`, () => {
      const laid = layout(SIGNS[place], measure);
      expect(laid.signs.length).toBe(SIGNS[place].length);
      expect(laid.width).toBe(2048);
      expect(laid.height).toBeLessThanOrEqual(2048);
      expect(Math.log2(laid.height) % 1).toBe(0);
      for (const a of laid.signs) {
        expect(a.x + a.w).toBeLessThanOrEqual(laid.width);
        expect(a.y + a.h).toBeLessThanOrEqual(laid.height);
        for (const b of laid.signs) {
          if (a === b) continue;
          const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
          expect(apart, `${a.spec.id} overlaps ${b.spec.id}`).toBe(true);
        }
        for (const l of a.lines) {
          expect(l.width, `${a.spec.id}: ${l.text}`).toBeLessThanOrEqual(a.w - a.frame * 4);
          expect(l.y - l.px / 2).toBeGreaterThanOrEqual(0);
          expect(l.y + l.px / 2).toBeLessThanOrEqual(a.h);
          expect(l.rtl).toBe(isArabic(l.text));
          // Readable: at least 12 px on the atlas (6 cm letters at 200 px per metre).
          expect(l.px, `${a.spec.id}: ${l.text}`).toBeGreaterThanOrEqual(12);
          if (l.rtl) expect(l.font).toContain("'Geeza Pro', 'Noto Naskh Arabic', 'Segoe UI', Tahoma, Arial, sans-serif");
        }
      }
    });
  }

  it('break a long rule in two at its dash rather than shrink it away', () => {
    const laid = layout(SIGNS.siwa, measure);
    const rule = laid.signs.find((s) => s.spec.id === 'no-swimming')!;
    expect(rule.lines.map((l) => l.text)).toEqual(['ممنوع السباحة', 'منطقة عمل']);
  });

  it('lay out the same way every time', () => {
    expect(JSON.stringify(layout(SIGNS.redsea, measure))).toBe(JSON.stringify(layout(SIGNS.redsea, measure)));
  });

  it('draw each Arabic line whole, right to left, never letter by letter', () => {
    const calls: { text: string; direction: string }[] = [];
    const c = {
      direction: 'ltr', font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, textAlign: '', textBaseline: '', globalAlpha: 1,
      clearRect() {}, fillRect() {}, strokeRect() {}, save() {}, restore() {}, translate() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {}, bezierCurveTo() {},
      fillText(text: string) { calls.push({ text, direction: this.direction }); },
    };
    draw(c as unknown as CanvasRenderingContext2D, layout(SIGNS.siwa, measure));
    const arabic = calls.filter((k) => isArabic(k.text));
    expect(arabic.length).toBeGreaterThan(8);
    expect(arabic.every((k) => k.direction === 'rtl' && [...k.text].length > 1)).toBe(true);
    expect(calls.filter((k) => !isArabic(k.text)).every((k) => k.direction === 'ltr')).toBe(true);
  });

  it('missingGlyphs reports characters drawn as the no-font box, and Arabic left unshaped', () => {
    // A fake canvas whose "font" has Latin letters and one Arabic word's letters, unjoined.
    let drawn = '';
    const known = new Set([...'abc', ...'سيوة']);
    const c = {
      font: '', fillStyle: '', textBaseline: '', direction: '', textAlign: '',
      clearRect() { drawn = ''; },
      fillText(t: string) { drawn = t; },
      measureText(t: string) { return { width: [...t].length * 10 }; },
      getImageData(_x: number, _y: number, w: number, h: number) {
        const d = new Uint8ClampedArray(w * h * 4);
        // Known letters draw a pattern of their own; unknown ones the same box as U+E000.
        const seed = known.has(drawn) ? drawn.codePointAt(0)! : 0xe000;
        for (let i = 3; i < d.length; i += 16) d[i] = (i * seed) % 7 < 3 ? 255 : 0;
        return { data: d };
      },
    };
    const out = missingGlyphs(['abc', 'سيوة', 'abx'], c as unknown as CanvasRenderingContext2D);
    expect(out).toContain('x');
    expect(out).not.toContain('a');
    // Measured the same joined as letter by letter: the engine did not shape it.
    expect(out).toContain('unshaped: سيوة');
  });
});
