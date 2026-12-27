import type { Ending } from '../../play/moment';

/**
 * Every word Gamla stan's people say, Saga thinks, or the day tells back, in one file so it
 * can be read through, checked against design 3.3 and 3.4 word for word, and handed to the
 * native-speaker review (design 4) as one piece. What is marked "design" is the design's own
 * and changes only when the design does; the rest (people talking among themselves, a word
 * on being passed by, small thoughts) is plain and short on purpose and uses no Swedish
 * beyond design 4's list.
 *
 * An ending's `text` is the design's told-back line, word for word. Its `title` is the short
 * heading the told-back screen and the journal show above it.
 */

const told = (title: string, text: string): Ending => ({ title, text });

/** Saga's name over her own lines. */
export const SAGA = 'Saga';

// ---------------------------------------------------------------- the day's own thread

export const CRATES = {
  title: 'Two thermos crates',
  notice: 'Two crates of thermoses wait by the cellar door.',
  aunt: 'Her aunt',
  pick: 'Pick up the crates',
  put: 'Set the crates on the counter',
  thought: 'Heavier than yesterday. Everyone wants glögg on the last day.',
  thanks: 'Tack, Saga. Now the day can start.',
  /** Her aunt, between customers, while nobody needs her. */
  idle: ['Cups. Where did I put the cups.', 'Last day. I will miss the smell of cloves.', 'Almonds, raisins. Good.'],
  endings: {
    carried: told('The crates', 'You carried the thermos crates from the cellar to the hut.'),
  },
};

// ---------------------------------------------------------------- 1. sth-cordon (design)

export const CORDON = {
  title: 'The tape in Köpmangatan',
  notice: 'In Köpmangatan the pavement is taped off. Snow comes down from a roof in lumps.',
  name: 'Bertil',
  crew: 'The roof',
  /** design */
  ask: 'Lift it for me, will you? I\'ve walked here sixty years.',
  replies: {
    round: 'I\'ll walk you round. It\'s only one lane more.',
    roof: 'Hallå! Can he come through?',
    lift: 'Quick, then.',
  },
  /** design: option 2, from above after a pause. */
  roofAnswer: 'Vänta lite... Okej, gå nu!',
  /** design: option 3, from above. */
  roofCaught: 'Hallå där! ... Okej.',
  /** Said from above to each other while they work, before anyone asks anything. */
  crewIdle: ['Next one!', 'Mind the gutter.', 'Rope.'],
  /** Bertil on the way round, at her pace. design: "he talks about the roofs". */
  roofs: [
    'My father cleared roofs like that. No ropes then.',
    'See the anchors in the walls? Iron. Older than me.',
    'They used to throw the snow straight in the lane. Now there is tape.',
    'Black tin on every roof. It sings when it rains.',
  ],
  thanks: 'Tack. Now I know two lanes.',
  /** Started round with him and gone off: he goes on alone. */
  goOn: 'I can find it from here.',
  /** Passed by without a word: his watch, then the roof. */
  watch: 'Half past.',
  endings: {
    round: told('Round the cordon', 'You walked an old man the long way round a cordon.'),
    roundPart: told('Round the cordon', 'You set off round a cordon with an old man, and he walked the rest himself.'),
    roof: told('The roof crew', 'You asked the roof crew, and they stopped for him.'),
    lift: told('The tape', 'You lifted the tape for him.'),
    silence: told('A cordon', 'You passed a taped-off pavement where an old man was waiting.'),
  },
};

// ---------------------------------------------------------------- 2. sth-swish (design)

export const SWISH = {
  title: 'The extra bag',
  notice: 'At the gingerbread hut a short queue waits, and the man behind the counter is tired.',
  name: 'Göran',
  child: 'The child',
  parent: 'The parent',
  buy: 'Buy a bag of pepparkakor',
  /** design */
  give: 'For your aunt. She minded my hut on Tuesday. Don\'t say it\'s from me, she won\'t take it.',
  replies: {
    take: 'Tack, Göran. She\'ll get it.',
    child: 'This one\'s from Göran.',
  },
  /** design: option 3 is done with E, not said. */
  pay: 'Pay for it anyway',
  /** design: Göran, when the child takes it. */
  works: 'That works too.',
  /** The free line as she leaves (design: not told back). */
  godJul: 'Say "God jul, Göran."',
  godJulLine: 'God jul, Göran.',
  godJulBack: 'God jul, Saga.',
  /** To the queue while he works, before she is at the counter. */
  idle: ['Next. Two bags? Here.', 'Last day. Everything must go.', 'Hearts or pigs? Both are the same dough.'],
  thought: 'Sixty kronor. Sent.',
  endings: {
    take: told('Göran\'s bag', 'You took the extra bag for your aunt.'),
    child: told('Göran\'s bag', 'You gave the extra bag to the next child in the queue.'),
    pay: told('Göran\'s bag', 'You paid for the bag he gave you.'),
    silence: told('Göran\'s bag', 'You went on with both bags.'),
  },
};

// ---------------------------------------------------------------- 3. sth-fika (design)

