import { Color, TextureSource, type BufferGeometry, type ColorRepresentation, type Material, type MeshStandardMaterial, type SkinnedMesh } from 'three';
import type { Body, Skin } from './clothing';
import type { Disposables } from './dispose';

/*
 * Repainting what a body already wears. The shipped bodies are dressed by their modellers
 * (a real headscarf and tunic, real jackets, a real robe), and a well-made outfit in another
 * colour beats any garment made in code. So crowds and most named people are these bodies with
 * their colour maps repainted by zone: the islands of the texture that belong to the chest,
 * the sleeves, the legs or the shoes. Light and shade, seams and folds are kept; only the dye
 * changes. No geometry and no draw call is added: a repainted body costs what a plain one does.
 */

/** A part of the body's texture, by the bones its island belongs to. */
export type Zone = 'torso' | 'arm' | 'leg' | 'foot' | 'hand' | 'head';

export interface Paint {
  /** Which texture: the body's (default) or the head's (hair, a modelled headscarf). */
  part?: 'body' | 'head';
  /** Which zones of it; all when left out. */
  on?: readonly Zone[];
  to: ColorRepresentation;
  /** Leave skin as it is: for short sleeves and open necks. */
  skin?: boolean;
  /** Only near-white cloth (a modelled headscarf, a robe) or only what is not near-white. */
  only?: 'white' | 'not-white';
  /** How much of the cloth's own light and shade is kept, 0..1 (default 0.9). */
  contrast?: number;
}

const FACE = /Eye|Jaw|Tongue|Teeth|Lip|Lid|Brow|Cheek|Nose/i;

/** Is this texel skin? Warm, moderately saturated, red over green over blue. */
export function skinTone(r: number, g: number, b: number): boolean {
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  if (hi < 45 || !(r >= g && g >= b)) return false;
  const sat = (hi - lo) / hi;
  const hue = (60 * (g - b)) / Math.max(hi - lo, 1);
  return sat > 0.16 && sat < (hi < 150 ? 0.8 : 0.62) && hue > 6 && hue < 34;
}

const whiteness = (r: number, g: number, b: number): number => {
  const lo = Math.min(r, g, b);
  const hi = Math.max(r, g, b);
  const t = Math.min(Math.max((lo - 55) / 40, 0), 1);
  const s = Math.min(Math.max((hi - lo - 26) / 24, 0), 1);
  return t * t * (3 - 2 * t) * (1 - s);
};

/** The islands of a skin's texture: per original vertex, the zone of the island it is in. */
function zones(b: Body, skin: Skin): Zone[] {
  const g = skin.geo;
  const n = g.attributes.position.count;
  const index = g.index ? (g.index.array as ArrayLike<number>) : Array.from({ length: n }, (_, i) => i);
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let t = 0; t < index.length; t += 3) { const a = find(index[t]); parent[find(index[t + 1])] = a; parent[find(index[t + 2])] = a; }
  const votes = new Map<number, Map<Zone, number>>();
  const tops = new Map<number, number>();
  const hips = b.at('Bip01_Pelvis').z;
  const zoneOf = (v: number): Zone => b.group(skin.dom[skin.weld[v]]).replace(/[LR]$/, '') as Zone;
  for (let t = 0; t < index.length; t += 3) {
    const root = find(index[t]);
    const m = votes.get(root) ?? new Map<Zone, number>();
    for (let k = 0; k < 3; k++) { const z = zoneOf(index[t + k]); m.set(z, (m.get(z) ?? 0) + 1); tops.set(root, Math.max(tops.get(root) ?? -Infinity, skin.pos[skin.weld[index[t + k]] * 3 + 2])); }
    votes.set(root, m);
  }
  const winner = new Map<number, Zone>();
  for (const [root, m] of votes) {
    const zone = [...m].sort((x, y) => y[1] - x[1])[0][0];
    // A long tunic or a dress hangs mostly from the legs' bones, but it is a top: it reaches well above the hips.
    winner.set(root, zone === 'leg' && (tops.get(root) ?? 0) > hips + 0.2 ? 'torso' : zone);
  }
  return Array.from({ length: n }, (_, i) => winner.get(find(i)) ?? 'torso');
}

/**
 * What one burst of painting reads and draws once: a picture's own pixels by the picture, a skin's
 * zone masks by the skin. Megabytes each, so whoever holds it empties it when the burst is over
 * (`Wardrobe` does, on the next turn of the event loop).
 */
export type PaintWork = Map<object, unknown>;

/**
 * Repaint a person's textures. Returns what puts the original materials back. Materials are
 * cached per body and paint list in `cache`, so a crowd shares them; all are registered in `own`.
 * Without a DOM (tests) nothing is painted.
 */
