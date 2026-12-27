import { Object3D, Scene, Vector3 } from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../src/places/place';
import { BEATS } from '../src/play/beats';
import { Director, ownThings } from '../src/play/director';
import { newEvening, type Evening } from '../src/play/journal';
import type { Moment, MomentStage } from '../src/play/moment';
import { Timeline } from '../src/play/timeline';
import { CollisionWorld } from '../src/world/collision';

const player = { person: { position: new Vector3(50, 0, 0) } } as unknown as Actor;
let evening: Evening;
let spoken: string[];
let resets: number;
let director: Director;

const moment = (run: (s: MomentStage) => Promise<string | null>, extra: Partial<Moment> = {}): Moment => ({
  id: 'm', title: 'A moment', notice: 'Somebody is there.', beats: ['afternoon'], at: new Vector3(), radius: 6, leave: 20,
  endings: { yes: { title: 'You did', text: 'It was done.', season: { vignette: 'vignette-015', choice: 'choice-1' } } }, actors: [], run, reset: () => { resets++; }, ...extra,
});
const begin = (m: Moment): void => { director.load([{ moment: m, time: new Timeline() }]); director.begin(BEATS[0]); };
const step = async (seconds: number): Promise<void> => {
  for (let t = 0; t < seconds; t += 1 / 30) { director.update(1 / 30, t, true); for (let i = 0; i < 12; i++) await Promise.resolve(); }
};

beforeEach(() => {
  evening = newEvening();
  spoken = [];
  resets = 0;
  player.person.position.set(50, 0, 0);
  director = new Director({
    player: () => player, car: () => null, carry: () => {}, sound: () => {}, changed: () => {},
    borrow: async (run) => run({ left: () => false, walkTo: async () => true, keys: async () => '', view: () => {} }),
    speak: (_at, _name, text) => { spoken.push(text); return () => {}; }, think: (text) => { spoken.push(text); return () => {}; },
  }, () => evening);
});

