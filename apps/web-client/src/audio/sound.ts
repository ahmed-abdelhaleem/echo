import type { Vector3 } from 'three';
import type { PlaceId, StepSurface } from '../places/place';
import type { BeatId, Hour } from '../play/beats';
import { Mixer } from './mixer';

/** How far ahead ambience and music events are scheduled; covers throttled timers in background tabs. */
const AHEAD = 1.6;
const TICK_MS = 250;

type AudioContextClass = typeof AudioContext;

function contextClass(): AudioContextClass | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** Everything the game asks of the sound engine. All sound is synthesised; nothing is loaded. */
export class Sound {
  volume = 0.8;
  private ctx: AudioContext | null = null;
  private mix: Mixer | null = null;
  private wanted: PlaceId | null = null;
  private hour: Hour = 'golden';
  private beat: BeatId | null = null;
  private muffled = 0;
  private busking: { at: Vector3 | null; kind?: string } = { at: null };
  private driven = -1;
  private timer: ReturnType<typeof setInterval> | null = null;
  private sleeping: ReturnType<typeof setTimeout> | null = null;
  private paused = false;
  private failed = false;

  /** Browsers only allow audio after a click or key press. */
  unlock(): void {
    if (this.failed) return;
    if (this.ctx) {
      if (!this.paused && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
      return;
    }
    const Ctx = contextClass();
    if (!Ctx) {
      this.failed = true;
      return;
    }
    try {
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.mix = new Mixer(this.ctx, this.ctx.destination);
      this.mix.setVolume(this.volume);
      if (this.ctx.state === 'suspended' && !this.paused) void this.ctx.resume().catch(() => {});
      if (this.paused) this.mix.fade(false, 0);
      const place = this.wanted;
      this.wanted = null;
      this.ambience(place, this.hour, this.beat);
      if (this.muffled) this.mix.muffle(this.muffled);
      if (this.busking.at) this.busker(this.busking.at, this.busking.kind);
    } catch {
      this.failed = true;
      this.ctx = null;
      this.mix = null;
    }
  }

  /** Cross-fade to the ambience of a place, or silence. Open places sound different by the hour. */
  ambience(place: PlaceId | null, hour: Hour = 'golden', beat: BeatId | null = null): void {
    this.wanted = place;
    this.hour = hour;
    this.beat = beat;
    if (!this.mix) return;
    this.safely(() => this.mix!.setPlace(place, hour, beat));
    this.schedule();
  }

  /** Everything heard as if under water, 0 to 1 (see Mixer.muffle). Kept until the sound starts. */
  muffle(amount: number): void {
    this.muffled = amount;
    if (!this.mix) return;
    this.safely(() => this.mix!.muffle(amount));
  }

  /**
   * A guitarist playing at a spot in the open; null lets them finish the tune and stop.
   * Only the guitar exists for now, so `kind` is kept for later instruments.
   */
  busker(at: Vector3 | null, kind = 'guitar'): void {
    this.busking = { at: at ? at.clone() : null, kind };
    if (!this.mix) return;
    this.safely(() => this.mix!.busker(at));
  }

  step(surface: StepSurface, speed: number, at: Vector3): void {
    if (!this.live()) return;
    this.safely(() => this.mix!.step(surface, speed, at));
  }

  play(name: string, at?: Vector3): void {
    if (!this.live()) return;
    this.safely(() => this.mix!.play(name, at));
  }

  /** The player's own car, every frame while driving; null when the engine is off. */
  engine(state: { speed: number; throttle: number; diesel?: boolean; slip?: number; rough?: number } | null): void {
    if (!this.live()) {
      if (!state && this.mix) this.safely(() => this.mix!.engine(null, 0));
      return;
    }
    const now = this.ctx!.currentTime;
    const dt = this.driven < 0 ? 1 / 60 : Math.min(0.1, Math.max(0, now - this.driven));
    this.driven = state ? now : -1;
    this.safely(() => this.mix!.engine(state, dt || 1 / 60));
  }

  /** The bicycle the player rides, every frame while on it; null when they get off. */
  bicycle(state: { speed: number; pedalling: boolean } | null): void {
    if (!this.live()) {
      if (!state && this.mix) this.safely(() => this.mix!.bicycle(null));
      return;
    }
    this.safely(() => this.mix!.bicycle(state));
  }

  setVolume(v: number): void {
    this.volume = v;
    this.mix?.setVolume(v);
  }

  /** Called every frame with the camera position and heading. */
  listen(at: Vector3, yaw: number): void {
    if (!this.live()) return;
    this.safely(() => this.mix!.listen(at, yaw));
  }

  pause(on: boolean): void {
    if (on === this.paused) return;
    this.paused = on;
    const ctx = this.ctx;
    if (!ctx || !this.mix) return;
    if (this.sleeping !== null) clearTimeout(this.sleeping);
    this.sleeping = null;
    if (on) {
      this.mix.fade(false, 0.12);
      // Let the fade finish on the audio clock, then stop the clock itself.
      this.sleeping = setTimeout(() => {
        this.sleeping = null;
        if (this.paused) void ctx.suspend().catch(() => {});
      }, 160);
    } else {
      void ctx.resume().catch(() => {});
      this.mix.fade(true, 0.35);
    }
    this.schedule();
  }

  /** Run the look-ahead scheduler only while there is a place to fill and the game is running. */
  private schedule(): void {
    const want = !!this.mix && !!this.mix.place && !this.paused;
    if (want && this.timer === null) {
      this.tick();
      this.timer = setInterval(() => this.tick(), TICK_MS);
    } else if (!want && this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.mix) return;
    this.safely(() => this.mix!.fill(ctx.currentTime + AHEAD));
  }

  private live(): boolean {
    return !!this.mix && !this.paused;
  }

  /** Sound must never break the game. */
  private safely(fn: () => void): void {
    try {
      fn();
    } catch (e) {
      if (import.meta.env.DEV) console.warn('sound:', e);
    }
  }
}
