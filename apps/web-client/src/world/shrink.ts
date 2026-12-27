import type { Texture } from 'three';

/**
 * Replace a loaded texture's picture by one `by` times smaller each way.
 *
 * The new open places hold four to five times the texture memory they may (see
 * docs/journeys/api.md, section 7): nearly all of it bodies' pictures at 1024 x 1024 that are
 * seen from four metres and more, and normal maps as large as the colour beside them. This
 * makes the picture itself smaller, so both the card and the page hold less; the original is
 * let go of. The browser filters it down (an average of each block), alpha is not multiplied in
 * (hair cards keep their colour where they are clear), and the picture is turned the right way
 * up here, since a bitmap is not turned on upload: `flipY` is false afterwards.
 *
 * Does nothing without a DOM (tests) or for a picture already at or under `floor` pixels.
 */
export async function shrink(t: Texture, by: number, floor = 64): Promise<void> {
  const img = t.image as (ImageBitmapSource & { width?: number; height?: number }) | null | undefined;
  if (!img?.width || !img.height || by <= 1 || typeof createImageBitmap !== 'function') return;
  if (Math.max(img.width, img.height) <= floor) return;
  const w = Math.max(1, Math.round(img.width / by));
  const h = Math.max(1, Math.round(img.height / by));
  const options: ImageBitmapOptions = {
    resizeWidth: w, resizeHeight: h, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none',
    imageOrientation: t.flipY ? 'flipY' : 'from-image',
  };
  const small = await fromFile(img, options) ?? await createImageBitmap(img, options);
  t.image = small;
  t.flipY = false;
  t.needsUpdate = true;
}

/**
 * The same small picture made from the file's bytes rather than from the `<img>`. From an
 * `<img>` the browser decodes and scales on the main thread while the call is made (10 ms a
 * picture of 1024 x 1024, over a second for a place's hundred); from a blob it does both on
 * another thread, and the pixels are the same to the last bit (measured). The bytes come out of
 * the browser's cache, where the `<img>` has just put them; null when there is no file to ask
 * for or anything goes wrong, and the caller does it the old way.
 */
async function fromFile(img: object, options: ImageBitmapOptions): Promise<ImageBitmap | null> {
  const src = (img as { currentSrc?: string; src?: string }).currentSrc || (img as { src?: string }).src;
  if (!src || typeof fetch !== 'function' || src.startsWith('data:') || src.startsWith('blob:')) return null;
  try {
    const got = await fetch(src, { cache: 'force-cache' });
    if (!got.ok) return null;
    return await createImageBitmap(await got.blob(), options);
  } catch {
    return null;
  }
}

/** How much smaller each kind of picture is for a place that is short of memory. */
export interface Lean {
  /** Colour and opacity. */
  colour: number;
  /** Normal maps: they carry less than the colour beside them and are sampled through lighting. */
  normal: number;
  /** A surface's other maps (occlusion and roughness in one picture); 1 when left out. */
  other?: number;
  /** Every picture of a model from the kit (a chair, a stove); 1 when left out. */
  props?: number;
}
