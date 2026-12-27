import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { cordon } from '../src/stories/stockholm/cordon';
import { swish } from '../src/stories/stockholm/swish';
import { fika } from '../src/stories/stockholm/fika';
import { slip, SLIP_SPOTS } from '../src/stories/stockholm/slip';
import { herHat, HAT_SPOTS } from '../src/stories/stockholm/hat';
import { BOX_SPOTS, secondBox } from '../src/stories/stockholm/box';
import { practice, PRACTICE_SPOTS } from '../src/stories/stockholm/practice';
import { storyState } from '../src/stories/stockholm/state';
import { darkWindow, WINDOW_SPOTS } from '../src/stories/stockholm/window';
import { crates, HUT_SPOTS } from '../src/stories/stockholm/hut';
import { BOX, CORDON, CRATES, FIKA, HAT, PRACTICE, SLIP, SWISH, WINDOW } from '../src/stories/stockholm/words';
import { clean, over, rig } from './stockholm-stories-rig';

/*
 * Each of Gamla stan's eight moments, met headless with real bodies: every reply, and saying
 * nothing, ends with its own told-back line (design 3.3, word for word); walking off at any
 * point leaves the player's body free; a reset leaves nobody holding anything or walking.
 */

const ms = 60_000;

describe('sth-cordon', () => {
  const meet = async () => {
    const r = await rig(cordon, 'sth-day');
    r.at(26, -10, Math.PI / 2);
    await r.until(() => r.replies().length > 0, 20);
    expect(r.said.join('\n')).toContain(CORDON.ask);
    return r;
  };
  it('the roof crew is asked', async () => {
    const r = await meet();
    r.reply('roof');
    await over(r);
    expect(r.said.join('\n')).toContain(CORDON.roofAnswer);
    expect(r.ending()).toBe(CORDON.endings.roof.text);
    await clean(r);
  }, ms);
  it('she lifts the tape', async () => {
    const r = await meet();
    r.reply('lift');
    await over(r);
    expect(r.said.join('\n')).toContain(CORDON.roofCaught);
    expect(r.ending()).toBe(CORDON.endings.lift.text);
    expect(r.moment.actors[0].person.position.x).toBeGreaterThan(36);
    await clean(r);
  }, ms);
  it('the long way round, at her pace', async () => {
    const r = await meet();
    r.reply('round');
    const b = r.moment.actors[0];
    const gaps: number[] = [];
    for (const [x, z] of [[21, -9], [20.5, 6], [44.5, 6], [44.5, -10]] as const) {
      for (let i = 0; i < 40 && Math.hypot(r.player.person.position.x - x, r.player.person.position.z - z) > 0.3; i++) {
        await r.walk(x, z, 0.5);
        if (r.state() !== 'done') gaps.push(Math.hypot(b.person.position.x - r.player.person.position.x, b.person.position.z - r.player.person.position.z));
      }
    }
    await over(r, 30);
    expect(r.ending()).toBe(CORDON.endings.round.text);
    // He keeps up: never more than a few metres behind at a walking pace.
    // (the first seconds he turns round and catches up; the last, he has arrived and says thanks)
    expect(Math.max(...gaps.slice(6, -6))).toBeLessThan(1.6);
    expect(r.said.join('\n')).toMatch(/anchors|roofs|tape|tin/);
    await clean(r);
  }, ms);
  it('silence, and walking past', async () => {
    const r = await meet();
    await over(r, 40);
    expect(r.ending()).toBe(CORDON.endings.silence.text);
    await clean(r);
    const q = await meet();
    await q.walk(10, -10, 12, 2.2);
    await over(q, 20);
    expect(q.ending()).toBe(CORDON.endings.silence.text);
    await clean(q);
  }, ms);
  it('left half way while she holds the tape: the body is hers again', async () => {
    const r = await meet();
    r.reply('lift');
    await r.until(() => r.player.person.arms.R.weight > 0.5, 10);
    r.leaving.on = true;
    r.at(0, -40);
    await r.step(3);
    await clean(r);
  }, ms);
});