export function paintBody(meshes: readonly { mesh: SkinnedMesh; part: 'body' | 'head' | 'hair'; geometry: BufferGeometry }[], b: Body, name: string, paints: readonly Paint[], own: Disposables, cache: Map<string, Material>, work: PaintWork = new Map()): () => void {
  if (typeof document === 'undefined' || !paints.length) return () => {};
  const undo: [SkinnedMesh, Material][] = [];
  for (const part of ['body', 'head'] as const) {
    const list = paints.filter((p) => (p.part ?? 'body') === part);
    if (!list.length) continue;
    for (const skin of part === 'body' ? b.body : b.head) {
      const mesh = meshes.find((m) => m.geometry === skin.geo)?.mesh;
      if (!mesh) continue;
      const m = mesh.material as MeshStandardMaterial;
      const img = m.map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
      if (!img?.width) continue;
      const key = `${name}|${part}|${skin.mesh.name}|${JSON.stringify(list)}`;
      let made = cache.get(key);
      if (!made) {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const c = canvas.getContext('2d', { willReadFrequently: true })!;
        // The picture's own pixels are read once for all the colourways painted from it in one go.
        let from = work.get(img) as Uint8ClampedArray | undefined;
        if (!from) {
          c.drawImage(img, 0, 0);
          from = c.getImageData(0, 0, canvas.width, canvas.height).data;
          work.set(img, from);
        }
        const data = new ImageData(new Uint8ClampedArray(from), canvas.width, canvas.height);
        let masks = work.get(skin.geo) as Map<string, { on: Uint8ClampedArray; onHand: Uint8ClampedArray | null }> | undefined;
        if (!masks) work.set(skin.geo, masks = new Map());
        let zoned: Zone[] | null = null;
        const uv = skin.geo.attributes.uv;
        const g = skin.geo;
        const index = g.index ? (g.index.array as ArrayLike<number>) : Array.from({ length: g.attributes.position.count }, (_, i) => i);
        for (const p of list) {
          const flip = m.map!.flipY;
          // A hand is told by its own bones, not by its island: on some bodies the hand is drawn on the sleeve's
          // island, and a sleeve's dye then ran down over the fingers. Unless hands are asked for by name, the
          // skin of a hand stays skin (a cuff that moves with the hand is cloth, and is dyed with its sleeve).
          const spare = part === 'body' && p.on !== undefined && !p.on.includes('hand');
          // The zones asked for, drawn as a mask over the texture: the same for every colour put on the same zones.
          const maskKey = `${part}|${canvas.width}x${canvas.height}|${flip ? 1 : 0}|${p.on ? p.on.join(',') : '*'}`;
          let drawn = masks.get(maskKey);
          if (!drawn) {
          const zone = zoned ??= zones(b, skin);
          const mask = document.createElement('canvas');
          mask.width = canvas.width;
          mask.height = canvas.height;
          const k = mask.getContext('2d', { willReadFrequently: true })!;
          k.fillStyle = k.strokeStyle = '#fff';
          k.lineWidth = 2;
          k.beginPath();
          const hands = spare ? document.createElement('canvas') : null;
          const h = hands?.getContext('2d', { willReadFrequently: true }) ?? null;
          if (hands && h) { hands.width = mask.width; hands.height = mask.height; h.fillStyle = h.strokeStyle = '#fff'; h.lineWidth = 2; h.beginPath(); }
          for (let t = 0; t < index.length; t += 3) {
            if (p.on && !p.on.includes(zone[index[t]])) continue;
            const hand = h !== null && [0, 1, 2].some((e) => b.group(skin.dom[skin.weld[index[t + e]]]).startsWith('hand'));
            // Eyes and teeth are white too, and stay as they are.
            if (part === 'head' && [0, 1, 2].some((e) => FACE.test(b.skeleton.bones[skin.dom[skin.weld[index[t + e]]]]?.name ?? ''))) continue;
            for (let e = 0; e < 3; e++) {
              const v = uv.getY(index[t + e]);
              const [x, y] = [uv.getX(index[t + e]) * mask.width, (flip ? 1 - v : v) * mask.height];
              if (e) k.lineTo(x, y); else k.moveTo(x, y);
              if (hand) { if (e) h.lineTo(x, y); else h.moveTo(x, y); }
            }
            k.closePath();
            if (hand) h.closePath();
          }
          k.fill();
          k.stroke();
          h?.fill();
          h?.stroke();
          drawn = { on: k.getImageData(0, 0, mask.width, mask.height).data, onHand: h?.getImageData(0, 0, mask.width, mask.height).data ?? null };
          masks.set(maskKey, drawn);
          }
          const { on, onHand } = drawn;
          const d = data.data;
          const amount = new Float32Array(d.length / 4);
          let sum = 0;
          let weight = 0;
          for (let i = 0; i < d.length; i += 4) {
            if (on[i + 3] < 128) continue;
            const [r, gg, bb] = [d[i], d[i + 1], d[i + 2]];
            if ((p.skin || (onHand !== null && onHand[i + 3] >= 128)) && skinTone(r, gg, bb)) continue;
            const w = p.only === 'white' ? whiteness(r, gg, bb) : p.only === 'not-white' ? 1 - whiteness(r, gg, bb) : 1;
            if (w <= 0) continue;
            amount[i / 4] = w;
            sum += (r * 0.3 + gg * 0.59 + bb * 0.11) * w;
            weight += w;
          }
          const mean = weight ? sum / weight : 128;
          const to = new Color(p.to);
          const [tr, tg, tb] = [to.r, to.g, to.b].map((x) => Math.pow(x, 1 / 2.2) * 255);
          const contrast = p.contrast ?? 0.9;
          for (let i = 0; i < d.length; i += 4) {
            const w = amount[i / 4];
            if (w <= 0) continue;
            const light = Math.min(Math.max(1 + ((d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / mean - 1) * contrast, 0.2), 2.2);
            d[i] += (Math.min(255, tr * light) - d[i]) * w;
            d[i + 1] += (Math.min(255, tg * light) - d[i + 1]) * w;
            d[i + 2] += (Math.min(255, tb * light) - d[i + 2]) * w;
          }
        }
        c.putImageData(data, 0, 0);
        // A clone shares its picture with the original: give this one a source of its own, or the cached body is repainted too.
        const map = m.map!.clone();
        map.source = new TextureSource(canvas);
        map.needsUpdate = true;
        const mine = m.clone();
        mine.onBeforeCompile = m.onBeforeCompile;
        mine.customProgramCacheKey = m.customProgramCacheKey;
        mine.map = own.add(map);
        made = own.add(mine);
        cache.set(key, made);
      }
      undo.push([mesh, m]);
      mesh.material = made;
    }
  }
  return () => { for (const [mesh, m] of undo) mesh.material = m; };
}