export const FIKA = {
  title: 'Ska vi ta en fika?',
  notice: 'Someone by the hut is waving. It is Yusuf, from last summer\'s job.',
  name: 'Yusuf',
  /** design */
  ask: 'Saga! Ska vi ta en fika?',
  replies: {
    buns: 'Ja. The window on Västerlånggatan does lussekatter to go.',
    view: 'Come up to the view with me. Bring the coffee.',
    later: 'After New Year? I want the blue hour to myself today.',
  },
  /** design: option 3. */
  deal: 'Deal. Hej då!',
  /** On the way to the bun window, at her pace. */
  walking: ['I have not seen you since August.', 'Are you still at your aunt\'s hut?', 'They do them with raisins. Two each.'],
  window: 'Two lussekatter, please.',
  bun: 'Here. Still warm.',
  /** Along to the view, now and then, as she goes. */
  along: ['It gets dark so fast here.', 'The water looks like ink.', 'Good coffee, at least.', 'I never come up here. I should.'],
  bye: 'Hej då!',
  thought: 'Saffron. It tastes like December.',
  endings: {
    buns: told('Fika', 'You had a fika with Yusuf.'),
    view: told('Fika', 'You took Yusuf along to the view.'),
    later: told('Fika', 'You kept the blue hour for yourself and said another time.'),
    silence: told('Fika', 'You did not answer a question about fika.'),
  },
};

// ---------------------------------------------------------------- 4. sth-box (design)

export const BOX = {
  title: 'The second box',
  notice: 'The winter boat is loading at the ferry berth. A man has a heavy box in his arms.',
  name: 'The man',
  deck: 'The deckhand',
  /** design */
  ask: 'Could you ask them to hold a moment? I\'ve one more on the bike.',
  replies: {
    ask: 'One more box. He\'s right there.',
    carry: 'Which bike? I\'ll bring it.',
    cannot: 'Sorry, I can\'t.',
  },
  /** design: the deckhand to option 1. */
  hold: 'For you, one box.',
  pick: 'Lift the box',
  put: 'Set the box on deck',
  /** The man, once his second box is aboard. */
  aboard: 'That\'s both. Tack.',
  /** Option 3: he goes for it himself. */
  himself: 'No matter. I\'ll run.',
  /** The deckhand while nobody needs him, to the boat or the quay. */
  idle: ['Ice is thick by the bridge today.', 'Two minutes.', 'Mind the gap, it moves.'],
  endings: {
    ask: told('The second box', 'You asked the crew to wait for a man\'s second box.'),
    carry: told('The second box', 'You carried a stranger\'s box to the boat.'),
    cannot: told('The second box', 'You said you could not help.'),
    silence: told('The second box', 'You passed the quay as the boat was loading.'),
  },
};

// ---------------------------------------------------------------- 5. sth-slip (design)

export const SLIP = {
  title: 'Ingen fara',
  notice: 'On the Slussen steps a woman has sat down hard on the ice.',
  name: 'The woman',
  /** design */
  fine: 'Det är ingen fara.',
  replies: {
    arm: 'Take my arm to the bottom. I\'m going down anyway.',
    stay: '(Stay near until she is up.)',
    grit: 'Okej. Det är halt. The left side is gritted.',
  },
  /** design: option 3. */
  tack: 'Tack.',
  /** Saga, from the foot of the flight, once she has offered her arm: she has to go up to her. */
  coming: 'Wait, I\'m coming up.',
  /** At the bottom, arm in arm. */
  bottom: 'Tack. I can manage from here.',
  endings: {
    arm: told('The steps', 'You gave a woman your arm down the steps.'),
    stay: told('The steps', 'You stayed near until she was on her feet.'),
    grit: told('The steps', 'You took her at her word and told her where the grit was.'),
    silence: told('The steps', 'You passed a woman who had slipped and said she was fine.'),
  },
};

// ---------------------------------------------------------------- 6. sth-hat (design)

export const HAT = {
  title: 'Her hat',
  notice: 'By the fire barrel at the rink, children are throwing snowballs.',
  marta: 'Märta',
  sune: 'Sune',
  child: 'A child',
  /** design */
  tell: 'You saw that. Tell them.',
  replies: {
    sune: 'He\'s right. That could have been an eye.',
    laughing: 'She\'s laughing, Sune.',
    kids: 'Hey. Hats are out. The lamp-post is five points.',
  },
  /** design: option 2. */
  hatBack: 'I am. Give me my hat.',
  /** The children, playing before anything happens. */
  idle: ['Missed!', 'My turn.', 'That one was mine!'],
  /** To option 3, the children turning to the lamp-post. */
  five: 'Five points!',
  endings: {
    sune: told('Her hat', 'You backed the husband.'),
    laughing: told('Her hat', 'You pointed out that she was laughing.'),
    kids: told('Her hat', 'You gave the children a different target.'),
    silence: told('Her hat', 'You passed a snowball argument by the rink.'),
  },
};

// ---------------------------------------------------------------- 7. sth-practice (design)

