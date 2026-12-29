import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { REDSEA_STORY } from '../src/journeys/redsea';
import { JOURNEYS } from '../src/play/beats';
import type { MomentBuilder } from '../src/play/moment';
import { breadForBaba, planeThePlank } from '../src/stories/redsea/baba';
import { boatNobodyOrdered } from '../src/stories/redsea/boat';
import { lastThree } from '../src/stories/redsea/bracelets';
import { homeWithBaba } from '../src/stories/redsea/home';
import { stories } from '../src/stories/redsea/index';
import { gabersPicture } from '../src/stories/redsea/photo';
import { smallSandal } from '../src/stories/redsea/sandal';
import { whoGoesHome } from '../src/stories/redsea/shift';
import { SPOTS } from '../src/stories/redsea/spots';
import { teaInTheShop } from '../src/stories/redsea/tea';
import { outToTheTurtle } from '../src/stories/redsea/turtle';
import { wind } from '../src/stories/redsea/wind';
import * as WORDS from '../src/stories/redsea/words';
import { seaRig, settle, type SeaRig } from './redsea-stories-rig.test';

/*
 * Marsa Sadaf's eight moments and the day's thread (design 1.1, 1.3): every way through,
 * silence included, writes its told-back line; whatever happens, leaving or the end of the
 * stretch gives the body back and leaves nobody holding, walking or seated.
 */

const MOMENTS = ['sea-wind', 'sea-boat', 'sea-photo', 'sea-tea', 'sea-turtle', 'sea-sandal', 'sea-shift', 'sea-bracelets'];
const T = 120_000;
const plain = (s: string): string => s.replace(/[’‘]/g, "'").replace(/\.$/, '');

/** Come near, wait for the lines, and answer (or not). */
async function meet(r: SeaRig, x: number, z: number, seconds = 25): Promise<boolean> {
  r.at(x, z);
  return r.until(() => r.replies().length > 0, seconds);
}

describe('Marsa Sadaf stories: shape', () => {
  it('every moment of design 1.3 is built, once, in the right stretches', async () => {
    expect(stories.length).toBe(16);
    const r = await seaRig(stories as MomentBuilder[], 'sea-morning');
    const ids = r.moments.map((m) => m.id);
    for (const id of MOMENTS) expect(ids.filter((x) => x === id)).toHaveLength(1);
    for (const m of r.moments) for (const b of m.beats) expect(['sea-morning', 'sea-afternoon', 'sea-night']).toContain(b);
    // An actor belongs to one moment only: the director shows and hides them per moment.
    const seen = new Map<unknown, string>();
    for (const m of r.moments) for (const a of m.actors) { expect(seen.get(a), `${a.name} in ${m.id} and ${seen.get(a)}`).toBeUndefined(); seen.set(a, m.id); }
    expect(await settle(r)).toEqual([]);
  }, T);

  it('every told-back line is the design\'s, word for word', () => {
    const design = plain(readFileSync(new URL('../docs/journeys/design.md', import.meta.url), 'utf8').replace(/[’‘]/g, "'"));
    // The sandal's and the shift's lines are written with slashes in the design: each half stands alone there.
    const whole = design.replace('You sat with / walked past two men working out a shift', 'You sat with two men working out a shift. You walked past two men working out a shift');
    const own = new Set(['THREAD', 'BOAT.passed']);
    for (const [name, block] of Object.entries(WORDS)) {
      const endings = (block as { endings?: Record<string, { text: string }> }).endings;
      if (!endings) continue;
      for (const [id, e] of Object.entries(endings)) {
        expect(e.text.length).toBeGreaterThan(10);
        if (own.has(name) || own.has(`${name}.${id}`)) continue;
        expect(whole.includes(plain(e.text)), `${name}.${id}: ${e.text}`).toBe(true);
      }
    }
  });

  it('the chapters name the three stretches and their way on', () => {
    expect(Object.keys(REDSEA_STORY).sort()).toEqual(['sea-afternoon', 'sea-morning', 'sea-night']);
    expect(REDSEA_STORY['sea-morning']!.title).toBe('Breakfast for Baba');
    expect(REDSEA_STORY['sea-afternoon']!.title).toBe('The Reef');
    expect(REDSEA_STORY['sea-night']!.title).toBe('The Corniche');
  });
});

