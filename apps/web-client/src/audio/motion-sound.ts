import type { MotionEvent, MotionListener } from '../motion/types';

/** The one-shot each motion event plays: swimming (`swim.listen`) and skating (the skate's `listen`). */
export const MOTION_SHOTS: Record<MotionEvent, string> = {
  stroke: 'stroke', kick: 'swim-kick', breath: 'breath', roll: 'roll',
  push: 'blade-push', scrape: 'blade-stop', fall: 'ice-knock', up: 'blade-up',
};

/**
 * Let a motion be heard: each event plays its one-shot at the body. For a place builder:
 * `b.own.add({ dispose: hearMotion(swims.swim, c.sound, () => body.position) })`, or keep the
 * returned function and call it in `reset`. Weak events (strength under `quiet`) are skipped.
 */
export function hearMotion<P>(
  source: { listen(fn: MotionListener): () => void },
  play: (name: string, at?: P) => void,
  where: () => P,
  quiet = 0,
): () => void {
  return source.listen((event: MotionEvent, strength: number) => {
    if (strength < quiet) return;
    play(MOTION_SHOTS[event], where());
  });
}