export const PRACTICE = {
  title: 'One more lap',
  notice: 'A girl on the ice keeps trying the same push, while her friends wait at the boards.',
  name: 'Alva',
  friends: 'Her friends',
  /** design */
  nearly: 'I nearly had it. They\'re going for korv. I don\'t know.',
  /** Her friends calling from the boards. */
  call: 'Alva! Korv!',
  replies: {
    go: 'Go with them. The ice will be here.',
    lap: 'One more lap. I\'ll skate it with you.',
    boards: 'Hold the boards and try the push from there.',
  },
  /** On the lap, now and then. */
  lap: ['Left, right. Left.', 'Don\'t look at my feet, I\'ll fall.', 'This is faster than I meant.'],
  wave: 'Hej då!',
  endings: {
    go: told('One more lap', 'You told a beginner the ice would wait.'),
    lap: told('One more lap', 'You skated a lap with a beginner.'),
    boards: told('One more lap', 'You told a beginner to try the push at the boards.'),
    silence: told('One more lap', 'You saw a girl deciding between her friends and one more try.'),
  },
};

// ---------------------------------------------------------------- 8. sth-window (design)

export const WINDOW = {
  title: 'The dark window',
  notice: 'Every window in Prästgatan has a star, except one. A woman stands below it with a paper star and a stepladder.',
  name: 'Ingrid',
  henrik: 'Henrik',
  /** design, in Ingrid's words. */
  ask: 'Henrik up there lost his wife this autumn.',
  ask2: 'Would you help me hang one in the stairwell window for him?',
  replies: {
    ladder: 'I\'ll hold the ladder.',
    knock: 'Knock first. Ask him if he wants it.',
    dark: 'Maybe the dark is how he is doing it this year.',
  },
  holdPrompt: 'Hold the ladder',
  /** design: the entry phone, option 2. */
  phone: '...Yes. Where she had hers. Second landing.',
  /** design: option 3. */
  buns: 'Maybe. I\'ll bring him buns instead.',
  /** Ingrid, before she asks: to the star, to herself. */
  idle: ['Which way up is this thing.', 'Twelve points. It used to have twelve.'],
  hung: 'There.',
  /** Nobody came to hold the ladder after all. */
  later: 'Another evening, then.',
  endings: {
    ladder: told('The dark window', 'You helped hang a star for a neighbour who had none.'),
    knock: told('The dark window', 'You said he should be asked first, and he said yes.'),
    dark: told('The dark window', 'You said the dark window might be his own choice.'),
    silence: told('The dark window', 'You walked a lane of lit windows, and one dark one.'),
    waited: told('The dark window', 'You said you would hold the ladder, and the star waited for another evening.'),
  },
};

// ---------------------------------------------------------------- things to do (design 3.4)

export const DO = {
  skate: {
    title: 'Skating',
    notice: 'Skates for hire at the window by the rink.',
    borrow: 'Borrow skates',
    off: 'Take the skates off',
    tie: 'Laced. Now, the ice.',
    rows: ['On the ice at Kungsträdgården.'],
  },
  sled: {
    title: 'The pulka',
    notice: 'A red pulka at the top of the slope, its cord in the snow.',
    sit: 'Sit on the pulka',
    pull: 'Take the cord',
    leave: 'Leave the pulka',
    off: 'Get off',
    help: 'A and D lean, S brakes, E gets off',
  },
  fire: {
    title: 'The fire barrel',
    notice: 'A fire burns in an oil barrel. People stop to warm their hands.',
    warm: 'Warm your hands',
    /** design: the stranger. */
    cold: 'Vad kallt det är.',
    stranger: 'A stranger',
  },
  glogg: {
    title: 'Glögg',
    notice: 'Glögg in her aunt\'s hut. The sign says alkoholfri.',
    take: 'Take a cup of glögg',
    back: 'Put the cup back',
    thought: 'Almonds at the bottom. Always the best part.',
    sign: 'Glögg, alkoholfri',
  },
  snowball: {
    title: 'Snowballs',
    notice: 'Snow lies thick on the walls and railings.',
    scoop: 'Make a snowball',
    help: 'Hold E to draw back, let go to throw',
    drop: 'Let it go',
  },
  boat: {
    title: 'The winter boat',
    notice: 'A small boat runs through the ice between the berth and the rink.',
    board: 'Board the boat',
    ashore: 'Step back ashore',
    off: 'Step ashore',
    underway: 'Rope off. The boat pushes into the ice.',
    north: 'North quay. The rink is just there.',
    south: 'The ferry berth on Skeppsbron.',
  },
  camera: {
    title: 'A picture',
    notice: 'Some views ask to be kept.',
  },
};

// ---------------------------------------------------------------- the stretches

/** What Saga thinks at the start of each stretch, once, if nothing else is going on. */
export const OPENING = {
  'sth-day': 'Last day at the hut. The crates first.',
  'sth-blue': 'The light is going blue. Up to the heights before it goes.',
  'sth-night': 'Snow, and the whole city lit below. Home now.',
} as const;
