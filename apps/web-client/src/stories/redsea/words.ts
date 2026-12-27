import type { Ending } from '../../play/moment';

/**
 * Every word Marsa Sadaf's people say, Yara thinks, or the day tells back, in one place so it
 * can be read through, checked against design 1.3 and 1.4 word for word, and handed to the
 * native-speaker review (design 4) as one file. Lines marked "design" are the design's own and
 * must not be edited here without the design changing first; the rest (small talk between
 * people, a word on being passed by) is plain and short on purpose.
 *
 * An ending's `text` is the design's told-back line, word for word. Its `title` is a short
 * heading for the journal and the told-back screen.
 */

const told = (title: string, text: string): Ending => ({ title, text });

// ---------------------------------------------------------------- the day's own thread

export const THREAD = {
  /** The bakery window, morning. */
  baker: { name: 'Amm Sobhy', hello: 'Sabah el-kheir, Yara. Still hot, mind.' },
  bread: { prompt: 'Take the bread', thought: 'Still warm. Baba will eat it standing, like always.' },
  /** The boatyard, morning: Baba takes the bread. */
  give: { prompt: 'Give Baba the bread', baba: 'Sabah el-kheir, ya Yara. Bread first, then the world.' },
  /** The ahwa, night. */
  call: { prompt: 'Call "Baba!"', yara: 'Baba!', baba: 'Coming. Yalla.', sees: 'Yara? Here, habibti.' },
  /** The objective line once the thread's first part is done (MomentStage.objective). */
  objective: {
    fed: 'Baba has his bread. The morning is yours; the afternoon is through the boatyard gate.',
    home: 'Walk home with Baba, past the plaza to Sharia El Souk.',
    alone: 'Baba went on home ahead. Home is on Sharia El Souk, by the bakery.',
  },
  homeward: ['The wind turned at four, like Fathy said.', 'Your mother wants fish tomorrow. Gaber will have some.', 'Karim came by the yard. He looked happy.'],
  leftBehind: 'Go on, I\'ll catch you up.',
  endings: {
    bread: told('Breakfast for Baba', 'You took the bread from the bakery window to your father in the boatyard.'),
    walked: told('Home with Baba', 'You called your father from the edge of the ahwa\'s terrace, and he walked home beside you.'),
    part: told('Part of the way with Baba', 'You called your father from the ahwa, and he walked part of the way home with you.'),
  },
};

// ---------------------------------------------------------------- 1. sea-wind (design)

export const WIND = {
  title: 'The north wind',
  notice: 'At the slip by the quay a young man stands by a small boat while an older one watches from his deck.',
  sayed: 'Sabah el-kheir, Yara. One hand on the stern, that\'s all. Inside the light, one hour.',
  fathy: 'Sabah en-nur. The wind doesn\'t read your order, Sayed.',
  replies: { push: 'Help him push off.', captain: 'The captain knows this wind.', nets: 'Mend nets with Amm Gaber today. I\'ll ask Baba if there\'s paid work at the yard.' },
  pushPrompt: 'Hands on the transom',
  baba: 'Send him after lunch.',
  /** Small talk while nobody is near, and after. */
  idle: ['Fathy, one hour.', 'One hour is how it starts.', 'The hotel wants the fish by two.'],
  endings: {
    push: told('The small boat', 'You helped Sayed launch the small boat.'),
    captain: told('The wind', 'You said the captain knew the wind, and the boat stayed in.'),
    nets: told('A day\'s work ashore', 'You pointed Sayed to a day\'s work ashore.'),
    silence: told('Two men and the wind', 'You passed the slip while two men talked about the wind.'),
  },
};

// ---------------------------------------------------------------- 2. sea-boat (design)

export const BOAT = {
  title: 'The boat nobody ordered',
  notice: 'In the boatyard Baba is planing a plank for the hull on the trestles. Karim is coming in at the gate.',
  karim: 'Tell him, Yara. Three weeks of paid work, and he\'s shaving a plank for a ghost.',
  baba: 'The ghost doesn\'t argue.',
  replies: { finish: 'Finish this plank, Baba. Then go with him.', refit: 'Karim\'s right. The refit pays for the wood.', his: 'It\'s his boat, Karim.' },
  finish: 'One plank. He can wait a plank.',
  refit: 'Then I\'ll finish it on Fridays.',
  his: 'Then I\'ll tell them one man short.',
  holdPrompt: 'Hold the plank\'s end',
  /** Between the two of them while she holds the plank; not in the design. */
  settle: 'We\'ll talk about it at lunch.',
  endings: {
    finish: told('One more plank', 'You asked your father to finish his plank and then go to the paid work.'),
    refit: told('The paid work', 'You sided with the paid work.'),
    his: told('Baba\'s boat', 'You said the boat was your father\'s to build.'),
    silence: told('The plank', 'You held the plank and let them settle it.'),
    passed: told('The boatyard', 'You walked through the boatyard while your father and your brother talked.'),
  },
};

