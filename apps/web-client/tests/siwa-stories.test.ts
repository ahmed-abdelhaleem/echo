import { describe, expect, it } from 'vitest';
import { dates } from '../src/stories/siwa/dates';
import { apology } from '../src/stories/siwa/apology';
import { pourTea, stay } from '../src/stories/siwa/camp';
import { cart } from '../src/stories/siwa/cart';
import { sign } from '../src/stories/siwa/sign';
import { tea } from '../src/stories/siwa/tea';
import { words } from '../src/stories/siwa/words';
import { APOLOGY, CAMP, CART, DATES, SALT, TEA, WORDS } from '../src/stories/siwa/spots';
import { clean, fakeCar, rig, type Rig } from './siwa-stories-rig.test';

/*
 * Siwa's people's stories, design 2.3: every outcome of every moment, silence included,
 * writes its told-back line word for word, and each can be left at any point with the body
 * left free and nobody holding anything.
 */

const T = 90_000;

/** Come within `r` metres of a spot from the north-west, then wait for the replies. */
async function meet(x: Rig, spot: { x: number; z: number }, from: { x: number; z: number }, seconds = 60): Promise<boolean> {
  x.at(from.x, from.z);
  await x.step(0.5);
  await x.walkTo(spot.x, spot.z, 6, 1.4);
  return x.until(() => x.replies().length > 0, seconds);
}

const told = (x: Rig): string => x.ending()?.text ?? '';

describe('siwa-dates, the last box', () => {
  const start = async (): Promise<Rig> => {
    const x = await rig(dates, 'siwa-morning');
    expect(await meet(x, DATES.omar, { x: DATES.omar.x - 9, z: DATES.omar.z - 3 })).toBe(true);
    expect(x.said.join('\n')).toContain('Mansour: It\'s yours, Omar, you asked first. I\'m only telling you who else asked.');
    return x;
  };
  it('1: he takes the box he asked for', async () => {
    const x = await start();
    x.reply('mine');
    await x.until(() => !!x.ending(), 20);
    expect(told(x)).toBe('You took the box you had asked for.');
    expect(x.player.hands.item?.id).toBe('date-box');
    // Nobody is left standing at the counter for a box that is gone: the other two go their ways.
    const [, dina, abdel] = x.moment.actors;
    const from = [dina, abdel].map((a) => ({ x: a.person.position.x, z: a.person.position.z }));
    await x.step(8);
    for (const [i, a] of [dina, abdel].entries()) expect(Math.hypot(a.person.position.x - from[i].x, a.person.position.z - from[i].z)).toBeGreaterThan(3);
    await clean(x, expect);
  }, T);
  it('2: it goes to Dina', async () => {
    const x = await start();
    x.reply('dina');
    await x.until(() => !!x.ending(), 30);
    expect(x.said.join('\n')).toContain('Dina: Thank you. He\'ll ask where they\'re from.');
    expect(told(x)).toBe('You gave your box of dates to a visitor for her father.');
    expect(x.moment.actors[1].hands.item?.id).toBe('date-box');
    await clean(x, expect);
  }, T);
  it('3: it completes the order', async () => {
    const x = await start();
    x.reply('order');
    await x.until(() => !!x.ending(), 30);
    expect(x.said.join('\n')).toContain('Ustaz Abdelrahman: I\'ll send you the first box of the next picking.');
    expect(told(x)).toBe('You gave your box of dates to complete a shop\'s order.');
    await clean(x, expect);
  }, T);
  it('silence: the box waits on the counter', async () => {
    const x = await start();
    await x.walkTo(DATES.omar.x + 20, DATES.omar.z - 10, 12, 1.4);
    await x.until(() => !!x.ending(), 10);
    expect(told(x)).toBe('You passed the date shop while a box was waiting.');
    await clean(x, expect);
  }, T);
  it('can be left while the box is being put down', async () => {
    const x = await rig(dates, 'siwa-morning');
    x.at(DATES.omar.x - 9, DATES.omar.z - 3);
    await x.walkTo(DATES.omar.x, DATES.omar.z, 6, 1.4);
    await x.until(() => x.said.length >= 2, 20);
    await x.step(1);
    x.at(DATES.omar.x - 60, DATES.omar.z);
    await x.step(1);
    expect(x.state()).not.toBe('joined');
    await clean(x, expect);
  }, T);
});

