import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { SeatBook, benchSeats } from '../src/open/seats';
import { DUNES, PITCH, SLUICES } from '../src/places/siwa/plan';
import { football, sit } from '../src/stories/siwa/more';
import { channel, donkeyDate, pictures, stars, thoughts } from '../src/stories/siwa/things';
import { CAMP, DO } from '../src/stories/siwa/spots';
import { listen } from '../src/review/events';
import { clean, fakeCar, rig, type Rig } from './siwa-stories-rig.test';

/*
 * Siwa's things to do, design 2.4: each works, none is told back, each can be left at any
 * point and leaves the body free (standing, nothing held).
 */

const T = 90_000;

/** The basins as the place shows them, for the test: what the channel asked to be filled. */
function basins(x: Rig): number[] {
  const filled = [0, 0, 0, 0];
  x.place.scene.userData.siwa = { fillBasin: (i: number, k: number) => { filled[i] = k; }, aired: { value: false } };
  return filled;
}

describe('the channel', () => {
  const at = async (x: Rig, i: number): Promise<void> => {
    const s = SLUICES[i];
    x.at(s.x + (i === 0 ? -1 : 0), s.z + (i === 0 ? 0 : 1));
    await x.until(() => x.prompts().includes(`board-${i}`), 5);
    expect(x.press(`board-${i}`)).toBe(true);
    await x.step(3);
  };
  it('opening the sluice and the boards fills the basins one by one, and the doves come down to the fourth', async () => {
    const x = await rig(channel, 'siwa-morning');
    const filled = basins(x);
    const state = (x.moment as unknown as { state: { open: boolean[]; doves: () => number } }).state;
    await at(x, 0);
    expect(state.open[0]).toBe(true);
    await x.step(4);
    expect(filled[0]).toBeGreaterThan(0.2);
    expect(filled[1]).toBe(0);
    for (const i of [1, 2, 3]) await at(x, i);
    expect(state.open).toEqual([true, true, true, true]);
    await x.step(45);
    expect(filled.every((f) => f === 1)).toBe(true);
    await x.step(6);
    expect(state.doves()).toBe(6);
    expect(x.ending()).toBeNull();
    // Walking off and coming back: the water stays let in.
    x.at(SLUICES[0].x - 30, SLUICES[0].z);
    await x.step(3);
    x.at(SLUICES[3].x, SLUICES[3].z + 1);
    await x.step(2);
    expect(state.open).toEqual([true, true, true, true]);
    expect(filled.every((f) => f === 1)).toBe(true);
    await clean(x, expect);
  }, T);
  it('a board can be shut again, and walking off half way leaves the hand free', async () => {
    const x = await rig(channel, 'siwa-morning');
    basins(x);
    const state = (x.moment as unknown as { state: { open: boolean[] } }).state;
    await at(x, 0);
    await at(x, 0);
    expect(state.open[0]).toBe(false);
    // Half way through lifting, he walks off.
    const s = SLUICES[1];
    x.at(s.x, s.z + 1);
    await x.until(() => x.prompts().includes('board-1'), 5);
    x.press('board-1');
    await x.step(0.5);
    x.leaving.on = true;
    await x.step(2);
    x.leaving.on = false;
    expect(x.player.person.arms.R.weight).toBeLessThan(0.05);
    await clean(x, expect);
  }, T);
});

describe('the stars', () => {
  it('he lies back on the sand by the camp and gets up by moving', async () => {
    const x = await rig(stars, 'siwa-night');
    const spot = CAMP.lie[0];
    x.at(spot.x + 1, spot.z);
    await x.until(() => x.prompts().includes('lie'), 5);
    expect(x.press('lie')).toBe(true);
    await x.step(4);
    expect(x.player.person.seat).not.toBeNull();
    x.leaving.on = true;
    await x.step(5);
    x.leaving.on = false;
    expect(x.player.person.seat).toBeNull();
    await clean(x, expect);
  }, T);
});

