import { Vector3, type Object3D } from 'three';
import { log } from '../review/events';
import type { Actor } from '../places/place';
import type { Blocker, CollisionWorld } from '../world/collision';
import type { Beat } from './beats';
import type { Item } from './item';
import type { Evening, MomentState } from './journal';
import type { Loan, Moment, MomentStage, Reply } from './moment';
import { Cancelled, type Timeline } from './timeline';
import type { RoadEvent, Vehicle } from './vehicle';

/** What the director needs from the game. */
export interface Host {
  player(): Actor;
  car(): Vehicle | null;
  /** Show a line by a speaker. Returns how to take it away. */
  speak(at: () => Vector3, name: string, text: string): () => void;
  /** The player's own thought. Returns how to take it away. */
  think(text: string): () => void;
  carry(item: Item | null): void;
  sound(name: string, at?: Vector3): void;
  borrow<T>(run: (loan: Loan) => Promise<T>): Promise<T | null>;
  /** Called whenever the record of the evening changed. */
  changed(): void;
  /** A moment changes the objective line, or gives it back with null. A host without it shows none. */
  objective?(text: string | null): void;
}

export interface Prompt { id: string; prompt: string; at: () => Vector3; reach: number; fromCar: boolean; run: () => void; /** See `Moment` prompt; left out, 0.5. */ bias?: number }
/** `who`: whom an answer is for, when somebody has just spoken. */
interface Offered { replies: Reply[]; who?: string; pick: (id: string) => void }

interface Running {
  moment: Moment;
  own: Own | null;
  time: Timeline;
  on: boolean;
  /** Going on right now. */
  live: boolean;
  /** Met already this beat; an unjoined one can be met again after walking off. */
  over: boolean;
  joined: boolean;
  offered: Offered | null;
  prompts: Prompt[];
  mark: (() => Vector3) | null;
  gaze: (() => Vector3) | null;
  /** When somebody last said something, on the game's clock. */
  spoke: number;
}

/** Reading time for a line, seconds. */
export const readFor = (text: string): number => 1.5 + text.length * 0.052;
const flat = (a: Vector3, b: Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);
const where = (at: Vector3 | (() => Vector3)): (() => Vector3) => (typeof at === 'function' ? at : () => at);

/** What a moment put into the world itself, and how each thing was when it was made. */
export interface Own { objects: { o: Object3D; visible: boolean }[]; blockers: { b: Blocker; enabled: boolean }[] }

/**
 * Notes what is added to the world while `make` runs. Call for one moment at a time. People are
 * left out, the director shows them itself; so is what has `userData.stays` or `stays` set, such
 * as a bench that is simply part of the pier.
 */
export async function ownThings(scene: Object3D, world: CollisionWorld, make: () => Promise<Moment>): Promise<{ moment: Moment; own: Own }> {
  const had = new Set(scene.children);
  const stood = new Set(world.blockers);
  const moment = await make();
  const people = new Set<Object3D>(moment.actors.map((a) => a.person.object));
  return {
    moment,
    own: {
      objects: scene.children.filter((o) => !had.has(o) && !people.has(o) && !o.userData.stays).map((o) => ({ o, visible: o.visible })),
      blockers: world.blockers.filter((b) => !stood.has(b) && !b.stays).map((b) => ({ b, enabled: b.enabled })),
    },
  };
}

/**
 * Runs the optional things that happen in the world. It never stops the player: a moment
 * begins when they come near, goes on while they walk, drive or do something else, and
 * ends when it is finished or left behind.
 */
export class Director {
  private list: Running[] = [];
  private beat: Beat | null = null;
  private now = 0;

  constructor(private readonly host: Host, readonly evening: () => Evening) {}

  /** The moments of the place now being played, each with its own clock. */
  load(moments: { moment: Moment; time: Timeline; own?: Own }[]): void {
    this.stop();
    this.list = moments.map(({ moment, time, own }) => ({ moment, time, own: own ?? null, on: false, live: false, over: false, joined: false, offered: null, prompts: [], mark: null, gaze: null, spoke: -99 }));
  }

  /** Set the stage for a stretch of the evening. */
  begin(beat: Beat): void {
    this.beat = beat;
    for (const r of this.list) {
      this.end(r);
      r.on = r.moment.beats.includes(beat.id);
      const state = this.evening().moments[r.moment.id]?.state;
      r.over = !r.moment.repeat && (state === 'done' || state === 'left' || state === 'dismissed');
      r.joined = false;
      // A story's own things are only there in the parts it belongs to: no boxes waiting at
      // night for a delivery made in the afternoon, and nothing unseen to bump into.
      if (r.on) this.present(r, true);
      r.moment.reset(beat.id);
      if (!r.on) this.present(r, false);
      for (const a of r.moment.actors) a.person.object.visible = r.on;
    }
  }