describe('sth-swish', () => {
  const meet = async () => {
    const r = await rig(swish, 'sth-day');
    r.at(8.6, -5.6, Math.PI / 2);
    await r.until(() => r.prompts().includes('buy'), 10);
    r.press('buy');
    await r.until(() => r.replies().length > 0 || r.state() === 'done', 30);
    expect(r.said.join('\n')).toContain(SWISH.give);
    expect(r.player.hands.item?.id).toBe('pepparkakor-2');
    return r;
  };
  it('kept for her aunt', async () => {
    const r = await meet();
    r.reply('take');
    await over(r, 40);
    expect(r.ending()).toBe(SWISH.endings.take.text);
    await clean(r);
  }, ms);
  it('given to the child in the queue', async () => {
    const r = await meet();
    r.reply('child');
    await r.until(() => r.moment.actors[1].hands.item?.id === 'pepparkakor-2', 20);
    expect(r.moment.actors[1].hands.item?.id).toBe('pepparkakor-2');
    await over(r, 40);
    expect(r.ending()).toBe(SWISH.endings.child.text);
    expect(r.said.join('\n')).toContain(SWISH.works);
    // Into her father's bag with it: nobody is left holding anything.
    expect(r.moment.actors[1].hands.item).toBeNull();
    await clean(r);
  }, ms);
  it('paid for anyway, and God jul said', async () => {
    const r = await meet();
    r.press('pay');
    await r.until(() => r.prompts().includes('god-jul'), 5);
    r.press('god-jul');
    await over(r, 40);
    expect(r.ending()).toBe(SWISH.endings.pay.text);
    expect(r.said.join('\n')).toContain(SWISH.godJulBack);
    expect(r.said.join('\n')).toContain(SWISH.thought);
    await clean(r);
  }, ms);
  it('walked on with both bags', async () => {
    const r = await meet();
    await r.walk(-10, 10, 8);
    await over(r, 40);
    expect(r.ending()).toBe(SWISH.endings.silence.text);
    await clean(r);
  }, ms);
});

describe('sth-fika', () => {
  const meet = async () => {
    const r = await rig(fika, 'sth-blue');
    r.at(-6.6, -12, -Math.PI / 2);
    await r.until(() => r.replies().length > 0, 20);
    expect(r.said.join('\n')).toContain(FIKA.ask);
    return r;
  };
  it('lussekatter from the window, eaten walking', async () => {
    const r = await meet();
    r.reply('buns');
    for (const [x, z] of [[-20, -2], [-36, 8], [-41.6, 10.4]] as const) await r.walk(x, z, 14);
    await r.until(() => r.player.hands.item?.id === 'lussekatt-0', 20);
    expect(r.said.join('\n')).toContain(FIKA.window);
    await over(r, 60);
    expect(r.ending()).toBe(FIKA.endings.buns.text);
    await clean(r);
  }, ms);
  it('along to the view, at her pace', async () => {
    const r = await meet();
    r.reply('view');
    const y = r.moment.actors[0];
    const gaps: number[] = [];
    for (let i = 0; i < 30; i++) { await r.walk(-8 - i * 1.5, 30 + i * 3, 1); gaps.push(Math.hypot(y.person.position.x - r.player.person.position.x, y.person.position.z - r.player.person.position.z)); }
    await over(r, 60);
    expect(r.ending()).toBe(FIKA.endings.view.text);
    expect(Math.max(...gaps.slice(8))).toBeLessThan(2.5);
    await clean(r);
  }, ms);
  it('another time', async () => {
    const r = await meet();
    r.reply('later');
    await over(r, 30);
    expect(r.said.join('\n')).toContain(FIKA.deal);
    expect(r.ending()).toBe(FIKA.endings.later.text);
    await clean(r);
  }, ms);
  it('no answer', async () => {
    const r = await meet();
    await over(r, 40);
    expect(r.ending()).toBe(FIKA.endings.silence.text);
    await clean(r);
  }, ms);
});