describe('a date for the donkey', () => {
  it('the garden donkey takes a date from his hand', async () => {
    const x = await rig(donkeyDate, 'siwa-morning');
    x.at(DO.donkey.x + 2, DO.donkey.z + 1);
    await x.until(() => x.prompts().includes('date'), 5);
    expect(x.press('date')).toBe(true);
    await x.until(() => x.player.hands.item?.id === 'date', 5);
    await x.until(() => x.player.hands.item === null, 5);
    expect(x.player.hands.item).toBeNull();
    expect(x.ending()).toBeNull();
    await clean(x, expect);
  }, T);
});

describe('pictures', () => {
  it('without a keyboard (no page) there is nothing to frame with, and nothing breaks', async () => {
    const x = await rig(pictures, 'siwa-afternoon');
    x.at(DO.pictures[0].x, DO.pictures[0].z);
    await x.step(2);
    expect(x.prompts()).toEqual([]);
    await clean(x, expect);
  }, T);
});

/** The heading that climbs steepest from a point on the dunes: the car is nose up the face. */
function uphill(x: number, z: number): number {
  let best = 0;
  let rise = -Infinity;
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const h = DUNES.height(x + Math.sin(a) * 3, z + Math.cos(a) * 3) - DUNES.height(x, z);
    if (h > rise) { rise = h; best = a; }
  }
  return best;
}

describe('thoughts', () => {
  it('braking to a stop and rolling back a little on the flat top of the big dune says nothing', async () => {
    const pad = DUNES.options.pad!;
    const car = fakeCar(new Vector3(pad.x, 0, pad.z), Math.PI / 2);
    const x = await rig(thoughts, 'siwa-afternoon', { car });
    const c = car as unknown as { driver: unknown; speed: number };
    c.driver = x.player;
    x.at(pad.x, pad.z);
    c.speed = 5;
    await x.step(1);
    c.speed = -1.2;
    await x.step(2);
    expect(x.said).toEqual([]);
  }, T);

  it('a dune face taken too slowly', async () => {
    const car = fakeCar(new Vector3(40, 0, 160), uphill(40, 160));
    const x = await rig(thoughts, 'siwa-afternoon', { car });
    const c = car as unknown as { driver: unknown; speed: number };
    c.driver = x.player;
    x.at(40, 160);
    c.speed = 4;
    await x.step(1);
    c.speed = -1.2;
    await x.step(2);
    // The big dune's face toward the oasis: no run clears it, so the thought says the way round.
    expect(x.said).toContain('(Not up this face. Follow the poles round by the salt works and come up its back.)');
  }, T);

  it('a low face taken too slowly wants more run', async () => {
    const car = fakeCar(new Vector3(-72, 0, 158), uphill(-72, 158));
    const x = await rig(thoughts, 'siwa-afternoon', { car });
    const c = car as unknown as { driver: unknown; speed: number };
    c.driver = x.player;
    x.at(-72, 158);
    c.speed = 4;
    await x.step(1);
    c.speed = -1.2;
    await x.step(2);
    expect(x.said).toContain('(Back down, and take it with more run.)');
  }, T);
});

