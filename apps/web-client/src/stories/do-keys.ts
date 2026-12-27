/**
 * Raw keys for the things to do. The game's own input only knows E and F as prompts;
 * a stone thrown with good timing or a phrase on the piano needs to know when a key went
 * down and when it came up. Activities read presses here and `flush` when they begin, so
 * nothing pressed before counts.
 */
const held = new Set<string>();
const down = new Set<string>();
const up = new Set<string>();
let wheel = 0;

/** Keys the game also uses, by their plain names. */
const ALIAS: Record<string, string> = { Space: 'KeyE', Enter: 'KeyE', Numpad1: 'Digit1', Numpad2: 'Digit2', Numpad3: 'Digit3' };
const name = (code: string): string => ALIAS[code] ?? code;

if (typeof window !== 'undefined') {
  addEventListener('keydown', (e) => { if (!e.repeat) down.add(name(e.code)); held.add(name(e.code)); });
  addEventListener('keyup', (e) => { held.delete(name(e.code)); up.add(name(e.code)); });
  addEventListener('blur', () => { held.clear(); });
  addEventListener('wheel', (e) => { wheel += Math.sign(e.deltaY); }, { passive: true });
}

export const keys = {
  held: (code: string): boolean => held.has(code),
  /** True once for each time the key went down. */
  pressed(code: string): boolean { const k = down.has(code); down.delete(code); return k; },
  /** True once for each time the key came up. */
  released(code: string): boolean { const k = up.has(code); up.delete(code); return k; },
  /** Wheel notches since the last call, positive toward the user. */
  wheel(): number { const w = wheel; wheel = 0; return w; },
  flush(): void { down.clear(); up.clear(); wheel = 0; },
};
