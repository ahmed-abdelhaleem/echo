/**
 * Raw keys for the things to do. The game's own input only knows E and F as prompts; a
 * picture framed with the arrow keys or a stone thrown with good timing needs to know when
 * a key went down and when it came up.
 */
export interface Keys {
  held(code: string): boolean;
  /** True once for each time the key went down. */
  pressed(code: string): boolean;
  /** True once for each time the key came up. */
  released(code: string): boolean;
  /** Wheel notches since the last call, positive toward the user. */
  wheel(): number;
  /** Forget what was pressed before: an activity calls this as it begins. */
  flush(): void;
}

/** Keys the game also uses, by their plain names. */
const ALIAS: Readonly<Record<string, string>> = { Space: 'KeyE', Enter: 'KeyE', Numpad1: 'Digit1', Numpad2: 'Digit2', Numpad3: 'Digit3' };

/**
 * Listen to the keyboard for one place. Nothing is kept in this module: the place makes
 * one, hands it to its activities and puts the result in its `own`, so `dispose()` takes
 * the listeners off again when the place is unloaded.
 */
export function rawKeys(target: Pick<Window, 'addEventListener' | 'removeEventListener'> | null = typeof window === 'undefined' ? null : window): Keys & { dispose(): void } {
  const held = new Set<string>();
  const down = new Set<string>();
  const up = new Set<string>();
  const state = { wheel: 0 };
  const name = (code: string): string => ALIAS[code] ?? code;
  const onDown = (e: Event): void => { const k = e as KeyboardEvent; if (!k.repeat) down.add(name(k.code)); held.add(name(k.code)); };
  const onUp = (e: Event): void => { const k = e as KeyboardEvent; held.delete(name(k.code)); up.add(name(k.code)); };
  const onBlur = (): void => { held.clear(); };
  const onWheel = (e: Event): void => { state.wheel += Math.sign((e as WheelEvent).deltaY); };
  target?.addEventListener('keydown', onDown);
  target?.addEventListener('keyup', onUp);
  target?.addEventListener('blur', onBlur);
  target?.addEventListener('wheel', onWheel, { passive: true });
  return {
    held: (code) => held.has(code),
    pressed(code) { const k = down.has(code); down.delete(code); return k; },
    released(code) { const k = up.has(code); up.delete(code); return k; },
    wheel() { const w = state.wheel; state.wheel = 0; return w; },
    flush() { down.clear(); up.clear(); state.wheel = 0; },
    dispose() {
      target?.removeEventListener('keydown', onDown);
      target?.removeEventListener('keyup', onUp);
      target?.removeEventListener('blur', onBlur);
      target?.removeEventListener('wheel', onWheel);
      held.clear();
      down.clear();
      up.clear();
    },
  };
}