describe('siwa-tea, the third glass', () => {
  const start = async (): Promise<Rig> => {
    const x = await rig(tea, 'siwa-afternoon');
    expect(await meet(x, TEA.take, { x: TEA.take.x + 10, z: TEA.take.z + 6 })).toBe(true);
    expect(x.said.join('\n')).toContain('Hagg Suleiman: That makes three, Omar. A man leaves on three.');
    return x;
  };
  it('1: he drinks it walking', async () => {
    const x = await start();
    x.reply('three');
    await x.until(() => !!x.ending(), 20);
    expect(told(x)).toBe('You drank a third glass of Hagg Suleiman\'s tea.');
    expect(x.player.hands.item?.id).toBe('tea-glass');
    // Walks on and sips: the glass empties without stopping.
    await x.walkTo(TEA.take.x + 20, TEA.take.z + 4, 10, 1.4);
    await clean(x, expect);
  }, T);
  it('2: full is full', async () => {
    const x = await start();
    x.reply('full');
    await x.until(() => !!x.ending(), 20);
    expect(x.said.join('\n')).toContain('Hagg Suleiman: Full is full. Go with God.');
    expect(told(x)).toBe('You thanked him and did not take the third glass.');
    expect(x.moment.actors[0].hands.item).toBeNull();
    await clean(x, expect);
  }, T);
  it('3: half a glass without sugar', async () => {
    const x = await start();
    x.reply('half');
    await x.until(() => x.said.some((l) => l.includes('only hot water')) && x.moment.actors[0].hands.item !== null && x.prompts().includes('take'), 30);
    expect(x.said.join('\n')).toContain('Hagg Suleiman: Without sugar it is only hot water.');
    x.press('take');
    await x.until(() => !!x.ending(), 30);
    expect(told(x)).toBe('You asked for half a glass without sugar.');
    await clean(x, expect);
  }, T);
  it('silence: he sets it back on the tray', async () => {
    const x = await start();
    await x.walkTo(TEA.take.x + 25, TEA.take.z + 5, 12, 1.4);
    await x.until(() => !!x.ending(), 10);
    expect(told(x)).toBe('You crossed the square while a man was pouring tea.');
    await clean(x, expect);
  }, T);
});

describe('siwa-words, grandfather is listening', () => {
  const start = async (): Promise<Rig> => {
    const x = await rig(words, 'siwa-morning');
    expect(await meet(x, WORDS.omar, { x: WORDS.omar.x - 8, z: WORDS.omar.z - 8 })).toBe(true);
    expect(x.said.join('\n')).toContain('Yahya: Siwi is for grandparents. School is Arabic, the phone is Arabic, the tourists want English.');
    return x;
  };
  it('1: learn all three', async () => {
    const x = await start();
    x.reply('three');
    await x.until(() => !!x.ending(), 20);
    expect(x.said.join('\n')).toContain('Yahya: Three is a lot of homework.');
    expect(told(x)).toBe('You told Yahya to learn all three.');
    await clean(x, expect);
  }, T);
  it('2: he is not wrong', async () => {
    const x = await start();
    x.reply('right');
    await x.until(() => !!x.ending(), 20);
    expect(x.said.join('\n')).toContain('Geddi: He is not wrong.');
    expect(told(x)).toBe('You said Yahya was not wrong.');
    await clean(x, expect);
  }, T);
  it('3: the jackal, with only the one word shown', async () => {
    const x = await start();
    x.reply('jackal');
    await x.until(() => !!x.ending(), 20);
    const geddi = x.said.filter((l) => l.startsWith('Geddi:'));
    expect(geddi).toEqual(['Geddi: ... azidi ...']);
    expect(told(x)).toBe('You asked your grandfather for the story about the jackal.');
    await clean(x, expect);
  }, T);
  it('silence, holding the rope end for them', async () => {
    const x = await start();
    expect(x.press('rope')).toBe(true);
    await x.step(1);
    await x.until(() => !!x.ending(), 40);
    expect(told(x)).toBe('You worked beside them while they talked about words.');
    // He lets go by walking off: nothing holds him.
    await x.walkTo(WORDS.omar.x - 10, WORDS.omar.z - 6, 4, 1.4);
    await clean(x, expect);
  }, T);
});