// ---------------------------------------------------------------- 3. sea-photo (design)

export const PHOTO = {
  title: 'Amm Gaber\'s picture',
  notice: 'Amm Gaber mends a net on a fish crate by the bollard. A visitor has a camera half raised.',
  visitor: 'Could you ask him for me?',
  replies: { ask: 'Ya Amm Gaber, he\'s asking if he may.', boats: 'He\'d rather not. The boats don\'t mind, though.', words: 'Ask him yourself: \'Mumkin asawwarak?\'' },
  gaber: 'Itfaddal. But he sends it to my daughter.',
  /** The visitor trying the words; the Arabic is ممكن أصورك؟ */
  tries: 'Mumkin... asawwarak?',
  thanks: 'Thank you. Shukran.',
  endings: {
    ask: told('On the visitor\'s behalf', 'You asked Amm Gaber on the visitor\'s behalf, and he agreed on his own terms.'),
    boats: told('Not the fisherman', 'You told the visitor the fisherman would rather not be photographed.'),
    words: told('The words', 'You gave the visitor the words and let him ask.'),
    silence: told('The quay', 'You walked along the quay past a man mending a net.'),
  },
};

// ---------------------------------------------------------------- 4. sea-tea (design)

export const TEA = {
  title: 'Tea in the shop',
  notice: 'In the covered lane Amm Ramzy is pouring tea in his shop door, between the spices and the towels.',
  ramzy: 'Yara! Tea, it\'s poured already. Your visitors never find this lane, you know.',
  replies: { drink: 'Shukran, ya Amm.', send: 'I\'ll send them, if they ask me where.', later: 'Shukran, ya Amm, not tonight.' },
  send: 'That\'s all a man can ask.',
  later: 'Then tomorrow it\'s two glasses.',
  endings: {
    drink: told('Amm Ramzy\'s tea', 'You drank Amm Ramzy\'s tea and promised nothing.'),
    send: told('The lane', 'You said you would send visitors to the shop if they asked.'),
    later: told('Not tonight', 'You thanked him and did not take the tea.'),
    silence: told('The souk lane', 'You walked through the souk lane while a shopkeeper poured tea.'),
  },
};

// ---------------------------------------------------------------- 5. sea-turtle (design)

export const TURTLE = {
  title: 'Out to the turtle',
  notice: 'A small boy with a pool noodle is in the lagoon up to his chest. His sister stands at the water\'s edge.',
  adam: 'You\'re from here! Is the turtle out there? Take me, I\'ve got my noodle.',
  nour: 'Adam! Not past your chest!',
  replies: { float: 'Hold the noodle. To the float and back.', clam: 'Look here first. Wave at the clam and it shuts.', sister: 'Go to your sister. The turtle comes most afternoons.' },
  /** Said by Adam once things happen; not in the design, plain. */
  atFloat: 'It\'s so dark out there.',
  shut: 'It shut!',
  /** Told to go out with him, she did not set off. */
  later: 'Tomorrow, then.',
  endings: {
    float: told('To the float', 'You took a boy out to the marker float.'),
    clam: told('The clam', 'You showed a boy a clam that closes when you wave.'),
    sister: told('Back to his sister', 'You sent a boy back to his sister.'),
    silence: told('The boy with the noodle', 'You swam past a boy with a pool noodle.'),
  },
};

// ---------------------------------------------------------------- 6. sea-sandal (design)

export const SANDAL = {
  title: 'The small sandal',
  notice: 'A child\'s pink sandal lies half in the sand by a shade post.',
  pick: 'Pick up the sandal',
  hang: 'Hang it where it was lost',
  chair: 'Leave it at the lifeguard\'s chair',
  thought: 'A shibshib. Somebody small is hopping about on one foot.',
  endings: {
    hung: told('The sandal on the post', 'You hung a lost sandal on the post.'),
    chair: told('The lifeguard\'s chair', 'You took a lost sandal to the lifeguard\'s chair.'),
    carried: told('The sandal', 'You carried a lost sandal with you.'),
    saw: told('A small sandal', 'You saw a small sandal in the sand.'),
  },
};

