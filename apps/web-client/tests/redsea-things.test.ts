import { describe, expect, it } from 'vitest';
import { REEF } from '../src/places/redsea/plan';
import { planeThePlank } from '../src/stories/redsea/baba';
import { football, juiceStand, kite, pictures, reefThings } from '../src/stories/redsea/do';
import { SPOTS } from '../src/stories/redsea/spots';
import { DO } from '../src/stories/redsea/words';
import { seaRig, settle } from './redsea-stories-rig.test';

/*
 * Marsa Sadaf's things to do (design 1.4, 1.5): each can be begun, done again, and left at any
 * time, and leaves the body free. None is told back.
 */

const T = 120_000;

describe('Marsa Sadaf things to do', () => {
  it('all six are repeatable and never told back', async () => {
    const r = await seaRig([planeThePlank, reefThings, juiceStand, kite, football, pictures], 'sea-afternoon');
    for (const m of r.moments) {
      expect(m.repeat, m.id).toBe(true);
      expect(Object.keys(m.endings), m.id).toEqual([]);
    }
    expect(r.moments.map((m) => m.id)).toEqual(['do-plank', 'do-reef', 'do-juice', 'do-kite', 'do-football', 'do-camera']);
    expect(await settle(r)).toEqual([]);
  }, T);

  it('the plank: the plane from Baba, twelve strokes fit a plank, F puts it back', async () => {
    const r = await seaRig(planeThePlank, 'sea-morning');
    r.at(SPOTS.trestle.x - 2, SPOTS.trestle.z);
    expect(await r.until(() => r.prompts().includes('plane'), 15)).toBe(true);
    r.keys.push(...Array<string>(12).fill('E'), 'F');
    r.press('plane');
    expect(await r.until(() => r.player.hands.item?.spec.id === 'plane', 20)).toBe(true);
    expect(await r.until(() => r.said.some((l) => l.includes(DO.plank.fitted)), 80), r.said.join(' | ')).toBe(true);
    expect(await r.until(() => r.player.hands.item === null, 20)).toBe(true);
    expect(await settle(r)).toEqual([]);
  }, T);

  it('the plank can be left mid-stroke: the plane goes back to Baba', async () => {
    const r = await seaRig(planeThePlank, 'sea-morning');
    r.at(SPOTS.trestle.x - 2, SPOTS.trestle.z);
    expect(await r.until(() => r.prompts().includes('plane'), 15)).toBe(true);
    r.keys.push('E', 'E', 'E');
    r.press('plane');
    expect(await r.until(() => r.player.hands.item?.spec.id === 'plane', 20)).toBe(true);
    await r.step(1.5);
    r.leaving.on = true;
    expect(await r.until(() => r.player.hands.item === null, 15)).toBe(true);
    r.leaving.on = false;
    expect(await settle(r)).toEqual([]);
  }, T);

  it('the juice stand: a sahlab from the seller\'s hand, drunk walking, into the bag away from the stand', async () => {
    const r = await seaRig(juiceStand, 'sea-night');
    r.at(SPOTS.customer.x - 1.5, SPOTS.customer.z);
    expect(await r.until(() => r.prompts().includes('sahlab'), 10)).toBe(true);
    r.press('sahlab');
    // Hers once the game is told she carries it: the fingers have closed and his hand has let go.
    expect(await r.until(() => r.carried.at(-1)?.spec.id === 'sahlab', 20)).toBe(true);
    expect(r.said.some((l) => l.includes(DO.juice.seller))).toBe(true);
    await r.walkTo(SPOTS.customer.x - 25, SPOTS.customer.z - 10, 25);
    expect(await r.until(() => r.player.hands.item === null, 20)).toBe(true);
    expect(await settle(r)).toEqual([]);
  }, T);

  it('the juice stand: Salma offers a karkadeh at the hut in the afternoon', async () => {
    const r = await seaRig(juiceStand, 'sea-afternoon');
    r.at(SPOTS.salma.x - 2, SPOTS.salma.z);
    expect(await r.until(() => r.prompts().includes('salma'), 10)).toBe(true);
    expect(r.said.some((l) => l.includes(DO.juice.salma))).toBe(true);
    r.press('salma');
    expect(await r.until(() => r.carried.at(-1)?.spec.id === 'salma-glass', 20)).toBe(true);
    r.leaving.on = true;
    expect(await settle(r)).toEqual([]);
  }, T);

  it('the kite: the spool from the child, walked about with, given back', async () => {
    const r = await seaRig(kite, 'sea-afternoon');
    r.at(SPOTS.kiteChild.x - 2, SPOTS.kiteChild.z);
    expect(await r.until(() => r.prompts().includes('spool'), 15)).toBe(true);
    r.press('spool');
    expect(await r.until(() => r.player.hands.item?.spec.id.includes('spool') ?? false, 20)).toBe(true);
    await r.walkTo(SPOTS.kiteChild.x - 10, SPOTS.kiteChild.z - 6, 8);
    // The child walks along at her pace, and is never far.
    expect(Math.hypot(r.moment.actors[0].person.position.x - r.player.person.position.x, r.moment.actors[0].person.position.z - r.player.person.position.z)).toBeLessThan(4);
    expect(await r.until(() => r.prompts().includes('give'), 5)).toBe(true);
    r.press('give');
    expect(await r.until(() => r.player.hands.item === null, 20)).toBe(true);
    expect(r.moment.actors[0].hands.item?.spec.id.includes('spool')).toBe(true);
    expect(await settle(r)).toEqual([]);
  }, T);

  it('the reef: a mask from the hut box, and the coral thought once on the crest', async () => {
    const r = await seaRig(reefThings, 'sea-afternoon');
    r.at(SPOTS.maskBox.x - 1.5, SPOTS.maskBox.z);
    expect(await r.until(() => r.prompts().includes('mask'), 10)).toBe(true);
    r.press('mask');
    await r.step(3);
    const worn = r.player.hands.item;
    expect(worn).toBeNull();
    // Over the crest, in the water.
    const x = (REEF.crest.x0 + REEF.crest.x1) / 2;
    r.at(x, 100);
    expect(await r.until(() => r.said.includes(`(${DO.reef.coral})`), 5)).toBe(true);
    r.at(x + 1, 102);
    await r.step(3);
    expect(r.said.filter((l) => l === `(${DO.reef.coral})`)).toHaveLength(1);
    expect(await settle(r)).toEqual([]);
  }, T);
});