describe('siwa-apology, dates walk faster than words', () => {
  const start = async (): Promise<Rig> => {
    const x = await rig(apology, 'siwa-afternoon');
    expect(await meet(x, APOLOGY.omar, { x: APOLOGY.omar.x - 10, z: APOLOGY.omar.z - 2 })).toBe(true);
    expect(x.said.join('\n')).toContain('Hagg Idris: Take these to Abu Bakr. Say they are from the channel.');
    return x;
  };
  it('1: he carries the basket to the gate', async () => {
    const x = await start();
    x.reply('carry');
    await x.until(() => x.player.hands.item?.id === 'basket' && !x.moment.actors[0].hands.item, 20);
    expect(x.player.hands.item?.id).toBe('basket');
    await x.walkTo(APOLOGY.before.x, APOLOGY.before.z, 50, 1.4);
    expect(x.press('give')).toBe(true);
    await x.until(() => !!x.ending(), 30);
    expect(x.said.join('\n')).toContain('Abu Bakr: Tell him the water runs both ways.');
    expect(told(x)).toBe('You carried an apology from one neighbour to the other.');
    expect(x.player.hands.item).toBeNull();
    expect(x.moment.actors[1].hands.item).toBeNull();
    await clean(x, expect);
  }, T);
  it('2: Idris walks along at his speed and says it himself', async () => {
    const x = await start();
    x.reply('walk');
    // Along the bank to the garden track and down it, where he waits by his fence.
    await x.walkTo(100.4, 30.5, 20, 1.4);
    await x.walkTo(100.4, APOLOGY.round[1].z - 3, 20, 1.4);
    await x.until(() => x.moment.actors[0].person.position.x > APOLOGY.round[1].x - 0.6, 30);
    // A brisk walk on down the track to the gate: he keeps up.
    const route = [{ x: 100.4, z: 78 }, { x: APOLOGY.before.x, z: APOLOGY.before.z }];
    const gaps: number[] = [];
    for (const p of route) {
      for (let i = 0; i < 40; i++) {
        await x.walkTo(p.x, p.z, 1, 2.2);
        gaps.push(Math.hypot(x.moment.actors[0].person.position.x - x.player.person.position.x, x.moment.actors[0].person.position.z - x.player.person.position.z));
        if (Math.hypot(p.x - x.player.person.position.x, p.z - x.player.person.position.z) < 0.3) break;
      }
    }
    expect(gaps.length).toBeGreaterThan(12);
    // (The last is at the gate, where he steps up beside Omar to say it.)
    expect(Math.max(...gaps.slice(4, -1))).toBeLessThan(2.5);
    await x.until(() => !!x.ending(), 40);
    expect(x.said.join('\n')).toContain('Hagg Idris: They are from the channel.');
    expect(told(x)).toBe('You walked a neighbour to the gate so he could say it himself.');
    // Abu Bakr has taken it in through his gate and set it down: his now, and nobody left holding it.
    expect(x.moment.actors[1].hands.item).toBeNull();
    expect(x.moment.actors[1].person.position.x).toBeGreaterThan(APOLOGY.posts[0].x);
    await clean(x, expect);
  }, T);
  it('2, then he stays where he is: Idris takes the basket back over the wall', async () => {
    const x = await start();
    x.reply('walk');
    await x.until(() => !!x.ending(), 120);
    expect(told(x)).toBe('You passed a man holding a basket of dates.');
    expect(x.moment.actors[0].hands.item).toBeNull();
    await clean(x, expect);
  }, T);
  it('3: it keeps for the festival', async () => {
    const x = await start();
    x.reply('wait');
    await x.until(() => !!x.ending(), 20);
    expect(x.said.join('\n')).toContain('Hagg Idris: Ten months is long for a basket.');
    expect(told(x)).toBe('You said it could wait for the festival.');
    expect(x.moment.actors[0].hands.item).toBeNull();
    await clean(x, expect);
  }, T);
  it('silence: the basket stays on the wall', async () => {
    const x = await start();
    await x.walkTo(APOLOGY.omar.x + 20, APOLOGY.omar.z - 3, 12, 1.4);
    await x.until(() => !!x.ending(), 15);
    expect(told(x)).toBe('You passed a man holding a basket of dates.');
    await clean(x, expect);
  }, T);
  it('can be left while carrying the basket', async () => {
    const x = await start();
    x.reply('carry');
    await x.until(() => x.player.hands.item?.id === 'basket' && !x.moment.actors[0].hands.item, 20);
    await x.step(1);
    x.at(-150, -100);
    await x.step(1);
    expect(x.ending()).toBeNull();
    await clean(x, expect);
  }, T);
});

