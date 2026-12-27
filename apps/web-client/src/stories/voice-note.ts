import type { MomentBuilder, MomentStage } from '../play/moment';
import { fromSeason } from './common';
import { quiet } from './season-kit';
import { Phone, releasePhone, typeOut, whenCalm } from './phone';

const ID = 'voice-note';

/** Vignette 17: a voice note from Mara after dinner, something funny from work. */
export const voiceNote: MomentBuilder = async (c) => {
  const noor = c.place.actors.find((a) => a.name === c.place.playerName)!;
  const phone = new Phone(c.place.scene);
  let stage: MomentStage | null = null;
  return {
    id: ID, title: 'A voice note from Mara', notice: 'Mara sent a voice note. Not about Thursday.',
    beats: ['evening'], at: () => noor.person.position, radius: Infinity, leave: Infinity, actors: [],
    endings: {
      voice: fromSeason(17, 1, 'You sent one back', "The thing you were going to do doesn't matter. This does."),
      text: fromSeason(17, 2, 'You wrote back', 'She sends a laughing emoji. Connection made, different shape.'),
      later: fromSeason(17, 3, 'You kept it for later', "You do send it. Three hours later, she's already asleep."),
    },
    run: async (s) => {
      stage = s;
      const mara = (text: string): Promise<void> => s.say(phone.voice, 'Mara', text);
      try {
        await whenCalm(s, ID, 40, {});
        s.sound('signal', phone.voice);
        await s.time.wait(1.2);
        // Held to the ear to listen while walking; read on the screen while driving.
        await phone.take(s, 'ear');
        await mara('Okay. So the printer jams. Again. And Dev says, leave it, I know printers.');
        await mara('He takes it apart with a spoon. A soup spoon. From the kitchen.');
        await mara('Now it prints only in pink. Everything. The invoices. Pink!');
        await mara('Your turn. Tell me something from your day.');
        await phone.hold(s, 'read');
        quiet(s.think('You were about to do something. You cannot quite remember what.'));
        const said = await s.offer([
          { id: 'voice', label: 'Send back a voice note. Match her energy.' },
          { id: 'text', label: 'Send a text. Warm but brief.' },
          { id: 'later', label: 'Later, when you can give it proper attention.' },
        ], (waited) => waited > 22);
        if (said === 'voice') {
          await phone.hold(s, 'mouth');
          await s.say(s.player, 'Noor', 'A spoon. Mara. A soup spoon. I need to meet Dev.');
          await s.say(s.player, 'Noor', 'My day? I walked through town and nobody jammed anything. Thursday!');
          s.sound('sent', phone.voice);
          await phone.hold(s, 'read');
          await s.time.wait(2);
        } else if (said === 'text') {
          await typeOut(s, phone, 6);
          await s.time.wait(2.4);
          s.sound('signal', phone.voice);
          await mara('[a laughing face]');
        } else await s.think('Later. Properly. When you can do it justice.');
        await phone.away(s);
        return said ?? 'later';
      } finally {
        phone.putAwaySoon();
        releasePhone(ID);
      }
    },
    update: (dt) => phone.update(dt, stage),
    reset: () => { phone.clear(); releasePhone(ID); stage = null; },
  };
};