  private present(r: Running, on: boolean): void {
    if (!r.own) return;
    for (const x of r.own.objects) x.o.visible = on && x.visible;
    for (const x of r.own.blockers) x.b.enabled = on && x.enabled;
  }

  stop(): void { for (const r of this.list) this.end(r); }

  get actors(): Actor[] { return this.list.flatMap((r) => (r.on ? r.moment.actors : [])); }

  /** Things to press E on, from every moment going on. */
  *prompts(): Iterable<Prompt> { for (const r of this.list) if (r.live) yield* r.prompts; }

  /** Quiet markers: what a moment points at, and moments not yet met. */
  *marks(): Iterable<{ id: string; at: Vector3; live: boolean }> {
    for (const r of this.list) if (r.on && r.live && r.mark) yield { id: r.moment.id, at: r.mark(), live: true };
  }

  /** Everything around that can still be met, for the map. */
  *around(): Iterable<{ id: string; title: string; notice: string; at: Vector3; state: MomentState | null }> {
    for (const r of this.list) if (r.on && this.known(r)) yield { id: r.moment.id, title: r.moment.title, notice: r.moment.notice, at: where(r.moment.at)(), state: this.evening().moments[r.moment.id]?.state ?? null };
  }

  /** Things that have not happened yet and have no place of their own stay out of the journal. */
  private known(r: Running): boolean {
    return where(r.moment.at)().y > -10 && (r.moment.radius !== Infinity || !!this.evening().moments[r.moment.id]);
  }

  /** Where a story turns the player's eyes, if anywhere. */
  gaze(): Vector3 | null {
    for (const r of this.list) if (r.live && r.gaze) return r.gaze();
    return null;
  }

  /** Somebody within `reach` metres is waiting for the player to answer. */
  talking(reach: number): boolean {
    const p = this.host.player().person.position;
    return this.list.some((r) => r.live && r.offered !== null && flat(p, where(r.moment.at)()) < reach);
  }

  private quiet(mine: Running): boolean {
    const p = this.host.player().person.position;
    return !this.list.some((r) => r !== mine && r.live && !r.moment.repeat && (() => {
      const d = flat(p, where(r.moment.at)());
      // Close by, a scene goes on between its lines too. What waits to happen anywhere is not one yet.
      return (d < 12 && r.moment.radius !== Infinity && r.spoke > 0) || (d < 25 && (r.offered !== null || r.prompts.length > 0 || this.now - r.spoke < 6));
    })());
  }

  /** What can be said right now. With two at once, the nearer one speaks. */
  get replies(): Offered | null {
    let best: Offered | null = null;
    let bestD = Infinity;
    const p = this.host.player().person.position;
    for (const r of this.list) {
      if (!r.live || !r.offered) continue;
      const d = flat(p, where(r.moment.at)());
      if (d < bestD) { bestD = d; best = r.offered; }
    }
    return best;
  }

  /** Where street music comes from right now, if any is within earshot. */
  music(): Vector3 | null {
    const p = this.host.player().person.position;
    for (const r of this.list) {
      const at = r.on ? r.moment.music?.() : null;
      if (at && flat(p, at) < 45) return at;
    }
    return null;
  }

  get busy(): boolean { return this.list.some((r) => r.live); }

  /** The player would rather not. It ends quietly and is not offered again this evening. */
  dismiss(id: string): void {
    const r = this.list.find((x) => x.moment.id === id);
    if (!r) return;
    r.over = true;
    this.note(r, 'dismissed');
    this.end(r);
  }

  onRoad(e: RoadEvent): void { for (const r of this.list) if (r.on) r.moment.onRoad?.(e); }

  update(dt: number, now: number, open: boolean): void {
    this.now = now;
    const p = this.host.player().person.position;
    for (const r of this.list) {
      if (!r.on) continue;
      r.moment.update?.(dt, now);
      const d = flat(p, where(r.moment.at)());
      if (r.live) {
        r.time.update(dt);
        if (r.live && d > (r.moment.leave ?? 30)) {
          // An activity is never over: walked away from, it is put back and can be begun again.
          if (r.joined && !r.moment.repeat) { r.over = true; this.note(r, 'left'); }
          log('moment-left', { id: r.moment.id, joined: r.joined });
          this.end(r);
        }
      } else if (open && !r.over && d < r.moment.radius) {
        void this.play(r);
      }
    }
  }