describe('siwa-sign, the sign at the pool', () => {
  const start = async (): Promise<Rig> => {
    const x = await rig(sign, 'siwa-afternoon');
    expect(await meet(x, SALT.omar, { x: SALT.omar.x + 10, z: SALT.omar.z + 4 })).toBe(true);
    expect(x.said.join('\n')).toContain('Visitor: Does that say closed?');
    return x;
  };
  /** She gets out, walks round and lies on the second pool. */
  const moved = async (x: Rig): Promise<void> => {
    const her = x.moment.actors[0].person;
    expect(await x.until(() => her.position.z < SALT.second.z1 && Math.hypot(her.position.x - SALT.floater2.x, her.position.z - SALT.floater2.z) < 0.3 && !!her.seat, 120)).toBe(true);
    // Lying on the water, not standing in it.
    expect(her.seat).not.toBeNull();
  };
  it('1: he reads it and shows them the open pool', async () => {
    const x = await start();
    x.reply('read');
    await x.until(() => !!x.ending(), 20);
    expect(told(x)).toBe('You read the sign for the visitors and showed them the open pool.');
    await moved(x);
    await clean(x, expect);
  }, T);
  it('2: the foreman says where', async () => {
    const x = await start();
    x.reply('saleh');
    await x.until(() => !!x.ending(), 20);
    expect(x.said.join('\n')).toContain('Amm Saleh: The second, the second. Here she\'s in front of my saw.');
    expect(told(x)).toBe('You sent the visitors to the man whose work it was.');
    await clean(x, expect);
  }, T);
  it('3: a minute, and the foreman moves along', async () => {
    const x = await start();
    x.reply('minute');
    await x.until(() => !!x.ending(), 20);
    expect(told(x)).toBe('You let her float a minute and told the foreman.');
    const saleh = x.moment.actors[2].person;
    await x.until(() => Math.hypot(saleh.position.x - SALT.salehFar.x, saleh.position.z - SALT.salehFar.z) < 0.6, 40);
    expect(Math.hypot(saleh.position.x - SALT.salehFar.x, saleh.position.z - SALT.salehFar.z)).toBeLessThan(0.6);
    await moved(x);
    await clean(x, expect);
  }, T);
  it('silence', async () => {
    const x = await start();
    await x.walkTo(SALT.omar.x + 25, SALT.omar.z + 5, 12, 1.4);
    await x.until(() => !!x.ending(), 15);
    expect(told(x)).toBe('You passed the pools while visitors were floating.');
    await clean(x, expect);
  }, T);
});

