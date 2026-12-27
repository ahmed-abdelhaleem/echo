import type { MomentBuilder, MomentStage } from '../play/moment';
import { fromSeason } from './common';
import { quiet } from './season-kit';
import { Phone, releasePhone, whenCalm } from './phone';

const ID = 'mother';

/** Vignette 11: Mum rings in the afternoon. At the wheel it is hands-free and her voice is in the car. */
export const mother: MomentBuilder = async (c) => {
  const noor = c.place.actors.find((a) => a.name === c.place.playerName)!;
  const phone = new Phone(c.place.scene);
  let stage: MomentStage | null = null;
  return {
    id: ID, title: 'Mum calls', notice: 'Your phone is ringing. It is your mother.',
    beats: ['afternoon'], at: () => noor.person.position, radius: Infinity, leave: Infinity, actors: [],
    endings: {
      listened: fromSeason(11, 1, 'You let her tell it', "She tells the whole story. You tell her you're glad she's okay. You don't say the part about wanting to know sooner."),
      sooner: fromSeason(11, 2, 'You said you wished you had known', "'I know,' she says. 'I didn't want to make it bigger than it was.' You sit with that."),
      relieved: fromSeason(11, 3, 'Relief first', 'You end the call warm. The other thing can wait.'),
      both: fromSeason(11, 4, 'Relieved, and honest about it', "A short silence. Then: 'You're right. I'm sorry.' The apology feels real."),
    },
    run: async (s) => {
      stage = s;
      const mum = (text: string): Promise<void> => s.say(phone.voice, 'Mum', text);
      const me = (text: string): Promise<void> => s.say(s.player, 'Noor', text);
      try {
        await whenCalm(s, ID, 110, { driving: true });
        let answered: string | null = null;
        for (let ring = 0; ring < 6 && !answered; ring++) {
          s.sound('call', phone.voice);
          if (ring === 0) quiet(s.think('Mum. You never called her back this morning.'));
          answered = await s.offer([{ id: 'answer', label: s.car ? 'Answer, hands-free' : 'Answer the phone' }], (waited) => waited > 2.6);
        }
        if (!answered) { await s.think('It stops ringing. You will call her back.'); return null; }
        if (!s.car) await phone.take(s, 'ear');
        await mum("Hello, love. I have something to tell you and I don't want you to be alarmed.");
        await mum("I'm fine. Completely fine. It's about a test. The result came back fine.");
        await mum("It was two weeks ago. I didn't want you worrying over nothing.");
        const said = await s.offer([
          { id: 'listened', label: 'Listen. Let her explain.' },
          { id: 'sooner', label: 'Say you wish she had told you sooner.' },
          { id: 'relieved', label: 'Be relieved first.' },
        ], (waited) => waited > 14);
        if (said === null || said === 'listened') {
          if (said === null) await mum('You have gone quiet. It really was nothing, love.');
          await mum('The doctor was lovely. Younger than your cousin, I swear.');
          await me("I'm glad you're okay, Mum.");
          await mum('Me too. Now. Are you eating properly?');
          return 'listened';
        }
        if (said === 'sooner') {
          await me("I'm glad. But I wish you'd told me sooner.");
          await mum("I know. I didn't want to make it bigger than it was.");
          return 'sooner';
        }
        await me("Oh, Mum. I'm so relieved.");
        await mum('So am I. I nearly told you at Easter.');
        const more = await s.offer([{ id: 'both', label: 'Say hiding it was harder than knowing.' }], (waited) => waited > 9);
        if (more) {
          await me('Not knowing was harder than knowing would have been.');
          await s.time.wait(1.6);
          await mum("You're right. I'm sorry.");
          return 'both';
        }
        await mum('Go on, you are busy. Love you.');
        return 'relieved';
      } finally {
        phone.putAwaySoon();
        releasePhone(ID);
      }
    },
    update: (dt) => phone.update(dt, stage),
    reset: () => { phone.clear(); releasePhone(ID); stage = null; },
  };
};
