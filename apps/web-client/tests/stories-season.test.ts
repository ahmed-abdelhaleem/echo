import { Mesh, PerspectiveCamera, Scene, Vector3, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import type { Actor, Place } from '../src/places/place';
import { SPOTS, TOWN } from '../src/places/town-plan';
import { SEATS } from '../src/places/town-seats';
import { BEATS } from '../src/play/beats';
import { styleOf } from '../src/play/cast';
import { Director } from '../src/play/director';
import { newEvening, type Evening } from '../src/play/journal';
import type { Loan, Moment, MomentBuilder } from '../src/play/moment';
import { Timeline } from '../src/play/timeline';
import type { Vehicle } from '../src/play/vehicle';
import { berk } from '../src/stories/berk';
import { lift, WALK_TO_CAR } from '../src/stories/lift';
import { sitOn, standUp } from '../src/stories/season-kit';
import { QUIET_FOR, whenFree } from '../src/stories/common';
import { busker } from '../src/stories/busker';
import { couple } from '../src/stories/couple';
import { goodnight } from '../src/stories/goodnight';
import { maraThursday } from '../src/stories/mara-thursday';
import { mother } from '../src/stories/mother';
import { phoneOwner } from '../src/stories/phone';
import { reader } from '../src/stories/reader';
import { season } from '../src/stories/season';
import { voiceNote } from '../src/stories/voice-note';
import { volunteers } from '../src/stories/volunteers';
import { actor } from '../src/world/build';
import { CollisionWorld } from '../src/world/collision';
import { loadPerson } from './support/body';

const DT = 1 / 30;
/** Far from every landmark, where a phone may ring. */
const CALM = { x: -130, z: 10 };

/** One story played headless with real bodies and the real director, the player moved by hand. */
class Sim {
  readonly evening: Evening = newEvening();
  readonly game = new Timeline();
  readonly camera = new PerspectiveCamera(50, 16 / 9, 0.1, 500);
  readonly scene = new Scene();
  readonly said: string[] = [];
  noor!: Actor;
  moment!: Moment;
  director!: Director;
  car: Vehicle | null = null;
  carried: unknown = null;
  /** Set to push away from whatever the body is lent to. */
  urge = false;
  key = '';
  now = 0;
  private lent = false;
  bones = 0;
  private props = 0;

  /** A parked car of the place, for stories that use it; null unless asked for. */
  vehicle: (Vehicle & { inside: Actor[] }) | null = null;

  async build(make: MomentBuilder, beat: 'afternoon' | 'evening' | 'late', withCar = false): Promise<this> {
    const world = new CollisionWorld({ ...TOWN });
    this.noor = actor('noor', await loadPerson('noor', 'f'), world, this.game);
    this.scene.add(this.noor.person.object);
    if (withCar) this.vehicle = parkedCar();
    const place = { id: 'town', scene: this.scene, world, actors: [this.noor], playerName: 'noor', vehicles: this.vehicle ? [this.vehicle] : undefined } as unknown as Place;
    const time = new Timeline();
    this.moment = await make({ keep: () => {}, kit: {} as never, cast: { person: (n) => loadPerson(n, styleOf(n)) }, time, stage: { camera: this.camera } as never, place });
    this.director = new Director({
      player: () => this.noor, car: () => this.car, carry: (i) => { this.carried = i; }, sound: () => {}, changed: () => {},
      speak: (_at, name, text) => { this.said.push(`${name}: ${text}`); return () => {}; },
      think: (text) => { this.said.push(`(${text})`); return () => {}; },
      borrow: (run) => this.lend(run),
    }, () => this.evening);
    this.director.load([{ moment: this.moment, time }]);
    this.director.begin(BEATS.find((b) => b.id === beat)!);
    this.bones = this.countHands();
    this.props = this.scene.children.length;
    this.at(-200, -150, 0);
    return this;
  }

  private async lend<T>(run: (loan: Loan) => Promise<T>): Promise<T | null> {
    if (this.lent || this.car) return null;
    this.lent = true;
    this.urge = false;
    try {
      return await run({
        left: () => this.urge,
        walkTo: async (stand) => { this.noor.person.place(stand.x, stand.z, stand.yaw); return true; },
        keys: async (actions, seconds = 30) => {
          for (let t = 0; t < seconds; t += DT) {
            if (this.urge) return '';
            if (actions.some((a) => a.key === this.key)) return this.key;
            await this.game.run(DT);
          }
          return '';
        },
        view: () => {},
      });
    } finally { this.lent = false; }
  }

  countHands(): number { return this.noor.person.right.bone.children.length + this.noor.person.left.bone.children.length; }

  at(x: number, z: number, yaw = 0): this {
    this.noor.person.place(x, z, yaw);
    this.camera.position.set(x - Math.sin(yaw) * 3, 1.7, z - Math.cos(yaw) * 3);
    this.camera.lookAt(x + Math.sin(yaw) * 10, 1.4, z + Math.cos(yaw) * 10);
    return this;
  }

  look(at: Vector3): void { this.camera.lookAt(at); }

  async run(seconds: number, each?: (t: number) => void): Promise<void> {
    for (let t = 0; t < seconds; t += DT) {
      each?.(t);
      this.now += DT;
      this.game.update(DT);
      this.director.update(DT, this.now, true);
      for (const a of [this.noor, ...this.director.actors]) {
        a.walker.follow(DT);
        a.hands.beforeBody(DT);
        a.person.update(DT);
        a.hands.afterBody(DT);
      }
      for (let i = 0; i < 40; i++) await Promise.resolve();
    }
  }

  /** Press E on a prompt of this story; false when there is none. */
  press(id: string): boolean {
    const p = [...this.director.prompts()].find((x) => x.id.endsWith(`:${id}`));
    p?.run();
    return !!p;
  }

  answer(id: string): boolean {
    const r = this.director.replies;
    if (!r?.replies.some((x) => x.id === id)) return false;
    r.pick(id);
    return true;
  }

  get offered(): string[] { return this.director.replies?.replies.map((r) => r.id) ?? []; }
  get ending(): string | undefined {
    const e = this.evening.echoes.find((x) => x.id === this.moment.id);
    return e ? Object.entries(this.moment.endings).find(([, v]) => v.title === e.title)?.[0] : undefined;
  }
  get state(): string | undefined { return this.evening.moments[this.moment.id]?.state; }

  /** Wait for something, up to a limit. */
  async until(test: () => boolean, seconds = 60, each?: (t: number) => void): Promise<boolean> {
    for (let t = 0; t < seconds && !test(); t += 0.5) await this.run(0.5, each);
    return test();
  }

  /** Put it back mid-way as a new stretch of the evening would, and check nothing is left over. */
  async resetIsClean(): Promise<void> {
    this.director.begin(BEATS.find((b) => !this.moment.beats.includes(b.id))!);
    await this.run(0.2);
    expect(this.noor.person.seat).toBeNull();
    expect(this.noor.hands.item).toBeNull();
    expect(this.noor.person.arms.R.weight).toBe(0);
    expect(this.noor.person.arms.L.weight).toBe(0);
    expect(this.countHands()).toBe(this.bones);
    expect(this.scene.children.length).toBe(this.props);
    expect(phoneOwner()).toBeNull();
    for (const a of this.moment.actors) expect(a.walker.busy).toBe(false);
  }
}

const sim = (make: MomentBuilder, beat: 'afternoon' | 'evening' | 'late' = 'afternoon', withCar = false): Promise<Sim> => new Sim().build(make, beat, withCar);

/** A car that only stands where it is put, with doors and seats. */
function parkedCar(): Vehicle & { inside: Actor[] } {
  const inside: Actor[] = [];
  const position = new Vector3(-20, 0, 1.55);
  const car = {
    id: 'noor-car', prompt: 'Get in', object: new Scene(), position, yaw: -Math.PI / 2, speed: 0, driver: null as Actor | null, passengers: inside, inside, onEvent: null,
    door: (side: 'driver' | 'passenger') => ({ x: position.x + (side === 'driver' ? -0.4 : 0.4), z: position.z + (side === 'driver' ? -1.2 : 1.2), yaw: 0 }),
    enter: async (who: Actor) => { inside.push(who); who.person.seat = { hip: position.clone(), yaw: 0 } as never; },
    exit: async (who: Actor) => { inside.splice(inside.indexOf(who), 1); who.person.seat = null; who.person.place(position.x, position.z + 1.5, 0); return true; },
    drive: () => {}, update: () => {}, reset: () => {},
  };
  return car as unknown as Vehicle & { inside: Actor[] };
}
const near = (spot: { x: number; z: number }, dz = 0, dx = 0): [number, number] => [spot.x + dx, spot.z + dz];
const inside = (o: Object3D, root: Object3D): boolean => { let p: Object3D | null = o; while (p) { if (p === root) return true; p = p.parent; } return false; };

describe('season stories', () => {
  it('each has its file name as id, approved endings, and sits at least 12 m from the others of its beat', async () => {
    const all: Moment[] = [];
    for (const make of season) all.push((await sim(make, 'afternoon')).moment);
    const files = Object.keys(import.meta.glob('../src/stories/*.ts')).map((f) => f.replace(/^.*\/(.+)\.ts$/, '$1'));
    for (const m of all) {
      expect(files, m.id).toContain(m.id);
      expect(Object.values(m.endings).every((e) => e.season && e.text.length > 0)).toBe(true);
    }
    const fixed = all.filter((m) => typeof m.at !== 'function');
    for (const a of fixed) for (const b of fixed) {
      if (a === b || !a.beats.some((x) => b.beats.includes(x))) continue;
      const pa = a.at as Vector3;
      const pb = b.at as Vector3;
      expect(Math.hypot(pa.x - pb.x, pa.z - pb.z), `${a.id} ${b.id}`).toBeGreaterThan(12);
    }
  }, 60000);
});

describe('busker', () => {
  const at = SPOTS.busker;
  it('staying to listen', async () => {
    const s = await sim(busker);
    s.at(at.x, at.z - 5, 0);
    await s.until(() => !!s.state && s.state !== 'noticed', 120);
    expect(s.ending).toBe('stayed');
    await s.resetIsClean();
  }, 60000);

  it('a coin from the pocket lands in the case; then walking on', async () => {
    const s = await sim(busker);
    s.at(at.x, at.z - 4, 0);
    await s.run(3);
    expect(s.press('coin')).toBe(true);
    await s.run(7);
    const coin = s.scene.children.find((o) => o instanceof Mesh && o.visible && Math.abs(o.position.x - at.x) < 0.5 && o.position.y < 0.2 && o.position.y > 0.05);
    expect(coin, 'coin in the case').toBeDefined();
    expect(s.countHands()).toBe(s.bones);
    s.at(at.x + 20, at.z - 10);
    await s.run(1);
    expect(s.ending).toBe('paid');
    await s.resetIsClean();
  }, 60000);

  it('walking past, and leaving in the middle of giving', async () => {
    const s = await sim(busker);
    s.at(at.x, at.z - 8);
    await s.run(4);
    s.at(at.x, at.z - 30);
    await s.run(1);
    expect(s.ending).toBe('passed');
    const t = await sim(busker);
    t.at(at.x, at.z - 4);
    await t.run(3);
    t.press('coin');
    await t.run(1.2);
    await t.resetIsClean();
  }, 60000);
});

describe('berk', () => {
  const rest = { x: -17.5, z: -1.0 };
  it('listening to the end, then he takes his shopping in', async () => {
    const s = await sim(berk);
    const he = s.moment.actors[0].person;
    s.at(...near(rest, 3, 1), Math.PI);
    await s.until(() => s.state === 'done' || s.state === 'left', 120, () => { const p = he.position; if (s.noor.person.position.distanceTo(p) > 4) s.at(p.x + 1.5, p.z + 1.5, Math.PI); });
    expect(s.ending).toBe('listened');
    // Keys found, a bag in each hand again; the third waits by the wall.
    expect(he.right.bone.children.some((o) => o instanceof Mesh)).toBe(true);
    expect(he.left.bone.children.some((o) => o instanceof Mesh)).toBe(true);
    // While she watches he goes to the door; he is gone in once nobody sees.
    await s.run(8);
    expect(Math.hypot(he.position.x - SPOTS.home.x, he.position.z + 1.95)).toBeLessThan(0.5);
    expect(he.object.visible).toBe(true);
    s.at(-80, 4, -Math.PI / 2);
    await s.run(1);
    expect(he.object.visible).toBe(false);
    await s.resetIsClean();
    expect(he.object.visible).toBe(false);
    s.director.begin(BEATS[0]);
    s.at(rest.x, rest.z + 20, Math.PI);
    await s.run(0.2);
    expect(he.object.visible).toBe(true);
  }, 90000);

  it('waits while somebody else is talking to her, then begins', async () => {
    const s = await sim(berk);
    let waiting = true;
    const other: Moment = { ...s.moment, id: 'other', title: 'Other', actors: [], endings: {}, at: () => s.noor.person.position, radius: Infinity, leave: Infinity, reset: () => {}, update: undefined, run: async (st) => { await st.offer([{ id: 'x', label: 'A message' }], () => !waiting); return null; } };
    s.director.load([{ moment: s.moment, time: new Timeline() }, { moment: other, time: new Timeline() }]);
    s.director.begin(BEATS[0]);
    s.at(...near(rest, 3, 1), Math.PI);
    await s.run(15);
    // A reply on screen for somebody else: he stays quiet and waits.
    expect(s.said.some((x) => x.startsWith('Berk:'))).toBe(false);
    expect(s.offered).toEqual(['x']);
    waiting = false;
    await s.until(() => s.said.some((x) => x.startsWith('Berk:')), 20);
    expect(s.said.some((x) => x.startsWith('Berk:'))).toBe(true);
    s.director.begin(BEATS[1]);
  }, 60000);

  it('gives way: stops short of her in his path, then steps round, never closer than 0.8 m', async () => {
    const s = await sim(berk);
    const he = s.moment.actors[0].person;
    // On the pavement between him and the door, facing him.
    s.at(rest.x - 3.5, rest.z - 0.2, Math.PI / 2);
    let closest = Infinity;
    await s.until(() => Math.hypot(he.position.x - (SPOTS.home.x + 3), he.position.z + 1.45) < 0.2, 60, () => {
      closest = Math.min(closest, Math.hypot(he.position.x - s.noor.person.position.x, he.position.z - s.noor.person.position.z));
    });
    expect(Math.hypot(he.position.x - (SPOTS.home.x + 3), he.position.z + 1.45)).toBeLessThan(0.2);
    expect(closest).toBeGreaterThan(0.8);
  }, 60000);

  it('carrying the third bag to the door', async () => {
    const s = await sim(berk);
    s.at(...near(rest, 1.5), Math.PI);
    await s.run(2);
    expect(s.press('take')).toBe(true);
    await s.until(() => !!s.carried, 10);
    expect(s.noor.hands.item?.id).toBe('grocery-bag');
    s.at(-24.0, -0.6, Math.PI);
    await s.run(1);
    expect(s.press('put')).toBe(true);
    await s.until(() => s.state === 'done', 90);
    expect(s.ending).toBe('stayed');
    expect(s.said.some((x) => x.includes('sister got a dog'))).toBe(true);
    expect(s.noor.hands.item).toBeNull();
    expect(s.carried).toBeNull();
    await s.resetIsClean();
  }, 90000);

  it("'running late', easing away, walking off early and late, reset while carrying", async () => {
    for (const [reply, ending] of [['late', 'late'], ['eased', 'eased']] as const) {
      const s = await sim(berk);
      s.at(...near(rest, 2), Math.PI);
      await s.until(() => s.offered.includes(reply), 20);
      expect(s.answer(reply)).toBe(true);
      await s.until(() => s.state === 'done', 60);
      expect(s.ending).toBe(ending);
      await s.resetIsClean();
    }
    const gone = await sim(berk);
    gone.at(...near(rest, 3), Math.PI);
    await gone.run(14);
    gone.at(-80, -1);
    await gone.until(() => gone.state === 'done', 60);
    expect(gone.ending).toBe('eased');
    const past = await sim(berk);
    past.at(...near(rest, 3), Math.PI);
    await past.run(1);
    past.at(-90, -1);
    await past.until(() => past.state === 'left' || past.state === 'done', 60);
    expect(past.ending).toBeUndefined();
    const mid = await sim(berk);
    mid.at(...near(rest, 1.5), Math.PI);
    await mid.run(2);
    mid.press('take');
    await mid.until(() => !!mid.carried, 10);
    await mid.resetIsClean();
  }, 120000);
});

describe('reader', () => {
  const free = SEATS.find((x) => x.id === 'prom-3b')!;
  it('sitting down and saying it', async () => {
    const s = await sim(reader, 'evening');
    s.at(free.x, free.z - 3, 0);
    await s.run(1);
    expect(s.press('sit')).toBe(true);
    await s.run(1);
    expect(s.noor.person.seat).not.toBeNull();
    expect(s.answer('spoke')).toBe(true);
    await s.run(30);
    expect(s.said.some((x) => x.includes("You've read it?"))).toBe(true);
    // Nothing ends while she sits; getting up ends it.
    expect(s.state).toBe('joined');
    s.urge = true;
    await s.run(2);
    expect(s.ending).toBe('spoke');
    expect(s.noor.person.seat).toBeNull();
    await s.resetIsClean();
  }, 60000);

  it('sitting in silence; watching from close by; walking past; reset while seated', async () => {
    const s = await sim(reader, 'evening');
    s.at(free.x, free.z - 3, 0);
    await s.run(1);
    s.press('sit');
    await s.run(25);
    s.urge = true;
    await s.run(2);
    expect(s.ending).toBe('memory');
    const w = await sim(reader, 'evening');
    const head = w.moment.actors[0].person.position.clone().setY(1.1);
    w.at(free.x - 3, free.z - 2.5, 0.6);
    await w.until(() => w.state === 'done', 40, () => w.look(head));
    expect(w.ending).toBe('watched');
    // Standing close by looking elsewhere is no ending: she reads on and the chance to sit or speak stays.
    const n = await sim(reader, 'evening');
    n.at(free.x - 1.5, free.z - 3, Math.PI);
    await n.run(30);
    expect(n.state).toBe('noticed');
    expect(n.offered).toContain('spoke');
    n.press('sit');
    await n.run(3);
    n.urge = true;
    await n.run(2);
    expect(n.ending).toBe('memory');
    const p = await sim(reader, 'evening');
    p.at(free.x, free.z - 6);
    await p.run(2);
    p.at(free.x + 30, free.z - 6);
    await p.until(() => p.state === 'left' || p.state === 'done', 10);
    expect(p.ending).toBeUndefined();
    const r = await sim(reader, 'evening');
    r.at(free.x, free.z - 3, 0);
    await r.run(1);
    r.press('sit');
    await r.run(3);
    await r.resetIsClean();
  }, 90000);
});

describe('couple', () => {
  const table = { x: 50, z: 12.9 };
  const chair = SEATS.find((x) => x.id === 'terrace-1e')!;
  it('sat at another table planning the afternoon, and they leave still talking', async () => {
    const s = await sim(couple);
    s.at(chair.x + 0.5, chair.z, -Math.PI / 2);
    // Sitting down is the town's own activity; the story only sees that she sits.
    sitOn(s.noor.person, chair, 'f_sit_chair_idle_relaxed_01');
    await s.until(() => s.offered.includes('planned'), 20);
    expect(s.answer('planned')).toBe(true);
    await s.until(() => s.state === 'done', 70);
    expect(s.ending).toBe('planned');
    const daniel = s.moment.actors[0].person;
    expect(daniel.seat).toBeNull();
    await s.run(10);
    expect(Math.hypot(daniel.position.x - table.x, daniel.position.z - table.z)).toBeGreaterThan(5);
    // Up Ferry Street, and gone once out of sight; nobody is put back in view.
    await s.run(60);
    expect(s.moment.actors.every((a) => !a.person.object.visible)).toBe(true);
    standUp(s.noor.person, chair);
    await s.resetIsClean();
  }, 90000);

  it('watching them, looking away, passing by, reset in the middle', async () => {
    const mid = new Vector3(table.x, 1.1, table.z);
    const w = await sim(couple);
    w.at(table.x - 6, table.z + 3, 1.2);
    await w.until(() => w.state === 'done', 70, () => w.look(mid));
    expect(w.ending).toBe('watched');
    const a = await sim(couple);
    a.at(table.x - 6, table.z + 3, -1.6);
    await a.until(() => a.state === 'done', 70);
    expect(a.ending).toBe('away');
    const p = await sim(couple);
    p.at(table.x - 10, table.z + 3);
    await p.run(3);
    p.at(table.x - 40, table.z + 20);
    await p.until(() => p.state === 'left', 10);
    expect(p.ending).toBeUndefined();
    const r = await sim(couple);
    r.at(table.x - 6, table.z + 3, 1.2);
    await r.run(12);
    await r.resetIsClean();
  }, 120000);
});

describe('volunteers', () => {
  const board = { x: SPOTS.noticeBoard.x, z: SPOTS.noticeBoard.z + 0.4 };
  it('writing a name with the pen on its string', async () => {
    const s = await sim(volunteers, 'evening');
    s.at(board.x + 8, board.z, -Math.PI / 2);
    await s.run(8);
    s.at(board.x + 1.2, board.z, -Math.PI / 2);
    await s.run(2);
    expect(s.press('write')).toBe(true);
    await s.until(() => s.state === 'done', 30);
    expect(s.ending).toBe('signed');
    // The pen hangs on its string again, nobody holds it.
    expect(s.countHands()).toBe(s.bones);
    await s.resetIsClean();
  }, 60000);

  it('saying no, walking on, and never coming near', async () => {
    const s = await sim(volunteers, 'evening');
    s.at(board.x + 8, board.z, -Math.PI / 2);
    await s.run(8);
    s.at(board.x + 1.5, board.z, -Math.PI / 2);
    await s.until(() => s.offered.includes('mine'), 10);
    s.answer('mine');
    await s.until(() => s.state === 'done', 20);
    expect(s.ending).toBe('mine');
    const w = await sim(volunteers, 'evening');
    w.at(board.x + 8, board.z, -Math.PI / 2);
    await w.run(8);
    w.at(board.x + 1.5, board.z);
    await w.run(3);
    w.at(board.x + 12, board.z);
    await w.until(() => w.state === 'done', 10);
    expect(w.ending).toBe('later');
    const n = await sim(volunteers, 'evening');
    n.at(board.x + 9, board.z);
    await n.run(4);
    // Ines is half way through pinning when the stretch ends.
    await n.resetIsClean();
    const inesHand = n.moment.actors[0].person.right.bone;
    expect(n.scene.children.some((o) => o instanceof Mesh && inside(o, inesHand))).toBe(false);
  }, 90000);
});

describe('phone stories', () => {
  const phoneIn = (s: Sim): boolean => s.noor.person.right.bone.children.length + s.noor.person.left.bone.children.length > s.bones;

  it('Mara asks about Thursday: each answer, and silence', async () => {
    for (const reply of ['both', 'catchUp', 'justUs', null] as const) {
      const s = await sim(maraThursday);
      s.at(CALM.x, CALM.z);
      await s.until(() => s.offered.length > 0, 160);
      expect(phoneIn(s)).toBe(true);
      if (reply) s.answer(reply);
      await s.until(() => s.state === 'done', 40);
      expect(s.ending).toBe(reply ?? 'later');
      expect(phoneIn(s)).toBe(false);
      await s.resetIsClean();
    }
  }, 120000);

  it('Mara writes early on the pier, never near another story; reset with the phone out', async () => {
    const s = await sim(maraThursday);
    s.at(SPOTS.pierFoot.x, SPOTS.pierFoot.z + 16);
    await s.until(() => s.offered.length > 0, 40);
    expect(s.now).toBeLessThan(40);
    await s.resetIsClean();
    // Somebody close by is waiting for an answer: the phone stays quiet until that is over.
    const b = await sim(maraThursday);
    let waiting = true;
    const other: Moment = { ...b.moment, id: 'other', title: 'Other', at: new Vector3(CALM.x + 3, 0, CALM.z), radius: 10, leave: 30, reset: () => {}, update: undefined, run: async (st) => { await st.offer([{ id: 'x', label: 'Someone else' }], () => !waiting); return null; } };
    b.director.load([{ moment: b.moment, time: new Timeline() }, { moment: other, time: new Timeline() }]);
    b.director.begin(BEATS[0]);
    b.at(CALM.x, CALM.z);
    await b.run(150);
    expect(phoneOwner()).toBeNull();
    waiting = false;
    await b.until(() => phoneOwner() === 'mara-thursday', 20);
    await b.resetIsClean();
  }, 90000);

  it('Mum calls: every answer, letting it ring, and hands-free at the wheel', async () => {
    for (const reply of ['listened', 'sooner', 'relieved', 'both', null] as const) {
      const s = await sim(mother);
      s.at(CALM.x, CALM.z);
      await s.until(() => s.offered.includes('answer'), 300);
      s.answer('answer');
      await s.until(() => s.offered.includes('sooner'), 40);
      expect(phoneIn(s)).toBe(true);
      if (reply === 'both') { s.answer('relieved'); await s.until(() => s.offered.includes('both'), 20); s.answer('both'); } else if (reply) s.answer(reply);
      await s.until(() => s.state === 'done', 60);
      expect(s.ending).toBe(reply ?? 'listened');
      await s.run(2);
      expect(phoneIn(s)).toBe(false);
      await s.resetIsClean();
    }
    const ring = await sim(mother);
    ring.at(CALM.x, CALM.z);
    await ring.until(() => ring.offered.includes('answer'), 300);
    await ring.until(() => ring.state === 'left' || ring.state === 'done', 30);
    expect(ring.ending).toBeUndefined();
    const car = await sim(mother);
    car.at(CALM.x, CALM.z);
    car.car = { position: new Vector3(CALM.x, 0, CALM.z) } as unknown as Vehicle;
    await car.until(() => car.offered.includes('answer'), 300);
    car.answer('answer');
    await car.until(() => car.said.some((x) => x.startsWith('Mum:')), 10);
    expect(phoneIn(car)).toBe(false);
    await car.resetIsClean();
  }, 180000);

  it('Mara and Mum never use the phone at the same time', async () => {
    const s = await sim(maraThursday);
    const m = await mother({ keep: () => {}, kit: {} as never, cast: { person: (n) => loadPerson(n, styleOf(n)) }, time: new Timeline(), stage: { camera: s.camera } as never, place: { scene: s.scene, actors: [s.noor], playerName: 'noor' } as unknown as Place });
    s.director.load([{ moment: s.moment, time: new Timeline() }, { moment: m, time: new Timeline() }]);
    s.director.begin(BEATS[0]);
    s.at(CALM.x, CALM.z);
    // Mara's message comes first and is left unanswered on screen while Mum's time comes.
    await s.until(() => s.offered.length > 0, 160);
    await s.run(10);
    expect(phoneOwner()).toBe('mara-thursday');
    expect(s.offered).not.toContain('answer');
    s.director.begin(BEATS[0]);
    expect(phoneOwner()).toBeNull();
  }, 90000);

  it('Mara writes within a minute, Mum within two, never within 25 s of each other; eyes on the screen while reading', async () => {
    const s = await sim(maraThursday);
    const m = await mother({ keep: () => {}, kit: {} as never, cast: { person: (n) => loadPerson(n, styleOf(n)) }, time: new Timeline(), stage: { camera: s.camera } as never, place: { scene: s.scene, actors: [s.noor], playerName: 'noor' } as unknown as Place });
    s.director.load([{ moment: s.moment, time: new Timeline() }, { moment: m, time: new Timeline() }]);
    s.director.begin(BEATS[0]);
    s.at(CALM.x, CALM.z);
    await s.until(() => s.offered.includes('both'), 70);
    expect(s.now).toBeLessThan(60);
    const eyes = s.director.gaze();
    expect(eyes).not.toBeNull();
    const screen = s.noor.person.right.bone.children[s.noor.person.right.bone.children.length - 1].getWorldPosition(new Vector3());
    expect(eyes!.distanceTo(screen)).toBeLessThan(0.05);
    s.answer('both');
    await s.until(() => phoneOwner() === null, 30);
    expect(s.director.gaze()).toBeNull();
    const free = s.now;
    await s.until(() => s.offered.includes('answer'), 120);
    expect(s.offered).toContain('answer');
    expect(s.now - free).toBeGreaterThanOrEqual(25);
    expect(s.now).toBeLessThan(130);
    s.director.begin(BEATS[0]);
  }, 90000);

  it('a voice note from Mara: each answer, and silence', async () => {
    for (const reply of ['voice', 'text', 'later', null] as const) {
      const s = await sim(voiceNote, 'evening');
      s.at(CALM.x, CALM.z);
      await s.until(() => s.offered.length > 0, 140);
      if (reply) s.answer(reply);
      await s.until(() => s.state === 'done', 40);
      expect(s.ending).toBe(reply ?? 'later');
      await s.run(2);
      expect(phoneIn(s)).toBe(false);
      await s.resetIsClean();
    }
  }, 120000);

  it('getting into the car or onto the bike while the phone goes back keeps the answer', async () => {
    const errors: unknown[] = [];
    const catcher = (e: unknown): void => { errors.push(e); };
    process.on('unhandledRejection', catcher);
    try {
      // The thought takes about 3.8 s to read; the phone then takes 0.85 s to reach the pocket.
      for (const delay of [3.9, 4.2, 4.5]) {
        const s = await sim(voiceNote, 'evening');
        s.at(CALM.x, CALM.z);
        await s.until(() => s.offered.length > 0, 140);
        s.answer('later');
        await s.until(() => s.said.some((x) => x.startsWith('(Later.')), 5);
        await s.run(delay);
        s.car = { position: new Vector3(CALM.x, 0, CALM.z) } as unknown as Vehicle;
        await s.until(() => s.state === 'done', 20);
        expect(s.ending, `in at ${delay} s`).toBe('later');
        expect(phoneIn(s)).toBe(false);
        s.car = null;
        await s.resetIsClean();
      }
    } finally { process.off('unhandledRejection', catcher); }
    expect(errors).toEqual([]);
  }, 120000);

  it('goodnight: calling, texting, leaving it, and at the wheel', async () => {
    for (const reply of ['call', 'text', 'tomorrow', null] as const) {
      const s = await sim(goodnight, 'late');
      s.at(CALM.x, CALM.z);
      await s.until(() => s.offered.length > 0, 120);
      if (reply) s.answer(reply);
      await s.until(() => s.state === 'done', 40);
      expect(s.ending).toBe(reply ?? 'tomorrow');
      await s.run(2);
      expect(phoneIn(s)).toBe(false);
      await s.resetIsClean();
    }
    const car = await sim(goodnight, 'late');
    car.at(CALM.x, CALM.z);
    car.car = { position: new Vector3(CALM.x, 0, CALM.z) } as unknown as Vehicle;
    await car.until(() => car.offered.length > 0, 120);
    expect(car.offered).toEqual(['call', 'tomorrow']);
    car.answer('call');
    await car.until(() => car.state === 'done', 40);
    expect(car.ending).toBe('call');
  }, 120000);
});

describe('lift', () => {
  const walter = { x: 66, z: 58.3 };
  it('with the car far off: he waits, marked, the car is fetched and he gets in', async () => {
    const s = await sim(lift, 'evening', true);
    const car = s.vehicle!;
    car.position.set(walter.x + 90, 0, walter.z - 10);
    s.at(walter.x, walter.z - 4, 0);
    await s.until(() => s.offered.length > 0, 30);
    expect(s.offered).toContain('fetch');
    expect(s.offered).not.toContain('drive');
    s.answer('fetch');
    await s.until(() => s.said.some((x) => /wait right here/.test(x)), 10);
    // Off to the car, far away: he stays, and the marker shows where he is.
    s.at(car.position.x - 3, car.position.z, 0);
    await s.run(20);
    expect(s.state).toBe('joined');
    const mark = [...s.director.marks()].find((m) => m.id === 'lift');
    expect(mark).toBeDefined();
    expect(Math.hypot(mark!.at.x - walter.x, mark!.at.z - walter.z)).toBeLessThan(2);
    // Driven up to him and stopped.
    s.car = car;
    car.position.set(walter.x + 4, 0, walter.z - 6);
    s.at(car.position.x, car.position.z, 0);
    await s.until(() => car.inside.length > 0, 60);
    expect(car.inside.length).toBe(1);
    expect(s.said.some((x) => /There she is/.test(x))).toBe(true);
    s.car = null;
    s.director.begin(BEATS[0]);
  }, 90000);

  it('with the car near: he walks to it himself', async () => {
    const s = await sim(lift, 'evening', true);
    const car = s.vehicle!;
    car.position.set(walter.x - 8, 0, walter.z - 5);
    expect(Math.hypot(car.position.x - walter.x, car.position.z - walter.z)).toBeLessThan(WALK_TO_CAR);
    s.at(walter.x, walter.z - 4, 0);
    await s.until(() => s.offered.length > 0, 30);
    expect(s.offered).toContain('drive');
    s.answer('drive');
    await s.until(() => car.inside.length > 0, 60);
    expect(car.inside.length).toBe(1);
    s.director.begin(BEATS[0]);
  }, 90000);
});

describe('whenFree', () => {
  // A stage with only what whenFree reads: time, quiet and distance.
  const stage = (quiet: (t: number) => boolean, far: (t: number) => number) => {
    const time = new Timeline();
    let t = 0;
    const s = { time, get quiet() { return quiet(t); }, distance: () => far(t) } as unknown as Parameters<typeof whenFree>[0];
    const step = async (seconds: number): Promise<void> => {
      for (let k = 0; k < seconds * 30; k++) { t += 1 / 30; time.update(1 / 30); await new Promise((r) => setTimeout(r, 0)); }
    };
    return { s, step, now: () => t };
  };
  const at = (): Vector3 => new Vector3();

  it('waits out the short gaps between somebody else\'s lines', async () => {
    // Somebody talks for 10 s with a half-second breath between lines.
    const { s, step, now } = stage((t) => t > 10 || t % 3 > 2.5, () => 3);
    let done: number | null = null;
    let free: boolean | null = null;
    void whenFree(s, at, 9).then((f) => { free = f; done = now(); });
    for (let i = 0; i < 20 && done === null; i++) await step(1);
    expect(free).toBe(true);
    expect(done!).toBeGreaterThanOrEqual(10 + QUIET_FOR - 0.1);
  });

  it('gives up when the player walks on', async () => {
    const { s, step } = stage(() => false, (t) => (t > 4 ? 20 : 3));
    let free: boolean | null = null;
    void whenFree(s, at, 9).then((f) => { free = f; });
    for (let i = 0; i < 10 && free === null; i++) await step(1);
    expect(free).toBe(false);
  });
});
