import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InputReader, type Action } from '../src/play/input';

type Listener = (e: Record<string, unknown>) => void;
const g = globalThis as Record<string, unknown>;

/** Just enough of window, document and a canvas for the reader to listen to. */
function target(): { on: Record<string, Listener[]>; addEventListener: (t: string, f: Listener) => void; fire: (t: string, e?: Record<string, unknown>) => void } {
  const on: Record<string, Listener[]> = {};
  return {
    on,
    addEventListener: (t, f) => { (on[t] ??= []).push(f); },
    fire: (t, e = {}) => { for (const f of on[t] ?? []) f({ preventDefault() {}, ...e }); },
  };
}

let win: ReturnType<typeof target>;
let doc: ReturnType<typeof target> & { pointerLockElement: unknown; hidden: boolean; exitPointerLock: () => void };
let surface: ReturnType<typeof target> & { setPointerCapture: () => void; requestPointerLock: () => Promise<void> };
let pad: { connected: boolean; axes: number[]; buttons: { pressed: boolean; value: number }[] } | null;
let actions: Action[];
let reader: InputReader;

const body = { closest: () => null };
const key = (type: 'keydown' | 'keyup', code: string, repeat = false, on: unknown = body): void => win.fire(type, { code, repeat, target: on });

beforeEach(() => {
  win = target();
  doc = Object.assign(target(), { pointerLockElement: null as unknown, hidden: false, exitPointerLock: () => { doc.pointerLockElement = null; doc.fire('pointerlockchange'); } });
  surface = Object.assign(target(), { setPointerCapture: () => {}, requestPointerLock: () => Promise.resolve() });
  pad = null;
  g.addEventListener = win.addEventListener;
  g.document = doc;
  g.innerWidth = 1000;
  Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [pad] });
  actions = [];
  const part = (): HTMLElement => ({ style: {}, classList: { add() {}, remove() {} } }) as unknown as HTMLElement;
  reader = new InputReader(surface as unknown as HTMLElement, { base: part(), knob: part() });
  reader.onAction = (a) => actions.push(a);
});

afterEach(() => {
  delete g.addEventListener;
  delete g.document;
  delete g.innerWidth;
});

describe('keyboard', () => {
  it('walks with WASD and stops on key up', () => {
    key('keydown', 'KeyW');
    key('keydown', 'KeyD');
    const a = reader.read(1 / 60);
    expect(a.moveY).toBeCloseTo(Math.SQRT1_2);
    expect(a.moveX).toBeCloseTo(Math.SQRT1_2);
    key('keyup', 'KeyW');
    key('keyup', 'KeyD');
    expect(reader.read(1 / 60).moveY).toBe(0);
  });

  it('maps E, Enter, Space, F, P and Escape to actions once per press', () => {
    for (const code of ['KeyE', 'Enter', 'Space', 'KeyF', 'KeyP', 'Escape']) key('keydown', code);
    key('keydown', 'KeyE', true);
    expect(actions).toEqual(['interact', 'interact', 'interact', 'keep', 'pause', 'pause']);
  });

  it('repeats arrows for menus, and turns the view while held', () => {
    key('keydown', 'ArrowDown');
    key('keydown', 'ArrowDown', true);
    expect(actions).toEqual(['down', 'down']);
    key('keydown', 'ArrowRight');
    expect(reader.read(0.5).lookX).toBeGreaterThan(0.5);
  });

  it('lets go of every key when the window loses focus or the tab hides', () => {
    key('keydown', 'KeyW');
    win.fire('blur');
    expect(reader.read(1 / 60).moveY).toBe(0);
    key('keydown', 'KeyS');
    doc.hidden = true;
    doc.fire('visibilitychange');
    expect(reader.read(1 / 60).moveY).toBe(0);
  });

  it('leaves Enter and Space on a focused button to the button', () => {
    const button = { closest: (s: string) => (s === 'button' ? {} : null) };
    key('keydown', 'Enter', false, button);
    key('keydown', 'Space', false, button);
    expect(actions).toEqual([]);
  });

  it('walks the menu with arrows from a setting instead of getting stuck in it', () => {
    const field = { closest: () => ({ type: 'range' }) };
    const slider = { closest: (s: string) => (s.startsWith('input') ? { closest: field.closest } : null) };
    let kept = 0;
    for (const code of ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'Enter']) win.fire('keydown', { code, repeat: false, target: slider, preventDefault: () => { kept++; } });
    expect(actions).toEqual(['down', 'up', 'left', 'confirm']);
    expect(kept).toBe(4);
  });

  it('takes the cursor only while looking around is allowed', () => {
    let asked = 0;
    surface.requestPointerLock = () => { asked++; return Promise.resolve(); };
    const press = { pointerType: 'mouse', button: 0, pointerId: 1, clientX: 5, clientY: 5 };
    reader.canLook = () => false;
    surface.fire('pointerdown', press);
    expect(asked).toBe(0);
    reader.canLook = () => true;
    surface.fire('pointerdown', press);
    expect(asked).toBe(1);
  });

  it('lets Escape out of a slider but not out of an open list', () => {
    const slider = { closest: (s: string) => (s.startsWith('input') ? { closest: () => null } : null) };
    const list = { closest: () => ({ closest: () => null }) };
    key('keydown', 'KeyW', false, slider);
    key('keydown', 'Escape', false, slider);
    key('keydown', 'Escape', false, list);
    expect(actions).toEqual(['pause']);
    expect(reader.read(1 / 60).moveY).toBe(0);
  });
});