// ---------------------------------------------------------------- 7. sea-shift (design)

export const SHIFT = {
  title: 'Who goes home',
  notice: 'Two men from the hotel sit on the sea wall on their break, opposite the gate with the Christmas lights.',
  mahmoud: 'Yara, say something to him. He won\'t take my shift.',
  mina: 'Because it\'s his sister\'s katb el-kitab.',
  replies: { home: 'Go home, Mina. The seventh comes once a year.', sister: 'Mahmoud, your sister signs once.', ask: 'Ask Madame Nadia. Maybe she gives the night to someone else, maybe to nobody.' },
  nadia: 'She said no. One of us.',
  sit: 'Sit on the wall',
  /** What they say to each other, with or without her: plain, a little at a time. */
  talk: ['Qena is nine hours on the bus.', 'Eight, if the driver is my cousin.', 'My mother already bought the fish for the seventh.', 'And my sister bought a dress for the eighth.', 'We could toss a coin.', 'We are not tossing a coin for Christmas.'],
  endings: {
    home: told('Mina goes home', 'You told Mina to take the swap and go home.'),
    sister: told('Mahmoud\'s sister', 'You told Mahmoud to be at his sister\'s katb el-kitab.'),
    ask: told('Madame Nadia', 'You suggested asking the manager, and she said no.'),
    sat: told('On the wall', 'You sat with two men working out a shift.'),
    passed: told('The sea wall', 'You walked past two men working out a shift.'),
  },
};

// ---------------------------------------------------------------- 8. sea-bracelets (design)

export const BRACELETS = {
  title: 'The last three',
  notice: 'A boy with three bracelets on his arm walks the Mamsha by the juice stand.',
  seif: 'Three left, Yara. Take them and I can sleep.',
  replies: { blue: 'Give me the blue one.', batata: 'Come, batata first. Then we see.', knot: 'Show me the knot. I never get it right.' },
  /** Small words while it happens; not in the design. */
  tied: 'There. Blue.',
  hot: 'Hot! Shukran.',
  knot: 'Round twice, then through. Pull this one.',
  endings: {
    blue: told('The blue one', 'You bought one bracelet.'),
    batata: told('Batata', 'You bought Seif a roasted sweet potato.'),
    knot: told('The knot', 'You asked Seif to teach you his knot.'),
    silence: told('The Mamsha', 'You walked the promenade while a boy was selling bracelets.'),
  },
};

// ---------------------------------------------------------------- things to do (1.4, 1.5)

export const DO = {
  reef: {
    title: 'The reef', notice: 'The lagoon, then the reef crest. The hut lends masks.',
    mask: 'Borrow a mask', maskBack: 'Give the mask back',
    under: 'Look under', up: 'Come up',
    coral: 'Not on the coral. It\'s alive.',
    channel: 'The boats\' channel is past the buoys.',
  },
  juice: {
    title: 'Sahlab and karkadeh', notice: 'The juice stand on the Mamsha, plastic chairs along the wall.',
    sahlab: 'Take a sahlab', karkadeh: 'Take a karkadeh', back: 'Put the glass back',
    seller: 'Hot, careful.', salma: 'Karkadeh, Yara? I\'ve made too much again.',
    salmaPrompt: 'Take a glass from Salma',
  },
  football: { title: 'Football on the sand', notice: 'A ball and two goals of sandals on the beach.' },
  plank: {
    title: 'Plane the plank', notice: 'A plank on the trestles and Baba\'s plane on its nail.',
    take: 'Take the plane', push: 'Push the plane', put: 'Hang the plane on its nail',
    next: 'Next plank.', fitted: 'That one goes on. Hold the clamp.', done: 'Three. She\'ll float yet.',
    thought: 'Long strokes. Let the plane do it.',
  },
  kite: {
    title: 'The kite', notice: 'A kite tugs on its line over the open sand.',
    take: 'Take the spool', hand: 'Let the child take it',
    out: 'Hold F to let out line', child: 'Let me! Let me!',
  },
  picture: { title: 'Take a picture', notice: 'The harbour light, the hull in the yard, the lookout, the mosque from the quay.' },
};
