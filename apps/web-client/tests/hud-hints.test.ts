import { describe, expect, it } from 'vitest';
import { carInView, HINT_TEXT, hintCar, hintText, Hints, type HintWorld, keyHelp, keyLabel, LOOK_CUE, LOOK_CUE_TIMES, LookCue, relabel, showKeyHelp } from '../src/ui/hints';

const world = (w: Partial<HintWorld> = {}): HintWorld => ({ playing: true, driving: false, walked: 0, looked: 0, drove: 0, prompt: false, replies: false, carNear: false, time: 0, ...w });

/** A storage that lives in a map, as localStorage would. */
const memory = (): Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

describe('hints', () => {
  it('teaches walking first, then goes once walking happened', () => {
    const h = new Hints();
    expect(h.update(world({ time: 0.5 }), 0.1)).toBe(null);
    expect(h.update(world({ time: 2 }), 0.1)).toBe('move');
    expect(h.update(world({ time: 3, walked: 5 }), 0.1)).toBe(null);
    expect(h.learned.has('move')).toBe(true);
  });

  it('shows only one at a time and lets the more pressing one wait a moment', () => {
    const h = new Hints();
    expect(h.update(world({ time: 2 }), 0.1)).toBe('move');
    // Replies appear: the walking hint stays long enough to be read, then answering takes over.
    expect(h.update(world({ time: 2.5, replies: true }), 0.5)).toBe('move');
    let id = null;
    for (let i = 0; i < 10; i++) id = h.update(world({ time: 3 + i, replies: true }), 0.5);
    expect(id).toBe('answer');
  });

  it('lets the answer hint go as soon as the replies are gone, not after it has been read', () => {
    const h = new Hints();
    h.learn('move');
    expect(h.update(world({ time: 2, replies: true }), 0.1)).toBe('answer');
    expect(h.update(world({ time: 2.2, replies: false }), 0.1)).toBe(null);
  });

  it('rests a hint that has been on too long instead of nagging', () => {
    const h = new Hints();
    let id = null;
    for (let t = 0; t < 20; t += 0.5) id = h.update(world({ time: 2 + t }), 0.5);
    expect(id).not.toBe('move');
  });

  it('teaches driving only in the car and remembers what was learned', () => {
    const store = memory();
    const h = new Hints(store);
    expect(h.update(world({ time: 9, walked: 9, looked: 2, driving: true }), 0.1)).toBe('drive');
    expect(h.learned.has('car')).toBe(true);
    h.update(world({ time: 10, driving: true, drove: 50 }), 0.1);
    expect(h.learned.has('drive')).toBe(true);
    const again = new Hints(store);
    expect(again.learned.has('drive')).toBe(true);
    expect(again.update(world({ time: 10, driving: true }), 0.1)).toBe(null);
  });

  it('says nothing off play, ignores a broken store and can forget', () => {
    const store = memory();
    store.data.set('echo.hints', '{nope');
    const h = new Hints(store);
    expect(h.update(world({ playing: false, time: 9 }), 0.1)).toBe(null);
    h.learn('journal');
    h.forget();
    expect(h.learned.size).toBe(0);
  });

  it('has words for every device', () => {
    for (const forms of Object.values(HINT_TEXT)) for (const [, text] of Object.values(forms)) expect(text.length).toBeGreaterThan(5);
  });
});

describe('key caps', () => {
  const cap = (key: string | undefined, text: string) => {
    const kbd = { textContent: text as string | null, writes: 0 };
    return { kbd, dataset: { key }, querySelector: () => kbd };
  };

  it('writes the keys for the device in hand', () => {
    expect(keyLabel('keys', 'E')).toBe('E');
    expect(keyLabel('pad', 'E')).toBe('A');
    expect(keyLabel('pad', '2')).toBe('▲');
    expect(keyLabel('touch', 'F')).toBe('F');
    expect(keyLabel('pad', 'Q')).toBe('Q');
  });

  it('changes the labels in place, so a tap that switched the device keeps its button', () => {
    const buttons = [cap('E', 'E'), cap('F', 'F'), cap('1', '1'), cap(undefined, 'x')];
    const before = buttons.map((b) => b.kbd);
    relabel(buttons, 'pad');
    expect(buttons.map((b) => b.kbd.textContent)).toEqual(['A', 'Y', '◀', 'x']);
    expect(buttons.map((b) => b.kbd)).toEqual(before);
    relabel(buttons, 'keys');
    expect(buttons.map((b) => b.kbd.textContent)).toEqual(['E', 'F', '1', 'x']);
  });
});