describe('sth-slip', () => {
  const meet = async () => {
    const r = await rig(slip, 'sth-blue');
    const { seat } = SLIP_SPOTS;
    r.at(seat.x - 0.9, seat.z - 3, Math.PI);
    await r.walk(seat.x - 0.9, seat.z - 1.3, 2);
    await r.until(() => r.replies().length > 0, 20);
    expect(r.said.join('\n')).toContain(SLIP.fine);
    return r;
  };
  it('arm in arm to the bottom', async () => {
    const r = await meet();
    r.reply('arm');
    await r.step(2.5);
    const w = r.moment.actors[0];
    const gaps: number[] = [];
    for (let i = 0; i < 8; i++) { await r.walk(SLIP_SPOTS.seat.x - 0.5, SLIP_SPOTS.seat.z - 1.5 - i * 0.6, 1, 0.8); gaps.push(r.player.person.position.distanceTo(w.person.position)); }
    await r.walk(SLIP_SPOTS.foot.x, SLIP_SPOTS.foot.z - 2, 6, 0.8);
    await over(r, 30);
    expect(r.ending()).toBe(SLIP.endings.arm.text);
    expect(Math.max(...gaps)).toBeLessThan(1.6);
    await clean(r);
  }, ms);
  it('is heard from the foot of the flight, and an arm offered from there waits for Saga to come up', async () => {
    // The way on is at the foot, 11.5 m below her: she was only heard from 9 m, so nobody going
    // by the way on ever met her; and an arm offered from down there was "given" on the spot.
    const r = await rig(slip, 'sth-blue');
    r.at(-11.2, 127, 0);
    await r.until(() => r.replies().length > 0, 30);
    expect(r.said.join('\n')).toContain(SLIP.fine);
    r.reply('arm');
    await r.step(5);
    // Saga says she is coming up, and the quiet marker shows whom to go up to.
    expect(r.said).toContain(`Saga: ${SLIP.coming}`);
    expect([...r.director.marks()].some((m) => m.id === 'sth-slip')).toBe(true);
    expect(r.said.join('\n')).not.toContain(SLIP.bottom);
    expect(r.moment.actors[0].person.seat).not.toBeNull();
    expect(r.ending()).not.toBe(SLIP.endings.arm.text);
    await clean(r);
  }, ms);
  it('stays near until she is up', async () => {
    const r = await meet();
    r.reply('stay');
    await over(r, 30);
    expect(r.ending()).toBe(SLIP.endings.stay.text);
    expect(r.moment.actors[0].person.seat).toBeNull();
    await clean(r);
  }, ms);
  it('tells her about the grit', async () => {
    const r = await meet();
    r.reply('grit');
    await over(r, 30);
    expect(r.said.join('\n')).toContain(SLIP.tack);
    expect(r.ending()).toBe(SLIP.endings.grit.text);
    await clean(r);
  }, ms);
  it('passes by', async () => {
    const r = await meet();
    await r.walk(SLIP_SPOTS.seat.x - 0.9, SLIP_SPOTS.seat.z + 12, 12);
    await over(r, 20);
    expect(r.ending()).toBe(SLIP.endings.silence.text);
    expect(r.moment.actors[0].person.seat).toBeNull();
    await clean(r);
  }, ms);
});

describe('sth-hat', () => {
  const meet = async () => {
    const r = await rig(herHat, 'sth-blue');
    const { marta } = HAT_SPOTS;
    r.at(marta.x - 3, marta.z - 5, 0.5);
    await r.until(() => r.replies().length > 0, 30);
    expect(r.said.join('\n')).toContain(HAT.tell);
    return r;
  };
  const hatBack = async (r: Awaited<ReturnType<typeof meet>>) => {
    const m = r.moment.actors[0].person;
    await r.until(() => {
      const head = m.headPosition(new Vector3());
      const h = r.scene.getObjectByName('marta-hat')!.position;
      return h.distanceTo(head) < 0.12 && !r.moment.actors.some((a) => a.hands.item);
    }, 40);
  };
  it('backs the husband', async () => {
    const r = await meet();
    r.reply('sune');
    await hatBack(r);
    await over(r, 20);
    expect(r.ending()).toBe(HAT.endings.sune.text);
    await clean(r);
  }, ms);
  it('she is laughing: Sune hands her the hat', async () => {
    const r = await meet();
    r.reply('laughing');
    await r.until(() => r.said.join('\n').includes(HAT.hatBack), 10);
    await hatBack(r);
    await over(r, 20);
    expect(r.ending()).toBe(HAT.endings.laughing.text);
    await clean(r);
  }, ms);
  it('the lamp-post is five points', async () => {
    const r = await meet();
    r.reply('kids');
    await over(r, 40);
    expect(r.said.join('\n')).toContain(HAT.five);
    expect(r.sounds).toContain('bell');
    expect(r.ending()).toBe(HAT.endings.kids.text);
    await hatBack(r);
    await clean(r);
  }, ms);
  it('nothing said', async () => {
    const r = await meet();
    await over(r, 40);
    expect(r.ending()).toBe(HAT.endings.silence.text);
    await hatBack(r);
    await clean(r);
  }, ms);
});