describe('pointer lock', () => {
  it('reports a lock the browser took away, and swallows the Escape that did it', () => {
    let lost = 0;
    reader.onLockLost = () => lost++;
    doc.pointerLockElement = surface;
    doc.fire('pointerlockchange');
    doc.pointerLockElement = null;
    doc.fire('pointerlockchange');
    key('keydown', 'Escape');
    expect(lost).toBe(1);
    expect(actions).toEqual([]);
    key('keydown', 'Escape');
    expect(actions).toEqual(['pause']);
  });

  it('does not report a lock the game let go of itself', () => {
    let lost = 0;
    reader.onLockLost = () => lost++;
    doc.pointerLockElement = surface;
    doc.fire('pointerlockchange');
    reader.release();
    expect(lost).toBe(0);
  });

  it('ignores the jump some browsers send as the lock starts', () => {
    doc.pointerLockElement = surface;
    surface.fire('pointermove', { pointerId: 1, pointerType: 'mouse', movementX: 900, movementY: 0, clientX: 0, clientY: 0 });
    expect(reader.read(1 / 60).lookX).toBe(0);
    surface.fire('pointermove', { pointerId: 1, pointerType: 'mouse', movementX: 40, movementY: 0, clientX: 0, clientY: 0 });
    expect(reader.read(1 / 60).lookX).toBeGreaterThan(0);
  });
});

describe('touch', () => {
  it('walks with the left thumb and looks with the right at the same time', () => {
    surface.fire('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 600 });
    surface.fire('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 800, clientY: 300 });
    surface.fire('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 540 });
    surface.fire('pointermove', { pointerId: 2, pointerType: 'touch', clientX: 860, clientY: 300 });
    const a = reader.read(1 / 60);
    expect(a.moveY).toBeGreaterThan(0.9);
    expect(a.lookX).toBeGreaterThan(0.2);
    surface.fire('pointerup', { pointerId: 1 });
    expect(reader.read(1 / 60).moveY).toBe(0);
  });

  it('does not creep with a resting thumb', () => {
    surface.fire('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: 100, clientY: 600 });
    surface.fire('pointermove', { pointerId: 1, pointerType: 'touch', clientX: 103, clientY: 597 });
    expect(reader.read(1 / 60).moveY).toBe(0);
  });
});

describe('gamepad', () => {
  const button = (pressed: boolean): { pressed: boolean; value: number } => ({ pressed, value: pressed ? 1 : 0 });
  const make = (): NonNullable<typeof pad> => ({ connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => button(false)) });

  it('sends each button once per press, menus included', () => {
    pad = make();
    for (const i of [0, 1, 3, 9, 12, 13]) pad.buttons[i] = button(true);
    reader.poll(1 / 60);
    reader.poll(1 / 60);
    expect(actions).toEqual(['confirm', 'back', 'keep', 'pause', 'up', 'down']);
    pad.buttons[0] = button(false);
    reader.poll(1 / 60);
    pad.buttons[0] = button(true);
    reader.poll(1 / 60);
    expect(actions.at(-1)).toBe('confirm');
  });

  it('turns a held stick into repeated menu steps', () => {
    pad = make();
    pad.axes[1] = 0.9;
    for (let i = 0; i < 60; i++) reader.poll(1 / 60);
    expect(actions.filter((a) => a === 'down').length).toBeGreaterThanOrEqual(4);
    expect(actions.filter((a) => a === 'down').length).toBeLessThanOrEqual(6);
  });

  it('walks with the left stick past a dead zone, and the trigger hurries', () => {
    pad = make();
    pad.axes[1] = -0.1;
    expect(reader.read(1 / 60).moveY).toBe(0);
    pad.axes[1] = -1;
    pad.buttons[7] = button(true);
    const a = reader.read(1 / 60);
    expect(a.moveY).toBeCloseTo(1);
    expect(a.hurry).toBe(true);
  });

  it('survives a browser that will not list pads', () => {
    Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => { throw new Error('SecurityError'); } });
    expect(() => { reader.poll(1 / 60); reader.read(1 / 60); }).not.toThrow();
  });
});