  private note(r: Running, state: MomentState): void {
    if (r.moment.repeat || !this.beat) return;
    const all = this.evening().moments;
    // Having taken part is not forgotten by merely seeing it again.
    if (state === 'noticed' && all[r.moment.id]) return;
    all[r.moment.id] = { title: r.moment.title, notice: r.moment.notice, beat: this.beat.id, state };
    this.host.changed();
  }

  private end(r: Running): void {
    if (!r.live) return;
    r.live = false;
    r.offered = null;
    r.prompts = [];
    r.mark = null;
    r.gaze = null;
    r.time.close();
    for (const a of r.moment.actors) a.walker.cancel();
  }

  private async play(r: Running): Promise<void> {
    r.time.open();
    r.live = true;
    r.joined = false;
    r.spoke = -99;
    // What can begin anywhere is only noticed once it stirs, e.g. when the phone rings.
    if (r.moment.radius !== Infinity) this.note(r, 'noticed');
    log('moment-met', { id: r.moment.id });
    let ending: string | null = null;
    try {
      ending = await r.moment.run(this.stage(r));
    } catch (e) {
      if (!(e instanceof Cancelled)) { this.end(r); r.over = true; throw e; }
      // Left behind: put it back out of sight of the sequence that was running.
      await Promise.resolve();
      if (!r.live && !r.over && r.on) r.moment.reset();
      return;
    }
    if (!r.live) return;
    this.end(r);
    if (r.moment.repeat) return;
    r.over = true;
    const done = ending ? r.moment.endings[ending] : undefined;
    this.note(r, done ? 'done' : 'left');
    log('moment-done', { id: r.moment.id, ending });
    if (done && this.beat) {
      const e = this.evening().echoes;
      e.splice(0, e.length, ...e.filter((x) => x.id !== r.moment.id), { id: r.moment.id, beat: this.beat.id, title: done.title, text: done.text, season: done.season });
      this.host.changed();
    }
  }

  private stage(r: Running): MomentStage {
    const { host } = this;
    const head = new Vector3();
    const joined = (): void => { if (!r.joined) { r.joined = true; this.note(r, 'joined'); } };
    const stir = (): void => { r.spoke = this.now; this.note(r, 'noticed'); };
    const quiet = (): boolean => this.quiet(r);
    let speaker: string | undefined;
    const shown = async (text: string, hide: () => void): Promise<void> => { stir(); try { await r.time.wait(readFor(text)); } finally { hide(); } };
    return {
      time: r.time,
      get player() { return host.player(); },
      get car() { return host.car(); },
      distance: (to) => flat(host.player().person.position, to),
      say: (who, name, text) => {
        const at = who instanceof Vector3 ? () => who : () => who.person.headPosition(head);
        log('say', { id: r.moment.id, name, text });
        if (who !== host.player()) speaker = name;
        return shown(text, host.speak(at, name, text));
      },
      think: (text) => shown(text, host.think(text)),
      offer: async (replies, until) => {
        let picked: string | null = null;
        const mine: Offered = { replies, who: speaker, pick: (id) => { if (r.offered === mine) { picked = id; joined(); log('reply', { id: r.moment.id, reply: id }); } } };
        r.offered = mine;
        stir();
        log('offer', { id: r.moment.id, replies: replies.map((x) => x.id) });
        try {
          let waited = 0;
          while (picked === null && !until(waited)) await r.time.run(1 / 30, (_s, dt) => { waited += dt; });
        } finally {
          if (r.offered === mine) r.offered = null;
        }
        if (picked === null) log('reply', { id: r.moment.id, reply: null });
        return picked;
      },
      prompt: (spot) => {
        const at = where(spot.at);
        const p: Prompt = {
          id: `${r.moment.id}:${spot.id}`, prompt: spot.prompt, at, reach: spot.reach ?? 1.5, fromCar: spot.fromCar ?? false, ...(spot.bias !== undefined ? { bias: spot.bias } : {}),
          run: () => {
            joined();
            log('act', { id: r.moment.id, act: spot.id });
            const done = spot.run();
            if (done) done.catch((e: unknown) => { if (!(e instanceof Cancelled)) throw e; });
          },
        };
        r.prompts.push(p);
        return () => { r.prompts = r.prompts.filter((x) => x !== p); };
      },
      borrow: (run) => { joined(); return host.borrow(run); },
      gaze: (at) => { r.gaze = at ? where(at) : null; },
      get quiet() { return quiet(); },
      mark: (at) => { r.mark = at ? where(at) : null; },
      carry: (item) => host.carry(item),
      sound: (name, at) => host.sound(name, at),
      objective: (text) => { log('objective', { id: r.moment.id, text }); host.objective?.(text); },
    };
  }
}