describe('sth-box', () => {
  const meet = async () => {
    const r = await rig(secondBox, 'sth-day');
    r.at(84.5, 27, Math.PI);
    await r.until(() => r.replies().length > 0, 20);
    expect(r.said.join('\n')).toContain(BOX.ask);
    return r;
  };
  it('asks the crew to wait', async () => {
    const r = await meet();
    r.reply('ask');
    await over(r, 60);
    expect(r.said.join('\n')).toContain(BOX.hold);
    expect(r.said.join('\n')).toContain(BOX.aboard);
    expect(r.ending()).toBe(BOX.endings.ask.text);
    await clean(r);
  }, ms);
  it('carries the second box from the bike', async () => {
    const r = await meet();
    r.reply('carry');
    const { atBike } = BOX_SPOTS;
    await r.walk(atBike.x - 0.2, atBike.z - 0.6, 14);
    await r.until(() => r.prompts().includes('lift'), 5);
    expect(r.press('lift')).toBe(true);
    await r.until(() => r.carried.at(-1)?.spec.id === 'box-second', 8);
    expect(r.player.hands.item?.id).toBe('box-second');
    await r.walk(85.4, 22.2, 16);
    await r.until(() => r.prompts().includes('put'), 5);
    expect(r.press('put')).toBe(true);
    await over(r, 20);
    expect(r.ending()).toBe(BOX.endings.carry.text);
    await clean(r);
  }, ms);
  it('cannot', async () => {
    const r = await meet();
    r.reply('cannot');
    await over(r, 60);
    expect(r.said.join('\n')).toContain(BOX.himself);
    expect(r.ending()).toBe(BOX.endings.cannot.text);
    await clean(r);
  }, ms);
  it('nothing said', async () => {
    const r = await meet();
    await over(r, 60);
    expect(r.ending()).toBe(BOX.endings.silence.text);
    await clean(r);
  }, ms);
});

describe('sth-practice', () => {
  const meet = async () => {
    const r = await rig(practice, 'sth-blue');
    storyState(r.place).skates.on = true;
    const { alva } = PRACTICE_SPOTS;
    r.at(alva.x + 5, alva.z - 3, -Math.PI / 2);
    await r.until(() => r.replies().length > 0, 20);
    expect(r.said.join('\n')).toContain(PRACTICE.call);
    expect(r.said.join('\n')).toContain(PRACTICE.nearly);
    return r;
  };
  it('not met without skates', async () => {
    const r = await rig(practice, 'sth-blue');
    r.at(PRACTICE_SPOTS.alva.x + 4, PRACTICE_SPOTS.alva.z, 0);
    await r.step(8);
    expect(r.replies()).toEqual([]);
    await clean(r);
  }, ms);
  it('go with them: off onto the mats, a wave', async () => {
    const r = await meet();
    r.reply('go');
    await over(r, 40);
    expect(r.said.join('\n')).toContain(PRACTICE.wave);
    expect(r.ending()).toBe(PRACTICE.endings.go.text);
    await clean(r);
  }, ms);
  it('one more lap, beside her at her speed', async () => {
    const r = await meet();
    r.reply('lap');
    await r.step(2);
    const a = r.moment.actors[0];
    const gaps: number[] = [];
    // Round the ice once, anticlockwise, as a skater goes: an oval, not corners.
    for (let i = 0; i <= 48; i++) {
      const t = (i / 48) * Math.PI * 2;
      await r.walk(Math.cos(t) * 8, -168 - Math.sin(t) * 18, 0.9, 2.3);
      gaps.push(flatGap(a, r.player));
    }
    await r.walk(20, -168, 8);
    await over(r, 10);
    expect(r.ending()).toBe(PRACTICE.endings.lap.text);
    const settled = gaps.slice(8).sort((x, y) => x - y);
    expect(settled[Math.floor(settled.length / 2)]).toBeLessThan(2.5);
    expect(settled[settled.length - 1]).toBeLessThan(5);
    await clean(r);
  }, ms);
  it('at the boards, one hand on the rail', async () => {
    const r = await meet();
    r.reply('boards');
    await over(r, 40);
    expect(r.ending()).toBe(PRACTICE.endings.boards.text);
    await clean(r);
  }, ms);
  it('leaving the ice', async () => {
    const r = await meet();
    await r.walk(20, -168, 10);
    await over(r, 10);
    expect(r.ending()).toBe(PRACTICE.endings.silence.text);
    await clean(r);
  }, ms);
});