describe('siwa-cart, Hamza\'s last fare', () => {
  const start = async (): Promise<Rig> => {
    const x = await rig(cart, 'siwa-night');
    expect(await meet(x, { x: CART.hamza.x - 1, z: CART.hamza.z + 1.2 }, { x: CART.hamza.x + 10, z: CART.hamza.z + 3 })).toBe(true);
    expect(x.said.join('\n')).toContain('Hamza: Omar! Thirty pounds to your door. I\'m cold anyway.');
    return x;
  };
  it('1: he rides to Hamza\'s corner, at the donkey\'s walk, in at most 25 s', async () => {
    const x = await start();
    x.reply('ride');
    await x.until(() => !!x.player.person.seat, 20);
    const t0 = x.player.person.position.clone();
    let seconds = 0;
    while (x.player.person.seat && seconds < 40) { await x.step(0.5); seconds += 0.5; }
    expect(seconds).toBeLessThanOrEqual(25);
    expect(x.player.person.position.distanceTo(t0)).toBeGreaterThan(20);
    expect(Math.abs(x.player.person.position.x - CART.corner.x)).toBeLessThan(4);
    await x.until(() => !!x.ending(), 20);
    expect(told(x)).toBe('You rode Hamza\'s cart to his own street.');
    await clean(x, expect);
  }, T);
  it('1, got off early with E', async () => {
    const x = await start();
    x.reply('ride');
    await x.until(() => !!x.player.person.seat, 20);
    await x.step(6);
    x.key.now = 'E';
    // He pays from the bench, where Hamza's hand is in reach, and then climbs down.
    await x.until(() => x.player.person.seat === null, 8);
    expect(x.player.person.seat).toBeNull();
    await x.until(() => !!x.ending(), 20);
    expect(told(x)).toBe('You rode part of the way on Hamza\'s cart.');
    await clean(x, expect);
  }, T);
  it('2: he pays and does not ride', async () => {
    const x = await start();
    x.reply('pay');
    await x.until(() => !!x.ending(), 20);
    expect(told(x)).toBe('You paid Hamza without riding.');
    expect(x.player.hands.item).toBeNull();
    await clean(x, expect);
  }, T);
  it('3: the cart goes at his speed to the corner', async () => {
    const x = await start();
    x.reply('walk');
    await x.step(3);
    // Walks briskly on along the kerb: the cart keeps with him, the donkey trotting.
    const gaps: number[] = [];
    while (Math.abs(x.player.person.position.x - CART.corner.x - 0.5) > 0.2 && gaps.length < 30) {
      await x.walkTo(CART.corner.x + 0.5, CART.corner.z + 1.4, 1, 2.4);
      const h = x.moment.actors[0].person.position;
      gaps.push(Math.hypot(h.x - x.player.person.position.x, h.z - x.player.person.position.z));
    }
    expect(gaps.length).toBeGreaterThan(8);
    expect(Math.max(...gaps.slice(2))).toBeLessThan(3.5);
    await x.until(() => !!x.ending(), 20);
    expect(told(x)).toBe('You walked Hamza to his corner.');
    await clean(x, expect);
  }, T);
  it('3, then he stays where he is: Hamza drives on home alone', async () => {
    const x = await start();
    x.reply('walk');
    await x.until(() => !!x.ending(), 60);
    expect(told(x)).toBe('You passed a boy and his cart on Market Road.');
    await clean(x, expect);
  }, T);
  it('silence', async () => {
    const x = await start();
    await x.walkTo(CART.hamza.x + 30, CART.hamza.z + 2, 14, 1.4);
    await x.until(() => !!x.ending(), 15);
    expect(told(x)).toBe('You passed a boy and his cart on Market Road.');
    await clean(x, expect);
  }, T);
});

