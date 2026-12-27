import { SPOTS } from '../places/town-plan';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { fromSeason } from './common';
import { quiet } from './season-kit';
import { Phone, releasePhone, typeOut, whenCalm } from './phone';

const ID = 'goodnight';

/** Vignette 18: past midnight, on the way to the lighthouse, Mum might like a goodnight. */
export const goodnight: MomentBuilder = async (c) => {
  const noor = c.place.actors.find((a) => a.name === c.place.playerName)!;
  const phone = new Phone(c.place.scene);
  let stage: MomentStage | null = null;
  // Out along the coast, past the last of the town.
  const onTheWay = (): boolean => noor.person.position.x > 110 && Math.hypot(noor.person.position.x - SPOTS.lighthouse.x, noor.person.position.z - SPOTS.lighthouse.z) > 25;
  return {
    id: ID, title: 'Goodnight', notice: 'You think about calling your mother back.',
    beats: ['late'], at: () => noor.person.position, radius: Infinity, leave: Infinity, actors: [],
    endings: {
      call: fromSeason(18, 1, 'You called her', "It isn't long. She sounds happy to hear from you. That was the right call."),
      text: fromSeason(18, 2, 'You texted her', 'She texts back a picture of the cat. This is also fine.'),
      tomorrow: fromSeason(18, 3, 'You left it for tomorrow', "You will. You think about her more than she knows."),
    },
    run: async (s) => {
      stage = s;
      const mum = (text: string): Promise<void> => s.say(phone.voice, 'Mum', text);
      try {
        await whenCalm(s, ID, 45, { early: onTheWay, driving: true });
        quiet(s.think('Mum would like a goodnight. Not the whole conversation again. Just goodnight.'));
        const said = await s.offer([
          { id: 'call', label: 'Call her. It does not have to be long.' },
          ...(s.car ? [] : [{ id: 'text', label: 'Text her. Something brief and warm.' }]),
          { id: 'tomorrow', label: 'Leave it. Call tomorrow.' },
        ], (waited) => waited > 20);
        if (said === null || said === 'tomorrow') {
          if (said) await s.think('Tomorrow, then. Properly.');
          return 'tomorrow';
        }
        if (said === 'text') {
          await phone.take(s, 'read');
          await typeOut(s, phone, 4);
          await s.time.wait(3);
          s.sound('signal', phone.voice);
          await mum('[a photo: the cat, asleep on your old jumper]');
          await phone.away(s);
          return 'text';
        }
        if (!s.car) await phone.take(s, 'ear');
        s.sound('call', phone.voice);
        await s.time.wait(2.4);
        await mum("Hello? Noor? It's late, is everything alright?");
        await s.say(s.player, 'Noor', 'Everything is fine. I just wanted to say goodnight.');
        await mum('Oh. Well. Goodnight, sweetheart. Thank you for calling.');
        await mum('Wrap up, it is cold by the sea.');
        await phone.away(s);
        return 'call';
      } finally {
        phone.putAwaySoon();
        releasePhone(ID);
      }
    },
    update: (dt) => phone.update(dt, stage),
    reset: () => { phone.clear(); releasePhone(ID); stage = null; },
  };
};