const flatGap = (a: { person: { position: Vector3 } }, b: { person: { position: Vector3 } }): number => Math.hypot(a.person.position.x - b.person.position.x, a.person.position.z - b.person.position.z);

describe('sth-window', () => {
  const meet = async () => {
    const r = await rig(darkWindow, 'sth-night');
    const { ingrid } = WINDOW_SPOTS;
    r.at(ingrid.x - 1.2, ingrid.z - 6, 0);
    await r.until(() => r.replies().length > 0, 30);
    expect(r.said.join('\n')).toContain(WINDOW.ask2);
    return r;
  };
  it('holds the ladder; the star goes up', async () => {
    const r = await meet();
    r.reply('ladder');
    await r.until(() => r.prompts().includes('hold'), 10);
    expect(r.press('hold')).toBe(true);
    let arms = 0;
    for (let i = 0; i < 40 && !r.ending(); i++) { await r.step(0.5); arms = Math.max(arms, r.player.person.arms.L.weight + r.player.person.arms.R.weight); }
    await over(r, 20);
    expect(arms).toBeGreaterThan(1.5);
    expect(r.said.join('\n')).toContain(WINDOW.hung);
    expect(r.ending()).toBe(WINDOW.endings.ladder.text);
    await clean(r);
  }, ms);
  it('offered the ladder from 2.8 m: the prompt is there, and waiting never ends without an ending', async () => {
    const r = await meet();
    r.reply('ladder');
    const { ladder } = WINDOW_SPOTS;
    await r.step(4);
    r.at(ladder.x - 2.75, ladder.z + 0.22 - 0.6, Math.PI / 2);
    await r.until(() => r.prompts().includes('hold'), 10);
    expect(r.prompts()).toContain('hold');
    await over(r, 70);
    expect(r.state()).toBe('done');
    expect(r.ending()).toBe(WINDOW.endings.waited.text);
    await clean(r);
  }, ms);
  it('knock first: he says yes', async () => {
    const r = await meet();
    r.reply('knock');
    await over(r, 40);
    expect(r.said.join('\n')).toContain(WINDOW.phone);
    expect(r.sounds).toContain('bell');
    expect(r.ending()).toBe(WINDOW.endings.knock.text);
    await clean(r);
  }, ms);
  it('maybe the dark is his', async () => {
    const r = await meet();
    r.reply('dark');
    await over(r, 30);
    expect(r.said.join('\n')).toContain(WINDOW.buns);
    expect(r.ending()).toBe(WINDOW.endings.dark.text);
    await clean(r);
  }, ms);
  it('nothing said', async () => {
    const r = await meet();
    await over(r, 40);
    expect(r.ending()).toBe(WINDOW.endings.silence.text);
    await clean(r);
  }, ms);
  it('walks off before holding the ladder: no ending, body free', async () => {
    const r = await meet();
    r.reply('ladder');
    await r.until(() => r.prompts().includes('hold'), 10);
    await r.walk(-28, 80, 25);
    await r.step(2);
    expect(r.ending()).toBeUndefined();
    await clean(r);
  }, ms);
});

describe('sth-crates (the day\'s thread)', () => {
  it('carried from the cellar door to the hut', async () => {
    const r = await rig(crates, 'sth-day');
    const { barrel } = HUT_SPOTS;
    r.at(barrel.x - 1.4, barrel.z, Math.PI / 2);
    await r.until(() => r.prompts().includes('pick'), 5);
    expect(r.press('pick')).toBe(true);
    await r.until(() => r.carried.at(-1)?.spec.id === 'thermos-crates', 8);
    expect(r.player.hands.item?.spec.id).toBe('thermos-crates');
    for (const [x, z] of [[-40, -5], [-30, -15], [-6.6, -12]] as const) await r.walk(x, z, 20);
    await r.until(() => r.prompts().includes('put'), 5);
    expect(r.press('put')).toBe(true);
    await over(r, 20);
    expect(r.said.join('\n')).toContain(CRATES.thanks);
    expect(r.ending()).toBe(CRATES.endings.carried.text);
    await clean(r);
  }, ms);
});