describe('siwa-stay, the cold side of the fire', () => {
  const start = async (): Promise<Rig> => {
    const x = await rig(stay, 'siwa-night', { car: fakeCar() });
    expect(await meet(x, { x: CAMP.leila.x + 1.2, z: CAMP.leila.z - 1.6 }, { x: CAMP.fire.x + 3, z: CAMP.fire.z - 9 })).toBe(true);
    expect(x.said.join('\n')).toContain('Leila: I can\'t feel my feet. Don\'t tell him, he\'s waited all year for this sky.');
    return x;
  };
  it('1: he fetches the blanket from the car', async () => {
    const x = await start();
    x.reply('blanket');
    await x.until(() => x.prompts().includes('blanket'), 10);
    expect(x.press('blanket')).toBe(true);
    // In hand (the pick-up done) before he walks back with it.
    await x.until(() => x.prompts().includes('wrap'), 10);
    expect(x.player.hands.item?.id).toBe('blanket');
    await x.walkTo(CAMP.leila.x + 1, CAMP.leila.z - 1, 12, 1.4);
    expect(x.press('wrap')).toBe(true);
    await x.until(() => !!x.ending(), 20);
    expect(told(x)).toBe('You fetched a blanket for a cold guest.');
    expect(x.player.hands.item).toBeNull();
    await clean(x, expect);
  }, T);
  it('2: she waits in the car', async () => {
    const x = await start();
    x.reply('car');
    await x.until(() => !!x.ending(), 30);
    expect(told(x)).toBe('You offered a cold guest the car and its heater.');
    expect((x.place.vehicles![0] as unknown as { inside: unknown[] }).inside).toContain(x.moment.actors[1]);
    await clean(x, expect);
    expect((x.place.vehicles![0] as unknown as { inside: unknown[] }).inside).not.toContain(x.moment.actors[1]);
  }, T);
  it('3: she moves out of the wind, onto the log', async () => {
    const x = await start();
    x.reply('lee');
    await x.until(() => !!x.ending(), 30);
    expect(told(x)).toBe('You moved a cold guest out of the wind.');
    const her = x.moment.actors[1].person;
    expect(Math.hypot(her.position.x - CAMP.log.x, her.position.z - CAMP.log.z)).toBeLessThan(1.2);
    expect(her.position.z).toBeLessThan(CAMP.fire.z);
    await clean(x, expect);
  }, T);
  it('silence', async () => {
    const x = await start();
    await x.step(32);
    await x.until(() => !!x.ending(), 10);
    expect(told(x)).toBe('You poured tea and said nothing about the cold.');
    await clean(x, expect);
  }, T);
});

describe('pouring tea at the camp', () => {
  it('pours a glass each, hands them over, each says a line, the pot back on the embers', async () => {
    const x = await rig(pourTea, 'siwa-night');
    x.at(CAMP.pot.x - 1.2, CAMP.pot.z - 1.2);
    await x.step(0.5);
    await x.until(() => x.prompts().includes('pot'), 5);
    expect(x.press('pot')).toBe(true);
    // E held at each glass.
    for (let t = 0; t < 30 && !x.prompts().includes('glass'); t++) {
      if (!x.key.now) x.key.now = 'E';
      await x.step(1);
    }
    await x.until(() => x.prompts().includes('glass'), 20);
    for (const who of ['jonas', 'leila']) {
      expect(x.press('glass')).toBe(true);
      await x.until(() => x.player.hands.item !== null, 10);
      await x.until(() => x.prompts().includes(who), 5);
      expect(x.press(who)).toBe(true);
      await x.until(() => x.player.hands.item === null, 10);
      await x.step(3);
      await x.until(() => x.prompts().includes('glass') || who === 'leila', 5);
    }
    expect(x.said.join('\n')).toContain('Jonas: It\'s sweeter than the sky.');
    expect(x.said.join('\n')).toContain('Leila: Both hands. Thank you.');
    await clean(x, expect);
  }, T);
});