describe('Marsa Sadaf stories: every way through is told', () => {
  it('sea-wind: silence, and "the captain knows this wind"', async () => {
    let r = await seaRig(wind, 'sea-morning');
    expect(await meet(r, SPOTS.slip.x - 6, SPOTS.slip.z)).toBe(true);
    expect(r.replies()).toEqual(['push', 'captain', 'nets']);
    await r.walkTo(SPOTS.slip.x - 30, SPOTS.slip.z, 4);
    expect(await r.until(() => r.told() !== null, 10)).toBe(true);
    expect(r.told()).toBe(WORDS.WIND.endings.silence.text);
    expect(await settle(r)).toEqual([]);

    r = await seaRig(wind, 'sea-morning');
    expect(await meet(r, SPOTS.slip.x - 6, SPOTS.slip.z)).toBe(true);
    r.reply('captain');
    expect(await r.until(() => r.told() !== null, 30)).toBe(true);
    expect(r.told()).toBe(WORDS.WIND.endings.captain.text);
    expect(await settle(r)).toEqual([]);
  }, T);

  it('sea-wind: helping push off borrows both hands and gives them back', async () => {
    const r = await seaRig(wind, 'sea-morning');
    expect(await meet(r, SPOTS.slip.x - 6, SPOTS.slip.z)).toBe(true);
    r.reply('push');
    expect(await r.until(() => r.told() !== null, 60)).toBe(true);
    expect(r.told()).toBe(WORDS.WIND.endings.push.text);
    expect(r.player.hands.item).toBeNull();
    expect(await settle(r)).toEqual([]);
  }, T);

  it('sea-photo: silence and "the boats don\'t mind"', async () => {
    let r = await seaRig(gabersPicture, 'sea-afternoon');
    expect(await meet(r, SPOTS.bollard.x - 6, SPOTS.bollard.z)).toBe(true);
    await r.walkTo(SPOTS.bollard.x - 6, SPOTS.bollard.z - 30, 4);
    expect(await r.until(() => r.told() !== null, 10)).toBe(true);
    expect(r.told()).toBe(WORDS.PHOTO.endings.silence.text);
    expect(await settle(r)).toEqual([]);

    r = await seaRig(gabersPicture, 'sea-afternoon');
    expect(await meet(r, SPOTS.bollard.x - 6, SPOTS.bollard.z)).toBe(true);
    r.reply('boats');
    expect(await r.until(() => r.told() !== null, 30)).toBe(true);
    expect(r.told()).toBe(WORDS.PHOTO.endings.boats.text);
    expect(await settle(r)).toEqual([]);
  }, T);

  it('sea-tea: silence, and the glass drunk walking and handed back', async () => {
    let r = await seaRig(teaInTheShop, 'sea-night');
    expect(await meet(r, SPOTS.shop.x + 4, SPOTS.lane.z0 + 1.5, 30)).toBe(true);
    await r.walkTo(SPOTS.laneEast.x + 30, SPOTS.lane.z0 + 1.5, 6);
    expect(await r.until(() => r.told() !== null, 10)).toBe(true);
    expect(r.told()).toBe(WORDS.TEA.endings.silence.text);
    expect(await settle(r)).toEqual([]);

    r = await seaRig(teaInTheShop, 'sea-night');
    expect(await meet(r, SPOTS.shop.x + 4, SPOTS.lane.z0 + 1.5, 30)).toBe(true);
    r.reply('drink');
    await r.step(3);
    await r.walkTo(SPOTS.laneEast.x, SPOTS.lane.z0 + 1.5, 30);
    expect(await r.until(() => r.told() !== null, 30)).toBe(true);
    expect(r.told()).toBe(WORDS.TEA.endings.drink.text);
    expect(await settle(r)).toEqual([]);
  }, T);

  it('sea-turtle: silence, and the boy sent back to his sister', async () => {
    let r = await seaRig(outToTheTurtle, 'sea-afternoon');
    expect(await meet(r, SPOTS.adam.x - 4, SPOTS.adam.z + 2)).toBe(true);
    expect(r.replies()).toEqual(['float', 'clam', 'sister']);
    await r.walkTo(SPOTS.adam.x - 4, SPOTS.adam.z + 30, 4);
    expect(await r.until(() => r.told() !== null, 10)).toBe(true);
    expect(r.told()).toBe(WORDS.TURTLE.endings.silence.text);
    expect(await settle(r)).toEqual([]);

    r = await seaRig(outToTheTurtle, 'sea-afternoon');
    expect(await meet(r, SPOTS.adam.x - 4, SPOTS.adam.z + 2)).toBe(true);
    r.reply('clam');
    expect(await r.until(() => r.told() !== null, 40)).toBe(true);
    expect(r.told()).toBe(WORDS.TURTLE.endings.clam.text);
    expect(await settle(r)).toEqual([]);
  }, T);

  it('sea-sandal: seen and left, hung on the post, carried away', async () => {
    let r = await seaRig(smallSandal, 'sea-afternoon');
    r.at(SPOTS.sandal.x - 3, SPOTS.sandal.z);
    await r.step(2);
    await r.walkTo(SPOTS.sandal.x - 30, SPOTS.sandal.z, 4);
    expect(await r.until(() => r.told() !== null, 10)).toBe(true);
    expect(r.told()).toBe(WORDS.SANDAL.endings.saw.text);
    expect(await settle(r)).toEqual([]);

    r = await seaRig(smallSandal, 'sea-afternoon');
    r.at(SPOTS.sandal.x - 1, SPOTS.sandal.z);
    expect(await r.until(() => r.prompts().includes('pick'), 5)).toBe(true);
    r.press('pick');
    // Held once the fingers have closed: then the two places that take it are offered.
    expect(await r.until(() => r.prompts().includes('hang'), 10)).toBe(true);
    r.at(SPOTS.post.x - 0.8, SPOTS.post.z + 0.2);
    expect(await r.until(() => r.prompts().includes('hang'), 5)).toBe(true);
    r.press('hang');
    expect(await r.until(() => r.told() !== null, 15)).toBe(true);
    expect(r.told()).toBe(WORDS.SANDAL.endings.hung.text);
    expect(await settle(r)).toEqual([]);

    r = await seaRig(smallSandal, 'sea-afternoon');
    r.at(SPOTS.sandal.x - 1, SPOTS.sandal.z);
    expect(await r.until(() => r.prompts().includes('pick'), 5)).toBe(true);
    r.press('pick');
    // Held once the fingers have closed: then the two places that take it are offered.
    expect(await r.until(() => r.prompts().includes('hang'), 10)).toBe(true);
    await r.walkTo(SPOTS.sandal.x - 40, SPOTS.sandal.z, 6);
    expect(await r.until(() => r.told() !== null, 10)).toBe(true);
    expect(r.told()).toBe(WORDS.SANDAL.endings.carried.text);
    expect(await settle(r)).toEqual([]);
  }, T);

  it('sea-shift: passed by, "go home, Mina", and sitting on the wall until she gets up', async () => {
    let r = await seaRig(whoGoesHome, 'sea-night');
    r.at(SPOTS.mahmoud.x - 3, SPOTS.mahmoud.z - 14);
    await r.walkTo(SPOTS.mahmoud.x - 3, SPOTS.mahmoud.z + 25, 10);
    expect(await r.until(() => r.told() !== null, 10)).toBe(true);
    expect(r.told()).toBe(WORDS.SHIFT.endings.passed.text);
    expect(await settle(r)).toEqual([]);

    r = await seaRig(whoGoesHome, 'sea-night');
    expect(await meet(r, SPOTS.mahmoud.x - 3, SPOTS.mahmoud.z, 30)).toBe(true);
    r.reply('home');
    expect(await r.until(() => r.told() !== null, 20)).toBe(true);
    expect(r.told()).toBe(WORDS.SHIFT.endings.home.text);
    expect(await settle(r)).toEqual([]);

    r = await seaRig(whoGoesHome, 'sea-night');
    expect(await meet(r, SPOTS.mahmoud.x - 3, SPOTS.mahmoud.z, 30)).toBe(true);
    r.press('sit');
    expect(await r.until(() => r.player.person.seat !== null, 10)).toBe(true);
    await r.step(6);
    r.leaving.on = true;
    expect(await r.until(() => r.told() !== null, 10)).toBe(true);
    expect(r.told()).toBe(WORDS.SHIFT.endings.sat.text);
    expect(r.player.person.seat).toBeNull();
    r.leaving.on = false;
    expect(await settle(r)).toEqual([]);
  }, T);

  it('sea-bracelets: silence, and the blue one tied on while walking', async () => {
    let r = await seaRig(lastThree, 'sea-night');
    expect(await meet(r, SPOTS.seif.x - 3, SPOTS.seif.z - 3)).toBe(true);
    await r.walkTo(SPOTS.seif.x - 3, SPOTS.seif.z - 40, 6);
    expect(await r.until(() => r.told() !== null, 30)).toBe(true);
    expect(r.told()).toBe(WORDS.BRACELETS.endings.silence.text);
    expect(await settle(r)).toEqual([]);

    r = await seaRig(lastThree, 'sea-night');
    expect(await meet(r, SPOTS.seif.x - 3, SPOTS.seif.z - 3)).toBe(true);
    r.reply('blue');
    await r.walkTo(SPOTS.seif.x - 3, SPOTS.seif.z - 15, 10);
    expect(await r.until(() => r.told() !== null, 20)).toBe(true);
    expect(r.told()).toBe(WORDS.BRACELETS.endings.blue.text);
    expect(await settle(r)).toEqual([]);
  }, T);

  it('sea-boat: Karim comes once the bread is delivered; "it\'s his boat" is told', async () => {
    const r = await seaRig([planeThePlank, breadForBaba, boatNobodyOrdered], 'sea-morning');
    r.at(SPOTS.baba.x - 4, SPOTS.baba.z - 2);
    expect(await r.until(() => r.replies().length > 0, 40)).toBe(true);
    r.reply('his');
    expect(await r.until(() => r.told() !== null, 30)).toBe(true);
    expect(r.told()).toBe(WORDS.BOAT.endings.his.text);
    expect(await settle(r)).toEqual([]);
  }, T);
});