describe('somewhere to sit', () => {
  /** One bench on the square, as the place lists its seats. */
  const seats = (x: Rig): SeatBook => {
    const book = new SeatBook(benchSeats({ id: 'sq-1', x: -12, z: -36, yaw: Math.PI / 2 }, () => 0));
    x.place.scene.userData.siwa = { seats: book, beat: () => 'siwa-afternoon' };
    return book;
  };
  it('sits on the nearest free seat with E, holds it while he sits, and gets up when he moves', async () => {
    const x = await rig(sit, 'siwa-afternoon');
    const book = seats(x);
    const seat = book.all[0];
    x.at(seat.x + 1, seat.z);
    await x.until(() => x.prompts().includes('sit'), 5);
    expect(x.press('sit')).toBe(true);
    await x.until(() => x.player.person.seat !== null, 5);
    expect(x.player.person.seat).not.toBeNull();
    expect(book.who(seat.id)).toBe('omar');
    // The seat is at seat height: no squat to the ground, no hovering.
    expect(x.player.person.seat!.hip.y).toBeGreaterThan(0.4);
    expect(x.player.person.seat!.hip.y).toBeLessThan(0.7);
    await x.step(3);
    x.leaving.on = true;
    await x.until(() => x.player.person.seat === null, 5);
    await x.step(1);
    expect(x.player.person.seat).toBeNull();
    expect(book.who(seat.id)).toBeNull();
    expect(x.ending()).toBeNull();
    x.leaving.on = false;
    await clean(x, expect);
  }, T);

  it('offers nothing where there is no seat, or when the seat is somebody else\'s', async () => {
    const x = await rig(sit, 'siwa-morning');
    const book = seats(x);
    x.at(60, 60);
    await x.step(1);
    expect(x.prompts()).toEqual([]);
    for (const s of book.all) book.take(s.id, 'someone');
    x.at(book.all[0].x + 1, book.all[0].z);
    await x.step(1);
    expect(x.prompts()).toEqual([]);
    await clean(x, expect);
  }, T);

  it('begins once at a seat, and never over and over where there is none', async () => {
    const x = await rig(sit, 'siwa-morning');
    const book = seats(x);
    let met = 0;
    const off = listen((e) => { if (e.type === 'moment-met') met++; });
    try {
      x.at(60, 60);
      await x.step(3);
      expect(met).toBe(0);
      x.at(book.all[0].x + 1, book.all[0].z);
      await x.step(3);
      expect(met).toBe(1);
    } finally { off(); }
    await clean(x, expect);
  }, T);

  it('does nothing in a place that lists no seats', async () => {
    const x = await rig(sit, 'siwa-morning');
    x.at(-11, -36);
    await x.step(1);
    expect(x.prompts()).toEqual([]);
    await clean(x, expect);
  }, T);
});

describe('the ball on the pitch', () => {
  it('lies on the pitch behind the house in the morning and afternoon, and is kicked with E', async () => {
    // The ball's markings are painted on a canvas; nothing here looks at them.
    const g = globalThis as { document?: unknown };
    const had = g.document;
    const ctx: unknown = new Proxy({}, { get: () => () => ({ width: 10 }), set: () => true });
    g.document = { createElement: () => ({ getContext: () => ctx, width: 0, height: 0, style: {} }) };
    const x = await rig(football, 'siwa-afternoon').finally(() => { if (had === undefined) delete g.document; else g.document = had; });
    expect(x.moment.beats).toEqual(['siwa-morning', 'siwa-afternoon']);
    expect(x.moment.repeat).toBe(true);
    const ball = x.place.scene.getObjectByName('do-football')!;
    expect(ball).toBeTruthy();
    await x.step(0.5);
    expect(ball.position.x).toBeCloseTo(PITCH.home.x, 1);
    expect(ball.position.z).toBeCloseTo(PITCH.home.z, 1);
    // Walking into it moves it, and it stays on the pitch.
    x.at(PITCH.home.x, PITCH.home.z - 2, 0);
    await x.walkTo(PITCH.home.x, PITCH.home.z + 3, 3, 1.6);
    await x.step(2);
    expect(Math.hypot(ball.position.x - PITCH.home.x, ball.position.z - PITCH.home.z)).toBeGreaterThan(0.3);
    const a = PITCH.area;
    expect(ball.position.x).toBeGreaterThan(a.x0 - 0.2);
    expect(ball.position.x).toBeLessThan(a.x1 + 0.2);
    expect(ball.position.z).toBeGreaterThan(a.z0 - 0.2);
    expect(ball.position.z).toBeLessThan(a.z1 + 0.2);
    expect(x.ending()).toBeNull();
  }, T);
});
