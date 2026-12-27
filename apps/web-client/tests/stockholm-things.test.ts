import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { boatRide, ferryOf } from '../src/stories/stockholm/ferry';
import { boatAt, boatRouteLength, DESIGN } from '../src/stories/stockholm/spots';
import { crates, glogg, HUT_SPOTS } from '../src/stories/stockholm/hut';
import { useKeys } from '../src/stories/stockholm/kit';
import { storyState } from '../src/stories/stockholm/state';
import { seatPose } from '../src/open/seat-pose';
import { fire, skates, sled, snowball, THING_SPOTS } from '../src/stories/stockholm/things';
import { DO } from '../src/stories/stockholm/words';
import type { MomentBuilder } from '../src/play/moment';
import { clean, rig, type Rig } from './stockholm-stories-rig';

/** Keys pressed by hand, as rawKeys would report them. */
function fakeKeys() {
  const held = new Set<string>();
  const down = new Set<string>();
  const up = new Set<string>();
  return {
    held: (k: string) => held.has(k),
    pressed: (k: string) => down.delete(k),
    released: (k: string) => up.delete(k),
    wheel: () => 0,
    flush: () => { down.clear(); up.clear(); },
    dispose: () => {},
    press: (k: string) => { held.add(k); down.add(k); },
    lift: (k: string) => { held.delete(k); up.add(k); },
  };
}
/** A rig whose place has hand-pressed keys before the builder runs. */
async function rigWithKeys(make: MomentBuilder, beat: Parameters<typeof rig>[1]): Promise<{ r: Rig; k: ReturnType<typeof fakeKeys> }> {
  const k = fakeKeys();
  const wrapped: MomentBuilder = async (c) => { useKeys(c.place, k); return make(c); };
  return { r: await rig(wrapped, beat), k };
}
void crates;

/*
 * Gamla stan's things to do (design 3.4), met headless with real bodies: each can be done
 * again, each can be left at any time with the body free, and none is told back.
 */

const ms = 60_000;
const flat = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

describe('do-boat', () => {
  const aboard = async () => {
    const r = await rig(boatRide, 'sth-day');
    const ferry = await ferryOf({ place: r.place } as never);
    const q = ferry.quay();
    r.at(q.x, q.z, q.yaw);
    await r.until(() => r.prompts().includes('board'), 5);
    expect(r.press('board')).toBe(true);
    await r.until(() => r.player.person.seat !== null, 3);
    expect(r.player.person.seat).not.toBeNull();
    return { r, ferry };
  };
  it('crosses to the north quay in about 25 s, and back', async () => {
    const { r, ferry } = await aboard();
    const t0 = r.player.person.position.clone();
    let seconds = 0;
    let fastest = 0;
    let prev = ferry.boat.position.clone();
    while (r.player.person.seat && seconds < 40) {
      await r.step(0.5);
      seconds += 0.5;
      const v = ferry.boat.position.distanceTo(prev) / 0.5;
      // The fade's jump is not speed.
      if (v < 50) fastest = Math.max(fastest, v);
      prev = ferry.boat.position.clone();
    }
    expect(seconds).toBeGreaterThan(24);
    expect(seconds).toBeLessThan(32);
    expect(fastest).toBeLessThan(3.3);
    expect(flat(r.player.person.position, DESIGN.northQuay)).toBeLessThan(8);
    expect(flat(r.player.person.position, t0)).toBeGreaterThan(150);
    await r.step(1);
    expect(r.player.person.seat).toBeNull();
    // And back again from the north quay.
    await r.until(() => r.prompts().includes('board'), 5);
    expect(r.press('board')).toBe(true);
    await r.until(() => r.player.person.seat !== null, 3);
    await r.until(() => r.player.person.seat === null, 40);
    expect(flat(r.player.person.position, DESIGN.ferry)).toBeLessThan(8);
    await clean(r);
  }, ms);
  it('steps back ashore while the boat is still at the quay', async () => {
    const { r, ferry } = await aboard();
    await r.step(1.5);
    r.keys.next = 'E';
    await r.until(() => r.player.person.seat === null, 4);
    expect(r.player.person.seat).toBeNull();
    expect(ferry.s).toBe(0);
    expect(flat(r.player.person.position, ferry.quay())).toBeLessThan(1);
    await clean(r);
  }, ms);
});