describe('Marsa Sadaf: the plank while Baba is out', () => {
  it('gone out with Karim, his plane is not offered from its nail; the morning again, it is', async () => {
    const r = await seaRig([planeThePlank, breadForBaba, boatNobodyOrdered], 'sea-morning');
    r.at(SPOTS.baba.x - 1.5, SPOTS.baba.z - 1);
    expect(await r.until(() => r.replies().length > 0, 40)).toBe(true);
    expect(r.prompts()).toContain('plane');
    r.reply('refit');
    expect(await r.until(() => r.told() !== null, 60)).toBe(true);
    await r.step(1);
    expect(r.prompts()).not.toContain('plane');
    r.director.begin(JOURNEYS.redsea.beats.find((b) => b.id === 'sea-morning')!);
    r.at(SPOTS.baba.x - 1.5, SPOTS.baba.z - 1);
    expect(await r.until(() => r.prompts().includes('plane'), 10)).toBe(true);
  }, T);
});

describe('Marsa Sadaf: the day\'s thread', () => {
  it('morning: the bread from the window to Baba\'s hand', async () => {
    const r = await seaRig([planeThePlank, breadForBaba], 'sea-morning');
    r.at(SPOTS.bakery.x, SPOTS.bakery.z - 2);
    expect(await r.until(() => r.prompts().length > 0, 10)).toBe(true);
    r.press(r.prompts()[0]);
    expect(await r.until(() => r.player.hands.item !== null, 15)).toBe(true);
    r.at(SPOTS.baba.x - 1.5, SPOTS.baba.z);
    expect(await r.until(() => r.told() !== null, 40)).toBe(true);
    expect(r.told()).toBe(WORDS.THREAD.endings.bread.text);
    expect(r.player.hands.item).toBeNull();
    expect(r.said.some((l) => l.includes(WORDS.THREAD.give.baba))).toBe(true);
    expect(await settle(r)).toEqual([]);
  }, T);

  it('night: "Baba!" from the terrace edge, and home together', async () => {
    const r = await seaRig(homeWithBaba, 'sea-night');
    r.at(SPOTS.terrace.x, SPOTS.terrace.z + 1);
    expect(await r.until(() => r.prompts().includes('call'), 10)).toBe(true);
    r.press('call');
    expect(await r.until(() => r.said.some((l) => l.includes(WORDS.THREAD.call.baba)), 15)).toBe(true);
    await r.step(6);
    await r.walkTo(SPOTS.home.x, SPOTS.home.z - 3, 40);
    expect(await r.until(() => r.told() !== null, 20)).toBe(true);
    expect(r.told()).toBe(WORDS.THREAD.endings.walked.text);
    expect(await settle(r)).toEqual([]);
  }, T);
});
