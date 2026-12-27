import { Vector3 } from 'three';
import type { Cast } from '../places/place';
import type { InputReader } from '../play/input';
import type { Stage } from '../render/stage';
import type { Kit } from '../world/kit';
import { Owned, type Disposables } from './dispose';

/**
 * Developer labs: a page per system, so its builder can look at it and time it alone.
 *
 * `/?lab=<name>` (dev builds only) loads `src/labs/<name>.ts` and calls its default export
 * instead of starting the game. Everything after `lab=` in the address is the lab's own:
 * read it from `params`. A lab shows a scene with `stage.show(…)`, returns what should run
 * each frame, and is drawn with the game's own picture (shadows, ambient occlusion, bloom),
 * so a time measured here is a time in the game. `tools/fps.mjs --lab=<name>` times it.
 */
export interface LabContext {
  stage: Stage;
  kit: Kit;
  cast: Cast;
  input: InputReader;
  /** The page's query string: `?lab=water&mode=still` gives `params.get('mode') === 'still'`. */
  params: URLSearchParams;
  /** Register render targets, listeners and the like here, as a place does. */
  own: Disposables;
}

export interface Lab {
  /** Every frame, before the picture is drawn. `now` is seconds since the lab began, in fixed steps when a tool drives it. */
  update?(dt: number, now: number): void;
  /** Numbers of the lab's own to print beside the frame time (milliseconds spent in a step, instances drawn). */
  stats?(): Record<string, number>;
}

/** The default export of every file in `src/labs/`. */
export type LabStart = (c: LabContext) => Promise<Lab | void> | Lab | void;

/** What the page offers tools while a lab runs: `window.lab`. */
export interface LabPage {
  name: string;
  stage: Stage;
  /** Run this many frames by hand, drawing each one if asked; real-time frames stop from the first call. */
  step(frames: number, dt?: number, draw?: boolean): Promise<void>;
  stats(): Record<string, number>;
  /** Frees what the lab registered in `own`. */
  dispose(): void;
}

/** The labs there are, by file name. Each is fetched only when asked for, and none is part of a production build. */
const LABS = import.meta.env.DEV ? import.meta.glob<{ default: LabStart }>('../labs/*.ts') : {};

export const labNames = (): string[] => Object.keys(LABS).map((p) => p.slice(p.lastIndexOf('/') + 1, -3)).sort();

/** Start a lab in place of the game. Throws, naming the labs that exist, when there is none of that name. */
export async function runLab(name: string, c: Omit<LabContext, 'params' | 'own'>): Promise<LabPage> {
  const load = LABS[`../labs/${name}.ts`];
  if (!load) throw new Error(`No lab "${name}". There ${labNames().length === 1 ? 'is' : 'are'}: ${labNames().join(', ') || 'none'}`);
  const own = new Owned();
  const lab = (await (await load()).default({ ...c, params: new URLSearchParams(location.search), own })) ?? {};
  let now = 0;
  let manual = false;
  const frame = (dt: number, draw: boolean): void => {
    now += dt;
    c.input.poll(dt);
    lab.update?.(dt, now);
    if (draw) c.stage.render(dt);
  };
  // The first frame only sets the clock. A frame's time is when the browser began the frame, which
  // can be half a second before `performance.now()` said so here (a page opened behind another, a
  // long build inside one frame): measured from that, the first step was -0.5 s, and a body's
  // springs run backwards throw its hips metres off its feet.
  let last: number | null = null;
  const tick = (t: number): void => {
    const dt = frameStep(t, last);
    last = t;
    if (!manual) frame(dt, true);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return {
    name, stage: c.stage,
    step: async (frames, dt = 1 / 60, draw = true) => {
      manual = true;
      for (let i = 0; i < frames; i++) { frame(dt, draw); for (let k = 0; k < 8; k++) await Promise.resolve(); }
    },
    stats: () => lab.stats?.() ?? {},
    dispose: () => own.dispose(),
  };
}

/** Seconds to step for a frame that began at `t` ms after one at `last` ms: never back in time, never a jump; nothing on the first. */
export const frameStep = (t: number, last: number | null): number => (last === null ? 0 : Math.min(Math.max((t - last) / 1000, 0), 1 / 15));

/**
 * A camera to look round a lab with: W A S D fly, Shift is faster, the mouse or the arrow
 * keys turn. `?eye=x,y,z&at=x,y,z` in the address starts it somewhere else, so a tool can
 * take the same picture every time. Call the result every frame.
 */
export function labCamera(c: Pick<LabContext, 'stage' | 'input' | 'params'>, eye: [number, number, number] = [0, 3, -10], at: [number, number, number] = [0, 1, 0]): (dt: number) => void {
  const numbers = (key: string, fallback: [number, number, number]): [number, number, number] => {
    const v = (c.params.get(key) ?? '').split(',').map(Number);
    return v.length === 3 && v.every(Number.isFinite) ? [v[0], v[1], v[2]] : fallback;
  };
  const camera = c.stage.camera;
  const from = new Vector3(...numbers('eye', eye));
  const to = new Vector3(...numbers('at', at)).sub(from);
  let yaw = Math.atan2(to.x, to.z);
  let pitch = Math.atan2(to.y, Math.hypot(to.x, to.z));
  const look = new Vector3();
  return (dt) => {
    const i = c.input.read(dt);
    yaw -= i.lookX;
    pitch = Math.min(Math.max(pitch - i.lookY, -1.5), 1.5);
    const speed = (i.hurry ? 24 : 6) * dt;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    from.x += (sin * i.moveY - cos * i.moveX) * speed * Math.cos(pitch);
    from.z += (cos * i.moveY + sin * i.moveX) * speed * Math.cos(pitch);
    from.y += Math.sin(pitch) * i.moveY * speed;
    camera.position.copy(from);
    camera.lookAt(look.set(from.x + sin * Math.cos(pitch), from.y + Math.sin(pitch), from.z + cos * Math.cos(pitch)));
  };
}