describe('moments', () => {
  it('begin when the player comes near, and answers are told back', async () => {
    begin(moment(async (s) => { await s.say(new Vector3(), 'Berk', 'Hello.'); return s.offer([{ id: 'yes', label: 'Yes' }], () => false); }));
    await step(1);
    expect(spoken).toEqual([]);
    player.person.position.set(3, 0, 0);
    await step(3);
    expect(spoken).toEqual(['Hello.']);
    expect(evening.moments.m.state).toBe('noticed');
    director.replies!.pick('yes');
    await step(0.3);
    expect(evening.moments.m.state).toBe('done');
    expect(evening.echoes).toEqual([{ id: 'm', beat: 'afternoon', title: 'You did', text: 'It was done.', season: { vignette: 'vignette-015', choice: 'choice-1' } }]);
    expect(director.replies).toBeNull();
  });

  it('treat silence as an answer', async () => {
    let said: string | null | undefined;
    begin(moment(async (s) => { const from = s.time; let t = 0; void from.run(1, (k) => { t = k; }); said = await s.offer([{ id: 'yes', label: 'Yes' }], () => t >= 1); return null; }));
    player.person.position.set(1, 0, 0);
    await step(2);
    expect(said).toBeNull();
    expect(evening.moments.m.state).toBe('left');
  });

  it('can be walked away from and met again, until joined', async () => {
    let runs = 0;
    begin(moment(async (s) => { runs++; await s.offer([{ id: 'yes', label: 'Yes' }], () => false); await s.time.wait(60); return 'yes'; }));
    const before = resets;
    player.person.position.set(1, 0, 0);
    await step(0.5);
    player.person.position.set(40, 0, 0);
    await step(0.5);
    expect(resets).toBe(before + 1);
    expect(evening.moments.m.state).toBe('noticed');
    player.person.position.set(1, 0, 0);
    await step(0.5);
    expect(runs).toBe(2);
    director.replies!.pick('yes');
    await step(0.3);
    player.person.position.set(40, 0, 0);
    await step(0.5);
    expect(evening.moments.m.state).toBe('left');
    player.person.position.set(1, 0, 0);
    await step(0.5);
    expect(runs).toBe(2);
  });

  it('put back an activity joined and walked away from, so it can be begun again', async () => {
    let runs = 0;
    begin(moment(async (s) => {
      runs++;
      s.prompt({ id: 'go', prompt: 'Go', at: new Vector3(), run: () => {} });
      await s.time.wait(60);
      return null;
    }, { repeat: true }));
    const before = resets;
    player.person.position.set(1, 0, 0);
    await step(0.5);
    [...director.prompts()][0].run();
    player.person.position.set(40, 0, 0);
    await step(0.5);
    expect(resets).toBe(before + 1);
    // Nothing is told about an activity.
    expect(evening.moments.m).toBeUndefined();
    player.person.position.set(1, 0, 0);
    await step(0.5);
    expect(runs).toBe(2);
    expect([...director.prompts()].length).toBe(1);
  });

  it('carry a prompt\'s own bias, and none when it gives none', async () => {
    begin(moment(async (s) => {
      s.prompt({ id: 'door', prompt: 'Open', at: new Vector3(), run: () => {} });
      s.prompt({ id: 'phone', prompt: 'Take a picture', at: new Vector3(), bias: -0.3, run: () => {} });
      await s.time.wait(60);
      return null;
    }, { repeat: true }));
    player.person.position.set(1, 0, 0);
    await step(0.5);
    const by = new Map([...director.prompts()].map((p) => [p.prompt, p]));
    expect(by.get('Open')?.bias).toBeUndefined();
    expect(by.get('Take a picture')?.bias).toBe(-0.3);
  });

  it('stay away once dismissed, and out of other stretches of the evening', async () => {
    let runs = 0;
    const m = moment(async () => { runs++; return null; });
    begin(m);
    director.dismiss('m');
    player.person.position.set(1, 0, 0);
    await step(0.5);
    expect(runs).toBe(0);
    evening = newEvening();
    director.begin(BEATS[1]);
    await step(0.5);
    expect(runs).toBe(0);
  });

  it('has its own things in the world only in its own parts of the evening', async () => {
    const scene = new Scene();
    const world = new CollisionWorld({ x0: -50, x1: 50, z0: -50, z1: 50 });
    scene.add(new Object3D());
    const [box, spare, bench] = [new Object3D(), new Object3D(), new Object3D()];
    spare.visible = false;
    bench.userData.stays = true;
    const made = await ownThings(scene, world, async () => {
      scene.add(box, spare, bench);
      world.box('box', 0, 0, 1, 1);
      world.box('bench', 5, 0, 1, 1).stays = true;
      return moment(async () => null);
    });
    director.load([{ ...made, time: new Timeline() }]);
    const seen = (): boolean[] => [box.visible, spare.visible, bench.visible, world.isFree(0, 0, 0.2), world.isFree(5, 0, 0.2)];
    director.begin(BEATS.find((b) => b.id === 'late')!);
    expect(seen()).toEqual([false, false, true, true, false]);
    director.begin(BEATS.find((b) => b.id === 'afternoon')!);
    expect(seen()).toEqual([true, false, true, false, false]);
  });
});

describe('a moment and the objective line', () => {
  it('hands its words to the host, and gives the line back with null', async () => {
    const told: (string | null)[] = [];
    director = new Director({
      player: () => player, car: () => null, carry: () => {}, sound: () => {}, changed: () => {}, objective: (t) => told.push(t),
      borrow: async (run) => run({ left: () => false, walkTo: async () => true, keys: async () => '', view: () => {} }),
      speak: () => () => {}, think: () => () => {},
    }, () => evening);
    begin(moment(async (s) => { s.objective('Close the sluice.'); await s.time.wait(0.5); s.objective(null); return null; }));
    player.person.position.set(1, 0, 0);
    await step(2);
    expect(told).toEqual(['Close the sluice.', null]);
  });
  it('is harmless with a host that shows no objective', async () => {
    begin(moment(async (s) => { s.objective('Anything.'); return null; }));
    player.person.position.set(1, 0, 0);
    await step(1);
    expect(evening.moments.m.state).toBe('left');
  });
});