describe('the boat\'s way', () => {
  it('passes the archipelago boats moored along Skeppsbron instead of going through them', () => {
    // Moored along x 93 at z -20 (18 m), -50 (12 m) and -80 (14 m): the widest 7.2 m across.
    const len = boatRouteLength();
    for (let s = 0; s <= len; s += 0.5) {
      const b = boatAt(s);
      if (b.z < -8 && b.z > -92) expect(b.x - 93).toBeGreaterThan(3.6 + 2.2 + 0.5);
    }
    // Still from the berth to the north quay.
    expect(boatAt(0)).toMatchObject({ x: 94.5, z: 20 });
    expect(boatAt(len).z).toBeCloseTo(-137.6, 3);
  });
});

describe('do-fire', () => {
  it('both palms over the rim; a stranger says it and moves on; walking off ends it', async () => {
    const r = await rig(fire, 'sth-blue');
    const b = THING_SPOTS.fires[0];
    r.at(b.x - 1.6, b.z, Math.PI / 2);
    await r.until(() => r.prompts().includes('warm'), 5);
    expect(r.press('warm')).toBe(true);
    await r.step(3);
    expect(r.player.person.arms.L.weight + r.player.person.arms.R.weight).toBeGreaterThan(1.8);
    await r.until(() => r.said.join('\n').includes(DO.fire.cold), 20);
    expect(r.said.join('\n')).toContain(DO.fire.cold);
    r.leaving.on = true;
    await r.step(2);
    r.leaving.on = false;
    expect(r.player.person.arms.L.weight + r.player.person.arms.R.weight).toBeLessThan(0.01);
    await r.walk(b.x - 12, b.z, 6);
    await clean(r);
  }, ms);
});

describe('do-snowball', () => {
  it('scooped off a cap at hand height (no bow), drawn back, thrown: the lamp-post rings', async () => {
    const { r, k } = await rigWithKeys(snowball, 'sth-night');
    // The cliff-path railing at x -24; the lamp-post at (-14, 157.6) ten metres along it.
    r.at(-24, 158.6, Math.PI);
    await r.until(() => r.prompts().includes('scoop'), 5);
    expect(r.press('scoop')).toBe(true);
    let lowest = 9;
    for (let i = 0; i < 8; i++) { await r.step(0.25); lowest = Math.min(lowest, r.player.person.bone('Bip01_Head').getWorldPosition(new Vector3()).y - r.player.person.position.y); }
    // Turned so the ball in her right hand flies at the post.
    const post = { x: -14, z: 157.6 };
    const from = r.player.person.position;
    r.player.person.yaw = Math.atan2(post.x - from.x, post.z - from.z);
    k.press('KeyE');
    await r.step(0.6);
    k.lift('KeyE');
    await r.step(3);
    expect(lowest).toBeGreaterThan(1.4);
    expect(r.sounds).toContain('bell');
    await clean(r);
  }, ms);
  it('F lets it fall; walking off leaves the hand free', async () => {
    const { r, k } = await rigWithKeys(snowball, 'sth-blue');
    r.at(-64, 156, Math.PI);
    await r.until(() => r.prompts().includes('scoop'), 5);
    r.press('scoop');
    await r.step(2);
    k.press('KeyF');
    await r.step(2);
    expect(r.player.person.arms.R.weight).toBeLessThan(0.01);
    await clean(r);
  }, ms);
});

describe('do-sled', () => {
  it('runs down by itself in about 12 s and stops on the flat; pulled back up by its cord', async () => {
    const { r, k } = await rigWithKeys(sled, 'sth-day');
    r.at(51.5, 182.5, Math.PI);
    await r.until(() => r.prompts().includes('sit'), 5);
    expect(r.press('sit')).toBe(true);
    await r.until(() => r.player.person.seat !== null, 4);
    let t = 0;
    while (r.player.person.seat && t < 40) { await r.step(0.5); t += 0.5; }
    expect(t).toBeGreaterThan(7);
    expect(t).toBeLessThan(20);
    expect(r.player.person.position.z).toBeLessThan(150);
    // It runs out on the flat below the park, never on across the road and off the quay.
    expect(r.player.person.position.z).toBeGreaterThan(DESIGN.sledFoot.z - 7);
    expect(storyState(r.place).seated).toBe(false);
    void k;
    await r.step(1);
    // Pull it back up.
    await r.until(() => r.prompts().includes('pull'), 6);
    expect(r.press('pull')).toBe(true);
    await r.walk(51.5, 180, 30);
    await r.step(1);
    await clean(r);
  }, ms);
});