describe('the car hint', () => {
  it('goes after fourteen seconds and stays away while it rests, the frame it goes too', () => {
    const h = new Hints();
    h.learn('move');
    h.learn('look');
    const near = world({ time: 9, carNear: true });
    let shown = 0;
    let id = null;
    for (let t = 0; t < 30; t += 0.1) { id = h.update(near, 0.1); if (id === 'car') shown += 0.1; else break; }
    expect(id).toBe(null);
    expect(shown).toBeGreaterThan(13.5);
    expect(shown).toBeLessThan(14.5);
    for (let t = 0; t < 40; t += 0.5) expect(h.update(near, 0.5)).toBe(null);
  });

  it('counts only a car ahead of the camera and within eight metres', () => {
    const me = { x: 0, z: 0 };
    // Looking along +z.
    expect(carInView(me, { x: 0.5, z: 5 }, 0)).toBe(true);
    expect(carInView(me, { x: 0, z: -4 }, 0)).toBe(false);
    expect(carInView(me, { x: 7, z: 0.5 }, 0)).toBe(false);
    expect(carInView(me, { x: 0, z: 12 }, 0)).toBe(false);
    // Turned round to face it.
    expect(carInView(me, { x: 0, z: -4 }, Math.PI)).toBe(true);
  });
});

describe('help in the hint line', () => {
  it('keeps the keys of what is being done until it is over', () => {
    expect(keyHelp()).toBe(null);
    const help = { keys: ['1', 'plays.'], touch: ['', 'Walk on.'], pad: ['', 'Move on.'] } as const;
    showKeyHelp({ ...help, keys: [...help.keys], touch: [...help.touch], pad: [...help.pad] });
    expect(keyHelp()?.keys[1]).toBe('plays.');
    showKeyHelp(null);
    expect(keyHelp()).toBe(null);
  });

  it('says that moving carries on the first two close looks, briefly, and never again', () => {
    const store = memory();
    const cue = new LookCue(store);
    const look = (seconds: number): number => { let on = 0; for (let t = 0; t < seconds; t += 0.1) if (cue.update(true, 0.1)) on += 0.1; cue.update(false, 0.1); return on; };
    // Walking up and breaking off at once is not a look.
    expect(look(0.3)).toBe(0);
    const first = look(10);
    expect(first).toBeGreaterThan(4);
    expect(first).toBeLessThan(5.5);
    expect(look(3)).toBeGreaterThan(2);
    expect(look(10)).toBe(0);
    expect(new LookCue(store).update(true, 1)).toBe(false);
    expect(LOOK_CUE_TIMES).toBe(2);
    for (const [, text] of Object.values(LOOK_CUE)) expect(text).toMatch(/Moving carries on/);
  });
});

describe('which vehicle the car hint is about', () => {
  const car = { id: 'car' };
  const pickup = { id: 'toyota', kind: 'car' as const };
  const bike = { id: 'bike', kind: 'bike' as const };
  const sled = { id: 'sled', kind: 'sled' as const };

  it('is Harbor\'s car, as before, with the bicycle listed after it', () => {
    expect(hintCar([car, bike])).toBe(car);
  });
  it('is none in a place with only a bicycle, a sled or a boat, or with nothing', () => {
    expect(hintCar([bike])).toBe(null);
    expect(hintCar([sled, bike, { id: 'boat', kind: 'boat' as const }])).toBe(null);
    expect(hintCar([])).toBe(null);
    expect(hintCar(undefined)).toBe(null);
  });
  it('is the car wherever it stands in the list', () => {
    expect(hintCar([bike, pickup])).toBe(pickup);
  });
  it('so the hint about a car door is never wanted beside a bicycle', () => {
    const h = new Hints();
    for (const id of ['move', 'look', 'interact', 'answer'] as const) h.learn(id);
    const me = { x: 0, z: 0 };
    const near = (vehicles: { kind?: string }[]): boolean => { const v = hintCar(vehicles); return !!v && carInView(me, { x: 0, z: 4 }, 0); };
    expect(h.update(world({ time: 20, carNear: near([bike]) }), 0.1)).toBe(null);
    expect(h.update(world({ time: 20, carNear: near([bike, pickup]) }), 0.1)).toBe('car');
  });
});

describe('the journal hint names the place', () => {
  it('says the map of Harbor in Harbor and where no chart is known, with the table\'s own line', () => {
    expect(hintText('journal')).toBe(HINT_TEXT.journal);
    expect(hintText('journal', 'Map of Harbor')).toBe(HINT_TEXT.journal);
    expect(hintText('car', 'Map of Siwa')).toBe(HINT_TEXT.car);
  });
  it('says the place\'s own chart everywhere else', () => {
    expect(hintText('journal', 'Map of Siwa').keys).toEqual(['J', 'opens the journal and the map of Siwa.']);
    expect(hintText('journal', 'Map of Gamla stan').pad[1]).toBe('opens the journal and the map of Gamla stan.');
    for (const d of ['keys', 'touch', 'pad'] as const) expect(hintText('journal', 'Map of Marsa Sadaf')[d][1]).not.toContain('Harbor');
    // The table itself is untouched.
    expect(HINT_TEXT.journal.keys[1]).toContain('Harbor');
  });
});
