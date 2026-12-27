export type Quality = 'low' | 'medium' | 'high';

/** Most pixels to draw per frame, in millions. The cost of a frame is mainly its pixels. */
const PIXELS: Record<Quality, number> = { low: 0.8, medium: 1.4, high: 2.6 };

/** As sharp as the screen allows without drawing more than the quality level can afford. */
export function pixelRatio(quality: Quality, width: number, height: number, device: number): number {
  return Math.min(device, quality === 'low' ? 1 : 2, Math.sqrt((PIXELS[quality] * 1e6) / Math.max(width * height, 1)));
}