describe('do-skates', () => {
  it('borrowed at the window, laced on the bench in 3 s, taken off again', async () => {
    const r = await rig(skates, 'sth-blue');
    r.at(20.5, -168, Math.PI / 2);
    await r.until(() => r.prompts().includes('borrow'), 5);
    expect(r.press('borrow')).toBe(true);
    await r.until(() => storyState(r.place).skates.on, 12);
    expect(storyState(r.place).skates.on).toBe(true);
    await r.step(1);
    expect(r.player.person.seat).toBeNull();
    await r.walk(16, -166, 3);
    await r.step(14);
    await r.walk(19, -171.5, 4);
    await r.until(() => r.prompts().includes('off'), 6);
    expect(r.press('off')).toBe(true);
    await r.until(() => !storyState(r.place).skates.on, 12);
    expect(storyState(r.place).skates.on).toBe(false);
    await r.step(1);
    await clean(r);
  }, ms);
});

describe('do-skates, skating away', () => {
  it('leaves her where she skates when she goes out of the hire hut\'s reach', async () => {
    // Skating holds a seat of its own on her. Once the story ended (12 m from the window) by
    // putting whoever had a seat back on the hire bench: one push onto the ice and she was
    // thrown back to the bench, skating on the spot.
    const r = await rig(skates, 'sth-blue');
    r.at(20.5, -168, Math.PI / 2);
    await r.until(() => r.prompts().includes('borrow'), 5);
    expect(r.press('borrow')).toBe(true);
    await r.until(() => storyState(r.place).skates.on, 12);
    await r.step(1);
    // As the ice does it: a seat that is not this story's, and well out of its reach.
    r.at(0, -180, 0);
    const mine = seatPose({ x: 0, y: 2, z: -180, yaw: 0, kind: 'bench' }, 'f_sit_chair_idle_neutral_01', 0, () => 2);
    r.player.person.seat = mine;
    await r.step(3);
    expect(r.player.person.seat).toBe(mine);
    expect(Math.hypot(r.player.person.position.x - 0, r.player.person.position.z + 180)).toBeLessThan(0.5);
    r.player.person.seat = null;
    await clean(r);
  }, ms);
});

describe('do-skates, walking off in them', () => {
  it('has them back on their hook once she is well away from the rink, and keeps them on the ice', async () => {
    // She once walked the whole town, and ended the day, in borrowed skates.
    const r = await rig(skates, 'sth-blue');
    r.at(20.5, -168, Math.PI / 2);
    await r.until(() => r.prompts().includes('borrow'), 5);
    expect(r.press('borrow')).toBe(true);
    await r.until(() => storyState(r.place).skates.on, 12);
    await r.step(1);
    r.at(0, -180, 0);
    await r.step(1);
    expect(storyState(r.place).skates.on).toBe(true);
    r.at(40, -120, 0);
    await r.step(1);
    expect(storyState(r.place).skates.on).toBe(false);
    expect(storyState(r.place).skates.lift).toBe(0);
    await clean(r);
  }, ms);
});

describe('do-glogg', () => {
  it('a cup over the counter, drunk walking, back on another hut\'s counter', async () => {
    const r = await rig(glogg, 'sth-blue');
    const c = HUT_SPOTS.counter;
    r.at(c.x + 1.2, c.z, -Math.PI / 2);
    await r.until(() => r.prompts().includes('take'), 5);
    expect(r.press('take')).toBe(true);
    await r.until(() => r.carried.at(-1)?.spec.id === 'glogg-cup', 8);
    expect(r.player.hands.item?.spec.id).toBe('glogg-cup');
    // Across the market to Göran's row.
    await r.walk(8.6, -20, 22);
    await r.until(() => r.said.join('\n').includes(DO.glogg.thought), 25);
    await r.until(() => r.prompts().includes('back'), 4);
    expect(r.press('back')).toBe(true);
    await r.step(5);
    expect(r.player.hands.item).toBeNull();
    await r.walk(0, 0, 10);
    await clean(r);
  }, ms);
});
