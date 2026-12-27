import { SPOTS } from '../places/town-plan';
import type { MomentBuilder, MomentStage } from '../play/moment';
import { fromSeason } from './common';
import { quiet } from './season-kit';
import { Phone, releasePhone, typeOut, whenCalm } from './phone';

const ID = 'mara-thursday';

/** Vignette 8: Mara asks about Thursday, and whether she can bring someone. Read while walking. */
export const maraThursday: MomentBuilder = async (c) => {
  const noor = c.place.actors.find((a) => a.name === c.place.playerName)!;
  const phone = new Phone(c.place.scene);
  let stage: MomentStage | null = null;
  // Half way out along the pier is a good place to read a message.
  const onPier = (): boolean => Math.abs(noor.person.position.x - SPOTS.pierFoot.x) < 4 && noor.person.position.z > SPOTS.pierFoot.z + 12 && noor.person.position.z < SPOTS.pierHead.z - 12;
  return {
    id: ID, title: 'A message from Mara', notice: 'Your phone buzzed. Mara, about Thursday.',
    beats: ['afternoon'], at: () => noor.person.position, radius: Infinity, leave: Infinity, actors: [],
    endings: {
      both: fromSeason(8, 1, 'Yes to both', "You type 'of course, yes!' and you actually do mean it. Mostly."),
      catchUp: fromSeason(8, 2, 'Yes, and a word about catching up', "She sends back a heart. 'Next week just us, promise.'"),
      justUs: fromSeason(8, 3, 'Just the two of you on Thursday', "She says 'totally get it.' You feel protective of the evening and mildly guilty about it."),
      later: fromSeason(8, 4, 'You answered later', "The message sits unread for two hours. By then it's easy: yes to both."),
    },
    run: async (s) => {
      stage = s;
      try {
        await whenCalm(s, ID, 45, { early: onPier });
        s.sound('signal', phone.voice);
        await s.time.wait(1.2);
        await phone.take(s, 'read');
        await s.say(phone.voice, 'Mara', 'Are we still on for Thursday? Also can I bring someone?');
        await s.say(phone.voice, 'Mara', "It's kind of new.");
        quiet(s.think('You were looking forward to Thursday. To it being just you two.'));
        const said = await s.offer([
          { id: 'both', label: 'Yes to both. Mean it.' },
          { id: 'catchUp', label: 'Yes, but say you wanted to catch up properly.' },
          { id: 'justUs', label: 'Yes to Thursday. Gently no to the someone.' },
        ], (waited) => waited > 24);
        if (said === null) {
          await s.think('Later. You need a minute to know how you feel about it.');
          await phone.away(s);
          return 'later';
        }
        await typeOut(s, phone, said === 'both' ? 4 : 9);
        await s.time.wait(2.5);
        s.sound('signal', phone.voice);
        if (said === 'both') await s.say(phone.voice, 'Mara', 'Yay!! You will like them. I think.');
        if (said === 'catchUp') await s.say(phone.voice, 'Mara', 'Next week just us, promise.');
        if (said === 'justUs') await s.say(phone.voice, 'Mara', 'totally get it.');
        await phone.away(s);
        return said;
      } finally {
        phone.putAwaySoon();
        releasePhone(ID);
      }
    },
    update: (dt) => phone.update(dt, stage),
    reset: () => { phone.clear(); releasePhone(ID); stage = null; },
  };
};
